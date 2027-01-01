using WatchTogether.Domain.Entities;
using WatchTogether.Api.Realtime;
using WatchTogether.Infrastructure.Persistence;

namespace WatchTogether.Api.Moderation;

public sealed class ModerationService(FirebaseRealtimeDatabase db, IConfiguration configuration)
{
    private const string InvisibleModePath = "moderation/adminInvisibleMode";
    private readonly HashSet<Guid> _adminAccountIds = ParseAdminAccountIds(
        configuration.GetSection("Moderation:AdminAccountIds").Get<string[]>() ?? []);

    public bool IsAdmin(Guid accountId) => accountId != Guid.Empty && _adminAccountIds.Contains(accountId);

    public async Task<bool> IsInvisibleModeEnabledAsync(Guid accountId, CancellationToken cancellationToken = default) =>
        await db.GetAsync<bool?>($"{InvisibleModePath}/{accountId:N}", cancellationToken) ?? IsAdmin(accountId);

    public Task SetInvisibleModeAsync(Guid accountId, bool enabled, CancellationToken cancellationToken = default) =>
        db.PatchRootAsync(new Dictionary<string, object?>
        {
            [$"{InvisibleModePath}/{accountId:N}"] = enabled
        }, cancellationToken);

    public async Task<FirebaseDelegatedAdminRecord?> GetDelegatedAdminAsync(Guid accountId, CancellationToken cancellationToken = default)
    {
        if (IsAdmin(accountId) || await HasLegacyAdminAssignmentAsync(accountId, cancellationToken)) return null;
        var menus = await new RoleAuthorizationStore(db).GetAdminMenusAsync(accountId, cancellationToken);
        return menus is null ? null : new FirebaseDelegatedAdminRecord(accountId, Guid.Empty, 0, menus);
    }

    public async Task<string[]> GetAccountMenusAsync(Guid accountId, CancellationToken cancellationToken = default)
    {
        if (!IsAdmin(accountId) && await HasLegacyAdminAssignmentAsync(accountId, cancellationToken)) return [];
        return await new RoleAuthorizationStore(db).GetMenusAsync(accountId, cancellationToken);
    }

    public async Task<bool> HasLegacyAdminAssignmentAsync(Guid accountId, CancellationToken cancellationToken = default) =>
        await db.GetAsync<FirebaseDelegatedAdminRecord>($"moderation/admins/{accountId:N}", cancellationToken) is not null;

    public async Task<HashSet<Guid>> GetProtectedAdminAccountsAsync(CancellationToken cancellationToken = default)
    {
        var current = await db.GetAsync<Dictionary<string, FirebaseDelegatedAdminRecord>>("moderation/admins", cancellationToken);
        var history = await db.GetAsync<Dictionary<string, bool>>("moderation/adminHistory", cancellationToken);
        var result = _adminAccountIds.ToHashSet();
        foreach (var key in current?.Keys ?? Enumerable.Empty<string>())
            if (Guid.TryParse(key, out var id)) result.Add(id);
        foreach (var (key, protectedAccount) in history ?? [])
            if (protectedAccount && Guid.TryParse(key, out var id)) result.Add(id);
        return result;
    }

    public async Task<bool> IsAdministratorAsync(Guid accountId, CancellationToken cancellationToken = default) =>
        IsAdmin(accountId) || await GetDelegatedAdminAsync(accountId, cancellationToken) is not null;

    public async Task<bool> CanSelectAvatarAsync(Guid accountId, string? avatarId, CancellationToken cancellationToken = default)
    {
        var primary = IsAdmin(accountId);
        var administrator = primary || await IsAdministratorAsync(accountId, cancellationToken);
        if (administrator && AvatarVisibilityService.IsUploadedAvatarId(avatarId)) return true;
        return AvatarCatalog.IsAllowedForRole(avatarId,
            administrator, primary);
    }

    public async Task<bool> CanAccessAdminMenuAsync(Guid accountId, string menu, CancellationToken cancellationToken = default) =>
        AdminPermissions.Menus.Contains(menu) && (IsAdmin(accountId) ||
            (await GetAccountMenusAsync(accountId, cancellationToken)).Contains(menu, StringComparer.Ordinal));

    public async Task<bool> CanAccessAdminRoomMenuAsync(Guid accountId, string menu, CancellationToken cancellationToken = default) =>
        await IsAdministratorAsync(accountId, cancellationToken) &&
        await CanAccessAdminMenuAsync(accountId, menu, cancellationToken);

