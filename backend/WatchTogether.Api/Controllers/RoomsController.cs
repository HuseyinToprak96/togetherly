using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.SignalR;
using WatchTogether.Api.Hubs;
using WatchTogether.Api.Realtime;
using WatchTogether.Application.Contracts;

namespace WatchTogether.Api.Controllers;

[ApiController]
[Route("api/rooms")]
public sealed class RoomsController(
    IRoomService rooms,
    RoomPresence presence,
    RoomUsageService usage,
    GoldWalletService wallet,
    IHubContext<RoomHub> hub) : ControllerBase
{
    [Authorize]
    [HttpPost]
    public async Task<ActionResult<RoomDto>> Create(CreateRoomRequest request)
    {
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var ownerId))
            return Unauthorized();
        if (bool.TryParse(User.FindFirstValue("is_guest"), out var isGuest) && isGuest)
            return StatusCode(StatusCodes.Status403Forbidden, new { detail = "Özel oda oluşturmak için üye hesabı gerekli." });
        if (!bool.TryParse(User.FindFirstValue("username_unique"), out var usernameUnique) || !usernameUnique)
            return Conflict(new { detail = "Özel oda oluşturmadan önce benzersiz bir kullanıcı adı seç." });
        var creationTransactionId = request.IsPublic ? null : $"room-create:{Guid.NewGuid():N}";
        if (creationTransactionId is not null &&
            !await wallet.TrySpendAsync(ownerId, 10, creationTransactionId, "Özel oda oluşturma"))
            return StatusCode(StatusCodes.Status402PaymentRequired, new { detail = "Özel oda oluşturmak için 10 altın gerekli. Bakiyen yetersiz." });

        RoomDto room;
        try
        {
            room = await rooms.CreateAsync(request with { OwnerAccountId = ownerId });
        }
        catch (ArgumentException exception)
        {
            if (creationTransactionId is not null)
                await wallet.CreditAsync(ownerId, 10, $"refund:{creationTransactionId}", "Başarısız oda oluşturma iadesi");
            return BadRequest(new { detail = exception.Message });
        }
        catch (UnauthorizedAccessException exception)
        {
            if (creationTransactionId is not null)
                await wallet.CreditAsync(ownerId, 10, $"refund:{creationTransactionId}", "Başarısız oda oluşturma iadesi");
            return StatusCode(StatusCodes.Status403Forbidden, new { detail = exception.Message });
        }
        catch
        {
            if (creationTransactionId is not null)
                await wallet.CreditAsync(ownerId, 10, $"refund:{creationTransactionId}", "Başarısız oda oluşturma iadesi");
            throw;
        }
        if (request.InvitedFriendAccountId is { } friendAccountId)
            await hub.Clients.Group(RoomHub.AccountGroup(friendAccountId)).SendAsync("roomInvitationReceived", room.Id);
        return CreatedAtAction(nameof(Get), new { id = room.Id }, room);
    }

    [HttpGet("public")]
    public async Task<ActionResult<IReadOnlyList<RoomSummaryDto>>> Public()
    {
        var publicRooms = await rooms.GetPublicRoomsAsync();
        return Ok(publicRooms
            .Select(room => room with { MemberCount = presence.GetMemberCount(room.Id) })
            .ToArray());
    }

    [Authorize]
    [HttpGet("mine")]
    public async Task<ActionResult<IReadOnlyList<RoomSummaryDto>>> Mine()
    {
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var accountId))
            return Unauthorized();
        return Ok(await rooms.GetOwnedRoomsAsync(accountId));
    }

    [Authorize]
    [HttpDelete("{roomId:guid}")]
    public async Task<IActionResult> Delete(Guid roomId)
    {
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var accountId))
            return Unauthorized();
        if (!await rooms.DeleteOwnedAsync(accountId, roomId))
            return NotFound();
        await hub.Clients.Group($"room:{roomId}").SendAsync("roomDeleted");
        return NoContent();
    }

    [HttpGet("{id:guid}")]
    public async Task<ActionResult<RoomDto>> Get(Guid id)
    {
        Guid? accountId = Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var idValue) ? idValue : null;
        return await rooms.GetAsync(id, accountId) is { } room ? Ok(room) : NotFound();
    }

    [HttpGet("by-code/{code}")]
    public async Task<ActionResult<RoomDto>> GetByCode(string code)
    {
        Guid? accountId = Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var idValue) ? idValue : null;
        return await rooms.GetByCodeAsync(code, accountId) is { } room ? Ok(room) : NotFound();
    }

    [HttpPost("{code}/join")]
    public async Task<ActionResult<RoomDto>> Join(string code, JoinRoomRequest request)
    {
        if (User.Identity?.IsAuthenticated == true &&
            (!bool.TryParse(User.FindFirstValue("username_unique"), out var usernameUnique) || !usernameUnique))
            return Conflict(new { detail = "Odaya katılmadan önce benzersiz bir kullanıcı adı seç." });
        Guid? accountId = Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var idValue) ? idValue : null;
        var existing = await rooms.GetByCodeAsync(code, accountId);
        if (existing is null) return NotFound();
        if (existing.IsPublic && accountId is { } publicAccountId)
        {
            try
            {
                await usage.RecordPublicJoinAsync(publicAccountId);
            }
            catch (RoomUsageLimitException exception)
            {
                return StatusCode(StatusCodes.Status429TooManyRequests, new { detail = exception.Message });
            }
        }
        return await rooms.JoinAsync(code, request, accountId) is { } room ? Ok(room) : NotFound();
    }

    [Authorize]
    [HttpGet("invitations")]
    public async Task<ActionResult<IReadOnlyList<RoomInviteDto>>> Invitations()
    {
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var accountId))
            return Unauthorized();
        return Ok(await rooms.GetInvitationsAsync(accountId));
    }

    [Authorize]
    [HttpPost("invitations/{roomId:guid}/accept")]
    public async Task<IActionResult> AcceptInvitation(Guid roomId)
    {
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var accountId))
            return Unauthorized();
        if (!await rooms.AcceptInvitationAsync(roomId, accountId))
            return NotFound(new { detail = "Kabul edilecek oda daveti bulunamadı." });
        var acceptedRoom = await rooms.GetAsync(roomId, accountId);
        if (acceptedRoom?.OwnerAccountId is { } ownerAccountId)
            await hub.Clients.Group(RoomHub.AccountGroup(ownerAccountId))
                .SendAsync("roomInvitationAccepted", roomId, accountId);
        return NoContent();
    }

    [Authorize]
    [HttpPost("invitations/{roomId:guid}/decline")]
    public async Task<IActionResult> DeclineInvitation(Guid roomId)
    {
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var accountId))
            return Unauthorized();
        return await rooms.DeclineInvitationAsync(roomId, accountId)
            ? NoContent()
            : NotFound(new { detail = "Reddedilecek oda daveti bulunamadı." });
    }

    [Authorize]
    [HttpPost("{roomId:guid}/invitations")]
    public async Task<IActionResult> Invite(Guid roomId, InviteFriendRequest request)
    {
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var accountId))
            return Unauthorized();
        if (!await rooms.InviteFriendAsync(roomId, accountId, request.AccountId))
            return Forbid();
        await hub.Clients.Group(RoomHub.AccountGroup(request.AccountId)).SendAsync("roomInvitationReceived", roomId);
        return NoContent();
    }

    [Authorize]
    [HttpPut("{roomId:guid}/permissions")]
    public async Task<IActionResult> SetPermissions(Guid roomId, SetRoomPermissionsRequest request)
    {
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var accountId))
            return Unauthorized();
        if (!await rooms.SetPermissionsAsync(roomId, accountId, request.AccountId, request.CanInvite, request.CanKick))
            return Forbid();
        await hub.Clients.Group($"room:{roomId}").SendAsync(
            "permissionsChanged", request.AccountId, request.CanInvite, request.CanKick);
        return NoContent();
    }

    [HttpGet("{roomId:guid}/queue")]
    public async Task<ActionResult<IEnumerable<QueueItemDto>>> Queue(Guid roomId)
    {
        Guid? accountId = Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var idValue) ? idValue : null;
        return await rooms.GetAsync(roomId, accountId) is { } room ? Ok(room.Queue) : NotFound();
    }

    [HttpPost("{roomId:guid}/queue")]
    public async Task<ActionResult<QueueItemDto>> AddQueue(Guid roomId, AddQueueItemRequest request)
    {
        Guid? accountId = Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var idValue) ? idValue : null;
        var room = await rooms.GetAsync(roomId, accountId);
        if (room is null) return NotFound();
        if (!room.CanUseYouTube) return Forbid();
        return await rooms.AddQueueAsync(roomId, request) is { } item ? Ok(item) : NotFound();
    }

    [HttpDelete("{roomId:guid}/queue/{itemId:guid}")]
    public async Task<IActionResult> RemoveQueue(Guid roomId, Guid itemId)
    {
        Guid? accountId = Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var idValue) ? idValue : null;
        if (await rooms.GetAsync(roomId, accountId) is null) return NotFound();
        return await rooms.RemoveQueueAsync(roomId, itemId) ? NoContent() : NotFound();
    }
}
