using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.SignalR;
using WatchTogether.Api.Hubs;
using WatchTogether.Api.Moderation;
using WatchTogether.Api.Realtime;

namespace WatchTogether.Api.Controllers;

[ApiController]
public sealed class MemoryMatchSettingsController(
    MemoryMatchSettingsService settings,
    ModerationService moderation,
    IHubContext<RoomHub> roomHub) : ControllerBase
{
    [HttpGet("api/games/memory-match/settings")]
    public async Task<IActionResult> Get(CancellationToken cancellationToken)
    {
        Response.Headers.CacheControl = "no-store";
        return Ok(await settings.GetAsync(cancellationToken));
    }

    [Authorize]
    [HttpPut("api/admin/games/memory-match/settings")]
    public async Task<IActionResult> Set(MemoryMatchSettings? request, CancellationToken cancellationToken)
    {
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var accountId) ||
            !await moderation.CanAccessAdminMenuAsync(accountId, "games", cancellationToken))
            return Forbid();
        if (!MemoryMatchSettingsService.IsValid(request))
            return BadRequest(new { detail = "Tur süresi 30 ile 600 saniye arasında olmalı." });
        await settings.SetAsync(request!, cancellationToken);
        await roomHub.Clients.All.SendAsync("memoryMatchSettingsChanged", cancellationToken);
        Response.Headers.CacheControl = "no-store";
        return Ok(request);
    }
}
