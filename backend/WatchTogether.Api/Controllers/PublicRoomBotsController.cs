using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using WatchTogether.Api.Moderation;
using WatchTogether.Api.Realtime;

namespace WatchTogether.Api.Controllers;

[ApiController]
[Authorize]
[Route("api/admin/public-room-bots")]
public sealed class PublicRoomBotsController(PublicRoomBots bots, ModerationService moderation) : ControllerBase
{
    private async Task<bool> IsAdmin(CancellationToken cancellationToken) =>
        Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var id) &&
        await moderation.CanAccessAdminMenuAsync(id, "public-rooms", cancellationToken);

    [HttpGet]
    public async Task<IActionResult> Get(CancellationToken cancellationToken)
    {
        if (!await IsAdmin(cancellationToken)) return Forbid();
        Response.Headers.CacheControl = "no-store";
        return Ok(await bots.GetOverviewAsync(cancellationToken));
    }

    [HttpPut]
    public async Task<IActionResult> Set(PublicRoomBotSettingsRequest request, CancellationToken cancellationToken)
    {
        if (!await IsAdmin(cancellationToken)) return Forbid();
        if (request.Enabled is null || request.Count is null or < 0 or > 100)
            return BadRequest(new { detail = "Bot sayısı 0 ile 100 arasında olmalı." });
        var settings = new PublicRoomBotSettings(request.Enabled.Value, request.Count.Value);
        await bots.SetSettingsAsync(settings, cancellationToken);
        return Ok(await bots.GetOverviewAsync(cancellationToken));
    }

    [HttpPost("avatars")]
    public async Task<IActionResult> RefreshAvatars(CancellationToken cancellationToken)
    {
        if (!await IsAdmin(cancellationToken)) return Forbid();
        if (await bots.RefreshAvatarsAsync(cancellationToken) == 0)
            return Conflict(new { detail = "Aktif botlar için değiştirilebilecek farklı avatar yok." });
        return Ok(await bots.GetOverviewAsync(cancellationToken));
    }
}

public sealed record PublicRoomBotSettingsRequest(bool? Enabled, int? Count);
