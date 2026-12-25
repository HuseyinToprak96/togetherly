using WatchTogether.Infrastructure.Persistence;

namespace WatchTogether.Infrastructure;

public sealed record RoomCreationCooldownRecord(long Until);

public static class RoomCreationCooldown
{
    public const long DurationMilliseconds = 30_000;

    private static string Path(Guid accountId) => $"roomCreationCooldowns/{accountId:N}";

    public static async Task<long?> GetActiveUntilAsync(
        FirebaseRealtimeDatabase database, Guid accountId, long now)
    {
        var cooldown = await database.GetAsync<RoomCreationCooldownRecord>(Path(accountId));
        return cooldown?.Until > now ? cooldown.Until : null;
    }

    public static async Task StartAsync(FirebaseRealtimeDatabase database, Guid accountId, long now)
    {
        var path = Path(accountId);
        var until = now + DurationMilliseconds;
        if (await database.TryCreateAsync(path, new RoomCreationCooldownRecord(until))) return;
        await database.UpdateAsync<RoomCreationCooldownRecord>(path, current =>
            current with { Until = Math.Max(current.Until, until) });
    }

    public static string GetMessage(long until, long now) =>
        $"Yeni oda açmak için {Math.Max(1, (long)Math.Ceiling((until - now) / 1000d))} saniye beklemelisin.";
}
