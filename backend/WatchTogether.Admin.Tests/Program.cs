using System.Net;
using System.Security.Claims;
using System.Text;
using System.Text.Json.Nodes;
using System.Text.Json;
using Google.Apis.Auth.OAuth2;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Http.Features;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.SignalR;
using Microsoft.Extensions.Configuration;
using WatchTogether.Api.Controllers;
using WatchTogether.Api.Hubs;
using WatchTogether.Api.Moderation;
using WatchTogether.Api.Realtime;
using WatchTogether.Application.Providers;
using WatchTogether.Application.Contracts;
using WatchTogether.Infrastructure;
using WatchTogether.Infrastructure.Persistence;

var admin = Guid.NewGuid();
var other = Guid.NewGuid();
var config = new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?>
{
    ["Firebase:DatabaseUrl"] = "https://example.invalid",
    ["Moderation:AdminAccountIds:0"] = admin.ToString(),
}).Build();
var handler = new FakeFirebase();
var database = new FirebaseRealtimeDatabase(new HttpClient(handler), GoogleCredential.FromAccessToken("test"), config);
var rooms = new RoomService(database, Array.Empty<IMediaProvider>());
var presence = new RoomPresence();
var moderation = new ModerationService(database, config);
var games = new GameVisibilityService(database);
var hub = new TestHubContext();
var gamesController = new GameVisibilityController(games, moderation, hub);
var roomsController = new AdminPublicRoomsController(rooms, database, moderation, presence, hub);

void As(ControllerBase controller, Guid id) => controller.ControllerContext = new ControllerContext
{
    HttpContext = new DefaultHttpContext
    {
        User = new ClaimsPrincipal(new ClaimsIdentity([new Claim(ClaimTypes.NameIdentifier, id.ToString())], "test")),
    },
};
void Check(bool valid, string message)
{
    if (!valid) throw new Exception(message);
    Console.WriteLine($"PASS {message}");
}
As(gamesController, admin);
As(roomsController, admin);
var defaults = await games.GetAsync();
Check(!defaults["element-parkour"] && defaults["backgammon"] && defaults["memory-match"], "game defaults hide parkour only");
Check(await gamesController.Set("unknown", new(true), default) is BadRequestObjectResult, "unknown game rejected");
Check(await gamesController.Set("element-parkour", new(null), default) is BadRequestObjectResult, "missing visibility rejected");
As(gamesController, other);
Check(await gamesController.Set("element-parkour", new(true), default) is ForbidResult, "non-admin cannot change game visibility");
As(gamesController, admin);
Check(await gamesController.Set("element-parkour", new(true), default) is OkObjectResult &&
      (await games.GetAsync())["element-parkour"] && hub.Proxy.Events.Contains("gameVisibilityChanged"), "game visibility persists and notifies");

var roomId = Guid.NewGuid();
var live = presence.GetOrCreate(roomId, false, false, admin, true);
live.Members.Add("player", new LiveMember("player", "Player", false, false, true, admin));
presence.Track("player", roomId);
var roomHub = new RoomHub(rooms, presence, null!, null!, moderation, games)
{
    Context = new TestContext("player"),
    Clients = new TestCallerClients(hub.Proxy),
};
await roomHub.SetActiveGame("element-parkour");
await gamesController.Set("element-parkour", new(false), default);
Check(live.ActiveGame == "element-parkour", "hiding leaves an ongoing game open");
await roomHub.SetActiveGame(null);
try
{
    await roomHub.SetActiveGame("element-parkour");
    throw new Exception("hidden game was selectable");
}
catch (HubException) { Console.WriteLine("PASS hidden game cannot be selected"); }

As(roomsController, other);
Check(await roomsController.Create(new("Forbidden", 10)) is ForbidResult, "non-admin cannot create public rooms");
Check(await roomsController.SetMicrophoneMode(Guid.NewGuid(), new(false), default) is ForbidResult,
    "non-admin cannot change microphone mode");
