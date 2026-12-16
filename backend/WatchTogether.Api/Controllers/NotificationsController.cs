using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.SignalR;
using WatchTogether.Api.Hubs;
using WatchTogether.Api.Realtime;
using WatchTogether.Application.Contracts;
using WatchTogether.Infrastructure.Persistence;

namespace WatchTogether.Api.Controllers;

[ApiController]
[Authorize]
[Route("api/notifications")]
public sealed class NotificationsController(
    FirebaseRealtimeDatabase db,
    IHubContext<RoomHub> hub,
    AdminRoomJoinRequestService adminRoomRequests) : ControllerBase
{
    [HttpGet]
    public async Task<IActionResult> Get()
    {
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var accountId)) return Unauthorized();
        var seenTask = db.GetAsync<Dictionary<string, string>>($"notificationSeen/{accountId:N}");
        var arrivalsTask = db.GetAsync<Dictionary<string, RoomArrivalNotification>>($"roomArrivalNotifications/{accountId:N}");
        var friendRoomsTask = db.GetAsync<Dictionary<string, FriendRoomOpenedNotification>>($"friendRoomOpenedNotifications/{accountId:N}");
        var adminRequestsTask = adminRoomRequests.GetRequestsAsync(accountId);
        await Task.WhenAll(seenTask, arrivalsTask, friendRoomsTask, adminRequestsTask);
        return Ok(new
        {
            seenIds = (await seenTask)?.Values.ToArray() ?? [],
            arrivals = (await arrivalsTask)?.Values.OrderByDescending(item => item.CreatedAt).ToArray() ?? [],
            friendRooms = (await friendRoomsTask)?.Values.OrderByDescending(item => item.CreatedAt).ToArray() ?? [],
            adminRoomRequests = await adminRequestsTask
        });
    }

    [HttpPost("seen")]
    public async Task<IActionResult> MarkSeen(MarkNotificationsSeenRequest request)
    {
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var accountId)) return Unauthorized();
        if (request.Ids is null || request.Ids.Length is 0 or > 1000 ||
            request.Ids.Any(id => string.IsNullOrWhiteSpace(id) || id.Length > 256))
            return BadRequest(new { detail = "Bildirim bilgileri geçersiz." });

        var updates = new Dictionary<string, object?>();
        foreach (var id in request.Ids.Distinct())
        {
            var key = Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(id)));
            updates[$"notificationSeen/{accountId:N}/{key}"] = id;
        }
        await db.PatchRootAsync(updates);
        await hub.Clients.Group(RoomHub.AccountGroup(accountId)).SendAsync("notificationsSeen");
        return NoContent();
    }

    [HttpDelete("arrivals/{id:guid}")]
    public async Task<IActionResult> DeleteArrival(Guid id)
    {
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var accountId)) return Unauthorized();
        await db.DeleteAsync($"roomArrivalNotifications/{accountId:N}/{id:N}");
        return NoContent();
    }

    [HttpDelete("friend-rooms/{roomId:guid}")]
    public async Task<IActionResult> DeleteFriendRoom(Guid roomId)
    {
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var accountId)) return Unauthorized();
        await db.DeleteAsync($"friendRoomOpenedNotifications/{accountId:N}/{roomId:N}");
        return NoContent();
    }
}

public sealed record MarkNotificationsSeenRequest(string[] Ids);
