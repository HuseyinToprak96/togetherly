using System.Collections.Concurrent;
using Microsoft.AspNetCore.SignalR;
using WatchTogether.Api.Hubs;
using WatchTogether.Application.Contracts;

namespace WatchTogether.Api.Realtime;

public sealed class DailyOwnerReturnScheduler(
    IServiceScopeFactory scopes,
    IHubContext<RoomHub> hub,
    IHostApplicationLifetime lifetime,
    ILogger<DailyOwnerReturnScheduler> logger)
{
    private readonly ConcurrentDictionary<Guid, long> _deadlines = new();

    public void Schedule(LiveRoom room, long deadline)
    {
        while (true)
        {
            if (_deadlines.TryGetValue(room.Id, out var current))
            {
                if (current == deadline) return;
                if (!_deadlines.TryUpdate(room.Id, deadline, current)) continue;
            }
            else if (!_deadlines.TryAdd(room.Id, deadline)) continue;
            _ = TransferAtDeadlineAsync(room, deadline);
            return;
        }
    }

    private async Task TransferAtDeadlineAsync(LiveRoom room, long deadline)
    {
        var cancellationToken = lifetime.ApplicationStopping;
        try
        {
            while (true)
            {
                var remaining = deadline - LiveRoom.Now();
                if (remaining <= 0) break;
                await Task.Delay(TimeSpan.FromMilliseconds(Math.Min(remaining, 30_000)), cancellationToken);
            }
            if (!_deadlines.TryGetValue(room.Id, out var current) || current != deadline) return;
            await room.ActivityChange.WaitAsync(cancellationToken);
            try
            {
                lock (room.Sync)
                    if (room.OwnerReconnectUntil != deadline) return;
                using var scope = scopes.CreateScope();
                var rooms = scope.ServiceProvider.GetRequiredService<IRoomService>();
                await RoomHub.TransferExpiredDailyOwnerAsync(room, rooms, hub.Clients, LiveRoom.Now(), logger);
            }
            finally { room.ActivityChange.Release(); }
        }
        catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested) { }
        catch (Exception exception)
        {
            logger.LogError(exception, "Could not transfer daily room {RoomId} owner at deadline; lifecycle recovery will retry.", room.Id);
        }
        finally
        {
            ((ICollection<KeyValuePair<Guid, long>>)_deadlines).Remove(new(room.Id, deadline));
        }
    }
}
