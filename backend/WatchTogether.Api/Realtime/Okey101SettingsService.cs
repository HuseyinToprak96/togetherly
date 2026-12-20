using WatchTogether.Infrastructure.Persistence;

namespace WatchTogether.Api.Realtime;

public sealed class Okey101SettingsService(FirebaseRealtimeDatabase database)
{
    private const string Path = "settings/okey101";
    public static Okey101Ruleset Defaults { get; } = new();

    public async Task<Okey101Ruleset> GetAsync(CancellationToken cancellationToken = default)
    {
        var saved = await database.GetAsync<Okey101Ruleset>(Path, cancellationToken);
        var result = saved ?? Defaults;
        if (!IsValid(result)) throw new InvalidOperationException("101 Okey ayarları geçersiz.");
        return result;
    }

    public async Task SetAsync(Okey101Ruleset settings, CancellationToken cancellationToken = default)
    {
        if (!IsValid(settings)) throw new ArgumentException("101 Okey ayarları geçersiz.");
        await database.PatchRootAsync(new Dictionary<string, object?> { [Path] = settings }, cancellationToken);
    }

    public static bool IsValid(Okey101Ruleset? settings) =>
        settings is not null &&
        settings.OpeningPoints is >= 1 and <= 500 &&
        settings.OpeningPairs is >= 3 and <= 10 &&
        settings.UnopenedPenalty is >= 0 and <= 10000 &&
        settings.WinnerBonus is >= 0 and <= 10000 &&
        settings.Rounds is >= 1 and <= 11;
}
