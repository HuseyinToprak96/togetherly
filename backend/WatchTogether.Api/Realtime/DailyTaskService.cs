using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using WatchTogether.Infrastructure.Persistence;

namespace WatchTogether.Api.Realtime;

public sealed class DailyTaskSettings
{
    public bool Enabled { get; set; } = true;
    public Dictionary<string, bool> EnabledChanges { get; set; } = new();
    public Dictionary<string, DailyTaskDefinition[]> Versions { get; set; } = new();

    public bool IsEnabledAt(long instant)
    {
        var enabled = true;
        foreach (var (time, value) in EnabledChanges.OrderBy(item => item.Key, StringComparer.Ordinal))
        {
            if (!long.TryParse(time, NumberStyles.None, CultureInfo.InvariantCulture, out var changedAt))
                throw new InvalidOperationException("Günlük görev etkinlik ayarı geçersiz.");
            if (changedAt > instant) break;
            enabled = value;
        }
        return enabled;
    }

    public long EnabledMilliseconds(long start, long end)
    {
        if (end <= start) return 0;
        var enabled = true;
        var cursor = start;
        long total = 0;
        foreach (var (time, value) in EnabledChanges.OrderBy(item => item.Key, StringComparer.Ordinal))
        {
            if (!long.TryParse(time, NumberStyles.None, CultureInfo.InvariantCulture, out var changedAt))
                throw new InvalidOperationException("Günlük görev etkinlik ayarı geçersiz.");
            if (changedAt <= start) { enabled = value; continue; }
            if (changedAt >= end) break;
            if (enabled) total += changedAt - cursor;
            cursor = changedAt;
            enabled = value;
        }
        return total + (enabled ? end - cursor : 0);
    }
}

public sealed class DailyTaskService(FirebaseRealtimeDatabase database)
{
    private const string SettingsPath = "settings/dailyTasks";
    private const string PendingAccountsPath = "dailyTaskPendingAccounts";

    public static readonly DailyTaskDefinition[] Defaults =
    [
        new("public-room", 3600, "gold", 1),
        new("group-room", 1800, "gold", 2),
        new("music-room", 900, "gold", 3),
        new("friend-call", 3, "gold", 4, 5),
        new("friend-message", 3, "gold", 5),
        new("taboo", 1, "gold", 6),
        new("okey101", 1, "gold", 7),
        new("pisti", 1, "gold", 8),
        new("memory-match", 1, "gold", 9),
        new("pair-okey101", 1, "gold", 10)
    ];

    public async Task<DailyTaskDefinition[]> DefinitionsAsync(DateOnly period, CancellationToken cancellationToken = default)
    {
        var settings = await GetSettingsAsync(cancellationToken);
        var key = Key(period);
        var selected = settings.Versions
            .Where(item => string.CompareOrdinal(item.Key, key) <= 0)
            .OrderByDescending(item => item.Key, StringComparer.Ordinal).FirstOrDefault().Value;
        var tasks = DailyTaskRules.NormalizeGoldRewards(selected ?? Defaults);
        if (!DailyTaskRules.Valid(tasks))
            throw new InvalidOperationException("Günlük görev ayarları geçersiz.");
        return tasks;
    }

    public async Task<DailyTaskSettings> GetSettingsAsync(CancellationToken cancellationToken = default) =>
        await database.GetAsync<DailyTaskSettings>(SettingsPath, cancellationToken) ?? new DailyTaskSettings();

    public async Task SetEnabledAsync(bool enabled, CancellationToken cancellationToken = default)
    {
        await database.TryCreateAsync(SettingsPath, new DailyTaskSettings(), cancellationToken);
        await database.UpdateAsync<DailyTaskSettings>(SettingsPath, settings =>
        {
            if (settings.Enabled == enabled) return settings;
            var last = settings.EnabledChanges.Keys.Select(key =>
                long.Parse(key, CultureInfo.InvariantCulture)).DefaultIfEmpty(0).Max();
            var time = Math.Max(DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(), checked(last + 1));
            settings.EnabledChanges[time.ToString("D13", CultureInfo.InvariantCulture)] = enabled;
            settings.Enabled = enabled;
            return settings;
        }, cancellationToken);
    }

    public async Task SetNextAsync(DailyTaskDefinition[] tasks, DateTimeOffset now, CancellationToken cancellationToken = default)
    {
        if (!DailyTaskRules.Valid(tasks)) throw new ArgumentException("On geçerli görev gerekli.", nameof(tasks));
        var next = Key(DailyTaskRules.Period(now).AddDays(1));
        await database.TryCreateAsync(SettingsPath, new DailyTaskSettings { Versions = { [next] = tasks } }, cancellationToken);
        await database.UpdateAsync<DailyTaskSettings>(SettingsPath, settings =>
        {
            settings.Versions[next] = tasks;
            return settings;
        }, cancellationToken);
    }

