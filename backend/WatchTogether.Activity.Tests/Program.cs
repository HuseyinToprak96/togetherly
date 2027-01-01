using System.Globalization;
using System.Net;
using System.Security.Claims;
using System.Text;
using System.Text.Json;
using Google.Apis.Auth.OAuth2;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging.Abstractions;
using WatchTogether.Api.Controllers;
using WatchTogether.Api.Moderation;
using WatchTogether.Api.Realtime;
using WatchTogether.Infrastructure.Persistence;

var primary = Guid.NewGuid();
var other = Guid.NewGuid();
var room = Guid.NewGuid();
var config = new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?>
{
    ["Firebase:DatabaseUrl"] = "https://example.invalid",
    ["Moderation:AdminAccountIds:0"] = primary.ToString()
}).Build();
var handler = new FakeDatabase();
var db = new FirebaseRealtimeDatabase(new HttpClient(handler), GoogleCredential.FromAccessToken("test"), config);
using (var stalledHandler = new StalledBodyHandler())
using (var stalledClient = new HttpClient(stalledHandler) { Timeout = TimeSpan.FromMilliseconds(150) })
{
    var stalledDatabase = new FirebaseRealtimeDatabase(stalledClient, GoogleCredential.FromAccessToken("test"), config);
    var read = stalledDatabase.GetAsync<int>("balance");
    try
    {
        await read.WaitAsync(TimeSpan.FromSeconds(2));
        throw new Exception("stalled Firebase response body did not time out");
    }
    catch (OperationCanceledException) { }
    finally { stalledHandler.Release(); }
}
var audit = new ActivityAuditService(db, NullLogger<ActivityAuditService>.Instance);
var day = DateOnly.FromDateTime(DateTime.UtcNow);
for (var index = 0; index < 105; index++)
    await audit.RecordAsync(primary, "Owner", room, "Room", "hub", "RoomHub.TakeSeat",
        index % 2 == 0 ? "error" : "success");
await audit.RecordAsync(other, "Other", room, "Room", "http", "POST Rooms.Delete", "success", 204);
await audit.RecordAsync(primary, "Owner", null, null, "ui", "lobby.button", "observed");
var first = await audit.QueryAsync(day, primary, room, false, null, default);
var second = await audit.QueryAsync(day, primary, room, false, first.NextCursor, default);
Check(first.Entries.Length == 100 && first.NextCursor is not null && second.Entries.Length == 5 &&
      first.Entries.Select(row => row.Id).Intersect(second.Entries.Select(row => row.Id)).Count() == 0,
    "combined user/room filtering and cursor pagination");
var errors = await audit.QueryAsync(day, primary, room, true, null, default);
Check(errors.Entries.Length == 53 && errors.Entries.All(entry => entry.Outcome == "error"),
    "error filtering does not include successful or other-user events");
Check((await audit.QueryAsync(day, null, room, false, null, default)).Entries.Length == 100 &&
      (await audit.QueryAsync(day, primary, null, false, null, default)).Entries.Length == 100,
    "room-only and user-only indexes are available");
var filters = await audit.GetFiltersAsync(day, default);
Check(filters.Users.Count == 2 && filters.Rooms[room.ToString("N")] == "Room", "filter choices use recorded identities");
Check(!handler.LastPatch.Contains("password", StringComparison.OrdinalIgnoreCase) &&
      !handler.LastPatch.Contains("messageText", StringComparison.OrdinalIgnoreCase), "entries contain no message or credential fields");
try
{
    await audit.QueryAsync(day.AddDays(-90), null, null, false, null, default);
    throw new Exception("old date must be rejected");
}
catch (ArgumentOutOfRangeException) { }
var oldDay = day.AddDays(-90).ToString("yyyyMMdd", CultureInfo.InvariantCulture);
handler.Values[$"activityAudit/{oldDay}/all/all/old"] = JsonSerializer.SerializeToElement("old");
await audit.DeleteExpiredAsync(default);
Check(handler.Values.Keys.All(key => !key.StartsWith($"activityAudit/{oldDay}/", StringComparison.Ordinal)),
    "expired day and all indexes are deleted");
