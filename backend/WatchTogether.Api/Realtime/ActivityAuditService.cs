using System.Globalization;
using System.Text.RegularExpressions;
using WatchTogether.Infrastructure.Persistence;

namespace WatchTogether.Api.Realtime;

public sealed record ActivityAuditEntry(
    string Id, long Timestamp, Guid? AccountId, string? AccountName, Guid? RoomId,
    string? RoomName, string Source, string Action, string Outcome, int? StatusCode);

public sealed record ActivityAuditPage(ActivityAuditEntry[] Entries, string? NextCursor, long WriteFailures);
public sealed record ActivityAuditFilters(Dictionary<string, string> Users, Dictionary<string, string> Rooms);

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

    public async Task<ActivityAuditPage> QueryAsync(DateOnly date, Guid? accountId, Guid? roomId,
        bool errorsOnly, string? cursor, CancellationToken cancellationToken)
    {
        var today = DateOnly.FromDateTime(DateTime.UtcNow);
        if (date > today || date < today.AddDays(-89)) throw new ArgumentOutOfRangeException(nameof(date));
        if (cursor is not null && !Regex.IsMatch(cursor, @"^\d{13}-[0-9a-f]{32}$"))
            throw new ArgumentException("Geçersiz sayfa anahtarı.", nameof(cursor));
        var index = Indexes(accountId, roomId).Last();
        var day = date.ToString("yyyyMMdd", CultureInfo.InvariantCulture);
        const int pageSize = 100;
        var rows = await database.GetLastByKeyAsync<ActivityAuditEntry>(
            $"activityAudit/{day}/{index}/{(errorsOnly ? "errors" : "all")}", pageSize + 2, cursor, cancellationToken);
        var ordered = rows.Where(row => row.Key != cursor).OrderByDescending(row => row.Key, StringComparer.Ordinal).ToArray();
        var page = ordered.Take(pageSize).Select(row => row.Value).ToArray();
        return new ActivityAuditPage(page, ordered.Length > pageSize ? page[^1].Id : null, WriteFailures);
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

public sealed class ActivityAuditCleanupService(ActivityAuditService audit, ILogger<ActivityAuditCleanupService> logger) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        while (!stoppingToken.IsCancellationRequested)
        {
            try { await audit.DeleteExpiredAsync(stoppingToken); }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested) { break; }
            catch (Exception exception) { logger.LogError(exception, "Expired activity audit cleanup failed."); }
            await Task.Delay(TimeSpan.FromHours(6), stoppingToken);
        }
    }
}
