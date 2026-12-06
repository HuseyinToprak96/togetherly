using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.SignalR;
using WatchTogether.Api.Hubs;
using WatchTogether.Application.Contracts;

namespace WatchTogether.Api.Controllers;

[ApiController]
[Route("api/rooms")]
public sealed class RoomsController(IRoomService rooms, IHubContext<RoomHub> hub) : ControllerBase
{
    [HttpPost]
    public async Task<ActionResult<RoomDto>> Create(CreateRoomRequest request)
    {
        Guid? ownerId = Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var id) ? id : null;
        var room = await rooms.CreateAsync(request with { OwnerAccountId = ownerId });
        return CreatedAtAction(nameof(Get), new { id = room.Id }, room);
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
    public async Task<ActionResult<RoomDto>> Get(Guid id) =>
        await rooms.GetAsync(id) is { } room ? Ok(room) : NotFound();

    [HttpGet("by-code/{code}")]
    public async Task<ActionResult<RoomDto>> GetByCode(string code) =>
        await rooms.GetByCodeAsync(code) is { } room ? Ok(room) : NotFound();

    [HttpPost("{code}/join")]
    public async Task<ActionResult<RoomDto>> Join(string code, JoinRoomRequest request) =>
        await rooms.JoinAsync(code, request) is { } room ? Ok(room) : NotFound();

    [HttpGet("{roomId:guid}/queue")]
    public async Task<ActionResult<IEnumerable<QueueItemDto>>> Queue(Guid roomId) =>
        await rooms.GetAsync(roomId) is { } room ? Ok(room.Queue) : NotFound();

    [HttpPost("{roomId:guid}/queue")]
    public async Task<ActionResult<QueueItemDto>> AddQueue(Guid roomId, AddQueueItemRequest request) =>
        await rooms.AddQueueAsync(roomId, request) is { } item ? Ok(item) : NotFound();

    [HttpDelete("{roomId:guid}/queue/{itemId:guid}")]
    public async Task<IActionResult> RemoveQueue(Guid roomId, Guid itemId) =>
        await rooms.RemoveQueueAsync(roomId, itemId) ? NoContent() : NotFound();
}
