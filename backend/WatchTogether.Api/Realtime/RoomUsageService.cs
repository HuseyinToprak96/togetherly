using System.Globalization;
using WatchTogether.Api.Moderation;
using WatchTogether.Infrastructure.Persistence;

namespace WatchTogether.Api.Realtime;

public sealed class RoomUsageLimitException(string message) : Exception(message) { }

public sealed class RoomUsageService(FirebaseRealtimeDatabase database, GoldWalletService wallet,
    SocialFeatureSettings features, ModerationService moderation)
{
    public async Task<FirebaseDailyRoomUsageRecord> RecordVoiceJoinAsync(Guid accountId, int? expectedPrice = null)
    {
        var price = moderation.IsAdmin(accountId) ? 0 : (await features.GetEffectiveOperationTariffsAsync()).VoiceEntry;
        var limits = await features.GetDailyRoomUsageLimitsAsync();
        return await wallet.RecordDailyUsageAsync(accountId, limits.VoiceJoins, extendTime: false, price, expectedPrice)
            ?? await IncrementAsync(accountId, limits.VoiceJoins, extendTime: false, price);
    }

    public async Task<FirebaseDailyRoomUsageRecord> RecordTimeExtensionAsync(Guid accountId, int? expectedPrice = null)
    {
        var price = moderation.IsAdmin(accountId) ? 0 : (await features.GetEffectiveOperationTariffsAsync()).TimeExtension;
        var limits = await features.GetDailyRoomUsageLimitsAsync();
        return await wallet.RecordDailyUsageAsync(accountId, limits.TimeExtensions, extendTime: true, price, expectedPrice)
            ?? await IncrementAsync(accountId, limits.TimeExtensions, extendTime: true, price);
    }

    public async Task<FirebaseDailyRoomUsageRecord> GetTodayUsageAsync(Guid accountId) =>
        await wallet.GetTodayUsageAsync(accountId)
        ?? await database.GetAsync<FirebaseDailyRoomUsageRecord>($"dailyRoomUsage/{accountId:N}/{TurkeyDay()}") ?? new();

    private async Task<FirebaseDailyRoomUsageRecord> IncrementAsync(Guid accountId, int limit, bool extendTime, int price)
    {
        var path = $"dailyRoomUsage/{accountId:N}/{TurkeyDay()}";
        while (true)
        {
            try
            {
                return await database.UpdateAsync<FirebaseDailyRoomUsageRecord>(path, usage =>
                {
                    var count = extendTime ? usage.TimeExtensions : usage.PublicRoomJoins;
                    var extra = extendTime ? usage.ExtraTimeExtensions : usage.ExtraVoiceJoins;
                    if ((long)count >= (long)limit + extra && price > 0)
                    {
                        var detail = extendTime
                            ? $"Bugünkü {limit} ücretsiz süre uzatma hakkını kullandın."
                            : $"Bugünkü {limit} ücretsiz sese çıkış hakkını kullandın.";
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