As(roomsController, admin);
Check(await roomsController.Create(new("Test room", 1)) is BadRequestObjectResult, "invalid seat count rejected");
var openMicRoom = (AdminPublicRoom)((OkObjectResult)await roomsController.Create(new("Open microphone", 10, false))).Value!;
Check(!(await rooms.GetByCodeAsync(openMicRoom.JoinCode))!.SeatsRequired, "open microphone mode is stored on creation");
var created = (AdminPublicRoom)((OkObjectResult)await roomsController.Create(new("Test room", 3))).Value!;
var stored = await database.GetAsync<FirebaseRoomRecord>($"rooms/{created.Id:N}");
Check(stored is { IsPublic: true, OwnerAccountId: null, MicrophoneSeats: 3 } && await rooms.GetByCodeAsync(created.JoinCode) is not null,
    "admin room is persistent and stores its seat count");
var publicLive = presence.GetOrCreate(created.Id, true, false, null, false, 3);
publicLive.Members.Add("visitor", new LiveMember("visitor", "Visitor", false, false, true, other));
presence.Track("visitor", created.Id);
publicLive.Members.Add("visitor2", new LiveMember("visitor2", "Second", false, false, false, Guid.NewGuid()));
presence.Track("visitor2", created.Id);
publicLive.Members.Add("visitor3", new LiveMember("visitor3", "Third", false, false, false, Guid.NewGuid()));
presence.Track("visitor3", created.Id);
RoomHub PublicHub(string id) => new(rooms, presence, null!, null!, moderation, games)
{
    Context = new TestContext(id),
    Clients = new TestCallerClients(hub.Proxy),
};
var firstSpeaker = PublicHub("visitor");
var secondSpeaker = PublicHub("visitor2");
var thirdSpeaker = PublicHub("visitor3");
Check(await roomsController.SetMicrophoneMode(created.Id, new(false), default) is NoContentResult &&
      !(await database.GetAsync<FirebaseRoomRecord>($"rooms/{created.Id:N}"))!.SeatsRequired,
    "admin can enable open microphones and persist the setting");
await firstSpeaker.SetMedia(true, false);
Check(publicLive.Members["visitor"].Mic && publicLive.Members["visitor"].SeatIndex is null,
    "open microphone mode permits speaking without a seat");
using (var sending = JsonDocument.Parse("""{"description":{"sdp":"v=0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\na=sendrecv\r\n"}}"""))
    await firstSpeaker.Signal("visitor2", sending.RootElement);
Check(await roomsController.SetMicrophoneMode(created.Id, new(true), default) is NoContentResult &&
      !publicLive.Members["visitor"].Mic && publicLive.SeatsRequired,
    "enabling seats mutes participants without seats");
try { await firstSpeaker.SetMedia(true, false); throw new Exception("listener opened a microphone after mode change"); }
catch (HubException) { Console.WriteLine("PASS seat mode enforces microphone restriction after mode change"); }
try { await firstSpeaker.SetMedia(true, false); throw new Exception("listener opened a microphone"); }
catch (HubException) { Console.WriteLine("PASS listener cannot enable a microphone"); }
await firstSpeaker.TakeSeat(2);
await firstSpeaker.SetMedia(true, false);
Check(publicLive.Members["visitor"].Mic && publicLive.Members["visitor"].SeatIndex == 2, "seated participant can enable microphone");
try { await secondSpeaker.TakeSeat(2); throw new Exception("occupied seat taken"); }
catch (HubException) { Console.WriteLine("PASS occupied seat cannot be taken"); }
await secondSpeaker.TakeSeat(1);
await thirdSpeaker.TakeSeat(0);
Check(await roomsController.SetSeats(created.Id, new(2), default) is ConflictObjectResult &&
      publicLive.MicrophoneSeats == 3, "cannot reduce seats below occupancy");
