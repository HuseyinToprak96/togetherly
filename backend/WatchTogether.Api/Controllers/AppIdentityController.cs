using System.Security.Claims;
using System.Text.Json.Serialization;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using WatchTogether.Api.Moderation;
using WatchTogether.Infrastructure.Persistence;

namespace WatchTogether.Api.Controllers;

public sealed record AppIdentity(string? Name)
{
    public const string Path = "settings/appIdentity";
    public const string DefaultName = "MIMO";
    [JsonIgnore]
    public string ValidName => !string.IsNullOrWhiteSpace(Name) && Name.Trim().Length <= 40 && !Name.Any(char.IsControl)
        ? Name.Trim() : DefaultName;
    public static string NotificationTitle(AppIdentity? identity, string title) =>
        $"{identity?.ValidName ?? DefaultName} · {title}";
}

[ApiController]
public sealed class AppIdentityController(FirebaseRealtimeDatabase database, ModerationService moderation) : ControllerBase
{
    [AllowAnonymous]
    [HttpGet("api/app-identity")]
    public async Task<IActionResult> Get(CancellationToken cancellationToken)
    {
        Response.Headers.CacheControl = "no-store";
        var stored = await database.GetAsync<AppIdentity>(AppIdentity.Path, cancellationToken);
        return Ok(new AppIdentity(stored?.ValidName ?? AppIdentity.DefaultName));
    }

    [Authorize]
    [HttpPut("api/admin/app-identity")]
    public async Task<IActionResult> Update(AppIdentity identity, CancellationToken cancellationToken)
    {
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var accountId) ||
            !await moderation.CanAccessAdminMenuAsync(accountId, "social", cancellationToken))
            return Forbid();
        if (string.IsNullOrWhiteSpace(identity.Name) || identity.Name.Trim().Length > 40 ||
            identity.Name.Any(char.IsControl))
            return BadRequest(new { detail = "Uygulama adı 1–40 karakter olmalı ve kontrol karakteri içermemeli." });
        var normalized = new AppIdentity(identity.Name.Trim());
        await database.PatchRootAsync(new Dictionary<string, object?> { [AppIdentity.Path] = normalized }, cancellationToken);
        Response.Headers.CacheControl = "no-store";
        return Ok(normalized);
    }

    [AllowAnonymous]
    [HttpGet("api/app-identity/manifest")]
    public async Task<IActionResult> Manifest(CancellationToken cancellationToken)
    {
        var stored = await database.GetAsync<AppIdentity>(AppIdentity.Path, cancellationToken);
        var name = stored?.ValidName ?? AppIdentity.DefaultName;
        Response.Headers.CacheControl = "no-store";
        return new JsonResult(new {
            id = "/", name, short_name = name, description = "Birlikte izle, dinle ve sohbet et.",
            lang = "tr", start_url = "/", scope = "/", display = "standalone",
            display_override = new[] { "fullscreen", "standalone" },
            background_color = "#101114", theme_color = "#101114",
            icons = new[] {
                new { src = "/app-icon-192.png?v=mimo-2", sizes = "192x192", type = "image/png", purpose = "any" },
                new { src = "/app-icon-512.png?v=mimo-2", sizes = "512x512", type = "image/png", purpose = "any" }
            }
        }) { ContentType = "application/manifest+json" };
    }
}
