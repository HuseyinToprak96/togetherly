using Microsoft.AspNetCore.SignalR;
using WatchTogether.Api.Controllers;
using WatchTogether.Api.Hubs;
using WatchTogether.Application.Contracts;
using WatchTogether.Infrastructure.Persistence;

namespace WatchTogether.Api.Realtime;

public sealed record SocialOperation(
    Guid Id, Guid AccountId, Guid TargetId, string Feature, int Price,
    string SenderName, string TargetName, long CreatedAt,
    string? MessageText = null, int? DurationMinutes = null, bool AllowNewSession = false,
    string? FriendAllowanceDay = null, int FriendAllowanceLimit = 0);

public sealed record SocialOperationResult(string Feature, Guid TargetId, int Price);
public sealed class MessageTermsChangedException() : Exception("Mesajlaşma süresi doldu; yeni koşulları onayla.");
public sealed class PokeReplyRequiredException() : InvalidOperationException("Bu kişiyi tekrar dürtmek için seni geri dürtmesini veya son dürtmenin üzerinden 24 saat geçmesini beklemelisin.");

public sealed class SocialOperations(
    FirebaseRealtimeDatabase database,
    GoldWalletService wallet,
    IHubContext<RoomHub> hub,
    SocialFeatureSettings features,
    WebPushQueue? push = null)
{
    private static string QueuePath(Guid accountId, Guid id) => $"socialOperations/{accountId:N}/{id:N}";
    private static string ResultPath(Guid accountId, Guid id) => $"socialOperationResults/{accountId:N}/{id:N}";

    public static string PokeStatePath(Guid first, Guid second) =>
        first.CompareTo(second) < 0 ? $"friendPokeStates/{first:N}_{second:N}" : $"friendPokeStates/{second:N}_{first:N}";

    public static bool CanPoke(FriendPoke? lastPoke, Guid accountId, long now) =>
        lastPoke is null || lastPoke.FromAccountId != accountId || now - lastPoke.CreatedAt >= 24 * 60 * 60 * 1000L;

    public async Task EnsurePokeAllowedAsync(Guid accountId, Guid targetId)
    {
        var lastPoke = await database.GetAsync<FriendPoke>(PokeStatePath(accountId, targetId));
        if (!CanPoke(lastPoke, accountId, DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()))
            throw new PokeReplyRequiredException();
    }

    public async Task<bool> IsCompletedAsync(Guid accountId, Guid id, string feature, Guid targetId, int price)
    {
        var result = await database.GetAsync<SocialOperationResult>(ResultPath(accountId, id));
        if (result is null) return false;
        if (result.Feature != feature || result.TargetId != targetId || result.Price != price)
            throw new GoldTransactionConflictException("İşlem kimliği farklı bir işlem için kullanılmış.");
        return true;
    }

    public async Task<bool> ResumeIfKnownAsync(Guid accountId, Guid id, string feature, Guid targetId, int price)
    {
        var completed = await IsCompletedAsync(accountId, id, feature, targetId, price);
        var operation = await database.GetAsync<SocialOperation>(QueuePath(accountId, id));
        if (operation is null) return completed;
        if (operation.AccountId != accountId || operation.Id != id || operation.Feature != feature ||
            operation.TargetId != targetId || operation.Price != price)
            throw new GoldTransactionConflictException("İşlem kimliği farklı bir işlem için kullanılmış.");
        await ExecuteAsync(operation);
        return true;
    }

    public async Task ExecuteAsync(SocialOperation proposed)
    {
        if (proposed.Id == Guid.Empty || proposed.Price < 0 ||
            proposed.Feature is not (SocialFeatureSettings.Pokes or SocialFeatureSettings.FriendRequests or SocialFeatureSettings.Messages))
            throw new ArgumentException("Sosyal işlem geçersiz.");
        var path = QueuePath(proposed.AccountId, proposed.Id);
        if (proposed.Feature == SocialFeatureSettings.Messages)
        {
            await ExecuteMessageAsync(proposed, path);
            return;
        }
        if (proposed.Price == 0 && (proposed.Feature != SocialFeatureSettings.FriendRequests ||
            proposed.FriendAllowanceDay is null))
            throw new ArgumentException("Ücretsiz işlem kuyruğa eklenemez.");
        if (await IsCompletedAsync(proposed.AccountId, proposed.Id, proposed.Feature, proposed.TargetId, proposed.Price))
        {
            if (await database.GetAsync<SocialOperation>(path) is not null)
            {
                await FinishAsync(proposed);
            }
            return;
        }

        await database.TryCreateAsync(path, proposed);
        var operation = await database.GetAsync<SocialOperation>(path)
            ?? throw new InvalidOperationException("Sosyal işlem kaydı oluşturulamadı.");
        if (operation.Feature != proposed.Feature || operation.TargetId != proposed.TargetId ||
            operation.Price != proposed.Price || operation.AccountId != proposed.AccountId)
            throw new GoldTransactionConflictException("İşlem kimliği farklı bir işlem için kullanılmış.");
        try
        {
            await ProcessAsync(operation);
        }
        catch (GoldWalletInsufficientFundsException)
        {
            await database.DeleteAsync(path);
            throw;
        }
        catch (FriendRequestAllowanceChangedException)
        {
            await database.DeleteAsync(path);
            throw;
        }
    }

    public async Task ProcessAsync(SocialOperation operation)
    {
        if (await IsCompletedAsync(operation.AccountId, operation.Id, operation.Feature, operation.TargetId, operation.Price))
        {
            await FinishAsync(operation);
            return;
        }
        await ProcessOneTimeAsync(operation);
    }

    public static string ConversationPath(Guid first, Guid second) =>
        first.CompareTo(second) < 0 ? $"directMessages/{first:N}_{second:N}" : $"directMessages/{second:N}_{first:N}";

    public static bool HasMessageAccess(FirebaseDirectConversationRecord? conversation, SocialTariff tariff, long now) =>
        conversation is { SocialAccessActive: true } &&
        (conversation.SocialAccessExpiresAt is null || conversation.SocialAccessExpiresAt > now) &&
        (conversation.SocialAccessPrice > 0 ||
         (conversation.SocialAccessPrice == tariff.Price && conversation.SocialAccessDurationMinutes == tariff.DurationMinutes));

    public async Task RecoverMessageAsync(Guid first, Guid second)
    {
        var conversation = await database.GetAsync<FirebaseDirectConversationRecord>(ConversationPath(first, second));
        if (conversation?.PendingSocialOperationId is not Guid id ||
            conversation.PendingSocialAccountId is not Guid owner) return;
        var pending = await database.GetAsync<SocialOperation>(QueuePath(owner, id))
            ?? throw new InvalidOperationException("Bekleyen mesajlaşma işlemi bulunamadı.");
        await ExecuteAsync(pending);
    }

    public async Task<DirectMessageDto?> ResumeMessageAsync(Guid accountId, Guid targetId, Guid id, string text)
    {
        var path = ConversationPath(accountId, targetId);
        var operation = await database.GetAsync<SocialOperation>(QueuePath(accountId, id));
        if (operation is not null)
        {
            if (operation.Id != id || operation.AccountId != accountId || operation.TargetId != targetId ||
                operation.Feature != SocialFeatureSettings.Messages || operation.MessageText != text)
                throw new GoldTransactionConflictException("Mesaj işlem kimliği başka bir işlem için kullanılmış.");
            await ExecuteAsync(operation);
        }
        var conversation = await database.GetAsync<FirebaseDirectConversationRecord>(path);
        if (conversation?.SocialMessageOperations.ContainsKey(id.ToString("N")) != true) return null;
        var message = conversation.Messages.SingleOrDefault(item => item.Id == id);
        if (message is null || message.FromAccountId != accountId || message.ToAccountId != targetId || message.Text != text)
            throw new GoldTransactionConflictException("Mesaj işlem kimliği başka bir işlem için kullanılmış.");
        return message;
    }

    private async Task ExecuteMessageAsync(SocialOperation proposed, string queuePath)
    {
        if (string.IsNullOrWhiteSpace(proposed.MessageText) || proposed.MessageText.Length > 2000 ||
            proposed.DurationMinutes is <= 0 or > 43200)
            throw new ArgumentException("Mesajlaşma işlemi geçersiz.");
        var conversationPath = ConversationPath(proposed.AccountId, proposed.TargetId);
        var prior = await database.GetAsync<FirebaseDirectConversationRecord>(conversationPath);
        if (prior?.SocialMessageOperations.ContainsKey(proposed.Id.ToString("N")) == true)
        {
            var oldMessage = prior.Messages.SingleOrDefault(message => message.Id == proposed.Id);
            if (oldMessage is null || oldMessage.FromAccountId != proposed.AccountId ||
                oldMessage.ToAccountId != proposed.TargetId || oldMessage.Text != proposed.MessageText)
                throw new GoldTransactionConflictException("Mesaj işlem kimliği başka bir işlem için kullanılmış.");
            var saved = await database.GetAsync<SocialOperation>(queuePath);
            if (saved is not null)
            {
                await FinishMessageAsync(saved);
            }
            return;
        }
        await database.TryCreateAsync(queuePath, proposed);
        var operation = await database.GetAsync<SocialOperation>(queuePath)
            ?? throw new InvalidOperationException("Mesajlaşma işlem kaydı oluşturulamadı.");
        if (operation.Feature != SocialFeatureSettings.Messages || operation.AccountId != proposed.AccountId ||
            operation.TargetId != proposed.TargetId || operation.Price != proposed.Price ||
            operation.MessageText != proposed.MessageText || operation.DurationMinutes != proposed.DurationMinutes ||
            operation.AllowNewSession != proposed.AllowNewSession)
            throw new GoldTransactionConflictException("Mesaj işlem kimliği başka bir işlem için kullanılmış.");

        await database.TryCreateAsync(conversationPath, new FirebaseDirectConversationRecord());
        var id = operation.Id.ToString("N");
        if (!await database.GetAsync<bool>($"friendships/{operation.AccountId:N}/{operation.TargetId:N}") ||
            !await database.GetAsync<bool>($"friendships/{operation.TargetId:N}/{operation.AccountId:N}"))
        {
            var payerWallet = await database.GetAsync<FirebaseWalletRecord>($"wallets/{operation.AccountId:N}");
            var payment = payerWallet?.SocialPayments.GetValueOrDefault(id);
            if (payment is not null)
            {
                if (payment.Feature != operation.Feature || payment.TargetId != operation.TargetId || payment.Amount != operation.Price)
                    throw new GoldTransactionConflictException("İşlem kimliği farklı bir işlem için kullanılmış.");
                await wallet.SettleSocialPaymentAsync(operation.AccountId, operation.Id, true);
            }
            await database.UpdateAsync<FirebaseDirectConversationRecord>(conversationPath, conversation =>
            {
                if (conversation.PendingSocialOperationId == operation.Id)
                {
                    conversation.PendingSocialOperationId = null;
                    conversation.PendingSocialAccountId = null;
                }
                return conversation;
            });
            await database.DeleteAsync(queuePath);
            throw new InvalidOperationException("Arkadaşlık sona erdi; varsa alınan mesajlaşma ücreti iade edildi.");
        }
        var requiresPayment = false;
        try
        {
            await database.UpdateAsync<FirebaseDirectConversationRecord>(conversationPath, conversation =>
            {
                requiresPayment = false;
                if (conversation.SocialMessageOperations.ContainsKey(id)) return conversation;
                if (conversation.PendingSocialOperationId is Guid pending && pending != operation.Id)
                    throw new InvalidOperationException("Önce bekleyen mesajlaşma işlemi tamamlanmalı.");
                if (conversation.PendingSocialOperationId == operation.Id)
                {
                    requiresPayment = operation.Price > 0;
                    return conversation;
                }
                if (HasMessageAccess(conversation, new SocialTariff(operation.Price, operation.DurationMinutes),
                        DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()))
                {
                    AppendSocialMessage(conversation, operation);
                    return conversation;
                }
                if (!operation.AllowNewSession) throw new MessageTermsChangedException();
                conversation.PendingSocialOperationId = operation.Id;
                conversation.PendingSocialAccountId = operation.AccountId;
                requiresPayment = operation.Price > 0;
                return conversation;
            });
        }
        catch (MessageTermsChangedException)
        {
            await database.DeleteAsync(queuePath);
            throw;
        }

        var afterClaim = await database.GetAsync<FirebaseDirectConversationRecord>(conversationPath)
            ?? throw new InvalidOperationException("Mesajlaşma kaydı bulunamadı.");
        if (!afterClaim.SocialMessageOperations.ContainsKey(id))
        {
            try
            {
                if (requiresPayment)
                    await wallet.ReserveSocialPaymentAsync(operation.AccountId, operation.Id,
                        operation.Feature, operation.TargetId, operation.Price);
            }
            catch (GoldWalletInsufficientFundsException)
            {
                await database.UpdateAsync<FirebaseDirectConversationRecord>(conversationPath, conversation =>
                {
                    if (conversation.PendingSocialOperationId == operation.Id)
                    {
                        conversation.PendingSocialOperationId = null;
                        conversation.PendingSocialAccountId = null;
                    }
                    return conversation;
                });
                await database.DeleteAsync(queuePath);
                throw;
            }
            await database.UpdateAsync<FirebaseDirectConversationRecord>(conversationPath, conversation =>
            {
                if (conversation.SocialMessageOperations.ContainsKey(id)) return conversation;
                if (conversation.PendingSocialOperationId != operation.Id ||
                    conversation.PendingSocialAccountId != operation.AccountId)
                    throw new InvalidOperationException("Mesajlaşma işlemi değişti.");
                var now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
                conversation.SocialAccessActive = true;
                conversation.SocialAccessPrice = operation.Price;
                conversation.SocialAccessDurationMinutes = operation.DurationMinutes;
                conversation.SocialAccessExpiresAt = operation.DurationMinutes is int minutes
                    ? now + (long)minutes * 60_000 : null;
                conversation.PendingSocialOperationId = null;
                conversation.PendingSocialAccountId = null;
                AppendSocialMessage(conversation, operation);
                return conversation;
            });
        }
        await FinishMessageAsync(operation);
    }

    private static void AppendSocialMessage(FirebaseDirectConversationRecord conversation, SocialOperation operation)
    {
        conversation.Messages.Add(new DirectMessageDto(operation.Id, operation.AccountId, operation.TargetId,
            operation.SenderName, operation.MessageText!, operation.CreatedAt));
        if (conversation.Messages.Count > 200) conversation.Messages.RemoveRange(0, conversation.Messages.Count - 200);
        conversation.SocialMessageOperations[operation.Id.ToString("N")] = true;
    }

    private async Task FinishMessageAsync(SocialOperation operation)
    {
        if (operation.Price > 0)
        {
            var payerWallet = await database.GetAsync<FirebaseWalletRecord>($"wallets/{operation.AccountId:N}");
            var payment = payerWallet?.SocialPayments.GetValueOrDefault(operation.Id.ToString("N"));
            if (payment is not null)
            {
                if (payment.Feature != operation.Feature || payment.TargetId != operation.TargetId || payment.Amount != operation.Price)
                    throw new GoldTransactionConflictException("İşlem kimliği farklı bir işlem için kullanılmış.");
                await wallet.SettleSocialPaymentAsync(operation.AccountId, operation.Id, false);
            }
        }
        await new DailyTaskService(database, wallet).EnqueueAsync(operation.AccountId,
            new DailyTaskEvent("friend-message", $"message:{operation.Id:N}", operation.CreatedAt,
                PersonId: operation.TargetId));
        var target = await database.GetAsync<FirebaseAccountRecord>($"accounts/{operation.TargetId:N}");
        PendingDirectReply? replyPending = null;
        if (target is { IsBot: true })
        {
            var conversation = await database.GetAsync<FirebaseDirectConversationRecord>(ConversationPath(operation.AccountId, operation.TargetId))
                ?? throw new InvalidOperationException("Mesajlaşma kaydı bulunamadı.");
            if (!conversation.AutomatedReplies.ContainsKey(operation.Id.ToString("N")))
            {
                var pending = new PendingDirectReply(operation.Id, operation.AccountId, operation.TargetId,
                    target.DisplayName, LiveRoom.Now() + 5_000);
                var path = ChatReplyLifecycleService.DirectReplyPath(operation.AccountId, operation.Id);
                replyPending = await database.TryCreateAsync(path, pending)
                    ? pending : await database.GetAsync<PendingDirectReply>(path);
                if (replyPending is null)
                {
                    var refreshed = await database.GetAsync<FirebaseDirectConversationRecord>(ConversationPath(operation.AccountId, operation.TargetId));
                    if (refreshed?.AutomatedReplies.ContainsKey(operation.Id.ToString("N")) != true)
                        throw new InvalidOperationException("Mesaj yanıtı planlanamadı.");
                }
            }
        }
        await NotifyMessageAsync(new DirectMessageDto(operation.Id, operation.AccountId, operation.TargetId,
            operation.SenderName, operation.MessageText!, operation.CreatedAt));
        if (replyPending is not null && target is not null && replyPending.DueAt > LiveRoom.Now())
            await hub.Clients.Group(RoomHub.AccountGroup(operation.AccountId)).SendAsync(
                "directTyping", operation.TargetId, operation.Id.ToString("N"), target.DisplayName, true);
        await database.DeleteAsync(QueuePath(operation.AccountId, operation.Id));
    }

    private async Task ProcessOneTimeAsync(SocialOperation operation)
    {
        var existingWallet = await database.GetAsync<FirebaseWalletRecord>($"wallets/{operation.AccountId:N}");
        var existingPayment = existingWallet?.SocialPayments.GetValueOrDefault(operation.Id.ToString("N"));
        if (existingPayment is not null &&
            (existingPayment.Feature != operation.Feature || existingPayment.TargetId != operation.TargetId ||
             existingPayment.Amount != operation.Price))
            throw new GoldTransactionConflictException("İşlem kimliği farklı bir işlem için kullanılmış.");
        var invalid = operation.Feature == SocialFeatureSettings.Pokes
            ? !await database.GetAsync<bool>($"friendships/{operation.AccountId:N}/{operation.TargetId:N}") ||
              !await database.GetAsync<bool>($"friendships/{operation.TargetId:N}/{operation.AccountId:N}")
            : await database.GetAsync<bool>($"friendRequestBlocks/{operation.TargetId:N}/{operation.AccountId:N}") ||
              await database.GetAsync<bool>($"friendships/{operation.AccountId:N}/{operation.TargetId:N}") ||
              await database.GetAsync<FirebaseFriendRequestRecord>($"friendRequests/{operation.AccountId:N}/{operation.TargetId:N}") is not null ||
              await database.GetAsync<FirebaseFriendRequestRecord>($"sentFriendRequests/{operation.AccountId:N}/{operation.TargetId:N}") is not null;
        if (invalid)
        {
            if (await IsCompletedAsync(operation.AccountId, operation.Id, operation.Feature, operation.TargetId, operation.Price))
            {
                await FinishAsync(operation);
                return;
            }
            if (existingPayment is not null) await wallet.SettleSocialPaymentAsync(operation.AccountId, operation.Id, true);
            if (operation.FriendAllowanceDay is not null &&
                existingWallet?.FriendRequestAllowances.ContainsKey(operation.Id.ToString("N")) == true)
                await wallet.RefundFriendRequestAllowanceAsync(operation.AccountId, operation.Id);
            await database.DeleteAsync(QueuePath(operation.AccountId, operation.Id));
            throw new InvalidOperationException("Sosyal işlem artık gerçekleştirilemiyor; varsa alınan ücret iade edildi.");
        }

        if (operation.Feature == SocialFeatureSettings.Pokes)
        {
            try { await EnsurePokeAllowedAsync(operation.AccountId, operation.TargetId); }
            catch (PokeReplyRequiredException)
            {
                if (existingPayment is not null) await wallet.SettleSocialPaymentAsync(operation.AccountId, operation.Id, true);
                await database.DeleteAsync(QueuePath(operation.AccountId, operation.Id));
                throw;
            }
        }

        if (operation.FriendAllowanceDay is not null)
            await wallet.ReserveFriendRequestAllowanceAsync(operation.AccountId, operation.Id, operation.TargetId,
                operation.FriendAllowanceDay, operation.FriendAllowanceLimit,
                DailyTaskRules.PeriodKey(DateTimeOffset.FromUnixTimeMilliseconds(operation.CreatedAt)));
        else
            await wallet.ReserveSocialPaymentAsync(
                operation.AccountId, operation.Id, operation.Feature, operation.TargetId, operation.Price);

        var updates = new Dictionary<string, object?>
        {
            [ResultPath(operation.AccountId, operation.Id)] =
                new SocialOperationResult(operation.Feature, operation.TargetId, operation.Price)
        };
        if (operation.Feature == SocialFeatureSettings.Pokes)
        {
            var poke = new FriendPoke(operation.Id, operation.AccountId, operation.SenderName,
                DateTimeOffset.UtcNow.ToUnixTimeMilliseconds());
            updates[$"friendPokes/{operation.TargetId:N}/{operation.Id:N}"] = poke;
            updates[PokeStatePath(operation.AccountId, operation.TargetId)] = poke;
        }
        else if (operation.Feature == SocialFeatureSettings.FriendRequests)
        {
            updates[$"friendRequests/{operation.TargetId:N}/{operation.AccountId:N}"] =
                new FirebaseFriendRequestRecord(operation.AccountId, operation.SenderName, operation.CreatedAt);
            updates[$"sentFriendRequests/{operation.AccountId:N}/{operation.TargetId:N}"] =
                new FirebaseFriendRequestRecord(operation.TargetId, operation.TargetName, operation.CreatedAt);
        }
        else throw new InvalidOperationException("Bilinmeyen sosyal işlem.");

        await database.PatchRootAsync(updates);
        await FinishAsync(operation);
    }

    private async Task NotifyOneTimeAsync(SocialOperation operation)
    {
        var notification = operation.Feature == SocialFeatureSettings.Pokes ? "friendPokeReceived" : "friendRequestReceived";
        var poke = operation.Feature == SocialFeatureSettings.Pokes;
        var feature = poke ? SocialFeatureSettings.NotifyFriendPokes : SocialFeatureSettings.NotifyFriendRequests;
        if (!await features.IsEnabledAsync(feature)) return;
        push?.Enqueue(operation.TargetId, new WebPushNotification(poke ? "MIMO · Dürtme" : "MIMO · Arkadaşlık isteği",
            poke ? $"{operation.SenderName} seni dürttü." : $"{operation.SenderName} seninle arkadaş olmak istiyor.",
            $"{notification}:{operation.Id:N}"));
        await hub.Clients.Group(RoomHub.AccountGroup(operation.TargetId)).SendAsync(notification, operation.AccountId);
    }

    private async Task NotifyMessageAsync(DirectMessageDto message)
    {
        if (await features.IsEnabledAsync(SocialFeatureSettings.NotifyDirectMessages))
            push?.Enqueue(message.ToAccountId, new WebPushNotification($"MIMO · {message.FromDisplayName}",
                "Sana yeni bir mesaj gönderdi.", $"direct-message:{message.Id}",
                $"/?messageFrom={message.FromAccountId:D}&senderName={Uri.EscapeDataString(message.FromDisplayName)}"));
        await Task.WhenAll(
            hub.Clients.Group(RoomHub.AccountGroup(message.ToAccountId)).SendAsync("directMessageReceived", message),
            hub.Clients.Group(RoomHub.AccountGroup(message.FromAccountId)).SendAsync("directMessageSent", message));
    }

    private async Task FinishAsync(SocialOperation operation)
    {
        if (operation.Price > 0) await wallet.SettleSocialPaymentAsync(operation.AccountId, operation.Id, false);
        await NotifyOneTimeAsync(operation);
        await database.DeleteAsync(QueuePath(operation.AccountId, operation.Id));
    }
}
