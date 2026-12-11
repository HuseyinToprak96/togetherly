using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.SignalR;
using WatchTogether.Api.Hubs;
using WatchTogether.Api.Moderation;
using WatchTogether.Api.Realtime;

namespace WatchTogether.Api.Controllers;

[ApiController]
public sealed class SocialFeaturesController(
    SocialFeatureSettings features,
    PrivateCallRegistry calls,
    ModerationService moderation,
    IHubContext<RoomHub> roomHub,
    IHubContext<PrivateCallHub> callHub) : ControllerBase
{
    [HttpGet("api/social/features")]
    public async Task<IActionResult> Get(CancellationToken cancellationToken)
    {
        Response.Headers.CacheControl = "no-store";
        return Ok(await features.GetAsync(cancellationToken));
    }

    [HttpGet("api/social/call-duration")]
    public async Task<IActionResult> GetCallDuration(CancellationToken cancellationToken)
    {
        Response.Headers.CacheControl = "no-store";
        return Ok(new CallDurationResponse(await features.GetCallDurationAsync(cancellationToken)));
    }

    [HttpGet("api/social/tariffs")]
    public async Task<IActionResult> GetTariffs(CancellationToken cancellationToken)
    {
        Response.Headers.CacheControl = "no-store";
        return Ok(await features.GetTariffsAsync(cancellationToken));
    }

    [Authorize]
    [HttpPut("api/admin/social/tariffs/{feature}")]
    public async Task<IActionResult> SetTariff(string feature, SocialTariffRequest request, CancellationToken cancellationToken)
    {
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var accountId) ||
            !moderation.IsAdmin(accountId)) return Forbid();
        if (!SocialFeatureSettings.IsKnown(feature) || request.Price is null or < 0 or > 1000000 ||
            request.DurationMinutes is <= 0 or > 43200 ||
            (feature is SocialFeatureSettings.Pokes or SocialFeatureSettings.FriendRequests && request.DurationMinutes is not null))
            return BadRequest(new { detail = "Ücret veya süre geçersiz." });
        await features.ChangeGate.WaitAsync(cancellationToken);
        try
        {
            await features.SetTariffAsync(feature, new SocialTariff(request.Price.Value, request.DurationMinutes));
            await roomHub.Clients.All.SendAsync("socialFeaturesChanged");
            return Ok(await features.GetTariffsAsync(cancellationToken));
        }
        finally { features.ChangeGate.Release(); }
    }

    [Authorize]
    [HttpPut("api/admin/social/call-duration")]
    public async Task<IActionResult> SetCallDuration(CallDurationRequest request, CancellationToken cancellationToken)
    {
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var accountId) ||
            !moderation.IsAdmin(accountId)) return Forbid();
        if (request.DurationMinutes is <= 0 or > 43200)
            return BadRequest(new { detail = "Süre 1 ile 43200 dakika arasında veya sınırsız olmalı." });
        await features.ChangeGate.WaitAsync(cancellationToken);
        try
        {
            await features.SetCallDurationAsync(request.DurationMinutes);
            await roomHub.Clients.All.SendAsync("socialFeaturesChanged");
            return Ok(new CallDurationResponse(request.DurationMinutes));
        }
        finally { features.ChangeGate.Release(); }
    }

    [Authorize]
    [HttpPut("api/admin/social/features/{feature}")]
    public async Task<IActionResult> Set(string feature, SocialFeatureRequest request, CancellationToken cancellationToken)
    {
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var accountId) ||
            !moderation.IsAdmin(accountId)) return Forbid();
        if (!SocialFeatureSettings.IsKnown(feature) || request.Enabled is null)
            return BadRequest(new { detail = "Geçersiz özellik veya durum." });

        await features.ChangeGate.WaitAsync(cancellationToken);
        try
        {
            await features.SetAsync(feature, request.Enabled.Value);
            var ended = feature == SocialFeatureSettings.Calls
                ? calls.SetCallingEnabled(request.Enabled.Value)
                : [];
            await Task.WhenAll(
                roomHub.Clients.All.SendAsync("socialFeaturesChanged"),
                Task.WhenAll(ended.Select(call => Task.WhenAll(
                    callHub.Clients.Group(PrivateCallHub.AccountGroup(call.CallerId)).SendAsync("callDisabled", call.Id),
                    callHub.Clients.Group(PrivateCallHub.AccountGroup(call.RecipientId)).SendAsync("callDisabled", call.Id)))));
            Response.Headers.CacheControl = "no-store";
            return Ok(await features.GetAsync());
        }
        finally { features.ChangeGate.Release(); }
    }
}

public sealed record SocialFeatureRequest(bool? Enabled);
public sealed record CallDurationRequest(int? DurationMinutes);
public sealed record CallDurationResponse(int? DurationMinutes);
public sealed record SocialTariffRequest(int? Price, int? DurationMinutes);
