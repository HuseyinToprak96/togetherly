using System.Security.Claims;
using System.Text.RegularExpressions;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using WatchTogether.Api.Moderation;
using WatchTogether.Infrastructure.Persistence;

namespace WatchTogether.Api.Controllers;

[ApiController]
[Authorize]
[Route("api/admin/custom-roles")]
public sealed class AdminCustomRolesController(FirebaseRealtimeDatabase db, ModerationService moderation) : ControllerBase
{
    private const string CatalogPath = "customRoles/catalog";

    [HttpGet]
    public async Task<IActionResult> List(CancellationToken cancellationToken)
    {
        if (!IsPrimaryAdmin()) return Forbid();
        var catalog = await new RoleAuthorizationStore(db).GetCatalogAsync(cancellationToken);
        Response.Headers.CacheControl = "no-store";
        return Ok(catalog.Values.OrderBy(role => role.Name, StringComparer.CurrentCultureIgnoreCase).ToArray());
    }

    [HttpPost]
    public async Task<IActionResult> Create(CreateCustomRoleRequest request, CancellationToken cancellationToken)
    {
        if (!IsPrimaryAdmin()) return Forbid();
        var name = request.Name?.Trim();
        if (string.IsNullOrEmpty(name) || name.Length > 50 || name.Any(char.IsControl))
            return BadRequest(new { detail = "Rol adı 1-50 karakter olmalı ve kontrol karakteri içermemeli." });
        if (string.Equals(name, "Admin", StringComparison.OrdinalIgnoreCase))
            return BadRequest(new { detail = "Admin sistem rolünün adı kullanılamaz." });

        if (request.Color is null || !Regex.IsMatch(request.Color, "\\A#[0-9a-fA-F]{6}\\z"))
            return BadRequest(new { detail = "Geçerli bir rol rengi seç." });

        var role = new CustomRole(Guid.NewGuid(), name, request.Color.ToUpperInvariant());
        var initial = new CustomRoleCatalog { Roles = new() { [role.Id.ToString("N")] = role } };
        if (!await db.TryCreateAsync(CatalogPath, initial, cancellationToken))
        {
            try
            {
                await db.UpdateAsync<CustomRoleCatalog>(CatalogPath, catalog =>
                {
                    catalog.Roles ??= new();
                    if (catalog.Roles.Values.Any(existing => string.Equals(existing.Name, name, StringComparison.OrdinalIgnoreCase)))
                        throw new CustomRoleException("Bu rol adı zaten kullanılıyor.");
                    if (catalog.Roles.Count >= 100)
                        throw new CustomRoleException("En fazla 100 özel rol oluşturulabilir.");
                    catalog.Roles.Add(role.Id.ToString("N"), role);
                    return catalog;
                }, cancellationToken);
            }
            catch (CustomRoleException error) { return BadRequest(new { detail = error.Message }); }
        }
        return Ok(role);
    }

    [HttpPut("{roleId:guid}/menus")]
    public async Task<IActionResult> SetMenus(Guid roleId, SetRoleMenusRequest request, CancellationToken cancellationToken)
    {
        if (!IsPrimaryAdmin()) return Forbid();
        if (request.Menus is null || request.Menus.Any(menu => !AdminPermissions.Menus.Contains(menu)))
            return BadRequest(new { detail = "Geçerli yönetim menüleri seç." });
        if (roleId == RoleAuthorizationStore.AdminRoleId)
            await db.TryCreateAsync(CatalogPath, new CustomRoleCatalog { Roles = new() { [roleId.ToString("N")] = RoleAuthorizationStore.AdminRole } }, cancellationToken);
        try
        {
            var role = await db.UpdateAsync<CustomRoleCatalog>(CatalogPath, catalog =>
            {
                if (roleId == RoleAuthorizationStore.AdminRoleId)
                {
                    catalog.Roles ??= [];
                    catalog.Roles.TryAdd(roleId.ToString("N"), RoleAuthorizationStore.AdminRole);
                }
                if (catalog.Roles is null || !catalog.Roles.TryGetValue(roleId.ToString("N"), out var existing))
                    throw new KeyNotFoundException();
                catalog.Roles[roleId.ToString("N")] = existing with { Menus = request.Menus.Distinct(StringComparer.Ordinal).Order().ToArray() };
                return catalog;
            }, cancellationToken);
            return Ok(role.Roles![roleId.ToString("N")]);
        }
        catch (KeyNotFoundException) { return NotFound(new { detail = "Rol bulunamadı." }); }
    }

    [HttpGet("accounts/{accountId:guid}")]
    public async Task<IActionResult> GetAccountRoles(Guid accountId, CancellationToken cancellationToken)
    {
        if (!IsPrimaryAdmin()) return Forbid();
        var account = await db.GetAsync<FirebaseAccountRecord>($"accounts/{accountId:N}", cancellationToken);
        if (account is null || account.IsBot) return NotFound(new { detail = "Kullanıcı bulunamadı." });
        var assignment = await db.GetAsync<CustomRoleAssignment>($"customRoles/accounts/{accountId:N}", cancellationToken);
        Response.Headers.CacheControl = "no-store";
        return Ok(assignment?.RoleIds ?? []);
    }

    [HttpPut("accounts/{accountId:guid}")]
    public async Task<IActionResult> SetAccountRoles(Guid accountId, SetCustomRolesRequest request, CancellationToken cancellationToken)
    {
        if (!IsPrimaryAdmin()) return Forbid();
        if (request.RoleIds is null || request.RoleIds.Length > 20 || request.RoleIds.Distinct().Count() != request.RoleIds.Length)
            return BadRequest(new { detail = "En fazla 20 farklı rol seçilebilir." });
        var account = await db.GetAsync<FirebaseAccountRecord>($"accounts/{accountId:N}", cancellationToken);
        if (account is null || account.IsBot) return NotFound(new { detail = "Kullanıcı bulunamadı." });
        if (account.IsGuest && request.RoleIds.Contains(RoleAuthorizationStore.AdminRoleId))
            return BadRequest(new { detail = "Admin rolü yalnızca üye hesaplarına atanabilir." });
        var catalog = await new RoleAuthorizationStore(db).GetCatalogAsync(cancellationToken);
        if (request.RoleIds.Any(id => !catalog.ContainsKey(id.ToString("N"))))
            return BadRequest(new { detail = "Geçerli roller seç." });

        var updates = new Dictionary<string, object?>
        {
            [$"customRoles/accounts/{accountId:N}"] = request.RoleIds.Length == 0 ? null : new CustomRoleAssignment(request.RoleIds),
            [$"moderation/admins/{accountId:N}"] = null
        };
        var legacyAdmin = await db.GetAsync<FirebaseDelegatedAdminRecord>($"moderation/admins/{accountId:N}", cancellationToken);
        if (legacyAdmin is not null || request.RoleIds.Contains(RoleAuthorizationStore.AdminRoleId))
            updates[$"moderation/adminHistory/{accountId:N}"] = true;
        await db.PatchRootAsync(updates, cancellationToken);
        return NoContent();
    }

    private bool IsPrimaryAdmin() =>
        Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var accountId) && moderation.IsAdmin(accountId);
}

public sealed record CreateCustomRoleRequest(string? Name, string? Color);
public sealed record SetCustomRolesRequest(Guid[]? RoleIds);
public sealed record SetRoleMenusRequest(string[]? Menus);
internal sealed class CustomRoleException(string message) : Exception(message);
