using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using WatchTogether.Api.Authentication;
using WatchTogether.Api.Realtime;

namespace WatchTogether.Api.Controllers;

[ApiController]
[Authorize]
[EnableRateLimiting("push-subscriptions")]
[Route("api/notifications/push")]
public sealed class WebPushController(WebPushService push) : ControllerBase
{
    [HttpGet]
    public async Task<IActionResult> Configuration(CancellationToken cancellationToken)
    {
        Response.Headers.CacheControl = "no-store";
        if (!push.Enabled) return Ok(new { enabled = false, publicKey = (string?)null });
        var keys = await push.GetKeysAsync(cancellationToken);
        return Ok(new { enabled = true, publicKey = keys.PublicKey });
    }

    [HttpPut]
    public async Task<IActionResult> Subscribe(WebPushSubscriptionRequest request, CancellationToken cancellationToken)
    {
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var accountId)) return Unauthorized();
        if (!push.Enabled) return Conflict(new { detail = "Telefon bildirimleri kapalı." });
        if (!WebPushService.ValidSubscription(request.Endpoint, request.Keys?.P256dh, request.Keys?.Auth))
            return BadRequest(new { detail = "Bildirim aboneliği geçersiz veya tarayıcının bildirim servisi desteklenmiyor." });
        var authorization = Request.Headers["Authorization"].ToString();
        if (!authorization.StartsWith("Bearer ", StringComparison.OrdinalIgnoreCase)) return Unauthorized();
        var token = authorization["Bearer ".Length..].Trim();
        await push.GetKeysAsync(cancellationToken);
        try
        {
            await push.SaveAsync(new WebPushDevice(accountId, SessionTokens.Hash(token),
                request.Endpoint!, request.Keys!.P256dh!, request.Keys.Auth!), cancellationToken);
        }
        catch (InvalidOperationException exception)
        {
            return Conflict(new { detail = exception.Message });
        }
        return NoContent();
    }

    [HttpDelete]
    public async Task<IActionResult> Unsubscribe(WebPushEndpointRequest request, CancellationToken cancellationToken)
    {
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var accountId)) return Unauthorized();
        if (string.IsNullOrWhiteSpace(request.Endpoint) || request.Endpoint.Length > 2048)
            return BadRequest(new { detail = "Bildirim aboneliği belirtilmeli." });
        await push.RemoveAsync(accountId, request.Endpoint, cancellationToken);
        return NoContent();
    }
}

public sealed record WebPushSubscriptionKeys(string? P256dh, string? Auth);
public sealed record WebPushSubscriptionRequest(string? Endpoint, WebPushSubscriptionKeys? Keys);
public sealed record WebPushEndpointRequest(string? Endpoint);
