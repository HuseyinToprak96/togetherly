using System.Globalization;
using WatchTogether.Infrastructure.Persistence;

namespace WatchTogether.Api.Realtime;

public sealed record DailyTaskDefinition(string Type, int Target, string Reward, int RewardAmount, int CallMinutes = 0);
public sealed record DailyTaskEvent(string Type, string Id, long OccurredAt, int Amount = 1,
    Guid? PersonId = null, Guid? CallId = null, long? StartedAt = null, Guid? RoomSessionId = null);

public static class DailyTaskRules
{
    public static readonly string[] Types =
    [
        "public-room", "group-room", "music-room", "friend-message", "friend-call",
        "taboo", "okey101", "pair-okey101", "pisti", "memory-match", "flag-game",
        "backgammon", "batak", "draw-guess", "team-quiz", "team-ludo", "word-chain",
        "element-parkour"
    ];

    public static bool Valid(IReadOnlyList<DailyTaskDefinition>? tasks) =>
        tasks is { Count: 10 } && tasks.Select((task, index) => (task, index)).All(item =>
            item.task is not null && Types.Contains(item.task.Type, StringComparer.Ordinal) &&
            (item.task.Type is "public-room" or "group-room" or "music-room"
                ? item.task.Target is >= 60 and <= 86400 && item.task.Target % 60 == 0
                : item.task.Target is >= 1 and <= 10000) &&
            item.task.Reward == "gold" && item.task.RewardAmount == item.index + 1 &&
            (item.task.Type == "friend-call" ? item.task.CallMinutes is >= 1 and <= 1440 : item.task.CallMinutes == 0));

    public static DailyTaskDefinition[] NormalizeGoldRewards(IReadOnlyList<DailyTaskDefinition>? tasks)
    {
        if (tasks is not { Count: 10 } || tasks.Any(task => task is null))
            throw new InvalidOperationException("Günlük görev ayarları geçersiz.");
        return tasks.Select((task, index) => task with { Reward = "gold", RewardAmount = index + 1 }).ToArray();
    }

    public static DateOnly Period(DateTimeOffset now)
    {
        var zone = TimeZoneInfo.FindSystemTimeZoneById(
            OperatingSystem.IsWindows() ? "Turkey Standard Time" : "Europe/Istanbul");
        var local = TimeZoneInfo.ConvertTime(now, zone);
        var date = DateOnly.FromDateTime(local.DateTime);
        return local.Hour < 12 ? date.AddDays(-1) : date;
    }

    public static string PeriodKey(DateTimeOffset now) => Period(now).ToString("yyyyMMdd", CultureInfo.InvariantCulture);

