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
        var tariffs = await features.GetTariffsAsync(cancellationToken);
        if (Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var accountId) && moderation.IsAdmin(accountId))
            tariffs[SocialFeatureSettings.Calls] = tariffs[SocialFeatureSettings.Calls] with { Price = 0 };
        return Ok(tariffs);
    }

    [Authorize]
    [HttpGet("api/admin/social/tariffs")]
    public async Task<IActionResult> GetAdminTariffs(CancellationToken cancellationToken)
    {
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var accountId) || !moderation.IsAdmin(accountId))
            return Forbid();
        Response.Headers.CacheControl = "no-store";
        return Ok(await features.GetTariffsAsync(cancellationToken));
    }

    [HttpGet("api/operation-tariffs")]
    public async Task<IActionResult> GetOperationTariffs(CancellationToken cancellationToken)
    {
        Response.Headers.CacheControl = "no-store";
        if (Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var accountId) && moderation.IsAdmin(accountId))
            return Ok(new OperationTariffs());
        return Ok(await features.GetOperationTariffsAsync(cancellationToken));
    }

    [Authorize]
    [HttpGet("api/admin/operation-tariffs")]
    public async Task<IActionResult> GetAdminOperationTariffs(CancellationToken cancellationToken)
    {
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var accountId) || !moderation.IsAdmin(accountId))
            return Forbid();
        Response.Headers.CacheControl = "no-store";
        return Ok(await features.GetOperationTariffsAsync(cancellationToken));
    }

    [Authorize]
    [HttpPut("api/admin/operation-tariffs")]
    public async Task<IActionResult> SetOperationTariffs(OperationTariffsRequest request, CancellationToken cancellationToken)
    {
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var accountId) || !moderation.IsAdmin(accountId))
            return Forbid();
        if (request.Camera is null || request.CallInvitation is null || request.VoiceEntry is null ||
            request.TimeExtension is null || request.MemberTimeExtension is null || request.RoomCreation is null)
            return BadRequest(new { detail = "Tüm ücretler belirtilmeli." });
        var tariff = new OperationTariffs(request.Camera.Value, request.CallInvitation.Value, request.VoiceEntry.Value,
            request.TimeExtension.Value, request.MemberTimeExtension.Value, request.RoomCreation.Value);
        if (!SocialFeatureSettings.ValidOperationTariffs(tariff))
            return BadRequest(new { detail = "Ücretler 0 ile 1000000 arasında olmalı." });
        await features.ChangeGate.WaitAsync(cancellationToken);
        try
        {
            await features.SetOperationTariffsAsync(tariff);
            await roomHub.Clients.All.SendAsync("socialFeaturesChanged");
            return Ok(tariff);
        }
        finally { features.ChangeGate.Release(); }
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
                Task.WhenAll(ended.SelectMany(call => PrivateCallHub.CallRecipients(call).Select(account =>
                    callHub.Clients.Group(PrivateCallHub.AccountGroup(account)).SendAsync("callDisabled", call.Id)))));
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
public sealed record OperationTariffsRequest(int? Camera, int? CallInvitation, int? VoiceEntry, int? TimeExtension,
    int? MemberTimeExtension, int? RoomCreation);
