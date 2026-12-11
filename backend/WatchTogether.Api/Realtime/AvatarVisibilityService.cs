using WatchTogether.Domain.Entities;
using WatchTogether.Infrastructure.Persistence;

namespace WatchTogether.Api.Realtime;

public sealed class AvatarVisibilityService(FirebaseRealtimeDatabase database)
{
    private const string Path = "settings/removedAvatars";

    public async Task<Dictionary<string, bool>> GetRemovedAsync(CancellationToken cancellationToken = default) =>
        await database.GetAsync<Dictionary<string, bool>>(Path, cancellationToken) ?? new();

    public async Task<bool> IsSelectableAsync(string? avatarId, CancellationToken cancellationToken = default)
    {
        if (!AvatarCatalog.IsSelectable(avatarId)) return false;
        var removed = await GetRemovedAsync(cancellationToken);
        return !removed.TryGetValue(avatarId!, out var isRemoved) || !isRemoved;
    }

    public Task RemoveAsync(string avatarId, CancellationToken cancellationToken = default)
    {
        if (!AvatarCatalog.IsSelectable(avatarId)) throw new ArgumentException("Geçersiz avatar.", nameof(avatarId));
        return database.PatchRootAsync(new Dictionary<string, object?> { [$"{Path}/{avatarId}"] = true }, cancellationToken);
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
}
