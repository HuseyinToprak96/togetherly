using System.Globalization;
using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using WatchTogether.Api.Moderation;
using WatchTogether.Api.Realtime;

namespace WatchTogether.Api.Controllers;

[ApiController]
[Authorize]
[Route("api/admin/activity")]
public sealed class AdminActivityController(ActivityAuditService audit, ModerationService moderation) : ControllerBase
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
        CancellationToken cancellationToken)
    {
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var account) || !moderation.IsAdmin(account))
            return Forbid();
        if (!DateOnly.TryParseExact(date, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var day))
            return BadRequest(new { detail = "Geçerli bir tarih seç." });
        try
        {
            var result = await audit.QueryAsync(day, accountId, roomId, errorsOnly, cursor, cancellationToken);
            Response.Headers.CacheControl = "no-store";
            return Ok(result);
        }
        catch (ArgumentException) { return BadRequest(new { detail = "Geçersiz tarih veya sayfa anahtarı." }); }
    }
}
