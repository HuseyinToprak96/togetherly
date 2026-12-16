using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.SignalR;
using WatchTogether.Api.Hubs;
using WatchTogether.Api.Moderation;
using WatchTogether.Api.Realtime;

namespace WatchTogether.Api.Controllers;

[ApiController]
public sealed class GameVisibilityController(
    GameVisibilityService games,
    ModerationService moderation,
    IHubContext<RoomHub> hub) : ControllerBase
{
    [HttpGet("api/games/visibility")]
    public async Task<IActionResult> Get(CancellationToken cancellationToken)
    {
        Response.Headers.CacheControl = "no-store";
        return Ok(await games.GetAsync(cancellationToken));
    }

    [Authorize]
    [HttpPut("api/admin/games/{game}/visibility")]
    public async Task<IActionResult> Set(string game, GameVisibilityRequest request, CancellationToken cancellationToken)
    {
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var accountId) ||
            !await moderation.CanAccessAdminMenuAsync(accountId, "games", cancellationToken) &&
            !await moderation.CanAccessAdminMenuAsync(accountId, "buttons", cancellationToken)) return Forbid();
        if (!GameVisibilityService.IsKnown(game) || request.Visible is null)
            return BadRequest(new { detail = "Geçersiz oyun veya görünürlük değeri." });

        cancellationToken.ThrowIfCancellationRequested();
        await games.SetAsync(game, request.Visible.Value);
        await hub.Clients.All.SendAsync("gameVisibilityChanged");
        Response.Headers.CacheControl = "no-store";
        return Ok(await games.GetAsync(cancellationToken));
    }
}

public sealed record GameVisibilityRequest(bool? Visible);
