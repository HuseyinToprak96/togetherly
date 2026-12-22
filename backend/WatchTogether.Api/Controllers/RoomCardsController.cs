using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.SignalR;
using WatchTogether.Api.Hubs;
using WatchTogether.Api.Moderation;
using WatchTogether.Api.Realtime;
using WatchTogether.Application.Contracts;
using WatchTogether.Infrastructure.Persistence;

namespace WatchTogether.Api.Controllers;

[ApiController]
[Authorize]
public sealed class RoomCardsController(RoomCardService cards, RoomUsageService usage,
    SocialFeatureSettings features, ModerationService moderation, FirebaseRealtimeDatabase database,
    IHubContext<RoomHub> hub) : ControllerBase
{
    [HttpGet("api/room-rights")]
    public async Task<IActionResult> Rights(CancellationToken cancellationToken)
    {
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var accountId)) return Unauthorized();
        var daily = await usage.GetTodayUsageAsync(accountId);
        var available = await cards.AvailableAsync(accountId, cancellationToken);
        var tariffs = await features.GetEffectiveOperationTariffsAsync(cancellationToken);
        var friendTariff = await features.GetEffectiveTariffAsync(SocialFeatureSettings.FriendRequests, cancellationToken);
        var friendLimit = await features.GetDailyFriendRequestLimitAsync(cancellationToken);
        var usageLimits = await features.GetDailyRoomUsageLimitsAsync(cancellationToken);
        var wallet = await database.GetAsync<FirebaseWalletRecord>($"wallets/{accountId:N}", cancellationToken);
        var task = wallet?.DailyTasks.GetValueOrDefault(DailyTaskRules.PeriodKey(DateTimeOffset.UtcNow));
        Response.Headers.CacheControl = "no-store";
        return Ok(new
        {
            voiceRemaining = Math.Max(0L, (long)usageLimits.VoiceJoins + daily.ExtraVoiceJoins - daily.PublicRoomJoins) + (task?.VoiceJoins ?? 0),
            extensionsRemaining = Math.Max(0L, (long)usageLimits.TimeExtensions + daily.ExtraTimeExtensions - daily.TimeExtensions) + (task?.TimeExtensions ?? 0),
            voiceUnlimited = moderation.IsAdmin(accountId) || tariffs.VoiceEntry == 0,
            extensionsUnlimited = moderation.IsAdmin(accountId) || tariffs.TimeExtension == 0,
            friendRequestsRemaining = Math.Max(0L, (long)friendLimit + daily.ExtraFriendRequests - daily.FriendRequests) + (task?.FriendRequests ?? 0),
            friendRequestsUnlimited = friendTariff.Price == 0,
            cards = available
        });
    }

    [HttpPost("api/room-cards/gift")]
    public async Task<IActionResult> Gift(RoomCardGiftRequest request, CancellationToken cancellationToken)
    {
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var senderId))
            return Unauthorized();
        if (request.RecipientAccountId == Guid.Empty || request.RecipientAccountId == senderId ||
            request.OperationId == Guid.Empty || string.IsNullOrWhiteSpace(request.Day))
            return BadRequest(new { detail = "Hediye alıcısı, kart ve işlem kimliği gerekli." });
        if (await database.GetAsync<FirebaseAccountRecord>($"accounts/{request.RecipientAccountId:N}", cancellationToken)
            is not { IsGuest: false, IsBot: false })
            return BadRequest(new { detail = "Oda kartı yalnızca üye hesabına gönderilebilir." });
        try
        {
            var gifted = await cards.GiftAsync(senderId, request.RecipientAccountId, request.Day, request.OperationId, cancellationToken);
            var sender = await database.GetAsync<FirebaseAccountRecord>($"accounts/{senderId:N}", cancellationToken)
                ?? throw new InvalidOperationException("Kartı gönderen hesap bulunamadı.");
            var message = new DirectMessageDto(request.OperationId, senderId, request.RecipientAccountId,
                sender.DisplayName, gifted.ExpiresAt is null ? "Kalıcı kart gönderildi." : "24 saatlik oda açma kartı gönderildi.",
                DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(), Type: "room-card-gift");
            var conversationPath = SocialOperations.ConversationPath(senderId, request.RecipientAccountId);
            await database.TryCreateAsync(conversationPath, new FirebaseDirectConversationRecord(), cancellationToken);
            await database.UpdateAsync<FirebaseDirectConversationRecord>(conversationPath, conversation =>
            {
                var previous = conversation.Messages.SingleOrDefault(item => item.Id == request.OperationId);
                if (previous is not null)
                {
                    if (previous.Type != "room-card-gift" || previous.FromAccountId != senderId ||
                        previous.ToAccountId != request.RecipientAccountId)
                        throw new GoldTransactionConflictException("Kart işlem kimliği başka bir mesajda kullanılmış.");
                    message = previous;
                    return conversation;
                }
                conversation.Messages.Add(message);
                return conversation;
            }, cancellationToken);
            await Task.WhenAll(
                hub.Clients.Group(RoomHub.AccountGroup(request.RecipientAccountId)).SendAsync("directMessageReceived", message, cancellationToken),
                hub.Clients.Group(RoomHub.AccountGroup(senderId)).SendAsync("directMessageSent", message, cancellationToken));
            return Ok(new { gifted.Day, gifted.ExpiresAt, message });
        }
        catch (GoldTransactionConflictException exception) { return Conflict(new { detail = exception.Message }); }
    }

    [HttpGet("api/admin/room-cards")]
    public async Task<IActionResult> Settings(CancellationToken cancellationToken)
    {
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var accountId) ||
            !await moderation.CanAccessAdminMenuAsync(accountId, "social", cancellationToken)) return Forbid();
        Response.Headers.CacheControl = "no-store";
        return Ok(await cards.GetSettingsAsync(cancellationToken));
    }

    [HttpPut("api/admin/room-cards")]
    public async Task<IActionResult> SetSettings(RoomCardSettingsRequest request, CancellationToken cancellationToken)
    {
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var accountId) ||
            !await moderation.CanAccessAdminMenuAsync(accountId, "social", cancellationToken)) return Forbid();
        if (request.Enabled is null || request.DailyCount is null or < 0 or > 10000 ||
            request.DailyCountWithoutGold is null or < 0 or > 10000)
            return BadRequest(new { detail = "Günlük kart sayısı 0 ile 10000 arasında olmalı." });
        await features.ChangeGate.WaitAsync(cancellationToken);
        try
        {
            var settings = new RoomCardSettings(request.Enabled.Value, request.DailyCount.Value, request.DailyCountWithoutGold.Value);
            await cards.SetSettingsAsync(settings, cancellationToken);
            return Ok(settings);
        }
        finally { features.ChangeGate.Release(); }
    }

    [HttpPost("api/admin/room-cards/grant")]
    public async Task<IActionResult> Grant(RoomCardGrantRequest request, CancellationToken cancellationToken)
    {
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var accountId) ||
            !await moderation.CanAccessAdminMenuAsync(accountId, "members", cancellationToken)) return Forbid();
        if (request.AccountId == Guid.Empty || request.OperationId == Guid.Empty || request.Unlimited is null)
            return BadRequest(new { detail = "Hesap, işlem kimliği ve kart süresi gerekli." });
        var target = await database.GetAsync<FirebaseAccountRecord>($"accounts/{request.AccountId:N}", cancellationToken);
        if (target is null || target.IsGuest || target.IsBot)
            return BadRequest(new { detail = "Kart yalnızca kayıtlı üyelere tanımlanabilir." });
        try { await cards.GrantAsync(request.AccountId, request.OperationId, request.Unlimited.Value, cancellationToken); }
        catch (GoldTransactionConflictException exception) { return Conflict(new { detail = exception.Message }); }
        return Ok(new { detail = "Oda kartı tanımlandı." });
    }
}

public sealed record RoomCardSettingsRequest(bool? Enabled, int? DailyCount, int? DailyCountWithoutGold);
public sealed record RoomCardGrantRequest(Guid AccountId, Guid OperationId, bool? Unlimited);
public sealed record RoomCardGiftRequest(Guid RecipientAccountId, string Day, Guid OperationId);