await thirdSpeaker.LeaveSeat();
Check(await roomsController.SetSeats(created.Id, new(2), default) is NoContentResult &&
      publicLive.MicrophoneSeats == 2 && publicLive.Members["visitor"].SeatIndex == 1 &&
      publicLive.Members["visitor2"].SeatIndex == 0 &&
      (await database.GetAsync<FirebaseRoomRecord>($"rooms/{created.Id:N}"))!.MicrophoneSeats == 2,
    "seat reduction preserves seated participants and persists");
using (var sending = JsonDocument.Parse("""{"description":{"sdp":"v=0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\na=sendrecv\r\n"}}"""))
{
    try { await thirdSpeaker.Signal("visitor", sending.RootElement); throw new Exception("listener sent audio SDP"); }
    catch (HubException) { Console.WriteLine("PASS listener cannot signal outgoing audio"); }
}
using (var receiving = JsonDocument.Parse("""{"description":{"sdp":"v=0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\na=recvonly\r\n"}}"""))
    await thirdSpeaker.Signal("visitor", receiving.RootElement);
await firstSpeaker.LeaveSeat();
Check(!publicLive.Members["visitor"].Mic && publicLive.Members["visitor"].SeatIndex is null,
    "leaving a seat disables its microphone");
handler.FailNextPutPath = $"rooms/{created.Id:N}";
try
{
    await roomsController.SetClosed(created.Id, new(true), default);
    throw new Exception("failed database write was not surfaced");
}
catch (HttpRequestException)
{
    Check(!publicLive.IsClosed && presence.ForConnection("visitor") == publicLive &&
          publicLive.Members.ContainsKey("visitor"), "failed closure preserves active room");
}
await publicLive.ActivityChange.WaitAsync();
var closing = roomsController.SetClosed(created.Id, new(true), default);
await Task.Delay(50);
Check(!closing.IsCompleted, "closure waits for a join or activity to finish");
publicLive.ActivityChange.Release();
Check(await closing is NoContentResult && publicLive.IsClosed && presence.ForConnection("visitor") is null &&
      hub.Proxy.Events.Contains("roomClosed") && hub.GroupsRemoved.Contains("visitor"), "closing disconnects and notifies occupants");
Check(await rooms.GetByCodeAsync(created.JoinCode) is null &&
      !(await rooms.GetPublicRoomsAsync()).Any(room => room.Id == created.Id), "closed room cannot be entered or listed");
var list = (AdminPublicRoom[])((OkObjectResult)await roomsController.List(default)).Value!;
Check(list.Any(room => room.Id == created.Id && room.IsClosed), "admin can see closed room");
Check(await roomsController.SetClosed(created.Id, new(false), default) is NoContentResult && !publicLive.IsClosed &&
      await rooms.GetByCodeAsync(created.JoinCode) is not null, "admin can reopen room with the same code");
publicLive.Members["visitor"] = new LiveMember("visitor", "Visitor", false, false, false);
presence.Track("visitor", created.Id);
hub.GroupsRemoved.Clear();
hub.Proxy.FailNextSend = true;
try
{
    await roomsController.SetClosed(created.Id, new(true), default);
    throw new Exception("failed closure notification was not surfaced");
}
catch (IOException)
{
    Check(publicLive.IsClosed && presence.ForConnection("visitor") is null && hub.GroupsRemoved.Contains("visitor"),
        "notification failure still removes room group members");
}
Check(await roomsController.SetClosed(created.Id, new(false), default) is NoContentResult, "room reopens after notification failure");
var seed = (await rooms.GetPublicRoomsAsync()).First(room => room.JoinCode == "PUB001");
await roomsController.SetClosed(seed.Id, new(true), default);
Check(!(await rooms.GetPublicRoomsAsync()).Any(room => room.Id == seed.Id), "closed built-in room is hidden from the lobby");
await roomsController.SetClosed(seed.Id, new(false), default);
Check((await rooms.GetPublicRoomsAsync()).Any(room => room.Id == seed.Id), "built-in room can be reopened");
As(roomsController, other);
Check(await roomsController.SetClosed(created.Id, new(true), default) is ForbidResult &&
      await rooms.GetByCodeAsync(created.JoinCode) is not null, "non-admin cannot close a public room");