    public async Task<FirebaseDailyTaskProgress> GetProgressAsync(Guid accountId, DateTimeOffset now)
    {
        var period = DailyTaskRules.Period(now);
        var progress = await database.GetAsync<FirebaseDailyTaskProgress>(
            $"wallets/{accountId:N}/dailyTasks/{DailyTaskRules.PeriodKey(now)}");
        progress ??= NewProgress(period);
        progress.TaskCurrents ??= new();
        progress.TaskRemaindersMilliseconds ??= new();
        progress.TaskRoomSessions ??= new();
        progress.TaskRoomSessionMilliseconds ??= new();
        progress.TaskCompleted ??= new();
        progress.TaskRewardClaimed ??= new();
        progress.TaskCountedEvents ??= new();
        progress.TaskCountedPeople ??= new();
        progress.TaskCallSeconds ??= new();
        progress.PairMatchUses ??= new();
        return progress;
    }

    public async Task RecordAsync(Guid accountId, DailyTaskEvent activity, CancellationToken cancellationToken = default)
    {
        await EnqueueAsync(accountId, activity, cancellationToken);
        await ProcessPendingAsync(accountId, cancellationToken);
    }

    public async Task EnqueueAsync(Guid accountId, DailyTaskEvent activity, CancellationToken cancellationToken = default)
    {
        if (accountId == Guid.Empty || string.IsNullOrWhiteSpace(activity.Id) || activity.OccurredAt <= 0)
            throw new ArgumentException("Günlük görev etkinliği geçersiz.", nameof(activity));
        var key = EventKey(activity.Id);
        var path = $"wallets/{accountId:N}/dailyTaskEvents/{key}";
        var pendingEvent = new FirebaseDailyTaskEvent(activity.Type, activity.Id, activity.OccurredAt, activity.Amount,
            activity.PersonId, activity.CallId, activity.StartedAt, activity.RoomSessionId);
        var stored = false;
        for (var attempt = 0; attempt < 8 && !stored; attempt++)
        {
            if (await database.TryCreateAsync(path, pendingEvent, cancellationToken))
            {
                stored = true;
                break;
            }
            try
            {
                await database.UpdateAsync<FirebaseDailyTaskEvent>(path,
                    existing => activity.OccurredAt > existing.OccurredAt ? pendingEvent : existing, cancellationToken);
                stored = true;
            }
            catch (KeyNotFoundException)
            {
                cancellationToken.ThrowIfCancellationRequested();
            }
        }
        if (!stored) throw new InvalidOperationException("Günlük görev etkinliği eşzamanlı olarak değiştirildi; yeniden dene.");
        var marker = Guid.NewGuid().ToString("N");
        if (!await database.TryCreateAsync(PendingAccountsPath,
                new Dictionary<string, string> { [accountId.ToString("N")] = marker }, cancellationToken))
            await database.UpdateAsync<Dictionary<string, string>>(PendingAccountsPath, pending =>
            {
                pending[accountId.ToString("N")] = marker;
                return pending;
            }, cancellationToken);
    }

