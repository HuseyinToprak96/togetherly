using System.Collections.Concurrent;
using System.Text.Json.Serialization;
using System.Text.RegularExpressions;
using WatchTogether.Application.Contracts;

namespace WatchTogether.Api.Realtime;

public sealed record LiveMember(
    string ConnectionId,
    string DisplayName,
    bool Mic,
    bool Cam,
    bool IsHost,
    Guid? AccountId = null,
    bool CanInvite = false,
    bool CanKick = false,
    bool IsRoomOwner = false,
    string? FriendCode = null,
    long? ExpiresAt = null,
    int ExtensionsUsedToday = 0,
    string? AvatarId = null,
    bool IsGuest = false,
    string? About = null,
    int? SeatIndex = null,
    long? SeatCooldownUntil = null,
    bool CanUseCamera = false,
    bool SeatBlocked = false,
    bool InTabooVoice = false,
    bool IsMuted = false,
    bool CanUseMicrophone = false,
    bool IsHiddenFromListeners = false,
    bool IsAdminMonitor = false,
    long? CommunityRestrictedUntil = null,
    bool IsRoomReportedByOwner = false,
    bool IsAdministrator = false)
{
    [JsonIgnore]
    public Guid TaskSessionId { get; init; } = Guid.NewGuid();
    [JsonIgnore]
    public long TaskJoinedAt { get; init; } = LiveRoom.Now();
    [JsonIgnore]
    public Dictionary<(Guid SenderId, Guid OperationId), RoomGiftEffect> GoldTipEffects { get; init; } = new();
    public RoomGiftEffect? LastGift { get; init; }
}
public sealed record RoomGiftEffect(string Id, string TargetConnectionId, string GiftId, long Revision);
public sealed record PlaybackState(Guid? ItemId, bool Playing, double Position, long UpdatedAt);
public sealed record RoomGameCheckpoint(
    string ActiveGame, BackgammonSnapshot? Backgammon, MemoryMatchCheckpoint? MemoryMatch,
    TournamentCheckpoint? Tournament = null);
public sealed record ChatMessage(
    string Id, string ConnectionId, string DisplayName, string Text, long SentAt, bool System = false, string? AvatarId = null,
    string? ReplyToMessageId = null, string? ReplyToDisplayName = null, string? ReplyToText = null, bool IsDeleted = false,
    Dictionary<string, string>? Reactions = null, Guid? AccountId = null);
public sealed record PendingRoomReply(ChatMessage Message, long DueAt);
public sealed record TruthOrDareBottleView(string TargetConnectionId, long SpinId);
public sealed record ScreenShareState(string ConnectionId, Guid ShareId);
public sealed record RoomBot(string Id, string DisplayName, string AvatarId);

public sealed class LiveRoom(Guid id, bool isPublic, bool canUseYouTube, Guid? ownerAccountId, bool isOneToOne, int microphoneSeats = 10, bool seatsRequired = true, bool isAdminControlRoom = false)
{
    public const long VoiceDurationMilliseconds = 500_000L;
    public static bool IsListenerOnlyRoom(Guid roomId) => roomId == Guid.Parse("c0000000-0000-0000-0000-000000000003");
    public Guid Id { get; } = id;
    public bool IsAdminControlRoom { get; } = isAdminControlRoom;
    public bool IsPublic { get; } = isPublic;
    public bool IsGroupRoom => IsPublic && (OwnerAccountId is not null || CardKind == RoomCardKind.Daily);
    public bool IsPrivateGroupRoom => !IsPublic && !IsOneToOne && OwnerAccountId is not null;
    public RoomCardKind? CardKind { get; set; }
    public long? CardRoomExpiresAt { get; set; }
    public long? PairRoomExpiresAt { get; set; }
    public bool IsDailyCardRoom => CardKind == RoomCardKind.Daily;
    public bool CanUseYouTube { get; set; } = canUseYouTube;
    public bool RoomYouTubeEnabled { get; set; } = canUseYouTube;
    public bool AdminBackgroundEnabled { get; set; }
    public bool CinemaMode { get; set; }
    public bool KaraokeMode { get; set; }
    public string? KaraokeSingerConnectionId { get; set; }
    public bool MicrophoneLocked { get; set; }
    public bool CameraLocked { get; set; }
    public string? ActiveGame { get; set; }
    public HashSet<string> TestGameIds { get; } = new(StringComparer.Ordinal);
    public List<Guid> PublicGameParticipants { get; } = [];
    public long? PistiStartAt { get; set; }
    public Backgammon? Backgammon { get; set; }
    public MemoryMatch? MemoryMatch { get; set; }
    public string? GroupTwoPlayerMode { get; set; }
    public RoomTournament? Tournament { get; set; }
    public Dictionary<string, Guid> TournamentWatches { get; } = new();
    public bool TournamentCheckpointPending { get; set; }
    public RoomPairGameView? RoomPairGame { get; set; }
    public TruthOrDareBottleView? TruthOrDareBottle { get; set; }
    public bool TruthOrDareGameOpen { get; set; }
    public Okey101Match? Okey101 { get; set; }
    public TabooGame? TabooGame { get; set; }
    public PrivateTeamGame? TeamGame { get; set; }
    internal ColorTurnGame? ColorTurn { get; set; }
    public Guid? GameAnalyticsMatchId { get; set; }
    public string? GameAnalyticsGame { get; set; }
    public Dictionary<string, int> TabooSelections { get; } = new();
    public HashSet<Guid> TabooBlockedAccounts { get; } = new();
    public Guid? OwnerAccountId { get; set; } = ownerAccountId;
    public bool IsOneToOne { get; } = isOneToOne;
    public string Name { get; set; } = "";
    public string JoinCode { get; set; } = "";
    public bool HasVoiceLimit => !IsOneToOne;
    public bool ListenerOnly => IsPublic && OwnerAccountId is null && IsListenerOnlyRoom(Id);
    public bool UsesVoiceSeats => IsPublic && SeatsRequired;
    public int MicrophoneSeats { get; set; } = microphoneSeats;
    public int? MicrophoneSeatsBeforeCinema { get; set; }
    public bool SeatsRequired { get; set; } = seatsRequired;
    public bool OwnerInitialSeatPending { get; set; } = isPublic && ownerAccountId is not null;
    public int CinemaSeatCount { get; set; } = isOneToOne ? 2 : 20;
    public object Sync { get; } = new();
    public bool IsTestGameEnabled(string? game)
    {
        lock (Sync) return game is not null && TestGameIds.Contains(game);
    }