handler.FailWrites = true;
var recorded = await audit.RecordAsync(primary, "Owner", room, "Room", "hub", "RoomHub.TakeSeat", "error");
Check(!recorded && audit.WriteFailures == 1, "failed writes are reported and counted");
var uiController = new ActivityEventsController(audit, new RoomPresence())
{
    ControllerContext = new ControllerContext
    {
        HttpContext = new DefaultHttpContext
        {
            User = new ClaimsPrincipal(new ClaimsIdentity([
                new Claim(ClaimTypes.NameIdentifier, primary.ToString()),
                new Claim("is_guest", "false"),
                new Claim(ClaimTypes.Name, "Owner")
            ], "test"))
        }
    }
};
Check(new[]
    {
        nameof(RoomsController.Public),
        nameof(RoomsController.Groups),
        nameof(RoomsController.VisiblePairs),
        nameof(RoomsController.ActivePairGames)
    }.All(action => typeof(RoomsController).GetMethod(action)!
        .GetCustomAttributes(typeof(AuthorizeAttribute), inherit: true).Length > 0),
    "all room-list endpoints require an authenticated session");
Check(await uiController.Record(new UiActivityRequest("room", "game-okey101", null)) is StatusCodeResult { StatusCode: 503 },
    "client receives an explicit failure when its event cannot be saved");
Check(await uiController.Record(new UiActivityRequest("room", "arbitrary-sensitive-text", null)) is BadRequestResult,
    "client event labels are allowlisted");
Check(await uiController.RecordWish(new NewYearWishViewRequest(0, "arbitrary-sensitive-text", primary)) is BadRequestResult &&
      await uiController.RecordWish(new NewYearWishViewRequest(100, "invalid", primary)) is BadRequestResult,
    "wish events reject unknown catalog entries and arbitrary text");
var firstWish = "Yeni yılda kalbinin istediği güzellikler birer birer kapını çalsın.";
Check(await uiController.RecordWish(new NewYearWishViewRequest(0, firstWish, other)) is ConflictResult &&
      await uiController.RecordWish(new NewYearWishViewRequest(0, firstWish, null)) is ConflictResult,
    "wish events cannot be attributed to a different or missing account");
uiController.HttpContext.User = new ClaimsPrincipal(new ClaimsIdentity([
    new Claim(ClaimTypes.NameIdentifier, primary.ToString()),
    new Claim("is_guest", "true")
], "test"));
Check(await uiController.RecordWish(new NewYearWishViewRequest(0, firstWish, primary)) is ForbidResult,
    "guest accounts cannot record wish views");
uiController.HttpContext.User = new ClaimsPrincipal(new ClaimsIdentity([
    new Claim(ClaimTypes.NameIdentifier, primary.ToString()),
    new Claim("is_guest", "false"),
    new Claim(ClaimTypes.Name, "Owner")
], "test"));
Check(await uiController.RecordWish(new NewYearWishViewRequest(0, firstWish, primary)) is StatusCodeResult { StatusCode: 503 },
    "failed wish audit writes return an explicit failure");
handler.FailWrites = false;
Check(await uiController.RecordWish(new NewYearWishViewRequest(0, firstWish, primary)) is NoContentResult,
    "a signed-in user's wish view is recorded");
var wishAudit = await audit.QueryAsync(day, primary, null, false, null, default);
Check(wishAudit.Entries.Any(entry => entry.Action == "lobby.new-year-wish" && entry.WishText == firstWish &&
      entry.AccountId == primary), "wish audit entries preserve the authenticated user and exact wish");
uiController.HttpContext.User = new ClaimsPrincipal(new ClaimsIdentity());
Check(await uiController.RecordWish(new NewYearWishViewRequest(0, firstWish, primary)) is UnauthorizedResult,
    "anonymous wish views are rejected");