var secondFriend = Guid.NewGuid();
var oneWayFriend = Guid.NewGuid();
string ConversationPath(Guid first, Guid second) =>
    first.CompareTo(second) < 0 ? $"directMessages/{first:N}_{second:N}" : $"directMessages/{second:N}_{first:N}";
await database.PatchRootAsync(new Dictionary<string, object?>
{
    [$"friendships/{admin:N}/{other:N}"] = true,
    [$"friendships/{other:N}/{admin:N}"] = true,
    [$"friendships/{admin:N}/{secondFriend:N}"] = true,
    [$"friendships/{secondFriend:N}/{admin:N}"] = true,
    [$"friendships/{admin:N}/{oneWayFriend:N}"] = true,
    [ConversationPath(admin, other)] = new FirebaseDirectConversationRecord
    {
        Messages = [
            new DirectMessageDto(Guid.NewGuid(), other, admin, "Other", "Older", 10),
            new DirectMessageDto(Guid.NewGuid(), admin, other, "Me", "Latest", 30)
        ]
    },
    [ConversationPath(admin, secondFriend)] = new FirebaseDirectConversationRecord
    {
        Messages = [new DirectMessageDto(Guid.NewGuid(), secondFriend, admin, "Friend", "Hello", 20)]
    },
    [ConversationPath(admin, oneWayFriend)] = new FirebaseDirectConversationRecord
    {
        Messages = [new DirectMessageDto(Guid.NewGuid(), oneWayFriend, admin, "Former friend", "Private", 40)]
    }
});
var messagesController = new MessagesController(database, hub);
As(messagesController, admin);
var summaries = (DirectConversationSummary[])((OkObjectResult)(await messagesController.List()).Result!).Value!;
Check(summaries.Length == 2 && summaries[0].FriendId == other && summaries[0].LastMessage.Text == "Latest" &&
      summaries[0].LastMessage.FromAccountId == admin && summaries[1].FriendId == secondFriend,
    "conversation summaries contain latest messages in order and exclude non-friends");

sealed class FakeFirebase : HttpMessageHandler
{
    private readonly JsonObject _root = [];
    public string? FailNextPutPath { get; set; }

    protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
    {
        var path = Uri.UnescapeDataString(request.RequestUri!.AbsolutePath.Trim('/'));
        if (path.EndsWith(".json")) path = path[..^5];
        if (request.Method == HttpMethod.Get)
        {
            var response = Json(Read(path)?.ToJsonString() ?? "null");
            response.Headers.TryAddWithoutValidation("ETag", "\"test\"");
            return response;
        }
        var body = request.Content is null ? null : JsonNode.Parse(await request.Content.ReadAsStringAsync(cancellationToken));
        if (request.Method == HttpMethod.Put)
        {
            if (path == FailNextPutPath)
            {
                FailNextPutPath = null;
                return new HttpResponseMessage(HttpStatusCode.InternalServerError) { Content = new StringContent("test failure") };
            }
            Write(path, body);
        }
        else if (request.Method == HttpMethod.Patch)
        {
            foreach (var item in body!.AsObject()) Write(item.Key, item.Value?.DeepClone());
        }
        else if (request.Method == HttpMethod.Delete) Write(path, null);
        else throw new InvalidOperationException($"Unexpected request: {request.Method}");
        return Json("{}");
    }

    private JsonNode? Read(string path)
    {
        JsonNode? node = _root;
        foreach (var part in path.Split('/', StringSplitOptions.RemoveEmptyEntries))
            node = node is JsonObject obj && obj.TryGetPropertyValue(part, out var value) ? value : null;
        return node;
    }

