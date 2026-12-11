using System.Security.Claims;
using System.Text.Json;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.SignalR;
using WatchTogether.Api.Realtime;
using WatchTogether.Application.Contracts;
using WatchTogether.Infrastructure.Persistence;

namespace WatchTogether.Api.Hubs;

[Authorize]
public sealed class PrivateCallHub(PrivateCallRegistry calls, FirebaseRealtimeDatabase db) : Hub
{
    private Guid AccountId => Guid.TryParse(Context.User?.FindFirstValue(ClaimTypes.NameIdentifier), out var id)
        ? id : throw new HubException("Oturum bulunamadı.");
    private static string AccountGroup(Guid id) => $"private-call:{id:N}";

    public override async Task OnConnectedAsync()
    {
        await Groups.AddToGroupAsync(Context.ConnectionId, AccountGroup(AccountId));
        calls.Connect(AccountId, Context.ConnectionId);
        await base.OnConnectedAsync();
    }

    public override async Task OnDisconnectedAsync(Exception? exception)
    {
        var call = calls.Disconnect(AccountId, Context.ConnectionId);
        if (call is not null)
            await Task.WhenAll(NotifyEnded(call),
                call.RecipientConnection is null ? RecordMissedCall(call) : Task.CompletedTask);
        await base.OnDisconnectedAsync(exception);
    }

    public async Task<bool> Start(Guid callId, Guid friendId)
    {
        var accountId = AccountId;
        if (!await AreFriends(accountId, friendId)) throw new HubException("Yalnızca arkadaşlarını arayabilirsin.");
        var callerName = Context.User?.FindFirstValue(ClaimTypes.Name) ?? "Arkadaşın";
        PrivateCall? call;
        try { call = calls.Start(callId, accountId, friendId, Context.ConnectionId, callerName); }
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
                avatarId = Context.User?.FindFirstValue("avatar_id")
            });
            return true;
        }
        catch
        {
            calls.CancelStart(call.Id, accountId, Context.ConnectionId);
            throw;
        }
    }

    public async Task Accept(Guid callId)
    {
        var accountId = AccountId;
        Guid callerId;
        try { callerId = calls.PendingCaller(callId, accountId, Context.ConnectionId); }
        catch (InvalidOperationException e) { throw new HubException(e.Message); }
        if (!await AreFriends(accountId, callerId)) throw new HubException("Bu kişi artık arkadaşın değil.");
        PrivateCall call;
        try { call = calls.Accept(callId, accountId, Context.ConnectionId); }
        catch (InvalidOperationException e) { throw new HubException(e.Message); }
        await Clients.OthersInGroup(AccountGroup(accountId)).SendAsync("callAnsweredElsewhere", call.Id);
        await Clients.Client(call.CallerConnection).SendAsync("callAccepted", call.Id);
    }

    public async Task End(Guid callId)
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