var controller = new AdminActivityController(audit, new ModerationService(db, config), db)
{
    ControllerContext = new ControllerContext
    {
        HttpContext = new DefaultHttpContext
        {
            User = new ClaimsPrincipal(new ClaimsIdentity([new Claim(ClaimTypes.NameIdentifier, other.ToString())], "test"))
        }
    }
};
Check(await controller.Get(day.ToString("yyyy-MM-dd"), null, null, false, null, default) is ForbidResult,
    "non-primary users cannot read activity records");
var mobileApps = new MobileAppsController(db, new ModerationService(db, config));
mobileApps.ControllerContext = new ControllerContext
{
    HttpContext = new DefaultHttpContext
    {
        User = new ClaimsPrincipal(new ClaimsIdentity([new Claim(ClaimTypes.NameIdentifier, other.ToString())], "test"))
    }
};
var priorPatch = handler.LastPatch;
Check(await mobileApps.Update(MobileAppSettings.Defaults, default) is ForbidResult && handler.LastPatch == priorPatch,
    "non-admins cannot update mobile app settings");
mobileApps.ControllerContext = new ControllerContext
{
    HttpContext = new DefaultHttpContext
    {
        User = new ClaimsPrincipal(new ClaimsIdentity([new Claim(ClaimTypes.NameIdentifier, primary.ToString())], "test"))
    }
};
var invalidMobileSettings = MobileAppSettings.Defaults with
{
    GooglePlay = new("GOOGLE PLAY", "Yakında", "http://play.google.com/apps")
};
priorPatch = handler.LastPatch;
Check(await mobileApps.Update(invalidMobileSettings, default) is BadRequestObjectResult &&
      handler.LastPatch == priorPatch,
    "mobile app updates reject non-HTTPS store URLs without writing");
var customMobileSettings = MobileAppSettings.Defaults with
{
    Eyebrow = "MOBİL",
    Heading = "Birlikte daha yakın",
    Description = "Android uygulaması yayında.",
    GooglePlay = new("PLAY", null, "https://play.google.com/store/apps")
};
handler.FailWrites = false;
Check(await mobileApps.Update(customMobileSettings, default) is OkObjectResult { Value: MobileAppSettings saved } &&
      saved.Heading == "Birlikte daha yakın" && saved.GooglePlay?.Status is null &&
      handler.Values.TryGetValue(MobileAppSettings.Path, out var savedMobileApps) &&
      savedMobileApps.GetProperty("heading").GetString() == "Birlikte daha yakın",
    "admins can save custom teaser copy and safe published store links");
var appIdentity = new AppIdentityController(db, new ModerationService(db, config))
{
    ControllerContext = new ControllerContext
    {
        HttpContext = new DefaultHttpContext
        {
            User = new ClaimsPrincipal(new ClaimsIdentity([new Claim(ClaimTypes.NameIdentifier, other.ToString())], "test"))
        }
    }
};
Check(await appIdentity.Get(default) is OkObjectResult { Value: AppIdentity { Name: "MIMO" } },
    "application name defaults to MIMO");
priorPatch = handler.LastPatch;
Check(await appIdentity.Update(new AppIdentity("Yeni ad"), default) is ForbidResult && handler.LastPatch == priorPatch,
    "non-admins cannot change the application name");
appIdentity.HttpContext.User = new ClaimsPrincipal(
    new ClaimsIdentity([new Claim(ClaimTypes.NameIdentifier, primary.ToString())], "test"));
Check(await appIdentity.Update(new AppIdentity("  "), default) is BadRequestObjectResult &&
      await appIdentity.Update(new AppIdentity(new string('x', 41)), default) is BadRequestObjectResult &&
      await appIdentity.Update(new AppIdentity("a\nb"), default) is BadRequestObjectResult,
    "application name rejects blank, oversized and control-character values");
Check(await appIdentity.Update(new AppIdentity("  Yeni ad  "), default) is OkObjectResult { Value: AppIdentity { Name: "Yeni ad" } } &&
      await appIdentity.Get(default) is OkObjectResult { Value: AppIdentity { Name: "Yeni ad" } },
    "admin application name is saved, trimmed and read publicly");
