using Microsoft.AspNetCore.SignalR;
using WatchTogether.Api.Hubs;
using WatchTogether.Application.Contracts;
using WatchTogether.Infrastructure.Persistence;

namespace WatchTogether.Api.Realtime;

public sealed record PendingDirectReply(Guid OperationId, Guid RecipientId, Guid SenderId, string SenderName, long DueAt);

public sealed class ChatReplyLifecycleService(
    RoomPresence presence,
    IServiceScopeFactory scopes,
    IHubContext<RoomHub> hub,
    ILogger<ChatReplyLifecycleService> logger,
    WebPushQueue? push = null) : BackgroundService
{
    public static string DirectReplyPath(Guid recipientId, Guid operationId) =>
        $"pendingDirectReplies/{recipientId:N}/{operationId:N}";

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                var now = LiveRoom.Now();
                await ProcessRoomRepliesAsync(now, stoppingToken);
                await ProcessDirectRepliesAsync(now, stoppingToken);
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested) { break; }
            catch (Exception exception) { logger.LogError(exception, "Sohbet yanıtları işlenemedi."); }
            await Task.Delay(TimeSpan.FromMilliseconds(500), stoppingToken);
        }
    }

    public async Task ProcessRoomRepliesAsync(long now, CancellationToken cancellationToken = default)
    {
        foreach (var room in presence.Rooms)
        {
            await room.ActivityChange.WaitAsync(cancellationToken);
            try
            {
                PendingRoomReply[] due;
                lock (room.Sync) due = room.PendingReplies.Where(item => item.DueAt <= now).ToArray();
                foreach (var pending in due)
                {
                    ChatMessage? message = null;
                    lock (room.Sync)
                    {
                        if (!room.IsClosed && room.Bots.Any(item => item.Id == pending.Message.ConnectionId))
                        {
                            message = room.Chat.FirstOrDefault(item => item.Id == pending.Message.Id);
                            if (message is null)
                            {
                                message = pending.Message with { SentAt = now };
                                room.AddChat(message);
                            }
                        }
                    }
                    var clients = hub.Clients.Group($"room:{room.Id}");
                    if (message is not null) await clients.SendAsync("chat", message, cancellationToken);
                    await clients.SendAsync("roomTyping", pending.Message.Id, pending.Message.DisplayName, false, cancellationToken);
                    lock (room.Sync) room.PendingReplies.Remove(pending);
                }
            }
            finally { room.ActivityChange.Release(); }
        }
    }

    public async Task ProcessDirectRepliesAsync(long now, CancellationToken cancellationToken = default)
    {
        using var scope = scopes.CreateScope();
        var database = scope.ServiceProvider.GetRequiredService<FirebaseRealtimeDatabase>();
        var features = scope.ServiceProvider.GetRequiredService<SocialFeatureSettings>();
        var pendingGroups = await database.GetAsync<Dictionary<string, Dictionary<string, PendingDirectReply>>>(
            "pendingDirectReplies", cancellationToken);
        foreach (var pending in pendingGroups?.Values.SelectMany(group => group.Values) ?? [])
        {
            var client = hub.Clients.Group(RoomHub.AccountGroup(pending.RecipientId));
            if (pending.DueAt > now)
            {
                await client.SendAsync("directTyping", pending.SenderId, pending.OperationId.ToString("N"),
                    pending.SenderName, true, cancellationToken);
                continue;
            }
            var path = DirectReplyPath(pending.RecipientId, pending.OperationId);
            var areFriends = await database.GetAsync<bool>($"friendships/{pending.RecipientId:N}/{pending.SenderId:N}", cancellationToken) &&
                await database.GetAsync<bool>($"friendships/{pending.SenderId:N}/{pending.RecipientId:N}", cancellationToken);
            DirectMessageDto? reply = null;
            if (areFriends)
            {
                await database.UpdateAsync<FirebaseDirectConversationRecord>(
                    SocialOperations.ConversationPath(pending.RecipientId, pending.SenderId), conversation =>
                    {
                        var key = pending.OperationId.ToString("N");
                        if (conversation.AutomatedReplies.TryGetValue(key, out var replyId))
                            reply = conversation.Messages.FirstOrDefault(message => message.Id == replyId);
                        else
                        {
                            reply = new DirectMessageDto(Guid.NewGuid(), pending.SenderId, pending.RecipientId,
                                pending.SenderName, "selam", now);
                            conversation.Messages.Add(reply);
                            if (conversation.Messages.Count > 200) conversation.Messages.RemoveRange(0, conversation.Messages.Count - 200);
                            conversation.AutomatedReplies[key] = reply.Id;
                        }
                        return conversation;
                    }, cancellationToken);
            }
            if (reply is not null)
            {
                await client.SendAsync("directMessageReceived", reply, cancellationToken);
                if (await features.IsEnabledAsync(SocialFeatureSettings.NotifyDirectMessages, cancellationToken))
                    push?.Enqueue(pending.RecipientId, new WebPushNotification($"MIMO · {reply.FromDisplayName}",
                        "Sana yeni bir mesaj gönderdi.", $"direct-message:{reply.Id}",
                        $"/?messageFrom={reply.FromAccountId:D}&senderName={Uri.EscapeDataString(reply.FromDisplayName)}"));
                await hub.Clients.Group(RoomHub.AccountGroup(pending.SenderId)).SendAsync("directMessageSent", reply, cancellationToken);
            }
            await client.SendAsync("directTyping", pending.SenderId, pending.OperationId.ToString("N"),
                pending.SenderName, false, cancellationToken);
            await database.DeleteAsync(path, cancellationToken);
        }
    }
}
