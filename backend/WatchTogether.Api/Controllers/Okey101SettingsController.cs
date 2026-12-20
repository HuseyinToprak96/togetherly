using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.SignalR;
using WatchTogether.Api.Hubs;
using WatchTogether.Api.Moderation;
using WatchTogether.Api.Realtime;

namespace WatchTogether.Api.Controllers;

[ApiController]
public sealed class Okey101SettingsController(
    Okey101SettingsService settings,
    ModerationService moderation,
    IHubContext<RoomHub> roomHub) : ControllerBase
{
    [HttpGet("api/games/okey101/settings")]
    public async Task<IActionResult> Get(CancellationToken cancellationToken)
    {
        Response.Headers.CacheControl = "no-store";
        return Ok(await settings.GetAsync(cancellationToken));
    }

    [Authorize]
    [HttpPut("api/admin/games/okey101/settings")]
    public async Task<IActionResult> Set(Okey101Ruleset? request, CancellationToken cancellationToken)
    {
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var accountId) ||
            !await moderation.CanAccessAdminMenuAsync(accountId, "games", cancellationToken))
            return Forbid();
        if (!Okey101SettingsService.IsValid(request))
            return BadRequest(new { detail = "101 Okey ayarları geçersiz. Açılış 1–500, çift 3–10, ceza/bonus 0–10000 ve el sayısı 1–11 olmalı." });
        await settings.SetAsync(request!, cancellationToken);
        await roomHub.Clients.All.SendAsync("okey101SettingsChanged", cancellationToken);
        Response.Headers.CacheControl = "no-store";
        return Ok(request);
    }
}
