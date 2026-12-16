using System.Security.Claims;
using System.Text.Json;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.SignalR;
using WatchTogether.Api.Realtime;
using WatchTogether.Api.Moderation;
using WatchTogether.Application.Contracts;
using WatchTogether.Infrastructure.Persistence;

namespace WatchTogether.Api.Hubs;

[Authorize]
public sealed class PrivateCallHub(PrivateCallRegistry calls, FirebaseRealtimeDatabase db, SocialFeatureSettings features,
    GoldWalletService wallet, ILogger<PrivateCallHub> logger, RoomPresence presence, ModerationService moderation,
    WebPushQueue? push = null) : Hub
{
    private Guid AccountId => Guid.TryParse(Context.User?.FindFirstValue(ClaimTypes.NameIdentifier), out var id)
        ? id : throw new HubException("Oturum bulunamadı.");
    public static string AccountGroup(Guid id) => $"private-call:{id:N}";

    public override async Task OnConnectedAsync()
    {
        await Groups.AddToGroupAsync(Context.ConnectionId, AccountGroup(AccountId));
        calls.Connect(AccountId, Context.ConnectionId);
        await base.OnConnectedAsync();
    }

    public override async Task OnDisconnectedAsync(Exception? exception)
    {
        await features.ChangeGate.WaitAsync();
        try
        {
            var call = calls.Disconnect(AccountId, Context.ConnectionId);
            if (call is not null)
                await Task.WhenAll(NotifyEnded(call),
                    call.RecipientConnection is null ? RecordMissedCall(call) : Task.CompletedTask);
            var invitation = calls.DisconnectInvitation(AccountId);
            if (invitation is not null)
                await Clients.Group(AccountGroup(invitation.InviterId)).SendAsync("callInvitationCancelled", invitation.CallId, invitation.RecipientId);
        }
        finally { features.ChangeGate.Release(); }
        await base.OnDisconnectedAsync(exception);
    }

    public Task<bool> Start(Guid callId, Guid friendId) => StartWithTariff(callId, friendId, null, 0);

    public Task<bool> StartWithTerms(Guid callId, Guid friendId, int? expectedDurationMinutes) =>
        StartWithTariff(callId, friendId, expectedDurationMinutes, 0);

    public async Task<bool> StartWithTariff(Guid callId, Guid friendId, int? expectedDurationMinutes, int expectedPrice)
    {
        await features.ChangeGate.WaitAsync(Context.ConnectionAborted);
        try { return await StartCore(callId, friendId, expectedDurationMinutes, expectedPrice); }
        finally { features.ChangeGate.Release(); }
    }

    private async Task<bool> StartCore(Guid callId, Guid friendId, int? expectedDurationMinutes, int expectedPrice)
    {
        if (!await features.IsEnabledAsync(SocialFeatureSettings.Calls))
            throw new HubException("Bire bir aramalar yönetici tarafından kapatıldı.");
        var tariff = await features.GetEffectiveTariffAsync(SocialFeatureSettings.Calls);
        var target = await db.GetAsync<FirebaseAccountRecord>($"accounts/{friendId:N}");
        if (target is null) throw new HubException("Hesap bulunamadı.");
        if (target.IsBot || moderation.IsAdmin(AccountId)) tariff = tariff with { Price = 0 };
        if (tariff.DurationMinutes != expectedDurationMinutes || tariff.Price != expectedPrice)
            throw new HubException("Arama koşulları değişti. Güncel ücret ve süreyi kontrol edip tekrar dene.");
        var accountId = AccountId;
        if (presence.IsInRoom(accountId)) throw new HubException("Arama başlatmak için önce odadan ayrılmalısın.");
        if (tariff.Price > 0 &&
            (await db.GetAsync<FirebaseWalletRecord>($"wallets/{accountId:N}"))?.SocialPayments.ContainsKey(callId.ToString("N")) == true)
            throw new HubException("Bu arama kimliği daha önce kullanıldı.");
        if (!await AreFriends(accountId, friendId)) throw new HubException("Yalnızca arkadaşlarını arayabilirsin.");
        var callerName = Context.User?.FindFirstValue(ClaimTypes.Name) ?? "Arkadaşın";
        var callerAvatar = await CurrentAvatarAsync(accountId);
        PrivateCall? call;
        try { call = calls.Start(callId, accountId, friendId, Context.ConnectionId, callerName, tariff.DurationMinutes, tariff.Price, callerAvatar,
            allowOfflineRecipient: target.IsBot && presence.IsInRoom(friendId)); }
        catch (InvalidOperationException e) { throw new HubException(e.Message); }
        if (call is null)
        {
            throw new HubException("Çevrim dışı kişileri arayamazsın.");
        }
        try
        {
            await Clients.Group(AccountGroup(friendId)).SendAsync("incomingCall", new
            {
                callId = call.Id,
                friendId = accountId,
                friendName = callerName,
                avatarId = callerAvatar,
                durationMinutes = call.DurationMinutes
            });
            return true;
        }
        catch
        {
            calls.CancelStart(call.Id, accountId, Context.ConnectionId);
            throw;
        }
    }

    public async Task<long?> Accept(Guid callId)
    {
        await features.ChangeGate.WaitAsync(Context.ConnectionAborted);
        try { return await AcceptCore(callId); }
        finally { features.ChangeGate.Release(); }
    }

    private async Task<long?> AcceptCore(Guid callId)
    {
        if (!await features.IsEnabledAsync(SocialFeatureSettings.Calls))
            throw new HubException("Bire bir aramalar yönetici tarafından kapatıldı.");
        var accountId = AccountId;
        if (presence.IsInRoom(accountId)) throw new HubException("Aramayı yanıtlamak için önce odadan ayrılmalısın.");
        PrivateCall pending;
        try { pending = calls.Pending(callId, accountId, Context.ConnectionId); }
        catch (InvalidOperationException e) { throw new HubException(e.Message); }
        if (!await AreFriends(accountId, pending.CallerId)) throw new HubException("Bu kişi artık arkadaşın değil.");
        var avatarId = await CurrentAvatarAsync(accountId);
        var paymentPath = $"socialCallPayments/{pending.CallerId:N}/{pending.Id:N}";
        var waivePrice = pending.Price > 0 && !await features.IsEnabledAsync(SocialFeatureSettings.Gold) &&
            await db.GetAsync<SocialCallPayment>(paymentPath) is null;
        if (pending.Price > 0 && !waivePrice)
        {
            var payment = new SocialCallPayment(pending.Id, pending.CallerId, pending.RecipientId, pending.Price,
                DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(), false, "initial", pending.Id);
            await db.TryCreateAsync(paymentPath, payment);
            var saved = await db.GetAsync<SocialCallPayment>(paymentPath)
                ?? throw new HubException("Arama ödeme kaydı oluşturulamadı.");
            if (saved.AccountId != payment.AccountId || saved.TargetId != payment.TargetId || saved.Price != payment.Price ||
                saved.Kind != payment.Kind || saved.CallId != payment.CallId || saved.Accepted)
                throw new HubException("Arama ödeme kaydı geçersiz.");
            try
            {
                await wallet.ReserveSocialPaymentAsync(pending.CallerId, pending.Id,
                    SocialFeatureSettings.Calls, pending.RecipientId, pending.Price);
            }
            catch (GoldWalletInsufficientFundsException exception)
            {
                await db.DeleteAsync(paymentPath);
                await Clients.Group(AccountGroup(pending.CallerId)).SendAsync("callPaymentFailed", pending.Id, exception.Message);
                throw new HubException("Arayanın altını yetersiz.");
            }
        }
        PrivateCall call;
        try { call = calls.Accept(callId, accountId, Context.ConnectionId,
            Context.User?.FindFirstValue(ClaimTypes.Name) ?? "Arkadaşın", avatarId, waivePrice); }
        catch (InvalidOperationException e) { throw new HubException(e.Message); }
        if (call.Price > 0)
        {
            try
            {
                await db.PatchRootAsync(new Dictionary<string, object?> { [$"{paymentPath}/accepted"] = true });
                calls.AcknowledgePayment(call.Id, call.RecipientId, call.Id, "initial");
                await wallet.SettleSocialPaymentAsync(call.CallerId, call.Id, false);
                await db.DeleteAsync(paymentPath);
            }
            catch (Exception exception) when (exception is HttpRequestException or InvalidOperationException or OperationCanceledException)
            {
                logger.LogError(exception, "Could not finish billing for accepted call {CallId}.", call.Id);
                await Clients.Group(AccountGroup(call.CallerId)).SendAsync("callBillingPending", call.Id);
            }
        }
        var now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        var recipientName = Context.User?.FindFirstValue(ClaimTypes.Name) ?? "Arkadaşın";
        var history = new PendingCallHistory(call.Id, call.CallerId, call.RecipientId,
            new FriendCallHistory(call.Id, call.RecipientId, recipientName, now),
            new FriendCallHistory(call.Id, call.CallerId, call.CallerName, now));
        await SaveHistory(history, call.Id);
        await Clients.OthersInGroup(AccountGroup(accountId)).SendAsync("callAnsweredElsewhere", call.Id);
        await Clients.Client(call.CallerConnection).SendAsync("callAccepted", call.Id, call.ExpiresAt);
        await NotifyMembers(call);
        return call.ExpiresAt;
    }

    public async Task<Guid?> Invite(Guid callId, Guid friendId, int? expectedPrice = null)
    {
        await features.ChangeGate.WaitAsync(Context.ConnectionAborted);
        try
        {
            if (!await AreFriends(AccountId, friendId)) throw new HubException("Yalnızca arkadaşlarını davet edebilirsin.");
            var target = await db.GetAsync<FirebaseAccountRecord>($"accounts/{friendId:N}");
            if (target is null) throw new HubException("Hesap bulunamadı.");
            var price = moderation.IsAdmin(AccountId) || target.IsBot ? 0 : (await features.GetEffectiveOperationTariffsAsync()).CallInvitation;
            if (price > 0 && expectedPrice != price || expectedPrice is not null && expectedPrice != price)
                throw new HubException("Davet ücreti değişti; güncel ücreti onaylayıp tekrar dene.");
            CallInvitation? invitation;
            try { invitation = calls.Invite(callId, AccountId, Context.ConnectionId, friendId, price,
                allowOfflineRecipient: target.IsBot && presence.IsInRoom(friendId)); }
            catch (InvalidOperationException e) { throw new HubException(e.Message); }
            if (invitation is null) return null;
            var delivered = false;
            try
            {
                await Clients.Client(Context.ConnectionId).SendAsync("callInvitationSent", callId, invitation.Id, friendId);
                await Clients.Group(AccountGroup(friendId)).SendAsync("incomingGroupCall", new
                {
                    invitationId = invitation.Id, callId, friendId = AccountId,
                    friendName = invitation.InviterName, avatarId = invitation.AvatarId
                });
                delivered = true;
            }
            finally
            {
                if (!delivered)
                {
                    calls.CancelInvitation(invitation.Id, AccountId, Context.ConnectionId);
                    await Clients.Client(Context.ConnectionId).SendAsync("callInvitationCancelled", callId, friendId);
                }
            }
            return invitation.Id;
        }
        finally { features.ChangeGate.Release(); }
    }

    public async Task CancelInvitation(Guid invitationId)
    {
        await features.ChangeGate.WaitAsync(Context.ConnectionAborted);
        try
        {
            var call = calls.CancelInvitation(invitationId, AccountId, Context.ConnectionId);
            await Task.WhenAll(
                Clients.Group(AccountGroup(call.RecipientId)).SendAsync("callEnded", call.CallId),
                Clients.Group(AccountGroup(AccountId)).SendAsync("callInvitationCancelled", call.CallId, call.RecipientId));
        }
        catch (InvalidOperationException e) { throw new HubException(e.Message); }
        finally { features.ChangeGate.Release(); }
    }

    public async Task<CallState> AcceptInvitation(Guid invitationId)
    {
        await features.ChangeGate.WaitAsync(Context.ConnectionAborted);
        try
        {
            if (presence.IsInRoom(AccountId)) throw new HubException("Aramayı yanıtlamak için önce odadan ayrılmalısın.");
            CallInvitation invitation;
            try { invitation = calls.PendingInvitation(invitationId, AccountId, Context.ConnectionId); }
            catch (InvalidOperationException e) { throw new HubException(e.Message); }
            if (!await AreFriends(invitation.InviterId, AccountId)) throw new HubException("Seni davet eden kişi artık arkadaşın değil.");
            var avatarId = await CurrentAvatarAsync(AccountId);
            var waivePrice = invitation.Price > 0 && !await features.IsEnabledAsync(SocialFeatureSettings.Gold) &&
                await db.GetAsync<SocialCallPayment>($"socialCallPayments/{invitation.InviterId:N}/{invitation.Id:N}") is null;
            var payment = new SocialCallPayment(invitation.Id, invitation.InviterId, invitation.RecipientId, waivePrice ? 0 : invitation.Price,
                DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(), false, "invite", invitation.CallId);
            try { if (payment.Price > 0) await ReservePayment(payment); }
            catch (GoldWalletInsufficientFundsException e)
            {
                await Clients.Group(AccountGroup(invitation.InviterId)).SendAsync("callInvitationPaymentFailed", invitation.CallId, e.Message);
                throw new HubException("Daveti gönderen kişinin altını yetersiz.");
            }
            catch (GoldTransactionConflictException e)
            {
                calls.DeclineInvitation(invitationId, AccountId, Context.ConnectionId);
                await Clients.Group(AccountGroup(invitation.InviterId)).SendAsync("callInvitationCancelled", invitation.CallId, invitation.RecipientId);
                await Clients.Group(AccountGroup(AccountId)).SendAsync("callEnded", invitation.CallId);
                throw new HubException($"{e.Message} Yeni bir davet iste.");
            }

            PrivateCall call;
            try
            {
                call = calls.AcceptInvitation(invitationId, AccountId, Context.ConnectionId,
                    Context.User?.FindFirstValue(ClaimTypes.Name) ?? "Arkadaşın", avatarId, waivePrice);
            }
            catch (InvalidOperationException e) { throw new HubException(e.Message); }
            if (payment.Price > 0) await FinishPayment(payment);
            var joinedName = Context.User?.FindFirstValue(ClaimTypes.Name) ?? "Arkadaşın";
            var now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
            await SaveHistory(new PendingCallHistory(invitation.Id, invitation.InviterId, invitation.RecipientId,
                new FriendCallHistory(invitation.Id, invitation.RecipientId, joinedName, now),
                new FriendCallHistory(invitation.Id, invitation.InviterId, invitation.InviterName, now)), call.Id);
            await Clients.OthersInGroup(AccountGroup(AccountId)).SendAsync("callAnsweredElsewhere", call.Id);
            await NotifyMembers(call);
            return ToState(call);
        }
        finally { features.ChangeGate.Release(); }
    }

    public async Task DeclineInvitation(Guid invitationId)
    {
        await features.ChangeGate.WaitAsync();
        try
        {
            CallInvitation invitation;
            try { invitation = calls.DeclineInvitation(invitationId, AccountId, Context.ConnectionId); }
            catch (InvalidOperationException e) { throw new HubException(e.Message); }
            await Clients.Group(AccountGroup(invitation.InviterId)).SendAsync("callInvitationCancelled", invitation.CallId, invitation.RecipientId);
            await Clients.Group(AccountGroup(AccountId)).SendAsync("callEnded", invitation.CallId);
        }
        finally { features.ChangeGate.Release(); }
    }

    public async Task<int> SetCamera(Guid callId, bool enabled, int? expectedPrice = null)
    {
        await features.ChangeGate.WaitAsync(Context.ConnectionAborted);
        try
        {
            CallParticipant participant;
            try { participant = calls.CameraParticipant(callId, AccountId, Context.ConnectionId); }
            catch (InvalidOperationException e) { throw new HubException(e.Message); }
            if (enabled && !participant.CameraPaid)
            {
                var price = moderation.IsAdmin(AccountId) ? 0 : (await features.GetEffectiveOperationTariffsAsync()).Camera;
                if (price > 0 && expectedPrice != price || expectedPrice is not null && expectedPrice != price)
                    throw new HubException("Kamera ücreti değişti; güncel ücreti onaylayıp tekrar dene.");
                var existing = await db.GetAsync<FirebaseWalletRecord>($"wallets/{AccountId:N}");
                if (existing?.SocialPayments.GetValueOrDefault(participant.CameraPaymentId.ToString("N"))?.State == "refunded")
                    participant = calls.RenewCameraPayment(callId, AccountId, Context.ConnectionId);
                var payment = new SocialCallPayment(participant.CameraPaymentId, AccountId, AccountId, price,
                    DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(), false, "camera", callId);
                try { if (price > 0) await ReservePayment(payment); }
                catch (GoldWalletInsufficientFundsException e) { throw new HubException(e.Message); }
                catch (GoldTransactionConflictException e) { throw new HubException(e.Message); }
                PrivateCall paidCall;
                try { paidCall = calls.SetCamera(callId, AccountId, Context.ConnectionId, true, true, price > 0); }
                catch (InvalidOperationException e) { throw new HubException(e.Message); }
                if (price > 0) await FinishPayment(payment);
                await NotifyMembers(paidCall);
            }
            else
            {
                PrivateCall call;
                try { call = calls.SetCamera(callId, AccountId, Context.ConnectionId, false, enabled); }
                catch (InvalidOperationException e) { throw new HubException(e.Message); }
                await NotifyMembers(call);
            }
            return await wallet.GetBalanceAsync(AccountId);
        }
        finally { features.ChangeGate.Release(); }
    }

    public async Task End(Guid callId)
    {
        await features.ChangeGate.WaitAsync();
        try { await EndCore(callId); }
        finally { features.ChangeGate.Release(); }
    }

    private async Task EndCore(Guid callId)
    {
        PrivateCall call;
        var accountId = AccountId;
        try { call = calls.End(callId, accountId, Context.ConnectionId); }
        catch (InvalidOperationException e) { throw new HubException(e.Message); }
        await Task.WhenAll(NotifyEnded(call),
            call.RecipientConnection is null && call.CallerId == accountId ? RecordMissedCall(call) : Task.CompletedTask);
    }

    public async Task Signal(Guid callId, JsonElement payload)
    {
        if (payload.ValueKind != JsonValueKind.Object || payload.GetRawText().Length > 65536 ||
            !(payload.TryGetProperty("description", out _) || payload.TryGetProperty("candidate", out _)))
            throw new HubException("Arama sinyali geçersiz.");
        await features.ChangeGate.WaitAsync(Context.ConnectionAborted);
        try
        {
            string target;
            CallParticipant sender;
            try
            {
                target = calls.SignalTarget(callId, AccountId, Context.ConnectionId, RoomHub.ContainsSendingMediaSdp(payload, "video"));
                sender = calls.CameraParticipant(callId, AccountId, Context.ConnectionId);
            }
            catch (InvalidOperationException e) { throw new HubException(e.Message); }
            await Task.WhenAll(
                Clients.Client(target).SendAsync("callSignal", callId, payload),
                Clients.Client(target).SendAsync("groupCallSignal", callId, AccountId, sender.ParticipationId, payload));
        }
        finally { features.ChangeGate.Release(); }
    }

    public async Task SignalTo(Guid callId, Guid targetId, JsonElement payload)
    {
        if (payload.ValueKind != JsonValueKind.Object || payload.GetRawText().Length > 65536 ||
            !(payload.TryGetProperty("description", out _) || payload.TryGetProperty("candidate", out _)))
            throw new HubException("Arama sinyali geçersiz.");
        await features.ChangeGate.WaitAsync(Context.ConnectionAborted);
        try
        {
            string target;
            CallParticipant sender;
            PrivateCall state;
            try
            {
                target = calls.SignalTarget(callId, AccountId, Context.ConnectionId, targetId, RoomHub.ContainsSendingMediaSdp(payload, "video"));
                sender = calls.CameraParticipant(callId, AccountId, Context.ConnectionId);
                state = calls.Active(callId, AccountId, Context.ConnectionId);
            }
            catch (InvalidOperationException e) { throw new HubException(e.Message); }
            var sends = new List<Task> { Clients.Client(target).SendAsync("groupCallSignal", callId, AccountId, sender.ParticipationId, payload) };
            if (state.Participants?.Count == 2) sends.Add(Clients.Client(target).SendAsync("callSignal", callId, payload));
            await Task.WhenAll(sends);
        }
        finally { features.ChangeGate.Release(); }
    }

    private async Task<bool> AreFriends(Guid accountId, Guid friendId)
    {
        if (accountId == friendId) return false;
        var first = db.GetAsync<bool>($"friendships/{accountId:N}/{friendId:N}");
        var second = db.GetAsync<bool>($"friendships/{friendId:N}/{accountId:N}");
        await Task.WhenAll(first, second);
        return await first && await second;
    }

    private async Task<string?> CurrentAvatarAsync(Guid accountId) =>
        (await db.GetAsync<FirebaseAccountRecord>($"accounts/{accountId:N}", Context.ConnectionAborted)
            ?? throw new HubException("Hesap bulunamadı.")).AvatarId;

    public static IEnumerable<Guid> CallRecipients(PrivateCall call) =>
        (call.Participants?.Select(member => member.AccountId) ?? [call.CallerId, call.RecipientId])
            .Concat(call.RecipientConnection is null ? [call.RecipientId] : [])
            .Concat(call.Invitations?.Select(invitation => invitation.RecipientId) ?? [])
            .Distinct();

    private Task NotifyMembers(PrivateCall call) => Task.WhenAll((call.Participants ?? [])
        .Select(member => Clients.Group(AccountGroup(member.AccountId)).SendAsync("callMembers", ToState(call))));

    private static CallState ToState(PrivateCall call) => new(call.Id, call.ExpiresAt,
        (call.Participants ?? []).Select(member => new CallMember(member.AccountId, member.Name, member.AvatarId, member.CameraOn, member.ParticipationId)).ToArray());

    private Task NotifyEnded(PrivateCall call)
    {
        if (call.Closed)
            return Task.WhenAll(CallRecipients(call).Select(account => Clients.Group(AccountGroup(account)).SendAsync("callEnded", call.Id)));
        var remaining = call with { Participants = (call.Participants ?? []).Where(member => member.AccountId != call.DepartedId).ToArray() };
        var tasks = new List<Task> { NotifyMembers(remaining) };
        if (call.DepartedId is Guid departed)
        {
            tasks.Add(Clients.Group(AccountGroup(departed)).SendAsync("callEnded", call.Id));
            tasks.AddRange((call.Invitations ?? []).Where(invitation => invitation.InviterId == departed)
                .Select(invitation => Clients.Group(AccountGroup(invitation.RecipientId)).SendAsync("callEnded", call.Id)));
        }
        return Task.WhenAll(tasks);
    }

    private async Task ReservePayment(SocialCallPayment payment)
    {
        var path = $"socialCallPayments/{payment.AccountId:N}/{payment.Id:N}";
        await db.TryCreateAsync(path, payment);
        var saved = await db.GetAsync<SocialCallPayment>(path) ?? throw new InvalidOperationException("Ödeme kaydı oluşturulamadı.");
        if (saved.AccountId != payment.AccountId || saved.TargetId != payment.TargetId || saved.Price != payment.Price ||
            saved.Kind != payment.Kind || saved.CallId != payment.CallId)
            throw new GoldTransactionConflictException("Arama ödeme kaydı uyuşmuyor.");
        try
        {
            await wallet.ReserveSocialPaymentAsync(payment.AccountId, payment.Id, SocialFeatureSettings.Calls, payment.TargetId, payment.Price);
        }
        catch (GoldWalletInsufficientFundsException)
        {
            await db.DeleteAsync(path);
            throw;
        }
    }

    private async Task FinishPayment(SocialCallPayment payment)
    {
        var path = $"socialCallPayments/{payment.AccountId:N}/{payment.Id:N}";
        try
        {
            await db.PatchRootAsync(new Dictionary<string, object?> { [$"{path}/accepted"] = true });
            if (payment.CallId is Guid callId && payment.Kind is not null)
                calls.AcknowledgePayment(callId, payment.TargetId, payment.Id, payment.Kind);
            await wallet.SettleSocialPaymentAsync(payment.AccountId, payment.Id, false);
            await db.DeleteAsync(path);
        }
        catch (Exception e) when (e is HttpRequestException or InvalidOperationException or OperationCanceledException)
        {
            logger.LogError(e, "Could not finish call payment {PaymentId}.", payment.Id);
            await Clients.Group(AccountGroup(payment.AccountId)).SendAsync("callBillingPending", payment.CallId);
        }
    }

    private async Task SaveHistory(PendingCallHistory history, Guid callId)
    {
        calls.QueueHistory(history);
        try
        {
            await db.PatchRootAsync(history.Updates());
            calls.AcknowledgeHistory(history.CallId);
        }
        catch (Exception exception) when (exception is HttpRequestException or InvalidOperationException or OperationCanceledException)
        {
            logger.LogError(exception, "Could not save history for call {CallId}.", callId);
            await Task.WhenAll(
                Clients.Group(AccountGroup(history.CallerId)).SendAsync("callHistoryFailed", callId),
                Clients.Group(AccountGroup(history.RecipientId)).SendAsync("callHistoryFailed", callId));
        }
    }

    private async Task RecordMissedCall(PrivateCall call)
    {
        if (!await features.IsEnabledAsync(SocialFeatureSettings.NotifyMissedCalls, Context.ConnectionAborted)) return;
        var missed = new FriendMissedCall(Guid.NewGuid(), call.CallerId, call.CallerName, DateTimeOffset.UtcNow.ToUnixTimeMilliseconds());
        await db.PatchRootAsync(new Dictionary<string, object?>
        {
            [$"missedCalls/{call.RecipientId:N}/{missed.Id:N}"] = missed
        });
        await Clients.Group(AccountGroup(call.RecipientId)).SendAsync("missedCallReceived");
        push?.Enqueue(call.RecipientId, new WebPushNotification("MIMO · Cevapsız arama",
            $"{call.CallerName} seni aradı.", $"missed-call:{call.Id:N}"));
    }
}

public sealed record SocialCallPayment(Guid Id, Guid AccountId, Guid TargetId, int Price, long CreatedAt, bool Accepted,
    string? Kind = null, Guid? CallId = null);
public sealed record CallMember(Guid Id, string Name, string? AvatarId, bool Cam, Guid ParticipationId);
public sealed record CallState(Guid CallId, long? ExpiresAt, IReadOnlyList<CallMember> Participants);
