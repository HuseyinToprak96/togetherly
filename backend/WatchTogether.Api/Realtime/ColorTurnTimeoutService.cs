using Microsoft.AspNetCore.SignalR;
using WatchTogether.Api.Hubs;

namespace WatchTogether.Api.Realtime;

internal sealed class ColorTurnTimeoutService(
    RoomPresence presence, IHubContext<RoomHub> hub, ILogger<ColorTurnTimeoutService> logger) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var timer = new PeriodicTimer(TimeSpan.FromMilliseconds(100));
        var ticks = 0;
        while (await timer.WaitForNextTickAsync(stoppingToken))
        {
            var regularTick = ++ticks % 10 == 0;
            foreach (var room in presence.Rooms)
            {
                lock (room.Sync)
                    if (room.IsClosed || room.ColorTurn is not { } game ||
                        !regularTick && !game.AutomaticDrawDue(LiveRoom.Now())) continue;
                try { await RoomHub.TickColorTurnAsync(room, hub.Clients, stoppingToken); }
                catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested) { return; }
                catch (Exception exception) { logger.LogError(exception, "Renk Sırası timer failed for room {RoomId}", room.Id); }
            }
        }
    }
}
