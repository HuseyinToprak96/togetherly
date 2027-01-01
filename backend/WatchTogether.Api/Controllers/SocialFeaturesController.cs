using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.SignalR;
using WatchTogether.Api.Hubs;
using WatchTogether.Api.Moderation;
using WatchTogether.Api.Realtime;
using WatchTogether.Application.Contracts;
using WatchTogether.Infrastructure.Persistence;
using WatchTogether.Domain.Entities;

namespace WatchTogether.Api.Controllers;

[ApiController]
public sealed class SocialFeaturesController(
    SocialFeatureSettings features,
    PrivateCallRegistry calls,
    ModerationService moderation,
    IHubContext<RoomHub> roomHub,
    IHubContext<PrivateCallHub> callHub,
    AvatarVisibilityService avatars,
    RoomPresence presence,
    FirebaseRealtimeDatabase? database = null,
    IRoomService? rooms = null,
    ILogger<SocialFeaturesController>? logger = null) : ControllerBase
{
    [HttpGet("api/welcome-popup")]
    public async Task<IActionResult> GetWelcomePopup(CancellationToken cancellationToken)
    {
        Response.Headers.CacheControl = "no-store";
        return Ok(await features.GetWelcomePopupAsync(cancellationToken));
    }

    [Authorize]
    [HttpPut("api/admin/welcome-popup")]
    public async Task<IActionResult> SetWelcomePopup(WelcomePopupRequest request, CancellationToken cancellationToken)
    {
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var accountId) ||
            !await moderation.CanAccessAdminMenuAsync(accountId, "social", cancellationToken))
            return Forbid();
        if (request.Enabled is null || request.Title is null || request.Message is null)
            return BadRequest(new { detail = "Bilgilendirme durumu, başlık ve metin belirtilmeli." });
        var title = request.Title.Trim();
        var message = request.Message.Trim();
        if (title.Length is < 1 or > 120 || message.Length is < 1 or > 2000)
            return BadRequest(new { detail = "Başlık en fazla 120, açıklama en fazla 2000 karakter olabilir." });
        await features.ChangeGate.WaitAsync(cancellationToken);
        try
        {
            var current = await features.GetWelcomePopupAsync(cancellationToken);
            var changed = current.Enabled != request.Enabled.Value ||
                current.Title != title ||
                current.Message != message;
            var revision = changed
                ? Math.Max(DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(), current.Revision + 1)
                : current.Revision;
            await features.SetWelcomePopupAsync(new WelcomePopupSettings(
                request.Enabled.Value, title, message, revision));
            await roomHub.Clients.All.SendAsync("welcomePopupChanged", cancellationToken);
            return Ok(await features.GetWelcomePopupAsync(cancellationToken));
        }
        finally { features.ChangeGate.Release(); }
    }

    [HttpGet("api/social/features")]
    public async Task<IActionResult> Get(CancellationToken cancellationToken)
    {
        Response.Headers.CacheControl = "no-store";
        return Ok(await features.GetAsync(cancellationToken));
    }

    [HttpGet("api/social/room-poll")]
    public async Task<IActionResult> GetRoomPoll(CancellationToken cancellationToken)
    {
        Response.Headers.CacheControl = "no-store";
        return Ok(await features.GetRoomPollSettingsAsync(cancellationToken));
    }

    [HttpGet("api/social/pair-room-durations")]
    public async Task<IActionResult> GetPairRoomDurations(CancellationToken cancellationToken)
    {
        Response.Headers.CacheControl = "no-store";
        return Ok(await features.GetPairRoomDurationSettingsAsync(cancellationToken));
    }

    [Authorize]
    [HttpPut("api/admin/social/pair-room-durations")]
    public async Task<IActionResult> SetPairRoomDurations(PairRoomDurationSettings? settings, CancellationToken cancellationToken)
    {
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var accountId) ||
            !await moderation.CanAccessAdminMenuAsync(accountId, "social", cancellationToken)) return Forbid();
        if (!SocialFeatureSettings.ValidPairRoomDurationSettings(settings))
            return BadRequest(new { detail = "Süreler 1-720 saat, ücretler 0-1000000 altın arasında olmalı ve uzun süre kısa süreden fazla olmalı." });
        await features.ChangeGate.WaitAsync(cancellationToken);
        try
        {
            await features.SetPairRoomDurationSettingsAsync(settings!, cancellationToken);
            await roomHub.Clients.All.SendAsync("socialFeaturesChanged", cancellationToken);
            return Ok(settings);
        }
        finally { features.ChangeGate.Release(); }
    }

    [Authorize]
    [HttpPut("api/admin/social/room-poll")]
    public async Task<IActionResult> SetRoomPoll(RoomPollSettingsRequest request, CancellationToken cancellationToken)
    {
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var accountId) ||
            !await moderation.CanAccessAdminMenuAsync(accountId, "social", cancellationToken)) return Forbid();
        if (request.Enabled is null || request.DurationSeconds is null or < 5 or > 3600)
            return BadRequest(new { detail = "Anket süresi 5 ile 3600 saniye arasında olmalı." });
        await features.ChangeGate.WaitAsync(cancellationToken);
        try
        {
            var settings = new RoomPollSettings(request.Enabled.Value, request.DurationSeconds.Value);
            await features.SetRoomPollSettingsAsync(settings, cancellationToken);
            if (!settings.Enabled)
            {
                var closed = new List<Guid>();
                foreach (var room in presence.Rooms)
                {
                    lock (room.Sync)
                    {
                        if (room.Poll is null) continue;
                        room.Poll = null;
                        closed.Add(room.Id);
                    }
                }
                foreach (var id in closed)
                    await roomHub.Clients.Group($"room:{id}").SendAsync("roomPollChanged", (RoomPollView?)null);
            }
            await roomHub.Clients.All.SendAsync("roomPollSettingsChanged");
            return Ok(settings);
        }
        finally { features.ChangeGate.Release(); }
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
        if (!await features.IsEnabledAsync(SocialFeatureSettings.Gold, cancellationToken))
            foreach (var feature in tariffs.Keys.ToArray())
                tariffs[feature] = tariffs[feature] with { Price = 0 };
        if (Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var accountId) && moderation.IsAdmin(accountId))
            tariffs[SocialFeatureSettings.Calls] = tariffs[SocialFeatureSettings.Calls] with { Price = 0 };
        return Ok(tariffs);
    }

    [Authorize]
    [HttpGet("api/admin/social/friend-request-limit")]
    public async Task<IActionResult> GetFriendRequestLimit(CancellationToken cancellationToken)
    {
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var accountId) ||
            !await moderation.CanAccessAdminMenuAsync(accountId, "social", cancellationToken)) return Forbid();
        Response.Headers.CacheControl = "no-store";
        return Ok(new { dailyLimit = await features.GetDailyFriendRequestLimitAsync(cancellationToken) });
    }

    [Authorize]
    [HttpPut("api/admin/social/friend-request-limit")]
    public async Task<IActionResult> SetFriendRequestLimit(FriendRequestLimitRequest request, CancellationToken cancellationToken)
    {
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var accountId) ||
            !await moderation.CanAccessAdminMenuAsync(accountId, "social", cancellationToken)) return Forbid();
        if (request.DailyLimit is null or < 0 or > 10000)
            return BadRequest(new { detail = "Günlük hak sayısı 0 ile 10000 arasında olmalı." });
        await features.ChangeGate.WaitAsync(cancellationToken);
        try
        {
            await features.SetDailyFriendRequestLimitAsync(request.DailyLimit.Value);
            await roomHub.Clients.All.SendAsync("socialFeaturesChanged", cancellationToken);
            return Ok(new { dailyLimit = request.DailyLimit.Value });
        }
        finally { features.ChangeGate.Release(); }
    }

    [Authorize]
    [HttpGet("api/admin/social/room-usage-limits")]
    public async Task<IActionResult> GetDailyRoomUsageLimits(CancellationToken cancellationToken)
    {
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var accountId) ||
            !await moderation.CanAccessAdminMenuAsync(accountId, "social", cancellationToken)) return Forbid();
        Response.Headers.CacheControl = "no-store";
        return Ok(await features.GetDailyRoomUsageLimitsAsync(cancellationToken));
    }

    [Authorize]
    [HttpPut("api/admin/social/room-usage-limits")]
    public async Task<IActionResult> SetDailyRoomUsageLimits(
        RoomUsageLimitsRequest request, CancellationToken cancellationToken)
    {
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var accountId) ||
            !await moderation.CanAccessAdminMenuAsync(accountId, "social", cancellationToken)) return Forbid();
        if (request.VoiceJoins is null or < 0 or > 10000 ||
            request.TimeExtensions is null or < 0 or > 10000)
            return BadRequest(new { detail = "Günlük sese çıkış ve süre uzatma hakları 0 ile 10000 arasında olmalı." });
        await features.ChangeGate.WaitAsync(cancellationToken);
        try
        {
            var limits = new DailyRoomUsageLimits(request.VoiceJoins.Value, request.TimeExtensions.Value);
            await features.SetDailyRoomUsageLimitsAsync(limits, cancellationToken);
            await roomHub.Clients.All.SendAsync("socialFeaturesChanged", cancellationToken);
            return Ok(limits);
        }
        finally { features.ChangeGate.Release(); }
    }

    [Authorize]
    [HttpGet("api/admin/social/tariffs")]
    public async Task<IActionResult> GetAdminTariffs(CancellationToken cancellationToken)
    {
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var accountId) || !await moderation.CanAccessAdminMenuAsync(accountId, "social", cancellationToken))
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
        return Ok(await features.GetEffectiveOperationTariffsAsync(cancellationToken));
    }

    [HttpGet("api/gifts")]
    public async Task<IActionResult> GetGifts(CancellationToken cancellationToken)
    {
        Response.Headers.CacheControl = "no-store";
        return Ok(await features.GetGiftsAsync(cancellationToken));
    }

    [Authorize]
    [HttpPut("api/admin/gifts")]
    public async Task<IActionResult> SetGifts(GiftTariffRequest?[] gifts, CancellationToken cancellationToken)
    {
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var accountId) || !await moderation.CanAccessAdminMenuAsync(accountId, "social", cancellationToken))
            return Forbid();
        if (gifts is null || gifts.Any(gift => gift is null || gift.Id is null || gift.Name is null ||
            gift.Amount is null || gift.Fee is null))
            return BadRequest(new { detail = "Her hediyenin kimliği, adı, tutarı ve kesintisi belirtilmeli." });
        var tariffs = gifts.Select(gift => new GiftTariff(gift!.Id!, gift.Name!, gift.Amount!.Value, gift.Fee!.Value)).ToArray();
        if (!SocialFeatureSettings.ValidGifts(tariffs))
            return BadRequest(new { detail = "Yirmi hediyenin tutarı ve kesintisi geçerli olmalı; kesinti tutardan küçük olmalı." });
        await features.ChangeGate.WaitAsync(cancellationToken);
        try
        {
            await features.SetGiftsAsync(tariffs);
            await roomHub.Clients.All.SendAsync("socialFeaturesChanged");
            return Ok(await features.GetGiftsAsync(cancellationToken));
        }
        finally { features.ChangeGate.Release(); }
    }

    [Authorize]
    [HttpGet("api/admin/operation-tariffs")]
    public async Task<IActionResult> GetAdminOperationTariffs(CancellationToken cancellationToken)
    {
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var accountId) || !await moderation.CanAccessAdminMenuAsync(accountId, "social", cancellationToken))
            return Forbid();
        Response.Headers.CacheControl = "no-store";
        return Ok(await features.GetOperationTariffsAsync(cancellationToken));
    }

    [Authorize]
    [HttpPut("api/admin/operation-tariffs")]
    public async Task<IActionResult> SetOperationTariffs(OperationTariffsRequest request, CancellationToken cancellationToken)
    {
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var accountId) || !await moderation.CanAccessAdminMenuAsync(accountId, "social", cancellationToken))
            return Forbid();
        if (request.Camera is null || request.CallInvitation is null || request.VoiceEntry is null ||
            request.TimeExtension is null || request.MemberTimeExtension is null || request.RoomCreation is null ||
            request.PrivateRoomCreation is null || request.PrivateYouTube is null || request.PrivateElementParkour is null ||
            request.PrivateBackgammon is null || request.PrivateMemoryMatch is null || request.PrivateTaboo is null ||
            request.PrivateOkey101 is null || request.Okey101Flag is null || request.Okey101Match is null)
            return BadRequest(new { detail = "Tüm ücretler belirtilmeli." });
        await features.ChangeGate.WaitAsync(cancellationToken);
        try
        {
            var current = await features.GetOperationTariffsAsync(cancellationToken);
            var tariff = new OperationTariffs(request.Camera.Value, request.CallInvitation.Value, request.VoiceEntry.Value,
                request.TimeExtension.Value, request.MemberTimeExtension.Value, request.RoomCreation.Value,
                request.PrivateRoomCreation.Value, request.PrivateYouTube.Value, request.PrivateElementParkour.Value,
                request.PrivateBackgammon.Value, request.PrivateMemoryMatch.Value, request.PrivateTaboo.Value,
                request.PrivateOkey101.Value, request.Okey101Flag.Value, request.Okey101Match.Value,
                request.PrivateBatak ?? current.PrivateBatak, request.PrivatePisti ?? current.PrivatePisti,
                request.PrivateDrawGuess ?? current.PrivateDrawGuess, request.PrivateTeamQuiz ?? current.PrivateTeamQuiz,
                request.PrivateTeamLudo ?? current.PrivateTeamLudo, request.PrivateWordChain ?? current.PrivateWordChain);
            if (!SocialFeatureSettings.ValidOperationTariffs(tariff))
                return BadRequest(new { detail = "Ücretler 0 ile 1000000 arasında olmalı." });
            await features.SetOperationTariffsAsync(tariff);
            await roomHub.Clients.All.SendAsync("socialFeaturesChanged");
            return Ok(tariff);
        }
        finally { features.ChangeGate.Release(); }
    }

    [Authorize]
    [HttpGet("api/admin/username-change-policy")]
    public async Task<IActionResult> GetUsernameChangePolicy(CancellationToken cancellationToken)
    {
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var accountId) ||
            !await moderation.CanAccessAdminMenuAsync(accountId, "social", cancellationToken))
            return Forbid();
        Response.Headers.CacheControl = "no-store";
        return Ok(await features.GetUsernameChangePolicyAsync(cancellationToken));
    }

    [Authorize]
    [HttpPut("api/admin/username-change-policy")]
    public async Task<IActionResult> SetUsernameChangePolicy(UsernameChangePolicyRequest request, CancellationToken cancellationToken)
    {
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var accountId) ||
            !await moderation.CanAccessAdminMenuAsync(accountId, "social", cancellationToken))
            return Forbid();
        if (request.CooldownHours is null || request.InappropriatePrice is null)
            return BadRequest(new { detail = "Değiştirme süresi ve uygunsuz ad ücreti belirtilmeli." });
        var policy = new UsernameChangePolicy(request.CooldownHours.Value, request.InappropriatePrice.Value);
        await features.SetUsernameChangePolicyAsync(policy, cancellationToken);
        await roomHub.Clients.All.SendAsync("socialFeaturesChanged", cancellationToken);
        return Ok(policy);
    }

    [Authorize]
    [HttpPut("api/admin/social/tariffs/{feature}")]
    public async Task<IActionResult> SetTariff(string feature, SocialTariffRequest request, CancellationToken cancellationToken)
    {
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var accountId) ||
            !await moderation.CanAccessAdminMenuAsync(accountId, "social", cancellationToken)) return Forbid();
        if (!SocialFeatureSettings.HasTariff(feature) || request.Price is null or < 0 or > 1000000 ||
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
            !await moderation.CanAccessAdminMenuAsync(accountId, "social", cancellationToken)) return Forbid();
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
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var accountId)) return Forbid();
        var canManage = feature is SocialFeatureSettings.ModernAppearance or SocialFeatureSettings.SeasonalWeather or SocialFeatureSettings.NewYearMode
            ? await moderation.CanAccessAdminMenuAsync(accountId, "themes", cancellationToken)
            : SocialFeatureSettings.IsButtonFeature(feature)
            ? await moderation.CanAccessAdminMenuAsync(accountId, "buttons", cancellationToken)
            : feature is SocialFeatureSettings.Calls or SocialFeatureSettings.Pokes
                ? await moderation.CanAccessAdminMenuAsync(accountId, "social", cancellationToken) ||
                    await moderation.CanAccessAdminMenuAsync(accountId, "buttons", cancellationToken)
                : await moderation.CanAccessAdminMenuAsync(accountId, "social", cancellationToken);
        if (!canManage) return Forbid();
        if (!SocialFeatureSettings.IsKnown(feature) || request.Enabled is null)
            return BadRequest(new { detail = "Geçersiz özellik veya durum." });

        await features.ChangeGate.WaitAsync(cancellationToken);
        try
        {
            if (feature == SocialFeatureSettings.Gold && request.Enabled.Value &&
                !await features.IsEnabledAsync(SocialFeatureSettings.Gold, cancellationToken))
            {
                var resetAccounts = await avatars.ResetTemporaryAvatarsAsync(cancellationToken);
                var changedCalls = calls.ResetAvatars(resetAccounts);
                foreach (var live in presence.Rooms)
                {
                    await live.ActivityChange.WaitAsync(cancellationToken);
                    try
                    {
                        LiveMember[] updated;
                        lock (live.Sync)
                        {
                            updated = live.Members.Values.Where(member => member.AccountId is { } id && resetAccounts.Contains(id))
                                .Select(member => member with { AvatarId = AvatarCatalog.DefaultId }).ToArray();
                            foreach (var member in updated)
                            {
                                live.Members[member.ConnectionId] = member;
                                live.TabooGame?.UpdateAvatar(member.ConnectionId, AvatarCatalog.DefaultId);
                            }
                        }
                        foreach (var member in updated)
                            await roomHub.Clients.Group($"room:{live.Id}").SendAsync("memberUpdated", member, cancellationToken);
                        if (updated.Length > 0) await RoomHub.BroadcastTabooAsync(live, roomHub.Clients, cancellationToken);
                    }
                    finally { live.ActivityChange.Release(); }
                }
                foreach (var call in changedCalls)
                {
                    var changedAccounts = (call.Participants ?? []).Select(member => member.AccountId)
                        .Where(resetAccounts.Contains).ToArray();
                    foreach (var recipient in PrivateCallHub.CallRecipients(call))
                        await callHub.Clients.Group(PrivateCallHub.AccountGroup(recipient))
                            .SendAsync("avatarsReset", changedAccounts, cancellationToken);
                }
            }
            await features.SetAsync(feature, request.Enabled.Value);
            if (request.Enabled.Value && feature == SocialFeatureSettings.RoomYouTube)
                await EnableYouTubeInOpenRoomsAsync(cancellationToken);
            if (!request.Enabled.Value && feature == SocialFeatureSettings.RoomYouTube)
                await DisableYouTubeInOpenRoomsAsync(cancellationToken);
            if (!request.Enabled.Value && feature == SocialFeatureSettings.RoomGames)
                await DisableGamesInOpenRoomsAsync(cancellationToken);
            if (!request.Enabled.Value && feature == SocialFeatureSettings.RoomCamera)
                await DisableCamerasInOpenRoomsAsync(cancellationToken);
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

    private async Task DisableYouTubeInOpenRoomsAsync(CancellationToken cancellationToken)
    {
        foreach (var live in presence.Rooms)
        {
            await live.ActivityChange.WaitAsync(cancellationToken);
            try
            {
                RoomActivity? activity = null;
                LiveMember[] returnedMembers = [];
                bool karaokeEnded = false;
                bool cinemaEnded = false;
                bool seatCountChanged = false;
                lock (live.Sync)
                {
                    if (live.CanUseYouTube)
                    {
                        karaokeEnded = live.KaraokeMode;
                        cinemaEnded = live.CinemaMode;
                        (returnedMembers, seatCountChanged) = live.RestoreCinemaSeats();
                        live.KaraokeMode = false;
                        live.KaraokeSingerConnectionId = null;
                        live.Playback = new PlaybackState(live.Playback.ItemId, false, live.CurrentPosition(), LiveRoom.Now());
                        live.CanUseYouTube = false;
                        live.CinemaMode = false;
                        live.CinemaSeats.Clear();
                        activity = new RoomActivity(false, live.ActiveGame, live.Playback,
                            live.Backgammon?.Snapshot(), live.MemoryMatch?.Snapshot());
                    }
                }
                if (seatCountChanged && live.OwnerAccountId is { } ownerId && rooms is not null)
                {
                    try
                    {
                        if (!await rooms.SetSeatCountAsync(live.Id, ownerId, live.MicrophoneSeats))
                            logger?.LogWarning("Could not persist restored voice seat count for room {RoomId}.", live.Id);
                    }
                    catch (Exception exception) when (exception is not OperationCanceledException)
                    {
                        logger?.LogWarning(exception, "Could not persist restored voice seat count for room {RoomId}.", live.Id);
                    }
                }
                foreach (var member in returnedMembers)
                    await roomHub.Clients.Group($"room:{live.Id}").SendAsync("memberUpdated", member, cancellationToken);
                if (seatCountChanged)
                    await roomHub.Clients.Group($"room:{live.Id}").SendAsync("seatCountChanged", live.MicrophoneSeats, cancellationToken);
                if (karaokeEnded)
                    await roomHub.Clients.Group($"room:{live.Id}").SendAsync("karaokeChanged", false, (string?)null, cancellationToken);
                if (cinemaEnded)
                {
                    await roomHub.Clients.Group($"room:{live.Id}").SendAsync("cinemaSeatsChanged", new Dictionary<string, int>(), cancellationToken);
                    await roomHub.Clients.Group($"room:{live.Id}").SendAsync("cinemaModeChanged", false, cancellationToken);
                }
                if (activity is not null)
                    await roomHub.Clients.Group($"room:{live.Id}").SendAsync("roomActivityChanged", activity, cancellationToken);
            }
            finally { live.ActivityChange.Release(); }
        }
    }

    private async Task EnableYouTubeInOpenRoomsAsync(CancellationToken cancellationToken)
    {
        foreach (var live in presence.Rooms)
        {
            await live.ActivityChange.WaitAsync(cancellationToken);
            try
            {
                RoomActivity? activity = null;
                lock (live.Sync)
                {
                    if (live.RoomYouTubeEnabled && !live.CanUseYouTube)
                    {
                        live.CanUseYouTube = true;
                        activity = new RoomActivity(true, live.ActiveGame, live.Playback,
                            live.Backgammon?.Snapshot(), live.MemoryMatch?.Snapshot());
                    }
                }
                if (activity is not null)
                    await roomHub.Clients.Group($"room:{live.Id}").SendAsync("roomActivityChanged", activity, cancellationToken);
            }
            finally { live.ActivityChange.Release(); }
        }
    }

    private async Task DisableGamesInOpenRoomsAsync(CancellationToken cancellationToken)
    {
        foreach (var live in presence.Rooms)
        {
            await live.ActivityChange.WaitAsync(cancellationToken);
            try
            {
                RoomActivity? activity = null;
                LiveMember[] restoredMembers = [];
                lock (live.Sync)
                {
                    if (live.ActiveGame is not null)
                    {
                        if (live.ActiveGame == "taboo") restoredMembers = live.RestoreTabooVoiceSeats();
                        live.ActiveGame = null;
                        live.Backgammon = null;
                        live.MemoryMatch = null;
                        live.TabooGame = null;
                        live.TeamGame = null;
                        live.ColorTurn = null;
                        live.TabooSelections.Clear();
                        activity = new RoomActivity(live.CanUseYouTube, null, live.Playback, null, null);
                    }
                }
                foreach (var member in restoredMembers)
                    await roomHub.Clients.Group($"room:{live.Id}").SendAsync("memberUpdated", member, cancellationToken);
                if (activity is not null && database is not null)
                    await database.DeleteAsync($"roomGameCheckpoints/{live.Id:N}", cancellationToken);
                if (activity is not null)
                {
                    await roomHub.Clients.Group($"room:{live.Id}").SendAsync("roomActivityChanged", activity, cancellationToken);
                    await RoomHub.BroadcastTabooAsync(live, roomHub.Clients, cancellationToken);
                }
            }
            finally { live.ActivityChange.Release(); }
        }
    }

    private async Task DisableCamerasInOpenRoomsAsync(CancellationToken cancellationToken)
    {
        foreach (var live in presence.Rooms)
        {
            LiveMember[] updated;
            lock (live.Sync)
            {
                updated = live.Members.Values.Where(member => member.Cam)
                    .Select(member => member with { Cam = false }).ToArray();
                foreach (var member in updated) live.Members[member.ConnectionId] = member;
            }
            foreach (var member in updated)
                await roomHub.Clients.Group($"room:{live.Id}").SendAsync("memberUpdated", member, cancellationToken);
        }
    }
}

