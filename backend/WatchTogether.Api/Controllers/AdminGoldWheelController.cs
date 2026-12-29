using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using WatchTogether.Api.Moderation;
using WatchTogether.Api.Realtime;

namespace WatchTogether.Api.Controllers;

[ApiController]
[Authorize]
[Route("api/admin/gold-wheel")]
public sealed class AdminGoldWheelController(GoldWheelService wheel, ModerationService moderation) : ControllerBase
{
    [HttpGet("settings")]
    public async Task<IActionResult> Get(CancellationToken cancellationToken)
    {
        if (!await IsAuthorized(cancellationToken)) return Forbid();
        Response.Headers.CacheControl = "no-store";
        return Ok(await wheel.GetSettingsAsync(cancellationToken));
    }

    [HttpPut("settings")]
    public async Task<IActionResult> Set(GoldWheelSettings settings, CancellationToken cancellationToken)
    {
        if (!await IsAuthorized(cancellationToken)) return Forbid();
        try { await wheel.SetSettingsAsync(settings, cancellationToken); }
        catch (ArgumentOutOfRangeException error) { return BadRequest(new { detail = error.Message }); }
        return Ok(settings);
    }

    private async Task<bool> IsAuthorized(CancellationToken cancellationToken) =>
        Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var accountId) &&
        await moderation.CanAccessAdminMenuAsync(accountId, "public-rooms", cancellationToken);
}
