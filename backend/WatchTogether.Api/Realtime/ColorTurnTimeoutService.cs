using Microsoft.AspNetCore.SignalR;
using WatchTogether.Api.Hubs;

namespace WatchTogether.Api.Realtime;

internal sealed class ColorTurnTimeoutService(
    RoomPresence presence, IHubContext<RoomHub> hub, ILogger<ColorTurnTimeoutService> logger) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var timer = new PeriodicTimer(TimeSpan.FromSeconds(1));
        while (await timer.WaitForNextTickAsync(stoppingToken))
        {
            foreach (var room in presence.Rooms)
            {
                lock (room.Sync)
                    if (room.IsClosed || room.ColorTurn is null) continue;
                try { await RoomHub.TickColorTurnAsync(room, hub.Clients, stoppingToken); }
                catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested) { return; }
                catch (Exception exception) { logger.LogError(exception, "Renk Sırası timer failed for room {RoomId}", room.Id); }
            }
        }
    }
}