var manifest = await appIdentity.Manifest(default) as JsonResult;
Check(JsonSerializer.Serialize(manifest?.Value).Contains("\"name\":\"Yeni ad\"", StringComparison.Ordinal),
    "web manifest uses the configured name");
Check(AppIdentity.NotificationTitle(new AppIdentity("Yeni ad"), "Dürtme") == "Yeni ad · Dürtme" &&
      AppIdentity.NotificationTitle(null, "Dürtme") == "MIMO · Dürtme",
    "push notifications use the configured name or the default");
var firebaseJson = new JsonSerializerOptions(JsonSerializerDefaults.Web);
var oldWallet = JsonSerializer.Deserialize<FirebaseWalletRecord>(
    """{"balance":42,"dailyTasks":{"20261227":{"taskCurrents":[12,null,5],"taskRemaindersMilliseconds":[500],"taskRoomSessionMilliseconds":[12000],"taskCompleted":[true,null,false],"taskRewardClaimed":[true]}}}""",
    firebaseJson)!;
var oldProgress = oldWallet.DailyTasks["20261227"];
Check(oldWallet.Balance == 42 && oldProgress.TaskCurrents["0"] == 12 && oldProgress.TaskCurrents["2"] == 5 &&
      !oldProgress.TaskCurrents.ContainsKey("1") && oldProgress.TaskRemaindersMilliseconds["0"] == 500 &&
      oldProgress.TaskRoomSessionMilliseconds["0"] == 12000 && oldProgress.TaskCompleted["0"] &&
      !oldProgress.TaskCompleted["2"] && oldProgress.TaskRewardClaimed["0"],
    "Firebase numeric-key arrays preserve sparse daily task progress and wallet balance");
var encodedWallet = JsonSerializer.SerializeToElement(oldWallet, firebaseJson);
var encodedProgress = encodedWallet.GetProperty("dailyTasks").GetProperty("20261227");
Check(encodedProgress.GetProperty("taskCurrents").GetProperty("t0").GetInt32() == 12 &&
      encodedProgress.GetProperty("taskCurrents").GetProperty("t2").GetInt32() == 5 &&
      encodedProgress.GetProperty("taskRewardClaimed").GetProperty("t0").GetBoolean(),
    "daily task progress writes nonnumeric Firebase-safe keys");
var restoredWallet = JsonSerializer.Deserialize<FirebaseWalletRecord>(encodedWallet.GetRawText(), firebaseJson)!;
Check(restoredWallet.DailyTasks["20261227"].TaskCurrents["2"] == 5 &&
      restoredWallet.DailyTasks["20261227"].TaskRewardClaimed["0"],
    "Firebase-safe task keys round-trip");
var objectProgress = JsonSerializer.Deserialize<FirebaseDailyTaskProgress>(
    """{"taskCurrents":{"0":8,"2":3},"taskRewardClaimed":{"0":true}}""", firebaseJson)!;
Check(objectProgress.TaskCurrents["0"] == 8 && objectProgress.TaskCurrents["2"] == 3 && objectProgress.TaskRewardClaimed["0"],
    "legacy numeric-key objects remain readable");
var mixedWallet = JsonSerializer.Deserialize<FirebaseWalletRecord>(
    """{"balance":7,"dailyTasks":{"20261227":{"taskCurrents":{"0":8,"t0":3,"1":2,"t1":9},"taskRewardClaimed":{"0":true,"t0":false,"1":false,"t1":true}}}}""",
    firebaseJson)!;
var mixedProgress = mixedWallet.DailyTasks["20261227"];
Check(mixedWallet.Balance == 7 && mixedProgress.TaskCurrents["0"] == 8 && mixedProgress.TaskCurrents["1"] == 9 &&
      mixedProgress.TaskRewardClaimed["0"] && mixedProgress.TaskRewardClaimed["1"],
    "mixed legacy and prefixed task keys merge without losing progress or claimed rewards");
