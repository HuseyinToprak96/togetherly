using WatchTogether.Infrastructure.Persistence;

namespace WatchTogether.Api.Realtime;

public sealed record PrivateGameRoomVisibility(bool Pair = true, bool PublicGroup = true, bool PrivateGroup = true);

public sealed class GameVisibilityService(FirebaseRealtimeDatabase database)
{
    private sealed record SavedRoomVisibility(bool Pair = true, bool PublicGroup = true, bool PrivateGroup = true,
        bool? ColorTurnPair = null, bool? ColorTurnPublicGroup = null);

    private const string Path = "settings/gameVisibility";
    private const string RoomVisibilityPath = "settings/privateGameRoomVisibility";
    public const string TruthOrDare = "truth-or-dare";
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
        [ColorTurnGame.GameId] = true,
    };

    public static bool IsKnown(string game) => Defaults.ContainsKey(game);
    public static bool IsPrivateGame(string game) => IsKnown(game) || game == TruthOrDare;

    public async Task<Dictionary<string, PrivateGameRoomVisibility>> GetRoomVisibilityAsync(
        CancellationToken cancellationToken = default)
    {
        var saved = await database.GetAsync<Dictionary<string, SavedRoomVisibility>>(RoomVisibilityPath, cancellationToken);
        return Defaults.Keys.Append(TruthOrDare).ToDictionary(game => game, game =>
        {
            var visibility = saved?.GetValueOrDefault(game) ?? new SavedRoomVisibility();
            // Older entries stored false for room types that did not yet support Renk Sırası.
            return game == ColorTurnGame.GameId
                ? new PrivateGameRoomVisibility(visibility.ColorTurnPair ?? true, visibility.ColorTurnPublicGroup ?? true, visibility.PrivateGroup)
                : new PrivateGameRoomVisibility(visibility.Pair, visibility.PublicGroup, visibility.PrivateGroup);
        });
    }

    public async Task<bool> IsVisibleInRoomAsync(string game, LiveRoom room, CancellationToken cancellationToken = default)
    {
        if (room.IsAdminControlRoom || room.IsPublic && !room.IsGroupRoom) return true;
        var settings = (await GetRoomVisibilityAsync(cancellationToken))[game];
        return room.IsOneToOne ? settings.Pair : room.IsPublic ? settings.PublicGroup : settings.PrivateGroup;
    }

    public async Task<PrivateGameRoomVisibility> SetRoomVisibilityAsync(string game, PrivateGameRoomVisibility visibility,
        CancellationToken cancellationToken = default)
    {
        if (!IsPrivateGame(game)) throw new ArgumentException("Bilinmeyen oyun.", nameof(game));
        var colorTurn = game == ColorTurnGame.GameId;
        object saved = colorTurn
            ? new SavedRoomVisibility(visibility.Pair, visibility.PublicGroup, visibility.PrivateGroup, visibility.Pair, visibility.PublicGroup)
            : visibility;
        await database.PatchRootAsync(new Dictionary<string, object?> { [$"{RoomVisibilityPath}/{game}"] = saved }, cancellationToken);
        return visibility;
    }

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