    public SemaphoreSlim ActivityChange { get; } = new(1, 1);
    public SemaphoreSlim QueueChange { get; } = new(1, 1);
    public Dictionary<string, LiveMember> Members { get; } = new();
    private long _giftRevision;
    public RoomGiftEffect? SetMemberGift(string connectionId, Guid accountId, string giftId,
        (Guid SenderId, Guid OperationId)? operation = null)
    {
        lock (Sync)
        {
            if (IsClosed || !Members.TryGetValue(connectionId, out var member) || member.AccountId != accountId)
                return null;
            if (operation is { } key && member.GoldTipEffects.TryGetValue(key, out var existing))
                return existing;
            var gift = new RoomGiftEffect(Guid.NewGuid().ToString("N"), connectionId, giftId, ++_giftRevision);
            if (operation is { } operationKey) member.GoldTipEffects[operationKey] = gift;
            Members[connectionId] = member with { LastGift = gift };
            return gift;
        }
    }
    public Dictionary<string, int> CinemaSeats { get; } = new();
    public HashSet<Guid> MicrophoneLockExceptions { get; } = new();
    public RoomBot[] Bots { get; set; } = [];
    public RoomBot[] BotSpeakers { get; set; } = [];
    private int _nextGreetingBot;
    public Dictionary<string, long> GameStateSentAt { get; } = new();
    public List<ChatMessage> Chat { get; } = new();
    public RoomPoll? Poll { get; set; }
    public List<PendingRoomReply> PendingReplies { get; } = [];
    public Dictionary<Guid, long> SeatCooldowns { get; } = new();
    public PlaybackState Playback { get; set; } = new(null, false, 0, Now());
    public QueueItemDto? CurrentItem { get; set; }
    public bool IsClosed { get; set; }
    public bool IsLocked { get; set; }
    public ScreenShareState? ScreenShare { get; set; }
    public LiveMember? DisconnectedOwner { get; set; }
    public long? OwnerReconnectUntil { get; set; }
    public bool OwnerTimeExpired { get; set; }
    public long? BotOwnerExpiresAt { get; set; }
    public Dictionary<Guid, (long ExpiresAt, long ReconnectUntil, int? SeatIndex, bool InTabooVoice)> DisconnectedVoice { get; } = new();

    public static long Now() => DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();

    public bool IsInVoice(LiveMember member, long now) =>
        !ListenerOnly && (IsOneToOne ||
        (UsesVoiceSeats
            ? (member.SeatIndex is not null || member.InTabooVoice && ActiveGame == "taboo" ||
               CanUseYouTube && CinemaMode && CinemaSeats.ContainsKey(member.ConnectionId)) &&
              (member.ExpiresAt is null || member.ExpiresAt > now)
            : member.ExpiresAt is { } expiry && expiry > now));

