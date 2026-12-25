using System.Collections.Concurrent;
using System.Security.Cryptography;
using Microsoft.AspNetCore.SignalR;
using WatchTogether.Api.Hubs;
using WatchTogether.Infrastructure.Persistence;

namespace WatchTogether.Api.Realtime;

public sealed class MemoryMatchTimeoutService(
    RoomPresence presence, Okey101MatchmakingService matchmaking,
    IHubContext<RoomHub> hub, FirebaseRealtimeDatabase database,
    GameAnalyticsService analytics, ILogger<MemoryMatchTimeoutService> logger) : BackgroundService
{
    private readonly ConcurrentDictionary<Guid, byte> _processing = new();

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var timer = new PeriodicTimer(TimeSpan.FromMilliseconds(250));
        while (await timer.WaitForNextTickAsync(stoppingToken))
        {
            foreach (var room in presence.Rooms)
            {
                var table = matchmaking.GetRoomPairGameTable(room.Id, "memory-match");
                var id = table?.Id ?? room.Id;
                bool active;
                lock (room.Sync)
                    active = !room.IsClosed && room.ActiveGame == "memory-match" &&
                        (table is not null || room.MemoryMatch is not null);
                if (!active || table is not null && !table.Started) continue;
                if (_processing.TryAdd(id, 0)) _ = ProcessSafelyAsync(room, table, id, stoppingToken);
            }
        }
    }

    private async Task ProcessSafelyAsync(LiveRoom room, RoomPairGameTable? table, Guid id, CancellationToken token)
    {
        try
        {
            if (table is null) await ProcessRoomAsync(room, token);
            else await ProcessTableAsync(table, token);
        }
        catch (OperationCanceledException) when (token.IsCancellationRequested) { }
        catch (Exception exception) { logger.LogError(exception, "Memory match timeout failed for {Id}", id); }
        finally { _processing.TryRemove(id, out _); }
    }

    private async Task ProcessRoomAsync(LiveRoom room, CancellationToken token)
    {
        await room.ActivityChange.WaitAsync(token);
        try
        {
            MemoryMatch game;
            MemoryMatchSnapshot snapshot;
            bool mismatch;
            IReadOnlyList<LiveMember> seatChanges = [];
            if (matchmaking.GetRoomPairGameTable(room.Id, "memory-match") is not null) return;
            lock (room.Sync)
            {
                if (room.IsClosed || room.ActiveGame != "memory-match" || room.MemoryMatch is not { } current) return;
                game = current;
                var now = LiveRoom.Now();
                var expired = game.ExpireRound(now);
                mismatch = false;
                if (!expired && !game.AutoFlip(now, RandomNumberGenerator.GetInt32, out mismatch)) return;
                snapshot = game.Snapshot();
                if (snapshot.Finished && snapshot.Winner is { } winner)
                    seatChanges = presence.ApplyPublicGameLoss(room, snapshot.Players, winner, now);
            }
            if (mismatch)
            {
                try
                {
                    await SaveCheckpointAsync(room, game, token);
                    await hub.Clients.Group($"room:{room.Id}").SendAsync("memoryMatchChanged", snapshot, token);
                    await Task.Delay(1500, token);
                }
                finally
                {
                    lock (room.Sync)
                    {
                        game.HideMismatch();
                        snapshot = game.Snapshot();
                    }
                }
                await SaveCheckpointAsync(room, game, token);
                await hub.Clients.Group($"room:{room.Id}").SendAsync("memoryMatchChanged", snapshot, token);
            }
            else
            {
                await SaveCheckpointAsync(room, game, token);
                await hub.Clients.Group($"room:{room.Id}").SendAsync("memoryMatchChanged", snapshot, token);
            }
            foreach (var member in seatChanges)
                await hub.Clients.Group($"room:{room.Id}").SendAsync("memberUpdated", member, token);
            if (snapshot.Finished && room.GameAnalyticsMatchId is { } matchId)
            {
                var result = snapshot.Winner is { } winner ? $"Kazanan: {snapshot.Players[winner]:N}" : "Berabere";
                await analytics.CompleteAsync(matchId, result, "completed");
                lock (room.Sync)
                    if (room.GameAnalyticsMatchId == matchId) { room.GameAnalyticsMatchId = null; room.GameAnalyticsGame = null; }
            }
        }
        finally { room.ActivityChange.Release(); }
    }

    private async Task ProcessTableAsync(RoomPairGameTable table, CancellationToken token)
    {
        await table.ChangeGate.WaitAsync(token);
        try
        {
            if (matchmaking.GetRoomPairGameTable(table.PlayerIds[0]) != table ||
                !table.Started || table.MemoryMatch is not { } game) return;
            var now = LiveRoom.Now();
            var expired = game.ExpireRound(now);
            var mismatch = false;
            if (!expired && !game.AutoFlip(now, RandomNumberGenerator.GetInt32, out mismatch)) return;
            if (mismatch)
            {
                try
                {
                    await BroadcastTableAsync(table, token);
                    await Task.Delay(1500, token);
                }
                finally { game.HideMismatch(); }
                await BroadcastTableAsync(table, token);
            }
            else await BroadcastTableAsync(table, token);
            var snapshot = game.Snapshot();
            if (!snapshot.Finished) return;
            table.FinishRound(snapshot.Winner);
            await BroadcastTableAsync(table, token);
            if (table.MatchFinished)
            {
                var wins = table.View().RoundWins;
                var winner = table.PlayerIds[Array.IndexOf(wins, wins.Max())];
                await analytics.CompleteAsync(table.Id, $"Kazanan: {winner:N}", "completed", winner);
                await analytics.RecordPairGameResultAsync(table.Id, table.Game, table.PlayerIds[0], table.PlayerIds[1], winner);
            }
        }
        finally { table.ChangeGate.Release(); }
    }

    private async Task SaveCheckpointAsync(LiveRoom room, MemoryMatch game, CancellationToken token)
    {
        MemoryMatchCheckpoint checkpoint;
        lock (room.Sync) checkpoint = game.Checkpoint();
        await database.PatchRootAsync(new Dictionary<string, object?>
        {
            [$"roomGameCheckpoints/{room.Id:N}"] = new RoomGameCheckpoint("memory-match", null, checkpoint)
        }, token);
    }

    private async Task BroadcastTableAsync(RoomPairGameTable table, CancellationToken token)
    {
        var snapshot = table.MemoryMatch?.Snapshot();
        foreach (var roomId in table.RoomIds.Distinct())
        {
            if (snapshot is not null) await hub.Clients.Group($"room:{roomId}").SendAsync("memoryMatchChanged", snapshot, token);
            await hub.Clients.Group($"room:{roomId}").SendAsync("pairGameTableChanged", table.View(),
                Array.Empty<string>(), Array.Empty<Okey101TablePeer>(), token);
        }
        foreach (var player in table.Players)
        {
            var peers = matchmaking.GetRoomPairGameTablePeers(player.AccountId);
            if (!table.Connections.TryGetValue(player.AccountId, out var connections)) continue;
            foreach (var connectionId in connections.Keys)
                await hub.Clients.Client(connectionId).SendAsync("pairGameTableChanged", table.View(),
                    peers.Select(peer => peer.ConnectionId).ToArray(), peers, token);
        }
    }
}
