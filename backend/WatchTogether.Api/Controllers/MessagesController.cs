using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.SignalR;
using WatchTogether.Api.Hubs;
using WatchTogether.Application.Contracts;
using WatchTogether.Infrastructure.Persistence;

namespace WatchTogether.Api.Controllers;

[ApiController]
[Authorize]
[Route("api/messages")]
public sealed class MessagesController(
    FirebaseRealtimeDatabase db,
    IHubContext<RoomHub> hub) : ControllerBase
{
    private const int MessageLimit = 200;

    [HttpGet]
    public async Task<ActionResult<IReadOnlyList<DirectConversationSummary>>> List()
    {
        if (!TryGetAccountId(out var accountId)) return Unauthorized();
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
            return last is null ? null : new DirectConversationSummary(friendId, last,
                conversation!.Messages.Any(message => message.ToAccountId == accountId && message.SeenAt is null));
        }));
        return Ok(summaries.OfType<DirectConversationSummary>()
            .OrderByDescending(summary => summary.LastMessage.CreatedAt)
            .ThenBy(summary => summary.FriendId)
            .ToArray());
    }

    [HttpGet("{friendId:guid}")]
    public async Task<ActionResult<IReadOnlyList<DirectMessageDto>>> Get(Guid friendId)
    {
        if (!TryGetAccountId(out var accountId)) return Unauthorized();
        if (!await AreFriendsAsync(accountId, friendId)) return Forbid();

        var conversation = await db.GetAsync<FirebaseDirectConversationRecord>(ConversationPath(accountId, friendId));
        return Ok((conversation?.Messages ?? [])
            .OrderBy(message => message.CreatedAt)
            .TakeLast(MessageLimit)
            .ToArray());
    }

    [HttpPost("{friendId:guid}")]
    public async Task<ActionResult<DirectMessageDto>> Send(Guid friendId, SendDirectMessageRequest request)
    {
        if (!TryGetAccountId(out var accountId)) return Unauthorized();
        if (friendId == accountId || !await AreFriendsAsync(accountId, friendId)) return Forbid();

        var text = request.Text?.Trim() ?? "";
        if (text.Length == 0 || text.Length > 2000)
            return BadRequest(new { detail = "Mesaj 1-2000 karakter arasında olmalı." });

        var sender = await db.GetAsync<FirebaseAccountRecord>($"accounts/{accountId:N}");
        if (sender is null) return Unauthorized();

        var message = new DirectMessageDto(
            Guid.NewGuid(),
            accountId,
            friendId,
            sender.DisplayName,
            text,
            DateTimeOffset.UtcNow.ToUnixTimeMilliseconds());
        await AppendMessageAsync(accountId, friendId, message);
        await Task.WhenAll(
            hub.Clients.Group(RoomHub.AccountGroup(friendId)).SendAsync("directMessageReceived", message),
            hub.Clients.Group(RoomHub.AccountGroup(accountId)).SendAsync("directMessageSent", message));
        return Ok(message);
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

    private async Task AppendMessageAsync(Guid firstAccountId, Guid secondAccountId, DirectMessageDto message)
    {
        var path = ConversationPath(firstAccountId, secondAccountId);
        while (true)
        {
            try
            {
                await db.UpdateAsync<FirebaseDirectConversationRecord>(path, conversation =>
                {
                    conversation.Messages.Add(message);
                    if (conversation.Messages.Count > MessageLimit)
                        conversation.Messages.RemoveRange(0, conversation.Messages.Count - MessageLimit);
                    return conversation;
                });
                return;
            }
            catch (KeyNotFoundException)
            {
                var initial = new FirebaseDirectConversationRecord { Messages = [message] };
                if (await db.TryCreateAsync(path, initial)) return;
            }
        }
    }

    private static string ConversationPath(Guid firstAccountId, Guid secondAccountId)
    {
        var first = firstAccountId.CompareTo(secondAccountId) < 0 ? firstAccountId : secondAccountId;
        var second = first == firstAccountId ? secondAccountId : firstAccountId;
        return $"directMessages/{first:N}_{second:N}";
    }

    private bool TryGetAccountId(out Guid accountId) =>
        Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out accountId);
}

public sealed record DirectConversationSummary(Guid FriendId, DirectMessageDto LastMessage, bool HasUnread);
public sealed record MarkDirectMessagesReadRequest(Guid ThroughMessageId);
public sealed record DirectMessageReceipt(Guid MessageId, long SeenAt);
public sealed record DirectMessagesRead(Guid ReaderAccountId, Guid FriendId, DirectMessageReceipt[] Receipts);
