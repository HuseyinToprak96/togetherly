using Microsoft.AspNetCore.SignalR;
using WatchTogether.Api.Hubs;
using WatchTogether.Application.Contracts;
using System.Collections.Concurrent;
using WatchTogether.Infrastructure.Persistence;

namespace WatchTogether.Api.Realtime;

public sealed class RoomLifecycleService(
    RoomPresence presence,
    IServiceScopeFactory scopeFactory,
    IHubContext<RoomHub> hub,
    ILogger<RoomLifecycleService> logger,
    YouTubeDurationPolicy youTubeDurationPolicy,
    Okey101MatchmakingService matchmaking,
    DailyOwnerReturnScheduler? dailyOwnerScheduler = null) : BackgroundService
{
    private readonly ConcurrentDictionary<Guid, TimeSpan> _durations = new();
    private readonly ConcurrentDictionary<Guid, byte> _unplayable = new();
    private readonly ConcurrentDictionary<Guid, long> _durationRetryAt = new();
    private readonly ConcurrentDictionary<Guid, IReadOnlyList<string>> _pendingCardClosures = new();
    private readonly ConcurrentDictionary<Guid, IReadOnlyList<string>> _pendingPairClosures = new();
    private long _nextCardRoomScan;
    private long _nextPairRoomScan;

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                await ProcessExpiredCardRoomsAsync(stoppingToken);
                await ProcessExpiredPairRoomsAsync(stoppingToken);
                await ProcessDailyOwnerGracePeriodsAsync(stoppingToken);
                await ProcessExpiredMembersAsync(stoppingToken);
                await ProcessExpiredPollsAsync(stoppingToken);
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

    public async Task ProcessExpiredPollsAsync(CancellationToken cancellationToken)
    {
        foreach (var room in presence.Rooms)
        {
            var closed = false;
            lock (room.Sync)
            {
                if (room.Poll is { } poll && LiveRoom.Now() >= poll.EndsAt + 15_000L)
                {
                    room.Poll = null;
                    closed = true;
                }
            }
            if (closed)
                await hub.Clients.Group($"room:{room.Id}")
                    .SendAsync("roomPollChanged", (RoomPollView?)null, cancellationToken);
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
                    expiredCinemaSeatMembers = room.IsDailyCardRoom ? [] : room.Members.Values
                        .Where(member => member.ExpiresAt is { } expiry && expiry <= now &&
                            room.CinemaSeats.ContainsKey(member.ConnectionId))
                        .Select(member => member.ConnectionId)
                        .ToArray();
                }
                var shiftedMembers = new List<LiveMember>();
                var expiredMembers = room.IsDailyCardRoom ? [] : presence.ExpireDueMembers(room, now, shiftedMembers);
                foreach (var expired in expiredMembers)
                {
                    await hub.Clients.Group($"room:{room.Id}").SendAsync("memberUpdated", expired, cancellationToken);
                    await hub.Clients.Client(expired.ConnectionId).SendAsync("voiceExpired", cancellationToken);
                }
                foreach (var shifted in shiftedMembers)
                    await hub.Clients.Group($"room:{room.Id}").SendAsync("memberUpdated", shifted, cancellationToken);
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

    private async Task ProcessDailyOwnerGracePeriodsAsync(CancellationToken cancellationToken)
    {
        using var scope = scopeFactory.CreateScope();
        var rooms = scope.ServiceProvider.GetRequiredService<IRoomService>();
        foreach (var room in presence.Rooms.Where(room => room.IsDailyCardRoom))
        {
            await room.ActivityChange.WaitAsync(cancellationToken);
            try
            {
                await RoomHub.TransferExpiredDailyOwnerAsync(room, rooms, hub.Clients, LiveRoom.Now(), logger);
            }
            finally { room.ActivityChange.Release(); }
        }
    }

    private async Task ProcessExpiredCardRoomsAsync(CancellationToken cancellationToken)
    {
        var now = LiveRoom.Now();
        using var scope = scopeFactory.CreateScope();
        var roomService = scope.ServiceProvider.GetRequiredService<IRoomService>();
        var dueIds = presence.Rooms
            .Where(room => room.CardKind is not null && !room.IsClosed && room.CardRoomExpiresAt <= now)
            .Select(room => room.Id).ToHashSet();
        if (now >= _nextCardRoomScan)
        {
            var database = scope.ServiceProvider.GetRequiredService<FirebaseRealtimeDatabase>();
            var extensions = scope.ServiceProvider.GetRequiredService<CardRoomTimeExtensions>();
            var records = await database.GetAsync<Dictionary<string, FirebaseRoomRecord>>("rooms", cancellationToken);
            foreach (var room in records?.Values ?? Enumerable.Empty<FirebaseRoomRecord>())
            {
                if (room.CardKind == RoomCardKind.Daily && !room.IsClosed && room.CardRoomExpiresAt > now &&
                    (room.DailyOwnerPresent || room.DailyOwnerReturnUntil is not null ||
                     room.OwnerAccountId is not null && RoomHub.IsInitialDailyOwnerGraceExpired(room.CreatedAt, now)) &&
                    room.OwnerAccountId is { } absentOwner)
                {
                    var dailyLive = presence.GetOrCreate(room.Id, room.IsPublic, room.YouTubeEnabled,
                        room.OwnerAccountId, room.IsOneToOne, room.MicrophoneSeats, room.SeatsRequired);
                    lock (dailyLive.Sync)
                    {
                        dailyLive.CardKind = RoomCardKind.Daily;
                        dailyLive.CardRoomExpiresAt = room.CardRoomExpiresAt;
                    }
                    await dailyLive.ActivityChange.WaitAsync(cancellationToken);
                    try
                    {
                        var current = await roomService.GetAsync(room.Id);
                        bool ownerPresent;
                        lock (dailyLive.Sync)
                            ownerPresent = dailyLive.Members.Values.Any(member =>
                                member.IsRoomOwner && member.AccountId == absentOwner);
                        if (current is { DailyOwnerPresent: false, DailyOwnerReturnUntil: null } &&
                            current.OwnerAccountId == absentOwner && current.CreatedAt is { } createdAt &&
                            !ownerPresent &&
                            await RoomHub.StartInitialDailyOwnerReturnAsync(
                                dailyLive, absentOwner, createdAt, roomService, now, logger))
                            current = await roomService.GetAsync(room.Id);
                        if (current is { DailyOwnerPresent: true, DailyOwnerReturnUntil: null } &&
                            current.OwnerAccountId == absentOwner && !ownerPresent)
                        {
                            long requestedUntil;
                            lock (dailyLive.Sync) requestedUntil = dailyLive.OwnerReconnectUntil ?? now + 30_000;
                            var until = await roomService.BeginDailyOwnerReturnAsync(room.Id, absentOwner, requestedUntil);
                            logger.LogInformation("Recovered daily room {RoomId} owner return window until {ReturnUntil}.", room.Id, until);
                            current = await roomService.GetAsync(room.Id);
                            bool deadlineChanged;
                            lock (dailyLive.Sync)
                            {
                                deadlineChanged = dailyLive.OwnerReconnectUntil != until;
                                dailyLive.CardKind = RoomCardKind.Daily;
                                dailyLive.CardRoomExpiresAt = current?.CardRoomExpiresAt;
                                dailyLive.OwnerAccountId = absentOwner;
                                dailyLive.DisconnectedOwner ??= new LiveMember("", "", false, false, false, absentOwner,
                                    IsRoomOwner: true, ExpiresAt: current?.CardRoomExpiresAt, SeatIndex: 0);
                                dailyLive.OwnerReconnectUntil = until;
                            }
                            if (deadlineChanged)
                            {
                                dailyOwnerScheduler?.Schedule(dailyLive, until);
                                await hub.Clients.Group($"room:{room.Id}").SendAsync("dailyOwnerReturnChanged", until, cancellationToken);
                            }
                        }
                        if (current?.DailyOwnerReturnUntil is { } currentUntil &&
                            current.OwnerAccountId == absentOwner && !ownerPresent)
                        {
                            bool deadlineChanged;
                            lock (dailyLive.Sync)
                            {
                                deadlineChanged = dailyLive.OwnerReconnectUntil != currentUntil;
                                dailyLive.CardKind = RoomCardKind.Daily;
                                dailyLive.CardRoomExpiresAt = current.CardRoomExpiresAt;
                                dailyLive.OwnerAccountId = absentOwner;
                                dailyLive.DisconnectedOwner ??= new LiveMember("", "", false, false, false, absentOwner,
                                    IsRoomOwner: true, ExpiresAt: current.CardRoomExpiresAt, SeatIndex: 0);
                                dailyLive.OwnerReconnectUntil = currentUntil;
                            }
                            if (deadlineChanged)
                            {
                                dailyOwnerScheduler?.Schedule(dailyLive, currentUntil);
                                await hub.Clients.Group($"room:{room.Id}").SendAsync("dailyOwnerReturnChanged", currentUntil, cancellationToken);
                            }
                            if (currentUntil <= now)
                                await RoomHub.TransferExpiredDailyOwnerAsync(dailyLive, roomService, hub.Clients, now, logger);
                        }
                    }
                    finally { dailyLive.ActivityChange.Release(); }
                }
                if (room.PendingCardTimeExtension is not { } operation) continue;
                var live = presence.ForRoom(room.Id);
                if (live is not null) await live.ActivityChange.WaitAsync(cancellationToken);
                try
                {
                    var result = await extensions.ResumeAsync(room.Id, operation);
                    if (result is null || live is null || result.Refunded) continue;
                    LiveMember? owner = null;
                    lock (live.Sync)
                    {
                        live.CardRoomExpiresAt = result.ExpiresAt;
                        var current = live.Members.Values.FirstOrDefault(member => member.IsRoomOwner);
                        if (current is not null)
                        {
                            owner = current with { ExpiresAt = result.ExpiresAt, ExtensionsUsedToday = result.UsageCount };
                            live.Members[owner.ConnectionId] = owner;
                        }
                    }
                    await hub.Clients.Group($"room:{room.Id}").SendAsync("cardRoomExpiryChanged", result.ExpiresAt, cancellationToken);
                    if (owner is not null)
                        await hub.Clients.Group($"room:{room.Id}").SendAsync("memberUpdated", owner, cancellationToken);
                    logger.LogInformation("Recovered card room {RoomId} extension {OperationId}.", room.Id, operation.Id);
                }
                catch (RoomUsageLimitException exception)
                {
                    logger.LogWarning(exception, "Card room {RoomId} extension {OperationId} was rejected.", room.Id, operation.Id);
                }
                finally { live?.ActivityChange.Release(); }
            }
            foreach (var id in await roomService.GetExpiredCardRoomIdsAsync(now)) dueIds.Add(id);
            _nextCardRoomScan = now + 30_000;
        }
        foreach (var id in dueIds)
        {
            var live = presence.ForRoom(id);
            if (live is not null) await live.ActivityChange.WaitAsync(cancellationToken);
            try
            {
                if (!await roomService.CloseExpiredCardRoomAsync(id, now)) continue;
                if (live is not null && presence.BeginAdminClose(live))
                    _pendingCardClosures[id] = presence.FinishAdminClose(live);
                logger.LogInformation("Expired card room {RoomId} closed.", id);
            }
            finally { live?.ActivityChange.Release(); }
        }
        foreach (var closure in _pendingCardClosures)
        {
            var group = $"room:{closure.Key}";
            await hub.Clients.Group(group).SendAsync("roomClosed", cancellationToken);
            foreach (var connectionId in closure.Value)
                await hub.Groups.RemoveFromGroupAsync(connectionId, group, cancellationToken);
            _pendingCardClosures.TryRemove(closure.Key, out _);
        }
    }

    private async Task ProcessExpiredPairRoomsAsync(CancellationToken cancellationToken)
    {
        var now = LiveRoom.Now();
        using var scope = scopeFactory.CreateScope();
        var roomService = scope.ServiceProvider.GetRequiredService<IRoomService>();
        var dueIds = presence.Rooms
            .Where(room => room.IsOneToOne && !room.IsClosed && room.PairRoomExpiresAt <= now)
            .Select(room => room.Id).ToHashSet();
        if (now >= _nextPairRoomScan)
        {
            var database = scope.ServiceProvider.GetRequiredService<FirebaseRealtimeDatabase>();
            var records = await database.GetAsync<Dictionary<string, FirebaseRoomRecord>>("rooms", cancellationToken);
            foreach (var stored in records?.Values ?? Enumerable.Empty<FirebaseRoomRecord>())
            {
                if (!stored.IsOneToOne || stored.IsClosed) continue;
                var live = presence.ForRoom(stored.Id);
                if (live is not null) await live.ActivityChange.WaitAsync(cancellationToken);
                try
                {
                    if (stored.PendingPairRoomExtension is { } operation &&
                        operation.CreatedAt <= now - 10_000)
                    {
                        try
                        {
                            var result = await scope.ServiceProvider.GetRequiredService<PairRoomTimeExtensions>()
                                .ResumeAsync(operation);
                            if (result.Price > 0)
                            {
                                await hub.Clients.Group(RoomHub.AccountGroup(operation.AccountId)).SendAsync(
                                    "walletBalanceChanged",
                                    await scope.ServiceProvider.GetRequiredService<GoldWalletService>()
                                        .GetBalanceAsync(operation.AccountId), cancellationToken);
                            }
                        }
                        catch (GoldWalletInsufficientFundsException exception)
                        {
                            logger.LogWarning(exception, "Pair room {RoomId} extension {OperationId} was rejected.", stored.Id, operation.Id);
                        }
                        catch (Exception exception) when (exception is not OperationCanceledException || !cancellationToken.IsCancellationRequested)
                        {
                            logger.LogError(exception, "Could not recover pair room {RoomId} extension {OperationId}.", stored.Id, operation.Id);
                        }
                    }

                    var current = await database.GetAsync<FirebaseRoomRecord>($"rooms/{stored.Id:N}", cancellationToken);
                    if (current is null || current.IsClosed) continue;
                    if (live is not null)
                    {
                        var expiryChanged = false;
                        lock (live.Sync)
                        {
                            if (!live.IsClosed && live.PairRoomExpiresAt != current.PairRoomExpiresAt)
                            {
                                live.PairRoomExpiresAt = current.PairRoomExpiresAt;
                                expiryChanged = true;
                            }
                        }
                        if (expiryChanged)
                            await hub.Clients.Group($"room:{stored.Id}")
                                .SendAsync("pairRoomExpiryChanged", current.PairRoomExpiresAt, cancellationToken);
                    }
                    if (current.PairRoomExpiresAt is { } expiry && expiry <= now) dueIds.Add(stored.Id);
                }
                finally { live?.ActivityChange.Release(); }
            }
            _nextPairRoomScan = now + 10_000;
        }

        foreach (var id in dueIds)
        {
            var live = presence.ForRoom(id);
            if (live is not null) await live.ActivityChange.WaitAsync(cancellationToken);
            try
            {
                if (!await roomService.CloseExpiredPairRoomAsync(id, now))
                {
                    var current = await scope.ServiceProvider.GetRequiredService<FirebaseRealtimeDatabase>()
                        .GetAsync<FirebaseRoomRecord>($"rooms/{id:N}", cancellationToken);
                    if (live is not null && current is { IsClosed: false } &&
                        live.PairRoomExpiresAt != current.PairRoomExpiresAt)
                    {
                        lock (live.Sync) live.PairRoomExpiresAt = current.PairRoomExpiresAt;
                        await hub.Clients.Group($"room:{id}")
                            .SendAsync("pairRoomExpiryChanged", current.PairRoomExpiresAt, cancellationToken);
                    }
                    continue;
                }
                if (live is not null && presence.BeginAdminClose(live))
                    _pendingPairClosures[id] = presence.FinishAdminClose(live);
                logger.LogInformation("Expired pair room {RoomId} closed.", id);
            }
            finally { live?.ActivityChange.Release(); }
        }
        foreach (var closure in _pendingPairClosures)
        {
            var group = $"room:{closure.Key}";
            await hub.Clients.Group(group).SendAsync("roomClosed", cancellationToken);
            foreach (var connectionId in closure.Value)
                await hub.Groups.RemoveFromGroupAsync(connectionId, group, cancellationToken);
            _pendingPairClosures.TryRemove(closure.Key, out _);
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