    // Called with Sync held when an administrator forcibly disables YouTube.
    public (LiveMember[] Members, bool SeatCountChanged) RestoreCinemaSeats()
    {
        if (!CinemaMode) return ([], false);
        var oldCount = MicrophoneSeats;
        var changed = new List<LiveMember>();
        if (UsesVoiceSeats)
        {
            var now = Now();
            var reserved = DisconnectedVoice.Values
                .Where(saved => saved.ReconnectUntil > now && saved.ExpiresAt > now && !saved.InTabooVoice && saved.SeatIndex is not null)
                .Select(saved => saved.SeatIndex!.Value).ToHashSet();
            var ownerConnected = OwnerAccountId is { } ownerId && Members.Values.Any(member => member.AccountId == ownerId);
            if (!ownerConnected && OwnerInitialSeatPending) reserved.Add(0);
            if (!ownerConnected && OwnerReconnectUntil > now && DisconnectedOwner?.SeatIndex is { } ownerSeat) reserved.Add(ownerSeat);
            var cinemaIds = CinemaSeats.Keys.ToHashSet(StringComparer.Ordinal);
            var participants = Members.Values.Where(member => cinemaIds.Contains(member.ConnectionId) || member.SeatIndex is not null)
                .OrderBy(member => member.IsRoomOwner ? 0 : 1)
                .ThenBy(member => member.SeatIndex ?? CinemaSeats.GetValueOrDefault(member.ConnectionId, int.MaxValue))
                .ToArray();
            var available = new Queue<int>(Enumerable.Range(0, 20).Where(seat => !reserved.Contains(seat)));
            foreach (var member in participants)
            {
                var updated = available.Count > 0
                    ? member with { SeatIndex = available.Dequeue(), SeatCooldownUntil = null }
                    : member with { SeatIndex = null, Mic = false, Cam = false, ExpiresAt = null };
                Members[member.ConnectionId] = updated;
                changed.Add(updated);
            }
            if (participants.Length > 0)
            {
                var used = reserved.Where(seat => seat is >= 0 and < 20)
                    .Concat(changed.Where(member => member.SeatIndex is not null).Select(member => member.SeatIndex!.Value));
                MicrophoneSeats = Math.Max(MicrophoneSeatsBeforeCinema ?? 1, Math.Max(1, used.DefaultIfEmpty(-1).Max() + 1));
                if (changed.Any(member => member.IsRoomOwner && member.SeatIndex is not null)) OwnerInitialSeatPending = false;
            }
        }
        CinemaSeats.Clear();
        CinemaMode = false;
        MicrophoneSeatsBeforeCinema = null;
        return (changed.ToArray(), MicrophoneSeats != oldCount);
    }

    public LiveMember[] RestoreTabooVoiceSeats()
    {
        var changed = new List<LiveMember>();
        var reserved = new HashSet<int>();
        if (DisconnectedOwner is { SeatIndex: { } ownerSeat } && OwnerReconnectUntil > Now())
            reserved.Add(ownerSeat);

        int? FreeSeat() => Enumerable.Range(0, MicrophoneSeats)
            .Cast<int?>().FirstOrDefault(index => !reserved.Contains(index!.Value) && Members.Values.All(other => other.SeatIndex != index));

        void MakeOwnerSeatAvailable()
        {
            if (FreeSeat() is not null) return;
            var displaced = Members.Values.Where(member => member.SeatIndex is not null && !member.IsRoomOwner)
                .OrderByDescending(member => member.SeatIndex).FirstOrDefault();
            if (displaced is null) return;
            var updated = displaced with { SeatIndex = null, Mic = false, ExpiresAt = null };
            Members[updated.ConnectionId] = updated;
            changed.Add(updated);
        }

        var owner = Members.Values.FirstOrDefault(member => member.InTabooVoice && member.IsRoomOwner);
        if (owner is not null)
        {
            MakeOwnerSeatAvailable();
            var seat = FreeSeat() ?? throw new InvalidOperationException("Kurucu için koltuk ayrılamadı.");
            var updated = owner with { InTabooVoice = false, SeatIndex = seat };
            Members[owner.ConnectionId] = updated;
            changed.Add(updated);
        }
        if (OwnerAccountId is { } ownerId && DisconnectedVoice.TryGetValue(ownerId, out var savedOwner) && savedOwner.InTabooVoice)
        {
            MakeOwnerSeatAvailable();
            var seat = FreeSeat() ?? throw new InvalidOperationException("Kurucu için koltuk ayrılamadı.");
            reserved.Add(seat);
            DisconnectedVoice[ownerId] = (savedOwner.ExpiresAt, savedOwner.ReconnectUntil, seat, false);
            if (DisconnectedOwner is { } disconnectedOwner)
                DisconnectedOwner = disconnectedOwner with { SeatIndex = seat, InTabooVoice = false };
        }
        foreach (var member in Members.Values.Where(member => member.InTabooVoice).ToArray())
        {
            var seat = FreeSeat();
            var updated = seat is not null
                ? member with { InTabooVoice = false, SeatIndex = seat }
                : member with { InTabooVoice = false, Mic = false, ExpiresAt = null };
            Members[member.ConnectionId] = updated;
            changed.Add(updated);
        }
        foreach (var (accountId, saved) in DisconnectedVoice.Where(pair => pair.Value.InTabooVoice).ToArray())
        {
            var seat = FreeSeat();
            if (seat is null) DisconnectedVoice.Remove(accountId);
            else
            {
                reserved.Add(seat.Value);
                DisconnectedVoice[accountId] = (saved.ExpiresAt, saved.ReconnectUntil, seat, false);
            }
        }
        return changed.ToArray();
    }

    public bool RemoveTabooPlayer(string connectionId, long now)
    {
        var removed = TabooSelections.Remove(connectionId);
        return (TabooGame?.RemovePlayer(connectionId, now) ?? false) || removed;
    }

    public long NewVoiceExpiry(LiveMember member, long now) =>
        (IsDailyCardRoom || CardKind == RoomCardKind.Unlimited && member.IsRoomOwner) && CardRoomExpiresAt is { } deadline ? deadline :
        now + (IsPublic && member.IsRoomOwner ? CardKind == RoomCardKind.Unlimited ? 2_000_000L : 4_000_000L : VoiceDurationMilliseconds);

