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
        if (progress.Completed >= tasks.Count || activity.OccurredAt <= progress.ActiveSince ||
            activity.Amount <= 0 || string.IsNullOrWhiteSpace(activity.Id)) return;
        var task = tasks[progress.Completed];
        if (activity.Type != task.Type ||
            activity.RoomSessionId is null && progress.CountedEvents.ContainsKey(activity.Id)) return;
        if (task.Type is "friend-message" or "friend-call" && activity.PersonId is null) return;
        if (task.Type == "friend-call" && activity.CallId is null) return;

        var amount = activity.Amount;
        long eligibleDuration = 0;
        if (activity.StartedAt is { } startedAt)
        {
            var start = Math.Max(startedAt, progress.ActiveSince);
            eligibleDuration = settings?.EnabledMilliseconds(start, activity.OccurredAt) ??
                Math.Max(0, activity.OccurredAt - start);
            eligibleDuration = Math.Min((long)amount * 1000, eligibleDuration);
            if (activity.RoomSessionId is { } sessionId && task.Type is "public-room" or "group-room" or "music-room")
            {
                var key = sessionId.ToString("N");
                var previous = progress.RoomSessions.GetValueOrDefault(key);
                if (previous is not null && previous.EndedAt >= activity.OccurredAt) return;
                progress.RoomSessions[key] = new(start, activity.OccurredAt);
                var total = RoomMilliseconds(progress.RoomSessions.Values, settings);
                eligibleDuration = Math.Max(0, total - progress.RoomSessionMilliseconds);
                progress.RoomSessionMilliseconds = Math.Max(total, progress.RoomSessionMilliseconds);
            }
            if (task.Type == "friend-call") amount = (int)(eligibleDuration / 1000);
            else amount = (int)((eligibleDuration + progress.RemainderMilliseconds) / 1000);
        }
        else if (settings is not null && !settings.IsEnabledAt(activity.OccurredAt)) return;
        if (amount <= 0 && eligibleDuration <= 0) return;
        if (activity.RoomSessionId is null) progress.CountedEvents[activity.Id] = true;
        if (activity.StartedAt is not null && task.Type != "friend-call")
            progress.RemainderMilliseconds = (int)((eligibleDuration + progress.RemainderMilliseconds) % 1000);
        if (task.Type == "friend-message")
        {
            if (progress.CountedPeople.TryAdd(activity.PersonId!.Value.ToString("N"), true)) progress.Current++;
        }
        else if (task.Type == "friend-call")
        {
            var call = $"{activity.CallId!.Value:N}:{activity.PersonId!.Value:N}";
            progress.CallSeconds[call] = Math.Max(progress.CallSeconds.GetValueOrDefault(call), amount);
            if (progress.CallSeconds[call] >= task.CallMinutes * 60 &&
                progress.CountedPeople.TryAdd(activity.PersonId!.Value.ToString("N"), true))
                progress.Current++;
        }
        else progress.Current = (int)Math.Min(task.Target, (long)progress.Current + amount);

        if (progress.Current < task.Target) return;
        switch (task.Reward)
        {
            case "gold": progress.Gold = checked(progress.Gold + task.RewardAmount); break;
            case "voice": progress.VoiceJoins = checked(progress.VoiceJoins + task.RewardAmount); break;
            case "extension": progress.TimeExtensions = checked(progress.TimeExtensions + task.RewardAmount); break;
            case "friend": progress.FriendRequests = checked(progress.FriendRequests + task.RewardAmount); break;
            case "pair-match": progress.PairMatchRights = checked(progress.PairMatchRights + task.RewardAmount); break;
            default: throw new InvalidOperationException("Görev ödülü geçersiz.");
        }
        progress.Completed++;
        progress.Current = 0;
        progress.RemainderMilliseconds = 0;
        progress.ActiveSince = activity.OccurredAt;
        progress.CountedPeople.Clear();
        progress.CountedEvents.Clear();
        progress.CallSeconds.Clear();
        progress.RoomSessions.Clear();
        progress.RoomSessionMilliseconds = 0;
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