    public async Task ProcessPendingAsync(Guid accountId, CancellationToken cancellationToken = default)
    {
        var path = $"wallets/{accountId:N}";
        while (true)
        {
            var walletRecord = await database.GetAsync<FirebaseWalletRecord>(path, cancellationToken);
            var next = (walletRecord?.DailyTaskEvents ?? new Dictionary<string, FirebaseDailyTaskEvent>())
                .OrderBy(item => item.Value.OccurredAt).ThenBy(item => item.Key, StringComparer.Ordinal).FirstOrDefault();
            if (next.Key is null) break;

            var eventRecord = next.Value;
            var activity = new DailyTaskEvent(eventRecord.Type, eventRecord.Id, eventRecord.OccurredAt, eventRecord.Amount,
                eventRecord.PersonId, eventRecord.CallId, eventRecord.StartedAt, eventRecord.RoomSessionId);
            var when = DateTimeOffset.FromUnixTimeMilliseconds(activity.OccurredAt);
            var period = DailyTaskRules.Period(when);
            var account = await database.GetAsync<FirebaseAccountRecord>($"accounts/{accountId:N}", cancellationToken);
            var validAccount = account is { IsGuest: false, IsBot: false };
            Guid? targetId = activity.Type is "friend-call" or "friend-message" ? activity.PersonId : null;
            var validTarget = targetId is null || targetId != accountId &&
                await IsRegisteredMemberAsync(targetId.Value, cancellationToken);
            var settings = validAccount && validTarget
                ? await GetSettingsAsync(cancellationToken) : null;
            var tasks = settings is null ? null : await DefinitionsAsync(period, cancellationToken);

            var applied = false;
            await database.UpdateAsync<FirebaseWalletRecord>(path, current =>
            {
                current.DailyTaskEvents ??= new();
                if (!current.DailyTaskEvents.TryGetValue(next.Key, out var latest) ||
                    latest != eventRecord) return current;
                if (validAccount && validTarget && settings is not null && tasks is not null)
                {
                    current.DailyTasks ??= new();
                    if (!current.DailyTasks.TryGetValue(Key(period), out var progress))
                        current.DailyTasks[Key(period)] = progress = NewProgress(period);
                    progress.TaskRewardClaimed ??= new();
                    var claimedBefore = progress.TaskRewardClaimed.Keys
                        .Where(key => progress.TaskRewardClaimed.GetValueOrDefault(key))
                        .ToHashSet(StringComparer.Ordinal);
                    DailyTaskRules.Apply(progress, tasks, activity, settings);
                    foreach (var taskKey in progress.TaskRewardClaimed.Keys
                                 .Where(key => progress.TaskRewardClaimed.GetValueOrDefault(key) && !claimedBefore.Contains(key))
                                 .OrderBy(key => int.Parse(key, CultureInfo.InvariantCulture)))
                    {
                        var taskIndex = int.Parse(taskKey, CultureInfo.InvariantCulture);
                        var reward = tasks[taskIndex];
                        var transactionId = $"daily-task:{Key(period)}:{taskIndex + 1}";
                        if (current.Transactions.TryGetValue(transactionId, out var existing))
                        {
                            if (existing.Type != "credit" || existing.Amount != reward.RewardAmount)
                                throw new GoldTransactionConflictException("Günlük görev altın işlemi çakıştı.");
                        }
                        else
                        {
                            current.Balance = checked(current.Balance + reward.RewardAmount);
                            current.Transactions[transactionId] = new("credit", reward.RewardAmount,
                                $"Günlük {taskIndex + 1}. görev ödülü",
                                DateTimeOffset.UtcNow.ToUnixTimeMilliseconds());
                        }
                    }
                }
                current.DailyTaskEvents.Remove(next.Key);
                applied = true;
                return current;
            }, cancellationToken);
            if (!applied) continue;
        }

        var markers = await database.GetAsync<Dictionary<string, string>>(PendingAccountsPath, cancellationToken);
        if (markers?.TryGetValue(accountId.ToString("N"), out var marker) == true)
        {
            var remaining = await database.GetAsync<FirebaseWalletRecord>(path, cancellationToken);
            if (remaining?.DailyTaskEvents?.Count is null or 0)
                await database.DeleteIfEqualAsync($"{PendingAccountsPath}/{accountId:N}", marker, cancellationToken);
        }
    }

    public async Task<IReadOnlyList<Guid>> PendingAccountsAsync(CancellationToken cancellationToken = default)
    {
        var keys = await database.GetChildKeysAsync(PendingAccountsPath, cancellationToken);
        return keys.Where(key => Guid.TryParseExact(key, "N", out _))
            .Select(key => Guid.ParseExact(key, "N")).ToArray();
    }

    public async Task<string?> RecoverPendingPageAsync(string? before, CancellationToken cancellationToken = default)
    {
        var page = await database.GetLastByKeyAsync<JsonElement>("wallets", 51, before, cancellationToken);
        var rows = page.Where(item => before is null || string.CompareOrdinal(item.Key, before) < 0)
            .OrderByDescending(item => item.Key, StringComparer.Ordinal).Take(50).ToArray();
        foreach (var (key, record) in rows)
            if (record.ValueKind == JsonValueKind.Object &&
                record.TryGetProperty("dailyTaskEvents", out var events) &&
                events.ValueKind is not (JsonValueKind.Null or JsonValueKind.Undefined) &&
                Guid.TryParseExact(key, "N", out _))
                await database.TryCreateAsync($"{PendingAccountsPath}/{key}", Guid.NewGuid().ToString("N"), cancellationToken);
        return rows.Length == 50 ? rows[^1].Key : null;
    }

    private async Task<bool> IsRegisteredMemberAsync(Guid accountId, CancellationToken cancellationToken) =>
        await database.GetAsync<FirebaseAccountRecord>($"accounts/{accountId:N}", cancellationToken) is
            { IsGuest: false, IsBot: false };

    private static string EventKey(string id) =>
        Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(id))).ToLowerInvariant();

    public static string Key(DateOnly period) => period.ToString("yyyyMMdd", CultureInfo.InvariantCulture);

    public static FirebaseDailyTaskProgress NewProgress(DateOnly period)
    {
        var zone = TimeZoneInfo.FindSystemTimeZoneById(
            OperatingSystem.IsWindows() ? "Turkey Standard Time" : "Europe/Istanbul");
        var local = period.ToDateTime(new TimeOnly(12, 0), DateTimeKind.Unspecified);
        return new FirebaseDailyTaskProgress
        {
            ActiveSince = new DateTimeOffset(TimeZoneInfo.ConvertTimeToUtc(local, zone)).ToUnixTimeMilliseconds()
        };
    }
}
