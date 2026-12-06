using System.Globalization;
using WatchTogether.Infrastructure.Persistence;

namespace WatchTogether.Api.Realtime;

public sealed class RoomUsageLimitException(string message) : Exception(message) { }

public sealed class RoomUsageService(FirebaseRealtimeDatabase database, GoldWalletService wallet)
{
    private const int DailyPublicJoinLimit = 20;
    private const int DailyTimeExtensionLimit = 10;

    public async Task<FirebaseDailyRoomUsageRecord> RecordPublicJoinAsync(Guid accountId) =>
        await wallet.RecordDailyUsageAsync(accountId, DailyPublicJoinLimit, extendTime: false)
        ?? await IncrementAsync(accountId, DailyPublicJoinLimit, extendTime: false);

    public async Task<FirebaseDailyRoomUsageRecord> RecordTimeExtensionAsync(Guid accountId) =>
        await wallet.RecordDailyUsageAsync(accountId, DailyTimeExtensionLimit, extendTime: true)
        ?? await IncrementAsync(accountId, DailyTimeExtensionLimit, extendTime: true);

    public async Task<FirebaseDailyRoomUsageRecord> GetTodayUsageAsync(Guid accountId) =>
        await wallet.GetTodayUsageAsync(accountId)
        ?? await database.GetAsync<FirebaseDailyRoomUsageRecord>($"dailyRoomUsage/{accountId:N}/{TurkeyDay()}") ?? new();

    private async Task<FirebaseDailyRoomUsageRecord> IncrementAsync(Guid accountId, int limit, bool extendTime)
    {
        var path = $"dailyRoomUsage/{accountId:N}/{TurkeyDay()}";
        while (true)
        {
            try
            {
                return await database.UpdateAsync<FirebaseDailyRoomUsageRecord>(path, usage =>
                {
                    var count = extendTime ? usage.TimeExtensions : usage.PublicRoomJoins;
                    if (count >= limit)
                    {
                        var detail = extendTime
                            ? "Bugünkü 10 ücretsiz süre uzatma hakkını kullandın."
                            : "Bugünkü 20 ücretsiz herkese açık oda katılım hakkını kullandın.";
                        throw new RoomUsageLimitException(detail);
                    }

                    if (extendTime) usage.TimeExtensions++;
                    else usage.PublicRoomJoins++;
                    return usage;
                });
            }
            catch (KeyNotFoundException)
            {
                var initial = new FirebaseDailyRoomUsageRecord
                {
                    PublicRoomJoins = extendTime ? 0 : 1,
                    TimeExtensions = extendTime ? 1 : 0
                };
                if (await database.TryCreateAsync(path, initial)) return initial;
            }
        }
    }

    private static string TurkeyDay()
    {
        var zone = TimeZoneInfo.FindSystemTimeZoneById(
            OperatingSystem.IsWindows() ? "Turkey Standard Time" : "Europe/Istanbul");
        return TimeZoneInfo.ConvertTime(DateTimeOffset.UtcNow, zone).ToString("yyyyMMdd", CultureInfo.InvariantCulture);
    }
}
