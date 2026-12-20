using WatchTogether.Infrastructure.Persistence;

namespace WatchTogether.Api.Realtime;

public sealed class GameVisibilityService(FirebaseRealtimeDatabase database)
{
    private const string Path = "settings/gameVisibility";
    private static readonly IReadOnlyDictionary<string, bool> Defaults = new Dictionary<string, bool>
    {
        ["element-parkour"] = false,
        ["backgammon"] = true,
        ["memory-match"] = true,
        ["taboo"] = true,
        ["batak"] = true,
        ["pisti"] = true,
        ["draw-guess"] = true,
        ["team-quiz"] = true,
        ["team-ludo"] = true,
        ["word-chain"] = true,
        ["okey101"] = true,
    };

    public static bool IsKnown(string game) => Defaults.ContainsKey(game);

    public async Task<Dictionary<string, bool>> GetAsync(CancellationToken cancellationToken = default)
    {
        var saved = await database.GetAsync<Dictionary<string, bool>>(Path, cancellationToken);
        return Defaults.ToDictionary(entry => entry.Key,
            entry => saved is not null && saved.TryGetValue(entry.Key, out var visible) ? visible : entry.Value);
    }

    public async Task SetAsync(string game, bool visible, CancellationToken cancellationToken = default)
    {
        if (!IsKnown(game)) throw new ArgumentException("Bilinmeyen oyun.", nameof(game));
        await database.PatchRootAsync(new Dictionary<string, object?> { [$"{Path}/{game}"] = visible }, cancellationToken);
    }
}
