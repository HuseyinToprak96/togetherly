using System.Security.Claims;
using System.Text.Json;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.SignalR;
using WatchTogether.Api.Realtime;
using WatchTogether.Application.Contracts;
using WatchTogether.Infrastructure.Persistence;

namespace WatchTogether.Api.Hubs;

[Authorize]
public sealed class PrivateCallHub(PrivateCallRegistry calls, FirebaseRealtimeDatabase db, SocialFeatureSettings features,
    GoldWalletService wallet, ILogger<PrivateCallHub> logger) : Hub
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
        var tariff = await features.GetTariffAsync(SocialFeatureSettings.Calls);
        if (tariff.DurationMinutes != expectedDurationMinutes || tariff.Price != expectedPrice)
            throw new HubException("Arama koşulları değişti. Güncel ücret ve süreyi kontrol edip tekrar dene.");
        var accountId = AccountId;
        if (tariff.Price > 0 &&
            (await db.GetAsync<FirebaseWalletRecord>($"wallets/{accountId:N}"))?.SocialPayments.ContainsKey(callId.ToString("N")) == true)
            throw new HubException("Bu arama kimliği daha önce kullanıldı.");
        if (!await AreFriends(accountId, friendId)) throw new HubException("Yalnızca arkadaşlarını arayabilirsin.");
        var callerName = Context.User?.FindFirstValue(ClaimTypes.Name) ?? "Arkadaşın";
        PrivateCall? call;
        try { call = calls.Start(callId, accountId, friendId, Context.ConnectionId, callerName, tariff.DurationMinutes, tariff.Price); }
        catch (InvalidOperationException e) { throw new HubException(e.Message); }
        if (call is null)
        {
            await RecordMissedCall(new PrivateCall(callId, accountId, friendId, Context.ConnectionId, null, callerName));
            return false;
        }
        try
        {
            await Clients.Group(AccountGroup(friendId)).SendAsync("incomingCall", new
            {
                callId = call.Id,
                friendId = accountId,
                friendName = callerName,
                avatarId = Context.User?.FindFirstValue("avatar_id"),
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
        PrivateCall pending;
        try { pending = calls.Pending(callId, accountId, Context.ConnectionId); }
        catch (InvalidOperationException e) { throw new HubException(e.Message); }
        if (!await AreFriends(accountId, pending.CallerId)) throw new HubException("Bu kişi artık arkadaşın değil.");
        var paymentPath = $"socialCallPayments/{pending.CallerId:N}/{pending.Id:N}";
        if (pending.Price > 0)
        {
            var payment = new SocialCallPayment(pending.Id, pending.CallerId, pending.RecipientId, pending.Price,
                DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(), false);
            await db.TryCreateAsync(paymentPath, payment);
            var saved = await db.GetAsync<SocialCallPayment>(paymentPath)
                ?? throw new HubException("Arama ödeme kaydı oluşturulamadı.");
            if (saved.AccountId != payment.AccountId || saved.TargetId != payment.TargetId || saved.Price != payment.Price || saved.Accepted)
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
        try { call = calls.Accept(callId, accountId, Context.ConnectionId); }
        catch (InvalidOperationException e) { throw new HubException(e.Message); }
        if (call.Price > 0)
        {
            try
            {
                await db.PatchRootAsync(new Dictionary<string, object?> { [$"{paymentPath}/accepted"] = true });
                await wallet.SettleSocialPaymentAsync(call.CallerId, call.Id, false);
                await db.DeleteAsync(paymentPath);
            }
            catch (Exception exception) when (exception is HttpRequestException or InvalidOperationException or OperationCanceledException)
            {
                logger.LogError(exception, "Could not finish billing for accepted call {CallId}.", call.Id);
                await Clients.Group(AccountGroup(call.CallerId)).SendAsync("callBillingPending", call.Id);
            }
        }
        await Clients.OthersInGroup(AccountGroup(accountId)).SendAsync("callAnsweredElsewhere", call.Id);
        await Clients.Client(call.CallerConnection).SendAsync("callAccepted", call.Id, call.ExpiresAt);
        return call.ExpiresAt;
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
        string target;
        try { target = calls.SignalTarget(callId, AccountId, Context.ConnectionId); }
        catch (InvalidOperationException e) { throw new HubException(e.Message); }
        await Clients.Client(target).SendAsync("callSignal", callId, payload);
    }

    private async Task<bool> AreFriends(Guid accountId, Guid friendId)
    {
        if (accountId == friendId) return false;
        var first = db.GetAsync<bool>($"friendships/{accountId:N}/{friendId:N}");
        var second = db.GetAsync<bool>($"friendships/{friendId:N}/{accountId:N}");
        await Task.WhenAll(first, second);
        return await first && await second;
    }

    private Task NotifyEnded(PrivateCall call) => Task.WhenAll(
        Clients.Group(AccountGroup(call.CallerId)).SendAsync("callEnded", call.Id),
        Clients.Group(AccountGroup(call.RecipientId)).SendAsync("callEnded", call.Id));

    private async Task RecordMissedCall(PrivateCall call)
    {
        var missed = new FriendMissedCall(Guid.NewGuid(), call.CallerId, call.CallerName, DateTimeOffset.UtcNow.ToUnixTimeMilliseconds());
        await db.PatchRootAsync(new Dictionary<string, object?>
        {
            [$"missedCalls/{call.RecipientId:N}/{missed.Id:N}"] = missed
        });
        await Clients.Group(AccountGroup(call.RecipientId)).SendAsync("missedCallReceived");
    }
}

public sealed record SocialCallPayment(Guid Id, Guid AccountId, Guid TargetId, int Price, long CreatedAt, bool Accepted);
