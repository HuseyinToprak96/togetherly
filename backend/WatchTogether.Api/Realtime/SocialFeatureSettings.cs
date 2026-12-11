using WatchTogether.Infrastructure.Persistence;

namespace WatchTogether.Api.Realtime;

public sealed record SocialTariff(int Price, int? DurationMinutes);

public sealed class SocialFeatureSettings(FirebaseRealtimeDatabase database)
{
    private const string Path = "settings/socialFeatures";
    public const string Calls = "private-calls";
    public const string Pokes = "pokes";
    public const string Messages = "direct-messages";
    public const string FriendRequests = "friend-requests";
    private static readonly string[] Features = [Calls, Pokes, Messages, FriendRequests];

    public SemaphoreSlim ChangeGate { get; } = new(1, 1);
    public static bool IsKnown(string feature) => Features.Contains(feature);

    public async Task<Dictionary<string, bool>> GetAsync(CancellationToken cancellationToken = default)
    {
        var saved = await database.GetAsync<Dictionary<string, bool>>(Path, cancellationToken);
        return Features.ToDictionary(feature => feature,
            feature => saved is null || !saved.TryGetValue(feature, out var enabled) || enabled);
    }

    public async Task<bool> IsEnabledAsync(string feature, CancellationToken cancellationToken = default)
    {
        if (!IsKnown(feature)) throw new ArgumentException("Bilinmeyen özellik.", nameof(feature));
        return await database.GetAsync<bool?>($"{Path}/{feature}", cancellationToken) ?? true;
    }

    public async Task SetAsync(string feature, bool enabled)
    {
        if (!IsKnown(feature)) throw new ArgumentException("Bilinmeyen özellik.", nameof(feature));
        await database.PatchRootAsync(new Dictionary<string, object?> { [$"{Path}/{feature}"] = enabled });
    }

    public Task<int?> GetCallDurationAsync(CancellationToken cancellationToken = default) =>
        database.GetAsync<int?>("settings/privateCallDurationMinutes", cancellationToken);

    public Task SetCallDurationAsync(int? durationMinutes) =>
        database.PatchRootAsync(new Dictionary<string, object?>
        {
            ["settings/privateCallDurationMinutes"] = durationMinutes
        });

    public async Task<SocialTariff> GetTariffAsync(string feature, CancellationToken cancellationToken = default)
    {
        if (!IsKnown(feature)) throw new ArgumentException("Bilinmeyen özellik.", nameof(feature));
        var tariff = await database.GetAsync<SocialTariff>($"settings/socialTariffs/{feature}", cancellationToken);
        var duration = feature == Calls
            ? await GetCallDurationAsync(cancellationToken)
            : tariff?.DurationMinutes;
        var result = new SocialTariff(tariff?.Price ?? 0, duration);
        if (result.Price is < 0 or > 1000000 || result.DurationMinutes is <= 0 or > 43200 ||
            (feature is Pokes or FriendRequests && result.DurationMinutes is not null))
            throw new InvalidOperationException("Sosyal ücret ayarları geçersiz.");
        return result;
    }

    public async Task<Dictionary<string, SocialTariff>> GetTariffsAsync(CancellationToken cancellationToken = default)
    {
        var tariffs = await Task.WhenAll(Features.Select(feature => GetTariffAsync(feature, cancellationToken)));
        return Features.Select((feature, index) => (feature, tariff: tariffs[index]))
            .ToDictionary(item => item.feature, item => item.tariff);
    }

    public Task SetTariffAsync(string feature, SocialTariff tariff)
    {
        if (!IsKnown(feature) || tariff.Price is < 0 or > 1000000 ||
            tariff.DurationMinutes is <= 0 or > 43200 ||
            (feature is Pokes or FriendRequests && tariff.DurationMinutes is not null))
            throw new ArgumentException("Sosyal ücret ayarları geçersiz.");
        var updates = new Dictionary<string, object?> { [$"settings/socialTariffs/{feature}"] = tariff };
        if (feature == Calls) updates["settings/privateCallDurationMinutes"] = tariff.DurationMinutes;
        return database.PatchRootAsync(updates);
    }
}
