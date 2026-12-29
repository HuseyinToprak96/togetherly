using System.Globalization;
using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using WatchTogether.Api.Moderation;
using WatchTogether.Api.Realtime;
using WatchTogether.Infrastructure.Persistence;

namespace WatchTogether.Api.Controllers;

[ApiController]
[Authorize]
[Route("api/admin/activity")]
public sealed class AdminActivityController(
    ActivityAuditService audit,
    ModerationService moderation,
    FirebaseRealtimeDatabase database) : ControllerBase
{
    [HttpGet("filters")]
    public async Task<IActionResult> Filters([FromQuery] string date, CancellationToken cancellationToken)
    {
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var account) || !moderation.IsAdmin(account))
            return Forbid();
        if (!DateOnly.TryParseExact(date, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var day))
            return BadRequest(new { detail = "Geçerli bir tarih seç." });
        try
        {
            var result = await audit.GetFiltersAsync(day, cancellationToken);
            Response.Headers.CacheControl = "no-store";
            return Ok(result);
        }
        catch (ArgumentOutOfRangeException) { return BadRequest(new { detail = "Tarih son 90 gün içinde olmalı." }); }
    }

    [HttpGet]
    public async Task<IActionResult> Get([FromQuery] string date, [FromQuery] Guid? accountId,
        [FromQuery] Guid? roomId, [FromQuery] bool errorsOnly, [FromQuery] string? cursor,
        CancellationToken cancellationToken, [FromQuery] string? source = null, [FromQuery] string? action = null)
    {
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var account))
            return Forbid();
        if (!moderation.IsAdmin(account))
        {
            if (roomId is not { } publicRoomId ||
                !await moderation.CanAccessAdminMenuAsync(account, "public-rooms", cancellationToken))
                return Forbid();
            var room = await database.GetAsync<FirebaseRoomRecord>($"rooms/{publicRoomId:N}", cancellationToken);
            if (room is not { IsPublic: true, IsAdminControlRoom: false }) return Forbid();
        }
        if (!DateOnly.TryParseExact(date, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var day))
            return BadRequest(new { detail = "Geçerli bir tarih seç." });
        if (source is not null && source is not ("hub" or "ui" or "http") || (action?.Length ?? 0) > 100)
            return BadRequest(new { detail = "Geçersiz günlük filtresi." });
        try
        {
            var excludedAccounts = moderation.IsAdmin(account)
                ? null : await moderation.GetProtectedAdminAccountsAsync(cancellationToken);
            var result = await audit.QueryAsync(day, accountId, roomId, errorsOnly, cursor, cancellationToken, source, action, excludedAccounts);
            Response.Headers.CacheControl = "no-store";
            return Ok(result);
        }
        catch (ArgumentException) { return BadRequest(new { detail = "Geçersiz tarih veya sayfa anahtarı." }); }
    }
}
