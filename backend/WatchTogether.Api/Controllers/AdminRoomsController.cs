using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.SignalR;
using WatchTogether.Api.Hubs;
using WatchTogether.Api.Moderation;
using WatchTogether.Api.Realtime;
using WatchTogether.Application.Contracts;
using WatchTogether.Infrastructure.Persistence;

namespace WatchTogether.Api.Controllers;

[ApiController]
[Authorize]
[Route("api/admin/rooms")]
public sealed class AdminRoomsController(
    IRoomService rooms,
    FirebaseRealtimeDatabase database,
    ModerationService moderation,
    RoomPresence presence,
    IHubContext<RoomHub> hub,
    PrivateRoomBots privateBots) : ControllerBase
{
    [HttpGet]
    public async Task<IActionResult> List(CancellationToken cancellationToken)
    {
        if (!IsPrimaryAdmin()) return Forbid();
        await rooms.GetPublicRoomsAsync();
        var records = await database.GetAsync<Dictionary<string, FirebaseRoomRecord>>("rooms", cancellationToken);
        var openRooms = (records?.Values.AsEnumerable() ?? []).Where(room => !room.IsAdminControlRoom && !room.IsClosed).ToArray();
        var owners = await Task.WhenAll(openRooms
            .Where(room => room.OwnerAccountId is not null)
            .Select(room => room.OwnerAccountId!.Value)
            .Distinct()
            .Select(async id => (Id: id, Account: await database.GetAsync<FirebaseAccountRecord>($"accounts/{id:N}", cancellationToken))));
        var accounts = owners.ToDictionary(owner => owner.Id, owner => owner.Account);
        Response.Headers.CacheControl = "no-store";
        return Ok(openRooms
            .OrderByDescending(room => room.CreatedAt)
            .Select(room =>
            {
                var owner = room.OwnerAccountId is { } ownerId ? accounts.GetValueOrDefault(ownerId) : null;
                var roomType = !room.IsPublic
                    ? room.IsOneToOne ? "pair" : "private"
                    : room.OwnerAccountId is null ? "public"
                    : owner?.IsBot == true ? "bot" : "group";
                return new AdminManagedRoom(room.Id, room.Name, room.JoinCode, roomType,
                    room.IsPublic, room.IsOneToOne, room.IsLocked, presence.GetMemberCount(room.Id),
                    owner?.DisplayName ?? (room.OwnerAccountId is null ? null : room.Members.FirstOrDefault()?.DisplayName),
                    owner?.IsBot == true, room.CreatedAt);
            })
            .ToArray());
    }

    [HttpPut("{roomId:guid}/inappropriate-name")]
    public async Task<IActionResult> SetInappropriateName(Guid roomId, CancellationToken cancellationToken)
    {
        if (!IsPrimaryAdmin()) return Forbid();
        await presence.AdminRoomChange.WaitAsync(cancellationToken);
        LiveRoom? live = null;
        try
        {
            var path = $"rooms/{roomId:N}";
            var record = await database.GetAsync<FirebaseRoomRecord>(path, cancellationToken);
            if (record is null || record.IsPublic || record.IsAdminControlRoom || record.IsClosed)
                return NotFound();

            live = presence.ForRoom(roomId);
            if (live?.IsClosed == true) return NotFound();
            if (live is not null) await live.ActivityChange.WaitAsync(cancellationToken);
            try
            {
                var renamed = false;
                await database.UpdateAsync<FirebaseRoomRecord>(path, current =>
                {
                    renamed = !current.IsPublic && !current.IsAdminControlRoom && !current.IsClosed;
                    if (renamed) current.Name = "UYGUNSUZ";
                    return current;
                }, cancellationToken);
                if (!renamed) return NotFound();

                if (live is not null)
                {
                    lock (live.Sync) live.Name = "UYGUNSUZ";
                    await hub.Clients.Group($"room:{roomId}").SendAsync("roomNameChanged", "UYGUNSUZ", cancellationToken);
                }
                return NoContent();
            }
            finally { if (live is not null) live.ActivityChange.Release(); }
        }
        finally { presence.AdminRoomChange.Release(); }
    }

    [HttpDelete("{roomId:guid}")]
    public async Task<IActionResult> Close(Guid roomId, CancellationToken cancellationToken)
    {
        if (!IsPrimaryAdmin()) return Forbid();
        await presence.AdminRoomChange.WaitAsync(cancellationToken);
        try
        {
            var record = await database.GetAsync<FirebaseRoomRecord>($"rooms/{roomId:N}", cancellationToken);
            if (record is null || record.IsClosed) return NotFound();

            var botState = await database.GetAsync<PrivateBotRoomState>("privateRoomBotState", cancellationToken);
            if (botState?.Rooms.Any(room => room.Id == roomId) == true &&
                await privateBots.TryCloseAsync(roomId, cancellationToken))
                return NoContent();

            record = await database.GetAsync<FirebaseRoomRecord>($"rooms/{roomId:N}", cancellationToken);
            if (record is null || record.IsClosed) return NoContent();

            var live = presence.ForRoom(roomId);
            var activityLocked = false;
            var closeStarted = false;
            try
            {
                if (live is not null)
                {
                    await live.ActivityChange.WaitAsync(cancellationToken);
                    activityLocked = true;
                    closeStarted = presence.BeginAdminClose(live);
                    if (!closeStarted) return Conflict(new { detail = "Oda zaten kapanıyor; tekrar dene." });
                }

                bool closed;
                try { closed = await rooms.CloseRoomAsAdminAsync(roomId); }
                catch
                {
                    if (closeStarted) presence.ReopenAfterAdminClose(live!);
                    throw;
                }
                if (!closed)
                {
                    if (closeStarted) presence.ReopenAfterAdminClose(live!);
                    return NotFound();
                }

                if (live is not null)
                {
                    lock (live.Sync) { live.BotSpeakers = []; live.Bots = []; }
                    var connections = presence.FinishAdminClose(live);
                    try
                    {
                        await hub.Clients.Group($"room:{roomId}").SendAsync("roomClosed", cancellationToken);
                    }
                    finally
                    {
                        await Task.WhenAll(connections.Select(connection =>
                            hub.Groups.RemoveFromGroupAsync(connection, $"room:{roomId}", cancellationToken)));
                    }
                }
                return NoContent();
            }
            finally { if (activityLocked) live!.ActivityChange.Release(); }
        }
        finally { presence.AdminRoomChange.Release(); }
    }

    private bool IsPrimaryAdmin() =>
        Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var accountId) &&
        moderation.IsAdmin(accountId);
}

public sealed record AdminManagedRoom(
    Guid Id, string Name, string JoinCode, string RoomType, bool IsPublic, bool IsOneToOne,
    bool IsLocked, int MemberCount, string? OwnerDisplayName, bool OwnerIsBot, DateTime CreatedAt);
