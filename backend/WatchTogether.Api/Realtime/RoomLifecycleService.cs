using Microsoft.AspNetCore.SignalR;
using WatchTogether.Api.Hubs;
using WatchTogether.Application.Contracts;
using System.Collections.Concurrent;

namespace WatchTogether.Api.Realtime;

public sealed class RoomLifecycleService(
    RoomPresence presence,
    IServiceScopeFactory scopeFactory,
    IHubContext<RoomHub> hub,
    ILogger<RoomLifecycleService> logger,
    YouTubeDurationPolicy youTubeDurationPolicy,
    Okey101MatchmakingService matchmaking) : BackgroundService
{
    private readonly ConcurrentDictionary<Guid, TimeSpan> _durations = new();
    private readonly ConcurrentDictionary<Guid, byte> _unplayable = new();
    private readonly ConcurrentDictionary<Guid, long> _durationRetryAt = new();

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                await ProcessExpiredMembersAsync(stoppingToken);
                await ProcessEmptyMusicRoomsAsync(stoppingToken);
                await ProcessClosuresAsync(stoppingToken);
                var flagsRemoved = false;
                foreach (var flag in matchmaking.GetFlags())
                    flagsRemoved |= presence.RemoveUnavailableOkey101Flag(flag, matchmaking);
                if (flagsRemoved) await hub.Clients.All.SendAsync("okey101FlagsChanged", stoppingToken);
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

    public async Task ProcessEmptyMusicRoomsAsync(CancellationToken cancellationToken)
    {
        using var scope = scopeFactory.CreateScope();
        var roomService = scope.ServiceProvider.GetRequiredService<IRoomService>();

        foreach (var room in presence.Rooms.Where(room => room.ListenerOnly))
        {
            QueueItemDto? current;
            PlaybackState playback;
            lock (room.Sync)
            {
                if (room.IsClosed || room.Members.Count > 0) continue;
                playback = room.Playback;
                current = room.CurrentItem;
            }

            if (playback.ItemId is null)
            {
                await StartNextMusicItemAsync(room, roomService, cancellationToken);
                continue;
            }

            if (current?.Id != playback.ItemId)
                current = (await roomService.GetQueueAsync(room.Id)).FirstOrDefault(item => item.Id == playback.ItemId);
            if (current is null) continue;
            var duration = await GetAllowedDurationAsync(current, cancellationToken);
            if (duration is null) continue;

            var now = LiveRoom.Now();
            if (!playback.Playing)
            {
                playback = new PlaybackState(playback.ItemId, true, playback.Position, now);
                lock (room.Sync)
                {
                    if (room.IsClosed || room.Members.Count > 0 || room.Playback.ItemId != playback.ItemId) continue;
                    room.Playback = playback;
                }
                await hub.Clients.Group($"room:{room.Id}").SendAsync("playback", playback, cancellationToken);
            }

            var position = playback.Position + Math.Max(0, now - playback.UpdatedAt) / 1000d;
            if (position >= duration.Value.TotalSeconds)
                await AdvanceEmptyMusicRoomAsync(room, roomService, playback.ItemId!.Value, cancellationToken);
        }
    }

    private async Task StartNextMusicItemAsync(LiveRoom room, IRoomService roomService, CancellationToken cancellationToken)
    {
        await room.ActivityChange.WaitAsync(cancellationToken);
        try
        {
            await room.QueueChange.WaitAsync(cancellationToken);
            try
            {
                lock (room.Sync)
                    if (room.IsClosed || room.Members.Count > 0 || room.Playback.ItemId is not null) return;

                var queue = await roomService.GetQueueAsync(room.Id);
                var next = await FirstPlayableMusicItemAsync(queue.Where(item => !item.Played), cancellationToken);
                if (next is null) return;

                lock (room.Sync)
                {
                    if (room.IsClosed || room.Members.Count > 0 || room.Playback.ItemId is not null) return;
                    room.CurrentItem = next;
                    room.Playback = new PlaybackState(next.Id, true, 0, LiveRoom.Now());
                }
                await hub.Clients.Group($"room:{room.Id}").SendAsync("currentItem", next, cancellationToken);
                await hub.Clients.Group($"room:{room.Id}").SendAsync("playback", room.Playback, cancellationToken);
            }
            finally { room.QueueChange.Release(); }
        }
        finally { room.ActivityChange.Release(); }
    }

    private async Task AdvanceEmptyMusicRoomAsync(
        LiveRoom room, IRoomService roomService, Guid currentItemId, CancellationToken cancellationToken)
    {
        await room.ActivityChange.WaitAsync(cancellationToken);
        try
        {
            await room.QueueChange.WaitAsync(cancellationToken);
            try
            {
                lock (room.Sync)
                    if (room.IsClosed || room.Members.Count > 0 || room.Playback.ItemId != currentItemId) return;

                var queue = await roomService.GetQueueAsync(room.Id);
                var current = queue.FirstOrDefault(item => item.Id == currentItemId);
                var next = current is null ? null : await FirstPlayableMusicItemAsync(
                    queue.Where(item => !item.Played && item.Position > current.Position), cancellationToken);

                if (!await roomService.RemoveQueueAsync(room.Id, currentItemId))
                {
                    logger.LogWarning("Could not remove finished music item {ItemId} from empty room {RoomId}.", currentItemId, room.Id);
                    return;
                }
                _durations.TryRemove(currentItemId, out _);
                _unplayable.TryRemove(currentItemId, out _);
                _durationRetryAt.TryRemove(currentItemId, out _);
                lock (room.Sync)
                {
                    if (room.IsClosed || room.Members.Count > 0 || room.Playback.ItemId != currentItemId) return;
                    room.CurrentItem = next;
                    room.Playback = next is null
                        ? new PlaybackState(null, false, 0, LiveRoom.Now())
                        : new PlaybackState(next.Id, true, 0, LiveRoom.Now());
                }
                await hub.Clients.Group($"room:{room.Id}").SendAsync("queue", await roomService.GetQueueAsync(room.Id), cancellationToken);
                await hub.Clients.Group($"room:{room.Id}").SendAsync("currentItem", next, cancellationToken);
                await hub.Clients.Group($"room:{room.Id}").SendAsync("playback", room.Playback, cancellationToken);
            }
            finally { room.QueueChange.Release(); }
        }
        finally { room.ActivityChange.Release(); }
    }

    private async Task<QueueItemDto?> FirstPlayableMusicItemAsync(
        IEnumerable<QueueItemDto> candidates, CancellationToken cancellationToken)
    {
        foreach (var item in candidates)
            if (await GetAllowedDurationAsync(item, cancellationToken) is not null)
                return item;
        return null;
    }

    private async Task<TimeSpan?> GetAllowedDurationAsync(QueueItemDto item, CancellationToken cancellationToken)
    {
        if (_durations.TryGetValue(item.Id, out var cached)) return cached;
        if (_unplayable.ContainsKey(item.Id)) return null;
        var now = LiveRoom.Now();
        if (_durationRetryAt.TryGetValue(item.Id, out var retryAt) && retryAt > now) return null;
        try
        {
            var duration = await youTubeDurationPolicy.GetAllowedDurationAsync(item.Url, cancellationToken);
            _durationRetryAt.TryRemove(item.Id, out _);
            if (duration is { } knownDuration) _durations[item.Id] = knownDuration;
            else _unplayable[item.Id] = 0;
            return duration;
        }
        catch (HubException exception)
        {
            _durationRetryAt[item.Id] = now + 30_000;
            logger.LogWarning(exception, "Could not read duration for music item {ItemId}; will retry.", item.Id);
            return null;
        }
    }

    private async Task ProcessExpiredMembersAsync(CancellationToken cancellationToken)
    {
        foreach (var room in presence.Rooms)
        {
            await room.ActivityChange.WaitAsync(cancellationToken);
            try
            {
                var now = LiveRoom.Now();
                string[] expiredCinemaSeatMembers;
                lock (room.Sync)
                {
                    expiredCinemaSeatMembers = room.Members.Values
                        .Where(member => member.ExpiresAt is { } expiry && expiry <= now &&
                            room.CinemaSeats.ContainsKey(member.ConnectionId))
                        .Select(member => member.ConnectionId)
                        .ToArray();
                }
                var expiredMembers = presence.ExpireDueMembers(room, now);
                foreach (var expired in expiredMembers)
                {
                    await hub.Clients.Group($"room:{room.Id}").SendAsync("memberUpdated", expired, cancellationToken);
                    await hub.Clients.Client(expired.ConnectionId).SendAsync("voiceExpired", cancellationToken);
                }
                if (expiredCinemaSeatMembers.Length > 0)
                {
                    IReadOnlyDictionary<string, int> cinemaSeats;
                    lock (room.Sync) cinemaSeats = new Dictionary<string, int>(room.CinemaSeats);
                    await hub.Clients.Group($"room:{room.Id}").SendAsync("cinemaSeatsChanged", cinemaSeats, cancellationToken);
                }
                bool tabooChanged;
                lock (room.Sync)
                    tabooChanged = room.ActiveGame == "taboo" && room.TabooGame?.AdvanceIfExpired(LiveRoom.Now()) == true;
                if (tabooChanged || expiredMembers.Count > 0)
                    await RoomHub.BroadcastTabooAsync(room, hub.Clients, cancellationToken);
            }
            finally { room.ActivityChange.Release(); }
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
