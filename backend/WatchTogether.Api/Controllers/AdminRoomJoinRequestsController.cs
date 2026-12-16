using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.SignalR;
using WatchTogether.Api.Hubs;
using WatchTogether.Api.Realtime;

namespace WatchTogether.Api.Controllers;

[ApiController]
[Authorize]
public sealed class AdminRoomJoinRequestsController(
    AdminRoomJoinRequestService requests,
    IHubContext<RoomHub> hub,
    WebPushQueue push) : ControllerBase
{
    [HttpPost("api/rooms/{roomId:guid}/admin-join-requests")]
    public async Task<IActionResult> Create(Guid roomId, CancellationToken cancellationToken)
    {
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var accountId)) return Unauthorized();
        try
        {
            var dispatch = await requests.CreateAsync(
                accountId, User.FindFirstValue(ClaimTypes.Name) ?? "Bir üye", roomId, cancellationToken);
            foreach (var recipientId in dispatch.RecipientAccountIds)
            {
                await hub.Clients.Group(RoomHub.AccountGroup(recipientId))
                    .SendAsync("adminRoomJoinRequestReceived", cancellationToken);
                push.Enqueue(recipientId, new WebPushNotification(
                    "MIMO · Yönetici çağrısı",
                    $"{dispatch.Request.RequesterName}, “{dispatch.Request.RoomName}” odasına katılmanı istiyor.",
                    $"admin-room:{dispatch.Request.Id:N}"));
            }
            return Ok(dispatch.Request);
        }
        catch (KeyNotFoundException exception) { return NotFound(new { detail = exception.Message }); }
        catch (UnauthorizedAccessException exception)
        {
            return StatusCode(StatusCodes.Status403Forbidden, new { detail = exception.Message });
        }
        catch (InvalidOperationException exception) { return Conflict(new { detail = exception.Message }); }
    }

    [HttpGet("api/admin/room-join-requests")]
    public async Task<IActionResult> Get(CancellationToken cancellationToken)
    {
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var accountId) ||
            !await requests.CanManageAsync(accountId, cancellationToken)) return Forbid();
        Response.Headers.CacheControl = "no-store";
        return Ok(await requests.GetRequestsAsync(accountId, cancellationToken));
    }

    [HttpPost("api/admin/room-join-requests/{requestId:guid}/access")]
    public async Task<IActionResult> CreateAccess(Guid requestId, CancellationToken cancellationToken)
    {
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var accountId) ||
            !await requests.CanManageAsync(accountId, cancellationToken)) return Forbid();
        var access = await requests.CreateAccessAsync(accountId, requestId, cancellationToken);
        return access is null ? NotFound(new { detail = "Çağrı artık geçerli değil veya oda kapandı." }) : Ok(access);
    }

    [HttpDelete("api/admin/room-join-requests/{requestId:guid}")]
    public async Task<IActionResult> Delete(Guid requestId, CancellationToken cancellationToken)
    {
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var accountId) ||
            !await requests.DeleteAsync(accountId, requestId, cancellationToken)) return Forbid();
        return NoContent();
    }
}
