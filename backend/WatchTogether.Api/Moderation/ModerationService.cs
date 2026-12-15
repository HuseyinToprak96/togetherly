using WatchTogether.Domain.Entities;
using WatchTogether.Infrastructure.Persistence;

namespace WatchTogether.Api.Moderation;

public sealed class ModerationService(FirebaseRealtimeDatabase db, IConfiguration configuration)
{
    private readonly HashSet<Guid> _adminAccountIds = ParseAdminAccountIds(
        configuration.GetSection("Moderation:AdminAccountIds").Get<string[]>() ?? []);

    public bool IsAdmin(Guid accountId) => accountId != Guid.Empty && _adminAccountIds.Contains(accountId);

    public Task<FirebaseDelegatedAdminRecord?> GetDelegatedAdminAsync(Guid accountId, CancellationToken cancellationToken = default) =>
        db.GetAsync<FirebaseDelegatedAdminRecord>($"moderation/admins/{accountId:N}", cancellationToken);

    public async Task<bool> IsAdministratorAsync(Guid accountId, CancellationToken cancellationToken = default) =>
        IsAdmin(accountId) || await GetDelegatedAdminAsync(accountId, cancellationToken) is not null;

    public async Task<bool> CanSelectAvatarAsync(Guid accountId, string? avatarId, CancellationToken cancellationToken = default)
    {
        var primary = IsAdmin(accountId);
        return AvatarCatalog.IsAllowedForRole(avatarId,
            primary || await IsAdministratorAsync(accountId, cancellationToken), primary);
    }

    public async Task<bool> CanAccessAdminMenuAsync(Guid accountId, string menu, CancellationToken cancellationToken = default) =>
        AdminPermissions.Menus.Contains(menu) && (IsAdmin(accountId) ||
            (await GetDelegatedAdminAsync(accountId, cancellationToken))?.Menus?.Contains(menu, StringComparer.Ordinal) == true);

    public async Task<bool> IsModeratorAsync(Guid accountId, CancellationToken cancellationToken = default) =>
        await db.GetAsync<FirebaseBanModeratorRecord>($"moderation/moderators/{accountId:N}", cancellationToken) is not null;

    public async Task<bool> CanBanAsync(Guid accountId, CancellationToken cancellationToken = default) =>
        await MaximumBanMinutesAsync(accountId, cancellationToken) > 0;

    public async Task<int> MaximumBanMinutesAsync(Guid accountId, CancellationToken cancellationToken = default)
    {
        if (IsAdmin(accountId)) return 24 * 60;
        var administrator = await GetDelegatedAdminAsync(accountId, cancellationToken);
        if (administrator is not null) return administrator.Menus?.Contains("ban", StringComparer.Ordinal) == true ? 24 * 60 : 0;
        return await IsModeratorAsync(accountId, cancellationToken) ? 60 : 0;
    }

    public async Task<bool> IsBannedAsync(Guid accountId, CancellationToken cancellationToken = default)
    {
        var ban = await db.GetAsync<FirebaseModerationBanRecord>($"moderation/bans/{accountId:N}", cancellationToken);
        return ban is not null && ban.ExpiresAt > DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
    }

    public static string NormalizeEmail(string email) => email.Trim().ToUpperInvariant();

    private static HashSet<Guid> ParseAdminAccountIds(IEnumerable<string> values)
    {
        var accountIds = new HashSet<Guid>();
        foreach (var value in values)
        {
            if (!Guid.TryParse(value, out var accountId) || accountId == Guid.Empty)
                throw new InvalidOperationException("Moderation:AdminAccountIds must contain valid account IDs.");
            accountIds.Add(accountId);
        }
        return accountIds;
    }
}
