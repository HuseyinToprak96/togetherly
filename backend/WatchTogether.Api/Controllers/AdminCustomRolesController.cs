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
        var catalog = await db.GetAsync<CustomRoleCatalog>(CatalogPath, cancellationToken);
        Response.Headers.CacheControl = "no-store";
        return Ok((catalog?.Roles?.Values.AsEnumerable() ?? []).OrderBy(role => role.Name, StringComparer.CurrentCultureIgnoreCase).ToArray());
    }

    [HttpPost]
    public async Task<IActionResult> Create(CreateCustomRoleRequest request, CancellationToken cancellationToken)
    {
        if (!IsPrimaryAdmin()) return Forbid();
        var name = request.Name?.Trim();
        if (string.IsNullOrEmpty(name) || name.Length > 50 || name.Any(char.IsControl))
            return BadRequest(new { detail = "Rol adı 1-50 karakter olmalı ve kontrol karakteri içermemeli." });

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
        var catalog = await db.GetAsync<CustomRoleCatalog>(CatalogPath, cancellationToken);
        if (request.RoleIds.Any(id => catalog?.Roles?.ContainsKey(id.ToString("N")) != true))
            return BadRequest(new { detail = "Geçerli roller seç." });

        await db.PatchRootAsync(new Dictionary<string, object?>
        {
            [$"customRoles/accounts/{accountId:N}"] = request.RoleIds.Length == 0 ? null : new CustomRoleAssignment(request.RoleIds)
        }, cancellationToken);
        return NoContent();
    }

    private bool IsPrimaryAdmin() =>
        Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var accountId) && moderation.IsAdmin(accountId);
}

public sealed record CustomRole(Guid Id, string Name, string Color = "#64748B");
public sealed class CustomRoleCatalog
{
    public Dictionary<string, CustomRole>? Roles { get; set; }
}
public sealed record CustomRoleAssignment(Guid[] RoleIds);
public sealed record CreateCustomRoleRequest(string? Name, string? Color);
public sealed record SetCustomRolesRequest(Guid[]? RoleIds);
internal sealed class CustomRoleException(string message) : Exception(message);
