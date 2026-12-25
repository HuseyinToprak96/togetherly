using WatchTogether.Domain.Entities;
using WatchTogether.Infrastructure.Persistence;

namespace WatchTogether.Api.Realtime;

public sealed class AvatarVisibilityService(FirebaseRealtimeDatabase database)
{
    private const string RemovedPath = "settings/removedAvatars";
    private const string CustomAvatarMetadataPath = "settings/customAvatarMetadata";
    private const string CustomAvatarImagePath = "settings/customAvatarImages";
    private const int MaximumCustomAvatars = 64;

    public async Task<Dictionary<string, string>> GetGroupsAsync(CancellationToken cancellationToken = default)
    {
        var groups = await database.GetAsync<Dictionary<string, string>>("settings/avatarGroups", cancellationToken) ?? new();
        groups.TryAdd("general", "Genel");
        groups.TryAdd("togetherly-crew", "Togetherly Crew");
        return groups;
    }

    public async Task<Dictionary<string, bool>> GetHiddenGroupsAsync(CancellationToken cancellationToken = default) =>
        await database.GetAsync<Dictionary<string, bool>>("settings/hiddenAvatarGroups", cancellationToken) ?? new();

    public async Task<Dictionary<string, int>> GetGroupOrderAsync(CancellationToken cancellationToken = default) =>
        await database.GetAsync<Dictionary<string, int>>("settings/avatarGroupOrder", cancellationToken) ?? new();

    public Task SaveGroupOrderAsync(IReadOnlyList<string> ids, CancellationToken cancellationToken = default) =>
        database.PatchRootAsync(new Dictionary<string, object?>
        {
            ["settings/avatarGroupOrder"] = ids.Select((id, index) => (id, index)).ToDictionary(item => item.id, item => item.index)
        }, cancellationToken);

    public async Task<Dictionary<string, AvatarPresentationOptions>> GetOptionsAsync(CancellationToken cancellationToken = default)
    {
        var options = await database.GetAsync<Dictionary<string, AvatarPresentationOptions>>("settings/avatarOptions", cancellationToken) ?? new();
        foreach (var id in new[] { "night-explorer", "night-explorer-woman" })
            options.TryAdd(id, AvatarPresentationOptions.DefaultFor(id));
        foreach (var id in new[]
        {
            "crew-smile-boy", "crew-wink-girl", "crew-sunglasses-boy", "crew-redhead-girl",
            "crew-bearded-man", "crew-glasses-girl", "crew-curly-boy", "crew-headphones-girl",
            "crew-cap-boy", "crew-blonde-girl", "crew-thoughtful-boy", "crew-red-hoodie-girl",
            "crew-bangs-girl", "crew-curly-smile-boy", "crew-wink-woman", "crew-golden-boy"
        })
            options.TryAdd(id, new("togetherly-crew"));
        return options;
    }

    public async Task<int> GetPriceAsync(string? avatarId, CancellationToken cancellationToken = default) =>
        avatarId is null ? 0 : (await GetOptionsAsync(cancellationToken)).GetValueOrDefault(avatarId)?.Price ?? 0;

    public Task SaveGroupAsync(string id, string name, CancellationToken cancellationToken = default) =>
        database.PatchRootAsync(new Dictionary<string, object?> { [$"settings/avatarGroups/{id}"] = name }, cancellationToken);

    public Task SaveGroupHiddenAsync(string id, bool hidden, CancellationToken cancellationToken = default) =>
        database.PatchRootAsync(new Dictionary<string, object?> { [$"settings/hiddenAvatarGroups/{id}"] = hidden }, cancellationToken);

    public Task SaveOptionsAsync(string avatarId, AvatarPresentationOptions options, CancellationToken cancellationToken = default) =>
        database.PatchRootAsync(new Dictionary<string, object?> { [$"settings/avatarOptions/{avatarId}"] = options }, cancellationToken);

    public sealed class CustomAvatarLimitException() : Exception($"En fazla {MaximumCustomAvatars} özel avatar eklenebilir.");

    public static bool IsUploadedAvatarId(string? avatarId) =>
        avatarId is { Length: 39 } &&
        avatarId.StartsWith("upload-", StringComparison.Ordinal) &&
        Guid.TryParseExact(avatarId[7..], "N", out _);

    public async Task<Dictionary<string, bool>> GetRemovedAsync(CancellationToken cancellationToken = default) =>
        await database.GetAsync<Dictionary<string, bool>>(RemovedPath, cancellationToken) ?? new();

    public async Task<string?> GetAccountAvatarAsync(Guid accountId, CancellationToken cancellationToken = default) =>
        (await database.GetAsync<FirebaseAccountRecord>($"accounts/{accountId:N}", cancellationToken)
            ?? throw new InvalidOperationException("Hesap bulunamadı.")).AvatarId;

