using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using WatchTogether.Api.Moderation;

namespace WatchTogether.Api.Controllers;

[ApiController]
[Authorize]
[Route("api/admin/device-bans")]
public sealed class AdminDeviceBansController(DeviceBanService bans, ModerationService moderation) : ControllerBase
{
    private bool IsPrimaryAdmin(out Guid id) =>
        Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out id) && moderation.IsAdmin(id);

    [HttpGet]
    public async Task<IActionResult> List(CancellationToken ct)
    {
        if (!IsPrimaryAdmin(out _)) return Forbid();
        var (devices, accounts) = await bans.ListAsync(ct);
        Response.Headers.CacheControl = "no-store";
        return Ok(new { devices, accounts });
    }

    [HttpGet("accounts/{account:guid}/last-device")]
    public async Task<IActionResult> LastDevice(Guid account, CancellationToken ct)
    {
        if (!IsPrimaryAdmin(out _)) return Forbid();
        var last = await bans.LastDeviceAsync(account, ct);
        Response.Headers.CacheControl = "no-store";
        return Ok(new { session = last is null ? null : new { last.SessionId, last.CreatedAt } });
    }

    [HttpPost]
    public async Task<IActionResult> Create(CreateDeviceBanRequest request, CancellationToken ct)
    {
        if (!IsPrimaryAdmin(out var actor)) return Forbid();
        var actorHash = DeviceBanService.DeviceHash(HttpContext);
        if (actorHash is null) return BadRequest(new { detail = "Cihaz kimliği doğrulanamadı." });
        var reason = request.Reason?.Trim();
        if (request.TargetAccountId == Guid.Empty || request.SessionId == Guid.Empty || reason is null || reason.Length is < 5 or > 500)
            return BadRequest(new { detail = "Geçerli hesap, cihaz ve 5-500 karakterlik neden gerekli." });
        try { await bans.CreateAsync(actor, request.TargetAccountId, actorHash, request.SessionId, reason, ct); return NoContent(); }
        catch (InvalidOperationException exception) { return Conflict(new { detail = exception.Message }); }
    }

    [HttpDelete("devices/{hash}")]
    public async Task<IActionResult> RemoveDevice(string hash, CancellationToken ct)
    {
        if (!IsPrimaryAdmin(out _)) return Forbid();
        if (hash.Length != 64 || !hash.All(Uri.IsHexDigit)) return BadRequest();
        await bans.RemoveDeviceAsync(hash.ToUpperInvariant(), ct);
        return NoContent();
    }

    [HttpDelete("accounts/{account:guid}")]
    public async Task<IActionResult> RemoveAccount(Guid account, CancellationToken ct)
    {
        if (!IsPrimaryAdmin(out _)) return Forbid();
        try { await bans.RemoveAccountAsync(account, ct); return NoContent(); }
        catch (InvalidOperationException exception) { return Conflict(new { detail = exception.Message }); }
    }
}

public sealed record CreateDeviceBanRequest(Guid TargetAccountId, Guid SessionId, string? Reason);
