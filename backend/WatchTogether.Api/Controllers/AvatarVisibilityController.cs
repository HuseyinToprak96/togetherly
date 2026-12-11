using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.SignalR;
using WatchTogether.Api.Hubs;
using WatchTogether.Api.Moderation;
using WatchTogether.Api.Realtime;
using WatchTogether.Domain.Entities;

namespace WatchTogether.Api.Controllers;

[ApiController]
public sealed class AvatarVisibilityController(
    AvatarVisibilityService avatars,
    ModerationService moderation,
    IHubContext<RoomHub> hub) : ControllerBase
{
    [HttpGet("api/avatars/removed")]
    public async Task<IActionResult> Get(CancellationToken cancellationToken)
    {
        Response.Headers.CacheControl = "no-store";
        return Ok(await avatars.GetRemovedAsync(cancellationToken));
    }

    [Authorize]
    [HttpDelete("api/admin/avatars/{avatarId}")]
    public async Task<IActionResult> Remove(string avatarId, CancellationToken cancellationToken)
    {
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var accountId) ||
            !moderation.IsAdmin(accountId)) return Forbid();
        if (!AvatarCatalog.IsSelectable(avatarId))
            return BadRequest(new { detail = "Varsayılan veya bilinmeyen avatar kaldırılamaz." });

        await avatars.RemoveAsync(avatarId, cancellationToken);
        await hub.Clients.All.SendAsync("avatarRemoved", avatarId);
        await avatars.ResetAccountsAsync(avatarId);
        Response.Headers.CacheControl = "no-store";
        return Ok(await avatars.GetRemovedAsync());
    }
}
