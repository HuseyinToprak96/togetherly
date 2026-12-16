using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using WatchTogether.Api.Moderation;
using WatchTogether.Api.Realtime;

namespace WatchTogether.Api.Controllers;

[ApiController]
[Authorize]
[Route("api/admin/private-room-bots")]
public sealed class PrivateRoomBotsController(PrivateRoomBots bots, ModerationService moderation) : ControllerBase
{
    private async Task<bool> IsAdmin(CancellationToken cancellationToken) =>
        Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var id) &&
        await moderation.CanAccessAdminMenuAsync(id, "public-rooms", cancellationToken);

    [HttpGet]
    public async Task<IActionResult> Get(CancellationToken cancellationToken)
    {
        if (!await IsAdmin(cancellationToken)) return Forbid();
        Response.Headers.CacheControl = "no-store";
        return Ok(await bots.GetAsync(cancellationToken));
    }

    [HttpPut]
    public async Task<IActionResult> Set(PrivateBotRoomSettingsRequest request, CancellationToken cancellationToken)
    {
        if (!await IsAdmin(cancellationToken)) return Forbid();
        if (request.Enabled is not bool enabled || request.MaxRooms is not int maxRooms ||
            request.MinIntervalMinutes is not int minInterval || request.MaxIntervalMinutes is not int maxInterval ||
            request.MinDurationMinutes is not int minDuration || request.MaxDurationMinutes is not int maxDuration)
            return BadRequest(new { detail = "Bütün ayarları belirt." });
        var settings = new PrivateBotRoomSettings(enabled, maxRooms, minInterval, maxInterval, minDuration, maxDuration);
        if (!PrivateRoomBots.Valid(settings)) return BadRequest(new { detail = "Oda sayısı veya süre ayarları geçersiz." });
        try { await bots.SetAsync(settings, cancellationToken); }
        catch (PrivateBotRoomLimitException exception) { return Conflict(new { detail = exception.Message }); }
        return Ok(await bots.GetAsync(cancellationToken));
    }

    [HttpPost("avatars")]
    public async Task<IActionResult> RefreshAvatars(CancellationToken cancellationToken)
    {
        if (!await IsAdmin(cancellationToken)) return Forbid();
        if (await bots.RefreshAvatarsAsync(cancellationToken) == 0)
            return Conflict(new { detail = "Aktif botlar için değiştirilebilecek farklı avatar yok." });
        return Ok(await bots.GetAsync(cancellationToken));
    }

    [HttpPost("rooms")]
    public async Task<IActionResult> Open(PrivateBotRoomCountsRequest request, CancellationToken cancellationToken)
    {
        if (!await IsAdmin(cancellationToken)) return Forbid();
        if (!ValidCounts(request)) return BadRequest(new { detail = "Seste 8–20, dinleyicide 1–10 kişi olmalı." });
        try { return Ok(await bots.OpenAsync(request.Speakers!.Value, request.Listeners!.Value, cancellationToken)); }
        catch (PrivateBotRoomLimitException exception) { return Conflict(new { detail = exception.Message }); }
    }

    [HttpPut("rooms/{id:guid}")]
    public async Task<IActionResult> Update(Guid id, PrivateBotRoomCountsRequest request, CancellationToken cancellationToken)
    {
        if (!await IsAdmin(cancellationToken)) return Forbid();
        if (!ValidCounts(request)) return BadRequest(new { detail = "Seste 8–20, dinleyicide 1–10 kişi olmalı." });
        try { await bots.UpdateAsync(id, request.Speakers!.Value, request.Listeners!.Value, cancellationToken); }
        catch (KeyNotFoundException exception) { return NotFound(new { detail = exception.Message }); }
        return NoContent();
    }

    [HttpDelete("rooms/{id:guid}")]
    public async Task<IActionResult> Close(Guid id, CancellationToken cancellationToken)
    {
        if (!await IsAdmin(cancellationToken)) return Forbid();
        try { await bots.CloseAsync(id, cancellationToken); }
        catch (KeyNotFoundException exception) { return NotFound(new { detail = exception.Message }); }
        return NoContent();
    }

    private static bool ValidCounts(PrivateBotRoomCountsRequest request) =>
        request.Speakers is >= 8 and <= 20 && request.Listeners is >= 1 and <= 10;
}

public sealed record PrivateBotRoomSettingsRequest(bool? Enabled, int? MaxRooms, int? MinIntervalMinutes,
    int? MaxIntervalMinutes, int? MinDurationMinutes, int? MaxDurationMinutes);
public sealed record PrivateBotRoomCountsRequest(int? Speakers, int? Listeners);