    public LiveMember[] CompactVoiceSeats()
    {
        if (!UsesVoiceSeats || Id == MeetingPoint.RoomId) return [];
        var changed = new List<LiveMember>();
        var seated = Members.Values.Where(member => member.SeatIndex is not null)
            .OrderBy(member => member.SeatIndex).ToArray();
        var reserved = new HashSet<int>();
        if (OwnerInitialSeatPending && OwnerAccountId is not null &&
            !Members.Values.Any(member => member.AccountId == OwnerAccountId && member.SeatIndex is not null))
            reserved.Add(0);
        if (DisconnectedOwner is { SeatIndex: { } disconnectedSeat } &&
            OwnerReconnectUntil > Now())
            reserved.Add(disconnectedSeat);
        var index = 0;
        foreach (var member in seated)
        {
            while (reserved.Contains(index)) index++;
            if (member.SeatIndex != index)
            {
                var updated = member with { SeatIndex = index };
                Members[updated.ConnectionId] = updated;
                changed.Add(updated);
            }
            index++;
        }
        return changed.ToArray();
    }

    public double CurrentPosition()
    {
        var p = Playback;
        return p.Playing ? p.Position + (Now() - p.UpdatedAt) / 1000d : p.Position;
    }

    public void AddChat(ChatMessage message)
    {
        Chat.Add(message);
        if (Chat.Count > 100) Chat.RemoveRange(0, Chat.Count - 100);
    }

    public ChatMessage? ReplyToGreeting(string text)
    {
        if (Bots.Length == 0) return null;
        const string boundary = @"[\p{L}\p{N}]";
        var selam = Regex.IsMatch(text, $@"(?<!{boundary})selam(?:ünaleyküm|unaleykum)?(?!{boundary})", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);
        var merhaba = Regex.IsMatch(text, $@"(?<!{boundary})merhaba(?!{boundary})", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);
        if (!selam && !merhaba) return null;
        var bot = Bots[_nextGreetingBot % Bots.Length];
        _nextGreetingBot = (_nextGreetingBot + 1) % Bots.Length;
        return new ChatMessage(Guid.NewGuid().ToString("N"), bot.Id, bot.DisplayName,
            selam ? "Aleykümselam" : "Merhaba", Now(), AvatarId: bot.AvatarId);
    }
}

/// <summary>In-memory live state (who is online, playback position, recent chat). Queue lives in the database.</summary>
public sealed class RoomPresence
{
    private readonly ConcurrentDictionary<Guid, LiveRoom> _rooms = new();
    private readonly ConcurrentDictionary<string, Guid> _connections = new();
    private readonly ConcurrentDictionary<Guid, RoomClosure> _pendingClosures = new();
    private readonly ConcurrentQueue<(Guid AccountId, DailyTaskEvent Event)> _dailyTaskEvents = new();
    private readonly ConcurrentDictionary<(Guid RoomId, Guid AccountId), (string Game, long ExpiresAt)> _flagTaskJoins = new();
    public SemaphoreSlim AdminRoomChange { get; } = new(1, 1);

    public void TrackTaskFlagJoin(Guid roomId, Guid accountId, string game, long expiresAt) =>
        _flagTaskJoins[(roomId, accountId)] = (game, expiresAt);

    public void PruneTaskFlagJoins(long now)
    {
        foreach (var item in _flagTaskJoins)
            if (item.Value.ExpiresAt <= now)
                _flagTaskJoins.TryRemove(item.Key, out _);
    }

    public void RecordTaskGame(IEnumerable<string> types, IEnumerable<Guid> players, Guid eventId,
        Guid? roomId = null, string? game = null)
    {
        var now = LiveRoom.Now();
        foreach (var player in players.Distinct())
        {
            foreach (var type in types)
                _dailyTaskEvents.Enqueue((player, new DailyTaskEvent(type, $"game:{type}:{eventId:N}", now)));
            if (roomId is { } id && _flagTaskJoins.TryRemove((id, player), out var flag) &&
                flag.ExpiresAt > now && flag.Game == game)
                _dailyTaskEvents.Enqueue((player, new DailyTaskEvent("flag-game", $"game:flag:{eventId:N}", now)));
        }
    }

    public void QueueTaskEvent(Guid accountId, DailyTaskEvent activity) => _dailyTaskEvents.Enqueue((accountId, activity));
    public bool TryPeekTaskEvent(out (Guid AccountId, DailyTaskEvent Event) activity) => _dailyTaskEvents.TryPeek(out activity);
    public bool TryRemoveTaskEvent(out (Guid AccountId, DailyTaskEvent Event) activity) => _dailyTaskEvents.TryDequeue(out activity);

    public void QueueTaskRoomTime(LiveRoom room, LiveMember member, long now)
    {
        if (room.IsAdminControlRoom || member.AccountId is not { } accountId || member.IsGuest || member.IsAdminMonitor) return;
        var type = room.ListenerOnly ? "music-room" :
            room.IsGroupRoom ? "group-room" : room.IsPublic ? "public-room" : null;
        if (type is null || now <= member.TaskJoinedAt) return;
        var elapsed = (int)Math.Min(int.MaxValue, (now - member.TaskJoinedAt + 999) / 1000);
        QueueTaskEvent(accountId, new DailyTaskEvent(type, $"room:{member.TaskSessionId:N}", now,
            elapsed, StartedAt: member.TaskJoinedAt, RoomSessionId: member.TaskSessionId));
    }

