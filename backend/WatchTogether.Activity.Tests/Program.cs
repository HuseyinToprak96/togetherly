using System.Globalization;
using System.Net;
using System.Security.Claims;
using System.Text;
using System.Text.Json;
using Google.Apis.Auth.OAuth2;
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
            User = new ClaimsPrincipal(new ClaimsIdentity([new Claim(ClaimTypes.NameIdentifier, primary.ToString())], "test"))
        }
    }
};
Check(await uiController.Record(new UiActivityRequest("room", "game-okey101", null)) is StatusCodeResult { StatusCode: 503 },
    "client receives an explicit failure when its event cannot be saved");
Check(await uiController.Record(new UiActivityRequest("room", "arbitrary-sensitive-text", null)) is BadRequestResult,
    "client event labels are allowlisted");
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
