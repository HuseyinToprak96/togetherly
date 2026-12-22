using WatchTogether.Infrastructure.Persistence;

namespace WatchTogether.Api.Realtime;

public sealed record MemoryMatchSettings(int RoundDurationSeconds = 90);

public sealed class MemoryMatchSettingsService(FirebaseRealtimeDatabase database)
{
    private const string Path = "settings/memory-match";
    public static MemoryMatchSettings Defaults { get; } = new();

    public async Task<MemoryMatchSettings> GetAsync(CancellationToken cancellationToken = default)
    {
        var saved = await database.GetAsync<MemoryMatchSettings>(Path, cancellationToken);
        var result = saved ?? Defaults;
        if (!IsValid(result)) throw new InvalidOperationException("Eşini Bul ayarları geçersiz.");
        return result;
    }

    public async Task SetAsync(MemoryMatchSettings settings, CancellationToken cancellationToken = default)
    {
        if (!IsValid(settings)) throw new ArgumentException("Eşini Bul ayarları geçersiz.");
        await database.PatchRootAsync(new Dictionary<string, object?> { [Path] = settings }, cancellationToken);
    }

    public static bool IsValid(MemoryMatchSettings? settings) =>
        settings is { RoundDurationSeconds: >= 30 and <= 600 };
}
