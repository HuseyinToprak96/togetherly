using System.Reflection;
using System.Security.Claims;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.SignalR;
using WatchTogether.Api.Controllers;
using WatchTogether.Api.Hubs;
using WatchTogether.Api.Realtime;
using WatchTogether.Application.Contracts;

var presence = new RoomPresence();
var matchmaking = new Okey101MatchmakingService();
var owner = Guid.NewGuid();
var room = presence.GetOrCreate(Guid.NewGuid(), false, false, owner, false, 6, true);
room.ActiveGame = "okey101";
var flag = matchmaking.PostFlag(room.Id, "Room", "FLAG01", owner, "Owner")!;
var players = Enumerable.Range(0, 4).Select(_ => Guid.NewGuid()).ToArray();
for (var index = 0; index < 3; index++)
    room.Members[$"p{index}"] = new LiveMember($"p{index}", "Player", false, false, false, players[index], SeatIndex: index);
room.Members["duplicate"] = new LiveMember("duplicate", "Duplicate", false, false, false, players[0], SeatIndex: 3);
Check(presence.IsOkey101FlagAvailable(room.Id) && !presence.RemoveUnavailableOkey101Flag(flag, matchmaking),
    "duplicate connections do not count as different players");
room.Members["hidden"] = new LiveMember("hidden", "Hidden", false, false, false, players[3],
    SeatIndex: 4, IsHiddenFromListeners: true);
Check(presence.RemoveUnavailableOkey101Flag(flag, matchmaking) && matchmaking.GetFlag(flag.Id) is null,
    "four distinct seated players remove the flag even when one is hidden");
room.Members.Remove("hidden");
Check(presence.IsOkey101FlagAvailable(room.Id) && matchmaking.GetFlag(flag.Id) is null,
    "an old flag stays removed when a seat becomes available");
room.ActiveGame = "pisti";
var teamGameFlag = matchmaking.PostFlag(room.Id, "Room", "FLAG01", owner, "Owner", "pisti")!;
Check(presence.IsGameFlagAvailable(room.Id, "pisti") &&
      !presence.IsGameFlagAvailable(room.Id, "okey101") &&
      !presence.RemoveUnavailableOkey101Flag(teamGameFlag, matchmaking),
    "group-room flags track the selected team game rather than being limited to Okey 101");
room.ActiveGame = "okey101";
var closeFlag = matchmaking.PostFlag(room.Id, "Room", "FLAG01", owner, "Owner")!;
Check(presence.BeginAdminClose(room), "an administrator can close a private group room");
Check(presence.RemoveUnavailableOkey101Flag(closeFlag, matchmaking) &&
      !presence.IsOkey101FlagAvailable(room.Id), "closing a room removes its flag");
var smallRoom = presence.GetOrCreate(Guid.NewGuid(), false, false, owner, false, 2, true);
smallRoom.ActiveGame = "okey101";
var smallFlag = matchmaking.PostFlag(smallRoom.Id, "Room", "FLAG02", owner, "Owner")!;
smallRoom.Members["one"] = new LiveMember("one", "One", false, false, false, players[0], SeatIndex: 0);
smallRoom.Members["two"] = new LiveMember("two", "Two", false, false, false, players[1], SeatIndex: 1);
Check(presence.RemoveUnavailableOkey101Flag(smallFlag, matchmaking),
    "a room with fewer than four seats removes its flag when all seats are occupied");
var rooms = DispatchProxy.Create<IRoomService, RoomServiceStub>();
((RoomServiceStub)rooms).Room = new RoomDto(smallRoom.Id, "Room", "FLAG02", [], [],
    IsPublic: false, OwnerAccountId: owner);
var hub = new TestHub();
var controller = new Okey101MatchmakingController(matchmaking, rooms, null!, null!, null!, presence, hub)
{
    ControllerContext = new ControllerContext
    {
        HttpContext = new DefaultHttpContext { User = new ClaimsPrincipal(
            new ClaimsIdentity([new Claim(ClaimTypes.NameIdentifier, owner.ToString())], "test")) }
    }
};
Check(await controller.PostFlag(new PostOkey101FlagRequest(smallRoom.Id, 0), default) is ConflictObjectResult,
    "posting a flag for a full room fails before payment services are used");