    public LiveRoom GetOrCreate(Guid roomId, bool isPublic, bool canUseYouTube, Guid? ownerAccountId, bool isOneToOne, int microphoneSeats = 10, bool seatsRequired = true, bool isAdminControlRoom = false) =>
        _rooms.GetOrAdd(roomId, id => new LiveRoom(id, isPublic, canUseYouTube, ownerAccountId, isOneToOne, microphoneSeats, seatsRequired, isAdminControlRoom));

    public IReadOnlyCollection<RoomClosure> PendingClosures => _pendingClosures.Values.ToArray();

    public LiveRoom? ForConnection(string connectionId) =>
        _connections.TryGetValue(connectionId, out var roomId) && _rooms.TryGetValue(roomId, out var room) ? room : null;

    public LiveRoom? ForRoom(Guid roomId) => _rooms.TryGetValue(roomId, out var room) ? room : null;

    public void Track(string connectionId, Guid roomId) => _connections[connectionId] = roomId;

    public LiveRoom? Untrack(string connectionId) =>
        _connections.TryRemove(connectionId, out var roomId) && _rooms.TryGetValue(roomId, out var room) ? room : null;

    public int GetMemberCount(Guid roomId)
    {
        if (!_rooms.TryGetValue(roomId, out var room)) return 0;
        lock (room.Sync) return room.IsClosed ? 0 : room.Members.Count;
    }

    public bool IsInRoom(Guid accountId)
    {
        foreach (var room in _rooms.Values)
        {
            lock (room.Sync)
                if (!room.IsClosed && (room.Members.Values.Any(member => member.AccountId == accountId) ||
                    room.Bots.Concat(room.BotSpeakers).Any(bot => Guid.TryParseExact(bot.Id, "N", out var id) && id == accountId))) return true;
        }
        return false;
    }

    public bool IsInRoom(Guid roomId, Guid accountId)
    {
        if (!_rooms.TryGetValue(roomId, out var room)) return false;
        lock (room.Sync)
            return !room.IsClosed && (room.Members.Values.Any(member => member.AccountId == accountId) ||
                room.Bots.Concat(room.BotSpeakers).Any(bot => Guid.TryParseExact(bot.Id, "N", out var id) && id == accountId));
    }

    public RoomVoicePreviewDto GetVoicePreview(Guid roomId)
    {
        if (!_rooms.TryGetValue(roomId, out var room)) return new(0, 0, []);
        lock (room.Sync) return GetVoicePreview(room, LiveRoom.Now());
    }

    public (RoomVoicePreviewDto Preview, IReadOnlyList<RoomCardMemberDto> Participants) GetRoomCardPreview(Guid roomId)
    {
        if (!_rooms.TryGetValue(roomId, out var room)) return (new(0, 0, []), []);
        lock (room.Sync)
        {
            var now = LiveRoom.Now();
            return (GetVoicePreview(room, now), GetPrivateRoomParticipants(room, now));
        }
    }

    private static RoomVoicePreviewDto GetVoicePreview(LiveRoom room, long now)
    {
        if (room.IsClosed) return new(0, 0, []);
        var visibleMembers = room.Members.Values.Where(member => !member.IsHiddenFromListeners).ToArray();
        var voice = visibleMembers.Where(member => room.IsInVoice(member, now)).ToArray();
        var ownerExpiry = room.OwnerAccountId is { } ownerId
            ? room.Members.Values.FirstOrDefault(member => member.AccountId == ownerId)?.ExpiresAt
                ?? (room.OwnerReconnectUntil > now ? room.DisconnectedOwner?.ExpiresAt : null)
                ?? room.BotOwnerExpiresAt
            : null;
        return new(voice.Length + room.BotSpeakers.Length, visibleMembers.Length - voice.Length + room.Bots.Length,
            voice.Select(member => new RoomVoiceMemberDto(member.DisplayName, member.AvatarId))
                .Concat(room.BotSpeakers.Select(bot => new RoomVoiceMemberDto(bot.DisplayName, bot.AvatarId))).ToArray(),
            GetPrivateRoomActivity(room), ownerExpiry > now ? ownerExpiry : null,
            room.ListenerOnly && room.Playback.Playing ? room.CurrentItem?.Title : null,
            visibleMembers.Count(member => member.Cam));
    }

    private static string? GetPrivateRoomActivity(LiveRoom room)
    {
        if (room.IsPublic && !room.IsGroupRoom) return null;
        if (room.ActiveGame is "backgammon" or "memory-match" or "taboo" or "element-parkour")
            return room.ActiveGame;
        return room.CanUseYouTube && room.Playback.Playing && room.Playback.ItemId is not null ? "youtube" : null;
    }

    public IReadOnlyList<RoomCardMemberDto> GetPrivateRoomParticipants(Guid roomId)
    {
        if (!_rooms.TryGetValue(roomId, out var room)) return [];
        lock (room.Sync) return GetPrivateRoomParticipants(room, LiveRoom.Now());
    }

    private static IReadOnlyList<RoomCardMemberDto> GetPrivateRoomParticipants(LiveRoom room, long now) =>
        room.IsClosed || room.IsPublic && !room.IsGroupRoom ? [] :
        room.Members.Values.Where(member => !member.IsHiddenFromListeners && room.IsInVoice(member, now)).Select(member => new RoomCardMemberDto(
            member.DisplayName, member.AvatarId,
            room.OwnerAccountId is Guid ownerId && member.AccountId == ownerId, IsInRoom: true))
            .Concat(room.BotSpeakers.Select(bot => new RoomCardMemberDto(bot.DisplayName, bot.AvatarId,
                room.OwnerAccountId is Guid ownerId && Guid.TryParseExact(bot.Id, "N", out var id) && id == ownerId,
                IsInRoom: true))).ToArray();

