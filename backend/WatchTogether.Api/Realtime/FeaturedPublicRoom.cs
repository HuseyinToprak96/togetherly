using WatchTogether.Infrastructure.Persistence;

namespace WatchTogether.Api.Realtime;

public static class FeaturedPublicRoom
{
    private const string Path = "settings/featuredPublicRoom";

    public static async Task<Guid?> GetAsync(FirebaseRealtimeDatabase database, CancellationToken cancellationToken)
    {
        var value = await database.GetAsync<string>(Path, cancellationToken);
        return Guid.TryParse(value, out var roomId) ? roomId : null;
    }

    public static Task SetAsync(
        FirebaseRealtimeDatabase database, Guid? roomId, CancellationToken cancellationToken) =>
        database.PatchRootAsync(new Dictionary<string, object?>
        {
            [Path] = roomId?.ToString("N"),
        }, cancellationToken);
}
