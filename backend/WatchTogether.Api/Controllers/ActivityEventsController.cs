using System.Security.Claims;
using System.Text.Json;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using WatchTogether.Api.Realtime;

namespace WatchTogether.Api.Controllers;

public sealed record UiActivityRequest(string Screen, string Action, Guid? RoomId);
public sealed record NewYearWishViewRequest(int Index, string Text, Guid? AccountId);

[ApiController]
[Authorize]
[Route("api/activity/ui")]
public sealed class ActivityEventsController(ActivityAuditService audit, RoomPresence presence) : ControllerBase
{
    private sealed record Wish(string Icon, string Text);
    private static readonly Wish[] Wishes = LoadWishes();
    private static Wish[] LoadWishes()
    {
        using var stream = typeof(ActivityEventsController).Assembly.GetManifestResourceStream("NewYearWishes.json")
            ?? throw new InvalidOperationException("Yeni yıl dilekleri yüklenemedi.");
        return JsonSerializer.Deserialize<Wish[]>(stream, new JsonSerializerOptions { PropertyNameCaseInsensitive = true })
            ?? throw new InvalidOperationException("Yeni yıl dilekleri okunamadı.");
    }

    private static readonly HashSet<string> Screens = ["lobby", "room", "admin"];
    private static readonly HashSet<string> Actions =
        ["screen", "button", "link", "select", "checkbox", "input", "room-entry", "seat", "settings", "game", "notifications", "error",
         "open-games", "close", "join", "create-room", "send", "leave", "save", "retry", "search", "delete", "cancel", "accept",
         "game-okey101", "game-taboo", "game-backgammon", "game-memory-match", "game-element-parkour", "game-truth-or-dare",
         "section-overview", "section-members", "section-gold", "section-recovery", "section-ban", "section-bans",
         "section-reports", "section-new-report", "section-moderators", "section-themes", "section-room-themes",
         "section-games", "section-social", "section-buttons", "section-avatars", "section-public-rooms", "section-administrators", "section-activity",
         "section-service-requests", "section-daily-games", "section-daily-tasks", "section-bot-settings",
         "nav-tasks", "nav-games", "nav-rooms", "nav-messages", "nav-profile", "nav-public-rooms", "nav-private-rooms", "nav-vs",
         "profile-gold-history", "profile-wallet", "profile-friends", "profile-rooms", "profile-calls",
         "daily-game-zip", "daily-game-sudoku", "daily-game-back", "daily-game-replay", "daily-game-hint",
         "daily-game-undo", "message-open-conversation", "message-open-group", "message-create-group", "message-send",
         "profile-avatar", "profile-edit-name", "profile-save-name", "profile-edit-about", "profile-save-about",
         "mic-on", "mic-off", "camera-on", "camera-off", "camera-switch", "listener", "room-settings-open", "invite-open",
         "room-minimize", "player-mode", "singer-select", "music-volume"];

    [HttpPost]
    [EnableRateLimiting("ui-activity")]
    public async Task<IActionResult> Record(UiActivityRequest request)
    {
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var account)) return Unauthorized();
        if (!Screens.Contains(request.Screen) || !Actions.Contains(request.Action)) return BadRequest();
        var live = request.RoomId is { } roomId ? presence.ForRoom(roomId) : null;
        if (request.RoomId is not null)
        {
            if (request.Screen != "room" || live is null) return BadRequest();
            lock (live.Sync)
                if (!live.Members.Values.Any(member => member.AccountId == account)) return Forbid();
        }
        var written = await audit.RecordAsync(account, User.FindFirstValue(ClaimTypes.Name), live?.Id, live?.Name,
            "ui", $"{request.Screen}.{request.Action}", request.Action == "error" ? "error" : "observed");
        return written ? NoContent() : StatusCode(StatusCodes.Status503ServiceUnavailable);
    }

    [HttpPost("new-year-wish")]
    [EnableRateLimiting("ui-activity")]
    public async Task<IActionResult> RecordWish(NewYearWishViewRequest request)
    {
        if (request.Index < 0 || request.Index >= Wishes.Length ||
            request.Text != Wishes[request.Index].Text) return BadRequest();
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var id)) return Unauthorized();
        if (!bool.TryParse(User.FindFirstValue("is_guest"), out var isGuest) || isGuest) return Forbid();
        Guid? account = id;
        if (request.AccountId != account) return Conflict();
        var written = await audit.RecordAsync(account, User.FindFirstValue(ClaimTypes.Name), null, null, "ui", "lobby.new-year-wish",
            "observed", wishText: Wishes[request.Index].Text);
        return written ? NoContent() : StatusCode(StatusCodes.Status503ServiceUnavailable);
    }
}