    public int GetOccupiedSeatCount(Guid roomId)
    {
        if (!_rooms.TryGetValue(roomId, out var room)) return 0;
        lock (room.Sync) return room.IsClosed ? 0 : room.Members.Values.Count(member => member.SeatIndex is not null);
    }

    public (int OtherAccountCount, Guid[] ActiveAccountIds) GetPublicRoomReportStats(Guid roomId)
    {
        if (!_rooms.TryGetValue(roomId, out var room)) return (0, []);
        lock (room.Sync)
        {
            if (!room.IsPublic) return (0, []);
            var ids = room.Members.Values.Where(member => member.AccountId is not null)
                .Select(member => member.AccountId!.Value).Distinct().ToArray();
            return (ids.Length, ids);
        }
    }

    public LiveMember[] ApplyCommunityRestriction(Guid roomId, Guid targetAccountId, long until)
    {
        if (!_rooms.TryGetValue(roomId, out var room)) return [];
        lock (room.Sync)
        {
            if (!room.IsPublic) return [];
            var changed = new List<LiveMember>();
            foreach (var member in room.Members.Values.Where(member => member.AccountId == targetAccountId).ToArray())
            {
                var updated = member with
                {
                    CommunityRestrictedUntil = until,
                    SeatBlocked = true,
                    SeatIndex = null,
                    Mic = false,
                    Cam = false,
                    ExpiresAt = null
                };
                room.Members[member.ConnectionId] = updated;
                room.CinemaSeats.Remove(member.ConnectionId);
                changed.Add(updated);
            }
            return changed.ToArray();
        }
    }

    public LiveMember[] ApplyOwnerReport(Guid roomId, Guid targetAccountId, bool reported,
        bool canInvite = false, bool canKick = false, bool canUseCamera = false)
    {
        if (!_rooms.TryGetValue(roomId, out var room)) return [];
        lock (room.Sync)
        {
            if (!room.IsPublic || !room.IsGroupRoom || room.IsOneToOne ||
                room.OwnerAccountId == targetAccountId)
                return [];
            var changed = new List<LiveMember>();
            foreach (var member in room.Members.Values.Where(member => member.AccountId == targetAccountId).ToArray())
            {
                if (member.IsRoomReportedByOwner == reported) continue;
                var updated = reported
                    ? member with
                    {
                        IsRoomReportedByOwner = true,
                        CanInvite = false,
                        CanKick = false,
                        CanUseCamera = false,
                        SeatBlocked = true,
                        SeatIndex = null,
                        InTabooVoice = false,
                        Mic = false,
                        Cam = false,
                        ExpiresAt = null
                    }
                    : member with
                    {
                        IsRoomReportedByOwner = false,
                        CanInvite = canInvite,
                        CanKick = canKick,
                        CanUseCamera = canUseCamera,
                        SeatBlocked = member.CommunityRestrictedUntil is not null,
                        InTabooVoice = false,
                        SeatIndex = null,
                        Mic = false,
                        Cam = false,
                        ExpiresAt = null
                    };
                room.Members[member.ConnectionId] = updated;
                room.CinemaSeats.Remove(member.ConnectionId);
                if (reported && member.AccountId is { } accountId)
                    room.DisconnectedVoice.Remove(accountId);
                changed.Add(updated);
            }
            return changed.ToArray();
        }
    }

    public IReadOnlyList<Okey101FlagPlayer> GetOkey101FlagPlayers(Guid roomId)
        => GetGameFlagPlayers(roomId);

    public IReadOnlyList<Okey101FlagPlayer> GetGameFlagPlayers(Guid roomId)
    {
        if (!_rooms.TryGetValue(roomId, out var room)) return [];
        lock (room.Sync)
        {
            if (room.IsClosed || !CanUseGameFlag(room, room.ActiveGame)) return [];
            return room.Members.Values
                .Where(member => !member.IsHiddenFromListeners && member.AccountId is not null &&
                    (room.ActiveGame == "okey101" && room.IsInVoice(member, LiveRoom.Now()) ||
                     room.SeatsRequired && member.SeatIndex is not null ||
                     !room.SeatsRequired && room.ActiveGame != "okey101"))
                .OrderBy(member => member.SeatIndex ?? int.MaxValue)
                .Select((member, index) => new Okey101FlagPlayer(member.DisplayName, member.AvatarId, member.SeatIndex ?? index))
                .ToArray();
        }
    }

    public bool IsOkey101FlagAvailable(Guid roomId)
        => IsGameFlagAvailable(roomId, "okey101");