public sealed record SocialFeatureRequest(bool? Enabled);
public sealed record RoomPollSettingsRequest(bool? Enabled, int? DurationSeconds);
public sealed record FriendRequestLimitRequest(int? DailyLimit);
public sealed record RoomUsageLimitsRequest(int? VoiceJoins, int? TimeExtensions);
public sealed record CallDurationRequest(int? DurationMinutes);
public sealed record WelcomePopupRequest(bool? Enabled, string? Title, string? Message);
public sealed record CallDurationResponse(int? DurationMinutes);
public sealed record SocialTariffRequest(int? Price, int? DurationMinutes);
public sealed record GiftTariffRequest(string? Id, string? Name, int? Amount, int? Fee);
public sealed record OperationTariffsRequest(int? Camera, int? CallInvitation, int? VoiceEntry, int? TimeExtension,
    int? MemberTimeExtension, int? RoomCreation, int? PrivateRoomCreation = null, int? PrivateYouTube = null,
    int? PrivateElementParkour = null, int? PrivateBackgammon = null, int? PrivateMemoryMatch = null,
    int? PrivateTaboo = null, int? PrivateOkey101 = null, int? Okey101Flag = null, int? Okey101Match = null,
    int? PrivateBatak = null, int? PrivatePisti = null, int? PrivateDrawGuess = null, int? PrivateTeamQuiz = null,
    int? PrivateTeamLudo = null, int? PrivateWordChain = null);
public sealed record UsernameChangePolicyRequest(int? CooldownHours, int? InappropriatePrice);
