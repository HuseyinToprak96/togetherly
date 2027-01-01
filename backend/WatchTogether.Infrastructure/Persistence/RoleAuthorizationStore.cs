namespace WatchTogether.Infrastructure.Persistence;

public sealed record CustomRole(Guid Id, string Name, string Color = "#64748B", string[]? Menus = null, bool IsSystem = false);
public sealed class CustomRoleCatalog
{
    public Dictionary<string, CustomRole>? Roles { get; set; }
}
public sealed record CustomRoleAssignment(Guid[] RoleIds);
public sealed class RoleAuthorizationStore(FirebaseRealtimeDatabase db)
{
    public static readonly Guid AdminRoleId = Guid.Parse("df20d12a-9628-4ed1-8c28-a1da56d9de2b");
    public static readonly CustomRole AdminRole = new(AdminRoleId, "Admin", "#7C3AED", IsSystem: true);

    public async Task<Dictionary<string, CustomRole>> GetCatalogAsync(CancellationToken cancellationToken = default)
    {
        var catalog = await db.GetAsync<CustomRoleCatalog>("customRoles/catalog", cancellationToken);
        var roles = catalog?.Roles ?? [];
        var key = AdminRoleId.ToString("N");
        roles[key] = roles.TryGetValue(key, out var saved)
            ? saved with { Id = AdminRoleId, Name = AdminRole.Name, IsSystem = true }
            : AdminRole;
        return roles;
    }

    public async Task<CustomRole[]> GetRolesAsync(Guid accountId, CancellationToken cancellationToken = default)
    {
        var assignment = await db.GetAsync<CustomRoleAssignment>($"customRoles/accounts/{accountId:N}", cancellationToken);
        if (assignment?.RoleIds is not { Length: > 0 }) return [];
        var catalog = await GetCatalogAsync(cancellationToken);
        return assignment.RoleIds.Select(id => catalog.GetValueOrDefault(id.ToString("N")))
            .OfType<CustomRole>().ToArray();
    }

    public async Task<string[]> GetMenusAsync(Guid accountId, CancellationToken cancellationToken = default) =>
        (await GetRolesAsync(accountId, cancellationToken))
            .SelectMany(role => role.Menus ?? []).Distinct(StringComparer.Ordinal).Order(StringComparer.Ordinal).ToArray();

    public async Task<string[]?> GetAdminMenusAsync(Guid accountId, CancellationToken cancellationToken = default)
    {
        if (await db.GetAsync<FirebaseDelegatedAdminRecord>($"moderation/admins/{accountId:N}", cancellationToken) is not null)
            return null;
        var roles = await GetRolesAsync(accountId, cancellationToken);
        return !roles.Any(role => role.Id == AdminRoleId) ? null :
            roles.SelectMany(role => role.Menus ?? []).Distinct(StringComparer.Ordinal).Order(StringComparer.Ordinal).ToArray();
    }
}
