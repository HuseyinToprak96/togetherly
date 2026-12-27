using System.Globalization;
using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using WatchTogether.Api.Moderation;
using WatchTogether.Api.Realtime;

namespace WatchTogether.Api.Controllers;

[ApiController]
[Authorize]
[Route("api/admin/service-requests")]
public sealed class AdminServiceRequestsController(ServiceRequestStore store, ModerationService moderation) : ControllerBase
{
    [HttpGet]
    public async Task<IActionResult> Get(string date, bool errorsOnly, string? cursor, CancellationToken cancellationToken,
        string? direction = null, string? service = null, bool successOnly = false, Guid? accountId = null, Guid? roomId = null)
    {
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var account) || !moderation.IsAdmin(account))
            return Forbid();
        if (!DateOnly.TryParseExact(date, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var day))
            return BadRequest(new { detail = "Geçerli bir tarih seç." });
        try
        {
            Response.Headers.CacheControl = "no-store";
            if (errorsOnly && successOnly) return BadRequest(new { detail = "Geçersiz sonuç filtresi." });
            return Ok(await store.QueryAsync(day, errorsOnly, cursor, cancellationToken, direction, service, successOnly, accountId, roomId));
        }
        catch (ArgumentException) { return BadRequest(new { detail = "Geçersiz tarih veya sayfa anahtarı." }); }
    }
}