var staleFlag = matchmaking.PostFlag(smallRoom.Id, "Room", "FLAG02", owner, "Owner")!;
Check(await controller.JoinFlag(staleFlag.Id) is ConflictObjectResult &&
      matchmaking.GetFlag(staleFlag.Id) is null && hub.Events.Contains("okey101FlagsChanged"),
    "joining an unavailable flag is rejected and broadcasts its removal");
smallRoom.Members.Clear();
smallRoom.ActiveGame = null;
Check(!presence.IsOkey101FlagAvailable(smallRoom.Id) &&
      !presence.IsOkey101FlagAvailable(Guid.NewGuid()), "closed games and missing rooms cannot post flags");
var deletedRoom = presence.GetOrCreate(Guid.NewGuid(), true, false, owner, false, 4, true);
deletedRoom.ActiveGame = "okey101";
deletedRoom.Members["owner"] = new LiveMember("owner", "Owner", false, false, true, owner, SeatIndex: 0);
presence.Track("owner", deletedRoom.Id);
var deletedFlag = matchmaking.PostFlag(deletedRoom.Id, "Room", "FLAG03", owner, "Owner")!;
var roomsController = new RoomsController(rooms, presence, hub, null!, null!, null!, null!, matchmaking)
{
    ControllerContext = controller.ControllerContext
};
Check(await roomsController.Delete(deletedRoom.Id) is NoContentResult &&
      deletedRoom.IsClosed && matchmaking.GetFlag(deletedFlag.Id) is null &&
      presence.ForConnection("owner") is null && hub.RemovedConnections.Contains("owner"),
    "deleting an open group room removes its flag and closes its live session");
Console.WriteLine("Flag lifecycle checks passed.");

static void Check(bool condition, string message)
{
    if (!condition) throw new Exception(message);
}

public class RoomServiceStub : DispatchProxy
{
    public RoomDto? Room { get; set; }
    protected override object? Invoke(MethodInfo? method, object?[]? args) =>
        method?.Name is nameof(IRoomService.GetAsync) or nameof(IRoomService.GetByCodeAsync)
            ? Task.FromResult(Room)
            : method?.Name == nameof(IRoomService.DeleteOwnedAsync) ? Task.FromResult(true)
            : throw new InvalidOperationException($"Unexpected room service call: {method?.Name}");
}

public sealed class TestHub : IHubContext<RoomHub>, IHubClients, IClientProxy, IGroupManager
{
    public List<string> Events { get; } = [];
    public List<string> RemovedConnections { get; } = [];
    IHubClients IHubContext<RoomHub>.Clients => this;
    IGroupManager IHubContext<RoomHub>.Groups => this;
    public IClientProxy All => this;
    public IClientProxy AllExcept(IReadOnlyList<string> excludedConnectionIds) => this;
    public IClientProxy Client(string connectionId) => this;
    public IClientProxy Clients(IReadOnlyList<string> connectionIds) => this;
    public IClientProxy Group(string groupName) => this;
    public IClientProxy GroupExcept(string groupName, IReadOnlyList<string> excludedConnectionIds) => this;
    public IClientProxy Groups(IReadOnlyList<string> groupNames) => this;
    public IClientProxy User(string userId) => this;
    public IClientProxy Users(IReadOnlyList<string> userIds) => this;
    public Task SendCoreAsync(string method, object?[] args, CancellationToken cancellationToken = default)
    {
        Events.Add(method);
        return Task.CompletedTask;
    }
    public Task AddToGroupAsync(string connectionId, string groupName, CancellationToken cancellationToken = default) => Task.CompletedTask;
    public Task RemoveFromGroupAsync(string connectionId, string groupName, CancellationToken cancellationToken = default)
    {
        RemovedConnections.Add(connectionId);
        return Task.CompletedTask;
    }
}