    public bool IsGameFlagAvailable(Guid roomId, string game)
    {
        if (!_rooms.TryGetValue(roomId, out var room)) return false;
        lock (room.Sync)
        {
            if (room.IsClosed || !CanUseGameFlag(room, game)) return false;
            if (game == "cinema")
                return !room.IsLocked && room.CanUseYouTube && room.CinemaMode && room.CurrentItem is not null;
            if (room.ActiveGame != game) return false;
            if (game == "pisti" && room.TeamGame is { IsFinished: false }) return false;
            var members = room.Members.Values;
            var players = members.Where(member => member.AccountId is not null &&
                    (room.ActiveGame == "okey101" && room.IsInVoice(member, LiveRoom.Now()) ||
                     room.SeatsRequired && member.SeatIndex is not null ||
                     !room.SeatsRequired && room.ActiveGame != "okey101"))
                .Select(member => member.AccountId!.Value).Distinct().Take(4).Count();
            if (players >= 4) return false;
            return !room.SeatsRequired || members.Where(member => member.SeatIndex is not null)
                .Select(member => member.SeatIndex).Distinct().Count() < room.MicrophoneSeats;
        }
    }

    private static bool IsTeamFlagGame(string? game) => game == "okey101" || PrivateTeamGame.IsKnown(game);
    private static bool CanUseGameFlag(LiveRoom room, string? game) =>
        !room.IsAdminControlRoom && (game == "cinema"
            ? room.IsGroupRoom && !room.IsOneToOne
            : room.IsPrivateGroupRoom && IsTeamFlagGame(game));

    public (string? Title, string? Author) GetCinemaFlagVideo(Guid roomId)
    {
        if (!_rooms.TryGetValue(roomId, out var room)) return (null, null);
        lock (room.Sync) return (room.CurrentItem?.Title, room.CurrentItem?.Author);
    }

    public bool RemoveUnavailableOkey101Flag(Okey101Flag flag, Okey101MatchmakingService matchmaking)
    {
        if (!_rooms.TryGetValue(flag.RoomId, out var room))
            return matchmaking.RemoveFlag(flag.Id);
        lock (room.Sync)
            return !IsGameFlagAvailable(flag.RoomId, flag.Game) && matchmaking.RemoveFlag(flag.Id);
    }

    public IReadOnlyList<LiveMember> ApplyPublicGameLoss(LiveRoom room, Guid[] players, int winner, long now)
    {
        lock (room.Sync)
        {
            if (!room.IsPublic || players.Length != 2 || winner is < 0 or > 1 ||
                !room.Members.Values.Any(member => member.SeatIndex is null))
                return [];

            var loserAccountId = players[1 - winner];
            if (room.IsGroupRoom && room.OwnerAccountId == loserAccountId)
            {
                if (room.IsDailyCardRoom) return [];
                RequestClose(room, loserAccountId);
                return [];
            }
            var cooldownUntil = now + 60_000L;
            room.SeatCooldowns[loserAccountId] = cooldownUntil;
            var changed = new List<LiveMember>();
            foreach (var member in room.Members.Values
                         .Where(member => member.AccountId == loserAccountId && member.SeatIndex is not null)
                         .ToArray())
            {
                var updated = member with
                {
                    SeatIndex = null,
                    Mic = false,
                    ExpiresAt = null,
                    SeatCooldownUntil = cooldownUntil
                };
                room.Members[member.ConnectionId] = updated;
                changed.Add(updated);
            }
            changed.AddRange(room.CompactVoiceSeats());
            return changed;
        }
    }

    public RoomClosure? RequestClose(LiveRoom room, Guid ownerAccountId)
    {
        lock (room.Sync)
        {
            if (!room.IsGroupRoom || room.OwnerAccountId != ownerAccountId) return null;
            if (_pendingClosures.TryGetValue(room.Id, out var pending)) return pending;
            if (room.IsClosed) return null;
            var now = LiveRoom.Now();
            foreach (var member in room.Members.Values) QueueTaskRoomTime(room, member, now);
            room.IsClosed = true;
            var connections = room.Members.Keys.ToArray();
            foreach (var connection in connections) _connections.TryRemove(connection, out _);
            room.Members.Clear();
            room.CinemaSeats.Clear();
            room.ScreenShare = null;
            room.TabooGame = null;
            room.TeamGame = null;
            room.ColorTurn = null;
            room.TabooSelections.Clear();
            room.DisconnectedOwner = null;
            room.OwnerReconnectUntil = null;
            room.DisconnectedVoice.Clear();
            var closure = new RoomClosure(room.Id, ownerAccountId, connections);
            _pendingClosures[room.Id] = closure;
            return closure;
        }
    }

    public void CompleteClose(Guid roomId) => _pendingClosures.TryRemove(roomId, out _);

    public bool BeginAdminClose(LiveRoom room)
    {
        lock (room.Sync)
        {
            if (room.IsClosed || _pendingClosures.ContainsKey(room.Id)) return false;
            var now = LiveRoom.Now();
            foreach (var member in room.Members.Values) QueueTaskRoomTime(room, member, now);
            room.IsClosed = true;
            return true;
        }
    }

    public IReadOnlyList<string> FinishAdminClose(LiveRoom room)
    {
        lock (room.Sync)
        {
            var connections = room.Members.Keys.ToArray();
            foreach (var connection in connections)
                ((ICollection<KeyValuePair<string, Guid>>)_connections).Remove(new(connection, room.Id));
            room.Members.Clear();
            room.CinemaSeats.Clear();
            room.ScreenShare = null;
            room.GameStateSentAt.Clear();
            room.TabooGame = null;
            room.TeamGame = null;
            room.ColorTurn = null;
            room.TabooSelections.Clear();
            room.DisconnectedOwner = null;
            room.OwnerReconnectUntil = null;
            room.DisconnectedVoice.Clear();
            room.Playback = new PlaybackState(room.Playback.ItemId, false, room.CurrentPosition(), LiveRoom.Now());
            return connections;
        }
    }