    public static void Apply(FirebaseDailyTaskProgress progress, IReadOnlyList<DailyTaskDefinition> tasks, DailyTaskEvent activity,
        DailyTaskSettings? settings = null)
    {
        if (activity.OccurredAt <= progress.ActiveSince ||
            activity.Amount <= 0 || string.IsNullOrWhiteSpace(activity.Id)) return;

        progress.TaskCurrents ??= new();
        progress.TaskRemaindersMilliseconds ??= new();
        progress.TaskRoomSessions ??= new();
        progress.TaskRoomSessionMilliseconds ??= new();
        progress.TaskCompleted ??= new();
        progress.TaskRewardClaimed ??= new();
        progress.TaskCountedEvents ??= new();
        progress.TaskCountedPeople ??= new();
        progress.TaskCallSeconds ??= new();

        for (var index = 0; index < tasks.Count; index++)
        {
            var taskKey = index.ToString(CultureInfo.InvariantCulture);
            if (progress.TaskCompleted.GetValueOrDefault(taskKey)) continue;
            var task = tasks[index];
            if (activity.Type != task.Type) continue;
            if (task.Type is "friend-message" or "friend-call" && activity.PersonId is null) continue;
            if (task.Type == "friend-call" && activity.CallId is null) continue;
            if (settings is not null && !settings.IsEnabledAt(activity.OccurredAt)) continue;

            var amount = activity.Amount;
            long eligibleDuration = 0;
            if (activity.StartedAt is { } startedAt)
            {
                var start = Math.Max(startedAt, progress.ActiveSince);
                eligibleDuration = settings?.EnabledMilliseconds(start, activity.OccurredAt) ??
                    Math.Max(0, activity.OccurredAt - start);
                eligibleDuration = Math.Min((long)amount * 1000, eligibleDuration);
                if (activity.RoomSessionId is { } sessionId &&
                    task.Type is "public-room" or "group-room" or "music-room")
                {
                    var key = $"{taskKey}:{sessionId:N}";
                    var previous = progress.TaskRoomSessions.GetValueOrDefault(key);
                    if (previous is not null && previous.EndedAt >= activity.OccurredAt) continue;
                    progress.TaskRoomSessions[key] = new(start, activity.OccurredAt);
                    var taskSessions = progress.TaskRoomSessions
                        .Where(item => item.Key.StartsWith(taskKey + ":", StringComparison.Ordinal))
                        .Select(item => item.Value);
                    var total = RoomMilliseconds(taskSessions, settings);
                    var previousTotal = progress.TaskRoomSessionMilliseconds.GetValueOrDefault(taskKey);
                    eligibleDuration = Math.Max(0, total - previousTotal);
                    progress.TaskRoomSessionMilliseconds[taskKey] = Math.Max(total, previousTotal);
                }
                if (task.Type == "friend-call")
                {
                    amount = (int)(eligibleDuration / 1000);
                }
                else
                {
                    var remainder = progress.TaskRemaindersMilliseconds.GetValueOrDefault(taskKey);
                    amount = (int)((eligibleDuration + remainder) / 1000);
                    progress.TaskRemaindersMilliseconds[taskKey] =
                        (int)((eligibleDuration + remainder) % 1000);
                }
            }
            if (amount <= 0 && eligibleDuration <= 0) continue;

            if (task.Type == "friend-message")
            {
                var key = $"{taskKey}:{activity.PersonId!.Value:N}";
                if (progress.TaskCountedPeople.TryAdd(key, true))
                    progress.TaskCurrents[taskKey] = Math.Min(task.Target,
                        progress.TaskCurrents.GetValueOrDefault(taskKey) + 1);
            }
            else if (task.Type == "friend-call")
            {
                var callKey = $"{taskKey}:{activity.CallId!.Value:N}:{activity.PersonId!.Value:N}";
                progress.TaskCallSeconds[callKey] = Math.Max(progress.TaskCallSeconds.GetValueOrDefault(callKey), amount);
                var personKey = $"{taskKey}:{activity.PersonId!.Value:N}";
                if (progress.TaskCallSeconds[callKey] >= task.CallMinutes * 60 &&
                    progress.TaskCountedPeople.TryAdd(personKey, true))
                    progress.TaskCurrents[taskKey] = Math.Min(task.Target,
                        progress.TaskCurrents.GetValueOrDefault(taskKey) + 1);
            }
            else
            {
                var eventKey = $"{taskKey}:{activity.Id}";
                if (activity.RoomSessionId is null && progress.TaskCountedEvents.ContainsKey(eventKey)) continue;
                if (activity.RoomSessionId is null) progress.TaskCountedEvents[eventKey] = true;
                progress.TaskCurrents[taskKey] = (int)Math.Min(task.Target,
                    (long)progress.TaskCurrents.GetValueOrDefault(taskKey) + amount);
            }

            if (progress.TaskCurrents.GetValueOrDefault(taskKey) >= task.Target)
                progress.TaskCompleted[taskKey] = true;
        }

        ClaimAvailableRewards(progress, tasks);
        progress.Completed = Enumerable.Range(0, tasks.Count).Count(index =>
            progress.TaskRewardClaimed.GetValueOrDefault(index.ToString(CultureInfo.InvariantCulture)));
        progress.Current = progress.TaskCompleted.GetValueOrDefault("0")
            ? 0
            : progress.TaskCurrents.GetValueOrDefault("0");
        progress.RemainderMilliseconds = progress.TaskRemaindersMilliseconds.GetValueOrDefault("0");
    }

    private static void ClaimAvailableRewards(FirebaseDailyTaskProgress progress, IReadOnlyList<DailyTaskDefinition> tasks)
    {
        for (var index = 0; index < tasks.Count; index++)
        {
            var taskKey = index.ToString(CultureInfo.InvariantCulture);
            if (index > 0 && !progress.TaskRewardClaimed.GetValueOrDefault((index - 1).ToString(CultureInfo.InvariantCulture)))
                break;
            if (!progress.TaskCompleted.GetValueOrDefault(taskKey) ||
                progress.TaskRewardClaimed.GetValueOrDefault(taskKey)) continue;

            progress.TaskRewardClaimed[taskKey] = true;
            var task = tasks[index];
            switch (task.Reward)
            {
                case "gold": progress.Gold = checked(progress.Gold + task.RewardAmount); break;
                case "voice": progress.VoiceJoins = checked(progress.VoiceJoins + task.RewardAmount); break;
                case "extension": progress.TimeExtensions = checked(progress.TimeExtensions + task.RewardAmount); break;
                case "friend": progress.FriendRequests = checked(progress.FriendRequests + task.RewardAmount); break;
                case "pair-match": progress.PairMatchRights = checked(progress.PairMatchRights + task.RewardAmount); break;
                default: throw new InvalidOperationException("Görev ödülü geçersiz.");
            }
        }
    }

    private static long RoomMilliseconds(IEnumerable<FirebaseDailyTaskRoomSession> sessions, DailyTaskSettings? settings)
    {
        long total = 0;
        long start = 0;
        long end = 0;
        foreach (var session in sessions.OrderBy(session => session.StartedAt))
        {
            if (session.StartedAt > end)
            {
                total += settings?.EnabledMilliseconds(start, end) ?? end - start;
                start = session.StartedAt;
                end = session.EndedAt;
            }
            else end = Math.Max(end, session.EndedAt);
        }
        return total + (settings?.EnabledMilliseconds(start, end) ?? end - start);
    }
}
