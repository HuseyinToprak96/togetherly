using System.Net;
using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using WatchTogether.Api.Moderation;

namespace WatchTogether.Api.Controllers;

[ApiController]
[Authorize]
[Route("api/admin/ip-bans")]
public sealed class AdminIpBansController(IpBanService bans, ModerationService moderation) : ControllerBase
{
    private bool IsPrimaryAdmin(out Guid id) =>
        Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out id) && moderation.IsAdmin(id);

    [HttpGet]
    public async Task<IActionResult> List(CancellationToken cancellationToken)
    {
        if (!IsPrimaryAdmin(out _)) return Forbid();
        if (!bans.Enabled) return StatusCode(503, new { detail = "IP ban güvenli proxy ayarları doğrulanana kadar kapalıdır." });
        var (ips, accounts) = await bans.ListAsync(cancellationToken);
        Response.Headers.CacheControl = "no-store";
        return Ok(new { ips, accounts });
    }

    [HttpGet("accounts/{accountId:guid}/addresses")]
    public async Task<IActionResult> Addresses(Guid accountId, CancellationToken cancellationToken)
    {
        if (!IsPrimaryAdmin(out _)) return Forbid();
        if (!bans.Enabled || bans.ResolveAddress(HttpContext) is null)
            return StatusCode(503, new { detail = "Güvenilir istemci IP adresi doğrulanamadı." });
        Response.Headers.CacheControl = "no-store";
        return Ok(await bans.GetAddressesAsync(accountId, cancellationToken));
    }

    [HttpPost]
    public async Task<IActionResult> Create(CreateIpBanRequest request, CancellationToken cancellationToken)
    {
        if (!IsPrimaryAdmin(out var actor)) return Forbid();
        if (!bans.Enabled || bans.ResolveAddress(HttpContext) is not { } actorAddress)
            return StatusCode(503, new { detail = "Güvenilir istemci IP adresi doğrulanamadı." });
        if (!IPAddress.TryParse(request.Address, out var address) || request.TargetAccountId == Guid.Empty)
            return BadRequest(new { detail = "Geçerli hesap ve IP seç." });
        var reason = request.Reason?.Trim();
        if (reason is null || reason.Length is < 5 or > 500)
            return BadRequest(new { detail = "Ban nedeni 5-500 karakter arasında olmalı." });
        try
        {
            await bans.CreateAsync(actor, request.TargetAccountId, actorAddress, address, reason, cancellationToken);
            return NoContent();
        }
        catch (InvalidOperationException exception) { return Conflict(new { detail = exception.Message }); }
    }

    [HttpDelete("addresses/{address}")]
    public async Task<IActionResult> RemoveIp(string address, CancellationToken cancellationToken)
    {
        if (!IsPrimaryAdmin(out _)) return Forbid();
        if (!bans.Enabled) return StatusCode(503, new { detail = "IP ban özelliği kapalı." });
        if (!IPAddress.TryParse(address, out var ip)) return BadRequest();
        await bans.RemoveIpAsync(ip, cancellationToken);
        return NoContent();
    }

    [HttpDelete("accounts/{accountId:guid}")]
    public async Task<IActionResult> RemoveAccount(Guid accountId, CancellationToken cancellationToken)
    {
        if (!IsPrimaryAdmin(out _)) return Forbid();
        if (!bans.Enabled) return StatusCode(503, new { detail = "IP ban özelliği kapalı." });
        await bans.RemoveAccountAsync(accountId, cancellationToken);
        return NoContent();
    }
}

public sealed record CreateIpBanRequest(Guid TargetAccountId, string? Address, string? Reason);
