using System.Globalization;
using System.Text.RegularExpressions;
using WatchTogether.Infrastructure.Persistence;

namespace WatchTogether.Api.Realtime;

public sealed record ActivityAuditEntry(
    string Id, long Timestamp, Guid? AccountId, string? AccountName, Guid? RoomId,
    string? RoomName, string Source, string Action, string Outcome, int? StatusCode);

public sealed record ActivityAuditPage(ActivityAuditEntry[] Entries, string? NextCursor, long WriteFailures);
public sealed record ActivityAuditFilters(Dictionary<string, string> Users, Dictionary<string, string> Rooms);
public sealed record DailyRoomUsage(int Joins, int UniqueUsers);

public sealed class ActivityAuditService(FirebaseRealtimeDatabase database, ILogger<ActivityAuditService> logger)
{
    private long _writeFailures;
    public long WriteFailures => Interlocked.Read(ref _writeFailures);

    public async Task<bool> RecordAsync(Guid? accountId, string? accountName, Guid? roomId, string? roomName,
        string source, string action, string outcome, int? statusCode = null)
    {
        var now = DateTimeOffset.UtcNow;
        var key = $"{now.ToUnixTimeMilliseconds():D13}-{Guid.NewGuid():N}";
        var entry = new ActivityAuditEntry(key, now.ToUnixTimeMilliseconds(), accountId,
            Trim(accountName, 100), roomId, Trim(roomName, 100), source, action, outcome, statusCode);
        var day = now.ToString("yyyyMMdd", CultureInfo.InvariantCulture);
        var updates = new Dictionary<string, object?>();
        foreach (var index in Indexes(accountId, roomId))
        {
            updates[$"activityAudit/{day}/{index}/all/{key}"] = entry;
            if (outcome == "error") updates[$"activityAudit/{day}/{index}/errors/{key}"] = entry;
        }
        if (accountId is { } userId && entry.AccountName is { } userName)
            updates[$"activityAudit/{day}/directory/users/{userId:N}"] = userName;
        if (roomId is { } room && entry.RoomName is { } name)
            updates[$"activityAudit/{day}/directory/rooms/{room:N}"] = name;
        try
        {
            using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(5));
            await database.PatchRootAsync(updates, timeout.Token);
            return true;
        }
        catch (Exception exception)
        {
            Interlocked.Increment(ref _writeFailures);
            logger.LogError(exception, "Activity audit write failed for {Source} {Action}", source, action);
            return false;
        }
    }

    public async Task<ActivityAuditFilters> GetFiltersAsync(DateOnly date, CancellationToken cancellationToken)
    {
        var today = DateOnly.FromDateTime(DateTime.UtcNow);
        if (date > today || date < today.AddDays(-89)) throw new ArgumentOutOfRangeException(nameof(date));
        var day = date.ToString("yyyyMMdd", CultureInfo.InvariantCulture);
        var users = database.GetAsync<Dictionary<string, string>>($"activityAudit/{day}/directory/users", cancellationToken);
        var rooms = database.GetAsync<Dictionary<string, string>>($"activityAudit/{day}/directory/rooms", cancellationToken);
        await Task.WhenAll(users, rooms);
        return new ActivityAuditFilters(await users ?? [], await rooms ?? []);
    }

    public async Task<Dictionary<string, DailyRoomUsage>> GetRoomUsageAsync(
        DateOnly from, DateOnly to, CancellationToken cancellationToken)
    {
        var today = DateOnly.FromDateTime(DateTime.UtcNow);
        if (from > to || to > today || from < today.AddDays(-89) || to.DayNumber - from.DayNumber >= 90)
            throw new ArgumentOutOfRangeException(nameof(from));
        var days = Enumerable.Range(0, to.DayNumber - from.DayNumber + 1)
            .Select(offset => from.AddDays(offset)).ToArray();
        var usages = await Task.WhenAll(days.Select(day => GetDailyRoomUsageAsync(day, cancellationToken)));
        return days.Select((day, index) => new KeyValuePair<string, DailyRoomUsage>(
                day.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture), usages[index]))
            .ToDictionary(item => item.Key, item => item.Value, StringComparer.Ordinal);
    }

    private async Task<DailyRoomUsage> GetDailyRoomUsageAsync(DateOnly day, CancellationToken cancellationToken)
    {
        var dateKey = day.ToString("yyyyMMdd", CultureInfo.InvariantCulture);
        var path = $"activityAudit/{dateKey}/all/all";
        var users = new HashSet<Guid>();
        var joins = 0;
        string? before = null;
        while (true)
        {
            var rows = await database.GetLastByKeyAsync<ActivityAuditEntry>(path, 501, before, cancellationToken);
            var ordered = rows.OrderByDescending(row => row.Key, StringComparer.Ordinal).ToArray();
            if (ordered.Length == 0) break;
            foreach (var row in ordered)
                if (row.Key != before && row.Value.Source == "hub" && row.Value.Action == "RoomHub.JoinRoom" &&
                    row.Value.Outcome == "success" && row.Value.AccountId is { } accountId)
                {
                    joins++;
                    users.Add(accountId);
                }
            if (ordered.Length < 501) break;
            before = ordered[^1].Key;
        }
        return new DailyRoomUsage(joins, users.Count);
    }

    public async Task<ActivityAuditPage> QueryAsync(DateOnly date, Guid? accountId, Guid? roomId,
        bool errorsOnly, string? cursor, CancellationToken cancellationToken, string? source = null, string? action = null)
    {
        var today = DateOnly.FromDateTime(DateTime.UtcNow);
        if (date > today || date < today.AddDays(-89)) throw new ArgumentOutOfRangeException(nameof(date));
        if (cursor is not null && !Regex.IsMatch(cursor, @"^\d{13}-[0-9a-f]{32}$"))
            throw new ArgumentException("Geçersiz sayfa anahtarı.", nameof(cursor));
        var index = Indexes(accountId, roomId).Last();
        var day = date.ToString("yyyyMMdd", CultureInfo.InvariantCulture);
        const int pageSize = 100;
        var path = $"activityAudit/{day}/{index}/{(errorsOnly ? "errors" : "all")}";
        var entries = new List<ActivityAuditEntry>(pageSize + 1);
        var before = cursor;
        var hasMore = false;
        while (entries.Count <= pageSize)
        {
            var rows = await database.GetLastByKeyAsync<ActivityAuditEntry>(path, pageSize + 1, before, cancellationToken);
            var ordered = rows.Where(row => row.Key != before)
                .OrderByDescending(row => row.Key, StringComparer.Ordinal).ToArray();
            if (ordered.Length == 0) break;
            foreach (var row in ordered)
            {
                if ((source is null || row.Value.Source == source) &&
                    (action is null || row.Value.Action.Contains(action, StringComparison.OrdinalIgnoreCase)))
                {
                    entries.Add(row.Value);
                    if (entries.Count > pageSize)
                    {
                        hasMore = true;
                        break;
                    }
                }
            }
            if (hasMore || ordered.Length < pageSize + 1) break;
            before = ordered[^1].Key;
        }
        var page = entries.Take(pageSize).ToArray();
        return new ActivityAuditPage(page, hasMore && page.Length > 0 ? page[^1].Id : null, WriteFailures);
    }

    public async Task DeleteExpiredAsync(CancellationToken cancellationToken)
    {
        var today = DateOnly.FromDateTime(DateTime.UtcNow);
        foreach (var key in await database.GetChildKeysAsync("activityAudit", cancellationToken))
            if (DateOnly.TryParseExact(key, "yyyyMMdd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var date) &&
                date < today.AddDays(-89))
                await database.DeleteAsync($"activityAudit/{key}", cancellationToken);
    }

    private static IEnumerable<string> Indexes(Guid? accountId, Guid? roomId)
    {
        yield return "all";
        if (accountId is { } account) yield return $"users/{account:N}";
        if (roomId is { } room) yield return $"rooms/{room:N}";
        if (accountId is { } user && roomId is { } roomForUser) yield return $"userRooms/{user:N}/{roomForUser:N}";
    }

    private static string? Trim(string? text, int length) =>
        string.IsNullOrWhiteSpace(text) ? null : text[..Math.Min(text.Length, length)];
}

public sealed class ActivityAuditCleanupService(
    ActivityAuditService audit, GameAnalyticsService gameAnalytics,
    RoomUsageAnalyticsService roomUsageAnalytics, ILogger<ActivityAuditCleanupService> logger) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                await audit.DeleteExpiredAsync(stoppingToken);
                await gameAnalytics.DeleteExpiredAsync(stoppingToken);
                await roomUsageAnalytics.DeleteExpiredAsync(stoppingToken);
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested) { break; }
            catch (Exception exception) { logger.LogError(exception, "Expired activity audit cleanup failed."); }
            await Task.Delay(TimeSpan.FromHours(6), stoppingToken);
        }
    }
}
