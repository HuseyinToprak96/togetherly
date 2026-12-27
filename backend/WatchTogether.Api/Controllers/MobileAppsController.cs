using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using WatchTogether.Api.Moderation;
using WatchTogether.Api.Realtime;
using WatchTogether.Infrastructure.Persistence;

namespace WatchTogether.Api.Controllers;

[ApiController]
public sealed class MobileAppsController(
    FirebaseRealtimeDatabase database,
    ModerationService moderation) : ControllerBase
{
    [AllowAnonymous]
    [HttpGet("api/mobile-apps")]
    public async Task<IActionResult> Get(CancellationToken cancellationToken)
    {
        Response.Headers.CacheControl = "no-store";
        var settings = await database.GetAsync<MobileAppSettings>(MobileAppSettings.Path, cancellationToken)
            ?? MobileAppSettings.Defaults;
        return Ok(settings.Normalize());
    }

    [Authorize]
    [HttpPut("api/admin/mobile-apps")]
    public async Task<IActionResult> Update(MobileAppSettings settings, CancellationToken cancellationToken)
    {
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var accountId) ||
            !await moderation.CanAccessAdminMenuAsync(accountId, "social", cancellationToken))
            return Forbid();
        if (!MobileAppSettings.TryNormalize(settings, out var normalized))
            return BadRequest(new { detail = "Başlık zorunludur. Metin uzunluklarını, mağaza etiketlerini ve güvenli HTTPS bağlantılarını kontrol edin." });

        await database.PatchRootAsync(
            new Dictionary<string, object?> { [MobileAppSettings.Path] = normalized },
            cancellationToken);
        Response.Headers.CacheControl = "no-store";
        return Ok(normalized);
    }
}