    public void ReopenAfterAdminClose(LiveRoom room)
    {
        lock (room.Sync) room.IsClosed = false;
    }

    public bool TryGetReconnectOwner(LiveRoom room, Guid accountId, long now, out LiveMember owner)
    {
        lock (room.Sync)
        {
            if (room.DisconnectedOwner is { } disconnected &&
                disconnected.AccountId == accountId &&
                room.OwnerReconnectUntil > now)
            {
                owner = disconnected;
                room.DisconnectedOwner = null;
                room.OwnerReconnectUntil = null;
                return true;
            }
        }
        owner = default!;
        return false;
    }

    public IReadOnlyCollection<LiveRoom> Rooms => _rooms.Values.ToArray();

    public (long ExpiresAt, int? SeatIndex, bool InTabooVoice)? TakeReconnectVoice(LiveRoom room, Guid accountId, long now)
    {
        lock (room.Sync)
        {
            if (!room.DisconnectedVoice.Remove(accountId, out var saved)) return null;
            if (saved.ReconnectUntil <= now || saved.ExpiresAt <= now) return null;
            if (room.UsesVoiceSeats &&
                (saved.InTabooVoice
                    ? room.ActiveGame != "taboo"
                    : saved.SeatIndex is null || saved.SeatIndex >= room.MicrophoneSeats ||
                      room.Members.Values.Any(member => member.SeatIndex == saved.SeatIndex)))
                return null;
            return (saved.ExpiresAt, room.UsesVoiceSeats ? saved.SeatIndex : null, saved.InTabooVoice);
        }
    }

    public IReadOnlyList<LiveMember> ExpireDueMembers(LiveRoom room, long now, List<LiveMember>? shiftedMembers = null)
    {
        var expiredMembers = new List<LiveMember>();
        Guid? expiredOwner = null;
        lock (room.Sync)
        {
            if (room.IsClosed) return expiredMembers;
            if (room.DisconnectedOwner is { } disconnectedOwner && room.OwnerReconnectUntil <= now)
                expiredOwner = disconnectedOwner.AccountId;
            foreach (var accountId in room.DisconnectedVoice.Where(pair => pair.Value.ReconnectUntil <= now || pair.Value.ExpiresAt <= now).Select(pair => pair.Key).ToArray())
                room.DisconnectedVoice.Remove(accountId);

            foreach (var member in room.Members.Values
                         .Where(member => member.ExpiresAt is { } expiry && expiry <= now)
                         .ToArray())
            {
                if (room.IsGroupRoom && member.IsRoomOwner && member.AccountId is { } expiredMemberOwnerId)
                {
                    var expiredOwnerMember = member with
                    {
                        Mic = false,
                        SeatIndex = null,
                        ExpiresAt = null,
                        InTabooVoice = false,
                        SeatBlocked = true
                    };
                    room.Members[member.ConnectionId] = expiredOwnerMember;
                    room.CinemaSeats.Remove(member.ConnectionId);
                    room.OwnerTimeExpired = true;
                    room.DisconnectedOwner = expiredOwnerMember;
                    room.OwnerReconnectUntil = now + 30_000L;
                    room.RemoveTabooPlayer(member.ConnectionId, now);
                    expiredMembers.Add(expiredOwnerMember);
                    continue;
                }
                var updated = member with { Mic = false, SeatIndex = null, ExpiresAt = null, InTabooVoice = false };
                room.Members[member.ConnectionId] = updated;
                room.CinemaSeats.Remove(member.ConnectionId);
                room.RemoveTabooPlayer(member.ConnectionId, now);
                expiredMembers.Add(updated);
            }
            var shifted = room.CompactVoiceSeats();
            shiftedMembers?.AddRange(shifted);
        }
        if (expiredOwner is { } ownerId) RequestClose(room, ownerId);
        return expiredMembers;
    }

    public bool AreAccountsInRoom(Guid roomId, Guid firstAccountId, Guid secondAccountId)
    {
        if (!_rooms.TryGetValue(roomId, out var room)) return false;
        lock (room.Sync)
        {
            return !room.IsClosed && room.Members.Values.Any(member => member.AccountId == firstAccountId) &&
                (room.Members.Values.Any(member => member.AccountId == secondAccountId) ||
                 room.Bots.Concat(room.BotSpeakers).Any(bot => Guid.TryParseExact(bot.Id, "N", out var id) && id == secondAccountId));
        }
    }

    public IReadOnlyList<string> ConnectionsForAccount(Guid accountId, bool publicOnly)
    {
        var connections = new List<string>();
        foreach (var room in _rooms.Values)
        {
            if (publicOnly && !room.IsPublic) continue;
            lock (room.Sync)
            {
                connections.AddRange(room.Members.Values
                    .Where(member => member.AccountId == accountId)
                    .Select(member => member.ConnectionId));
            }
        }

        return connections;
    }
}

public sealed record RoomClosure(Guid RoomId, Guid OwnerAccountId, IReadOnlyList<string> ConnectionIds);
