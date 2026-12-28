using Microsoft.AspNetCore.SignalR;
using WatchTogether.Api.Realtime;

namespace WatchTogether.Api.Hubs;

public sealed partial class RoomHub
{
    private static bool SupportsColorTurn(LiveRoom room) =>
        !room.IsPublic && !room.IsAdminControlRoom && room.OwnerAccountId is not null;

    private static bool CanManageColorTurn(LiveMember member) => member.IsRoomOwner || member.CanKick;

    private static Guid? ColorTurnAccount(LiveRoom room, LiveMember member) =>
        member.IsGuest || member.IsAdminMonitor || member.IsHiddenFromListeners ||
        room.IsOneToOne && !IsPairParticipant(member) ? null : member.AccountId;

    private static HashSet<Guid> ColorTurnOnline(LiveRoom room) => room.Members.Values
        .Select(member => ColorTurnAccount(room, member)).OfType<Guid>().ToHashSet();

    public async Task PlayColorTurn(ColorTurnMove? move)
    {
        var (live, me) = Current();
        await live.ActivityChange.WaitAsync(Context.ConnectionAborted);
        try
        {
            lock (live.Sync)
            {
                EnsureCurrentMember(live, me);
                var current = live.Members[Context.ConnectionId];
                if (ColorTurnAccount(live, current) is not { } accountId || !SupportsColorTurn(live) ||
                    live.ActiveGame != ColorTurnGame.GameId || live.ColorTurn is not { } game)
                    throw new HubException("Renk Sırası masası bu oda oturumunda kullanılamıyor.");
                if (move is null) throw new HubException("Geçerli bir hamle gönder.");
                game.Apply(accountId, current.DisplayName, CanManageColorTurn(current), ColorTurnOnline(live), move, LiveRoom.Now());
            }
            await BroadcastColorTurnAsync(live, Clients);
        }
        finally { live.ActivityChange.Release(); }
    }

    internal static async Task TickColorTurnAsync(LiveRoom live, IHubClients clients, CancellationToken token)
    {
        if (!await live.ActivityChange.WaitAsync(0, token)) return;
        try
        {
            lock (live.Sync)
            {
                if (live.IsClosed || live.ActiveGame != ColorTurnGame.GameId || live.ColorTurn is not { } game ||
                    !game.Tick(ColorTurnOnline(live), LiveRoom.Now())) return;
            }
            await BroadcastColorTurnAsync(live, clients);
        }
        finally { live.ActivityChange.Release(); }
    }

    private static Task BroadcastColorTurnAsync(LiveRoom live, IHubClients<IClientProxy> clients)
    {
        (string ConnectionId, ColorTurnView View)[] updates;
        lock (live.Sync)
        {
            if (live.IsClosed || live.ColorTurn is not { } game) return Task.CompletedTask;
            updates = live.Members.Values.Select(member =>
                (member.ConnectionId, game.ViewFor(ColorTurnAccount(live, member)))).ToArray();
        }
        return Task.WhenAll(updates.Select(update =>
            clients.Client(update.ConnectionId).SendAsync("colorTurnChanged", update.View)));
    }
}