Console.WriteLine("Activity audit and mobile-app settings checks passed.");

static void Check(bool value, string description)
{
    if (!value) throw new Exception(description);
}

public sealed class FakeDatabase : HttpMessageHandler
{
    public Dictionary<string, JsonElement> Values { get; } = new(StringComparer.Ordinal);
    public string LastPatch { get; private set; } = "";
    public bool FailWrites { get; set; }

    protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
    {
        var uri = request.RequestUri!;
        var path = Uri.UnescapeDataString(uri.AbsolutePath.Trim('/'));
        if (path.EndsWith(".json", StringComparison.Ordinal)) path = path[..^5];
        if (request.Method == HttpMethod.Patch)
        {
            if (FailWrites) return Reply(HttpStatusCode.ServiceUnavailable, "{}");
            LastPatch = await request.Content!.ReadAsStringAsync(cancellationToken);
            using var document = JsonDocument.Parse(LastPatch);
            foreach (var item in document.RootElement.EnumerateObject()) Values[item.Name] = item.Value.Clone();
            return Reply(HttpStatusCode.OK, "{}");
        }

        if (request.Method == HttpMethod.Delete)
        {
            foreach (var key in Values.Keys.Where(key => key == path || key.StartsWith(path + "/", StringComparison.Ordinal)).ToArray())
                Values.Remove(key);
            return Reply(HttpStatusCode.OK, "null");
        }
        if (Values.TryGetValue(path, out var directValue))
            return Reply(HttpStatusCode.OK, directValue.GetRawText());
        var prefix = path.Length == 0 ? "" : path + "/";
        var children = Values.Where(item => item.Key.StartsWith(prefix, StringComparison.Ordinal))
            .Select(item => (Key: item.Key[prefix.Length..], item.Value))
            .Where(item => !item.Key.Contains('/')).ToArray();
        if (uri.Query.Contains("shallow=true", StringComparison.Ordinal))
        {
            var keys = Values.Keys.Where(key => key.StartsWith(prefix, StringComparison.Ordinal))
                .Select(key => key[prefix.Length..].Split('/')[0]).Distinct()
                .ToDictionary(key => key, _ => true);
            return Reply(HttpStatusCode.OK, JsonSerializer.Serialize(keys));
        }
        var query = Microsoft.AspNetCore.WebUtilities.QueryHelpers.ParseQuery(uri.Query);
        if (query.TryGetValue("endAt", out var endAt))
        {
            var end = JsonSerializer.Deserialize<string>(endAt.ToString())!;
            children = children.Where(item => string.CompareOrdinal(item.Key, end) <= 0).ToArray();
        }
        if (query.TryGetValue("limitToLast", out var limit))
            children = children.OrderBy(item => item.Key, StringComparer.Ordinal).TakeLast(int.Parse(limit.ToString())).ToArray();
        return Reply(HttpStatusCode.OK, JsonSerializer.Serialize(children.ToDictionary(item => item.Key, item => item.Value)));
    }

    private static HttpResponseMessage Reply(HttpStatusCode status, string body) => new(status)
    {
        Content = new StringContent(body, Encoding.UTF8, "application/json")
    };
}

public sealed class StalledBodyHandler : HttpMessageHandler
{
    private readonly TaskCompletionSource _release = new(TaskCreationOptions.RunContinuationsAsynchronously);

    public void Release() => _release.TrySetResult();

    protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken) =>
        Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK) { Content = new StalledBody(_release.Task) });
}

public sealed class StalledBody(Task release) : HttpContent
{
    protected override Task SerializeToStreamAsync(Stream stream, TransportContext? context) =>
        SerializeToStreamAsync(stream, context, CancellationToken.None);

    protected override async Task SerializeToStreamAsync(Stream stream, TransportContext? context, CancellationToken cancellationToken)
    {
        await release.WaitAsync(cancellationToken);
        await stream.WriteAsync("42"u8.ToArray(), cancellationToken);
    }

    protected override bool TryComputeLength(out long length)
    {
        length = 0;
        return false;
    }
}