    private void Write(string path, JsonNode? value)
    {
        var parts = path.Split('/', StringSplitOptions.RemoveEmptyEntries);
        var node = _root;
        foreach (var part in parts[..^1])
        {
            if (node[part] is not JsonObject) node[part] = new JsonObject();
            node = node[part]!.AsObject();
        }
        if (value is null) node.Remove(parts[^1]);
        else node[parts[^1]] = value;
    }

    private static HttpResponseMessage Json(string content) => new(HttpStatusCode.OK)
    {
        Content = new StringContent(content, Encoding.UTF8, "application/json"),
    };
}

sealed class TestProxy : IClientProxy
{
    public List<string> Events { get; } = [];
    public bool FailNextSend { get; set; }
    public Task SendCoreAsync(string method, object?[] args, CancellationToken cancellationToken = default)
    {
        if (FailNextSend)
        {
            FailNextSend = false;
            throw new IOException("Simulated notification failure");
        }
        Events.Add(method);
        return Task.CompletedTask;
    }
}
sealed class TestHubContext : IHubContext<RoomHub>, IGroupManager
{
    public TestProxy Proxy { get; } = new();
    public List<string> GroupsRemoved { get; } = [];
    public IHubClients Clients => new TestClients(Proxy);
    public IGroupManager Groups => this;
    public Task AddToGroupAsync(string connectionId, string groupName, CancellationToken cancellationToken = default) => Task.CompletedTask;
    public Task RemoveFromGroupAsync(string connectionId, string groupName, CancellationToken cancellationToken = default)
    {
        GroupsRemoved.Add(connectionId);
        return Task.CompletedTask;
    }
}
sealed class TestClients(IClientProxy proxy) : IHubClients
{
    public IClientProxy All => proxy;
    public IClientProxy AllExcept(IReadOnlyList<string> excludedConnectionIds) => proxy;
    public IClientProxy Client(string connectionId) => proxy;
    public IClientProxy Clients(IReadOnlyList<string> connectionIds) => proxy;
    public IClientProxy Group(string groupName) => proxy;
    public IClientProxy GroupExcept(string groupName, IReadOnlyList<string> excludedConnectionIds) => proxy;
    public IClientProxy Groups(IReadOnlyList<string> groupNames) => proxy;
    public IClientProxy User(string userId) => proxy;
    public IClientProxy Users(IReadOnlyList<string> userIds) => proxy;
}
sealed class TestCallerClients(IClientProxy proxy) : IHubCallerClients
{
    public IClientProxy All => proxy;
    public IClientProxy Caller => proxy;
    public IClientProxy Others => proxy;
    public IClientProxy AllExcept(IReadOnlyList<string> excludedConnectionIds) => proxy;
    public IClientProxy Client(string connectionId) => proxy;
    public IClientProxy Clients(IReadOnlyList<string> connectionIds) => proxy;
    public IClientProxy Group(string groupName) => proxy;
    public IClientProxy GroupExcept(string groupName, IReadOnlyList<string> excludedConnectionIds) => proxy;
    public IClientProxy Groups(IReadOnlyList<string> groupNames) => proxy;
    public IClientProxy OthersInGroup(string groupName) => proxy;
    public IClientProxy User(string userId) => proxy;
    public IClientProxy Users(IReadOnlyList<string> userIds) => proxy;
}
sealed class TestContext(string id) : HubCallerContext
{
    public override string ConnectionId => id;
    public override string? UserIdentifier => null;
    public override ClaimsPrincipal? User => null;
    public override IDictionary<object, object?> Items { get; } = new Dictionary<object, object?>();
    public override IFeatureCollection Features { get; } = new FeatureCollection();
    public override CancellationToken ConnectionAborted => CancellationToken.None;
    public override void Abort() { }
}
