using WatchTogether.Infrastructure.Persistence;

namespace WatchTogether.Api.Realtime;

public sealed record RoomTheme(string Id, string Name, bool Uploaded = false, string? ContentType = null, int Price = 0, int Order = 0, bool IsDark = true);
public sealed record RoomThemeSettings(int Price, int Order, bool? IsDark = null);
public sealed record RoomThemeCatalog(bool Enabled, IReadOnlyList<RoomTheme> Themes);

public sealed class RoomThemeService(FirebaseRealtimeDatabase database)
{
    private const string Root = "settings/roomThemes";
    private const int MaximumUploads = 32;
    public SemaphoreSlim ChangeGate { get; } = new(1, 1);
    public static readonly RoomTheme[] BuiltIn =
    [
        new("aurora", "Kuzey Işıkları"), new("sunset", "Gün Batımı"),
        new("ocean", "Derin Okyanus"), new("forest", "Gece Ormanı"),
        new("cosmos", "Yıldız Tozu"), new("rose", "Gül Bahçesi"),
        new("golden", "Altın Saat"), new("lavender", "Lavanta Düşü"),
        new("rain", "Yağmurlu Gece"), new("ember", "Kor Ateşi"),
        new("midnight", "Ay Işığı"), new("mountain", "Dağ Manzarası"),
        new("sakura", "Kiraz Çiçeği"), new("artdeco", "Geometrik Zarafet"),
        new("waves", "Mercan Dalgaları"), new("night-lounge", "Gece Salonu"),
        new("cloud-dawn", "Bulutların Üstünde Şafak"),
        new("moonlit-lake", "Ay Işığında Göl"),
        new("ocean-depths", "Okyanus Derinlikleri"),
        new("lakeside-patio", "Göl Kenarı Terası"),
        new("moonlit-retreat", "Ay Işığında Lüks Villa")
    ];

    public async Task<RoomThemeCatalog> GetAsync(CancellationToken cancellationToken = default)
    {
        var enabled = await database.GetAsync<bool?>($"{Root}/enabled", cancellationToken) ?? true;
        var removed = await database.GetAsync<Dictionary<string, bool>>($"{Root}/removed", cancellationToken) ?? new();
        var uploaded = await database.GetAsync<Dictionary<string, RoomTheme>>($"{Root}/uploads", cancellationToken) ?? new();
        var settings = await database.GetAsync<Dictionary<string, RoomThemeSettings>>($"{Root}/options", cancellationToken) ?? new();
        var available = BuiltIn.Where(theme => !removed.GetValueOrDefault(theme.Id))
            .Concat(uploaded.Values.OrderBy(theme => theme.Name)).Select((theme, index) =>
            {
                var options = settings.GetValueOrDefault(theme.Id);
                if (options is not null && (options.Price is < 0 or > 1000000 || options.Order is < 0 or > 1000000))
                    throw new InvalidOperationException("Oda tema ayarları geçersiz.");
                return theme with { Price = options?.Price ?? 0, Order = options?.Order ?? index, IsDark = options?.IsDark ?? true };
            }).OrderBy(theme => theme.Order).ThenBy(theme => theme.Name).ToArray();
        return new RoomThemeCatalog(enabled, available);
    }

    public Task SetEnabledAsync(bool enabled, CancellationToken cancellationToken) =>
        database.PatchRootAsync(new Dictionary<string, object?> { [$"{Root}/enabled"] = enabled }, cancellationToken);

    public Task SetOptionsAsync(string id, RoomThemeSettings settings, CancellationToken cancellationToken) =>
        database.PatchRootAsync(new Dictionary<string, object?> { [$"{Root}/options/{id}"] = settings }, cancellationToken);

    public async Task<RoomTheme> AddAsync(string name, string contentType, byte[] image, CancellationToken cancellationToken)
    {
        var uploaded = await database.GetAsync<Dictionary<string, RoomTheme>>($"{Root}/uploads", cancellationToken) ?? new();
        if (uploaded.Count >= MaximumUploads) throw new ArgumentException($"En fazla {MaximumUploads} görsel tema eklenebilir.");
        var theme = new RoomTheme($"upload-{Guid.NewGuid():N}", name, true, contentType);
        await database.PatchRootAsync(new Dictionary<string, object?>
        {
            [$"{Root}/uploads/{theme.Id}"] = theme,
            [$"{Root}/images/{theme.Id}"] = Convert.ToBase64String(image)
        }, cancellationToken);
        return theme;
    }

    public async Task<bool> RemoveAsync(string id, CancellationToken cancellationToken)
    {
        var theme = (await GetAsync(cancellationToken)).Themes.FirstOrDefault(item => item.Id == id);
        if (theme is null) return false;
        var updates = theme.Uploaded
            ? new Dictionary<string, object?> { [$"{Root}/uploads/{id}"] = null, [$"{Root}/images/{id}"] = null }
            : new Dictionary<string, object?> { [$"{Root}/removed/{id}"] = true };
        await database.PatchRootAsync(updates, cancellationToken);
        return true;
    }

    public async Task<(RoomTheme Theme, string Image)?> GetImageAsync(string id, CancellationToken cancellationToken)
    {
        var theme = (await GetAsync(cancellationToken)).Themes.FirstOrDefault(item => item.Id == id && item.Uploaded);
        if (theme is null) return null;
        var image = await database.GetAsync<string>($"{Root}/images/{id}", cancellationToken);
        return image is null ? null : (theme, image);
    }
}
