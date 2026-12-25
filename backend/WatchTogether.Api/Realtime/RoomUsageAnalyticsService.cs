using System.Globalization;
using WatchTogether.Infrastructure.Persistence;

namespace WatchTogether.Api.Realtime;

public sealed record RoomUsageSample(long SampledAt, int Rooms, int Occupants, int PublicOccupants, int PrivateOccupants);
public sealed record DailyRoomOccupancy(int AverageOccupants, int PeakOccupants, int AverageRooms, int PeakRooms);
public sealed record DailyPuzzleMetric(
    string Game, int Attempts, int Completions, int UniquePlayers, long AverageCompletionMilliseconds);

public sealed class RoomUsageAnalyticsService(FirebaseRealtimeDatabase database, RoomPresence presence,
    ILogger<RoomUsageAnalyticsService> logger)
{
    private const int RetentionDays = 90;
    private const long SampleIntervalMilliseconds = 5 * 60 * 1000;

    public async Task RecordSnapshotAsync(CancellationToken cancellationToken)
    {
        var now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        var bucket = now / SampleIntervalMilliseconds * SampleIntervalMilliseconds;
        var rooms = presence.Rooms.Where(room => !room.IsAdminControlRoom).ToArray();
        var occupants = 0;
        var publicOccupants = 0;
        var privateOccupants = 0;
        var activeRooms = 0;
        foreach (var room in rooms)
        {
            int members;
            lock (room.Sync) members = room.IsClosed ? 0 : room.Members.Count;
            if (members == 0) continue;
            activeRooms++;
            occupants += members;
            if (room.IsPublic) publicOccupants += members;
            else privateOccupants += members;
        }

        var day = DateTimeOffset.FromUnixTimeMilliseconds(bucket).UtcDateTime.ToString("yyyyMMdd", CultureInfo.InvariantCulture);
        var key = $"{bucket:D13}";
        try
        {
            await database.PatchRootAsync(new Dictionary<string, object?>
            {
                [$"roomUsageAnalytics/{day}/samples/{key}"] =
                    new RoomUsageSample(bucket, activeRooms, occupants, publicOccupants, privateOccupants)
            }, cancellationToken);
        }
        catch (Exception exception)
        {
            logger.LogError(exception, "Room usage analytics snapshot failed for {Day}", day);
        }
    }

    public async Task<Dictionary<string, DailyRoomOccupancy>> GetDailyOccupancyAsync(
        DateOnly from, DateOnly to, CancellationToken cancellationToken)
    {
        ValidateRange(from, to);
        var dates = Enumerable.Range(0, to.DayNumber - from.DayNumber + 1)
            .Select(offset => from.AddDays(offset)).ToArray();
        var metrics = await Task.WhenAll(dates.Select(date => GetDayAsync(date, cancellationToken)));
        return dates.Select((date, index) => new KeyValuePair<string, DailyRoomOccupancy>(
                date.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture), metrics[index]))
            .ToDictionary(item => item.Key, item => item.Value, StringComparer.Ordinal);
    }

    public async Task<Dictionary<string, DailyPuzzleMetric>> GetDailyPuzzleMetricsAsync(
        DateOnly from, DateOnly to, CancellationToken cancellationToken)
    {
        ValidateRange(from, to);
        var dates = Enumerable.Range(0, to.DayNumber - from.DayNumber + 1)
            .Select(offset => from.AddDays(offset)).ToArray();
        var periods = Enumerable.Range(-1, dates.Length + 1).Select(offset => from.AddDays(offset))
            .Select(date => DailyTaskRules.PeriodKey(
            new DateTimeOffset(date.ToDateTime(new TimeOnly(12, 0), DateTimeKind.Utc))))
            .Distinct(StringComparer.Ordinal).ToArray();
        var start = new DateTimeOffset(from.ToDateTime(TimeOnly.MinValue, DateTimeKind.Utc)).ToUnixTimeMilliseconds();
        var end = new DateTimeOffset(to.AddDays(1).ToDateTime(TimeOnly.MinValue, DateTimeKind.Utc)).ToUnixTimeMilliseconds();
        using var concurrency = new SemaphoreSlim(8, 8);
        var reads = (from game in new[] { "zip", "sudoku" }
                 from period in periods
                 select (game, period)).ToArray();
        var readResults = await Task.WhenAll(reads.Select(async item =>
        {
            await concurrency.WaitAsync(cancellationToken);
            try { return (item.game, Attempts: await ReadAttemptsAsync(item.game, item.period)); }
            finally { concurrency.Release(); }
        }));
        var result = new Dictionary<string, DailyPuzzleMetric>(StringComparer.Ordinal);
        foreach (var game in new[] { "zip", "sudoku" })
        {
            var attempts = readResults.Where(item => item.game == game).SelectMany(item => item.Attempts)
                .Where(attempt => attempt.AccountId != Guid.Empty &&
                    attempt.StartedAt >= start && attempt.StartedAt < end).ToArray();
            var completed = attempts.Where(attempt => attempt.ElapsedMilliseconds is > 0).ToArray();
            result[game] = new DailyPuzzleMetric(game, attempts.Length, completed.Length,
                attempts.Select(attempt => attempt.AccountId).Distinct().Count(),
                completed.Length == 0 ? 0 : (long)completed.Average(attempt => attempt.ElapsedMilliseconds!.Value));
        }
        return result;

        async Task<DailyGameAttempt[]> ReadAttemptsAsync(string game, string period) =>
            (await database.GetAsync<Dictionary<string, DailyGameAttempt>>(
            DailyGameService.AttemptsPath(period, game), cancellationToken))?.Values.ToArray() ?? [];
    }

    public async Task DeleteExpiredAsync(CancellationToken cancellationToken)
    {
        var cutoff = DateOnly.FromDateTime(DateTime.UtcNow).AddDays(-(RetentionDays - 1));
        foreach (var key in await database.GetChildKeysAsync("roomUsageAnalytics", cancellationToken))
            if (DateOnly.TryParseExact(key, "yyyyMMdd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var date) &&
                date < cutoff)
                await database.DeleteAsync($"roomUsageAnalytics/{key}", cancellationToken);
    }

    private async Task<DailyRoomOccupancy> GetDayAsync(DateOnly date, CancellationToken cancellationToken)
    {
        var day = date.ToString("yyyyMMdd", CultureInfo.InvariantCulture);
        var samples = new List<RoomUsageSample>();
        string? before = null;
        while (true)
        {
            var rows = await database.GetLastByKeyAsync<RoomUsageSample>(
                $"roomUsageAnalytics/{day}/samples", 501, before, cancellationToken);
            var ordered = rows.OrderByDescending(row => row.Key, StringComparer.Ordinal).ToArray();
            if (ordered.Length == 0) break;
            samples.AddRange(ordered.Where(row => row.Key != before).Select(row => row.Value));
            if (ordered.Length < 501) break;
            before = ordered[^1].Key;
        }
        return samples.Count == 0
            ? new DailyRoomOccupancy(0, 0, 0, 0)
            : new DailyRoomOccupancy(
                (int)Math.Round(samples.Average(sample => sample.Occupants)),
                samples.Max(sample => sample.Occupants),
                (int)Math.Round(samples.Average(sample => sample.Rooms)),
                samples.Max(sample => sample.Rooms));
    }

    private static void ValidateRange(DateOnly from, DateOnly to)
    {
        var today = DateOnly.FromDateTime(DateTime.UtcNow);
        if (from > to || to > today || from < today.AddDays(-(RetentionDays - 1)) ||
            to.DayNumber - from.DayNumber >= RetentionDays)
            throw new ArgumentOutOfRangeException(nameof(from), "Tarih aralığı son 90 gün içinde olmalı.");
    }
}

public sealed class RoomUsageAnalyticsSamplingService(
    RoomUsageAnalyticsService analytics, ILogger<RoomUsageAnalyticsSamplingService> logger) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        while (!stoppingToken.IsCancellationRequested)
        {
            try { await analytics.RecordSnapshotAsync(stoppingToken); }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested) { break; }
            catch (Exception exception) { logger.LogError(exception, "Room usage analytics sampling failed."); }
            await Task.Delay(TimeSpan.FromMinutes(5), stoppingToken);
        }
    }
}
