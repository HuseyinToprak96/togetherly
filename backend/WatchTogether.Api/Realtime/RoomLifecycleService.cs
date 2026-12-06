using Microsoft.AspNetCore.SignalR;
using WatchTogether.Api.Hubs;
using WatchTogether.Application.Contracts;

namespace WatchTogether.Api.Realtime;

public sealed class RoomLifecycleService(
    RoomPresence presence,
    IServiceScopeFactory scopeFactory,
    IHubContext<RoomHub> hub,
    ILogger<RoomLifecycleService> logger) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                await ProcessExpiredMembersAsync(stoppingToken);
                await ProcessClosuresAsync(stoppingToken);
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
            {
                break;
            }
            catch (Exception exception)
            {
                logger.LogError(exception, "Room lifecycle processing failed.");
            }

            await Task.Delay(TimeSpan.FromSeconds(1), stoppingToken);
        }
    }

    private async Task ProcessExpiredMembersAsync(CancellationToken cancellationToken)
    {
        foreach (var expired in presence.ExpireDueMembers(LiveRoom.Now()))
        {
            var group = $"room:{expired.Room.Id}";
            await hub.Clients.Group(group).SendAsync("memberLeft", expired.Member.ConnectionId, cancellationToken);
            await hub.Clients.Client(expired.Member.ConnectionId).SendAsync("memberExpired", cancellationToken);
            if (expired.NewHost is not null)
                await hub.Clients.Group(group).SendAsync("memberUpdated", expired.NewHost, cancellationToken);
            await hub.Groups.RemoveFromGroupAsync(expired.Member.ConnectionId, group, cancellationToken);
        }
    }

    private async Task ProcessClosuresAsync(CancellationToken cancellationToken)
    {
        foreach (var closure in presence.PendingClosures)
        {
            try
            {
                using var scope = scopeFactory.CreateScope();
                var roomService = scope.ServiceProvider.GetRequiredService<IRoomService>();
                if (!await roomService.CloseOwnedPublicRoomAsync(closure.OwnerAccountId, closure.RoomId))
                    throw new InvalidOperationException($"Could not close public room {closure.RoomId}.");

                var group = $"room:{closure.RoomId}";
                await hub.Clients.Group(group).SendAsync("roomClosed", cancellationToken);
                foreach (var connectionId in closure.ConnectionIds)
                    await hub.Groups.RemoveFromGroupAsync(connectionId, group, cancellationToken);
                presence.CompleteClose(closure.RoomId);
            }
            catch (Exception exception) when (exception is not OperationCanceledException || !cancellationToken.IsCancellationRequested)
            {
                logger.LogError(exception, "Could not finish closing public room {RoomId}.", closure.RoomId);
            }
        }
    }
}
