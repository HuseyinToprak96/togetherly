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
[Route("api/messages")]
public sealed class MessagesController(
    FirebaseRealtimeDatabase db,
    IHubContext<RoomHub> hub,
    SocialFeatureSettings features,
    SocialOperations operations,
    ModerationService moderation) : ControllerBase
{
    private const int MessagePageSize = 10;

    [HttpGet]
    public async Task<ActionResult<IReadOnlyList<DirectConversationSummary>>> List()
    {
        if (!TryGetAccountId(out var accountId)) return Unauthorized();
        var isAdministrator = await moderation.IsAdministratorAsync(accountId, HttpContext.RequestAborted);
        var friendships = await db.GetAsync<Dictionary<string, bool>>($"friendships/{accountId:N}");
        var friendIds = (friendships ?? [])
            .Where(pair => pair.Value && Guid.TryParseExact(pair.Key, "N", out _))
            .Select(pair => Guid.ParseExact(pair.Key, "N"))
            .Where(id => id != accountId)
            .ToArray();
        var summaries = await Task.WhenAll(friendIds.Select(async friendId =>
        {
            if (!await db.GetAsync<bool>($"friendships/{friendId:N}/{accountId:N}")) return null;
            var conversation = await db.GetAsync<FirebaseDirectConversationRecord>(ConversationPath(accountId, friendId));
            var last = conversation?.Messages.OrderBy(message => message.CreatedAt).LastOrDefault();
            return last is null ? null : new DirectConversationSummary(friendId,
                ProjectMessages(conversation!.Messages, isAdministrator).Last(),
                conversation!.Messages.Any(message => message.ToAccountId == accountId && message.SeenAt is null));
        }));
        return Ok(summaries.OfType<DirectConversationSummary>()
            .OrderByDescending(summary => summary.LastMessage.CreatedAt)
            .ThenBy(summary => summary.FriendId)
            .ToArray());
    }

    [HttpGet("{friendId:guid}")]
    public async Task<ActionResult<DirectMessagesPage>> Get(Guid friendId, [FromQuery] Guid? beforeMessageId = null)
    {
        if (!TryGetAccountId(out var accountId)) return Unauthorized();
        if (!await AreFriendsAsync(accountId, friendId)) return Forbid();
        var isAdministrator = await moderation.IsAdministratorAsync(accountId, HttpContext.RequestAborted);

        var conversation = await db.GetAsync<FirebaseDirectConversationRecord>(ConversationPath(accountId, friendId));
        var messages = (conversation?.Messages ?? [])
            .OrderBy(message => message.CreatedAt)
            .ToArray();
        var endIndex = messages.Length;
        if (beforeMessageId is { } cursor)
        {
            endIndex = Array.FindIndex(messages, message => message.Id == cursor);
            if (endIndex < 0) return NotFound(new { detail = "Mesaj geçmişi güncellendi. Sohbeti yeniden aç." });
        }

        var startIndex = Math.Max(0, endIndex - MessagePageSize);
        var page = ProjectMessages(messages, isAdministrator).Skip(startIndex).Take(endIndex - startIndex).ToArray();
        return Ok(new DirectMessagesPage(page, startIndex > 0));
    }

    [HttpPost("{friendId:guid}")]
    public async Task<ActionResult<DirectMessageDto>> Send(Guid friendId, SendDirectMessageRequest request)
    {
        await features.ChangeGate.WaitAsync(HttpContext.RequestAborted);
        try { return await SendCore(friendId, request); }
        finally { features.ChangeGate.Release(); }
    }

    [HttpPost("{friendId:guid}/typing")]
    public async Task<IActionResult> SetTyping(Guid friendId, DirectTypingRequest request)
    {
        if (!TryGetAccountId(out var accountId)) return Unauthorized();
        if (!await AreFriendsAsync(accountId, friendId)) return Forbid();
        if (request.Typing is null) return BadRequest(new { detail = "Yazma durumu belirtilmeli." });
        if (!await features.IsEnabledAsync(SocialFeatureSettings.Messages))
            return Conflict(new { detail = "Özel mesaj gönderimi yönetici tarafından kapatıldı." });
        var sender = await db.GetAsync<FirebaseAccountRecord>($"accounts/{accountId:N}");
        if (sender is null) return Unauthorized();
        await hub.Clients.Group(RoomHub.AccountGroup(friendId)).SendAsync(
            "directTyping", accountId, accountId.ToString("N"), sender.DisplayName, request.Typing.Value);
        return NoContent();
    }

    [HttpPut("{friendId:guid}/{messageId:guid}")]
    public async Task<IActionResult> Edit(Guid friendId, Guid messageId, EditDirectMessageRequest request)
    {
        if (!TryGetAccountId(out var accountId)) return Unauthorized();
        if (!await AreFriendsAsync(accountId, friendId)) return Forbid();
        var text = request.Text?.Trim() ?? "";
        if (text.Length is < 1 or > 2000)
            return BadRequest(new { detail = "Mesaj 1-2000 karakter arasında olmalı." });
        var path = ConversationPath(accountId, friendId);
        DirectMessageDto? edited = null;
        try
        {
            await db.UpdateAsync<FirebaseDirectConversationRecord>(path, conversation =>
            {
                var index = conversation.Messages.FindIndex(message =>
                    message.Id == messageId && message.FromAccountId == accountId && !message.IsDeleted);
                if (index < 0) throw new KeyNotFoundException("Mesaj bulunamadı.");
                edited = conversation.Messages[index] with { Text = text };
                conversation.Messages[index] = edited;
                return conversation;
            });
        }

        catch (KeyNotFoundException)
        {
            return NotFound(new { detail = "Mesaj bulunamadı veya düzenleme yetkin yok." });
        }
        await Task.WhenAll(
            hub.Clients.Group(RoomHub.AccountGroup(accountId)).SendAsync("directMessageEdited", edited),
            hub.Clients.Group(RoomHub.AccountGroup(friendId)).SendAsync("directMessageEdited", edited));
        return Ok(edited);
    }

    [HttpPut("{friendId:guid}/{messageId:guid}/reaction")]
    public async Task<IActionResult> React(Guid friendId, Guid messageId, SetMessageReactionRequest request)
    {
        if (!TryGetAccountId(out var accountId)) return Unauthorized();
        if (!await AreFriendsAsync(accountId, friendId)) return Forbid();
        if (!MessageReactions.IsAllowed(request.Emoji)) return BadRequest(new { detail = "Geçersiz tepki." });
        Dictionary<string, string>? reactions = null;
        try
        {
            await db.UpdateAsync<FirebaseDirectConversationRecord>(ConversationPath(accountId, friendId), conversation =>
            {
                var index = conversation.Messages.FindIndex(message => message.Id == messageId && !message.IsDeleted);
                if (index < 0) throw new KeyNotFoundException();
                var message = conversation.Messages[index];
                reactions = MessageReactions.Toggle(message.Reactions, accountId.ToString("N"), request.Emoji!);
                conversation.Messages[index] = message with { Reactions = reactions };
                return conversation;
            });
        }
        catch (KeyNotFoundException) { return NotFound(new { detail = "Mesaj bulunamadı." }); }
        await Task.WhenAll(
            hub.Clients.Group(RoomHub.AccountGroup(accountId)).SendAsync("directMessageReactions", messageId, reactions),
            hub.Clients.Group(RoomHub.AccountGroup(friendId)).SendAsync("directMessageReactions", messageId, reactions));
        return Ok(reactions);
    }

    [HttpDelete("{friendId:guid}/{messageId:guid}")]
    public async Task<IActionResult> Delete(Guid friendId, Guid messageId)
    {
        if (!TryGetAccountId(out var accountId)) return Unauthorized();
        if (!await AreFriendsAsync(accountId, friendId)) return Forbid();
        var path = ConversationPath(accountId, friendId);
        DirectMessageDto? deleted = null;
        try
        {
            await db.UpdateAsync<FirebaseDirectConversationRecord>(path, conversation =>
            {
                var index = conversation.Messages.FindIndex(message => message.Id == messageId && message.FromAccountId == accountId);
                if (index < 0) throw new KeyNotFoundException("Mesaj bulunamadı.");
                deleted = conversation.Messages[index] with { IsDeleted = true };
                conversation.Messages[index] = deleted;
                return conversation;
            });
        }
        catch (KeyNotFoundException)
        {
            return NotFound(new { detail = "Mesaj bulunamadı veya silme yetkin yok." });
        }
        var message = deleted ?? throw new InvalidOperationException("Silinen mesaj kaydı bulunamadı.");
        var senderIsAdmin = await moderation.IsAdministratorAsync(accountId, HttpContext.RequestAborted);
        var recipientIsAdmin = await moderation.IsAdministratorAsync(friendId, HttpContext.RequestAborted);
        await Task.WhenAll(
            hub.Clients.Group(RoomHub.AccountGroup(accountId)).SendAsync("directMessageEdited",
                ProjectMessages([message], senderIsAdmin)[0]),
            hub.Clients.Group(RoomHub.AccountGroup(friendId)).SendAsync("directMessageEdited",
                ProjectMessages([message], recipientIsAdmin)[0]));
        return NoContent();
    }

    [HttpGet("{friendId:guid}/access")]
    public async Task<IActionResult> Access(Guid friendId)
    {
        if (!TryGetAccountId(out var accountId)) return Unauthorized();
        if (!await AreFriendsAsync(accountId, friendId)) return Forbid();
        await features.ChangeGate.WaitAsync(HttpContext.RequestAborted);
        try
        {
            await operations.RecoverMessageAsync(accountId, friendId);
            var tariff = await features.GetEffectiveTariffAsync(SocialFeatureSettings.Messages);
            var target = await db.GetAsync<FirebaseAccountRecord>($"accounts/{friendId:N}");
            if (target is null) return NotFound(new { detail = "Hesap bulunamadı." });
            if (target.IsBot) tariff = new SocialTariff(0, null);
            var conversation = await db.GetAsync<FirebaseDirectConversationRecord>(SocialOperations.ConversationPath(accountId, friendId));
            Response.Headers.CacheControl = "no-store";
            return Ok(new MessageAccess(
                SocialOperations.HasMessageAccess(conversation, tariff, DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()),
                conversation?.SocialAccessExpiresAt, tariff.Price, tariff.DurationMinutes));
        }
        finally { features.ChangeGate.Release(); }
    }

    private async Task<ActionResult<DirectMessageDto>> SendCore(Guid friendId, SendDirectMessageRequest request)
    {
        if (!TryGetAccountId(out var accountId)) return Unauthorized();
        if ((request.OperationId is null || request.OperationId == Guid.Empty) &&
            !await features.IsEnabledAsync(SocialFeatureSettings.Messages))
            return Conflict(new { detail = "Özel mesaj gönderimi yönetici tarafından kapatıldı." });
        if (friendId == accountId || !await AreFriendsAsync(accountId, friendId)) return Forbid();

        var text = request.Text?.Trim() ?? "";
        if (text.Length == 0 || text.Length > 2000)
            return BadRequest(new { detail = "Mesaj 1-2000 karakter arasında olmalı." });
        DirectMessageDto? replyTarget = null;
        if (request.ReplyToMessageId is { } replyToMessageId)
        {
            var existingConversation = await db.GetAsync<FirebaseDirectConversationRecord>(ConversationPath(accountId, friendId));
            replyTarget = existingConversation?.Messages.SingleOrDefault(message =>
                message.Id == replyToMessageId && !message.IsDeleted);
            if (replyTarget is null) return NotFound(new { detail = "Yanıtlanacak mesaj bulunamadı." });
        }

        try
        {
            if (request.OperationId is Guid priorId && priorId != Guid.Empty &&
                await operations.ResumeMessageAsync(accountId, friendId, priorId, text) is { } priorMessage)
                return Ok(await AttachReplyAsync(accountId, friendId, priorMessage, replyTarget));
        }
        catch (GoldWalletInsufficientFundsException exception) { return StatusCode(402, new { detail = exception.Message }); }
        catch (GoldTransactionConflictException exception) { return Conflict(new { detail = exception.Message }); }
        catch (MessageTermsChangedException exception) { return Conflict(new { detail = exception.Message }); }
        if (!await features.IsEnabledAsync(SocialFeatureSettings.Messages))
            return Conflict(new { detail = "Özel mesaj gönderimi yönetici tarafından kapatıldı." });
        var sender = await db.GetAsync<FirebaseAccountRecord>($"accounts/{accountId:N}");
        if (sender is null) return Unauthorized();
        var target = await db.GetAsync<FirebaseAccountRecord>($"accounts/{friendId:N}");
        if (target is null) return NotFound(new { detail = "Hesap bulunamadı." });
        await operations.RecoverMessageAsync(accountId, friendId);
        var tariff = await features.GetEffectiveTariffAsync(SocialFeatureSettings.Messages);
        if (target.IsBot) tariff = new SocialTariff(0, null);
        var conversation = await db.GetAsync<FirebaseDirectConversationRecord>(SocialOperations.ConversationPath(accountId, friendId));
        var alreadySent = request.OperationId is Guid existingId &&
            conversation?.SocialMessageOperations.ContainsKey(existingId.ToString("N")) == true;
        var active = SocialOperations.HasMessageAccess(conversation, tariff, DateTimeOffset.UtcNow.ToUnixTimeMilliseconds());
        if (!alreadySent && !active && ((request.ExpectedPrice ?? 0) != tariff.Price ||
                                      request.ExpectedDurationMinutes != tariff.DurationMinutes))
            return Conflict(new { detail = "Mesajlaşma koşulları değişti; güncel ücreti ve süreyi kontrol et." });
        if (!alreadySent && !active && tariff.Price > 0 && !request.ConfirmStart)
            return Conflict(new { detail = "Ücretli mesajlaşmayı başlatmak için ücreti onayla." });
        if (!active && tariff.Price > 0 && (request.OperationId is null || request.OperationId == Guid.Empty))
            return BadRequest(new { detail = "Ücretli işlem için işlem kimliği gerekli." });
        var operationId = request.OperationId is Guid supplied && supplied != Guid.Empty ? supplied : Guid.NewGuid();
        var createdAt = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        try
        {
            await operations.ExecuteAsync(new SocialOperation(operationId, accountId, friendId,
                SocialFeatureSettings.Messages, tariff.Price, sender.DisplayName, "", createdAt,
                text, tariff.DurationMinutes, !active && (tariff.Price == 0 || request.ConfirmStart)));
        }
        catch (GoldWalletInsufficientFundsException exception) { return StatusCode(402, new { detail = exception.Message }); }
        catch (GoldTransactionConflictException exception) { return Conflict(new { detail = exception.Message }); }
        catch (MessageTermsChangedException exception) { return Conflict(new { detail = exception.Message }); }
        var stored = await db.GetAsync<FirebaseDirectConversationRecord>(SocialOperations.ConversationPath(accountId, friendId));
        var message = stored?.Messages.SingleOrDefault(item => item.Id == operationId);
        if (message is null) throw new InvalidOperationException("Gönderilen mesaj bulunamadı.");
        return Ok(await AttachReplyAsync(accountId, friendId, message, replyTarget));
    }

    private async Task<DirectMessageDto> AttachReplyAsync(
        Guid senderId, Guid friendId, DirectMessageDto message, DirectMessageDto? replyTarget)
    {
        if (replyTarget is null) return message;
        DirectMessageDto? updated = null;
        await db.UpdateAsync<FirebaseDirectConversationRecord>(ConversationPath(senderId, friendId), conversation =>
        {
            var index = conversation.Messages.FindIndex(item => item.Id == message.Id);
            if (index < 0) throw new InvalidOperationException("Gönderilen mesaj bulunamadı.");
            updated = conversation.Messages[index] with
            {
                ReplyToMessageId = replyTarget.Id,
                ReplyToDisplayName = replyTarget.FromDisplayName,
                ReplyToText = replyTarget.Text,
            };
            conversation.Messages[index] = updated;
            return conversation;
        });
        await Task.WhenAll(
            hub.Clients.Group(RoomHub.AccountGroup(senderId)).SendAsync("directMessageEdited", updated),
            hub.Clients.Group(RoomHub.AccountGroup(friendId)).SendAsync("directMessageEdited", updated));
        return updated ?? throw new InvalidOperationException("Yanıt mesajı kaydedilemedi.");
    }

    [HttpPost("{friendId:guid}/read")]
    public async Task<ActionResult<DirectMessagesRead>> MarkRead(Guid friendId, MarkDirectMessagesReadRequest request)
    {
        if (!TryGetAccountId(out var accountId)) return Unauthorized();
        if (!await AreFriendsAsync(accountId, friendId)) return Forbid();
        if (request.ThroughMessageId == Guid.Empty) return BadRequest(new { detail = "Mesaj belirtilmeli." });
        var path = ConversationPath(accountId, friendId);
        DirectMessageReceipt[] receipts = [];
        try
        {
            await db.UpdateAsync<FirebaseDirectConversationRecord>(path, conversation =>
            {
                var index = conversation.Messages.FindIndex(message => message.Id == request.ThroughMessageId && message.ToAccountId == accountId);
                if (index < 0) throw new KeyNotFoundException("Mesaj bulunamadı.");
                var now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
                for (var i = 0; i <= index; i++)
                {
                    var message = conversation.Messages[i];
                    if (message.ToAccountId == accountId && message.FromAccountId == friendId && message.SeenAt is null)
                        conversation.Messages[i] = message with { SeenAt = now };
                }
                receipts = conversation.Messages.Take(index + 1)
                    .Where(message => message.ToAccountId == accountId && message.FromAccountId == friendId && message.SeenAt is not null)
                    .Select(message => new DirectMessageReceipt(message.Id, message.SeenAt!.Value))
                    .ToArray();
                return conversation;
            });
        }
        catch (KeyNotFoundException)
        {
            return NotFound(new { detail = "Mesaj bulunamadı; sohbeti yenile." });
        }
        var result = new DirectMessagesRead(accountId, friendId, receipts);
        await Task.WhenAll(
            hub.Clients.Group(RoomHub.AccountGroup(accountId)).SendAsync("directMessagesRead", result),
            hub.Clients.Group(RoomHub.AccountGroup(friendId)).SendAsync("directMessagesRead", result));
        return Ok(result);
    }

    private async Task<bool> AreFriendsAsync(Guid accountId, Guid friendId)
    {
        if (accountId == friendId) return false;
        var first = db.GetAsync<bool>($"friendships/{accountId:N}/{friendId:N}");
        var second = db.GetAsync<bool>($"friendships/{friendId:N}/{accountId:N}");
        await Task.WhenAll(first, second);
        var firstIsFriend = await first;
        var secondIsFriend = await second;
        return firstIsFriend && secondIsFriend;
    }

    private static string ConversationPath(Guid firstAccountId, Guid secondAccountId)
    {
        var first = firstAccountId.CompareTo(secondAccountId) < 0 ? firstAccountId : secondAccountId;
        var second = first == firstAccountId ? secondAccountId : firstAccountId;
        return $"directMessages/{first:N}_{second:N}";
    }

    private static IReadOnlyList<DirectMessageDto> ProjectMessages(
        IEnumerable<DirectMessageDto> messages, bool isAdministrator)
    {
        var items = messages.ToArray();
        if (isAdministrator) return items;
        var deletedIds = items.Where(message => message.IsDeleted).Select(message => message.Id).ToHashSet();
        return items.Select(message => message with
        {
            Text = message.IsDeleted ? "" : message.Text,
            ReplyToText = message.ReplyToMessageId is { } replyId && deletedIds.Contains(replyId)
                ? "Mesaj silindi"
                : message.ReplyToText,
        }).ToArray();
    }

    private bool TryGetAccountId(out Guid accountId) =>
        Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out accountId);
}

public sealed record DirectConversationSummary(Guid FriendId, DirectMessageDto LastMessage, bool HasUnread);
public sealed record DirectMessagesPage(IReadOnlyList<DirectMessageDto> Messages, bool HasMore);
public sealed record MarkDirectMessagesReadRequest(Guid ThroughMessageId);
public sealed record DirectMessageReceipt(Guid MessageId, long SeenAt);
public sealed record DirectMessagesRead(Guid ReaderAccountId, Guid FriendId, DirectMessageReceipt[] Receipts);
public sealed record MessageAccess(bool Active, long? ExpiresAt, int Price, int? DurationMinutes);
public sealed record EditDirectMessageRequest(string? Text);
public sealed record DirectTypingRequest(bool? Typing);
