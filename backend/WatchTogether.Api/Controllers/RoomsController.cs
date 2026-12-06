using Microsoft.AspNetCore.Mvc; using WatchTogether.Application.Contracts;
namespace WatchTogether.Api.Controllers;
[ApiController][Route("api/rooms")]
public class RoomsController(IRoomService rooms) : ControllerBase {
 [HttpPost] public async Task<ActionResult<RoomDto>> Create(CreateRoomRequest request) { var room=await rooms.CreateAsync(request); return CreatedAtAction(nameof(Get),new { id=room.Id },room); }
 [HttpGet("{id:guid}")] public async Task<ActionResult<RoomDto>> Get(Guid id)=>await rooms.GetAsync(id) is { } r ? Ok(r) : NotFound();
 [HttpGet("by-code/{code}")] public async Task<ActionResult<RoomDto>> GetByCode(string code)=>await rooms.GetByCodeAsync(code) is { } r ? Ok(r) : NotFound();
 [HttpPost("{code}/join")] public async Task<ActionResult<RoomDto>> Join(string code,JoinRoomRequest request)=>await rooms.JoinAsync(code,request) is { } r ? Ok(r) : NotFound();
 [HttpGet("{roomId:guid}/queue")] public async Task<ActionResult<IEnumerable<QueueItemDto>>> Queue(Guid roomId)=>await rooms.GetAsync(roomId) is { } r ? Ok(r.Queue) : NotFound();
 [HttpPost("{roomId:guid}/queue")] public async Task<ActionResult<QueueItemDto>> AddQueue(Guid roomId,AddQueueItemRequest request)=>await rooms.AddQueueAsync(roomId,request) is { } i ? Ok(i) : NotFound();
 [HttpDelete("{roomId:guid}/queue/{itemId:guid}")] public async Task<IActionResult> RemoveQueue(Guid roomId,Guid itemId)=>await rooms.RemoveQueueAsync(roomId,itemId)?NoContent():NotFound();
}