    public async Task<Guid[]> GetAccountsWithMenuAsync(string menu, CancellationToken cancellationToken = default)
    {
        if (!AdminPermissions.Menus.Contains(menu)) throw new ArgumentException("Bilinmeyen yönetim menüsü.", nameof(menu));
        var store = new RoleAuthorizationStore(db);
        var assignments = await db.GetAsync<Dictionary<string, CustomRoleAssignment>>("customRoles/accounts", cancellationToken);
        var legacyAdmins = await db.GetAsync<Dictionary<string, FirebaseDelegatedAdminRecord>>("moderation/admins", cancellationToken);
        var catalog = await store.GetCatalogAsync(cancellationToken);
        var accountIds = _adminAccountIds.ToHashSet();
        if (assignments is not null)
            foreach (var (key, assignment) in assignments)
                if (assignment?.RoleIds is not null &&
                    Guid.TryParse(key, out var accountId) &&
                    (legacyAdmins is null || !legacyAdmins.ContainsKey(key)) &&
                    assignment.RoleIds.Any(id => catalog.GetValueOrDefault(id.ToString("N"))?.Menus?.Contains(menu, StringComparer.Ordinal) == true))
                    accountIds.Add(accountId);
        return accountIds.ToArray();
    }

    public async Task<bool> IsModeratorAsync(Guid accountId, CancellationToken cancellationToken = default) =>
        await db.GetAsync<FirebaseBanModeratorRecord>($"moderation/moderators/{accountId:N}", cancellationToken) is not null;

    public async Task<bool> CanBanAsync(Guid accountId, CancellationToken cancellationToken = default) =>
        await MaximumBanMinutesAsync(accountId, cancellationToken) > 0;

    public async Task<int> MaximumBanMinutesAsync(Guid accountId, CancellationToken cancellationToken = default)
    {
        if (IsAdmin(accountId)) return 24 * 60;
        if (await CanAccessAdminMenuAsync(accountId, "ban", cancellationToken)) return 24 * 60;
        if (await IsAdministratorAsync(accountId, cancellationToken)) return 0;
        return await IsModeratorAsync(accountId, cancellationToken) ? 60 : 0;
    }

    public async Task<bool> IsBannedAsync(Guid accountId, CancellationToken cancellationToken = default)
    {
        var ban = await db.GetAsync<FirebaseModerationBanRecord>($"moderation/bans/{accountId:N}", cancellationToken);
        return ban is not null && ban.ExpiresAt > DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
    }

    public async Task<bool> CanManagePublicMembersAsync(Guid accountId, CancellationToken cancellationToken = default) =>
        await IsAdministratorAsync(accountId, cancellationToken) ||
        await CanAccessAdminMenuAsync(accountId, "public-rooms", cancellationToken) ||
        await CanAccessAdminMenuAsync(accountId, "ban", cancellationToken);

    public async Task<FirebaseModerationBanRecord> BanPublicAccountAsync(
        Guid accountId, Guid actorId, string reason, long expiresAt, CancellationToken cancellationToken = default)
    {
        var path = $"moderation/bans/{accountId:N}";
        var ban = new FirebaseModerationBanRecord(Guid.NewGuid(), accountId, actorId, reason,
            DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(), expiresAt);
        if (await db.TryCreateAsync(path, ban, cancellationToken)) return ban;
        return await db.UpdateAsync<FirebaseModerationBanRecord>(path,
            current => current.ExpiresAt >= ban.ExpiresAt ? current : ban, cancellationToken);
    }

    public static long PublicBanExpiry(int? hours, int? days)
    {
        if ((hours.HasValue == days.HasValue) ||
            hours is not null && hours is not (1 or 3 or 6 or 12) || days is < 1)
            throw new ArgumentException("1, 3, 6, 12 saat veya pozitif bir tam gün sayısı seç.");
        try
        {
            var now = DateTimeOffset.UtcNow;
            return (hours is { } value ? now.AddHours(value) : now.AddDays(days!.Value)).ToUnixTimeMilliseconds();
        }
        catch (ArgumentOutOfRangeException)
        {
            throw new ArgumentException("Bu gün sayısı geçerli bir bitiş tarihine dönüştürülemiyor.");
        }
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
