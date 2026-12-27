using System.Collections.Concurrent;
using Microsoft.AspNetCore.SignalR;
using WatchTogether.Api.Hubs;

namespace WatchTogether.Api.Realtime;

public sealed class PistiStartCountdownService(
    RoomPresence presence,
    IHubContext<RoomHub> hub,
    GameAnalyticsService analytics,
    ILogger<PistiStartCountdownService> logger) : BackgroundService
{
    private readonly ConcurrentDictionary<Guid, byte> _processing = new();

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var timer = new PeriodicTimer(TimeSpan.FromMilliseconds(250));
        while (await timer.WaitForNextTickAsync(stoppingToken))
        {
            foreach (var room in presence.Rooms)
            {
                bool due;
                lock (room.Sync)
                    due = room.PistiStartAt is { } startAt && startAt <= LiveRoom.Now();
                if (due && _processing.TryAdd(room.Id, 0))
                    _ = ProcessSafelyAsync(room, stoppingToken);
            }
        }
    }

    public async Task ProcessRoomAsync(LiveRoom room, CancellationToken cancellationToken = default)
    {
        await room.ActivityChange.WaitAsync(cancellationToken);
        try
        {
            PrivateTeamGame? game = null;
            Guid[] players = [];
            GameAnalyticsParticipant[] analyticsPlayers = [];
            LiveMember[] recipients = [];
            Guid? matchId = null;
            bool countdownChanged;
            lock (room.Sync)
            {
                if (room.PistiStartAt is not { } startAt || startAt > LiveRoom.Now()) return;
                countdownChanged = true;
                room.PistiStartAt = null;

                if (!room.IsClosed && room.IsGroupRoom && !room.IsOneToOne && room.ActiveGame == "pisti" &&
                    room.TeamGame is not { IsFinished: false })
                {
                    var seatedAccounts = room.Members.Values
                        .Where(member => member.AccountId is not null &&
                            (member.SeatIndex is not null ||
                             !room.SeatsRequired && room.IsInVoice(member, LiveRoom.Now())))
                        .Select(member => member.AccountId!.Value)
                        .ToHashSet();
                    players = room.PublicGameParticipants.Where(seatedAccounts.Contains).Take(4).ToArray();
                    if (players.Length >= 2)
                    {
                        try { game = PrivateTeamGame.Create("pisti", players); }
                        catch (InvalidOperationException exception)
                        {
                            logger.LogWarning(exception, "Could not start Pişti in room {RoomId}", room.Id);
                        }
                    }

                    if (game is not null)
                    {
                        room.TeamGame = game;
                        var members = room.Members.Values.Where(member => member.AccountId is not null).ToArray();
                        analyticsPlayers = players.Select((accountId, index) =>
                        {
                            var member = members.FirstOrDefault(item => item.AccountId == accountId);
                            return new GameAnalyticsParticipant(accountId, member?.DisplayName ?? accountId.ToString("N"),
                                room.Id, index % 2);
                        }).ToArray();
                        matchId = Guid.NewGuid();
                        room.GameAnalyticsMatchId = matchId;
                        room.GameAnalyticsGame = "pisti";
                        recipients = room.Members.Values.Where(member => member.AccountId is not null).ToArray();
                    }
                }
            }

            if (countdownChanged)
                await hub.Clients.Group($"room:{room.Id}").SendAsync("pistiStartAtChanged", (long?)null, cancellationToken);
            if (game is null) return;

            presence.RecordTaskGame(["pisti"], players, Guid.NewGuid(), room.Id, "pisti");
            foreach (var member in recipients)
                await hub.Clients.Client(member.ConnectionId)
                    .SendAsync("teamGameChanged", game.Snapshot(member.AccountId!.Value), cancellationToken);

            if (matchId is { } recordedMatchId)
                await analytics.RecordStartedAsync(recordedMatchId, "pisti", "oda", room.Id, room.Name, room.IsPublic,
                    analyticsPlayers);
        }
        finally { room.ActivityChange.Release(); }
    }

    private async Task ProcessSafelyAsync(LiveRoom room, CancellationToken cancellationToken)
    {
        try { await ProcessRoomAsync(room, cancellationToken); }
        catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested) { }
        catch (Exception exception) { logger.LogError(exception, "Pişti start countdown failed for room {RoomId}", room.Id); }
        finally { _processing.TryRemove(room.Id, out _); }
    }
}
