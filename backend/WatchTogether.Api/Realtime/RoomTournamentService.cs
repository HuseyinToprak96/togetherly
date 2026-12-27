using System.Collections.Concurrent;
using Microsoft.AspNetCore.SignalR;
using WatchTogether.Api.Hubs;
using WatchTogether.Infrastructure.Persistence;

namespace WatchTogether.Api.Realtime;

public static class RoomTournamentEvents
{
    public static async Task BroadcastAsync(LiveRoom room, IHubClients<IClientProxy> clients, CancellationToken token = default)
    {
        (string ConnectionId, TournamentView? View)[] views;
        lock (room.Sync)
        {
            views = room.Members.Values.Select(member =>
                (member.ConnectionId, room.Tournament?.ViewFor(member.AccountId,
                    room.TournamentWatches.TryGetValue(member.ConnectionId, out var watched) ? watched : null))).ToArray();
        }
        foreach (var (connectionId, view) in views)
            await clients.Client(connectionId).SendAsync("tournamentChanged", view, token);
    }

    public static async Task SaveAsync(LiveRoom room, FirebaseRealtimeDatabase database, CancellationToken token)
    {
        RoomGameCheckpoint checkpoint;
        lock (room.Sync)
        {
            if (room.Tournament is not { } tournament || room.ActiveGame is not { } game) return;
            checkpoint = new RoomGameCheckpoint(game, null, null, tournament.Checkpoint());
        }
        await database.PatchRootAsync(new Dictionary<string, object?>
        {
            [$"roomGameCheckpoints/{room.Id:N}"] = checkpoint
        }, token);
    }
}

public sealed class RoomTournamentService(
    RoomPresence presence, IHubContext<RoomHub> hub, FirebaseRealtimeDatabase database,
    ILogger<RoomTournamentService> logger) : BackgroundService
{
    private readonly ConcurrentDictionary<Guid, byte> _processing = new();

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var timer = new PeriodicTimer(TimeSpan.FromMilliseconds(250));
        while (await timer.WaitForNextTickAsync(stoppingToken))
        {
            foreach (var room in presence.Rooms)
            {
                if (room.Tournament is null || !_processing.TryAdd(room.Id, 0)) continue;
                _ = ProcessAsync(room, stoppingToken);
            }
        }
    }

    private async Task ProcessAsync(LiveRoom room, CancellationToken token)
    {
        try
        {
            await room.ActivityChange.WaitAsync(token);
            try
            {
                bool changed;
                bool pending;
                lock (room.Sync)
                {
                    if (room.IsClosed || room.Tournament is not { } tournament) return;
                    var present = room.Members.Values.Where(member => member.AccountId is not null &&
                        (!room.SeatsRequired || member.SeatIndex is not null))
                        .Select(member => member.AccountId!.Value).ToHashSet();
                    changed = tournament.Tick(LiveRoom.Now(), present);
                    if (changed) room.TournamentCheckpointPending = true;
                    pending = room.TournamentCheckpointPending;
                }
                if (pending)
                {
                    await RoomTournamentEvents.SaveAsync(room, database, token);
                    lock (room.Sync) room.TournamentCheckpointPending = false;
                    await RoomTournamentEvents.BroadcastAsync(room, hub.Clients, token);
                }
            }
            finally { room.ActivityChange.Release(); }
        }
        catch (OperationCanceledException) when (token.IsCancellationRequested) { }
        catch (Exception exception) { logger.LogError(exception, "Turnuva güncellenemedi: {RoomId}", room.Id); }
        finally { _processing.TryRemove(room.Id, out _); }
    }
}