    public async Task<Dictionary<string, CustomAvatarMetadata>> GetCustomAvatarsAsync(CancellationToken cancellationToken = default) =>
        await database.GetAsync<Dictionary<string, CustomAvatarMetadata>>(CustomAvatarMetadataPath, cancellationToken) ?? new();

    public async Task<CustomAvatarMetadata?> GetCustomAvatarAsync(string avatarId, CancellationToken cancellationToken = default)
    {
        if (!IsUploadedAvatarId(avatarId)) return null;
        var avatars = await GetCustomAvatarsAsync(cancellationToken);
        return avatars.GetValueOrDefault(avatarId);
    }

    public async Task<string?> GetCustomAvatarImageAsync(string avatarId, CancellationToken cancellationToken = default)
    {
        if (!IsUploadedAvatarId(avatarId)) return null;
        return await database.GetAsync<string>($"{CustomAvatarImagePath}/{avatarId}", cancellationToken);
    }

    public async Task<CustomAvatarMetadata> AddCustomAvatarAsync(
        string name,
        string contentType,
        string imageBase64,
        CancellationToken cancellationToken = default)
    {
        var avatars = await GetCustomAvatarsAsync(cancellationToken);
        if (avatars.Count >= MaximumCustomAvatars)
            throw new CustomAvatarLimitException();

        var avatarId = $"upload-{Guid.NewGuid():N}";
        var metadata = new CustomAvatarMetadata(avatarId, name, contentType);
        await database.PatchRootAsync(new Dictionary<string, object?>
        {
            [$"{CustomAvatarMetadataPath}/{avatarId}"] = metadata,
            [$"{CustomAvatarImagePath}/{avatarId}"] = imageBase64
        }, cancellationToken);
        return metadata;
    }

    public async Task<bool> RemoveCustomAvatarAsync(string avatarId, CancellationToken cancellationToken = default)
    {
        if (await GetCustomAvatarAsync(avatarId, cancellationToken) is null) return false;
        await database.PatchRootAsync(new Dictionary<string, object?>
        {
            [$"{CustomAvatarMetadataPath}/{avatarId}"] = null,
            [$"{CustomAvatarImagePath}/{avatarId}"] = null,
            [$"settings/avatarOptions/{avatarId}"] = null
        }, cancellationToken);
        await ResetAccountsAsync(avatarId, cancellationToken);
        return true;
    }

    public async Task<bool> IsSelectableAsync(string? avatarId, CancellationToken cancellationToken = default)
    {
        if (!AvatarCatalog.IsSelectable(avatarId))
            return await GetCustomAvatarAsync(avatarId ?? "", cancellationToken) is not null;
        var removed = await GetRemovedAsync(cancellationToken);
        return !removed.TryGetValue(avatarId!, out var isRemoved) || !isRemoved;
    }

    public Task RemoveAsync(string avatarId, CancellationToken cancellationToken = default)
    {
        if (!AvatarCatalog.IsSelectable(avatarId)) throw new ArgumentException("Geçersiz avatar.", nameof(avatarId));
        return database.PatchRootAsync(new Dictionary<string, object?> { [$"{RemovedPath}/{avatarId}"] = true }, cancellationToken);
    }

    public async Task ResetAccountsAsync(string avatarId, CancellationToken cancellationToken = default)
    {
        var accounts = await database.GetAsync<Dictionary<string, FirebaseAccountRecord>>("accounts", cancellationToken);
        if (accounts is null) return;
        foreach (var (key, account) in accounts)
        {
            if (account.AvatarId != avatarId) continue;
            await database.UpdateAsync<FirebaseAccountRecord>($"accounts/{key}", current =>
                current.AvatarId == avatarId ? current with { AvatarId = AvatarCatalog.DefaultId } : current,
                cancellationToken);
        }
    }

    public async Task<HashSet<Guid>> ResetTemporaryAvatarsAsync(CancellationToken cancellationToken = default)
    {
        var accounts = await database.GetAsync<Dictionary<string, FirebaseAccountRecord>>("accounts", cancellationToken);
        var reset = new HashSet<Guid>();
        if (accounts is null) return reset;
        var options = await GetOptionsAsync(cancellationToken);
        foreach (var (key, account) in accounts)
        {
            if (!account.TemporaryAvatar) continue;
            if (account.AvatarId is null || options.GetValueOrDefault(account.AvatarId)?.Price is null or 0)
            {
                await database.UpdateAsync<FirebaseAccountRecord>($"accounts/{key}", current =>
                    current.AvatarId == account.AvatarId ? current with { TemporaryAvatar = false } : current,
                    cancellationToken);
                continue;
            }
            var updated = await database.UpdateAsync<FirebaseAccountRecord>($"accounts/{key}", current =>
                current.TemporaryAvatar ? current with { AvatarId = AvatarCatalog.DefaultId, TemporaryAvatar = false } : current,
                cancellationToken);
            if (!updated.TemporaryAvatar && updated.AvatarId == AvatarCatalog.DefaultId) reset.Add(updated.Id);
        }
        return reset;
    }
}
