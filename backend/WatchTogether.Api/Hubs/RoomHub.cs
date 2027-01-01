using System.Text.Json;
using System.Security.Claims;
using System.Security.Cryptography;
using Microsoft.AspNetCore.SignalR;
using WatchTogether.Api.Moderation;
using WatchTogether.Api.Realtime;
using WatchTogether.Application.Contracts;
using WatchTogether.Domain.Entities;
using WatchTogether.Infrastructure.Persistence;

namespace WatchTogether.Api.Hubs;

public sealed record RoomSnapshot(
    Guid RoomId,
    string Name,
    string JoinCode,
    string You,
    IEnumerable<LiveMember> Members,
    IEnumerable<QueueItemDto> Queue,
    QueueItemDto? CurrentItem,
    PlaybackState Playback,
    IEnumerable<ChatMessage> Chat,
    long ServerTime,
    bool IsPublic,
    bool CanUseYouTube,
    string? Category,
    Guid? OwnerAccountId,
    bool CanInvite,
    bool CanKick,
    bool IsOneToOne,
    int MicrophoneSeats,
    bool SeatsRequired,
    string? ActiveGame,
    BackgammonSnapshot? Backgammon,
    MemoryMatchSnapshot? MemoryMatch,
    string? VoiceEntryError = null,
    TabooSnapshot? Taboo = null,
    TabooPlayer[]? TabooSelections = null,
    Guid[]? TabooBlockedAccounts = null,
    bool IsLocked = false,
    ScreenShareState? ScreenShare = null,
    IReadOnlyList<RoomBot>? AdditionalListeners = null,
    bool ListenerOnly = false,
    string? ThemeId = null,
    IReadOnlyDictionary<string, int>? CinemaSeats = null,
    int CinemaSeatCount = 20,
    bool CinemaMode = false,
    bool CanManageCinema = false,
    bool MicrophoneLocked = false,
    bool CameraLocked = false,
    bool IsPairVisible = false,
    bool AdminBackgroundEnabled = false,
    Okey101MatchView? Okey101 = null,
    Okey101MatchView? Okey101Table = null,
    string[]? Okey101TablePeerConnectionIds = null,
    Okey101PairQueue? Okey101PairQueue = null,
    Okey101TablePeer[]? Okey101TablePeers = null,
    TeamGameView? TeamGame = null,
    TeamGamePairQueue? TeamGamePairQueue = null,
    TeamGamePairTableView? TeamGamePairTable = null,
    string[]? TeamGameTablePeerConnectionIds = null,
    TeamGameTablePeer[]? TeamGameTablePeers = null,
    bool IsAdminControlRoom = false,
    RoomCardKind? CardKind = null,
    long? CardRoomExpiresAt = null,
    Guid[]? PublicGameParticipantAccountIds = null,
    IReadOnlyDictionary<string, int>? MemberLikeCounts = null,
    string[]? LikedMemberConnectionIds = null,
    long? DailyOwnerReturnUntil = null,
    RoomPairGameView? PairGameTable = null,
    RoomPairGameQueue? PairGameQueue = null,
    string[]? PairGameTablePeerConnectionIds = null,
    Okey101TablePeer[]? PairGameTablePeers = null,
    IReadOnlyDictionary<string, int>? PairGameWaitingPlayers = null,
    string[]? TestGameIds = null,
    MeetingPointView? MeetingPoint = null,
    TruthOrDareBottleView? TruthOrDareBottle = null,
    bool TruthOrDareGameOpen = false,
    long? PairRoomExpiresAt = null,
    string? GroupTwoPlayerMode = null,
    TournamentView? Tournament = null,
    long? PistiStartAt = null,
    bool KaraokeMode = false,
    string? KaraokeSingerConnectionId = null,
    ColorTurnView? ColorTurn = null);
public sealed record RoomActivity(bool CanUseYouTube, string? ActiveGame, PlaybackState Playback, BackgammonSnapshot? Backgammon, MemoryMatchSnapshot? MemoryMatch, Okey101MatchView? Okey101 = null, TeamGameView? TeamGame = null);
public sealed record PlaybackUpdate(Guid? ItemId, bool Playing, double Position);
public sealed record GamePlayerUpdate(double X, double Y, double VelocityX, double VelocityY, bool Grounded, bool Ready, bool GateUnlocked, bool Won);
public sealed record RoomLikeEvent(string Id, string TargetConnectionId, int LikeCount, string LikerConnectionId, Guid? LikerAccountId, bool IsLiked, long Revision);
public sealed record RoomPollPersonalView(RoomPollView? Poll, int? MyVote);

public sealed partial class RoomHub(
    IRoomService rooms,
    RoomPresence presence,
    RoomUsageService usage,
    GoldWalletService wallet,
    ModerationService moderation,
    GameVisibilityService gameVisibility,
    TabooCardService tabooCards,
    AvatarVisibilityService avatars,
    PrivateCallRegistry calls,
    SocialFeatureSettings socialFeatures,
    RoomActivityPayments activityPayments,
    Okey101SettingsService okey101Settings,
    Okey101MatchmakingService okey101Matchmaking,
    YouTubeDurationPolicy youTubeDurationPolicy,
    MemoryMatchSettingsService? memoryMatchSettings = null,
    WebPushQueue? push = null,
    AdminRoomJoinRequestService? adminRoomJoinRequests = null,
    FirebaseRealtimeDatabase? database = null,
    ILogger<RoomHub>? logger = null,
    CardRoomTimeExtensions? cardTimeExtensions = null,
    DailyOwnerReturnScheduler? dailyOwnerScheduler = null,
    GameAnalyticsService? gameAnalytics = null,
    MeetingPointRoomService? meetingPointService = null,
    PairRoomTimeExtensions? pairRoomTimeExtensions = null,
    GoldWheelService? goldWheel = null) : Hub
{
    private const long TimeExtensionMilliseconds = 500_000L;
    private const double PlaybackPositionTolerance = 1.5;
    private const long RoomChatHistoryMilliseconds = 15 * 60 * 1000L;
    private const long DailyOwnerInitialGraceMilliseconds = 30_000L;
    private static string GameCheckpointPath(Guid roomId) => $"roomGameCheckpoints/{roomId:N}";
    private async Task RecordGameAnalyticsAsync(Guid matchId, string game, string matchType, LiveRoom room,
        GameAnalyticsParticipant[] players)
    {
        lock (room.Sync)
        {
            room.GameAnalyticsMatchId = matchId;
            room.GameAnalyticsGame = game;
        }
        if (gameAnalytics is not null)
            await gameAnalytics.RecordStartedAsync(matchId, game, matchType, room.Id, room.Name, room.IsPublic, players);
    }

    public async Task RecordFinishedGameAnalyticsAsync()
    {
        var room = presence.ForConnection(Context.ConnectionId);
        if (room is null || gameAnalytics is null) return;
        Guid? matchId;
        string? game;
        string? result = null;
        Guid? winnerAccountId = null;
        Guid[]? pairPlayerIds = null;
        string? pairGame = null;
        var finished = false;
        lock (room.Sync)
        {
            matchId = room.GameAnalyticsMatchId;
            game = room.GameAnalyticsGame;
            switch (game)
            {
                case "backgammon" when room.Backgammon?.Snapshot() is { Winner: { } winner } match:
                    result = $"Kazanan: {match.Players[winner]:N}";
                    finished = true;
                    break;
                case "memory-match" when room.MemoryMatch?.Snapshot() is { Finished: true } match:
                    result = match.Winner is { } memoryWinner
                        ? $"Kazanan: {match.Players[memoryWinner]:N}" : "Berabere";
                    finished = true;
                    break;
                case "okey101" when room.Okey101?.Snapshot(Guid.Empty) is { Finished: true } match:
                    result = match.TeamWins is { Length: 2 } wins && wins[0] != wins[1]
                        ? $"Takım {Array.IndexOf(wins, wins.Max()) + 1}" : "Berabere";
                    finished = true;
                    break;
                case "taboo" when room.TabooGame is { Finished: true } taboo:
                    result = taboo.ViewFor(Context.ConnectionId).Result;
                    finished = true;
                    break;
                default:
                    if (room.TeamGame is { IsFinished: true } team)
                    {
                        if (team.Game == "pisti" && team.Players.Count == 3 &&
                            team.Snapshot(team.Players[0]).State is PistiMatchView { PlayerScores: { } scores })
                        {
                            var highScore = scores.Max();
                            var winnerIndex = Array.IndexOf(scores, highScore);
                            if (scores.Count(score => score == highScore) == 1)
                            {
                                winnerAccountId = team.Players[winnerIndex];
                                result = $"Kazanan: {winnerAccountId.Value:N}";
                            }
                            else result = "Berabere";
                        }
                        else result = team.WinningTeam is { } winningTeam ? $"Takım {winningTeam + 1}" : "Berabere";
                        finished = true;
                    }
                    break;
            }
            if (finished && room.GameAnalyticsMatchId == matchId)
            {
                room.GameAnalyticsMatchId = null;
                room.GameAnalyticsGame = null;
            }
        }
        if (!finished && Guid.TryParse(Context.User?.FindFirstValue(ClaimTypes.NameIdentifier), out var accountId))
        {
            if (okey101Matchmaking.GetTableForAccount(accountId) is { } okeyTable &&
                okeyTable.Match.Snapshot(accountId).Finished)
            {
                var match = okeyTable.Match.Snapshot(accountId);
                result = match.TeamWins is { Length: 2 } wins && wins[0] != wins[1]
                    ? $"Takım {Array.IndexOf(wins, wins.Max()) + 1}" : "Berabere";
                matchId = okeyTable.Id;
                finished = true;
            }
            else if (okey101Matchmaking.GetRoomPairGameTable(accountId) is { MatchFinished: true } pairTable)
            {
                var wins = pairTable.View().RoundWins;
                if (wins[0] != wins[1])
                    winnerAccountId = pairTable.PlayerIds[Array.IndexOf(wins, wins.Max())];
                result = winnerAccountId is { } winner
                    ? $"Kazanan: {winner:N}"
                    : "Berabere";
                matchId = pairTable.Id;
                pairPlayerIds = pairTable.PlayerIds;
                pairGame = pairTable.Game;
                finished = true;
            }
            else if (okey101Matchmaking.GetTeamGameTable(accountId) is { } teamTable &&
                     teamTable.Match.IsFinished)
            {
                result = teamTable.Match.WinningTeam is { } winningTeam ? $"Takım {winningTeam + 1}" : "Berabere";
                matchId = teamTable.Id;
                finished = true;
            }
        }
        if (finished && matchId is { } id)
        {
            await gameAnalytics.CompleteAsync(id, result, "completed", winnerAccountId);
            if (pairGame is not null && pairPlayerIds is { Length: 2 } players &&
                winnerAccountId is { } pairWinner)
                await gameAnalytics.RecordPairGameResultAsync(id, pairGame, players[0], players[1], pairWinner);
        }
    }

    private static GameAnalyticsParticipant[] AnalyticsPlayers(
        IReadOnlyList<Guid> playerIds, IReadOnlyList<LiveMember> members, Guid defaultRoomId,
        IReadOnlyList<Guid>? roomIds = null, bool assignTeams = false) =>
        playerIds.Select((accountId, index) =>
        {
            var member = members.FirstOrDefault(item => item.AccountId == accountId);
            return new GameAnalyticsParticipant(accountId, member?.DisplayName ?? accountId.ToString("N"),
                roomIds is not null && index < roomIds.Count ? roomIds[index] : defaultRoomId,
                assignTeams ? index % 2 : null);
        }).ToArray();

    private static string[] TaskTypesForGame(string game) => game switch
    {
        "pisti" => ["pisti"],
        "memory-match" => ["memory-match"],
        "taboo" => ["taboo"],
        "okey101" => ["okey101"],
        "backgammon" => ["backgammon"],
        "batak" => ["batak"],
        "draw-guess" => ["draw-guess"],
        "team-quiz" => ["team-quiz"],
        "team-ludo" => ["team-ludo"],
        "word-chain" => ["word-chain"],
        "element-parkour" => ["element-parkour"],
        _ => []
    };

    private static string Group(Guid roomId) => $"room:{roomId}";
    public static string AccountGroup(Guid accountId) => $"account:{accountId:N}";
    private static string MemberLikesGroup(Guid accountId) => $"member-likes:{accountId:N}";

    public override async Task OnConnectedAsync()
    {
        if (Guid.TryParse(Context.User?.FindFirstValue(ClaimTypes.NameIdentifier), out var accountId))
            await Groups.AddToGroupAsync(Context.ConnectionId, AccountGroup(accountId));
        await base.OnConnectedAsync();
    }

    private async Task SaveGameCheckpointAsync(LiveRoom live, CancellationToken cancellationToken)
    {
        if (database is null) return;
        RoomGameCheckpoint? checkpoint;
        lock (live.Sync)
        {
            if (live.Tournament is not null) live.TournamentCheckpointPending = true;
            checkpoint = live.Tournament is { } tournament && live.ActiveGame is { } tournamentGame
                ? new RoomGameCheckpoint(tournamentGame, null, null, tournament.Checkpoint())
                : live.ActiveGame switch
            {
                "backgammon" when live.Backgammon is not null =>
                    new RoomGameCheckpoint("backgammon", live.Backgammon.Snapshot(), null),
                "memory-match" when live.MemoryMatch is not null =>
                    new RoomGameCheckpoint("memory-match", null, live.MemoryMatch.Checkpoint()),
                _ => null
            };
        }
        var path = GameCheckpointPath(live.Id);
        if (checkpoint is null)
            await database.DeleteAsync(path, cancellationToken);
        else
            await database.PatchRootAsync(new Dictionary<string, object?> { [path] = checkpoint }, cancellationToken);
        lock (live.Sync) live.TournamentCheckpointPending = false;
    }

    public async Task<RoomSnapshot> JoinRoom(string code, string displayName, int? expectedVoicePrice = null, bool forceVisibleAdmin = false)
    {
        if (!Guid.TryParse(Context.User?.FindFirstValue(ClaimTypes.NameIdentifier), out _) ||
            bool.TryParse(Context.User?.FindFirstValue("is_guest"), out var isGuest) && isGuest)
            throw new HubException("Odaya katılmak için üye ol veya giriş yap.");
        if (forceVisibleAdmin &&
            (!Guid.TryParse(Context.User?.FindFirstValue(ClaimTypes.NameIdentifier), out var adminAccountId) ||
             !await moderation.CanAccessAdminRoomMenuAsync(adminAccountId, "public-rooms", Context.ConnectionAborted)))
            throw new HubException("Görünür oda izleme için public oda yönetimi yetkisi gerekir.");
        await socialFeatures.ChangeGate.WaitAsync(Context.ConnectionAborted);
        try
        {
            if (Guid.TryParse(Context.User?.FindFirstValue(ClaimTypes.NameIdentifier), out var accountId) &&
                calls.IsInCall(accountId))
                throw new HubException("Arama devam ederken odalara katılamazsın.");
            return await JoinRoomCore(code, displayName, expectedVoicePrice, forceVisibleAdmin);
        }
        finally { socialFeatures.ChangeGate.Release(); }
    }

    private async Task<RoomSnapshot> JoinRoomCore(string code, string displayName, int? expectedVoicePrice, bool forceVisibleAdmin)
    {
        var accountId = Guid.TryParse(Context.User?.FindFirstValue(ClaimTypes.NameIdentifier), out var id) ? id : (Guid?)null;
        var isPrimaryAdmin = accountId is { } primaryAdminAccountId && moderation.IsAdmin(primaryAdminAccountId);
        var hasAdminJoinGrant = false;
        async Task<RoomDto?> GetRoomForJoinAsync()
        {
            if (accountId is { } controlRoomAdmin)
            {
                var controlRoom = await rooms.GetByCodeForAdminControlRoomAsync(code ?? "", controlRoomAdmin);
                if (controlRoom is not null)
                {
                    if (!await moderation.CanAccessAdminRoomMenuAsync(controlRoomAdmin, "public-rooms", Context.ConnectionAborted))
                        return null;
                    hasAdminJoinGrant = true;
                    return controlRoom;
                }
            }

            if (isPrimaryAdmin)
                return await rooms.GetByCodeForPrimaryAdminAsync(code ?? "", accountId.GetValueOrDefault());
            var regularRoom = await rooms.GetByCodeAsync(code ?? "", accountId);
            if (regularRoom is not null)
            {
                hasAdminJoinGrant = accountId is { } memberId && adminRoomJoinRequests is not null &&
                    await adminRoomJoinRequests.HasValidGrantAsync(memberId, regularRoom.Id, Context.ConnectionAborted);
                return regularRoom;
            }
            if (accountId is not { } adminId || adminRoomJoinRequests is null) return null;
            var restrictedRoom = await rooms.GetByCodeForPrimaryAdminAsync(code ?? "", adminId);
            if (restrictedRoom is null ||
                !await adminRoomJoinRequests.HasValidGrantAsync(adminId, restrictedRoom.Id, Context.ConnectionAborted))
                return null;
            hasAdminJoinGrant = true;
            return restrictedRoom;
        }
        var hasAdminRoomAccess = () => isPrimaryAdmin || hasAdminJoinGrant;
        if (accountId is not null)
        {
            var usernameIsUnique = bool.TryParse(Context.User?.FindFirstValue("username_unique"), out var usernameUnique) &&
                usernameUnique;
            if (!usernameIsUnique)
                throw new HubException("Odaya katılmadan önce benzersiz bir kullanıcı adı seç.");
        }
        var room = await GetRoomForJoinAsync()
            ?? throw new HubException("Oda bulunamadı veya bu özel odaya erişim iznin yok.");
        if (forceVisibleAdmin && (!room.IsPublic || room.IsAdminControlRoom || room.IsOneToOne || room.OwnerAccountId == accountId))
            throw new HubException("Yalnızca başka bir herkese açık oda izlenebilir.");
        if (room.IsLocked && !hasAdminRoomAccess())
            throw new HubException("Oda kilitli; yeni katılımcı kabul edilmiyor.");
        if (room.IsPublic && room.OwnerAccountId is not null && accountId is null)
            throw new HubException("Bu odaya katılmak için hesap veya misafir profili oluşturmalısın.");
        await EnsurePublicAccountAllowedAsync(room.IsPublic && !room.IsAdminControlRoom, accountId, isPrimaryAdmin);
        var authenticatedName = Context.User?.FindFirstValue(ClaimTypes.Name);
        var requestedName = accountId is not null && !string.IsNullOrWhiteSpace(authenticatedName) ? authenticatedName : displayName;
        var name = string.IsNullOrWhiteSpace(requestedName) ? "Misafir" : requestedName.Trim()[..Math.Min(requestedName.Trim().Length, 30)];
        if (forceVisibleAdmin)
        {
            const string adminPrefix = "Admin · ";
            name = $"{adminPrefix}{name}"[..Math.Min(adminPrefix.Length + name.Length, 30)];
        }
        var savedAvatar = Context.User?.FindFirstValue("avatar_id");
        if (accountId is { } avatarAccount && await avatars.GetPriceAsync(savedAvatar, Context.ConnectionAborted) > 0)
            savedAvatar = await avatars.GetAccountAvatarAsync(avatarAccount, Context.ConnectionAborted);
        var validSavedAvatar = AvatarCatalog.IsValid(savedAvatar) ||
            (AvatarVisibilityService.IsUploadedAvatarId(savedAvatar) &&
             await avatars.IsSelectableAsync(savedAvatar, Context.ConnectionAborted));
        var replacingSameRoom = false;
        if (accountId is { } joiningAccount)
            replacingSameRoom = await ReplaceAccountSessionsAsync(joiningAccount, room.Id, room.IsAdminControlRoom, forceVisibleAdmin);
        else
        {
            var previous = presence.Untrack(Context.ConnectionId);
            if (previous is not null) await LeaveAsync(previous, Context.ConnectionId);
        }
        var isHiddenFromListeners = accountId is { } adminAccountId &&
            await moderation.IsAdministratorAsync(adminAccountId, Context.ConnectionAborted) &&
            await moderation.IsInvisibleModeEnabledAsync(adminAccountId, Context.ConnectionAborted) &&
            !forceVisibleAdmin;

        var roomAllowsYouTube = room.CanUseYouTube &&
            await socialFeatures.IsEnabledAsync(SocialFeatureSettings.RoomYouTube, Context.ConnectionAborted);
        var roomAllowsGames = await socialFeatures.IsEnabledAsync(SocialFeatureSettings.RoomGames, Context.ConnectionAborted);
        var live = presence.GetOrCreate(room.Id, room.IsPublic, roomAllowsYouTube, room.OwnerAccountId,
            room.IsOneToOne, room.MicrophoneSeats, room.SeatsRequired, room.IsAdminControlRoom);
        await live.ActivityChange.WaitAsync(Context.ConnectionAborted);
        try
        {
            lock (live.Sync)
            {
                live.RoomYouTubeEnabled = room.CanUseYouTube;
                live.CardKind = room.CardKind;
                live.CardRoomExpiresAt = room.CardRoomExpiresAt;
                live.PairRoomExpiresAt = room.PairRoomExpiresAt;
            }
            if (room.CanUseYouTube && await socialFeatures.IsEnabledAsync(SocialFeatureSettings.RoomYouTube, Context.ConnectionAborted))
            {
                RoomActivity? restoredActivity = null;
                lock (live.Sync)
                {
                    if (!live.CanUseYouTube)
                    {
                        live.CanUseYouTube = true;
                        restoredActivity = new RoomActivity(true, live.ActiveGame, live.Playback,
                            live.Backgammon?.Snapshot(), live.MemoryMatch?.Snapshot());
                    }
                }
                if (restoredActivity is not null)
                    await Clients.Group(Group(live.Id)).SendAsync("roomActivityChanged", restoredActivity);
            }
            RoomGameCheckpoint? savedGame = null;
            if (roomAllowsGames && database is not null)
                savedGame = await database.GetAsync<RoomGameCheckpoint>(GameCheckpointPath(live.Id), Context.ConnectionAborted);
            var restoredGame = false;
            var invalidSavedGame = false;
            room = await GetRoomForJoinAsync()
                ?? throw new HubException("Oda bulunamadı veya bu odaya erişim iznin yok.");
            bool missingPersistedOwner;
            lock (live.Sync)
                missingPersistedOwner = room.CardKind == RoomCardKind.Daily && room.DailyOwnerPresent &&
                    room.DailyOwnerReturnUntil is null && room.OwnerAccountId is { } persistedOwner &&
                    !live.Members.Values.Any(member => member.IsRoomOwner && member.AccountId == persistedOwner);
            if (missingPersistedOwner)
            {
                long requestedUntil;
                lock (live.Sync) requestedUntil = live.OwnerReconnectUntil ?? LiveRoom.Now() + 30_000;
                var returnUntil = await rooms.BeginDailyOwnerReturnAsync(live.Id, room.OwnerAccountId!.Value, requestedUntil);
                logger?.LogInformation("Restored daily room {RoomId} owner return window until {ReturnUntil}.", live.Id, returnUntil);
                room = await GetRoomForJoinAsync()
                    ?? throw new HubException("Oda bulunamadı veya bu odaya erişim iznin yok.");
            }
            long? restoredDailyReturn = null;
            lock (live.Sync)
            {
                live.OwnerAccountId = room.OwnerAccountId;
                live.TestGameIds.Clear();
                if (!room.IsPublic && room.OwnerAccountId is not null && room.TestGameIds is { } testGameIds)
                    live.TestGameIds.UnionWith(testGameIds.Where(GameVisibilityService.IsKnown));
                if (room.CardKind == RoomCardKind.Daily && room.DailyOwnerReturnUntil is { } until &&
                    room.OwnerAccountId is { } absentOwner && live.DisconnectedOwner is null &&
                    !live.Members.Values.Any(member => member.IsRoomOwner))
                {
                    live.DisconnectedOwner = new LiveMember("", "", false, false, false, absentOwner,
                        IsRoomOwner: true, ExpiresAt: room.CardRoomExpiresAt, SeatIndex: 0);
                    live.OwnerReconnectUntil = until;
                    restoredDailyReturn = until;
                }
            }
            if (restoredDailyReturn is { } restoredUntil)
            {
                dailyOwnerScheduler?.Schedule(live, restoredUntil);
                await Clients.Group(Group(live.Id)).SendAsync("dailyOwnerReturnChanged", restoredUntil);
            }
            var now = LiveRoom.Now();
            if (room.CardKind == RoomCardKind.Daily && room.OwnerAccountId is { } initialOwner &&
                initialOwner != accountId && !room.DailyOwnerPresent && room.DailyOwnerReturnUntil is null &&
                room.CreatedAt is { } createdAt && IsInitialDailyOwnerGraceExpired(createdAt, now))
            {
                await StartInitialDailyOwnerReturnAsync(live, initialOwner, createdAt, rooms, now, logger);
                room = await GetRoomForJoinAsync()
                    ?? throw new HubException("Oda bulunamadı veya bu odaya erişim iznin yok.");
            }
            if (await TransferExpiredDailyOwnerAsync(live, rooms, Clients, now, logger))
                room = await GetRoomForJoinAsync()
                    ?? throw new HubException("Oda bulunamadı veya bu odaya erişim iznin yok.");
            if (room.IsLocked && !hasAdminRoomAccess())
                throw new HubException("Oda kilitli; yeni katılımcı kabul edilmiyor.");
            await EnsurePublicAccountAllowedAsync(room.IsPublic && !room.IsAdminControlRoom, accountId, isPrimaryAdmin);
            var adminBackgroundChanged = false;
            bool visiblePrimaryAdminAlreadyPresent;
            lock (live.Sync)
                visiblePrimaryAdminAlreadyPresent = live.Members.Values.Any(member =>
                    member.AccountId is { } memberAccountId &&
                    moderation.IsAdmin(memberAccountId) &&
                    !member.IsHiddenFromListeners);
            var adminBackgroundShouldBeEnabled = !room.IsAdminControlRoom &&
                (visiblePrimaryAdminAlreadyPresent || isPrimaryAdmin && !isHiddenFromListeners);
            if (adminBackgroundShouldBeEnabled != room.AdminBackgroundEnabled)
            {
                adminBackgroundChanged = adminBackgroundShouldBeEnabled
                    ? await rooms.EnableAdminRoomBackgroundAsync(room.Id)
                    : await rooms.DisableAdminRoomBackgroundAsync(room.Id);
                if (!adminBackgroundChanged)
                    throw new HubException("Oda arka planı güncellenemedi.");
                room = room with { AdminBackgroundEnabled = adminBackgroundShouldBeEnabled };
            }
            if (live.ListenerOnly)
            {
                await live.QueueChange.WaitAsync(Context.ConnectionAborted);
                try
                {
                    var queue = await rooms.GetQueueAsync(live.Id);
                    if (queue.Any(item => item.Played && item.Id != live.Playback.ItemId))
                    {
                        queue = await rooms.RemovePlayedQueueItemsAsync(live.Id, live.Playback.ItemId);
                        await Clients.Group(Group(live.Id)).SendAsync("queue", queue);
                    }
                    room = room with { Queue = queue };
                }
                finally { live.QueueChange.Release(); }
            }
            if (!room.IsOneToOne && !replacingSameRoom && accountId is { } moderatorId &&
                room.OwnerAccountId != moderatorId && (room.CanInvite || room.CanKick))
            {
                await rooms.RevokeModeratorAsync(room.Id, moderatorId);
                room = await GetRoomForJoinAsync()
                    ?? throw new HubException("Oda bulunamadı veya bu odaya erişim iznin yok.");
            }
            if (accountId is { } memberAccountId && (!room.IsPublic || room.OwnerAccountId is not null || room.CardKind == RoomCardKind.Daily) &&
                (!hasAdminRoomAccess() || !room.IsOneToOne && !room.IsLocked))
            {
                try { await rooms.RegisterMemberAsync(room.Id, memberAccountId); }
                catch (UnauthorizedAccessException) { throw new HubException("Bu odaya katılma iznin yok."); }
            }
            var isAdministrator = accountId is { } viewerAccountId &&
                await moderation.IsAdministratorAsync(viewerAccountId, Context.ConnectionAborted);
            IReadOnlyList<ChatMessage> chatHistory = isAdministrator
                ? await GetRoomChatHistoryAsync(live.Id, Context.ConnectionAborted)
                : [];
            IReadOnlyList<Guid> tabooBlockedAccounts = live.OwnerAccountId is not null
                ? await rooms.GetTabooBlockedAccountsAsync(live.Id)
                : [];
            lock (live.Sync)
            {
                if (live.IsClosed)
                    throw new HubException("Bu oda kapatıldı.");
                live.IsLocked = room.IsLocked;
                live.AdminBackgroundEnabled = room.AdminBackgroundEnabled;
                live.TabooBlockedAccounts.Clear();
                live.TabooBlockedAccounts.UnionWith(tabooBlockedAccounts);
                if (!live.IsDailyCardRoom && live.IsGroupRoom && live.DisconnectedOwner is { AccountId: { } expiredOwner } &&
                    live.OwnerReconnectUntil <= LiveRoom.Now())
                {
                    presence.RequestClose(live, expiredOwner);
                    throw new HubException("Kurucu 30 saniye içinde dönmediği için oda kapatıldı.");
                }
                live.ActiveGame ??= roomAllowsGames ? room.ActiveGame : null;
                var savedGameMatchesRoom = savedGame is not null &&
                    (savedGame.ActiveGame is "backgammon" or "memory-match") &&
                    (live.ActiveGame is null || savedGame.ActiveGame == live.ActiveGame);
                if (savedGameMatchesRoom && live.Backgammon is null && live.MemoryMatch is null && live.Tournament is null)
                {
                    try
                    {
                        if (savedGame!.Tournament is { } savedTournament &&
                            (savedTournament.Game != savedGame.ActiveGame || savedGame.Backgammon is not null ||
                             savedGame.MemoryMatch is not null))
                            throw new InvalidDataException("Kaydedilmiş turnuva oyunla uyuşmuyor.");
                        live.ActiveGame ??= savedGame!.ActiveGame;
                        live.Backgammon = savedGame!.Backgammon is null ? null : Backgammon.Restore(savedGame.Backgammon);
                        live.MemoryMatch = savedGame.MemoryMatch is null ? null : MemoryMatch.Restore(savedGame.MemoryMatch);
                        if (savedGame.Tournament is not null && live.IsGroupRoom && !live.IsOneToOne)
                            live.Tournament = RoomTournament.Restore(savedGame.Tournament);
                        restoredGame = live.Backgammon is not null || live.MemoryMatch is not null || live.Tournament is not null;
                        if (live.IsGroupRoom && restoredGame)
                            live.GroupTwoPlayerMode = live.Tournament?.Mode ?? "pair";
                    }
                    catch (InvalidDataException exception)
                    {
                        logger?.LogError(exception, "Discarding invalid saved game state for room {RoomId}.", live.Id);
                        invalidSavedGame = true;
                    }
                }
                else if (savedGame is not null && !savedGameMatchesRoom)
                    invalidSavedGame = true;
                EnsurePairRoomCapacity(live, accountId, hasAdminRoomAccess());
            }
            if (restoredGame) await SaveGameCheckpointAsync(live, Context.ConnectionAborted);
            else if (invalidSavedGame && database is not null)
                await database.DeleteAsync(GameCheckpointPath(live.Id), Context.ConnectionAborted);
            var otherParticipantId = room.IsOneToOne && accountId is { } joiningAccountId
                ? await rooms.GetOtherPrivateParticipantAsync(room.Id, joiningAccountId)
                : null;
            if (live.IsDailyCardRoom && accountId is not null && room.OwnerAccountId == accountId &&
                !await rooms.CompleteDailyOwnerReturnAsync(live.Id, accountId!.Value, LiveRoom.Now()))
            {
                await TransferExpiredDailyOwnerAsync(live, rooms, Clients, LiveRoom.Now(), logger);
                room = await GetRoomForJoinAsync()
                    ?? throw new HubException("Oda bulunamadı veya bu odaya erişim iznin yok.");
            }
            var reconnectingOwner = accountId is { } reconnectingAccountId &&
                presence.TryGetReconnectOwner(live, reconnectingAccountId, LiveRoom.Now(), out var restoredOwner)
                    ? restoredOwner
                    : null;
            var isRoomReportedByOwner = live.IsGroupRoom && !live.IsOneToOne &&
                accountId is { } reportedAccountId && database is not null &&
                await database.GetAsync<bool?>(
                    $"rooms/{live.Id:N}/ownerReportedAccounts/{reportedAccountId:N}", Context.ConnectionAborted) == true;
            var reconnectingVoice = !forceVisibleAdmin && accountId is { } reconnectingVoiceAccount
                ? presence.TakeReconnectVoice(live, reconnectingVoiceAccount, LiveRoom.Now())
                : null;
            if (isRoomReportedByOwner) reconnectingVoice = null;
            if (!live.IsDailyCardRoom && live.IsGroupRoom && reconnectingOwner is not null && reconnectingVoice is null && accountId is { } returningOwner)
            {
                if (!live.OwnerTimeExpired)
                {
                    presence.RequestClose(live, returningOwner);
                    throw new HubException("Kurucunun ses süresi dolduğu için oda kapatıldı.");
                }
            }
            bool autoSeatOwner;
            lock (live.Sync)
                autoSeatOwner = live.UsesVoiceSeats && live.OwnerInitialSeatPending &&
                    accountId is { } ownerId && ownerId == live.OwnerAccountId &&
                    reconnectingVoice is null && !live.Members.Values.Any(existing => existing.SeatIndex == 0);
            var dailyUsage = (FirebaseDailyRoomUsageRecord?)null;
            string? voiceEntryError = null;
            if (!forceVisibleAdmin && !isRoomReportedByOwner && live.HasVoiceLimit && !live.ListenerOnly && accountId is { } voiceAccountId)
            {
                try
                {
                    dailyUsage = !live.IsDailyCardRoom && (!live.UsesVoiceSeats || autoSeatOwner) && reconnectingVoice is null
                        ? await usage.RecordVoiceJoinAsync(voiceAccountId, expectedVoicePrice)
                        : await usage.GetTodayUsageAsync(voiceAccountId);
                }
                catch (RoomUsageLimitException exception)
                {
                    voiceEntryError = exception.Message;
                    dailyUsage = await usage.GetTodayUsageAsync(voiceAccountId);
                }
            }
            if (live.IsDailyCardRoom && !live.UsesVoiceSeats && live.OwnerAccountId is null &&
                accountId is { } joiningVoiceAccount && !forceVisibleAdmin && !isHiddenFromListeners &&
                voiceEntryError is null)
            {
                await SetDailyOwnerAsync(live, null, joiningVoiceAccount);
                room = await GetRoomForJoinAsync()
                    ?? throw new HubException("Oda bulunamadı veya bu odaya erişim iznin yok.");
            }

            long? communityRestrictedUntil = null;
            if (live.IsPublic && accountId is { } restrictedAccountId && database is not null)
            {
                var restrictionReports = await database.GetAsync<Dictionary<string, FirebaseModerationReportRecord>>(
                    "moderation/reports", Context.ConnectionAborted);
                communityRestrictedUntil = restrictionReports?.Values
                    .Where(report => report.TargetAccountId == restrictedAccountId &&
                        report.RoomId == live.Id &&
                        report.CommunityRestrictedUntil is > 0 &&
                        report.CommunityRestrictedUntil > LiveRoom.Now())
                    .Select(report => report.CommunityRestrictedUntil!.Value)
                    .DefaultIfEmpty(0)
                    .Max();
                if (communityRestrictedUntil == 0) communityRestrictedUntil = null;
            }

            LiveMember member;
            Dictionary<string, int>? joinedCinemaSeats = null;
            bool otherParticipantPresent;
            lock (live.Sync)
            {
                if (live.IsClosed)
                    throw new HubException("Bu oda kapatıldı.");
                EnsurePairRoomCapacity(live, accountId, hasAdminRoomAccess());
                if (reconnectingOwner is not null)
                {
                    foreach (var existing in live.Members.Values.Where(existing => existing.IsHost).ToArray())
                        live.Members[existing.ConnectionId] = existing with { IsHost = false };
                }
                member = new LiveMember(
                    Context.ConnectionId, name, false, false, reconnectingOwner is not null || live.Members.Count == 0,
                    accountId, room.CanInvite && !isRoomReportedByOwner, room.CanKick && !isRoomReportedByOwner,
                    accountId is { } account && room.OwnerAccountId == account,
                    Context.User?.FindFirstValue("friend_code"),
                    null,
                    reconnectingOwner?.ExtensionsUsedToday ?? dailyUsage?.TimeExtensions ?? 0,
                    validSavedAvatar ? savedAvatar : null,
                    IsGuest: bool.TryParse(Context.User?.FindFirstValue("is_guest"), out var isGuest) && isGuest,
                    About: Context.User?.FindFirstValue("about"),
                    SeatCooldownUntil: accountId is { } memberId && live.SeatCooldowns.TryGetValue(memberId, out var cooldownUntil) && cooldownUntil > LiveRoom.Now()
                        ? cooldownUntil
                        : null,
                    CanUseCamera: room.CanUseCamera && !isRoomReportedByOwner,
                    IsMuted: room.IsMuted,
                    CanUseMicrophone: accountId is { } microphoneAccountId &&
                        live.MicrophoneLockExceptions.Contains(microphoneAccountId),
                    IsHiddenFromListeners: isHiddenFromListeners,
                    IsAdminMonitor: forceVisibleAdmin,
                    CommunityRestrictedUntil: communityRestrictedUntil,
                    IsRoomReportedByOwner: isRoomReportedByOwner,
                    IsAdministrator: isAdministrator,
                    SeatBlocked: communityRestrictedUntil is not null || reconnectingOwner?.SeatBlocked == true);
                if (communityRestrictedUntil is not null)
                    member = member with { SeatIndex = null, Mic = false, Cam = false, ExpiresAt = null };
                if (reconnectingVoice is { } restoredVoice)
                    member = member with { ExpiresAt = restoredVoice.ExpiresAt, SeatIndex = restoredVoice.SeatIndex, InTabooVoice = restoredVoice.InTabooVoice };
                else if (live.IsDailyCardRoom && reconnectingOwner is not null && live.UsesVoiceSeats &&
                    !live.Members.Values.Any(existing => existing.SeatIndex == 0))
                    member = member with { ExpiresAt = live.NewVoiceExpiry(member, LiveRoom.Now()), SeatIndex = 0 };
                else if (autoSeatOwner && voiceEntryError is null)
                    member = member with { ExpiresAt = live.NewVoiceExpiry(member, LiveRoom.Now()), SeatIndex = 0 };
                else if (!forceVisibleAdmin && live.HasVoiceLimit && !live.ListenerOnly && !live.UsesVoiceSeats && accountId is not null && voiceEntryError is null)
                    member = member with { ExpiresAt = live.NewVoiceExpiry(member, LiveRoom.Now()) };
                if (communityRestrictedUntil is not null)
                    member = member with { SeatIndex = null, Mic = false, Cam = false, ExpiresAt = null, InTabooVoice = false,
                        CommunityRestrictedUntil = communityRestrictedUntil, SeatBlocked = true };
                if (isRoomReportedByOwner)
                    member = member with
                    {
                        SeatIndex = null,
                        Mic = false,
                        Cam = false,
                        ExpiresAt = null,
                        InTabooVoice = false,
                        SeatBlocked = true
                    };
                if (member.IsRoomOwner) live.OwnerInitialSeatPending = false;
                live.Members[Context.ConnectionId] = member;
                if (live.IsOneToOne && live.CanUseYouTube && live.CinemaMode &&
                    IsPairParticipant(member) && !member.IsHiddenFromListeners)
                {
                    var occupiedSeats = live.CinemaSeats.Values.ToHashSet();
                    var availableSeat = Enumerable.Range(0, live.CinemaSeatCount)
                        .Cast<int?>().FirstOrDefault(index => !occupiedSeats.Contains(index!.Value));
                    if (availableSeat is { } seat)
                    {
                        live.CinemaSeats[member.ConnectionId] = seat;
                        joinedCinemaSeats = new Dictionary<string, int>(live.CinemaSeats);
                    }
                }
                otherParticipantPresent = otherParticipantId is { } otherId &&
                    live.Members.Values.Any(existing => existing.AccountId == otherId);
            }
            await RemoveUnavailableOkey101FlagsAsync(live);
            presence.Track(Context.ConnectionId, room.Id);
            lock (live.Sync)
            {
                live.Name = room.Name;
                live.JoinCode = room.JoinCode;
            }
            if (accountId is { } matchedAccountId)
                okey101Matchmaking.RegisterConnection(matchedAccountId, Context.ConnectionId, room.Id);
            await Groups.AddToGroupAsync(Context.ConnectionId, Group(room.Id));
            if (accountId is { } joinedAccount && okey101Matchmaking.GetTableForAccount(joinedAccount) is { } joinedTable &&
                joinedTable.ContainsPlayerInRoom(joinedAccount, room.Id))
                await BroadcastOkey101Table(joinedTable);
            if (accountId is { } joinedTeamGameAccount &&
                okey101Matchmaking.GetTeamGameTable(joinedTeamGameAccount) is { } joinedTeamGameTable &&
                joinedTeamGameTable.ContainsPlayerInRoom(joinedTeamGameAccount, room.Id))
                await BroadcastTeamGameTable(joinedTeamGameTable);
            if (live.ActiveGame is "backgammon" or "memory-match" &&
                okey101Matchmaking.GetRoomPairGameTable(room.Id, live.ActiveGame) is { } joinedPairGameTable)
                await BroadcastRoomPairGameTable(joinedPairGameTable);
            if (adminBackgroundChanged)
                await Clients.Group(Group(room.Id)).SendAsync("roomAdminBackgroundChanged", adminBackgroundShouldBeEnabled);
            if (!isHiddenFromListeners)
            {
                await Clients.OthersInGroup(Group(room.Id)).SendAsync("memberJoined", member);
            }
            else
                await Clients.OthersInGroup(Group(room.Id)).SendAsync("signalPeerJoined", member.ConnectionId);
            if (joinedCinemaSeats is not null)
                await Clients.Group(Group(room.Id)).SendAsync("cinemaSeatsChanged", joinedCinemaSeats);
            if (live.IsDailyCardRoom && reconnectingOwner is not null)
                await Clients.Group(Group(room.Id)).SendAsync("dailyOwnerReturnChanged", (long?)null);
            if (!isHiddenFromListeners && !otherParticipantPresent && otherParticipantId is { } recipientAccountId &&
                await socialFeatures.IsEnabledAsync(SocialFeatureSettings.NotifyRoomArrivals, Context.ConnectionAborted))
            {
                var notification = new RoomArrivalNotification(Guid.NewGuid(), room.Id, room.Name, room.JoinCode, name, LiveRoom.Now());
                notification = await rooms.RecordRoomArrivalAsync(recipientAccountId, notification);
                await Clients.Group(AccountGroup(recipientAccountId)).SendAsync("privateRoomParticipantJoined", notification, Context.ConnectionAborted);
                push?.Enqueue(recipientAccountId, new WebPushNotification("Özel odaya katılım",
                    $"{name}, “{room.Name}” odasına girdi.", $"arrival:{room.Id:N}"));
            }
            if (live.HasVoiceLimit && !live.ListenerOnly && (!live.UsesVoiceSeats || autoSeatOwner) && accountId is { } balanceAccountId)
                await Clients.Group(AccountGroup(balanceAccountId)).SendAsync("walletBalanceChanged", await wallet.GetBalanceAsync(balanceAccountId));

            var meetingPointView = live.Id == MeetingPoint.RoomId && meetingPointService is not null
                ? await meetingPointService.GetStateAsync(live, Context.ConnectionAborted) : null;
            lock (live.Sync)
            {
                live.CurrentItem ??= room.Queue.FirstOrDefault(x => x.Id == live.Playback.ItemId);
                var tablePeersForSnapshot = member.AccountId is { } tablePeerAccountId &&
                    okey101Matchmaking.GetTableForAccount(tablePeerAccountId) is { } peerInfoTable &&
                    peerInfoTable.ContainsPlayerInRoom(tablePeerAccountId, room.Id)
                    ? okey101Matchmaking.GetTablePeers(tablePeerAccountId) : [];
                var teamGameTableForSnapshot = member.AccountId is { } teamGameTableAccountId &&
                    okey101Matchmaking.GetTeamGameTable(teamGameTableAccountId) is { } teamGameTable &&
                    teamGameTable.ContainsPlayerInRoom(teamGameTableAccountId, room.Id)
                    ? teamGameTable : null;
                var teamGameTablePeersForSnapshot = member.AccountId is { } teamGamePeersAccountId &&
                    teamGameTableForSnapshot is not null
                    ? okey101Matchmaking.GetTeamGameTablePeers(teamGamePeersAccountId) : [];
                var roomPairGameTable = live.ActiveGame is "backgammon" or "memory-match"
                    ? okey101Matchmaking.GetRoomPairGameTable(room.Id, live.ActiveGame) : null;
                var roomPairGamePeers = member.AccountId is { } pairGameAccountId &&
                    roomPairGameTable?.ContainsPlayerInRoom(pairGameAccountId, room.Id) == true
                    ? okey101Matchmaking.GetRoomPairGameTablePeers(pairGameAccountId) : [];
                IReadOnlyList<ChatMessage> roomChat = isAdministrator ? MergeChatHistory(chatHistory, live.Chat) : [];
                return new RoomSnapshot(
                    room.Id, room.Name, room.JoinCode, Context.ConnectionId, live.Members.Values.ToList(),
                    room.Queue, live.CurrentItem, live.Playback, roomChat, LiveRoom.Now(),
                    room.IsPublic, live.CanUseYouTube, room.Category, room.OwnerAccountId, room.CanInvite, room.CanKick,
                    room.IsOneToOne, live.MicrophoneSeats, live.SeatsRequired, live.ActiveGame,
                    roomPairGameTable?.Backgammon?.Snapshot() ?? live.Backgammon?.Snapshot(),
                    roomPairGameTable?.MemoryMatch?.Snapshot() ?? live.MemoryMatch?.Snapshot(), voiceEntryError,
                    live.TabooGame?.ViewFor(Context.ConnectionId),
                    TabooSelections(live), live.TabooBlockedAccounts.ToArray(), live.IsLocked, live.ScreenShare, live.Bots.ToArray(), live.ListenerOnly, room.ThemeId,
                    new Dictionary<string, int>(live.CinemaSeats), live.CinemaSeatCount, live.CinemaMode,
                    member.AccountId is { } cinemaAccount && moderation.IsAdmin(cinemaAccount),
                    live.MicrophoneLocked, live.CameraLocked, room.IsPairVisible, room.AdminBackgroundEnabled,
                    member.AccountId is { } accountForOkey && live.Okey101 is { } okeyMatch ? okeyMatch.Snapshot(accountForOkey) : null,
                    member.AccountId is { } tableAccountIdForSnapshot &&
                        okey101Matchmaking.GetTableForAccount(tableAccountIdForSnapshot) is { } tableForSnapshot &&
                        tableForSnapshot.ContainsPlayerInRoom(tableAccountIdForSnapshot, room.Id)
                        ? tableForSnapshot.Match.Snapshot(tableAccountIdForSnapshot) : null,
                    tablePeersForSnapshot.Select(peer => peer.ConnectionId).ToArray(),
                    live.IsOneToOne ? okey101Matchmaking.GetPairQueue(live.Id) : null,
                    tablePeersForSnapshot,
                    member.AccountId is { } teamGameAccount && teamGameTableForSnapshot is { } activeTeamGameTable
                        ? activeTeamGameTable.Match.Snapshot(teamGameAccount)
                        : member.AccountId is { } groupTeamGameAccount && live.TeamGame is { } teamGame
                            ? teamGame.Snapshot(groupTeamGameAccount) : null,
                    live.IsOneToOne && PrivateTeamGame.IsKnown(live.ActiveGame)
                        ? okey101Matchmaking.GetTeamGamePairQueue(live.Id, live.ActiveGame!) : null,
                    TeamGamePairTable: teamGameTableForSnapshot?.View(),
                    teamGameTablePeersForSnapshot.Select(peer => peer.ConnectionId).ToArray(),
                    teamGameTablePeersForSnapshot,
                    room.IsAdminControlRoom, room.CardKind, room.CardRoomExpiresAt,
                    live.PublicGameParticipants.ToArray(),
                    DailyOwnerReturnUntil: live.IsDailyCardRoom ? live.OwnerReconnectUntil : null,
                    PairGameTable: roomPairGameTable?.View() ??
                        (live.RoomPairGame?.Game == live.ActiveGame ? live.RoomPairGame : null),
                    PairGameQueue: live.IsOneToOne && (live.ActiveGame is "backgammon" or "memory-match")
                        ? okey101Matchmaking.GetRoomPairGameQueue(live.Id, live.ActiveGame!) : null,
                    PairGameTablePeerConnectionIds: roomPairGamePeers.Select(peer => peer.ConnectionId).ToArray(),
                    PairGameTablePeers: roomPairGamePeers,
                    PairGameWaitingPlayers: okey101Matchmaking.GetRoomPairGameWaitingPlayers(),
                    TestGameIds: live.TestGameIds.ToArray(),
                    MeetingPoint: meetingPointView,
                    TruthOrDareBottle: live.TruthOrDareBottle,
                    TruthOrDareGameOpen: live.TruthOrDareGameOpen,
                    PairRoomExpiresAt: live.PairRoomExpiresAt,
                    GroupTwoPlayerMode: live.GroupTwoPlayerMode,
                    Tournament: live.Tournament?.ViewFor(member.AccountId,
                        live.TournamentWatches.TryGetValue(Context.ConnectionId, out var watchedMatch) ? watchedMatch : null),
                    PistiStartAt: live.PistiStartAt,
                    KaraokeMode: live.KaraokeMode,
                    KaraokeSingerConnectionId: live.KaraokeSingerConnectionId,
                    ColorTurn: live.ActiveGame == ColorTurnGame.GameId ? live.ColorTurn?.ViewFor(ColorTurnAccount(live, member)) : null);
            }
        }
        finally
        {
            live.ActivityChange.Release();
        }
    }

    public Task SetYouTubeEnabled(bool enabled) => SetYouTubeEnabledWithPrice(enabled, 0);

    public async Task<int> GetActivityPrice(string activity)
    {
        var (live, me) = Current();
        var privateTeamGame = PrivateTeamGame.IsKnown(activity);
        var availableInRoom = privateTeamGame && live.OwnerAccountId is not null ||
            live.IsOneToOne && !privateTeamGame ||
            activity == "okey101" && live.OwnerAccountId is not null && !live.IsOneToOne;
        if (!availableInRoom ||
            me.AccountId is not { } accountId || !RoomActivityPayments.IsKnown(activity))
            throw new HubException("Etkinlik ücreti bu odada kullanılamıyor.");
        await socialFeatures.ChangeGate.WaitAsync(Context.ConnectionAborted);
        try
        {
            await EnsureActivityFeatureEnabledAsync(live, activity);
            return await activityPayments.QuoteAsync(live.Id, activity, moderation.IsAdmin(accountId));
        }
        catch (Exception exception) when (exception is InvalidOperationException or GoldWalletInsufficientFundsException or GoldTransactionConflictException)
        { throw new HubException(exception.Message); }
        finally { socialFeatures.ChangeGate.Release(); }
    }

    public async Task SetYouTubeEnabledWithPrice(bool enabled, int expectedPrice)
    {
        var (live, me) = Current();
        await socialFeatures.ChangeGate.WaitAsync(Context.ConnectionAborted);
        try
        {
            if (enabled && !await socialFeatures.IsEnabledAsync(SocialFeatureSettings.RoomYouTube, Context.ConnectionAborted))
                throw new HubException("YouTube özelliği yönetici tarafından kapatıldı.");
            await live.ActivityChange.WaitAsync(Context.ConnectionAborted);
            try
            {
                EnsureCurrentMember(live, me);
                if (me.AccountId is not { } accountId || !await CanManageRoomAsync(live, accountId))
                    throw new HubException("YouTube ayarını değiştirme yetkin yok.");
                if (enabled && !live.CanUseYouTube && live.IsOneToOne)
                    await PurchaseActivity(live, accountId, "youtube", expectedPrice);
                if (!enabled && live.CinemaMode)
                    await SetCinemaModeLocked(live, me, false);
                if (!await rooms.SetYouTubeEnabledAsync(live.Id, accountId, enabled))
                    throw new HubException("YouTube ayarını değiştirme yetkin yok.");

                RoomActivity activity;
                LiveMember[] restoredMembers;
                bool karaokeEnded = false;
                lock (live.Sync)
                {
                    restoredMembers = enabled && live.ActiveGame == "taboo" ? live.RestoreTabooVoiceSeats() : [];
                    if (!enabled) PausePlayback(live);
                    if (!enabled && live.KaraokeMode)
                    {
                        karaokeEnded = true;
                        live.KaraokeMode = false;
                        live.KaraokeSingerConnectionId = null;
                    }
                    live.CanUseYouTube = enabled;
                    live.RoomYouTubeEnabled = enabled;
                    if (enabled)
                    {
                        live.ActiveGame = null; live.Backgammon = null; live.MemoryMatch = null; live.RoomPairGame = null;
                        live.TabooGame = null; live.TeamGame = null; live.TabooSelections.Clear();
                        live.ColorTurn = null;
                        live.PublicGameParticipants.Clear();
                        live.Tournament = null; live.GroupTwoPlayerMode = null; live.TournamentWatches.Clear();
                    }
                    activity = new RoomActivity(live.CanUseYouTube, live.ActiveGame, live.Playback, live.Backgammon?.Snapshot(), live.MemoryMatch?.Snapshot());
                }
                if (karaokeEnded)
                    await Clients.Group(Group(live.Id)).SendAsync("karaokeChanged", false, (string?)null);
                await SaveGameCheckpointAsync(live, Context.ConnectionAborted);
                foreach (var member in restoredMembers)
                    await Clients.Group(Group(live.Id)).SendAsync("memberUpdated", member);
                await Clients.Group(Group(live.Id)).SendAsync("roomActivityChanged", activity);
                if (enabled && live.IsGroupRoom)
                {
                    await Clients.Group(Group(live.Id)).SendAsync("groupTwoPlayerModeChanged", (string?)null);
                    await Clients.Group(Group(live.Id)).SendAsync("tournamentChanged", (TournamentView?)null);
                }
                await BroadcastTaboo(live);
            }
            finally { live.ActivityChange.Release(); }
        }
        finally { socialFeatures.ChangeGate.Release(); }
    }

    public Task SetActiveGame(string? game) => SetActiveGameWithPrice(game, 0);

    public async Task SetActiveGameWithPrice(string? game, int expectedPrice)
    {
        var (live, me) = Current();
        if (live.IsPublic && !live.IsGroupRoom)
        {
            if (game != live.ActiveGame)
            {
                if (me.AccountId is not { } adminAccountId ||
                    !await CanManageRoomAsync(live, adminAccountId))
                    throw new HubException("Bu public odanın oyunu yönetici tarafından belirlenmiştir.");
            }
            else
            {
                return;
            }
        }
        var privateTeamGame = PrivateTeamGame.IsKnown(game);
        if ((privateTeamGame && !PrivateTeamGame.IsAllowedInRoom(game, live.OwnerAccountId)) ||
            (!live.IsOneToOne && game is not null &&
             game is not ("taboo" or "backgammon" or "memory-match" or "okey101" or ColorTurnGame.GameId) && !privateTeamGame) ||
            (game is not null && !GameVisibilityService.IsKnown(game)))
            throw new HubException("Bu oyun bu odada kullanılamıyor.");
        if (!live.IsOneToOne && (game == "taboo" || live.ActiveGame == "taboo" && game is null) &&
            !me.IsHost && !me.IsRoomOwner && !me.CanKick)
            throw new HubException("Tabu oyununu yalnızca oda yöneticisi başlatabilir.");
        if (game == "okey101" && !live.IsPublic && (live.OwnerAccountId is null || live.IsOneToOne ||
            !me.IsHost && !me.IsRoomOwner && !me.CanKick))
            throw new HubException("101 Okey'i yalnızca özel oda yöneticisi veya moderatörü açabilir.");
        if (!live.IsOneToOne && (privateTeamGame || PrivateTeamGame.IsKnown(live.ActiveGame)) &&
            (!me.IsHost && !me.IsRoomOwner && !me.CanKick))
            throw new HubException("Takım oyununu yalnızca oda yöneticisi değiştirebilir.");
        if (live.ActiveGame == "okey101" && game is null && !live.IsPublic &&
            !me.IsHost && !me.IsRoomOwner && !me.CanKick)
            throw new HubException("101 Okey'i yalnızca oda yöneticisi veya moderatörü kapatabilir.");

        await socialFeatures.ChangeGate.WaitAsync(Context.ConnectionAborted);
        try
        {
            if (game is not null && !await socialFeatures.IsEnabledAsync(SocialFeatureSettings.RoomGames, Context.ConnectionAborted))
                throw new HubException("Oyunlar yönetici tarafından kapatıldı.");
            await live.ActivityChange.WaitAsync(Context.ConnectionAborted);
            try
            {
                EnsureCurrentMember(live, me);
                if (game == ColorTurnGame.GameId && !SupportsColorTurn(live))
                    throw new HubException("Renk Sırası yalnızca özel odalarda oynanır.");
                if ((game == ColorTurnGame.GameId || live.ActiveGame == ColorTurnGame.GameId) &&
                    (ColorTurnAccount(live, me) is null || !CanManageColorTurn(me)))
                    throw new HubException("Renk Sırası'nı yalnızca oda yöneticisi veya moderatörü değiştirebilir.");
                if (game is not null) await EnsureRoomGameVisibleAsync(live, game);
                if (game is not null && !(await gameVisibility.GetAsync(Context.ConnectionAborted))[game] &&
                    !live.IsTestGameEnabled(game))
                    throw new HubException("Bu oyun şu anda kullanılamıyor.");
                if (game is not null && live.CanUseYouTube &&
                    (me.AccountId is not { } accountId ||
                     !await CanManageRoomAsync(live, accountId)))
                    throw new HubException("YouTube'u kapatıp oyun açmak için oda yöneticisi veya moderatör olmalısın.");
                if (game != live.ActiveGame && live.Tournament is { Started: true, Finished: false } &&
                    !me.IsRoomOwner && !me.CanKick)
                    throw new HubException("Devam eden turnuvayı yalnızca oda yöneticisi kapatabilir.");
                if (game is not (null or ColorTurnGame.GameId) &&
                    (live.IsOneToOne || game == "okey101" || privateTeamGame) && game != live.ActiveGame)
                {
                    if (me.AccountId is not { } payerId) throw new HubException("Etkinlik için üye hesabı gerekli.");
                    await PurchaseActivity(live, payerId, game, expectedPrice);
                }
                if (game is not null && live.CanUseYouTube && live.CinemaMode)
                    await SetCinemaModeLocked(live, me, false);
                if (game is not null && live.CanUseYouTube &&
                    (me.AccountId is not { } managerId || !await rooms.SetYouTubeEnabledAsync(live.Id, managerId, false)))
                    throw new HubException("YouTube'u kapatıp oyun açmak için oda yöneticisi veya moderatör olmalısın.");

                RoomActivity activity;
                LiveMember[] restoredMembers;
                bool karaokeEnded = false;
                string? previousActiveGame;
                Guid? previousAnalyticsMatchId;
                GameAnalyticsParticipant[]? elementAnalyticsPlayers = null;
                Guid? elementAnalyticsMatchId = null;
                lock (live.Sync)
                {
                    previousActiveGame = live.ActiveGame;
                    previousAnalyticsMatchId = live.GameAnalyticsMatchId;
                    restoredMembers = live.ActiveGame == "taboo" && game != "taboo" ? live.RestoreTabooVoiceSeats() : [];
                    if (game is not null && live.CanUseYouTube)
                    {
                        PausePlayback(live);
                        if (live.KaraokeMode)
                        {
                            karaokeEnded = true;
                            live.KaraokeMode = false;
                            live.KaraokeSingerConnectionId = null;
                        }
                        live.CanUseYouTube = false;
                        live.RoomYouTubeEnabled = false;
                    }
                    if (live.ActiveGame != game)
                    {
                        live.Backgammon = null;
                        live.MemoryMatch = null;
                        live.RoomPairGame = null;
                        live.Okey101 = null;
                        live.TabooGame = null;
                        live.TeamGame = null;
                        live.ColorTurn = game == ColorTurnGame.GameId ? new ColorTurnGame(isPairRoom: live.IsOneToOne) : null;
                        live.GroupTwoPlayerMode = null;
                        live.Tournament = null;
                        live.TournamentWatches.Clear();
                        live.TabooSelections.Clear();
                        live.PublicGameParticipants.Clear();
                        live.PistiStartAt = null;
                    }

                    live.ActiveGame = game;
                    activity = new RoomActivity(live.CanUseYouTube, live.ActiveGame, live.Playback, live.Backgammon?.Snapshot(), live.MemoryMatch?.Snapshot());
                    if (game == "element-parkour" && previousActiveGame != game)
                    {
                        var elementPlayers = live.Members.Values
                            .Where(member => member.AccountId is not null)
                            .Select(member => member.AccountId!.Value)
                            .Distinct()
                            .Take(2)
                            .ToArray();
                        var matchId = Guid.NewGuid();
                        presence.RecordTaskGame(TaskTypesForGame(game), elementPlayers, matchId);
                        var members = live.Members.Values.Where(member => member.AccountId is not null)
                            .GroupBy(member => member.AccountId!.Value).Select(group => group.First())
                            .Where(member => elementPlayers.Contains(member.AccountId!.Value)).ToArray();
                        if (members.Length == 2)
                        {
                            elementAnalyticsMatchId = matchId;
                            elementAnalyticsPlayers = AnalyticsPlayers(elementPlayers, members, live.Id)
                                .Select(player => player with { Team = 0 }).ToArray();
                        }
                    }
                }
                if (previousActiveGame != game && previousAnalyticsMatchId is { } abandonedMatchId)
                {
                    if (gameAnalytics is not null)
                        await gameAnalytics.CompleteAsync(abandonedMatchId, null, "abandoned");
                    lock (live.Sync)
                        if (live.GameAnalyticsMatchId == abandonedMatchId)
                        {
                            live.GameAnalyticsMatchId = null;
                            live.GameAnalyticsGame = null;
                        }
                }
                if (elementAnalyticsMatchId is { } elementMatchId && elementAnalyticsPlayers is not null)
                    await RecordGameAnalyticsAsync(elementMatchId, "element-parkour", "oda", live,
                        elementAnalyticsPlayers);
                if (previousActiveGame != game)
                    await SaveGameCheckpointAsync(live, Context.ConnectionAborted);
                if (live.IsOneToOne && previousActiveGame is { } previousPairGame &&
                    PrivateTeamGame.IsKnown(previousPairGame) && previousPairGame != game)
                {
                    if (okey101Matchmaking.RemoveTeamGamePairQueue(live.Id, previousPairGame))
                        await Clients.Group(Group(live.Id)).SendAsync("teamGamePairConsentChanged", (TeamGamePairQueue?)null);
                    if (me.AccountId is { } leavingPairAccount &&
                        okey101Matchmaking.GetTeamGameTable(leavingPairAccount) is { } pairedTeamGameTable)
                    {
                        await pairedTeamGameTable.ChangeGate.WaitAsync(Context.ConnectionAborted);
                        try
                        {
                            if (okey101Matchmaking.RemoveTeamGameTable(pairedTeamGameTable.Id))
                                foreach (var pairedRoomId in pairedTeamGameTable.RoomIds.Distinct())
                                {
                                    await Clients.Group(Group(pairedRoomId)).SendAsync("teamGameChanged", (TeamGameView?)null);
                                    await Clients.Group(Group(pairedRoomId)).SendAsync("teamGamePairTableChanged",
                                        (TeamGamePairTableView?)null, Array.Empty<string>(), Array.Empty<TeamGameTablePeer>());
                                }
                        }
                        finally { pairedTeamGameTable.ChangeGate.Release(); }
                    }
                }
                if (live.IsOneToOne && (previousActiveGame is "backgammon" or "memory-match") &&
                    previousActiveGame != game)
                {
                    if (okey101Matchmaking.RemoveRoomPairGameQueue(live.Id, previousActiveGame))
                    {
                        await Clients.Group(Group(live.Id)).SendAsync("pairGameQueueChanged", (RoomPairGameQueue?)null);
                        await BroadcastPairGameWaitingPlayers();
                    }
                    if (me.AccountId is { } leavingGameAccount &&
                        okey101Matchmaking.GetRoomPairGameTable(leavingGameAccount) is { } pairedRoomGameTable)
                        await StopRoomPairGame(pairedRoomGameTable, live.Id);
                }
                await RemoveUnavailableOkey101FlagsAsync(live);
                if (karaokeEnded)
                    await Clients.Group(Group(live.Id)).SendAsync("karaokeChanged", false, (string?)null);
                foreach (var member in restoredMembers)
                    await Clients.Group(Group(live.Id)).SendAsync("memberUpdated", member);
                await Clients.Group(Group(live.Id)).SendAsync("roomActivityChanged", activity);
                if (game == ColorTurnGame.GameId)
                    await BroadcastColorTurnAsync(live, Clients);
                if (live.IsGroupRoom && previousActiveGame != game)
                {
                    await Clients.Group(Group(live.Id)).SendAsync("groupTwoPlayerModeChanged", (string?)null);
                    await Clients.Group(Group(live.Id)).SendAsync("tournamentChanged", (TournamentView?)null);
                }
                await BroadcastTaboo(live);
            }
            finally { live.ActivityChange.Release(); }
        }
        finally { socialFeatures.ChangeGate.Release(); }
    }

    public async Task SpinTruthOrDareBottle()
    {
        var (live, me) = Current();
        if (live.IsAdminControlRoom || live.IsPublic && !live.IsGroupRoom)
            throw new HubException("Doğruluk Cesaretlik yalnızca özel odalarda oynanabilir.");
        if (!await socialFeatures.IsEnabledAsync(SocialFeatureSettings.RoomGames, Context.ConnectionAborted))
            throw new HubException("Oyunlar yönetici tarafından kapatıldı.");

        TruthOrDareBottleView spin;
        lock (live.Sync)
        {
            EnsureCurrentMember(live, me);
            var now = LiveRoom.Now();
            var voiceMembers = live.Members.Values
                .Where(member => !member.IsAdminMonitor && !member.IsHiddenFromListeners &&
                    live.IsInVoice(member, now))
                .OrderBy(member => member.ConnectionId, StringComparer.Ordinal)
                .ToArray();
            if (!voiceMembers.Any(member => member.ConnectionId == Context.ConnectionId))
                throw new HubException("Şişeyi çevirmek için odanın sesinde olmalısın.");
            if (voiceMembers.Length < 2)
                throw new HubException("Şişeyi çevirmek için odada en az iki kişi olmalı.");

            var previousTarget = live.TruthOrDareBottle?.TargetConnectionId;
            var candidates = voiceMembers.Where(member => member.ConnectionId != previousTarget).ToArray();
            var target = candidates[Random.Shared.Next(candidates.Length)];
            spin = new TruthOrDareBottleView(target.ConnectionId, (live.TruthOrDareBottle?.SpinId ?? 0) + 1);
            live.TruthOrDareBottle = spin;
        }
        await Clients.Group(Group(live.Id)).SendAsync("truthOrDareBottleSpun", spin);
    }

    public async Task SetTruthOrDareGameOpen(bool open)
    {
        var (live, me) = Current();
        if (live.IsAdminControlRoom || live.IsPublic && !live.IsGroupRoom)
            throw new HubException("Doğruluk Cesaretlik yalnızca özel odalarda oynanabilir.");
        await socialFeatures.ChangeGate.WaitAsync(Context.ConnectionAborted);
        try
        {
            if (open && !await socialFeatures.IsEnabledAsync(SocialFeatureSettings.RoomGames, Context.ConnectionAborted))
                throw new HubException("Oyunlar yönetici tarafından kapatıldı.");
            if (open) await EnsureRoomGameVisibleAsync(live, GameVisibilityService.TruthOrDare);
            lock (live.Sync)
            {
                EnsureCurrentMember(live, me);
                live.TruthOrDareGameOpen = open;
            }
            await Clients.Group(Group(live.Id)).SendAsync("truthOrDareGameOpenChanged", open);
        }
        finally { socialFeatures.ChangeGate.Release(); }
    }

    public async Task SetGroupTwoPlayerMode(string mode)
    {
        var (live, me) = Current();
        if (mode is not ("pair" or "league" or "elimination"))
            throw new HubException("Oyun modu geçersiz.");
        var activeGame = live.ActiveGame;
        if (activeGame is not ("backgammon" or "memory-match"))
            throw new HubException("Bu odada turnuva kullanılamıyor.");
        await EnsureActivityFeatureEnabledAsync(live, activeGame);
        var duration = mode != "pair" && live.ActiveGame == "memory-match" && memoryMatchSettings is not null
            ? (await memoryMatchSettings.GetAsync(Context.ConnectionAborted)).RoundDurationSeconds
            : MemoryMatchSettingsService.Defaults.RoundDurationSeconds;
        RoomActivity? startedActivity = null;
        LiveMember[] startedMembers = [];
        await live.ActivityChange.WaitAsync(Context.ConnectionAborted);
        try
        {
            lock (live.Sync)
            {
                EnsureCurrentMember(live, me);
                var actor = live.Members[Context.ConnectionId];
                if (!live.IsGroupRoom || live.IsOneToOne || live.ActiveGame != activeGame)
                    throw new HubException("Bu odada turnuva kullanılamıyor.");
                if (!actor.IsRoomOwner && !actor.CanKick)
                    throw new HubException("Oyun modunu yalnızca oda yöneticisi seçebilir.");
                if (PublicGameIsInProgress(live) || live.Tournament is { Started: true, Finished: false })
                    throw new HubException("Devam eden oyun sırasında mod değiştirilemez.");
                live.GroupTwoPlayerMode = mode;
                live.Tournament = mode == "pair" ? null : new RoomTournament(live.ActiveGame, mode, duration);
                live.TournamentWatches.Clear();
                live.Backgammon = null;
                live.MemoryMatch = null;
                live.PublicGameParticipants.Clear();
                if (mode == "pair" && activeGame == "backgammon")
                {
                    var players = live.Members.Values.Where(member => member.AccountId is not null && CanJoinPublicGame(live, member))
                        .OrderBy(member => member.SeatIndex).Select(member => member.AccountId!.Value).Distinct().ToArray();
                    if (players.Length == 2)
                    {
                        live.PublicGameParticipants.AddRange(players);
                        live.Backgammon = new Backgammon(players[0], players[1], RollDie);
                        startedActivity = new RoomActivity(live.CanUseYouTube, live.ActiveGame, live.Playback,
                            live.Backgammon.Snapshot(), live.MemoryMatch?.Snapshot());
                        startedMembers = live.Members.Values.ToArray();
                    }
                }
            }
            await SaveGameCheckpointAsync(live, Context.ConnectionAborted);
            await Clients.Group(Group(live.Id)).SendAsync("groupTwoPlayerModeChanged", mode);
            await Clients.Group(Group(live.Id)).SendAsync("publicGameParticipantsChanged",
                startedActivity?.Backgammon?.Players ?? Array.Empty<Guid>());
            if (startedActivity is not null)
            {
                await Clients.Group(Group(live.Id)).SendAsync("roomActivityChanged", startedActivity);
                await RecordGameAnalyticsAsync(Guid.NewGuid(), "backgammon", "oda", live,
                    AnalyticsPlayers(startedActivity.Backgammon!.Players, startedMembers, live.Id));
            }
            await RoomTournamentEvents.BroadcastAsync(live, Clients, Context.ConnectionAborted);
        }
        finally { live.ActivityChange.Release(); }
    }

    public async Task JoinTournament(bool join)
    {
        var (live, me) = Current();
        if (me.AccountId is not { } accountId || me.IsGuest)
            throw new HubException("Turnuvaya katılmak için üye hesabı gerekli.");
        await live.ActivityChange.WaitAsync(Context.ConnectionAborted);
        try
        {
            lock (live.Sync)
            {
                EnsureCurrentMember(live, me);
                var actor = live.Members[Context.ConnectionId];
                if (!live.IsGroupRoom || live.Tournament is not { } tournament ||
                    live.ActiveGame != tournament.Game || actor.IsGuest || join && !CanJoinPublicGame(live, actor))
                    throw new HubException("Turnuvaya katılmak için ses koltuğunda olmalısın.");
                try
                {
                    if (join) tournament.Join(new TournamentPlayer(accountId, actor.DisplayName, actor.AvatarId));
                    else tournament.Leave(accountId);
                }
                catch (InvalidOperationException exception) { throw new HubException(exception.Message); }
            }
            await SaveGameCheckpointAsync(live, Context.ConnectionAborted);
            await RoomTournamentEvents.BroadcastAsync(live, Clients, Context.ConnectionAborted);
        }
        finally { live.ActivityChange.Release(); }
    }

    public async Task PrepareTournament()
    {
        var (live, me) = Current();
        var activeGame = live.ActiveGame;
        if (activeGame is not ("backgammon" or "memory-match"))
            throw new HubException("Turnuva bulunamadı.");
        await EnsureActivityFeatureEnabledAsync(live, activeGame);
        await live.ActivityChange.WaitAsync(Context.ConnectionAborted);
        try
        {
            lock (live.Sync)
            {
                EnsureCurrentMember(live, me);
                var actor = live.Members[Context.ConnectionId];
                if (!actor.IsRoomOwner && !actor.CanKick)
                    throw new HubException("Eşleşmeleri yalnızca oda yöneticisi hazırlayabilir.");
                if (!live.IsGroupRoom || live.Tournament is not { } tournament ||
                    live.ActiveGame != activeGame || tournament.Game != activeGame)
                    throw new HubException("Turnuva bulunamadı.");
                var eligible = live.Members.Values.Where(member => member.AccountId is not null &&
                    !member.IsGuest && CanJoinPublicGame(live, member)).Select(member => member.AccountId!.Value).ToHashSet();
                if (tournament.Players.Any(player => !eligible.Contains(player.AccountId)))
                    throw new HubException("Tüm oyuncular eşleşme hazırlanırken ses koltuğunda olmalı.");
                try { tournament.Prepare(); }
                catch (InvalidOperationException exception) { throw new HubException(exception.Message); }
            }
            await SaveGameCheckpointAsync(live, Context.ConnectionAborted);
            await RoomTournamentEvents.BroadcastAsync(live, Clients, Context.ConnectionAborted);
        }
        finally { live.ActivityChange.Release(); }
    }

    public async Task StartTournament()
    {
        var (live, me) = Current();
        var activeGame = live.ActiveGame;
        if (activeGame is not ("backgammon" or "memory-match"))
            throw new HubException("Turnuva bulunamadı.");
        await EnsureActivityFeatureEnabledAsync(live, activeGame);
        await live.ActivityChange.WaitAsync(Context.ConnectionAborted);
        try
        {
            lock (live.Sync)
            {
                EnsureCurrentMember(live, me);
                var actor = live.Members[Context.ConnectionId];
                if (!actor.IsRoomOwner && !actor.CanKick)
                    throw new HubException("Turnuvayı yalnızca oda yöneticisi başlatabilir.");
                if (!live.IsGroupRoom || live.Tournament is not { } tournament ||
                    live.ActiveGame != activeGame || tournament.Game != activeGame)
                    throw new HubException("Turnuva bulunamadı.");
                if (activeGame == "backgammon" && !tournament.HasPreparedMatches)
                    throw new HubException("Önce turnuva eşleşmelerini hazırla.");
                var eligible = live.Members.Values.Where(member => member.AccountId is not null &&
                    !member.IsGuest && CanJoinPublicGame(live, member)).Select(member => member.AccountId!.Value).ToHashSet();
                if (tournament.Players.Any(player => !eligible.Contains(player.AccountId)))
                    throw new HubException("Tüm oyuncular turnuva başlamadan önce ses koltuğunda olmalı.");
                try { tournament.Start(LiveRoom.Now()); }
                catch (InvalidOperationException exception) { throw new HubException(exception.Message); }
            }
            await SaveGameCheckpointAsync(live, Context.ConnectionAborted);
            await RoomTournamentEvents.BroadcastAsync(live, Clients, Context.ConnectionAborted);
        }
        finally { live.ActivityChange.Release(); }
    }

    public async Task WatchTournamentMatch(Guid matchId)
    {
        var (live, me) = Current();
        await live.ActivityChange.WaitAsync(Context.ConnectionAborted);
        try
        {
            TournamentView view;
            lock (live.Sync)
            {
                EnsureCurrentMember(live, me);
                if (!live.IsGroupRoom || live.Tournament is not { } tournament ||
                    live.ActiveGame != tournament.Game || !tournament.CanWatch(me.AccountId, matchId))
                    throw new HubException("Kendi maçın bitene kadar diğer maçları izleyemezsin.");
                live.TournamentWatches[Context.ConnectionId] = matchId;
                view = tournament.ViewFor(me.AccountId, matchId);
            }
            await Clients.Caller.SendAsync("tournamentChanged", view);
        }
        finally { live.ActivityChange.Release(); }
    }

    public Task TournamentRoll(Guid matchId) => ChangeTournament(matchId, "backgammon", (tournament, match, account, now) =>
    {
        var game = match.Backgammon ?? throw new InvalidOperationException("Tavla maçı bulunamadı.");
        game.Roll(account, RollDie);
        if (game.Snapshot().Winner is { } winner) tournament.CompleteGame(match.Id, winner, now);
    });

    public Task TournamentMove(Guid matchId, int from, int to, int die) =>
        ChangeTournament(matchId, "backgammon", (tournament, match, account, now) =>
        {
            var game = match.Backgammon ?? throw new InvalidOperationException("Tavla maçı bulunamadı.");
            game.Move(account, from, to, die);
            if (game.Snapshot().Winner is { } winner) tournament.CompleteGame(match.Id, winner, now);
        });

    public Task TournamentFlip(Guid matchId, int index) =>
        ChangeTournament(matchId, "memory-match", (tournament, match, account, now) =>
        {
            var game = match.MemoryMatch ?? throw new InvalidOperationException("Eşini Bul maçı bulunamadı.");
            if (game.Flip(account, index)) tournament.MarkMismatch(match.Id, now);
            var snapshot = game.Snapshot();
            if (snapshot.Finished) tournament.CompleteGame(match.Id, snapshot.Winner, now);
        });

    private async Task ChangeTournament(Guid matchId, string game,
        Action<RoomTournament, TournamentMatch, Guid, long> change)
    {
        var (live, me) = Current();
        if (me.AccountId is not { } accountId) throw new HubException("Turnuva için üye hesabı gerekli.");
        await live.ActivityChange.WaitAsync(Context.ConnectionAborted);
        try
        {
            lock (live.Sync)
            {
                EnsureCurrentMember(live, me);
                if (!live.IsGroupRoom || live.Tournament is not { Started: true, Finished: false } tournament ||
                    live.ActiveGame != game || tournament.Game != game ||
                    !CanJoinPublicGame(live, live.Members[Context.ConnectionId]))
                    throw new HubException("Turnuva maçı bu odada açık değil.");
                try
                {
                    var match = tournament.GetMatch(matchId);
                    if (match.Finished || !match.Players.Any(player => player.AccountId == accountId))
                        throw new InvalidOperationException("Bu maçta oynayamazsın.");
                    change(tournament, match, accountId, LiveRoom.Now());
                }
                catch (InvalidOperationException exception) { throw new HubException(exception.Message); }
            }
            await SaveGameCheckpointAsync(live, Context.ConnectionAborted);
            await RoomTournamentEvents.BroadcastAsync(live, Clients, Context.ConnectionAborted);
        }
        finally { live.ActivityChange.Release(); }
    }

    public async Task SetPublicGameParticipation(bool participate)
    {
        var (live, me) = Current();
        if (me.AccountId is not { } accountId)
            throw new HubException("Oyuna katılmak için üye hesabı gerekli.");

        string? startGroupGame = null;
        long? pistiStartAt = null;
        bool pistiCountdownChanged = false;
        await live.ActivityChange.WaitAsync(Context.ConnectionAborted);
        try
        {
            Guid[] participants;
            var pairQueueRemoved = false;
            lock (live.Sync)
            {
                EnsureCurrentMember(live, me);
                if ((!live.IsPublic && !live.IsOneToOne) || live.ListenerOnly ||
                    live.ActiveGame is null or "taboo" or "element-parkour")
                    throw new HubException("Oyuncu seçimi bu odada kullanılamıyor.");
                if (live.IsGroupRoom && !live.IsOneToOne &&
                    live.ActiveGame is "backgammon" or "memory-match" && live.GroupTwoPlayerMode != "pair")
                    throw new HubException("Önce iki kişilik oyun modunu seç.");
                if (!live.Members.TryGetValue(Context.ConnectionId, out var current) ||
                    current.AccountId != accountId || !CanJoinPublicGame(live, current))
                    throw new HubException("Oyuna katılmak için ses koltuğunda olmalısın.");

                var seatedAccounts = live.Members.Values
                    .Where(member => member.AccountId is not null && CanJoinPublicGame(live, member))
                    .Select(member => member.AccountId!.Value)
                    .ToHashSet();
                live.PublicGameParticipants.RemoveAll(id => !seatedAccounts.Contains(id));
                var alreadyParticipating = live.PublicGameParticipants.Contains(accountId);
                if (participate && !alreadyParticipating)
                {
                    if (PublicGameIsInProgress(live))
                        throw new HubException("Oyun devam ederken oyuncu seçimi değiştirilemez.");
                    var capacity = live.IsOneToOne ? 1 : PublicGameCapacity(live.ActiveGame);
                    if (live.PublicGameParticipants.Count >= capacity &&
                        !(live.IsPublic && live.ActiveGame == "okey101"))
                        throw new HubException("Oyuncu kontenjanı dolu.");
                    if (live.PublicGameParticipants.Count < capacity)
                    {
                        live.PublicGameParticipants.Add(accountId);
                        if (live.IsGroupRoom && !live.IsOneToOne &&
                            live.ActiveGame is "backgammon" or "memory-match" &&
                            live.PublicGameParticipants.Count == 2)
                            startGroupGame = live.ActiveGame;
                    }
                }
                else if (!participate && alreadyParticipating)
                {
                    if (PublicGameIsInProgress(live))
                        throw new HubException("Oyun devam ederken oyuncu seçiminden ayrılamazsın.");
                    live.PublicGameParticipants.Remove(accountId);
                    if (live.IsOneToOne && (live.ActiveGame is "backgammon" or "memory-match"))
                        pairQueueRemoved = okey101Matchmaking.RemoveRoomPairGameQueue(live.Id, live.ActiveGame);
                }
                if (live.IsGroupRoom && !live.IsOneToOne && live.ActiveGame == "pisti")
                {
                    var previousStartAt = live.PistiStartAt;
                    live.PistiStartAt = live.PublicGameParticipants.Count >= 2 && !PublicGameIsInProgress(live)
                        ? live.PistiStartAt ?? LiveRoom.Now() + 10_000
                        : null;
                    pistiCountdownChanged = previousStartAt != live.PistiStartAt;
                    pistiStartAt = live.PistiStartAt;
                }
                participants = live.PublicGameParticipants.ToArray();
            }

            await Clients.Group(Group(live.Id)).SendAsync("publicGameParticipantsChanged", participants);
            if (pistiCountdownChanged)
                await Clients.Group(Group(live.Id)).SendAsync("pistiStartAtChanged", pistiStartAt);
            if (pairQueueRemoved)
            {
                await Clients.Group(Group(live.Id)).SendAsync("pairGameQueueChanged", (RoomPairGameQueue?)null);
                await BroadcastPairGameWaitingPlayers();
            }
        }
        finally { live.ActivityChange.Release(); }
        if (startGroupGame == "backgammon") await StartBackgammon();
        else if (startGroupGame == "memory-match") await StartMemoryMatch();
    }

    private static int PublicGameCapacity(string? game) =>
        game is "backgammon" or "memory-match" or "draw-guess" or "team-quiz" ? 2 : 4;

    private static bool CanJoinPublicGame(LiveRoom live, LiveMember member) =>
        live.IsOneToOne || member.SeatIndex is not null ||
        live.ActiveGame == "pisti" && !live.SeatsRequired && live.IsInVoice(member, LiveRoom.Now()) ||
        live.ActiveGame == "okey101" && live.IsInVoice(member, LiveRoom.Now());

    private static bool PublicGameIsInProgress(LiveRoom live) =>
        live.Backgammon is { } backgammon && backgammon.Snapshot().Winner is null ||
        live.MemoryMatch is { } memoryMatch && !memoryMatch.Snapshot().Finished ||
        live.Okey101 is { } okey101 && !okey101.Snapshot(Guid.Empty).Finished ||
        live.TeamGame is { IsFinished: false };

    private static Guid[] GetPublicGamePlayers(LiveRoom live, int capacity)
    {
        var seatedAccounts = live.Members.Values
            .Where(member => member.AccountId is not null && CanJoinPublicGame(live, member))
            .Select(member => member.AccountId!.Value)
            .ToHashSet();
        return live.PublicGameParticipants.Where(seatedAccounts.Contains).Take(capacity).ToArray();
    }

    public async Task<MemberLikeState> LikeMember(string targetConnectionId)
    {
        var (live, me) = Current();
        Guid likerAccount;
        Guid targetAccount;
        lock (live.Sync)
        {
            var now = LiveRoom.Now();
            if (!live.Members.TryGetValue(me.ConnectionId, out var current))
                throw new HubException("Önce odaya katılmalısın.");
            if (!live.Members.TryGetValue(targetConnectionId, out var target))
                throw new HubException("Kişi odada bulunamadı.");
            if (LikeIdentity(current) == LikeIdentity(target))
                throw new HubException("Kendini beğenemezsin.");
            if (!live.IsInVoice(target, now))
                throw new HubException("Yalnızca ses alanındaki kişileri beğenebilirsin.");
            likerAccount = current.AccountId ?? throw new HubException("Beğenmek için giriş yapmalısın.");
            targetAccount = target.AccountId ?? throw new HubException("Bu kişi beğenilemiyor.");
        }

        var likes = new MemberLikes(database ?? throw new InvalidOperationException("Beğeni veritabanı yapılandırılmadı."));
        var (record, added) = await likes.AddAsync(likerAccount, targetAccount, Context.ConnectionAborted);
        if (added) foreach (var room in presence.Rooms)
        {
            string[] targetConnections;
            lock (room.Sync)
                targetConnections = room.Members.Values.Where(member => member.AccountId == targetAccount)
                    .Select(member => member.ConnectionId).ToArray();
            foreach (var connectionId in targetConnections)
            {
                var like = new RoomLikeEvent(Guid.NewGuid().ToString("N"), connectionId, record.Likers.Count,
                    me.ConnectionId, likerAccount, record.Likers.ContainsKey(likerAccount.ToString("N")), record.Revision);
                await Clients.Group(Group(room.Id)).SendAsync("roomLike", like, Context.ConnectionAborted);
            }
        }
        if (added)
        {
            await Clients.Group(AccountGroup(targetAccount)).SendAsync("memberLikeCountChanged",
                targetAccount, record.Likers.Count, record.Revision, Context.ConnectionAborted);
            await Clients.Group(MemberLikesGroup(targetAccount)).SendAsync("watchedMemberLikesChanged",
                targetAccount, record.Likers.Count, record.Revision, Context.ConnectionAborted);
            await Clients.Group(AccountGroup(likerAccount)).SendAsync("memberLikedByYou",
                targetAccount, record.Likers.Count, record.Revision, Context.ConnectionAborted);
        }
        return new MemberLikeState(targetConnectionId, record.Likers.Count, true, record.Revision);
    }

    public async Task<WatchedMemberLikeState> WatchMemberLikes(Guid targetAccount)
    {
        if (!Guid.TryParse(Context.User?.FindFirstValue(ClaimTypes.NameIdentifier), out var viewer))
            throw new HubException("Beğenileri görmek için giriş yapmalısın.");
        var sharesRoom = false;
        foreach (var room in presence.Rooms)
        {
            lock (room.Sync)
                sharesRoom = room.Members.Values.Any(member => member.AccountId == viewer) &&
                    room.Members.Values.Any(member => member.AccountId == targetAccount);
            if (sharesRoom) break;
        }
        if (!sharesRoom) throw new HubException("Bu kişiyle aynı odada bulunmalısın.");
        await Groups.AddToGroupAsync(Context.ConnectionId, MemberLikesGroup(targetAccount), Context.ConnectionAborted);
        var likes = new MemberLikes(database ?? throw new InvalidOperationException("Beğeni veritabanı yapılandırılmadı."));
        var record = await likes.GetAsync(targetAccount, Context.ConnectionAborted);
        return new WatchedMemberLikeState(record.Likers.Count, record.Likers.ContainsKey(viewer.ToString("N")), record.Revision);
    }

    public async Task<MemberLikeState[]> GetMemberLikeStates(string? targetConnectionId)
    {
        var (live, me) = Current();
        var liker = me.AccountId ?? throw new HubException("Beğenileri görmek için giriş yapmalısın.");
        LiveMember[] members;
        lock (live.Sync) members = live.Members.Values
            .Where(member => member.AccountId is not null &&
                (targetConnectionId is null || member.ConnectionId == targetConnectionId)).ToArray();
        var likes = new MemberLikes(database ?? throw new InvalidOperationException("Beğeni veritabanı yapılandırılmadı."));
        return await Task.WhenAll(members.Select(async member =>
        {
            var record = await likes.GetAsync(member.AccountId!.Value, Context.ConnectionAborted);
            return new MemberLikeState(member.ConnectionId, record.Likers.Count,
                record.Likers.ContainsKey(liker.ToString("N")), record.Revision);
        }));
    }

    private static string LikeIdentity(LiveMember member) =>
        member.AccountId is { } accountId ? $"account:{accountId:N}" : $"connection:{member.ConnectionId}";

    public async Task StartPrivateTeamGame()
    {
        var (live, me) = Current();
        var directPairPisti = live.IsOneToOne && live.ActiveGame == "pisti";
        var teamGamePairQueueRemoved = false;
        if (live.IsOneToOne && !directPairPisti)
            throw new HubException("İkili odalarda takım oyunu, eşleşme onaylandıktan sonra başlar.");
        if (me.AccountId is not { } accountId)
            throw new HubException("Takım oyunu için üye hesabı gerekli.");
        if (directPairPisti && okey101Matchmaking.GetTeamGameTable(accountId) is not null)
            throw new HubException("Eşleşme maçı devam ederken odada ayrı oyun başlatılamaz.");
        await socialFeatures.ChangeGate.WaitAsync(Context.ConnectionAborted);
        try
        {
            if (!await socialFeatures.IsEnabledAsync(SocialFeatureSettings.RoomGames, Context.ConnectionAborted))
                throw new HubException("Oyunlar yönetici tarafından kapatıldı.");
            var visibleGames = await gameVisibility.GetAsync(Context.ConnectionAborted);
            if (live.ActiveGame is { } activeGame) await EnsureRoomGameVisibleAsync(live, activeGame);
            await live.ActivityChange.WaitAsync(Context.ConnectionAborted);
            try
            {
                PrivateTeamGame game;
                lock (live.Sync)
                {
                    EnsureCurrentMember(live, me);
                    if (directPairPisti && okey101Matchmaking.GetTeamGameTable(accountId) is not null)
                        throw new HubException("Eşleşme maçı devam ederken odada ayrı oyun başlatılamaz.");
                    var restartingFinishedGame = live.TeamGame?.IsFinished == true;
                    if (!PrivateTeamGame.IsAllowedInRoom(live.ActiveGame, live.OwnerAccountId))
                        throw new HubException("Bu takım oyunu yalnızca grup odalarında kullanılabilir.");
                    if (!visibleGames.GetValueOrDefault(live.ActiveGame!) &&
                        !live.TestGameIds.Contains(live.ActiveGame!))
                        throw new HubException("Bu oyun şu anda kullanılamıyor.");
                    if (!directPairPisti && live.IsPublic && !live.IsGroupRoom && live.ActiveGame == "pisti"
                        ? !CanJoinPublicGame(live, live.Members[Context.ConnectionId])
                        : !directPairPisti && !me.IsHost && !me.IsRoomOwner && !me.CanKick)
                        throw new HubException("Takım oyununu yalnızca oda yöneticisi başlatabilir.");
                    if (live.TeamGame is { } currentGame && !(live.IsPublic && live.ActiveGame == "pisti" && currentGame.IsFinished))
                    {
                        if (!currentGame.IsFinished)
                            throw new HubException("Takım oyunu zaten devam ediyor.");
                        live.TeamGame = currentGame.Restart();
                        game = live.TeamGame;
                    }
                    else
                    {
                        var capacity = directPairPisti ? 2 : PublicGameCapacity(live.ActiveGame);
                        var players = directPairPisti
                            ? live.Members.Values
                                .Where(member => member.AccountId is not null)
                                .OrderBy(member => member.IsHost ? 0 : 1)
                                .ThenBy(member => member.AccountId)
                                .Select(member => member.AccountId!.Value)
                                .Distinct()
                                .Take(2)
                                .ToArray()
                            : live.IsPublic
                                ? GetPublicGamePlayers(live, capacity)
                                : live.Members.Values
                                .Where(member => member.AccountId is not null)
                                .OrderBy(member => member.IsHost ? 0 : 1)
                                .ThenBy(member => member.AccountId)
                                .Select(member => member.AccountId!.Value)
                                .Distinct()
                                .Take(capacity)
                                .ToArray();
                        if (directPairPisti && players.Length != 2)
                            throw new HubException("İkili Pişti için iki oyuncunun da odada olması gerekiyor.");
                        if (!restartingFinishedGame && live.IsGroupRoom && live.ActiveGame == "pisti" &&
                            (live.PistiStartAt is not { } pistiStartAt || pistiStartAt > LiveRoom.Now()))
                            throw new HubException("Pişti geri sayımı bitene kadar beklemelisin.");
                        if (live.IsGroupRoom && live.ActiveGame == "pisti" && players.Length is < 2 or > 4)
                            throw new HubException("Pişti için iki, üç veya dört oyuncunun katılması gerekiyor.");
                        if (live.IsPublic && !live.IsGroupRoom && live.ActiveGame == "pisti" && players.Length is not (2 or 4))
                            throw new HubException("Pişti için iki veya dört oyuncunun katılması gerekiyor.");
                        if (live.IsPublic && live.ActiveGame != "pisti" && players.Length != capacity)
                            throw new HubException($"Oyuna başlamak için {capacity} oyuncunun katılması gerekiyor.");
                        try { game = PrivateTeamGame.Create(live.ActiveGame!, players); }
                        catch (InvalidOperationException exception) { throw new HubException(exception.Message); }
                        live.TeamGame = game;
                    }
                    live.PistiStartAt = null;
                    if (directPairPisti)
                        teamGamePairQueueRemoved = okey101Matchmaking.RemoveTeamGamePairQueue(live.Id, "pisti");
                }
                Guid[] participants;
                lock (live.Sync) participants = live.Members.Values.Where(member =>
                    member.AccountId is { } id && game.ContainsPlayer(id)).Select(member => member.AccountId!.Value).Distinct().ToArray();
                var matchId = Guid.NewGuid();
                live.GameAnalyticsMatchId = matchId;
                GameAnalyticsParticipant[] analyticsPlayers;
                lock (live.Sync)
                {
                    var members = live.Members.Values.Where(member => member.AccountId is not null).ToArray();
                    analyticsPlayers = AnalyticsPlayers(game.Players, members, live.Id, assignTeams: true);
                }
                await RecordGameAnalyticsAsync(matchId, game.Game, "oda", live, analyticsPlayers);
                presence.RecordTaskGame(TaskTypesForGame(game.Game), participants, Guid.NewGuid(), live.Id, game.Game);
                if (live.IsPublic && live.ActiveGame == "pisti")
                    await RemoveUnavailableOkey101FlagsAsync(live);
                if (teamGamePairQueueRemoved)
                    await Clients.Group(Group(live.Id)).SendAsync("teamGamePairConsentChanged", (TeamGamePairQueue?)null);
                await Clients.Group(Group(live.Id)).SendAsync("pistiStartAtChanged", (long?)null);
                await BroadcastTeamGame(live, game);
            }
            finally { live.ActivityChange.Release(); }
        }
        finally { socialFeatures.ChangeGate.Release(); }
    }

    public async Task SetPrivateTeamGamePairConsent(string game, bool consent)
    {
        var (live, me) = Current();
        if (!live.IsOneToOne || !PrivateTeamGame.IsKnown(game) || live.ActiveGame != game)
            throw new HubException("Bu takım oyunu ikili eşleşme için seçili değil.");
        if (me.AccountId is not { } accountId)
            throw new HubException("Eşleşme için üye hesabı gerekli.");
        if (consent)
        {
            await EnsureRoomGameVisibleAsync(live, game);
            if (!await socialFeatures.IsEnabledAsync(SocialFeatureSettings.RoomGames, Context.ConnectionAborted))
                throw new HubException("Oyunlar yönetici tarafından kapatıldı.");
            if (!(await gameVisibility.GetAsync(Context.ConnectionAborted)).GetValueOrDefault(game) &&
                !live.IsTestGameEnabled(game))
                throw new HubException("Bu oyun şu anda kullanılamıyor.");
        }

        await live.ActivityChange.WaitAsync(Context.ConnectionAborted);
        try
        {
            Guid[] players;
            RoomPairGamePlayer[] roomMembers;
            lock (live.Sync)
            {
                EnsureCurrentMember(live, me);
                if (consent && game == "pisti" && live.TeamGame is { IsFinished: false })
                    throw new HubException("Oda içindeki Pişti devam ederken eşleşme kuyruğuna katılamazsın.");
                players = live.Members.Values.Where(member => member.AccountId is not null)
                    .Select(member => member.AccountId!.Value).Distinct().ToArray();
                roomMembers = live.Members.Values
                    .Where(member => member.AccountId is not null)
                    .GroupBy(member => member.AccountId!.Value)
                    .Select(group => group.First())
                    .Select(member => new RoomPairGamePlayer(
                        member.AccountId!.Value, member.DisplayName, member.AvatarId))
                    .ToArray();
                if (consent && players.Length != 2)
                    throw new HubException("İkili oda eşleşmesi için iki oyuncu odada olmalı.");
            }

            TeamGamePairQueue? queue;
            try { queue = okey101Matchmaking.SetTeamGamePairConsent(live.Id, game, players, accountId, consent, roomMembers); }
            catch (InvalidOperationException exception) { throw new HubException(exception.Message); }
            await Clients.Group(Group(live.Id)).SendAsync("teamGamePairConsentChanged", queue);
            if (!consent || queue?.ConsentedPlayerIds.Length != 2) return;

            var table = okey101Matchmaking.ConsumeOpposingTeamGamePair(live.Id, game);
            if (table is null) return;
            presence.RecordTaskGame(TaskTypesForGame(game), table.PlayerIds, table.Id);
            foreach (var pairedRoomId in table.RoomIds.Distinct())
                await Clients.Group(Group(pairedRoomId)).SendAsync("teamGamePairConsentChanged", (TeamGamePairQueue?)null);
            await BroadcastTeamGameTable(table);
        }
        finally { live.ActivityChange.Release(); }
    }

    public async Task SetTeamGamePairReady(string game, bool ready)
    {
        var (live, me) = Current();
        if (!live.IsOneToOne || !PrivateTeamGame.IsKnown(game) ||
            me.AccountId is not { } accountId)
            throw new HubException("Bu takım eşleşmesinde hazırlık verilemiyor.");
        var table = okey101Matchmaking.GetTeamGameTable(accountId);
        if (table is null || table.Game != game || !table.ContainsPlayerInRoom(accountId, live.Id))
            throw new HubException("Aktif takım oyunu eşleşmesi bulunamadı.");

        await table.ChangeGate.WaitAsync(Context.ConnectionAborted);
        try
        {
            if (okey101Matchmaking.GetTeamGameTable(accountId) != table)
                throw new HubException("Takım eşleşmesi artık geçerli değil.");
            lock (live.Sync)
            {
                EnsureCurrentMember(live, me);
                if (live.ActiveGame != game)
                    throw new HubException("Takım oyunu bu odada açık değil.");
            }

            bool countdownStarted;
            try { countdownStarted = okey101Matchmaking.SetTeamGameTableReady(accountId, live.Id, game, ready); }
            catch (InvalidOperationException exception) { throw new HubException(exception.Message); }
            await BroadcastTeamGameTable(table);
            if (!countdownStarted) return;

            for (var seconds = 2; seconds >= 1; seconds--)
            {
                await Task.Delay(TimeSpan.FromSeconds(1));
                table.SetCountdown(seconds);
                await BroadcastTeamGameTable(table);
            }
            await Task.Delay(TimeSpan.FromSeconds(1));
            table.StartGame();
            if (table.TryMarkAnalyticsRecorded())
            {
                var firstRoom = presence.ForRoom(table.RoomIds[0]) ?? live;
                await RecordGameAnalyticsAsync(table.Id, game, "takım-eşleşmesi", firstRoom,
                    table.Players.Select((player, index) => new GameAnalyticsParticipant(
                        player.AccountId, player.DisplayName, table.RoomIds[index], index % 2)).ToArray());
            }
            presence.RecordTaskGame(TaskTypesForGame(game), table.PlayerIds, table.Id);
            await BroadcastTeamGameTable(table);
        }
        finally { table.ChangeGate.Release(); }
    }

    public async Task RematchTeamGamePairGame(string game)
    {
        var (live, me) = Current();
        if (!live.IsOneToOne || !PrivateTeamGame.IsKnown(game) ||
            me.AccountId is not { } accountId)
            throw new HubException("Bu takım eşleşmesinde yeniden rakip aranamaz.");
        var table = okey101Matchmaking.GetTeamGameTable(accountId);
        if (table is null || table.Game != game || !table.ContainsPlayerInRoom(accountId, live.Id))
            throw new HubException("Aktif takım oyunu eşleşmesi bulunamadı.");

        await table.ChangeGate.WaitAsync(Context.ConnectionAborted);
        try
        {
            if (okey101Matchmaking.GetTeamGameTable(accountId) != table)
                throw new HubException("Takım eşleşmesi artık geçerli değil.");
            if (table.Started || table.Countdown is not null)
                throw new HubException("Oyun başlamak üzere; yeniden eşleşemezsin.");
            if (DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() < table.RematchAvailableAt)
                throw new HubException("Yeniden eşleşme için geri sayımın bitmesini bekle.");
            if (!okey101Matchmaking.RemoveTeamGameTable(table.Id))
                throw new HubException("Takım eşleşmesi artık geçerli değil.");

            foreach (var pairedRoomId in table.RoomIds.Distinct())
            {
                await Clients.Group(Group(pairedRoomId)).SendAsync("teamGameChanged", (TeamGameView?)null);
                await Clients.Group(Group(pairedRoomId)).SendAsync("teamGamePairTableChanged",
                    (TeamGamePairTableView?)null, Array.Empty<string>(), Array.Empty<TeamGameTablePeer>());
            }
        }
        finally { table.ChangeGate.Release(); }
        await SetPrivateTeamGamePairConsentAfterRematch(live, me, game);
    }

    private async Task SetPrivateTeamGamePairConsentAfterRematch(LiveRoom live, LiveMember me, string game)
    {
        if (me.AccountId is not { } accountId) return;
        Guid[] players;
        RoomPairGamePlayer[] roomMembers;
        lock (live.Sync)
        {
            players = live.Members.Values.Where(member => member.AccountId is not null)
                .Select(member => member.AccountId!.Value).Distinct().ToArray();
            roomMembers = live.Members.Values.Where(member => member.AccountId is not null)
                .GroupBy(member => member.AccountId!.Value)
                .Select(group => group.First())
                .Select(member => new RoomPairGamePlayer(member.AccountId!.Value, member.DisplayName, member.AvatarId))
                .ToArray();
        }
        if (players.Length != 2) return;
        var queue = okey101Matchmaking.SetTeamGamePairConsent(live.Id, game, players, accountId, true, roomMembers);
        await Clients.Group(Group(live.Id)).SendAsync("teamGamePairConsentChanged", queue);
    }

    public Task BidPrivateTeamGame(int? bid) =>
        ChangePrivateTeamGame((game, accountId) => game.Bid(accountId, bid));

    public Task ChoosePrivateTeamGameTrump(string suit) =>
        ChangePrivateTeamGame((game, accountId) => game.ChooseTrump(accountId, suit));

    public Task PlayPrivateTeamGameCard(string cardId) =>
        ChangePrivateTeamGame((game, accountId) => game.PlayBatakCard(accountId, cardId));

    public Task AdvancePrivateTeamGameRound() =>
        ChangePrivateTeamGame((game, accountId) => game.AdvanceBatakRound(accountId));

    public Task PlayPrivateTeamPistiCard(string cardId) =>
        ChangePrivateTeamGame((game, accountId) => game.PlayPistiCard(accountId, cardId));

    public Task AddPrivateTeamDrawingStroke(DrawingStrokeView stroke) =>
        ChangePrivateTeamGame((game, accountId) => game.AddDrawingStroke(accountId, stroke));

    public Task ClearPrivateTeamDrawing() =>
        ChangePrivateTeamGame((game, accountId) => game.ClearDrawing(accountId));

    public Task GuessPrivateTeamDrawing(string guess) =>
        ChangePrivateTeamGame((game, accountId) => game.GuessDrawing(accountId, guess));

    public Task AnswerPrivateTeamQuiz(int option) =>
        ChangePrivateTeamGame((game, accountId) => game.AnswerQuiz(accountId, option));

    public Task AdvancePrivateTeamQuiz() =>
        ChangePrivateTeamGame((game, accountId) => game.AdvanceQuiz(accountId));

    public Task RollPrivateTeamLudo() =>
        ChangePrivateTeamGame((game, accountId) => game.RollLudo(accountId));

    public Task MovePrivateTeamLudo(int token) =>
        ChangePrivateTeamGame((game, accountId) => game.MoveLudo(accountId, token));

    public Task SubmitPrivateWordChain(string word) =>
        ChangePrivateTeamGame((game, accountId) => game.SubmitWord(accountId, word));

    private async Task ChangePrivateTeamGame(Action<PrivateTeamGame, Guid> change)
    {
        var (live, me) = Current();
        if (me.AccountId is not { } accountId)
            throw new HubException("Takım oyunu için üye hesabı gerekli.");
        if (live.IsOneToOne && okey101Matchmaking.GetTeamGameTable(accountId) is { } table)
        {
            if (!table.ContainsPlayerInRoom(accountId, live.Id) || table.Game != live.ActiveGame)
                throw new HubException("Aktif takım oyunu eşleşmesi bulunamadı.");
            await table.ChangeGate.WaitAsync(Context.ConnectionAborted);
            try
            {
                EnsureCurrentMember(live, me);
                if (live.ActiveGame != table.Game || okey101Matchmaking.GetTeamGameTable(accountId) != table)
                    throw new HubException("Bu takım oyunu eşleşmesi artık etkin değil.");
                if (!table.Started)
                    throw new HubException("İki odadaki tüm oyuncular başlatmayı onaylamadan hamle yapılamaz.");
                try { change(table.Match, accountId); }
                catch (InvalidOperationException exception) { throw new HubException(exception.Message); }
                catch (ArgumentException exception) { throw new HubException(exception.Message); }
                if (table.Match.IsFinished)
                {
                    table.FinishRound(table.Match.WinningTeam);
                    foreach (var pairedRoomId in table.RoomIds.Distinct())
                        await Clients.Group(Group(pairedRoomId)).SendAsync("teamGameChanged", (TeamGameView?)null);
                }
                await BroadcastTeamGameTable(table);
            }
            finally { table.ChangeGate.Release(); }
            return;
        }
        if (live.IsOneToOne && live.ActiveGame is not ("pisti" or "draw-guess" or "team-quiz"))
            throw new HubException("Aktif takım oyunu eşleşmesi bulunamadı.");
        await live.ActivityChange.WaitAsync(Context.ConnectionAborted);
        try
        {
            PrivateTeamGame game;
            lock (live.Sync)
            {
                if (live.IsClosed || !PrivateTeamGame.IsAllowedInRoom(live.ActiveGame, live.OwnerAccountId) ||
                    !live.Members.TryGetValue(Context.ConnectionId, out var current) || current.AccountId != accountId)
                    throw new HubException("Takım oyunu bu odada açık değil.");
                game = live.TeamGame ?? throw new HubException("Önce oda yöneticisi oyunu başlatmalı.");
                try { change(game, accountId); }
                catch (InvalidOperationException exception) { throw new HubException(exception.Message); }
                catch (ArgumentException exception) { throw new HubException(exception.Message); }
            }
            await BroadcastTeamGame(live, game);
        }
        finally { live.ActivityChange.Release(); }
    }

    private async Task BroadcastTeamGame(LiveRoom live, PrivateTeamGame game)
    {
        LiveMember[] recipients;
        lock (live.Sync)
            recipients = live.Members.Values.Where(member => member.AccountId is not null).ToArray();
        foreach (var member in recipients)
            await Clients.Client(member.ConnectionId).SendAsync("teamGameChanged", game.Snapshot(member.AccountId!.Value));
    }

    private async Task BroadcastTeamGameTable(TeamGameTable table)
    {
        foreach (var roomId in table.RoomIds.Distinct())
        {
            await Clients.Group(Group(roomId)).SendAsync("teamGamePairTableChanged",
                table.View(), Array.Empty<string>(), Array.Empty<TeamGameTablePeer>());
        }
        if (!table.Started) return;
        foreach (var playerId in table.PlayerIds)
        {
            if (!table.Connections.TryGetValue(playerId, out var connections)) continue;
            var peers = okey101Matchmaking.GetTeamGameTablePeers(playerId);
            foreach (var connectionId in connections.Keys)
                await Clients.Client(connectionId).SendAsync("teamGameChanged", table.Match.Snapshot(playerId),
                    peers.Select(peer => peer.ConnectionId).ToArray(), peers);
        }
    }

    private Task BroadcastPairGameWaitingPlayers() =>
        Clients.All.SendAsync("pairGameWaitingPlayersChanged", okey101Matchmaking.GetRoomPairGameWaitingPlayers());

    private async Task BroadcastRoomPairGameTable(RoomPairGameTable table)
    {
        var backgammon = table.Backgammon?.Snapshot();
        var memoryMatch = table.MemoryMatch?.Snapshot();
        foreach (var roomId in table.RoomIds.Distinct())
        {
            if (backgammon is not null)
                await Clients.Group(Group(roomId)).SendAsync("backgammonChanged", backgammon);
            if (memoryMatch is not null)
                await Clients.Group(Group(roomId)).SendAsync("memoryMatchChanged", memoryMatch);
            await Clients.Group(Group(roomId)).SendAsync("pairGameTableChanged", table.View(),
                Array.Empty<string>(), Array.Empty<Okey101TablePeer>());
        }
        foreach (var player in table.Players)
        {
            var peers = okey101Matchmaking.GetRoomPairGameTablePeers(player.AccountId);
            if (!table.Connections.TryGetValue(player.AccountId, out var connections)) continue;
            foreach (var connectionId in connections.Keys)
                await Clients.Client(connectionId).SendAsync("pairGameTableChanged", table.View(),
                    peers.Select(peer => peer.ConnectionId).ToArray(), peers);
        }
    }

    private async Task FinishRoomPairGameRound(RoomPairGameTable table, int? winner)
    {
        table.FinishRound(winner);
        await BroadcastRoomPairGameTable(table);
    }

    private async Task StopRoomPairGame(RoomPairGameTable table, Guid changedRoomId)
    {
        await table.ChangeGate.WaitAsync(Context.ConnectionAborted);
        try
        {
            if (!okey101Matchmaking.RemoveRoomPairGameTable(table.Id)) return;
            foreach (var roomId in table.RoomIds.Distinct())
            {
                var room = presence.ForRoom(roomId);
                if (room is not null && roomId != changedRoomId)
                {
                    RoomActivity activity;
                    lock (room.Sync)
                    {
                        if (room.ActiveGame == table.Game)
                        {
                            room.ActiveGame = null;
                            room.Backgammon = null;
                            room.MemoryMatch = null;
                            room.RoomPairGame = null;
                            room.PublicGameParticipants.Clear();
                        }
                        activity = new RoomActivity(room.CanUseYouTube, room.ActiveGame, room.Playback,
                            room.Backgammon?.Snapshot(), room.MemoryMatch?.Snapshot());
                    }
                    await Clients.Group(Group(roomId)).SendAsync("roomActivityChanged", activity);
                    await Clients.Group(Group(roomId)).SendAsync("publicGameParticipantsChanged", Array.Empty<Guid>());
                }
                await Clients.Group(Group(roomId)).SendAsync("pairGameTableChanged",
                    (RoomPairGameView?)null, Array.Empty<string>(), Array.Empty<Okey101TablePeer>());
            }
        }
        finally { table.ChangeGate.Release(); }
    }

    public async Task StartOkey101(int expectedMatchFee, int expectedOwnCharge)
    {
        var (live, me) = Current();
        await EnsureRoomGameVisibleAsync(live, "okey101");
        if (me.AccountId is not { } accountId)
            throw new HubException("Eşli 101 Okey için üye hesabı gerekli.");
        await live.ActivityChange.WaitAsync(Context.ConnectionAborted);
        try
        {
            Guid[] players;
            lock (live.Sync)
            {
                EnsureCurrentMember(live, me);
                if (live.ActiveGame != "okey101" || live.IsOneToOne ||
                    live.OwnerAccountId is null && !live.IsPublic)
                    throw new HubException("101 Okey bu odada açık değil.");
                if (!me.IsHost && !me.IsRoomOwner && !me.CanKick)
                    throw new HubException("Yeni karşılaşmayı yalnızca oda yöneticisi başlatabilir.");
                players = live.IsPublic
                    ? GetPublicGamePlayers(live, 4)
                    : live.Members.Values
                        .Where(member => member.AccountId is not null)
                        .OrderBy(member => member.SeatIndex ?? int.MaxValue)
                        .ThenBy(member => member.ConnectionId, StringComparer.Ordinal)
                        .Select(member => member.AccountId!.Value)
                        .Distinct()
                        .Take(4)
                        .ToArray();
                if (players.Length != 4)
                    throw new HubException("Eşli 101 Okey için aynı odada dört farklı üye bulunmalı.");
                if (live.Okey101 is not null && !live.Okey101.Snapshot(accountId).Finished)
                    throw new HubException("101 Okey karşılaşması zaten devam ediyor.");
            }

            var tariffs = await socialFeatures.GetEffectiveOperationTariffsAsync(Context.ConnectionAborted);
            if (tariffs.Okey101Match != expectedMatchFee)
                throw new HubException("Eşleşme ücreti değişti; güncel ücreti görüp tekrar başlat.");
            if (expectedOwnCharge != 0 && expectedOwnCharge != expectedMatchFee)
                throw new HubException("Eşleşme onayı geçersiz; güncel ücreti görüp tekrar başlat.");
            var rules = await okey101Settings.GetAsync(Context.ConnectionAborted);
            var orderedPlayers = players.OrderBy(id => id).ToArray();
            var match = new Okey101Match(orderedPlayers, RandomNumberGenerator.GetInt32(4), rules);
            var matchId = Guid.NewGuid();
            var attempted = orderedPlayers
                .Where(player => tariffs.Okey101Match > 0 && !moderation.IsAdmin(player))
                .ToList();
            LiveMember[] recipients = [];
            try
            {
                if (attempted.Count > 0)
                    await wallet.BeginMatchPaymentBatchAsync(matchId, attempted);
                foreach (var player in orderedPlayers)
                {
                    if (tariffs.Okey101Match == 0 || moderation.IsAdmin(player)) continue;
                    await wallet.ReserveMatchPaymentAsync(player, matchId, tariffs.Okey101Match,
                        player == accountId ? expectedOwnCharge : expectedMatchFee);
                }
                foreach (var player in attempted)
                    await wallet.CaptureMatchPaymentAsync(player, matchId);
                lock (live.Sync)
                {
                    EnsureCurrentMember(live, me);
                    live.Okey101 = match;
                    recipients = live.Members.Values.Where(member => member.AccountId is not null).ToArray();
                }
                foreach (var recipient in recipients)
                    if (recipient.AccountId is { } recipientId)
                        await Clients.Client(recipient.ConnectionId).SendAsync("okey101Changed", match.Snapshot(recipientId));
                if (attempted.Count > 0)
                    await wallet.CommitMatchPaymentBatchAsync(matchId);
            }
            catch (Exception exception)
            {
                lock (live.Sync)
                    if (ReferenceEquals(live.Okey101, match))
                        live.Okey101 = null;
                await RefundMatchPaymentsAsync(attempted, matchId);
                if (exception is GoldWalletInsufficientFundsException or GoldTransactionConflictException)
                    throw new HubException(exception.Message);
                throw;
            }

            presence.RecordTaskGame(["okey101"], orderedPlayers, matchId, live.Id, "okey101");
            LiveMember[] okeyMembers;
            lock (live.Sync) okeyMembers = live.Members.Values.Where(member => member.AccountId is not null).ToArray();
            await RecordGameAnalyticsAsync(matchId, "okey101", "oda", live,
                AnalyticsPlayers(orderedPlayers, okeyMembers, live.Id).Select(player => player with { Team = null }).ToArray());
        }
        finally { live.ActivityChange.Release(); }
    }

    public Task DrawOkey101FromStock() => ChangeOkey101((match, accountId) => match.CurrentRound.DrawFromStock(accountId));
    public Task TakeOkey101Discard() => ChangeOkey101((match, accountId) => match.CurrentRound.TakeLastDiscard(accountId));
    public Task OpenOkey101(bool pairs, IReadOnlyList<IReadOnlyList<Okey101MoveTile>> groups) =>
        ChangeOkey101((match, accountId) => match.CurrentRound.Open(accountId, pairs, groups));
    public Task PlayOkey101Meld(IReadOnlyList<Okey101MoveTile> tiles) =>
        ChangeOkey101((match, accountId) => match.CurrentRound.PlayMeld(accountId, tiles));
    public Task AddOkey101ToMeld(int meldIndex, IReadOnlyList<Okey101MoveTile> tiles) =>
        ChangeOkey101((match, accountId) => match.CurrentRound.AddToMeld(accountId, meldIndex, tiles));
    public Task DiscardOkey101(int tileId) =>
        ChangeOkey101((match, accountId) => match.CurrentRound.Discard(accountId, tileId));
    public Task AdvanceOkey101Round() =>
        ChangeOkey101((match, accountId) => match.AdvanceRound(accountId));

    public Task PostOkey101Flag(int expectedPrice) => PostTeamGameFlag("okey101", expectedPrice);

    public async Task PostTeamGameFlag(string game, int expectedPrice)
    {
        var (live, me) = Current();
        if (game != "cinema" && game != "okey101" && !PrivateTeamGame.IsKnown(game))
            throw new HubException("Bu oyun için eşleşme bayrağı kullanılamıyor.");
        if (me.AccountId is not { } accountId)
            throw new HubException("Bayrak göndermek için üye hesabı gerekli.");
        if (!(game == "cinema" ? live.IsGroupRoom && !live.IsOneToOne : live.IsPrivateGroupRoom) || live.IsAdminControlRoom ||
            !me.IsRoomOwner && !me.CanKick)
            throw new HubException("Bayrağı yalnızca oda sahibi veya moderatörü gönderebilir.");
        await live.ActivityChange.WaitAsync(Context.ConnectionAborted);
        try
        {
            await okey101Matchmaking.FlagChange.WaitAsync(Context.ConnectionAborted);
            try
            {
                EnsureCurrentMember(live, me);
                if (!presence.IsGameFlagAvailable(live.Id, game))
                    throw new HubException("Oda kapalı, dolu veya bu oyun odada açık değil.");
                if (okey101Matchmaking.HasFlag(live.Id))
                    throw new HubException("Bu oda için bayrak zaten açık.");
                var tariffs = await socialFeatures.GetEffectiveOperationTariffsAsync(Context.ConnectionAborted);
                var price = game == "cinema" || moderation.IsAdmin(accountId) ? 0 : tariffs.Okey101Flag;
                if (price != expectedPrice)
                    throw new HubException("Bayrak ücreti değişti; güncel ücreti onaylayıp tekrar dene.");
                if (price > 0)
                    await wallet.DebitAsync(accountId, price,
                        $"team-game-flag:{live.Id:N}:{game}:{accountId:N}",
                        $"{game} eşleşme bayrağı");
                EnsureCurrentMember(live, me);
                var flag = okey101Matchmaking.PostFlag(live.Id, live.Name, live.JoinCode, accountId, me.DisplayName, game);
                if (flag is null)
                    throw new HubException("Bu oda için bayrak zaten açık.");
            }
            finally { okey101Matchmaking.FlagChange.Release(); }
        }
        finally { live.ActivityChange.Release(); }
        await Clients.All.SendAsync("okey101FlagsChanged");
    }

    public async Task CancelOkey101Flag()
    {
        var (live, me) = Current();
        if (me.AccountId is not { } accountId)
            throw new HubException("Bayrak için üye hesabı gerekli.");
        await okey101Matchmaking.FlagChange.WaitAsync(Context.ConnectionAborted);
        try
        {
            EnsureCurrentMember(live, me);
            var isManager = me.IsRoomOwner || me.CanKick;
            var cinemaFlag = okey101Matchmaking.GetFlags().Any(flag => flag.RoomId == live.Id && flag.Game == "cinema");
            if (!isManager || !(cinemaFlag ? live.IsGroupRoom && !live.IsOneToOne : live.IsPrivateGroupRoom) || live.IsAdminControlRoom)
                throw new HubException("Bayrağı yalnızca oda sahibi veya moderatörü kaldırabilir.");
            if (!okey101Matchmaking.CancelFlag(live.Id, accountId, isRoomManager: isManager))
                throw new HubException("Bu odanın bayrağı bulunamadı.");
        }
        finally { okey101Matchmaking.FlagChange.Release(); }
        await Clients.All.SendAsync("okey101FlagsChanged");
    }

    public async Task SetOkey101PairConsent(bool consent, int? approvedMaximum)
    {
        var (live, me) = Current();
        if (!live.IsOneToOne)
            throw new HubException("Bu onay yalnızca ikili odalar içindir.");
        if (me.AccountId is not { } accountId)
            throw new HubException("Onay için üye hesabı gerekli.");
        if (consent)
        {
            await EnsureRoomGameVisibleAsync(live, "okey101");
            if (!await socialFeatures.IsEnabledAsync(SocialFeatureSettings.RoomGames, Context.ConnectionAborted) ||
                !(await gameVisibility.GetAsync(Context.ConnectionAborted))["okey101"] &&
                !live.IsTestGameEnabled("okey101"))
                throw new HubException("101 Okey şu anda kullanılamıyor.");
        }
        Guid[] players;
        lock (live.Sync)
        {
            EnsureCurrentMember(live, me);
            players = live.Members.Values
                .Where(member => member.AccountId is not null)
                .Select(member => member.AccountId!.Value)
                .Distinct()
                .ToArray();
            if (consent && players.Length != 2)
                throw new HubException("İkili oda eşleşmesi için iki oyuncu odada olmalı.");
        }

        if (consent)
        {
            var tariffs = await socialFeatures.GetEffectiveOperationTariffsAsync(Context.ConnectionAborted);
            if (approvedMaximum is null || approvedMaximum != 0 && approvedMaximum != tariffs.Okey101Match)
                throw new HubException("Eşleşme ücreti değişti; güncel ücreti onaylayıp tekrar dene.");
        }
        var queue = okey101Matchmaking.SetPairConsent(live.Id, players, accountId, consent, approvedMaximum ?? 0);
        await Clients.Group(Group(live.Id)).SendAsync("okey101PairConsentChanged", queue);
        if (consent && okey101Matchmaking.HasCompleteOpposingPair(live.Id))
        {
            var rules = await okey101Settings.GetAsync(Context.ConnectionAborted);
            var table = okey101Matchmaking.GetTableForAccount(players[0]);
            if (table is null)
            {
                var opposing = okey101Matchmaking.ConsumeOpposingPair(live.Id, rules);
                if (opposing is not null)
                {
                    var tariffs = await socialFeatures.GetEffectiveOperationTariffsAsync(Context.ConnectionAborted);
                    var attempted = opposing.PlayerIds
                        .Where(player => tariffs.Okey101Match > 0 && !moderation.IsAdmin(player))
                        .ToList();
                    try
                    {
                        if (attempted.Count > 0)
                            await wallet.BeginMatchPaymentBatchAsync(opposing.Id, attempted);
                        foreach (var player in opposing.PlayerIds)
                        {
                            if (tariffs.Okey101Match == 0 || moderation.IsAdmin(player)) continue;
                            if (!opposing.ApprovedMaximums.TryGetValue(player, out var maximum))
                                throw new GoldTransactionConflictException("Eşleşme ücreti onayı bulunamadı.");
                            await wallet.ReserveMatchPaymentAsync(player, opposing.Id, tariffs.Okey101Match, maximum);
                        }
                        foreach (var player in attempted)
                            await wallet.CaptureMatchPaymentAsync(player, opposing.Id);
                        await BroadcastOkey101Table(opposing);
                        if (attempted.Count > 0)
                            await wallet.CommitMatchPaymentBatchAsync(opposing.Id);
                        presence.RecordTaskGame(["okey101", "pair-okey101"], opposing.PlayerIds, opposing.Id);
                    }
                    catch (Exception exception)
                    {
                        okey101Matchmaking.RemoveTable(opposing.Id);
                        await RefundMatchPaymentsAsync(attempted, opposing.Id);
                        if (exception is GoldWalletInsufficientFundsException or GoldTransactionConflictException)
                            throw new HubException(exception.Message);
                        throw;
                    }
                    var analyticsRoom = presence.ForRoom(opposing.RoomIds[0]) ?? live;
                    var analyticsRoomIds = opposing.PlayerIds
                        .Select((_, index) => opposing.RoomIds[index % 2]).ToArray();
                    var analyticsMembers = analyticsRoomIds.Select(presence.ForRoom)
                        .Where(room => room is not null)
                        .SelectMany(room =>
                        {
                            var participantRoom = room!;
                            lock (participantRoom.Sync) return participantRoom.Members.Values.ToArray();
                        }).ToArray();
                    var analyticsPlayers = opposing.PlayerIds.Select((playerId, index) =>
                    {
                        var member = analyticsMembers.FirstOrDefault(item => item.AccountId == playerId);
                        return new GameAnalyticsParticipant(playerId, member?.DisplayName ?? playerId.ToString("N"),
                            analyticsRoomIds[index], index / 2);
                    }).ToArray();
                    await RecordGameAnalyticsAsync(opposing.Id, "okey101", "takım-eşleşmesi", analyticsRoom,
                        analyticsPlayers);
                }
            }
        }
    }

    private async Task RefundMatchPaymentsAsync(IEnumerable<Guid> players, Guid matchId)
    {
        try
        {
            await wallet.RefundMatchPaymentBatchAsync(matchId, players);
        }
        catch (Exception exception)
        {
            logger?.LogError(exception, "Eşleşme {MatchId} ödemeleri iade edilemedi.", matchId);
            throw;
        }
    }

    public Task DrawOkey101TableFromStock() => ChangeOkey101Table((match, accountId) => match.CurrentRound.DrawFromStock(accountId));
    public Task TakeOkey101TableDiscard() => ChangeOkey101Table((match, accountId) => match.CurrentRound.TakeLastDiscard(accountId));
    public Task OpenOkey101Table(bool pairs, IReadOnlyList<IReadOnlyList<Okey101MoveTile>> groups) =>
        ChangeOkey101Table((match, accountId) => match.CurrentRound.Open(accountId, pairs, groups));
    public Task PlayOkey101TableMeld(IReadOnlyList<Okey101MoveTile> tiles) =>
        ChangeOkey101Table((match, accountId) => match.CurrentRound.PlayMeld(accountId, tiles));
    public Task AddOkey101TableToMeld(int meldIndex, IReadOnlyList<Okey101MoveTile> tiles) =>
        ChangeOkey101Table((match, accountId) => match.CurrentRound.AddToMeld(accountId, meldIndex, tiles));
    public Task DiscardOkey101Table(int tileId) =>
        ChangeOkey101Table((match, accountId) => match.CurrentRound.Discard(accountId, tileId));
    public Task AdvanceOkey101TableRound() =>
        ChangeOkey101Table((match, accountId) => match.AdvanceRound(accountId));

    private async Task ChangeOkey101Table(Action<Okey101Match, Guid> change)
    {
        var (live, me) = Current();
        if (me.AccountId is not { } accountId)
            throw new HubException("Masa için üye hesabı gerekli.");
        var table = okey101Matchmaking.GetTableForAccount(accountId);
        if (table is null || !table.ContainsPlayerInRoom(accountId, live.Id))
            throw new HubException("Aktif 101 Okey masası bulunamadı.");
        try { change(table.Match, accountId); }
        catch (InvalidOperationException exception) { throw new HubException(exception.Message); }
        if (table.Match.Snapshot(accountId).Finished)
            okey101Matchmaking.RemoveTable(table.Id);
        await BroadcastOkey101Table(table);
    }

    private async Task BroadcastOkey101Table(Okey101Table table)
    {
        foreach (var playerId in table.PlayerIds)
        {
            var peers = okey101Matchmaking.GetTablePeers(playerId);
            if (table.Connections.TryGetValue(playerId, out var connections))
                foreach (var connectionId in connections.Keys)
                    await Clients.Client(connectionId).SendAsync("okey101TableChanged",
                        table.Match.Snapshot(playerId),
                        peers.Select(peer => peer.ConnectionId).ToArray(),
                        peers);
        }
    }

    private async Task ChangeOkey101(Action<Okey101Match, Guid> change)
    {
        var (live, me) = Current();
        if (me.AccountId is not { } accountId)
            throw new HubException("Eşli 101 Okey için üye hesabı gerekli.");
        await live.ActivityChange.WaitAsync(Context.ConnectionAborted);
        try
        {
            Okey101Match match;
            LiveMember[] recipients;
            lock (live.Sync)
            {
                if (live.IsClosed || live.ActiveGame != "okey101" ||
                    !live.Members.TryGetValue(Context.ConnectionId, out var current) ||
                    current.AccountId != accountId || live.Okey101 is not { } active)
                    throw new HubException("Bu odada 101 Okey açık değil.");
                if (live.IsPublic && current.SeatIndex is null)
                    throw new HubException("Okey oynamak için ses koltuğuna oturmalısın.");
                match = active;
                recipients = live.Members.Values.Where(member => member.AccountId is not null).ToArray();
            }
            try { change(match, accountId); }
            catch (InvalidOperationException exception) { throw new HubException(exception.Message); }
            foreach (var recipient in recipients)
                if (recipient.AccountId is { } recipientId)
                    await Clients.Client(recipient.ConnectionId).SendAsync("okey101Changed", match.Snapshot(recipientId));
        }
        finally { live.ActivityChange.Release(); }
    }

    private async Task PurchaseActivity(LiveRoom live, Guid accountId, string activity, int expectedPrice)
    {
        try
        {
            if (await activityPayments.PurchaseAsync(live.Id, activity, accountId, moderation.IsAdmin(accountId), expectedPrice))
                await Clients.Caller.SendAsync("walletBalanceChanged", await wallet.GetBalanceAsync(accountId));
        }
        catch (Exception exception) when (exception is InvalidOperationException or GoldWalletInsufficientFundsException or GoldTransactionConflictException)
        { throw new HubException(exception.Message); }
    }

    private void EnsureCurrentMember(LiveRoom live, LiveMember me)
    {
        lock (live.Sync)
        {
            if (live.IsClosed || !live.Members.TryGetValue(Context.ConnectionId, out var current) ||
                current.AccountId != me.AccountId)
                throw new HubException("Oda oturumu artık geçerli değil.");
        }
    }

    public async Task StartBackgammon(bool playInRoom = false)
    {
        var (live, me) = Current();
        await EnsureRoomGameVisibleAsync(live, "backgammon");
        if (live.IsOneToOne && !playInRoom)
        {
            await StartRoomPairGame(live, me, "backgammon");
            return;
        }
        await ChangeBackgammon((room, accountId) =>
    {
        if (room.IsPublic && !room.Members.Values.Any(member => member.AccountId == accountId && member.SeatIndex is not null))
            throw new HubException("Bir koltuğa oturarak oyuna katılabilirsin.");
        if (room.Backgammon is not null && room.Backgammon.Snapshot().Winner is null)
            throw new HubException("Tavla oyunu zaten devam ediyor.");
        var players = room.IsPublic
            ? GetPublicGamePlayers(room, 2)
            : room.Members.Values.Where(member => member.AccountId is not null)
                .Select(member => member.AccountId!.Value).Distinct().ToArray();
        if (players.Length != 2 || !room.IsPublic && (room.OwnerAccountId is not { } owner || !players.Contains(owner)))
            throw new HubException("Tavla için iki oyuncunun da odada olması gerekiyor.");
        if (room.IsGroupRoom && !players.Contains(accountId))
            throw new HubException("Oyunu başlatmak için oyuncu olarak katılmalısın.");
        var first = room.IsPublic ? players[0] : room.OwnerAccountId!.Value;
        room.Backgammon = new Backgammon(first, players.First(id => id != first), RollDie);
    });
        var snapshot = live.Backgammon?.Snapshot();
        if (snapshot is not null)
        {
            LiveMember[] members;
            lock (live.Sync) members = live.Members.Values.ToArray();
            await RecordGameAnalyticsAsync(Guid.NewGuid(), "backgammon", "oda", live,
                AnalyticsPlayers(snapshot.Players, members, live.Id));
        }
    }

    public async Task CancelRoomPairGameQueue(string game)
    {
        var (live, me) = Current();
        if (!live.IsOneToOne || game is not ("backgammon" or "memory-match") ||
            me.AccountId is not { } accountId)
            throw new HubException("Bu eşleşme kuyruğu iptal edilemiyor.");
        if (!okey101Matchmaking.CancelRoomPairGameQueue(live.Id, game, accountId)) return;
        await Clients.Group(Group(live.Id)).SendAsync("pairGameQueueChanged", (RoomPairGameQueue?)null);
        await BroadcastPairGameWaitingPlayers();
    }

    private async Task StartRoomPairGame(LiveRoom live, LiveMember me, string game)
    {
        if (me.AccountId is not { } accountId)
            throw new HubException("Eşleşme için üye hesabı gerekli.");
        if (!await socialFeatures.IsEnabledAsync(SocialFeatureSettings.RoomGames, Context.ConnectionAborted))
            throw new HubException("Oyunlar yönetici tarafından kapatıldı.");
        await EnsureRoomGameVisibleAsync(live, game);
        if (!(await gameVisibility.GetAsync(Context.ConnectionAborted)).GetValueOrDefault(game) &&
            !live.IsTestGameEnabled(game))
            throw new HubException("Bu oyun şu anda kullanılamıyor.");
        var memoryMatchDuration = game == "memory-match" && memoryMatchSettings is not null
            ? (await memoryMatchSettings.GetAsync(Context.ConnectionAborted)).RoundDurationSeconds
            : MemoryMatchSettingsService.Defaults.RoundDurationSeconds;

        RoomPairGameTable? table;
        RoomPairGameQueue? queue;
        lock (live.Sync)
        {
            EnsureCurrentMember(live, me);
            if (live.ActiveGame != game || !live.PublicGameParticipants.Contains(accountId))
                throw new HubException("Eşleşmek için oyuncu koltuğuna katılmalısın.");
            try
            {
                table = okey101Matchmaking.JoinRoomPairGameQueue(live.Id, game,
                    new RoomPairGamePlayer(accountId, me.DisplayName, me.AvatarId),
                    live.Members.Values
                        .Where(member => member.AccountId is not null)
                        .GroupBy(member => member.AccountId!.Value)
                        .Select(group => group.First())
                        .Select(member => new RoomPairGamePlayer(
                            member.AccountId!.Value, member.DisplayName, member.AvatarId))
                        .ToArray(), memoryMatchDuration);
            }
            catch (InvalidOperationException exception) { throw new HubException(exception.Message); }
            queue = table is null ? okey101Matchmaking.GetRoomPairGameQueue(live.Id, game) : null;
        }
        if (table is null)
        {
            await Clients.Group(Group(live.Id)).SendAsync("pairGameQueueChanged", queue);
            await BroadcastPairGameWaitingPlayers();
            return;
        }

        foreach (var pairedRoomId in table.RoomIds.Distinct())
        {
            var pairedRoom = presence.ForRoom(pairedRoomId);
            if (pairedRoom is null) continue;
            RoomActivity activity;
            Guid[] participants;
            lock (pairedRoom.Sync)
            {
                pairedRoom.ActiveGame = game;
                pairedRoom.Backgammon = table.Backgammon;
                pairedRoom.MemoryMatch = table.MemoryMatch;
                pairedRoom.RoomPairGame = table.View();
                pairedRoom.PublicGameParticipants.Clear();
                var roomPlayer = table.Players.First(player =>
                    table.ContainsPlayerInRoom(player.AccountId, pairedRoomId));
                pairedRoom.PublicGameParticipants.Add(roomPlayer.AccountId);
                participants = pairedRoom.PublicGameParticipants.ToArray();
                activity = new RoomActivity(pairedRoom.CanUseYouTube, game, pairedRoom.Playback,
                    table.Backgammon?.Snapshot(), table.MemoryMatch?.Snapshot());
            }
            await Clients.Group(Group(pairedRoomId)).SendAsync("roomActivityChanged", activity);
            await Clients.Group(Group(pairedRoomId)).SendAsync("publicGameParticipantsChanged", participants);
            await Clients.Group(Group(pairedRoomId)).SendAsync("pairGameQueueChanged", (RoomPairGameQueue?)null);
        }
        await BroadcastRoomPairGameTable(table);
        await BroadcastPairGameWaitingPlayers();
    }

    public async Task SetRoomPairGameReady(string game, bool ready)
    {
        var (live, me) = Current();
        if (!live.IsOneToOne || game is not ("backgammon" or "memory-match") ||
            me.AccountId is not { } accountId)
            throw new HubException("Bu eşleşmede hazırlık verilemiyor.");
        var table = okey101Matchmaking.GetRoomPairGameTable(accountId);
        if (table is null || table.Game != game || !table.ContainsPlayerInRoom(accountId, live.Id))
            throw new HubException("Aktif eşleşme bulunamadı.");

        await table.ChangeGate.WaitAsync(Context.ConnectionAborted);
        try
        {
            if (okey101Matchmaking.GetRoomPairGameTable(accountId) != table)
                throw new HubException("Eşleşme artık geçerli değil.");
            lock (live.Sync)
            {
                EnsureCurrentMember(live, me);
                if (live.ActiveGame != game)
                    throw new HubException("Eşleşme oyunu bu odada açık değil.");
            }

            bool countdownStarted;
            try { countdownStarted = okey101Matchmaking.SetRoomPairGameReady(accountId, live.Id, game, ready); }
            catch (InvalidOperationException exception) { throw new HubException(exception.Message); }
            await BroadcastRoomPairGameTable(table);
            if (!countdownStarted) return;

            for (var seconds = 2; seconds >= 1; seconds--)
            {
                await Task.Delay(TimeSpan.FromSeconds(1));
                table.SetCountdown(seconds);
                await BroadcastRoomPairGameTable(table);
            }
            await Task.Delay(TimeSpan.FromSeconds(1));
            var duration = game == "memory-match" && memoryMatchSettings is not null
                ? (await memoryMatchSettings.GetAsync(Context.ConnectionAborted)).RoundDurationSeconds
                : (int?)null;
            table.StartGame(duration);
            if (game == "memory-match")
            {
                foreach (var roomId in table.RoomIds)
                {
                    var pairedRoom = presence.ForRoom(roomId);
                    if (pairedRoom is null) continue;
                    lock (pairedRoom.Sync)
                        if (!pairedRoom.IsClosed && pairedRoom.ActiveGame == game)
                            pairedRoom.MemoryMatch = table.MemoryMatch;
                }
            }
            if (table.TryMarkAnalyticsRecorded())
            {
                var firstRoom = presence.ForRoom(table.RoomIds[0]) ?? live;
                await RecordGameAnalyticsAsync(table.Id, game, "oyuncu-eşleşmesi", firstRoom,
                    table.Players.Select((player, index) => new GameAnalyticsParticipant(
                        player.AccountId, player.DisplayName, table.RoomIds[index], index)).ToArray());
            }
            presence.RecordTaskGame(TaskTypesForGame(game), table.PlayerIds, table.Id);
            await BroadcastRoomPairGameTable(table);
        }
        finally { table.ChangeGate.Release(); }
    }

    public async Task RematchRoomPairGame(string game)
    {
        var (live, me) = Current();
        if (!live.IsOneToOne || game is not ("backgammon" or "memory-match") ||
            me.AccountId is not { } accountId)
            throw new HubException("Bu eşleşmede yeniden rakip aranamaz.");
        var table = okey101Matchmaking.GetRoomPairGameTable(accountId);
        if (table is null || table.Game != game || !table.ContainsPlayerInRoom(accountId, live.Id))
            throw new HubException("Aktif eşleşme bulunamadı.");

        await table.ChangeGate.WaitAsync(Context.ConnectionAborted);
        try
        {
            if (okey101Matchmaking.GetRoomPairGameTable(accountId) != table)
                throw new HubException("Eşleşme artık geçerli değil.");
            if (table.Started || table.Countdown is not null)
                throw new HubException("Oyun başlamak üzere; yeniden eşleşemezsin.");
            if (DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() < table.RematchAvailableAt)
                throw new HubException("Yeniden eşleşme için geri sayımın bitmesini bekle.");
            lock (live.Sync)
            {
                EnsureCurrentMember(live, me);
                if (live.ActiveGame != game || !live.PublicGameParticipants.Contains(accountId))
                    throw new HubException("Yeniden eşleşmek için oyuncu koltuğunda kalmalısın.");
            }
            if (!await socialFeatures.IsEnabledAsync(SocialFeatureSettings.RoomGames, Context.ConnectionAborted))
                throw new HubException("Oyunlar yönetici tarafından kapatıldı.");
            await EnsureRoomGameVisibleAsync(live, game);
            if (!(await gameVisibility.GetAsync(Context.ConnectionAborted)).GetValueOrDefault(game) &&
                !live.IsTestGameEnabled(game))
                throw new HubException("Bu oyun şu anda kullanılamıyor.");
            if (!okey101Matchmaking.RemoveRoomPairGameTable(table.Id))
                throw new HubException("Eşleşme artık geçerli değil.");

            foreach (var pairedRoomId in table.RoomIds.Distinct())
            {
                var pairedRoom = presence.ForRoom(pairedRoomId);
                if (pairedRoom is null) continue;
                RoomActivity activity;
                lock (pairedRoom.Sync)
                {
                    if (pairedRoom.RoomPairGame?.Id == table.Id)
                    {
                        pairedRoom.RoomPairGame = null;
                        if (pairedRoom.ActiveGame == game)
                        {
                            pairedRoom.Backgammon = null;
                            pairedRoom.MemoryMatch = null;
                        }
                    }
                    activity = new RoomActivity(pairedRoom.CanUseYouTube, pairedRoom.ActiveGame,
                        pairedRoom.Playback, pairedRoom.Backgammon?.Snapshot(), pairedRoom.MemoryMatch?.Snapshot());
                }
                await Clients.Group(Group(pairedRoomId)).SendAsync("roomActivityChanged", activity);
                await Clients.Group(Group(pairedRoomId)).SendAsync("pairGameTableChanged",
                    (RoomPairGameView?)null, Array.Empty<string>(), Array.Empty<Okey101TablePeer>());
            }

            await StartRoomPairGame(live, me, game);
        }
        finally { table.ChangeGate.Release(); }
    }

    public Task RollBackgammon() => ChangeBackgammon((live, accountId) =>
    {
        var game = live.Backgammon ?? throw new HubException("Önce tavla oyununu başlat.");
        game.Roll(accountId, RollDie);
    });

    public Task MoveBackgammon(int from, int to, int die) => ChangeBackgammon((live, accountId) =>
    {
        var game = live.Backgammon ?? throw new HubException("Önce tavla oyununu başlat.");
        game.Move(accountId, from, to, die);
    });

    private async Task ChangeBackgammon(Action<LiveRoom, Guid> change)
    {
        var (live, me) = Current();
        if (me.AccountId is not { } accountId) throw new HubException("Tavla için hesap gerekli.");
        var pairedTable = okey101Matchmaking.GetRoomPairGameTable(accountId);
        if (pairedTable is { Game: "backgammon" } &&
            pairedTable.ContainsPlayerInRoom(accountId, live.Id))
        {
            await pairedTable.ChangeGate.WaitAsync(Context.ConnectionAborted);
            try
            {
                if (!pairedTable.Started)
                    throw new HubException("İki taraf da başlatmadan tavla oynanamaz.");
                lock (live.Sync)
                {
                    if (live.IsClosed || live.ActiveGame != "backgammon" ||
                        !live.Members.TryGetValue(Context.ConnectionId, out var current) || current.AccountId != accountId)
                        throw new HubException("Tavla bu odada açık değil.");
                    try { change(live, accountId); }
                    catch (InvalidOperationException exception) { throw new HubException(exception.Message); }
                }
                await BroadcastRoomPairGameTable(pairedTable);
                if (pairedTable.Backgammon!.Snapshot().Winner is { } winner)
                    await FinishRoomPairGameRound(pairedTable, winner);
            }
            finally { pairedTable.ChangeGate.Release(); }
            return;
        }
        await live.ActivityChange.WaitAsync(Context.ConnectionAborted);
        try
        {
            BackgammonSnapshot snapshot;
            IReadOnlyList<LiveMember> seatChanges = [];
            lock (live.Sync)
            {
                if (live.IsClosed || live.ActiveGame != "backgammon" ||
                    !live.Members.TryGetValue(Context.ConnectionId, out var current) || current.AccountId != accountId ||
                    live.IsPublic && current.SeatIndex is null)
                    throw new HubException("Tavla bu odada açık değil.");
                if (live.IsGroupRoom && !live.IsOneToOne && live.GroupTwoPlayerMode != "pair")
                    throw new HubException("Önce iki kişilik oyun modunu seç.");
                try { change(live, accountId); }
                catch (InvalidOperationException exception) { throw new HubException(exception.Message); }
                snapshot = live.Backgammon!.Snapshot();
                if (snapshot.Winner is { } winner)
                    seatChanges = presence.ApplyPublicGameLoss(live, snapshot.Players, winner, LiveRoom.Now());
            }
            await SaveGameCheckpointAsync(live, Context.ConnectionAborted);
            await Clients.Group(Group(live.Id)).SendAsync("backgammonChanged", snapshot);
            await BroadcastSeatChanges(live, seatChanges);
        }
        finally
        {
            live.ActivityChange.Release();
        }
    }

    private static int RollDie() => RandomNumberGenerator.GetInt32(1, 7);

    public async Task StartTaboo()
    {
        var (live, me) = Current();
        await EnsureRoomGameVisibleAsync(live, "taboo");
        await live.ActivityChange.WaitAsync(Context.ConnectionAborted);
        try
        {
            var cards = await tabooCards.GetAsync(Context.ConnectionAborted);
            Guid matchId;
            GameAnalyticsParticipant[] analyticsPlayers;
            lock (live.Sync)
            {
                if (live.ActiveGame != "taboo")
                    throw new HubException("Bu odada Tabu seçili değil.");
                if (live.TabooGame is { Finished: false })
                    throw new HubException("Tabu oyunu zaten devam ediyor.");
                var now = LiveRoom.Now();
                var players = live.TabooSelections.Keys
                    .Where(live.Members.ContainsKey)
                    .Select(id => live.Members[id])
                    .Where(member => live.IsInVoice(member, now))
                    .ToArray();
                if (players.Length != live.TabooSelections.Count ||
                    live.IsPublic && players.Length != 4 ||
                    !TabooGame.CanStart(live, players.Length) ||
                    live.TabooSelections.Values.Count(team => team == 0) != live.TabooSelections.Values.Count(team => team == 1))
                    throw new HubException(live.IsOneToOne
                        ? "İki oyuncu da farklı takımları seçmeli."
                        : "Tabu için en az dört oyuncu ve eşit sayıda takım seçimi gerekli.");
                if (!players.Any(player => player.ConnectionId == me.ConnectionId))
                    throw new HubException("Oyunu başlatmak için takım seçmelisin.");
                if (cards.Length == 0) throw new HubException("Tabu için kullanılabilir kart bulunamadı.");
                live.TabooGame = new TabooGame(players, now, cards: cards.Select(card => new TabooCard(card.Word, card.ForbiddenWords)), isOneToOne: live.IsOneToOne, teams: live.TabooSelections);
                matchId = Guid.NewGuid();
                live.GameAnalyticsMatchId = matchId;
                analyticsPlayers = players.Where(player => player.AccountId is not null)
                    .Select(player => new GameAnalyticsParticipant(player.AccountId!.Value, player.DisplayName, live.Id,
                        live.TabooSelections[player.ConnectionId])).ToArray();
                presence.RecordTaskGame(["taboo"], players.Where(player => player.AccountId is not null)
                    .Select(player => player.AccountId!.Value), matchId);
            }
            await RecordGameAnalyticsAsync(matchId, "taboo", "oda", live, analyticsPlayers);
            await BroadcastTaboo(live);
        }
        finally
        {
            live.ActivityChange.Release();
        }
    }

    public async Task SelectTabooTeam(int team, int? expectedVoicePrice = null)
    {
        var (live, me) = Current();
        await socialFeatures.ChangeGate.WaitAsync(Context.ConnectionAborted);
        try
        {
            await live.ActivityChange.WaitAsync(Context.ConnectionAborted);
            try
            {
                bool needsVoice;
                lock (live.Sync)
                {
                    var now = LiveRoom.Now();
                    if (team is < 0 or > 1) throw new HubException("Geçersiz takım.");
                    if (live.IsClosed || live.ActiveGame != "taboo" || !live.Members.TryGetValue(me.ConnectionId, out var current))
                        throw new HubException("Bu odada Tabu seçili değil.");
                    if (current.AccountId is { } blockedId && live.TabooBlockedAccounts.Contains(blockedId))
                        throw new HubException("Kurucu izin verene kadar Tabu oyununa katılamazsın.");
                    if (current.AccountId is { } accountId && live.TabooSelections.Keys.Any(id =>
                        id != current.ConnectionId && live.Members.TryGetValue(id, out var other) && other.AccountId == accountId))
                        throw new HubException("Bu hesap zaten oyunda.");
                    if (live.TabooSelections.TryGetValue(current.ConnectionId, out var previous) && previous == team) return;
                    if (live.IsPublic && !live.TabooSelections.ContainsKey(current.ConnectionId) &&
                        live.TabooSelections.Count >= 4)
                        throw new HubException("Tabu için en fazla dört oyuncu seçilebilir.");
                    if (live.TabooGame is { Finished: false } game)
                    {
                        if (live.TabooSelections.ContainsKey(current.ConnectionId))
                            throw new HubException("Oyun bitene kadar takımını değiştiremezsin.");
                        try { game.ValidatePlayer(current, team); }
                        catch (InvalidOperationException exception) { throw new HubException(exception.Message); }
                    }
                    else
                    {
                        var a = live.TabooSelections.Count(pair => pair.Key != current.ConnectionId && pair.Value == 0);
                        var b = live.TabooSelections.Count(pair => pair.Key != current.ConnectionId && pair.Value == 1);
                        var before = Math.Abs(live.TabooSelections.Values.Count(value => value == 0) - live.TabooSelections.Values.Count(value => value == 1));
                        var after = Math.Abs(a + (team == 0 ? 1 : 0) - b - (team == 1 ? 1 : 0));
                        if (after > 1 && after >= before)
                            throw new HubException("Takımlar dengeli olmalı; daha az oyunculu takımı seç.");
                    }
                    needsVoice = live.HasVoiceLimit && !live.IsInVoice(current, now);
                    if (needsVoice)
                    {
                        if (current.AccountId is null) throw new HubException("Sese çıkmak için hesap oluşturmalısın.");
                        if (current.SeatBlocked) throw new HubException("Ses süren dolduğu için tekrar katılamazsın.");
                        if (current.ExpiresAt is { } expiry && expiry <= now)
                            throw new HubException("Ses süren doldu; tekrar katılmayı dene.");
                        if (live.SeatCooldowns.TryGetValue(current.AccountId.Value, out var cooldown) && cooldown > now)
                            throw new HubException($"Tekrar katılmak için {Math.Ceiling((cooldown - now) / 1000d):0} saniye beklemelisin.");
                    }
                }
                if (needsVoice)
                {
                    if (live.IsDailyCardRoom && live.OwnerAccountId is null)
                        await SetDailyOwnerAsync(live, null, me.AccountId);
                    try { if (!live.IsDailyCardRoom) await usage.RecordVoiceJoinAsync(me.AccountId!.Value, expectedVoicePrice); }
                    catch (RoomUsageLimitException exception) { throw new HubException(exception.Message); }
                }
                LiveMember updated;
                lock (live.Sync)
                {
                    var now = LiveRoom.Now();
                    var current = live.Members[me.ConnectionId];
                    updated = current with
                    {
                        SeatIndex = live.UsesVoiceSeats ? null : current.SeatIndex,
                        InTabooVoice = live.UsesVoiceSeats,
                        ExpiresAt = needsVoice ? live.NewVoiceExpiry(current, now) : current.ExpiresAt,
                        SeatCooldownUntil = needsVoice ? null : current.SeatCooldownUntil
                    };
                    if (needsVoice && current.AccountId is { } accountId) live.SeatCooldowns.Remove(accountId);
                    if (live.TabooGame is { Finished: false } game) game.AddPlayer(updated, team, now);
                    live.Members[current.ConnectionId] = updated;
                    live.TabooSelections[current.ConnectionId] = team;
                }
                await Clients.Group(Group(live.Id)).SendAsync("memberUpdated", updated);
                if (needsVoice)
                    await Clients.Group(AccountGroup(me.AccountId!.Value)).SendAsync("walletBalanceChanged", await wallet.GetBalanceAsync(me.AccountId.Value));
                await BroadcastTaboo(live);
            }
            finally { live.ActivityChange.Release(); }
        }
        finally { socialFeatures.ChangeGate.Release(); }
    }

    public async Task RemoveTabooPlayer(string targetConnectionId)
    {
        var (live, me) = Current();
        await live.ActivityChange.WaitAsync(Context.ConnectionAborted);
        try
        {
            Guid? targetAccountId = null;
            Guid? ownerAccountId = null;
            lock (live.Sync)
            {
                if (live.IsClosed || live.ActiveGame != "taboo" ||
                    !live.Members.TryGetValue(me.ConnectionId, out var actor) || (!actor.IsRoomOwner && !actor.CanKick))
                    throw new HubException("Oyuncuyu yalnızca kurucu veya moderatör çıkarabilir.");
                if (!live.Members.TryGetValue(targetConnectionId, out var target) || target.IsRoomOwner ||
                    target.ConnectionId == actor.ConnectionId || !live.TabooSelections.ContainsKey(target.ConnectionId))
                    throw new HubException("Oyundan çıkarılabilecek oyuncu bulunamadı.");
                if (actor.IsRoomOwner)
                {
                    if (target.AccountId is not { } targetId) throw new HubException("Oyuncunun hesabı bulunamadı.");
                    targetAccountId = targetId;
                    ownerAccountId = actor.AccountId ?? throw new HubException("Kurucunun hesabı bulunamadı.");
                }
            }
            if (ownerAccountId is { } ownerId && targetAccountId is { } blockedId &&
                !await rooms.SetTabooBlockedAsync(live.Id, ownerId, blockedId, true))
                throw new HubException("Oyuncunun Tabu engeli kaydedilemedi.");
            lock (live.Sync)
            {
                if (targetAccountId is { } id) live.TabooBlockedAccounts.Add(id);
                live.RemoveTabooPlayer(targetConnectionId, LiveRoom.Now());
            }
            await BroadcastTaboo(live);
        }
        finally { live.ActivityChange.Release(); }
    }

    public async Task AllowTabooPlayer(string targetConnectionId)
    {
        var (live, me) = Current();
        await live.ActivityChange.WaitAsync(Context.ConnectionAborted);
        try
        {
            Guid ownerAccountId;
            Guid targetAccountId;
            lock (live.Sync)
            {
                if (live.IsClosed || !live.Members.TryGetValue(me.ConnectionId, out var actor) ||
                    !actor.IsRoomOwner && !(live.IsOneToOne && actor.CanKick))
                    throw new HubException("Oyuna katılım izni verme yetkin yok.");
                ownerAccountId = actor.AccountId ?? throw new HubException("Kurucunun hesabı bulunamadı.");
                if (!live.Members.TryGetValue(targetConnectionId, out var target) ||
                    target.AccountId is not { } accountId || !live.TabooBlockedAccounts.Contains(accountId))
                    throw new HubException("Katılım izni bekleyen oyuncu bulunamadı.");
                targetAccountId = accountId;
            }
            if (!await rooms.SetTabooBlockedAsync(live.Id, ownerAccountId, targetAccountId, false))
                throw new HubException("Oyuncunun Tabu izni kaydedilemedi.");
            lock (live.Sync) live.TabooBlockedAccounts.Remove(targetAccountId);
            await BroadcastTaboo(live);
        }
        finally { live.ActivityChange.Release(); }
    }

    public async Task LeaveTaboo()
    {
        var (live, me) = Current();
        await live.ActivityChange.WaitAsync(Context.ConnectionAborted);
        try
        {
            LiveMember? updated = null;
            bool changed;
            lock (live.Sync)
            {
                if (live.IsClosed || live.ActiveGame != "taboo" || !live.Members.TryGetValue(me.ConnectionId, out var current))
                    throw new HubException("Bu odada Tabu seçili değil.");
                changed = live.RemoveTabooPlayer(current.ConnectionId, LiveRoom.Now());
                if (current.InTabooVoice && !(live.IsGroupRoom && current.IsRoomOwner))
                {
                    updated = current with { InTabooVoice = false, Mic = false, ExpiresAt = null };
                    live.Members[current.ConnectionId] = updated;
                }
                if (!changed && updated is null)
                    throw new HubException("Tabu dairesinde değilsin.");
            }
            if (updated is not null) await Clients.Group(Group(live.Id)).SendAsync("memberUpdated", updated);
            if (changed) await BroadcastTaboo(live);
        }
        finally { live.ActivityChange.Release(); }
    }

    public Task TabooCorrect() => ChangeTaboo((game, connectionId, now) => game.Correct(connectionId, now));
    public Task TabooSkip() => ChangeTaboo((game, connectionId, now) => game.Skip(connectionId, now));
    public Task TabooBuzz() => ChangeTaboo((game, connectionId, now) => game.Buzz(connectionId, now));
    public Task TabooEndTurn() => ChangeTaboo((game, connectionId, now) => game.EndTurn(connectionId, now));
    public Task EndTaboo() => ChangeTaboo((game, connectionId, _) => { game.EndGame(connectionId); return true; });

    public async Task SetTabooPaused(bool paused)
    {
        var (live, me) = Current();
        await live.ActivityChange.WaitAsync(Context.ConnectionAborted);
        try
        {
            lock (live.Sync)
            {
                if (!live.Members.TryGetValue(me.ConnectionId, out var current) ||
                    (!current.IsRoomOwner && !current.CanKick))
                    throw new HubException("Süreyi yalnızca kurucu veya moderatör yönetebilir.");
                if (live.ActiveGame != "taboo" || live.TabooGame is not { } game)
                    throw new HubException("Aktif Tabu oyunu yok.");
                try { game.SetPaused(paused, LiveRoom.Now()); }
                catch (InvalidOperationException exception) { throw new HubException(exception.Message); }
            }
            await BroadcastTaboo(live);
        }
        finally { live.ActivityChange.Release(); }
    }

    private async Task ChangeTaboo(Func<TabooGame, string, long, bool> change)
    {
        var (live, me) = Current();
        await live.ActivityChange.WaitAsync(Context.ConnectionAborted);
        try
        {
            lock (live.Sync)
            {
                if (live.ActiveGame != "taboo" || live.TabooGame is not { } game || !game.IsPlayer(me.ConnectionId))
                    throw new HubException("Tabu oyununda oyuncu değilsin.");
                var now = LiveRoom.Now();
                if (!live.Members.TryGetValue(me.ConnectionId, out var current) || !live.IsInVoice(current, now))
                    throw new HubException("Oynamak için ses alanında olmalısın.");
                try { change(game, me.ConnectionId, now); }
                catch (InvalidOperationException exception) { throw new HubException(exception.Message); }
            }
            await BroadcastTaboo(live);
        }
        finally
        {
            live.ActivityChange.Release();
        }
    }

    private Task BroadcastTaboo(LiveRoom live) => BroadcastTabooAsync(live, Clients);

    private static TabooPlayer[] TabooSelections(LiveRoom live) =>
        live.TabooSelections
            .Where(pair => live.Members.ContainsKey(pair.Key))
            .Select(pair => new TabooPlayer(pair.Key, live.Members[pair.Key].DisplayName, live.Members[pair.Key].AvatarId, pair.Value))
            .ToArray();

    public static async Task BroadcastTabooAsync(LiveRoom live, IHubClients<IClientProxy> clients, CancellationToken cancellationToken = default)
    {
        LiveMember[] members;
        TabooPlayer[] selections;
        Guid[] blockedAccounts;
        lock (live.Sync) { members = live.Members.Values.ToArray(); selections = TabooSelections(live); blockedAccounts = live.TabooBlockedAccounts.ToArray(); }
        await clients.Group(Group(live.Id)).SendAsync("tabooBlockedAccountsChanged", blockedAccounts, cancellationToken);
        await clients.Group(Group(live.Id)).SendAsync("tabooSelectionsChanged", selections, cancellationToken);
        foreach (var member in members)
        {
            TabooSnapshot? snapshot;
            lock (live.Sync) snapshot = live.TabooGame?.ViewFor(member.ConnectionId);
            await clients.Client(member.ConnectionId).SendAsync("tabooChanged", snapshot, cancellationToken);
        }
    }

    public async Task StartMemoryMatch(bool playInRoom = false)
    {
        var (live, me) = Current();
        await EnsureRoomGameVisibleAsync(live, "memory-match");
        if (live.IsOneToOne && !playInRoom)
        {
            await StartRoomPairGame(live, me, "memory-match");
            return;
        }
        var duration = memoryMatchSettings is null
            ? MemoryMatchSettingsService.Defaults.RoundDurationSeconds
            : (await memoryMatchSettings.GetAsync(Context.ConnectionAborted)).RoundDurationSeconds;
        await ChangeMemoryMatch((room, accountId) =>
    {
        if (room.IsPublic && !room.Members.Values.Any(member => member.AccountId == accountId && member.SeatIndex is not null))
            throw new HubException("Bir koltuğa oturarak oyuna katılabilirsin.");
        if (room.MemoryMatch is not null && !room.MemoryMatch.Snapshot().Finished)
            throw new HubException("Eşini Bul oyunu zaten devam ediyor.");
        var players = room.IsPublic
            ? GetPublicGamePlayers(room, 2)
            : room.Members.Values.Where(member => member.AccountId is not null)
                .Select(member => member.AccountId!.Value).Distinct().ToArray();
        if (players.Length != 2 || !room.IsPublic && (room.OwnerAccountId is not { } owner || !players.Contains(owner)))
            throw new HubException("Eşini Bul için iki oyuncunun da odada olması gerekiyor.");
        if (room.IsGroupRoom && !players.Contains(accountId))
            throw new HubException("Oyunu başlatmak için oyuncu olarak katılmalısın.");
        var first = room.IsPublic ? players[0] : room.OwnerAccountId!.Value;
        var second = players.First(id => id != first);
        var previous = room.MemoryMatch?.Snapshot();
        var startingTurn = room.IsOneToOne && previous is { Finished: true, Winner: { } winner } &&
            previous.Players.Contains(first) && previous.Players.Contains(second) &&
            previous.Players[winner] == second ? 1 : 0;
        room.MemoryMatch = new MemoryMatch(first, second, RandomNumberGenerator.GetInt32, startingTurn);
        room.MemoryMatch.StartRound(duration);
        presence.RecordTaskGame(["memory-match"], players, Guid.NewGuid());
        return false;
    });
        var snapshot = live.MemoryMatch?.Snapshot();
        if (snapshot is not null)
        {
            LiveMember[] members;
            lock (live.Sync) members = live.Members.Values.ToArray();
            await RecordGameAnalyticsAsync(Guid.NewGuid(), "memory-match", "oda", live,
                AnalyticsPlayers(snapshot.Players, members, live.Id));
        }
    }

    public Task FlipMemoryCard(int index) => ChangeMemoryMatch((live, accountId) =>
    {
        var game = live.MemoryMatch ?? throw new HubException("Önce Eşini Bul oyununu başlat.");
        return game.Flip(accountId, index);
    });

    public async Task ExpireMemoryMatchRound()
    {
        var (live, me) = Current();
        if (me.AccountId is not { } accountId)
            throw new HubException("Eşini Bul için hesap gerekli.");
        var pairedTable = okey101Matchmaking.GetRoomPairGameTable(accountId);
        if (pairedTable is { Game: "memory-match" } &&
            pairedTable.ContainsPlayerInRoom(accountId, live.Id))
        {
            await pairedTable.ChangeGate.WaitAsync(Context.ConnectionAborted);
            try
            {
                if (!pairedTable.Started || pairedTable.MemoryMatch?.ExpireRound(DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()) != true)
                    throw new HubException("Eşini Bul tur süresi henüz dolmadı.");
                var winner = pairedTable.MemoryMatch!.Snapshot().Winner;
                await FinishRoomPairGameRound(pairedTable, winner);
            }
            finally { pairedTable.ChangeGate.Release(); }
            return;
        }

        await live.ActivityChange.WaitAsync(Context.ConnectionAborted);
        try
        {
            MemoryMatchSnapshot snapshot;
            IReadOnlyList<LiveMember> seatChanges;
            lock (live.Sync)
            {
                if (live.IsClosed || live.ActiveGame != "memory-match" ||
                    !live.Members.TryGetValue(Context.ConnectionId, out var current) || current.AccountId != accountId ||
                    live.MemoryMatch?.ExpireRound(DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()) != true)
                    throw new HubException("Eşini Bul tur süresi henüz dolmadı.");
                snapshot = live.MemoryMatch.Snapshot();
                seatChanges = snapshot.Winner is { } winner
                    ? presence.ApplyPublicGameLoss(live, snapshot.Players, winner, LiveRoom.Now())
                    : [];
            }
            await SaveGameCheckpointAsync(live, Context.ConnectionAborted);
            await Clients.Group(Group(live.Id)).SendAsync("memoryMatchChanged", snapshot);
            await BroadcastSeatChanges(live, seatChanges);
        }
        finally { live.ActivityChange.Release(); }
    }

    private async Task ChangeMemoryMatch(Func<LiveRoom, Guid, bool> change)
    {
        var (live, me) = Current();
        if (me.AccountId is not { } accountId) throw new HubException("Eşini Bul için hesap gerekli.");
        var pairedTable = okey101Matchmaking.GetRoomPairGameTable(accountId);
        if (pairedTable is { Game: "memory-match" } &&
            pairedTable.ContainsPlayerInRoom(accountId, live.Id))
        {
            await pairedTable.ChangeGate.WaitAsync(Context.ConnectionAborted);
            try
            {
                if (!pairedTable.Started)
                    throw new HubException("İki taraf da başlatmadan Eşini Bul oynanamaz.");
                bool mismatch;
                MemoryMatch pairedGame;
                lock (live.Sync)
                {
                    if (live.IsClosed || live.ActiveGame != "memory-match" ||
                        !live.Members.TryGetValue(Context.ConnectionId, out var current) || current.AccountId != accountId)
                        throw new HubException("Eşini Bul bu odada açık değil.");
                    try { mismatch = change(live, accountId); }
                    catch (InvalidOperationException exception) { throw new HubException(exception.Message); }
                    pairedGame = pairedTable.MemoryMatch!;
                }
                await BroadcastRoomPairGameTable(pairedTable);
                if (mismatch)
                {
                    try { await Task.Delay(1500, Context.ConnectionAborted); }
                    finally
                    {
                        pairedGame.HideMismatch();
                        await BroadcastRoomPairGameTable(pairedTable);
                    }
                }
                var pairedSnapshot = pairedGame.Snapshot();
                if (pairedSnapshot.Finished)
                    await FinishRoomPairGameRound(pairedTable, pairedSnapshot.Winner);
            }
            finally { pairedTable.ChangeGate.Release(); }
            return;
        }
        await live.ActivityChange.WaitAsync(Context.ConnectionAborted);
        try
        {
            MemoryMatch game;
            MemoryMatchSnapshot snapshot;
            bool mismatch;
            IReadOnlyList<LiveMember> seatChanges = [];
            lock (live.Sync)
            {
                if (live.IsClosed || live.ActiveGame != "memory-match" ||
                    !live.Members.TryGetValue(Context.ConnectionId, out var current) || current.AccountId != accountId ||
                    live.IsPublic && current.SeatIndex is null)
                    throw new HubException("Eşini Bul bu odada açık değil.");
                if (live.IsGroupRoom && !live.IsOneToOne && live.GroupTwoPlayerMode != "pair")
                    throw new HubException("Önce iki kişilik oyun modunu seç.");
                try { mismatch = change(live, accountId); }
                catch (InvalidOperationException exception) { throw new HubException(exception.Message); }
                game = live.MemoryMatch!;
                snapshot = game.Snapshot();
                if (snapshot.Finished && snapshot.Winner is { } winner)
                    seatChanges = presence.ApplyPublicGameLoss(live, snapshot.Players, winner, LiveRoom.Now());
            }
            await SaveGameCheckpointAsync(live, Context.ConnectionAborted);
            if (!mismatch)
            {
                await Clients.Group(Group(live.Id)).SendAsync("memoryMatchChanged", snapshot);
                await BroadcastSeatChanges(live, seatChanges);
                return;
            }
            try
            {
                await Clients.Group(Group(live.Id)).SendAsync("memoryMatchChanged", snapshot);
                await Task.Delay(1500);
            }
            finally
            {
                lock (live.Sync) game.HideMismatch();
            }
            bool stillActive;
            lock (live.Sync)
            {
                stillActive = !live.IsClosed && live.ActiveGame == "memory-match" && ReferenceEquals(live.MemoryMatch, game);
                snapshot = game.Snapshot();
            }
            if (stillActive) await SaveGameCheckpointAsync(live, Context.ConnectionAborted);
            if (stillActive) await Clients.Group(Group(live.Id)).SendAsync("memoryMatchChanged", snapshot);
            await BroadcastSeatChanges(live, seatChanges);
        }
        finally
        {
            live.ActivityChange.Release();
        }
    }

    private async Task BroadcastSeatChanges(LiveRoom live, IReadOnlyList<LiveMember> members)
    {
        foreach (var member in members)
            await Clients.Group(Group(live.Id)).SendAsync("memberUpdated", member);
    }

    private Task SetDailyOwnerAsync(LiveRoom live, Guid? previousOwner, Guid? nextOwner) =>
        SetDailyOwnerAsync(live, previousOwner, nextOwner, rooms, Clients, logger);

    private static async Task SetDailyOwnerAsync(LiveRoom live, Guid? previousOwner, Guid? nextOwner,
        IRoomService rooms, IHubClients<IClientProxy> clients, ILogger? logger, bool compactSeats = false,
        bool bypassGracePeriod = false)
    {
        if (!await rooms.TransferDailyRoomOwnerAsync(live.Id, previousOwner, nextOwner, bypassGracePeriod))
            throw new HubException("Oda kurucusu değiştirilemedi; işlemi yeniden dene.");
        var updatedRoom = await rooms.GetAsync(live.Id, nextOwner);
        var roomNameChanged = false;
        if (updatedRoom is not null)
        {
            lock (live.Sync)
            {
                roomNameChanged = live.Name != updatedRoom.Name;
                live.Name = updatedRoom.Name;
            }
        }
        LiveMember[] updated;
        lock (live.Sync)
        {
            live.OwnerAccountId = nextOwner;
            live.OwnerInitialSeatPending = false;
            live.DisconnectedOwner = null;
            live.OwnerReconnectUntil = null;
            if (previousOwner is { } oldOwner) live.DisconnectedVoice.Remove(oldOwner);
            updated = live.Members.Values.Where(member => member.IsHost || member.IsRoomOwner || nextOwner is not null && member.AccountId == nextOwner)
                .Select(member => nextOwner is not null && member.AccountId == nextOwner
                    ? member with { IsRoomOwner = true, IsHost = true, CanInvite = true, CanKick = true, CanUseCamera = true }
                    : member.IsRoomOwner
                        ? member with { IsRoomOwner = false, IsHost = false, CanInvite = false, CanKick = false, CanUseCamera = false }
                        : member with { IsHost = false })
                .ToArray();
            foreach (var member in updated) live.Members[member.ConnectionId] = member;
            if (compactSeats)
                updated = updated.Concat(live.CompactVoiceSeats()).DistinctBy(member => member.ConnectionId)
                    .Select(member => live.Members[member.ConnectionId]).ToArray();
        }
        foreach (var member in updated)
            await clients.Group(Group(live.Id)).SendAsync("memberUpdated", member);
        if (roomNameChanged && updatedRoom is not null)
            await clients.Group(Group(live.Id)).SendAsync("roomNameChanged", updatedRoom.Name);
        await clients.Group(Group(live.Id)).SendAsync("roomOwnerChanged", nextOwner);
        await clients.Group(Group(live.Id)).SendAsync("dailyOwnerReturnChanged", (long?)null);
        logger?.LogInformation("Daily card room {RoomId} owner changed from {PreviousOwner} to {NextOwner}.",
            live.Id, previousOwner, nextOwner);
    }

    public static async Task<bool> TransferExpiredDailyOwnerAsync(LiveRoom live, IRoomService rooms,
        IHubClients<IClientProxy> clients, long now, ILogger? logger = null)
    {
        Guid previous;
        Guid? successor;
        lock (live.Sync)
        {
            if (!live.IsDailyCardRoom || live.IsClosed || live.DisconnectedOwner?.AccountId is not { } owner ||
                live.OwnerReconnectUntil is not { } until || until > now) return false;
            previous = owner;
            successor = live.Members.Values
                .Where(member => member.AccountId is not null && !member.IsAdminMonitor && !member.IsHiddenFromListeners &&
                    live.IsInVoice(member, now))
                .OrderBy(member => member.SeatIndex ?? int.MaxValue)
                .Select(member => member.AccountId).FirstOrDefault();
        }
        await SetDailyOwnerAsync(live, previous, successor, rooms, clients, logger, compactSeats: true);
        return true;
    }

    public static bool IsInitialDailyOwnerGraceExpired(DateTime createdAt, long now)
    {
        var createdAtUtc = DateTime.SpecifyKind(createdAt, DateTimeKind.Utc);
        return new DateTimeOffset(createdAtUtc).ToUnixTimeMilliseconds() +
            DailyOwnerInitialGraceMilliseconds <= now;
    }

    public static async Task<bool> StartInitialDailyOwnerReturnAsync(LiveRoom live, Guid ownerAccountId,
        DateTime createdAt, IRoomService rooms, long now, ILogger? logger = null)
    {
        if (!IsInitialDailyOwnerGraceExpired(createdAt, now)) return false;
        lock (live.Sync)
        {
            if (live.IsClosed || !live.IsDailyCardRoom || live.OwnerAccountId != ownerAccountId ||
                live.OwnerReconnectUntil is not null || live.DisconnectedOwner is not null ||
                live.Members.Values.Any(member => member.IsRoomOwner && member.AccountId == ownerAccountId))
                return false;
        }

        var createdAtUtc = DateTime.SpecifyKind(createdAt, DateTimeKind.Utc);
        var deadline = new DateTimeOffset(createdAtUtc).ToUnixTimeMilliseconds() +
            DailyOwnerInitialGraceMilliseconds;
        var returnUntil = await rooms.BeginDailyOwnerReturnAsync(live.Id, ownerAccountId, deadline);
        lock (live.Sync)
        {
            if (live.IsClosed || live.OwnerAccountId != ownerAccountId) return false;
            live.DisconnectedOwner = new LiveMember("", "", false, false, false, ownerAccountId,
                IsRoomOwner: true, ExpiresAt: live.CardRoomExpiresAt, SeatIndex: 0);
            live.OwnerReconnectUntil = returnUntil;
        }
        logger?.LogInformation("Started the expired initial owner grace period for daily room {RoomId}.", live.Id);
        return true;
    }

    public async Task<object> ExtendMyTime(int? expectedPrice = null, Guid? operationId = null)
    {
        await socialFeatures.ChangeGate.WaitAsync(Context.ConnectionAborted);
        try { return await ExtendMyTimeCore(expectedPrice, operationId); }
        finally { socialFeatures.ChangeGate.Release(); }
    }

    private async Task<object> ExtendMyTimeCore(int? expectedPrice, Guid? operationId)
    {
        var (live, me) = Current();
        if (live.IsDailyCardRoom) throw new HubException("Bu odada kişisel ses süresi bulunmuyor.");
        if (!live.HasVoiceLimit || me.AccountId is not { } accountId)
            throw new HubException("Bu oda için süre uzatılamaz.");
        await live.ActivityChange.WaitAsync(Context.ConnectionAborted);
        try
        {
            lock (live.Sync)
                if (live.IsClosed || !live.Members.TryGetValue(Context.ConnectionId, out var current) ||
                    current.ExpiresAt is not { } currentExpiry || currentExpiry <= LiveRoom.Now())
                    throw new HubException("Ses süren doldu.");

            if (live.CardKind == RoomCardKind.Unlimited && me.IsRoomOwner)
            {
                if (operationId is null || operationId == Guid.Empty || cardTimeExtensions is null)
                    throw new HubException("Oda süresi için geçerli bir işlem kimliği gerekli.");
                FirebaseCardTimeExtensionResult result;
                try { result = await cardTimeExtensions.ExtendAsync(live.Id, accountId, operationId.Value, expectedPrice); }
                catch (Exception exception) when (exception is RoomUsageLimitException or GoldTransactionConflictException or InvalidOperationException)
                {
                    throw new HubException(exception.Message);
                }
                if (result.Refunded) throw new HubException("Oda kapandığı için süre uzatma iade edildi.");
                LiveMember updatedOwner;
                lock (live.Sync)
                {
                    live.CardRoomExpiresAt = result.ExpiresAt;
                    var current = live.Members[Context.ConnectionId];
                    updatedOwner = current with { ExpiresAt = result.ExpiresAt, ExtensionsUsedToday = result.UsageCount };
                    live.Members[Context.ConnectionId] = updatedOwner;
                }
                await Clients.Group(Group(live.Id)).SendAsync("cardRoomExpiryChanged", result.ExpiresAt);
                await Clients.Group(Group(live.Id)).SendAsync("memberUpdated", updatedOwner);
                var roomBalance = await wallet.GetBalanceAsync(accountId);
                await Clients.Group(AccountGroup(accountId)).SendAsync("walletBalanceChanged", roomBalance);
                logger?.LogInformation("Card room {RoomId} time extended by {AccountId}.", live.Id, accountId);
                return new { expiresAt = result.ExpiresAt, extensionsUsedToday = result.UsageCount, balance = roomBalance };
            }

            FirebaseDailyRoomUsageRecord dailyUsage;
            try { dailyUsage = await usage.RecordTimeExtensionAsync(accountId, expectedPrice); }
            catch (RoomUsageLimitException exception) { throw new HubException(exception.Message); }

            LiveMember updated;
            lock (live.Sync)
            {
                var current = live.Members[Context.ConnectionId];
                updated = current with
                {
                    ExpiresAt = current.ExpiresAt!.Value + TimeExtensionMilliseconds,
                    ExtensionsUsedToday = dailyUsage.TimeExtensions
                };
                live.Members[Context.ConnectionId] = updated;
            }
            await Clients.Group(Group(live.Id)).SendAsync("memberUpdated", updated);
            var balance = await wallet.GetBalanceAsync(accountId);
            await Clients.Group(AccountGroup(accountId)).SendAsync("walletBalanceChanged", balance);
            return new { expiresAt = updated.ExpiresAt!.Value, extensionsUsedToday = updated.ExtensionsUsedToday, balance };
        }
        finally { live.ActivityChange.Release(); }
    }

    public async Task<object> ExtendMemberTime(
        string targetConnectionId, int? expectedPrice = null, Guid? operationId = null)
    {
        await socialFeatures.ChangeGate.WaitAsync(Context.ConnectionAborted);
        try { return await ExtendMemberTimeCore(targetConnectionId, expectedPrice, operationId); }
        finally { socialFeatures.ChangeGate.Release(); }
    }

    private async Task<object> ExtendMemberTimeCore(
        string targetConnectionId, int? expectedPrice, Guid? operationId)
    {
        var (live, me) = Current();
        if (live.IsDailyCardRoom) throw new HubException("Bu odada kişisel ses süresi bulunmuyor.");
        if (me.AccountId is not { } accountId)
            throw new HubException("Süre uzatmak için bir hesaba giriş yapmalısın.");
        var price = moderation.IsAdmin(accountId) ? 0 : (await socialFeatures.GetEffectiveOperationTariffsAsync()).MemberTimeExtension;
        if (price > 0 && expectedPrice != price || expectedPrice is not null && expectedPrice != price)
            throw new HubException("Süre uzatma ücreti değişti; güncel ücreti onaylayıp tekrar dene.");
        if (price > 0 && bool.TryParse(Context.User?.FindFirstValue("is_guest"), out var isGuest) && isGuest)
            throw new HubException("Altın kullanarak süre uzatmak için üye hesabı gerekli.");

        LiveMember target;
        bool extendsCardOwner;
        lock (live.Sync)
        {
            if (live.IsClosed || !live.Members.TryGetValue(targetConnectionId, out var current))
                throw new HubException("Bu kişi artık odada değil.");
            if (current.ConnectionId == me.ConnectionId || current.AccountId == accountId)
                throw new HubException("Kendi süreni bu seçenekle uzatamazsın.");
            extendsCardOwner = live.CardKind == RoomCardKind.Unlimited && current.IsRoomOwner;
            if (extendsCardOwner && (current.AccountId is null || current.AccountId != live.OwnerAccountId))
                throw new HubException("Kartlı oda kurucusu doğrulanamadı.");
            if (current.ExpiresAt is not { } expiresAt || expiresAt <= LiveRoom.Now())
                throw new HubException("Bu kişinin uzatılabilir bir oda süresi yok.");
            target = current;
        }

        if (extendsCardOwner)
        {
            if (operationId is null || operationId == Guid.Empty || cardTimeExtensions is null || target.AccountId is not { } ownerId)
                throw new HubException("Oda süresi için geçerli bir işlem kimliği gerekli.");
            await live.ActivityChange.WaitAsync(Context.ConnectionAborted);
            try
            {
                lock (live.Sync)
                    if (live.IsClosed || !live.Members.TryGetValue(target.ConnectionId, out var current) ||
                        current.AccountId != ownerId || !current.IsRoomOwner)
                        throw new HubException("Oda kurucusu artık odada değil.");
                FirebaseCardTimeExtensionResult result;
                try
                {
                    result = await cardTimeExtensions.ExtendForMemberAsync(
                        live.Id, accountId, ownerId, operationId.Value, expectedPrice);
                }
                catch (Exception exception) when (exception is RoomUsageLimitException or GoldTransactionConflictException or InvalidOperationException)
                {
                    throw new HubException(exception.Message);
                }
                if (result.Refunded) throw new HubException("Oda kapandığı için süre uzatma iade edildi.");
                LiveMember updatedOwner;
                lock (live.Sync)
                {
                    live.CardRoomExpiresAt = result.ExpiresAt;
                    var current = live.Members[target.ConnectionId];
                    updatedOwner = current with { ExpiresAt = result.ExpiresAt, ExtensionsUsedToday = result.UsageCount };
                    live.Members[target.ConnectionId] = updatedOwner;
                }
                await Clients.Group(Group(live.Id)).SendAsync("cardRoomExpiryChanged", result.ExpiresAt);
                await Clients.Group(Group(live.Id)).SendAsync("memberUpdated", updatedOwner);
                await Clients.Client(target.ConnectionId).SendAsync("memberTimeExtended", me.DisplayName);
                var ownerBalance = await wallet.GetBalanceAsync(accountId);
                await Clients.Group(AccountGroup(accountId)).SendAsync("walletBalanceChanged", ownerBalance);
                logger?.LogInformation("Card room {RoomId} time extended for its founder by {AccountId}.", live.Id, accountId);
                return new { targetConnectionId, expiresAt = result.ExpiresAt, balance = ownerBalance };
            }
            finally { live.ActivityChange.Release(); }
        }

        var transactionId = $"member-time-extension:{Guid.NewGuid():N}";
        int balance;
        try
        {
            balance = price == 0 ? await wallet.GetBalanceAsync(accountId) : await wallet.DebitAsync(
                accountId, price, transactionId, $"{target.DisplayName} için oda süresi uzatma");
        }
        catch (GoldWalletInsufficientFundsException exception)
        {
            throw new HubException(exception.Message);
        }

        LiveMember? updated = null;
        lock (live.Sync)
        {
            if (!live.IsClosed &&
                live.Members.TryGetValue(targetConnectionId, out var current) &&
                current.ExpiresAt is { } currentExpiry &&
                currentExpiry > LiveRoom.Now())
            {
                updated = current with { ExpiresAt = currentExpiry + TimeExtensionMilliseconds };
                live.Members[targetConnectionId] = updated;
            }
        }

        if (updated is null)
        {
            var refundedBalance = price == 0 ? balance : await wallet.CreditAsync(
                accountId,
                price,
                $"refund:{transactionId}",
                "Uzatılamayan oda süresi için altın iadesi");
            await Clients.Group(AccountGroup(accountId)).SendAsync("walletBalanceChanged", refundedBalance);
            throw new HubException(price == 0 ? "Bu kişinin süresi artık uzatılamıyor." :
                $"Bu kişinin süresi artık uzatılamıyor; {price} altın bakiyene iade edildi.");
        }

        await Clients.Group(Group(live.Id)).SendAsync("memberUpdated", updated);
        await Clients.Client(targetConnectionId).SendAsync("memberTimeExtended", me.DisplayName);
        await Clients.Group(AccountGroup(accountId)).SendAsync("walletBalanceChanged", balance);
        return new { targetConnectionId, expiresAt = updated.ExpiresAt!.Value, balance };
    }

    public async Task<object> SendGift(string targetConnectionId, string giftId, int expectedAmount, int expectedFee)
    {
        await socialFeatures.ChangeGate.WaitAsync(Context.ConnectionAborted);
        try { return await SendGiftCore(targetConnectionId, giftId, expectedAmount, expectedFee); }
        finally { socialFeatures.ChangeGate.Release(); }
    }

    public async Task<object> SendGoldTip(string targetConnectionId, Guid operationId)
    {
        await socialFeatures.ChangeGate.WaitAsync(Context.ConnectionAborted);
        try
        {
            if (!await socialFeatures.IsEnabledAsync(SocialFeatureSettings.Gold, Context.ConnectionAborted))
                throw new HubException("Altın özelliği kapalı.");
            if (operationId == Guid.Empty) throw new HubException("Altın gönderme işlemi geçersiz.");
            var (live, me) = Current();
            if (me.AccountId is not { } senderId || me.IsGuest)
                throw new HubException("Altın göndermek için üye hesabı gerekli.");

            LiveMember target;
            lock (live.Sync)
            {
                if (live.Bots.Concat(live.BotSpeakers).Any(bot => bot.Id == targetConnectionId))
                    throw new HubException("Bu hesaba altın gönderilemiyor.");
                if (live.IsClosed || !live.Members.TryGetValue(targetConnectionId, out var current))
                    throw new HubException("Bu kişi artık odada değil.");
                if (current.AccountId is not { } recipientId || current.IsGuest)
                    throw new HubException("Altın yalnızca üye hesabına gönderilebilir.");
                if (recipientId == senderId) throw new HubException("Kendine altın gönderemezsin.");
                target = current;
            }

            GoldGiftTransferResult transfer;
            try
            {
                transfer = await wallet.SendGiftAsync(senderId, target.AccountId!.Value, 1, 0,
                    target.DisplayName, operationId);
            }
            catch (GoldWalletInsufficientFundsException exception) { throw new HubException(exception.Message); }
            catch (GoldGiftTransferException exception) { throw new HubException(exception.Message); }
            catch (GoldTransactionConflictException exception) { throw new HubException(exception.Message); }
            catch (InvalidOperationException exception) { throw new HubException(exception.Message); }

            var effect = live.SetMemberGift(targetConnectionId, target.AccountId!.Value, "gold", (senderId, operationId));
            await Clients.Group(AccountGroup(senderId)).SendAsync("walletBalanceChanged", transfer.SenderBalance);
            await Clients.Group(AccountGroup(target.AccountId.Value)).SendAsync("walletBalanceChanged", transfer.RecipientBalance);
            if (effect is not null)
                await Clients.Group(Group(live.Id)).SendAsync("roomGiftReceived", effect);
            return new { transfer.SenderBalance, transfer.RecipientBalance };
        }
        finally { socialFeatures.ChangeGate.Release(); }
    }

    private async Task<object> SendGiftCore(string targetConnectionId, string giftId, int expectedAmount, int expectedFee)
    {
        if (!await socialFeatures.IsEnabledAsync(SocialFeatureSettings.Gold, Context.ConnectionAborted))
            throw new HubException("Altın özelliği kapalı.");
        var gift = (await socialFeatures.GetGiftsAsync(Context.ConnectionAborted)).FirstOrDefault(item => item.Id == giftId)
            ?? throw new HubException("Hediye bulunamadı.");
        if (gift.Amount != expectedAmount || gift.Fee != expectedFee)
            throw new HubException("Hediye tarifesi değişti; hediyeyi tekrar seçip onayla.");
        var (live, me) = Current();
        if (me.AccountId is not { } senderId || me.IsGuest)
            throw new HubException("Hediye göndermek için üye hesabı gerekli.");

        LiveMember target;
        lock (live.Sync)
        {
            if (live.Bots.Concat(live.BotSpeakers).Any(bot => bot.Id == targetConnectionId))
                throw new HubException("Bu hesaba hediye gönderilemiyor.");
            if (live.IsClosed || !live.Members.TryGetValue(targetConnectionId, out var current))
                throw new HubException("Bu kişi artık odada değil.");
            if (current.AccountId is not { } recipientId || current.IsGuest)
                throw new HubException("Hediye yalnızca üye hesabına gönderilebilir.");
            if (recipientId == senderId)
                throw new HubException("Kendine hediye gönderemezsin.");
            target = current;
        }

        GoldGiftTransferResult transfer;
        try
        {
            transfer = await wallet.SendGiftAsync(senderId, target.AccountId!.Value, gift.Amount, gift.Fee, target.DisplayName);
        }
        catch (GoldWalletInsufficientFundsException exception)
        {
            throw new HubException(exception.Message);
        }
        catch (GoldGiftTransferException exception)
        {
            throw new HubException(exception.Message);
        }
        catch (InvalidOperationException exception)
        {
            throw new HubException(exception.Message);
        }

        var effect = live.SetMemberGift(targetConnectionId, target.AccountId!.Value, gift.Id);
        var notice = SystemMessage($"{me.DisplayName}, {target.DisplayName} kişisine {transfer.Amount} altınlık hediye gönderdi.");
        lock (live.Sync) live.AddChat(notice);
        await Clients.Group(Group(live.Id)).SendAsync("chat", notice);
        await Clients.Group(AccountGroup(senderId)).SendAsync("walletBalanceChanged", transfer.SenderBalance);
        await Clients.Group(AccountGroup(target.AccountId.Value)).SendAsync("walletBalanceChanged", transfer.RecipientBalance);
        if (effect is not null)
            await Clients.Group(Group(live.Id)).SendAsync("roomGiftReceived", effect);
        return new
        {
            transfer.SenderBalance,
            transfer.RecipientBalance,
            transfer.Amount,
            transfer.Fee,
            transfer.RecipientAmount
        };
    }

    private async Task<bool> ReplaceAccountSessionsAsync(Guid accountId, Guid destinationRoomId, bool destinationIsControlRoom, bool isAdminMonitor)
    {
        var replacingSameRoom = false;
        foreach (var previous in presence.Rooms)
        {
            await previous.ActivityChange.WaitAsync(Context.ConnectionAborted);
            try
            {
                LiveMember[] matches;
                lock (previous.Sync)
                    matches = previous.Members.Values.Where(member => member.AccountId == accountId &&
                        (member.ConnectionId == Context.ConnectionId ||
                         !(isAdminMonitor && previous.IsAdminControlRoom ||
                           destinationIsControlRoom && member.IsAdminMonitor))).ToArray();
                if (matches.Length == 0) continue;

                if (previous.Id != destinationRoomId && previous.IsGroupRoom && !previous.IsDailyCardRoom &&
                    previous.OwnerAccountId == accountId)
                {
                    await CloseOwnedRoomLockedAsync(previous, accountId,
                        matches.Where(member => member.ConnectionId != Context.ConnectionId)
                            .Select(member => member.ConnectionId).ToArray());
                    continue;
                }

                if (previous.Id == destinationRoomId)
                {
                    replacingSameRoom = true;
                    lock (previous.Sync)
                    {
                        var now = LiveRoom.Now();
                        var voice = matches.FirstOrDefault(member => member.ExpiresAt > now && previous.IsInVoice(member, now));
                        if (previous.HasVoiceLimit && voice?.ExpiresAt is { } expiry)
                            previous.DisconnectedVoice[accountId] = (expiry, now + 30_000, voice.SeatIndex, voice.InTabooVoice);
                        var owner = matches.FirstOrDefault(member => member.IsRoomOwner);
                        if (previous.IsGroupRoom && owner is not null)
                        {
                            previous.DisconnectedOwner = owner;
                            previous.OwnerReconnectUntil = now + 30_000;
                        }
                    }
                }
                else await RevokeDepartingModeratorAsync(previous, matches[0]);

                foreach (var member in matches)
                {
                    await LeaveLockedAsync(previous, member.ConnectionId, previous.Id == destinationRoomId,
                        relinquishDailyOwner: previous.Id != destinationRoomId);
                    if (member.ConnectionId != Context.ConnectionId)
                        await Clients.Client(member.ConnectionId).SendAsync("roomSessionReplaced");
                }
            }
            finally { previous.ActivityChange.Release(); }
        }
        return replacingSameRoom;
    }

    private async Task RemoveUnavailableOkey101FlagsAsync(LiveRoom live)
    {
        var removed = false;
        foreach (var flag in okey101Matchmaking.GetFlags().Where(flag => flag.RoomId == live.Id))
            removed |= presence.RemoveUnavailableOkey101Flag(flag, okey101Matchmaking);
        if (removed) await Clients.All.SendAsync("okey101FlagsChanged");
    }

    private async Task CloseOwnedRoomLockedAsync(LiveRoom live, Guid ownerAccountId, string[]? replacedConnections = null)
    {
        bool resetAdminVisibility;
        lock (live.Sync)
            resetAdminVisibility = moderation.IsAdmin(ownerAccountId) &&
                live.Members.Values.Any(member => member.AccountId == ownerAccountId && !member.IsHiddenFromListeners);
        var closure = presence.RequestClose(live, ownerAccountId);
        if (closure is null) return;
        await RemoveUnavailableOkey101FlagsAsync(live);
        if (!await rooms.CloseOwnedPublicRoomAsync(ownerAccountId, live.Id))
            throw new HubException("Herkese açık oda kapatılamadı.");
        if (replacedConnections is not null)
            foreach (var connectionId in replacedConnections)
                await Clients.Client(connectionId).SendAsync("roomSessionReplaced");
        await Clients.Group(Group(live.Id)).SendAsync("roomClosed");
        foreach (var connectionId in closure.ConnectionIds)
            await Groups.RemoveFromGroupAsync(connectionId, Group(live.Id));
        presence.CompleteClose(live.Id);
        if (resetAdminVisibility) await ResetPrimaryAdminVisibilityAsync(ownerAccountId);
    }

    public async Task LeaveRoom()
    {
        var (live, me) = Current();
        await live.ActivityChange.WaitAsync(Context.ConnectionAborted);
        try
        {
            if (live.IsPublic && !live.IsDailyCardRoom && me.IsRoomOwner && me.AccountId is { } ownerAccountId)
            {
                await CloseOwnedRoomLockedAsync(live, ownerAccountId);
                return;
            }
            await RevokeDepartingModeratorAsync(live, me);
            if (presence.ForConnection(Context.ConnectionId) == live)
                await LeaveLockedAsync(live, Context.ConnectionId);
        }
        finally { live.ActivityChange.Release(); }
    }

    private async Task RevokeDepartingModeratorAsync(LiveRoom live, LiveMember member)
    {
        if (!live.IsOneToOne && member.AccountId is { } accountId && !member.IsRoomOwner && (member.CanInvite || member.CanKick))
            await rooms.RevokeModeratorAsync(live.Id, accountId);
    }

    public async Task<long> ExtendPairRoomTime(Guid operationId, string optionId, int hours, int expectedPrice)
    {
        if (pairRoomTimeExtensions is null) throw new HubException("İkili oda süre uzatma özelliği kullanılamıyor.");
        var (live, member) = Current();
        if (!live.IsOneToOne || member.AccountId is not { } accountId)
            throw new HubException("İkili oda süresini yalnızca katılımcılar uzatabilir.");

        await socialFeatures.ChangeGate.WaitAsync(Context.ConnectionAborted);
        try
        {
            await live.ActivityChange.WaitAsync(Context.ConnectionAborted);
            try
            {
                lock (live.Sync)
                {
                    if (live.IsClosed || !live.Members.TryGetValue(member.ConnectionId, out var current) ||
                        current.AccountId != accountId)
                        throw new HubException("Odaya erişimin sona erdi.");
                }
                FirebasePairRoomExtensionResult result;
                try
                {
                    result = await pairRoomTimeExtensions.ExtendAsync(
                        live.Id, accountId, operationId, optionId, hours, expectedPrice);
                }
                catch (GoldWalletInsufficientFundsException exception)
                {
                    throw new HubException(exception.Message);
                }
                catch (Exception exception) when (exception is InvalidOperationException or GoldTransactionConflictException or ArgumentException)
                {
                    throw new HubException(exception.Message);
                }

                lock (live.Sync) live.PairRoomExpiresAt = result.ExpiresAt;
                await Clients.Group(Group(live.Id)).SendAsync("pairRoomExpiryChanged", result.ExpiresAt);
                if (result.Price > 0)
                    await Clients.Group(AccountGroup(accountId)).SendAsync("walletBalanceChanged", await wallet.GetBalanceAsync(accountId));
                return result.ExpiresAt;
            }
            finally { live.ActivityChange.Release(); }
        }
        finally { socialFeatures.ChangeGate.Release(); }
    }

    public async Task SetRoomLocked(bool locked)
    {
        var (live, me) = Current();
        await socialFeatures.ChangeGate.WaitAsync(Context.ConnectionAborted);
        try
        {
            await live.ActivityChange.WaitAsync(Context.ConnectionAborted);
            try
            {
                lock (live.Sync)
                {
                    if (live.IsClosed || live.OwnerAccountId is null ||
                        !live.Members.TryGetValue(me.ConnectionId, out var actor) ||
                        actor.AccountId is null || (!actor.IsRoomOwner && !actor.CanInvite && !actor.CanKick))
                        throw new HubException("Odayı yalnızca kurucu veya moderatör kilitleyebilir.");
                }
                if (!await rooms.SetPrivateRoomLockAsync(live.Id, me.AccountId!.Value, locked))
                    throw new HubException("Oda kilidi değiştirilemedi.");
                lock (live.Sync) live.IsLocked = locked;
                await Clients.Group(Group(live.Id)).SendAsync("roomLockChanged", locked);
                if (locked) await RemoveUnavailableOkey101FlagsAsync(live);
            }
            finally { live.ActivityChange.Release(); }
        }
        finally { socialFeatures.ChangeGate.Release(); }
    }

    public async Task SetMemberMuted(string targetConnectionId, bool muted)
    {
        var (live, me) = Current();
        await live.ActivityChange.WaitAsync(Context.ConnectionAborted);
        try
        {
            Guid actorId;
            Guid targetId;
            lock (live.Sync)
            {
                if (live.IsClosed || live.IsOneToOne || live.OwnerAccountId is null ||
                    !live.Members.TryGetValue(me.ConnectionId, out var actor) ||
                    actor.AccountId is not { } accountId || (!actor.IsRoomOwner && !actor.CanInvite && !actor.CanKick))
                    throw new HubException("Kişileri yalnızca kurucu veya moderatör susturabilir.");
                if (!live.Members.TryGetValue(targetConnectionId, out var target) || target.AccountId is not { } memberId ||
                    memberId == accountId || target.IsRoomOwner ||
                    !actor.IsRoomOwner && (target.CanInvite || target.CanKick))
                    throw new HubException("Bu kişiyi susturma yetkin yok.");
                actorId = accountId;
                targetId = memberId;
            }
            if (!await rooms.SetPrivateRoomMuteAsync(live.Id, actorId, targetId, muted))
                throw new HubException("Mikrofon yetkisi değiştirilemedi.");
            LiveMember[] updated;
            lock (live.Sync)
            {
                updated = live.Members.Values.Where(member => member.AccountId == targetId)
                    .Select(member => member with { IsMuted = muted, Mic = muted ? false : member.Mic }).ToArray();
                foreach (var member in updated) live.Members[member.ConnectionId] = member;
            }
            foreach (var member in updated)
                await Clients.Group(Group(live.Id)).SendAsync("memberUpdated", member);
        }
        finally { live.ActivityChange.Release(); }
    }

    public RoomPollPersonalView GetRoomPoll()
    {
        var (live, me) = Current();
        lock (live.Sync)
        {
            if (live.IsClosed || !live.Members.ContainsKey(me.ConnectionId))
                throw new HubException("Önce odaya katılmalısın.");
            if (live.IsPublic && me.CommunityRestrictedUntil is { } restrictedUntil)
            {
                if (restrictedUntil <= LiveRoom.Now())
                    live.Members[me.ConnectionId] = me with { CommunityRestrictedUntil = null, SeatBlocked = false };
                else
                    throw new HubException($"Toplu rapor kısıtlaması nedeniyle mesaj gönderemezsin. {Math.Ceiling((restrictedUntil - LiveRoom.Now()) / 60000d):0} dakika kaldı.");
            }
            return new(live.Poll?.View(), me.AccountId is { } id ? live.Poll?.VoteFor(id) : null);
        }
    }

    public async Task CreateRoomPoll(string question, string[] options)
    {
        var (live, me) = Current();
        question = (question ?? "").Trim();
        options = options?.Select(option => (option ?? "").Trim()).ToArray() ?? [];
        if (question.Length is < 1 or > 120 || options.Length is < 2 or > 6 ||
            options.Any(option => option.Length is < 1 or > 80) ||
            options.Distinct(StringComparer.OrdinalIgnoreCase).Count() != options.Length)
            throw new HubException("Soru ve birbirinden farklı 2-6 seçenek gir.");
        await socialFeatures.ChangeGate.WaitAsync(Context.ConnectionAborted);
        try
        {
            var settings = await socialFeatures.GetRoomPollSettingsAsync(Context.ConnectionAborted);
            if (!settings.Enabled) throw new HubException("Anketler kapalı.");
            RoomPollView view;
            lock (live.Sync)
            {
                if (live.IsClosed || !live.Members.TryGetValue(me.ConnectionId, out var actor))
                    throw new HubException("Önce odaya katılmalısın.");
                if (live.OwnerAccountId is null || actor.AccountId is null ||
                    (!actor.IsRoomOwner && !actor.CanInvite && !actor.CanKick))
                    throw new HubException("Anketi yalnızca oda kurucusu veya moderatör başlatabilir.");
                if (live.Poll is { } current && current.EndsAt + 15_000L > LiveRoom.Now())
                    throw new HubException(current.EndsAt > LiveRoom.Now()
                        ? "Odada zaten açık bir anket var."
                        : "Biten anketi kapatmayı veya otomatik kapanmasını bekle.");
                live.Poll = new RoomPoll(question, options, LiveRoom.Now() + settings.DurationSeconds * 1000L);
                view = live.Poll.View();
            }
            await Clients.Group(Group(live.Id)).SendAsync("roomPollChanged", view);
        }
        finally { socialFeatures.ChangeGate.Release(); }
    }

    public async Task VoteRoomPoll(Guid pollId, int option)
    {
        var (live, me) = Current();
        await socialFeatures.ChangeGate.WaitAsync(Context.ConnectionAborted);
        try
        {
            var settings = await socialFeatures.GetRoomPollSettingsAsync(Context.ConnectionAborted);
            if (!settings.Enabled) throw new HubException("Anketler kapalı.");
            RoomPollView view;
            lock (live.Sync)
            {
                if (live.IsClosed || !live.Members.TryGetValue(me.ConnectionId, out var actor) || actor.AccountId is not { } accountId)
                    throw new HubException("Oy vermek için odaya üye hesabınla katılmalısın.");
                if (live.Poll is not { } poll || poll.Id != pollId)
                    throw new HubException("Anket bulunamadı.");
                if (option < 0 || option >= poll.Options.Length) throw new HubException("Geçersiz seçenek.");
                var now = LiveRoom.Now();
                if (now >= poll.EndsAt) throw new HubException("Anket sona erdi.");
                poll.Vote(accountId, option, now);
                view = poll.View();
            }
            await Clients.Group(Group(live.Id)).SendAsync("roomPollChanged", view);
        }
        finally { socialFeatures.ChangeGate.Release(); }
    }

    public async Task CloseRoomPoll(Guid pollId)
    {
        var (live, me) = Current();
        lock (live.Sync)
        {
            if (live.IsClosed || !live.Members.TryGetValue(me.ConnectionId, out var actor))
                throw new HubException("Önce odaya katılmalısın.");
            if (live.OwnerAccountId is null || actor.AccountId is null ||
                (!actor.IsRoomOwner && !actor.CanInvite && !actor.CanKick))
                throw new HubException("Anketi yalnızca oda kurucusu veya moderatör kapatabilir.");
            if (live.Poll is not { } poll || poll.Id != pollId)
                throw new HubException("Anket bulunamadı.");
            if (LiveRoom.Now() < poll.EndsAt)
                throw new HubException("Anket bitmeden kapatılamaz.");
            live.Poll = null;
        }
        await Clients.Group(Group(live.Id)).SendAsync("roomPollChanged", (RoomPollView?)null);
    }

    public async Task SendChat(string text, string? replyToMessageId = null)
    {
        var (live, me) = Current();
        text = (text ?? "").Trim();
        if (text.Length == 0) return;
        await live.ActivityChange.WaitAsync(Context.ConnectionAborted);
        try
        {
            ChatMessage? reply;
            ChatMessage message;
            lock (live.Sync)
            {
                if (live.IsClosed || !live.Members.ContainsKey(me.ConnectionId))
                    throw new HubException("Önce odaya katılmalısın.");
                if (live.IsPublic && me.CommunityRestrictedUntil is { } restrictedUntil)
                {
                    if (restrictedUntil <= LiveRoom.Now())
                        live.Members[me.ConnectionId] = me with { CommunityRestrictedUntil = null, SeatBlocked = false };
                    else
                        throw new HubException($"Toplu rapor kısıtlaması nedeniyle mesaj düzenleyemezsin. {Math.Ceiling((restrictedUntil - LiveRoom.Now()) / 60000d):0} dakika kaldı.");
                }
                var repliedTo = replyToMessageId is null ? null : live.Chat.FirstOrDefault(item =>
                    item.Id == replyToMessageId && !item.System);
                if (replyToMessageId is not null && repliedTo is null)
                    throw new HubException("Yanıtlanacak mesaj bulunamadı.");
                message = new ChatMessage(
                    Guid.NewGuid().ToString("N"),
                    me.ConnectionId,
                    me.DisplayName,
                    text.Length > 500 ? text[..500] : text,
                    LiveRoom.Now(),
                    AvatarId: me.AvatarId,
                    ReplyToMessageId: repliedTo?.Id,
                    ReplyToDisplayName: repliedTo?.DisplayName,
                    ReplyToText: repliedTo?.Text,
                    AccountId: me.AccountId);
                live.AddChat(message);
                reply = live.ReplyToGreeting(message.Text);
                if (reply is not null) live.PendingReplies.Add(new PendingRoomReply(reply, LiveRoom.Now() + 5_000));
            }
            await SaveRoomChatMessageAsync(live.Id, message, Context.ConnectionAborted);
            await Clients.Group(Group(live.Id)).SendAsync("chat", message);
            if (reply is not null) await Clients.Group(Group(live.Id)).SendAsync("roomTyping", reply.Id, reply.DisplayName, true);
        }
        finally { live.ActivityChange.Release(); }
    }

    public async Task EditChat(string messageId, string text)
    {
        var (live, me) = Current();
        text = (text ?? "").Trim();
        if (text.Length == 0) return;
        text = text.Length > 500 ? text[..500] : text;
        ChatMessage? edited = null;
        await live.ActivityChange.WaitAsync(Context.ConnectionAborted);
        try
        {
            lock (live.Sync)
            {
                if (live.IsClosed || !live.Members.ContainsKey(me.ConnectionId))
                    throw new HubException("Önce odaya katılmalısın.");
                var index = live.Chat.FindIndex(message => message.Id == messageId && message.ConnectionId == me.ConnectionId && !message.System);
                if (index < 0) throw new HubException("Mesaj bulunamadı veya düzenleme yetkin yok.");
                if (live.Chat[index].IsDeleted) throw new HubException("Silinen mesaj düzenlenemez.");
                edited = live.Chat[index] with { Text = text };
                live.Chat[index] = edited;
            }

            if (edited is null) throw new InvalidOperationException("Düzenlenen mesaj bulunamadı.");
            await UpdateRoomChatMessageAsync(live.Id, edited, Context.ConnectionAborted);
            await Clients.Group(Group(live.Id)).SendAsync("chatEdited", edited);
        }
        finally { live.ActivityChange.Release(); }
    }

    public async Task ReactToChat(string messageId, string emoji)
    {
        if (!MessageReactions.IsAllowed(emoji)) throw new HubException("Geçersiz tepki.");
        var (live, me) = Current();
        await live.ActivityChange.WaitAsync(Context.ConnectionAborted);
        try
        {
            ChatMessage changed;
            lock (live.Sync)
            {
                if (live.IsClosed || !live.Members.ContainsKey(me.ConnectionId))
                    throw new HubException("Önce odaya katılmalısın.");
                var message = live.Chat.FirstOrDefault(item => item.Id == messageId && !item.System && !item.IsDeleted)
                    ?? throw new HubException("Mesaj bulunamadı.");
                var actor = me.AccountId?.ToString("N") ?? me.ConnectionId;
                changed = message with { Reactions = MessageReactions.Toggle(message.Reactions, actor, emoji) };
            }
            await UpdateRoomChatMessageAsync(live.Id, changed, Context.ConnectionAborted);
            lock (live.Sync)
            {
                var index = live.Chat.FindIndex(item => item.Id == messageId);
                if (index >= 0) live.Chat[index] = changed;
            }
            await Clients.Group(Group(live.Id)).SendAsync("chatReactions", messageId, changed.Reactions);
        }
        finally { live.ActivityChange.Release(); }
    }

    public async Task DeleteChat(string messageId)
    {
        var (live, me) = Current();
        await live.ActivityChange.WaitAsync(Context.ConnectionAborted);
        ChatMessage deleted;
        Guid[] administratorIds;
        try
        {
            lock (live.Sync)
            {
                if (live.IsClosed || !live.Members.ContainsKey(me.ConnectionId))
                    throw new HubException("Önce odaya katılmalısın.");
                var index = live.Chat.FindIndex(message => message.Id == messageId && message.ConnectionId == me.ConnectionId && !message.System);
                if (index < 0) throw new HubException("Mesaj bulunamadı veya silme yetkin yok.");
                if (live.Chat[index].IsDeleted) return;
                deleted = live.Chat[index] with { IsDeleted = true };
                live.Chat[index] = deleted;
                administratorIds = live.Members.Values
                    .Where(member => member.AccountId is not null)
                    .Select(member => member.AccountId!.Value)
                    .Distinct()
                    .ToArray();
            }
            await UpdateRoomChatMessageAsync(live.Id, deleted, Context.ConnectionAborted);
            await Clients.Group(Group(live.Id)).SendAsync("chatDeleted", messageId);
            var visibleAdministrators = new List<Guid>();
            foreach (var administratorId in administratorIds)
                if (await moderation.IsAdministratorAsync(administratorId, Context.ConnectionAborted))
                    visibleAdministrators.Add(administratorId);
            await Task.WhenAll(visibleAdministrators.Select(administratorId =>
                Clients.Group(AccountGroup(administratorId)).SendAsync("chatEdited", deleted)));
        }
        finally { live.ActivityChange.Release(); }
    }

    private async Task<IReadOnlyList<ChatMessage>> GetRoomChatHistoryAsync(Guid roomId, CancellationToken cancellationToken)
    {
       if (database is null) return [];
       var path = $"roomChats/{roomId:N}";
       var record = await database.GetAsync<FirebaseRoomChatRecord>(path, cancellationToken);
       if (record is null) return [];
       var cutoff = LiveRoom.Now() - RoomChatHistoryMilliseconds;
       var recent = record.Messages.Where(message => message.SentAt >= cutoff).OrderBy(message => message.SentAt)
           .Select(ToChatMessage).ToList();
       if (recent.Count != record.Messages.Count)
           await database.UpdateAsync<FirebaseRoomChatRecord>(path, current =>
           {
               current.Messages = current.Messages.Where(message => message.SentAt >= cutoff).ToList();
               return current;
           }, cancellationToken);
       return recent;
    }

    private async Task SaveRoomChatMessageAsync(Guid roomId, ChatMessage message, CancellationToken cancellationToken)
    {
       if (database is null) return;
       var path = $"roomChats/{roomId:N}";
       try
       {
           await database.UpdateAsync<FirebaseRoomChatRecord>(path, current =>
           {
               var cutoff = LiveRoom.Now() - RoomChatHistoryMilliseconds;
               current.Messages = current.Messages.Where(item => item.SentAt >= cutoff).Append(ToStoredChatMessage(message)).ToList();
               return current;
           }, cancellationToken);
       }
       catch (KeyNotFoundException)
       {
           if (!await database.TryCreateAsync(path, new FirebaseRoomChatRecord { Messages = [ToStoredChatMessage(message)] }, cancellationToken))
               await database.UpdateAsync<FirebaseRoomChatRecord>(path, current =>
               {
                   var cutoff = LiveRoom.Now() - RoomChatHistoryMilliseconds;
                   current.Messages = current.Messages.Where(item => item.SentAt >= cutoff).Append(ToStoredChatMessage(message)).ToList();
                   return current;
               }, cancellationToken);
       }
    }

    private async Task UpdateRoomChatMessageAsync(Guid roomId, ChatMessage message, CancellationToken cancellationToken)
    {
       if (database is null) return;
       await database.UpdateAsync<FirebaseRoomChatRecord>($"roomChats/{roomId:N}", current =>
       {
           var index = current.Messages.FindIndex(item => item.Id == message.Id);
           if (index >= 0) current.Messages[index] = ToStoredChatMessage(message);
           return current;
       }, cancellationToken);
    }

    private static IReadOnlyList<ChatMessage> MergeChatHistory(
       IReadOnlyList<ChatMessage> persisted, IReadOnlyList<ChatMessage> live)
    {
       var messages = persisted.ToDictionary(message => message.Id);
       foreach (var message in live) messages[message.Id] = message;
       var ordered = messages.Values.OrderBy(message => message.SentAt).ToArray();
       var deletedIds = ordered.Where(message => message.IsDeleted).Select(message => message.Id).ToHashSet();
       return ordered.Select(message => message.ReplyToMessageId is { } replyId && deletedIds.Contains(replyId)
           ? message with { ReplyToText = ordered.FirstOrDefault(target => target.Id == replyId)?.Text ?? "Mesaj silindi" }
           : message).ToArray();
    }

    private static ChatMessage ToChatMessage(FirebaseRoomChatMessageRecord message) => new(
        message.Id, message.ConnectionId, message.DisplayName, message.Text, message.SentAt,
        message.System, message.AvatarId, message.ReplyToMessageId, message.ReplyToDisplayName,
        message.ReplyToText, message.IsDeleted, message.Reactions, message.AccountId);

    private static FirebaseRoomChatMessageRecord ToStoredChatMessage(ChatMessage message) => new(
        message.Id, message.ConnectionId, message.DisplayName, message.Text, message.SentAt,
        message.System, message.AvatarId, message.ReplyToMessageId, message.ReplyToDisplayName,
        message.ReplyToText, message.IsDeleted, message.Reactions, message.AccountId);

    public async Task SetChatTyping(bool typing)
    {
        var (live, me) = Current();
        lock (live.Sync)
        {
            if (live.IsClosed || !live.Members.ContainsKey(me.ConnectionId))
                throw new HubException("Önce odaya katılmalısın.");
        }
        await Clients.OthersInGroup(Group(live.Id)).SendAsync("roomTyping", me.ConnectionId, me.DisplayName, typing);
    }

    public async Task SendGamePlayer(GamePlayerUpdate update)
    {
        var (live, me) = Current();
        if (live.IsPublic || !live.IsOneToOne)
            throw new HubException("Oyun yalnızca iki kişilik özel odalarda kullanılabilir.");
        if (update is null ||
            !double.IsFinite(update.X) || update.X is < 0 or > 960 ||
            !double.IsFinite(update.Y) || update.Y is < 0 or > 480 ||
            !double.IsFinite(update.VelocityX) || update.VelocityX is < -300 or > 300 ||
            !double.IsFinite(update.VelocityY) || update.VelocityY is < -750 or > 750)
            throw new HubException("Oyun durumu geçersiz.");

        var now = LiveRoom.Now();
        lock (live.Sync)
        {
            var pairMembers = live.Members.Values.Where(IsPairParticipant).ToArray();
            if (pairMembers.Length != 2 || !pairMembers.Any(member => member.ConnectionId == me.ConnectionId))
                throw new HubException("Oyun için iki oyuncunun da odada olması gerekiyor.");
            if (live.GameStateSentAt.TryGetValue(me.ConnectionId, out var lastSentAt) && now - lastSentAt < 40)
                return;
            live.GameStateSentAt[me.ConnectionId] = now;
        }

        await Clients.OthersInGroup(Group(live.Id)).SendAsync("gamePlayer", new
        {
            connectionId = me.ConnectionId,
            update.X,
            update.Y,
            update.VelocityX,
            update.VelocityY,
            update.Grounded,
            update.Ready,
            update.GateUnlocked,
            update.Won,
            updatedAt = now
        });
    }

    private static bool IsPairParticipant(LiveMember member) => member.IsRoomOwner || member.CanKick;

    private static void EnsurePairRoomCapacity(LiveRoom live, Guid? accountId, bool hasAdminRoomAccess)
    {
        if (!live.IsOneToOne || live.Members.Values.Any(member => member.AccountId == accountId))
            return;
        if (live.Members.Count >= 3)
            throw new HubException("İki kişilik oda, yönetici dâhil en fazla üç kişi kabul edebilir.");
        if (live.Members.Values.Count(IsPairParticipant) >= 2 && !hasAdminRoomAccess)
            throw new HubException("Bu özel oda yalnızca kurucu ve seçilen arkadaşı içindir.");
    }

    public Task<QueueItemDto> AddToQueue(string url) => AddToQueueCore(url, null, null);

    public Task<QueueItemDto> AddPlaylistTrack(string url, Guid playlistId, Guid playlistTrackId)
    {
        if (playlistId == Guid.Empty || playlistTrackId == Guid.Empty)
            throw new HubException("Playlist bilgisi geçersiz.");
        return AddToQueueCore(url, playlistId, playlistTrackId);
    }

    private async Task<QueueItemDto> AddToQueueCore(string url, Guid? playlistId, Guid? playlistTrackId)
    {
        var (live, me) = Current();
        EnsureMediaEnabled(live);
        await live.QueueChange.WaitAsync(Context.ConnectionAborted);
        try
        {
            if (live.ListenerOnly &&
                await youTubeDurationPolicy.RejectionAsync(url, Context.ConnectionAborted) is { } rejection)
                throw new HubException(rejection);
            if (playlistId is not null)
            {
                if (!live.IsOneToOne && (!live.IsGroupRoom || me.AccountId != live.OwnerAccountId))
                    throw new HubException("Bu odada playlist oynatma yetkin yok.");
                var existing = (await rooms.GetQueueAsync(live.Id))
                    .FirstOrDefault(item => item.PlaylistId == playlistId && item.PlaylistTrackId == playlistTrackId);
                if (existing is not null) return existing;
            }
            var existingQueue = live.ListenerOnly && live.Playback.ItemId is null
                ? await rooms.GetQueueAsync(live.Id) : null;
            var existingStart = existingQueue is null ? null : await FirstPlayableMusicItemAsync(existingQueue.Where(x => !x.Played));
            var item = await rooms.AddQueueAsync(live.Id, new AddQueueItemRequest(url, null, null, me.DisplayName),
                live.ListenerOnly ? me.AccountId : null, playlistId, playlistTrackId)
                ?? throw new HubException("Geçerli bir bağlantı yapıştır (https://... ile başlamalı).");
            if (live.ListenerOnly && await socialFeatures.IsEnabledAsync(SocialFeatureSettings.Gold, Context.ConnectionAborted))
            {
                if (me.AccountId is not { } accountId)
                {
                    await rooms.RemoveQueueAsync(live.Id, item.Id);
                    throw new HubException("Şarkı eklemek için üye hesabıyla giriş yapmalısın.");
                }
                try
                {
                    var balance = await wallet.DebitAsync(accountId, 1,
                        $"music-queue:{live.Id:N}:{item.Id:N}", "Şarkı Dinle odasına şarkı ekleme");
                    await Clients.Group(AccountGroup(accountId)).SendAsync("walletBalanceChanged", balance);
                }
                catch (GoldWalletInsufficientFundsException exception)
                {
                    await rooms.RemoveQueueAsync(live.Id, item.Id);
                    throw new HubException(exception.Message);
                }
            }
            var queue = await rooms.GetQueueAsync(live.Id);
            await Clients.Group(Group(live.Id)).SendAsync("queue", queue);

            var startItem = live.ListenerOnly ? existingStart ?? item : item;
            var startNow = false;
            lock (live.Sync)
            {
                if (live.Playback.ItemId is null && startItem is not null)
                {
                    live.Playback = new PlaybackState(startItem.Id, true, 0, LiveRoom.Now());
                    live.CurrentItem = startItem;
                    startNow = true;
                }
            }
            if (startNow)
            {
                await BroadcastCurrentItem(live);
                await BroadcastPlayback(live);
            }
            return item;
        }
        finally { live.QueueChange.Release(); }
    }

    public async Task PlayYouTubeNow(string videoId, string title, string? author)
    {
        var (live, me) = Current();
        EnsureMediaEnabled(live);
        if (live.ListenerOnly) throw new HubException("Bu odada şarkılar yalnızca sıraya eklenebilir.");
        if (videoId is null || videoId.Length != 11 || !videoId.All(c => char.IsAsciiLetterOrDigit(c) || c is '_' or '-'))
            throw new HubException("YouTube videosu geçersiz.");

        title = string.IsNullOrWhiteSpace(title) ? "YouTube videosu" : title.Trim()[..Math.Min(title.Trim().Length, 200)];
        author = string.IsNullOrWhiteSpace(author) ? null : author.Trim()[..Math.Min(author.Trim().Length, 100)];
        var item = new QueueItemDto(
            Guid.NewGuid(),
            $"https://www.youtube.com/watch?v={videoId}",
            title,
            author,
            $"https://i.ytimg.com/vi/{videoId}/hqdefault.jpg",
            "YouTube",
            -1,
            me.DisplayName,
            false);

        lock (live.Sync)
        {
            live.CurrentItem = item;
            live.Playback = new PlaybackState(item.Id, true, 0, LiveRoom.Now());
        }
        await BroadcastCurrentItem(live);
        await BroadcastPlayback(live);
    }

    public async Task RemoveFromQueue(Guid itemId)
    {
        var (live, _) = Current();
        EnsureMediaEnabled(live);
        await live.QueueChange.WaitAsync(Context.ConnectionAborted);
        try
        {
            var wasCurrent = live.Playback.ItemId == itemId;
            if (wasCurrent && live.ListenerOnly)
                throw new HubException("Çalan şarkı sıradan kaldırılamaz.");
            if (wasCurrent) await AdvanceAsync(live, itemId, markPlayed: false);
            await rooms.RemoveQueueAsync(live.Id, itemId);
            await BroadcastQueue(live);
        }
        finally { live.QueueChange.Release(); }
    }

    public async Task PlayItem(Guid itemId)
    {
        var (live, _) = Current();
        EnsureMediaEnabled(live);
        if (live.ListenerOnly) throw new HubException("Bu odada şarkılar sırayla oynatılır.");
        var queue = await rooms.GetQueueAsync(live.Id);
        var item = queue.FirstOrDefault(x => x.Id == itemId);
        if (item is null) return;
        lock (live.Sync)
        {
            live.CurrentItem = item;
            live.Playback = new PlaybackState(itemId, true, 0, LiveRoom.Now());
        }
        await BroadcastCurrentItem(live);
        await BroadcastPlayback(live);
    }

    public async Task UpdatePlayback(PlaybackUpdate update)
    {
        var (live, me) = Current();
        EnsureMediaEnabled(live);
        var isMusicAdmin = live.ListenerOnly && me.AccountId is { } adminId &&
            await moderation.IsAdministratorAsync(adminId, Context.ConnectionAborted);
        PlaybackState playback;
        lock (live.Sync)
        {
            if (update.ItemId != live.Playback.ItemId) return;
            if (live.IsClosed || !live.Members.TryGetValue(me.ConnectionId, out var currentMember))
                throw new HubException("Önce odaya katılmalısın.");
            if (!double.IsFinite(update.Position) || update.Position < 0)
                throw new HubException("Şarkı konumu geçersiz.");
            var position = Math.Max(0, update.Position);
            var currentPosition = live.CurrentPosition();
            var difference = position - currentPosition;
            var canManagePlayback = currentMember.IsRoomOwner || currentMember.CanInvite || currentMember.CanKick ||
                (live.OwnerAccountId is null && currentMember.AccountId is { } accountId && moderation.IsAdmin(accountId));
            if (live.ListenerOnly)
            {
                if (live.Playback.Playing != update.Playing)
                {
                    if (!isMusicAdmin || currentMember.AccountId != me.AccountId)
                        throw new HubException("Şarkı Dinle odasında oynatmayı yalnızca yönetici kontrol edebilir.");
                    position = currentPosition;
                }
                else
                {
                    if (difference < -PlaybackPositionTolerance && !isMusicAdmin)
                        throw new HubException("Şarkı Dinle odasında geri sarılamaz.");
                    if (difference > PlaybackPositionTolerance &&
                        (me.AccountId is null || live.CurrentItem?.AddedByAccountId != me.AccountId))
                        throw new HubException("Şarkıyı yalnızca sıraya ekleyen kişi ileri sarabilir.");
                    if (Math.Abs(difference) <= PlaybackPositionTolerance) position = currentPosition;
                }
            }
            else if (!canManagePlayback)
            {
                if (live.IsPublic && live.Playback.Playing != update.Playing)
                    throw new HubException("Herkese açık odalarda şarkıyı yalnızca kurucu veya moderatör durdurabilir.");
                if (Math.Abs(difference) > PlaybackPositionTolerance)
                    throw new HubException("İleri ve geri sarmayı yalnızca kurucu ve moderatörler yapabilir.");
                position = currentPosition;
            }
            playback = live.Playback = new PlaybackState(update.ItemId, update.Playing, position, LiveRoom.Now());
        }
        var recipients = live.ListenerOnly ? Clients.Group(Group(live.Id)) : Clients.OthersInGroup(Group(live.Id));
        await recipients.SendAsync("playback", playback);
    }

    /// <summary>Moves to the next queue item. Ignored if another member already advanced past <paramref name="currentItemId"/>.</summary>
    public async Task Next(Guid currentItemId)
    {
        var (live, me) = Current();
        EnsureMediaEnabled(live);
        if (live.IsPublic && !live.ListenerOnly && !me.IsRoomOwner && !me.CanInvite && !me.CanKick &&
            !(live.OwnerAccountId is null && me.AccountId is { } adminId && moderation.IsAdmin(adminId)))
            throw new HubException("Sonraki şarkıya yalnızca kurucu ve moderatörler geçebilir.");
        await TrackEndedCore(live, currentItemId, live.ListenerOnly ? me : null);
    }

    public async Task TrackEnded(Guid currentItemId)
    {
        var (live, _) = Current();
        EnsureMediaEnabled(live);
        await TrackEndedCore(live, currentItemId, requireNaturalEnd: true);
    }

    private async Task TrackEndedCore(
        LiveRoom live, Guid currentItemId, LiveMember? skipRequester = null, bool requireNaturalEnd = false)
    {
        await live.QueueChange.WaitAsync(Context.ConnectionAborted);
        try
        {
            if (live.Playback.ItemId != currentItemId) return;
            if (requireNaturalEnd && live.CurrentItem is { } currentItem)
            {
                var duration = await youTubeDurationPolicy.GetDurationAsync(currentItem.Url, Context.ConnectionAborted);
                if (duration is null && string.Equals(currentItem.Provider, "YouTube", StringComparison.OrdinalIgnoreCase) ||
                    duration is { } knownDuration && (!live.Playback.Playing ||
                    live.CurrentPosition() < knownDuration.TotalSeconds - 2))
                    throw new HubException("Şarkı henüz bitmedi.");
            }
            if (skipRequester is not null &&
                (skipRequester.AccountId is null || live.CurrentItem?.AddedByAccountId != skipRequester.AccountId))
                throw new HubException("Sonraki şarkıya yalnızca çalan şarkıyı sıraya ekleyen kişi geçebilir.");
            await AdvanceAsync(live, currentItemId, markPlayed: true);
            await BroadcastQueue(live);
        }
        finally { live.QueueChange.Release(); }
    }

    public async Task StartCountdown()
    {
        var (live, me) = Current();
        var startsAt = LiveRoom.Now() + 3500;
        await Clients.Group(Group(live.Id)).SendAsync("countdown", new { startsAt, by = me.DisplayName });
    }

    public async Task SetMedia(bool mic, bool cam, int? expectedVoicePrice = null)
    {
        await socialFeatures.ChangeGate.WaitAsync(Context.ConnectionAborted);
        try { await SetMediaCore(mic, cam, expectedVoicePrice); }
        finally { socialFeatures.ChangeGate.Release(); }
    }

    private async Task SetMediaCore(bool mic, bool cam, int? expectedVoicePrice)
    {
        var (live, me) = Current();
        if (cam && !await socialFeatures.IsEnabledAsync(SocialFeatureSettings.RoomCamera, Context.ConnectionAborted))
            throw new HubException("Kamera özelliği yönetici tarafından kapatıldı.");
        await live.ActivityChange.WaitAsync(Context.ConnectionAborted);
        try
        {
            LiveMember updated;
            bool needsVoiceEntry;
            lock (live.Sync)
            {
                if (!live.Members.TryGetValue(me.ConnectionId, out var current) || live.IsClosed)
                    throw new HubException("Önce odaya katılmalısın.");
                var now = LiveRoom.Now();
                if (mic && live.ListenerOnly)
                    throw new HubException("Bu odada yalnızca dinleyici olarak bulunabilirsin.");
                var hasCinemaSeat = live.CanUseYouTube && live.CinemaMode && live.CinemaSeats.ContainsKey(current.ConnectionId);
                if (cam && live.CameraLocked && !current.IsRoomOwner && !(live.IsOneToOne && current.CanKick))
                    throw new HubException("Kameralar oda kurucusu tarafından kilitlendi.");
                if (cam && live.IsPublic && !live.IsGroupRoom && !hasCinemaSeat)
                    throw new HubException("Kamera public odalarda yalnızca sinema koltuğundayken açılabilir.");
                if (cam && (!live.IsPublic || live.IsGroupRoom) && !current.CanUseCamera)
                    throw new HubException("Kamera açmak için oda kurucusunun izni gerekli.");
                if (mic && current.IsMuted)
                    throw new HubException("Mikrofonun oda yöneticisi tarafından susturuldu.");
                if (mic && live.IsPublic && current.CommunityRestrictedUntil is { } restrictedUntil)
                {
                    if (restrictedUntil <= now)
                    {
                        current = current with { CommunityRestrictedUntil = null, SeatBlocked = false };
                        live.Members[current.ConnectionId] = current;
                    }
                    else
                        throw new HubException($"Toplu rapor kısıtlaması nedeniyle {Math.Ceiling((restrictedUntil - now) / 60000d):0} dakika mikrofon kullanamazsın.");
                }
                if (mic && current.SeatBlocked)
                    throw new HubException("Ses süren dolduğu için tekrar katılamazsın.");
                if (mic && live.MicrophoneLocked && !current.IsRoomOwner && !(live.IsOneToOne && current.CanKick) && !current.CanUseMicrophone)
                    throw new HubException("Mikrofonlar oda kurucusu tarafından kilitlendi.");
                if (live.UsesVoiceSeats && mic && !live.IsInVoice(current, now) && !hasCinemaSeat)
                    throw new HubException("Mikrofon açmak için ses veya sinema koltuğuna ya da Tabu dairesine katılmalısın.");
                if (mic && live.HasVoiceLimit && current.AccountId is null)
                    throw new HubException("Sese çıkmak için hesap veya misafir profili oluşturmalısın.");
                if (mic && live.HasVoiceLimit && current.ExpiresAt is { } expiry && expiry <= now)
                    throw new HubException("Ses süren doldu; tekrar katılmayı dene.");
                needsVoiceEntry = mic && live.HasVoiceLimit && current.ExpiresAt is null &&
                    !(live.Id == MeetingPoint.RoomId && current.SeatIndex is not null);
            }
            if (needsVoiceEntry)
            {
                if (live.IsDailyCardRoom && live.OwnerAccountId is null)
                    await SetDailyOwnerAsync(live, null, me.AccountId);
                try { if (!live.IsDailyCardRoom) await usage.RecordVoiceJoinAsync(me.AccountId!.Value, expectedVoicePrice); }
                catch (RoomUsageLimitException exception) { throw new HubException(exception.Message); }
            }
            lock (live.Sync)
            {
                if (!live.Members.TryGetValue(me.ConnectionId, out var current) || live.IsClosed)
                    throw new HubException("Önce odaya katılmalısın.");
                updated = current with { Mic = mic, Cam = cam };
                if (needsVoiceEntry)
                    updated = updated with { ExpiresAt = live.NewVoiceExpiry(current, LiveRoom.Now()) };
                live.Members[me.ConnectionId] = updated;
            }
            await Clients.Group(Group(live.Id)).SendAsync("memberUpdated", updated);
            if (needsVoiceEntry)
                await Clients.Group(AccountGroup(me.AccountId!.Value)).SendAsync("walletBalanceChanged", await wallet.GetBalanceAsync(me.AccountId.Value));
        }
        finally { live.ActivityChange.Release(); }
    }

    public async Task SetKaraokeMode(bool enabled)
    {
        var (live, me) = Current();
        if (enabled && !await socialFeatures.IsEnabledAsync(SocialFeatureSettings.RoomKaraokeMode, Context.ConnectionAborted))
            throw new HubException("Karaoke modu yönetici tarafından kapatıldı.");
        await live.ActivityChange.WaitAsync(Context.ConnectionAborted);
        try
        {
            lock (live.Sync)
            {
                EnsureKaraokeManager(live, me);
                if (enabled && (!live.CanUseYouTube || live.IsAdminControlRoom ||
                    live.IsPublic && !live.IsGroupRoom))
                    throw new HubException("Karaoke yalnızca YouTube açık özel odalarda kullanılabilir.");
                if (live.KaraokeMode == enabled) return;
            }
            await SetCinemaModeLocked(live, me, enabled, karaoke: enabled);
        }
        finally { live.ActivityChange.Release(); }
    }

    public async Task SetKaraokeSinger(string? connectionId)
    {
        var (live, me) = Current();
        await live.ActivityChange.WaitAsync(Context.ConnectionAborted);
        try
        {
            lock (live.Sync)
            {
                EnsureKaraokeManager(live, me);
                if (!live.KaraokeMode || !live.CanUseYouTube)
                    throw new HubException("Karaoke açık değil.");
                if (connectionId is not null && !live.Members.ContainsKey(connectionId))
                    throw new HubException("Şarkıcı odada bulunmuyor.");
                if (live.KaraokeSingerConnectionId == connectionId) return;
                live.KaraokeSingerConnectionId = connectionId;
            }
            await Clients.Group(Group(live.Id)).SendAsync("karaokeChanged", true, connectionId);
        }
        finally { live.ActivityChange.Release(); }
    }

    private void EnsureKaraokeManager(LiveRoom live, LiveMember me)
    {
        if (live.IsClosed || !live.Members.TryGetValue(me.ConnectionId, out var current))
            throw new HubException("Önce odaya katılmalısın.");
        if (current.AccountId is not { } accountId ||
            (!current.IsRoomOwner && !current.CanKick && !moderation.IsAdmin(accountId)))
            throw new HubException("Karaokeyi yalnızca oda yöneticisi değiştirebilir.");
    }

    public async Task SetCinemaMode(bool enabled)
    {
        var (live, me) = Current();
        if (enabled && !await socialFeatures.IsEnabledAsync(SocialFeatureSettings.RoomCinemaMode, Context.ConnectionAborted))
            throw new HubException("Film modu yönetici tarafından kapatıldı.");
        await live.ActivityChange.WaitAsync(Context.ConnectionAborted);
        try
        {
            await SetCinemaModeLocked(live, me, enabled);
        }
        finally { live.ActivityChange.Release(); }
    }

    private async Task SetCinemaModeLocked(LiveRoom live, LiveMember me, bool enabled, bool karaoke = false)
    {
            Dictionary<string, int>? cinemaSeats = null;
            LiveMember[] movedFromVoiceSeats = [];
            LiveMember[] returnedToVoiceSeats = [];
            bool karaokeChanged = false;
            int? microphoneSeatCount = null;
            int currentMicrophoneSeatCount = 0;
            Guid? seatCountActor = null;
            var persistMicrophoneSeatCount = false;
            lock (live.Sync)
            {
                if (live.IsClosed || !live.Members.TryGetValue(me.ConnectionId, out var current))
                    throw new HubException("Önce odaya katılmalısın.");
                if (!live.CanUseYouTube) throw new HubException("YouTube açık değil.");
                if (current.AccountId is not { } accountId ||
                    (!current.IsRoomOwner && !current.CanKick && !moderation.IsAdmin(accountId)))
                    throw new HubException(live.KaraokeMode || karaoke
                        ? "Karaoke modunu yalnızca oda yöneticisi değiştirebilir."
                        : "Film modunu yalnızca oda yöneticisi değiştirebilir.");
                if (enabled && !live.CinemaMode)
                {
                    var occupiedSeats = live.CinemaSeats.Values.ToHashSet();
                    var now = LiveRoom.Now();
                    var membersInVoice = live.Members.Values
                        .Where(member => (live.UsesVoiceSeats || live.IsOneToOne && IsPairParticipant(member) &&
                            !member.IsHiddenFromListeners) && live.IsInVoice(member, now))
                        .OrderBy(member => member.SeatIndex is null ? 1 : 0)
                        .ThenBy(member => member.SeatIndex)
                        .ThenBy(member => member.IsRoomOwner ? 0 : 1)
                        .ThenBy(member => member.ConnectionId, StringComparer.Ordinal)
                        .ToArray();
                    var reservedCinemaSeats = ReservedCinemaSeatIndexes(live, now);
                    var availableCinemaSeats = new SortedSet<int>(Enumerable.Range(0, live.CinemaSeatCount)
                        .Where(seat => !occupiedSeats.Contains(seat) && !reservedCinemaSeats.Contains(seat)));
                    if (membersInVoice.Count(member => !live.CinemaSeats.ContainsKey(member.ConnectionId)) > availableCinemaSeats.Count)
                        throw new HubException("Sesteki herkes için yeterli sinema koltuğu yok.");
                    live.MicrophoneSeatsBeforeCinema = live.UsesVoiceSeats ? live.MicrophoneSeats : null;
                    foreach (var member in membersInVoice)
                    {
                        if (live.CinemaSeats.ContainsKey(member.ConnectionId)) continue;
                        var preferredSeat = member.SeatIndex;
                        var cinemaSeat = preferredSeat is { } seat && availableCinemaSeats.Contains(seat)
                            ? seat : availableCinemaSeats.Min;
                        availableCinemaSeats.Remove(cinemaSeat);
                        live.CinemaSeats[member.ConnectionId] = cinemaSeat;
                        occupiedSeats.Add(cinemaSeat);
                    }
                    if (live.UsesVoiceSeats)
                    {
                        movedFromVoiceSeats = membersInVoice
                            .Where(member => member.SeatIndex is not null)
                            .Select(member => member with { SeatIndex = null })
                            .ToArray();
                        foreach (var member in movedFromVoiceSeats) live.Members[member.ConnectionId] = member;
                    }
                    cinemaSeats = new Dictionary<string, int>(live.CinemaSeats);
                    live.CinemaMode = true;
                }
                else if (!enabled)
                {
                    if (live.CinemaMode && live.UsesVoiceSeats)
                    {
                        var cinemaMembers = live.CinemaSeats
                            .OrderBy(seat => seat.Value)
                            .Where(seat => live.Members.ContainsKey(seat.Key))
                            .Select(seat => live.Members[seat.Key])
                            .DistinctBy(member => member.ConnectionId)
                            .ToArray();
                        if (cinemaMembers.Length > 0)
                        {
                            var cinemaMemberIds = cinemaMembers.Select(member => member.ConnectionId).ToHashSet(StringComparer.Ordinal);
                            var voiceMembers = live.Members.Values
                                .Where(member => member.SeatIndex is not null && !cinemaMemberIds.Contains(member.ConnectionId))
                                .ToArray();
                            var membersToSeat = cinemaMembers.Concat(voiceMembers)
                                .OrderBy(member => member.IsRoomOwner ? 0 : 1)
                                .ThenBy(member => member.SeatIndex ?? live.CinemaSeats.GetValueOrDefault(member.ConnectionId, int.MaxValue))
                                .ToArray();
                            if (membersToSeat.Length > 20)
                                throw new HubException("Ses koltuklarına en fazla 20 kişi aktarılabilir.");

                            var now = LiveRoom.Now();
                            var reservedSeats = ReservedCinemaSeatIndexes(live, now);
                            var assignedSeats = Enumerable.Range(0, 20)
                                .Where(seat => !reservedSeats.Contains(seat))
                                .Take(membersToSeat.Length)
                                .ToArray();
                            if (assignedSeats.Length != membersToSeat.Length)
                                throw new HubException("Ses koltuklarına aktarım için yeterli koltuk yok.");

                            returnedToVoiceSeats = membersToSeat
                                .Select((member, index) => member with { SeatIndex = assignedSeats[index], SeatCooldownUntil = null })
                                .ToArray();
                            microphoneSeatCount = Math.Max(
                                live.MicrophoneSeatsBeforeCinema ?? 1,
                                Math.Max(1, reservedSeats.Concat(assignedSeats).Max() + 1));
                            currentMicrophoneSeatCount = live.MicrophoneSeats;
                            if (currentMicrophoneSeatCount != microphoneSeatCount &&
                                live.OwnerAccountId is not null &&
                                (current.AccountId == live.OwnerAccountId || current.CanKick || current.CanInvite))
                            {
                                seatCountActor = current.AccountId;
                                persistMicrophoneSeatCount = true;
                            }
                        }
                    }
                    cinemaSeats = new Dictionary<string, int>();
                }
                if (enabled)
                {
                    karaokeChanged = live.KaraokeMode != karaoke;
                    live.KaraokeMode = karaoke;
                    if (!karaoke) live.KaraokeSingerConnectionId = null;
                }
            }
            if (persistMicrophoneSeatCount && microphoneSeatCount is { } seatCountToPersist && seatCountActor is { } actorAccountId &&
                !await rooms.SetSeatCountAsync(live.Id, actorAccountId, seatCountToPersist))
                throw new HubException("Ses koltuğu sayısı değiştirilemedi.");

            if (!enabled)
            {
                lock (live.Sync)
                {
                    foreach (var member in returnedToVoiceSeats)
                        live.Members[member.ConnectionId] = member;
                    if (microphoneSeatCount is { } seatCountToApply)
                    {
                        live.MicrophoneSeats = seatCountToApply;
                        if (returnedToVoiceSeats.Any(member => member.IsRoomOwner))
                            live.OwnerInitialSeatPending = false;
                    }
                    live.CinemaSeats.Clear();
                    live.CinemaMode = false;
                    karaokeChanged = live.KaraokeMode;
                    live.KaraokeMode = false;
                    live.KaraokeSingerConnectionId = null;
                    live.MicrophoneSeatsBeforeCinema = null;
                }
                foreach (var member in returnedToVoiceSeats)
                    await Clients.Group(Group(live.Id)).SendAsync("memberUpdated", member);
                if (microphoneSeatCount is { } updatedSeatCount && updatedSeatCount != currentMicrophoneSeatCount)
                    await Clients.Group(Group(live.Id)).SendAsync("seatCountChanged", updatedSeatCount);
            }
            foreach (var member in movedFromVoiceSeats)
                await Clients.Group(Group(live.Id)).SendAsync("memberUpdated", member);
            if (karaokeChanged)
                await Clients.Group(Group(live.Id)).SendAsync("karaokeChanged", karaoke, (string?)null);
            if (cinemaSeats is not null)
                await Clients.Group(Group(live.Id)).SendAsync("cinemaSeatsChanged", cinemaSeats);
            await Clients.Group(Group(live.Id)).SendAsync("cinemaModeChanged", enabled);
            if (!enabled) await RemoveUnavailableOkey101FlagsAsync(live);
    }

    private static HashSet<int> ReservedCinemaSeatIndexes(LiveRoom live, long now)
    {
        var reserved = new HashSet<int>();
        var ownerConnected = live.OwnerAccountId is { } ownerId &&
            live.Members.Values.Any(member => member.AccountId == ownerId);
        if (!ownerConnected && live.OwnerInitialSeatPending)
            reserved.Add(0);
        if (!ownerConnected && live.DisconnectedOwner is { SeatIndex: { } ownerSeat } &&
            live.OwnerReconnectUntil > now)
            reserved.Add(ownerSeat);
        foreach (var saved in live.DisconnectedVoice.Values)
        {
            if (saved.ReconnectUntil > now && saved.ExpiresAt > now && !saved.InTabooVoice &&
                saved.SeatIndex is { } seat)
                reserved.Add(seat);
        }
        return reserved.Where(seat => seat >= 0 && seat < live.CinemaSeatCount).ToHashSet();
    }

    public async Task SetMicrophoneLocked(bool locked)
    {
        var (live, me) = Current();
        await live.ActivityChange.WaitAsync(Context.ConnectionAborted);
        try
        {
            LiveMember[] mutedMembers;
            lock (live.Sync)
            {
                if (live.IsClosed || !live.Members.TryGetValue(me.ConnectionId, out var current))
                    throw new HubException("Önce odaya katılmalısın.");
                if (!current.IsRoomOwner && !(live.IsOneToOne && current.CanKick))
                    throw new HubException("Mikrofon kilidini yalnızca oda kurucusu değiştirebilir.");
                if (live.MicrophoneLocked == locked) return;
                live.MicrophoneLocked = locked;
                if (locked)
                    live.MicrophoneLockExceptions.Clear();
                mutedMembers = locked
                    ? live.Members.Values.Where(member => !member.IsRoomOwner && !(live.IsOneToOne && member.CanKick) && (member.Mic || member.CanUseMicrophone))
                        .Select(member => member with { Mic = false, CanUseMicrophone = false }).ToArray()
                    : [];
                foreach (var member in mutedMembers)
                    live.Members[member.ConnectionId] = member;
            }
            foreach (var member in mutedMembers)
                await Clients.Group(Group(live.Id)).SendAsync("memberUpdated", member);
            await Clients.Group(Group(live.Id)).SendAsync("microphoneLockChanged", locked);
        }
        finally { live.ActivityChange.Release(); }
    }

    public async Task SetMicrophonePermission(Guid targetAccountId, bool allowed)
    {
        var (live, me) = Current();
        await live.ActivityChange.WaitAsync(Context.ConnectionAborted);
        try
        {
            LiveMember[] updatedMembers;
            lock (live.Sync)
            {
                if (live.IsClosed || !live.Members.TryGetValue(me.ConnectionId, out var current))
                    throw new HubException("Önce odaya katılmalısın.");
                if (live.IsOneToOne || !current.IsRoomOwner || current.AccountId != live.OwnerAccountId)
                    throw new HubException("Mikrofon iznini yalnızca oda kurucusu değiştirebilir.");
                if (!live.MicrophoneLocked)
                    throw new HubException("Kişiye özel mikrofon izni yalnızca mikrofon kilitliyken verilebilir.");
                if (targetAccountId == live.OwnerAccountId)
                    throw new HubException("Kurucunun mikrofonu kilitten etkilenmez.");
                if (!live.Members.Values.Any(member => member.AccountId == targetAccountId))
                    throw new HubException("Bu kişi artık odada değil.");

                if (allowed)
                    live.MicrophoneLockExceptions.Add(targetAccountId);
                else
                    live.MicrophoneLockExceptions.Remove(targetAccountId);
                updatedMembers = live.Members.Values.Where(member => member.AccountId == targetAccountId)
                    .Select(member => member with
                    {
                        CanUseMicrophone = allowed,
                        Mic = allowed && member.Mic
                    }).ToArray();
                foreach (var member in updatedMembers)
                    live.Members[member.ConnectionId] = member;
            }
            foreach (var member in updatedMembers)
                await Clients.Group(Group(live.Id)).SendAsync("memberUpdated", member);
        }
        finally { live.ActivityChange.Release(); }
    }

    public async Task SetCameraLocked(bool locked)
    {
        var (live, me) = Current();
        await live.ActivityChange.WaitAsync(Context.ConnectionAborted);
        try
        {
            LiveMember[] disabledCameras;
            lock (live.Sync)
            {
                if (live.IsClosed || !live.Members.TryGetValue(me.ConnectionId, out var current))
                    throw new HubException("Önce odaya katılmalısın.");
                if (!current.IsRoomOwner && !(live.IsOneToOne && current.CanKick))
                    throw new HubException("Kamera kilidini yalnızca oda kurucusu değiştirebilir.");
                if (live.CameraLocked == locked) return;
                live.CameraLocked = locked;
                disabledCameras = locked
                    ? live.Members.Values.Where(member => member.Cam && !member.IsRoomOwner && !(live.IsOneToOne && member.CanKick))
                        .Select(member => member with { Cam = false }).ToArray()
                    : [];
                foreach (var member in disabledCameras)
                    live.Members[member.ConnectionId] = member;
            }
            foreach (var member in disabledCameras)
                await Clients.Group(Group(live.Id)).SendAsync("memberUpdated", member);
            await Clients.Group(Group(live.Id)).SendAsync("cameraLockChanged", locked);
        }
        finally { live.ActivityChange.Release(); }
    }

    public async Task SelectCinemaSeat(int? seatIndex, int? expectedVoicePrice = null)
    {
        var (live, me) = Current();
        await socialFeatures.ChangeGate.WaitAsync(Context.ConnectionAborted);
        try
        {
            await live.ActivityChange.WaitAsync(Context.ConnectionAborted);
            try
            {
                Dictionary<string, int> seats = [];
                LiveMember? updatedMember = null;
                Guid? ownerAccountIdToClose = null;
                Guid? voiceAccountId = null;
                var needsVoiceEntry = false;
                var tabooChanged = false;
                LiveMember[] voiceSeatChanges = [];
                lock (live.Sync)
                {
                    if (live.IsClosed || !live.Members.TryGetValue(me.ConnectionId, out var current))
                        throw new HubException("Önce odaya katılmalısın.");
                    if (!live.CanUseYouTube || !live.CinemaMode) throw new HubException("Sinema koltukları yalnızca film modunda kullanılabilir.");
                    if (seatIndex is { } index)
                    {
                        if (live.IsOneToOne && (!IsPairParticipant(current) || current.IsHiddenFromListeners))
                            throw new HubException("Bu sinema koltukları oda katılımcılarına ayrılmıştır.");
                        if (index < 0 || index >= live.CinemaSeatCount) throw new HubException("Koltuk bulunamadı.");
                        if (ReservedCinemaSeatIndexes(live, LiveRoom.Now()).Contains(index))
                            throw new HubException("Bu koltuk, odaya geri dönecek bir katılımcı için ayrıldı.");
                        if (live.CinemaSeats.Any(seat => seat.Key != me.ConnectionId && seat.Value == index))
                            throw new HubException("Bu koltuk dolu.");
                        if (live.UsesVoiceSeats && !live.ListenerOnly)
                        {
                            if (current.SeatBlocked)
                                throw new HubException("Ses süren dolduğu için tekrar koltuğa oturamazsın.");
                            var now = LiveRoom.Now();
                            if (current.ExpiresAt is null || current.ExpiresAt <= now)
                            {
                                if (current.AccountId is not { } accountId)
                                    throw new HubException("Sese çıkmak için hesap veya misafir profili oluşturmalısın.");
                                if (live.SeatCooldowns.TryGetValue(accountId, out var cooldownUntil))
                                {
                                    if (cooldownUntil > now)
                                        throw new HubException($"Tekrar koltuğa oturmak için {Math.Ceiling((cooldownUntil - now) / 1000d):0} saniye beklemelisin.");
                                }
                                needsVoiceEntry = true;
                                voiceAccountId = accountId;
                            }
                        }
                    }
                    else if (live.CinemaSeats.ContainsKey(me.ConnectionId))
                    {
                        if (current.IsRoomOwner && current.AccountId is { } ownerAccountId)
                        {
                            if (live.IsDailyCardRoom)
                                throw new HubException("Kurucu koltuktan kalkmak için odadan ayrılmalı.");
                            if (live.IsGroupRoom)
                                ownerAccountIdToClose = ownerAccountId;
                            else
                                throw new HubException("Kurucu sinema koltuğundan kalkamaz; boş bir koltuğa geçebilir.");
                        }
                        else
                        {
                            live.CinemaSeats.Remove(me.ConnectionId);
                            if (live.UsesVoiceSeats)
                            {
                                updatedMember = current with
                                {
                                    SeatIndex = null,
                                    Mic = false,
                                    ExpiresAt = null,
                                    InTabooVoice = false
                                };
                                live.Members[me.ConnectionId] = updatedMember;
                                tabooChanged = live.RemoveTabooPlayer(me.ConnectionId, LiveRoom.Now());
                                voiceSeatChanges = live.CompactVoiceSeats();
                            }
                        }
                    }
                    if (seatIndex is null)
                        seats = new Dictionary<string, int>(live.CinemaSeats);
                }

                if (ownerAccountIdToClose is { } closingOwner)
                {
                    await CloseOwnedRoomLockedAsync(live, closingOwner);
                    return;
                }

                if (needsVoiceEntry)
                {
                    if (live.IsDailyCardRoom && live.OwnerAccountId is null)
                        await SetDailyOwnerAsync(live, null, voiceAccountId);
                    try { if (!live.IsDailyCardRoom) await usage.RecordVoiceJoinAsync(voiceAccountId!.Value, expectedVoicePrice); }
                    catch (RoomUsageLimitException exception) { throw new HubException(exception.Message); }
                }

                if (seatIndex is { } selectedIndex)
                {
                    lock (live.Sync)
                    {
                        if (live.IsClosed || !live.Members.TryGetValue(me.ConnectionId, out var current))
                            throw new HubException("Önce odaya katılmalısın.");
                        if (ReservedCinemaSeatIndexes(live, LiveRoom.Now()).Contains(selectedIndex))
                            throw new HubException("Bu koltuk, odaya geri dönecek bir katılımcı için ayrıldı.");
                        if (live.CinemaSeats.Any(seat => seat.Key != me.ConnectionId && seat.Value == selectedIndex))
                            throw new HubException("Bu koltuk dolu.");
                        live.CinemaSeats[me.ConnectionId] = selectedIndex;
                        if (needsVoiceEntry)
                        {
                            updatedMember = current with
                            {
                                ExpiresAt = live.NewVoiceExpiry(current, LiveRoom.Now()),
                                SeatCooldownUntil = null
                            };
                            live.Members[me.ConnectionId] = updatedMember;
                            live.SeatCooldowns.Remove(voiceAccountId!.Value);
                        }
                        seats = new Dictionary<string, int>(live.CinemaSeats);
                    }
                }

                if (updatedMember is not null)
                    await Clients.Group(Group(live.Id)).SendAsync("memberUpdated", updatedMember);
                await BroadcastSeatChanges(live, voiceSeatChanges);
                if (needsVoiceEntry)
                    await Clients.Group(AccountGroup(voiceAccountId!.Value)).SendAsync("walletBalanceChanged", await wallet.GetBalanceAsync(voiceAccountId.Value));
                await Clients.Group(Group(live.Id)).SendAsync("cinemaSeatsChanged", seats);
                if (tabooChanged) await BroadcastTaboo(live);
            }
            finally { live.ActivityChange.Release(); }
        }
        finally { socialFeatures.ChangeGate.Release(); }
    }

    public async Task ShuffleCinemaSeats()
    {
        var (live, me) = Current();
        await live.ActivityChange.WaitAsync(Context.ConnectionAborted);
        try
        {
            Dictionary<string, int> seats;
            lock (live.Sync)
            {
                if (live.IsClosed || !live.Members.TryGetValue(me.ConnectionId, out var current))
                    throw new HubException("Önce odaya katılmalısın.");
                if (!live.CanUseYouTube || !live.CinemaMode) throw new HubException("Sinema koltukları yalnızca film modunda kullanılabilir.");
                if (live.OwnerAccountId is null || current.AccountId != live.OwnerAccountId && !(live.IsOneToOne && current.CanKick))
                    throw new HubException("Koltukları yalnızca oda kurucusu dağıtabilir.");
                var speakers = live.Members.Values.Where(member => member.Mic)
                    .Select(member => member.ConnectionId).ToArray();
                var speakerIds = speakers.ToHashSet(StringComparer.Ordinal);
                var listenerSeats = live.CinemaSeats
                    .Where(seat => live.Members.ContainsKey(seat.Key) && !speakerIds.Contains(seat.Key))
                    .ToArray();
                var reservedPositions = listenerSeats.Select(seat => seat.Value).ToHashSet();
                reservedPositions.UnionWith(ReservedCinemaSeatIndexes(live, LiveRoom.Now()));
                var positions = Enumerable.Range(0, live.CinemaSeatCount)
                    .Where(position => !reservedPositions.Contains(position)).ToArray();
                for (var i = speakers.Length - 1; i > 0; i--)
                {
                    var j = RandomNumberGenerator.GetInt32(i + 1);
                    (speakers[i], speakers[j]) = (speakers[j], speakers[i]);
                }
                for (var i = positions.Length - 1; i > 0; i--)
                {
                    var j = RandomNumberGenerator.GetInt32(i + 1);
                    (positions[i], positions[j]) = (positions[j], positions[i]);
                }
                live.CinemaSeats.Clear();
                foreach (var seat in listenerSeats) live.CinemaSeats[seat.Key] = seat.Value;
                for (var i = 0; i < Math.Min(speakers.Length, positions.Length); i++)
                    live.CinemaSeats[speakers[i]] = positions[i];
                seats = new Dictionary<string, int>(live.CinemaSeats);
            }
            await Clients.Group(Group(live.Id)).SendAsync("cinemaSeatsChanged", seats);
        }
        finally { live.ActivityChange.Release(); }
    }

    public Task AddCinemaSeat() => ChangeCinemaSeats(null);
    public Task RemoveCinemaSeat(int seatIndex) => ChangeCinemaSeats(seatIndex);

    private async Task ChangeCinemaSeats(int? removedIndex)
    {
        var (live, me) = Current();
        await live.ActivityChange.WaitAsync(Context.ConnectionAborted);
        try
        {
            if (me.AccountId is not { } accountId || !live.IsGroupRoom)
                throw new HubException("Sinema koltuklarını değiştirme yetkin yok.");

            Dictionary<string, int> seats;
            LiveMember? removedMember = null;
            var tabooChanged = false;
            LiveMember[] voiceSeatChanges = [];
            int count;
            lock (live.Sync)
            {
                if (live.IsClosed || !live.CanUseYouTube || !live.CinemaMode ||
                    !live.Members.TryGetValue(me.ConnectionId, out var current))
                    throw new HubException("Sinema koltukları kullanılamıyor.");
                if (!current.IsRoomOwner && !current.CanKick && !current.CanInvite && !moderation.IsAdmin(accountId))
                    throw new HubException("Sinema koltuklarını değiştirme yetkin yok.");

                if (removedIndex is { } index)
                {
                    if (index < 0 || index >= live.CinemaSeatCount)
                        throw new HubException("Koltuk bulunamadı.");
                    if (live.CinemaSeats.Any(seat => seat.Value == index &&
                            live.Members.TryGetValue(seat.Key, out var occupant) && occupant.IsRoomOwner) ||
                        live.DisconnectedOwner?.SeatIndex == index)
                        throw new HubException("Kurucunun koltuğu silinemez.");
                    count = live.CinemaSeatCount - 1;
                }
                else
                {
                    count = live.CinemaSeatCount + 1;
                }

                if (count is < 1 or > 20)
                    throw new HubException("Sinema koltuk sayısı 1 ile 20 arasında olmalı.");

                if (removedIndex is { } removedSeat)
                {
                    foreach (var (connectionId, seat) in live.CinemaSeats.ToArray())
                    {
                        if (seat == removedSeat)
                        {
                            live.CinemaSeats.Remove(connectionId);
                            if (live.Members.TryGetValue(connectionId, out var occupant))
                            {
                                removedMember = occupant with
                                {
                                    SeatIndex = null,
                                    Mic = false,
                                    ExpiresAt = null,
                                    InTabooVoice = false
                                };
                                live.Members[connectionId] = removedMember;
                                tabooChanged |= live.RemoveTabooPlayer(connectionId, LiveRoom.Now());
                                voiceSeatChanges = live.CompactVoiceSeats();
                            }
                        }
                        else if (seat > removedSeat)
                        {
                            live.CinemaSeats[connectionId] = seat - 1;
                        }
                    }

                    foreach (var (id, saved) in live.DisconnectedVoice.ToArray())
                    {
                        if (saved.SeatIndex == removedSeat)
                            live.DisconnectedVoice.Remove(id);
                        else if (saved.SeatIndex > removedSeat)
                            live.DisconnectedVoice[id] = (saved.ExpiresAt, saved.ReconnectUntil, saved.SeatIndex - 1, saved.InTabooVoice);
                    }
                    if (live.DisconnectedOwner is { SeatIndex: { } ownerSeat } owner && ownerSeat > removedSeat)
                        live.DisconnectedOwner = owner with { SeatIndex = ownerSeat - 1 };
                }

                live.CinemaSeatCount = count;
                seats = new Dictionary<string, int>(live.CinemaSeats);
            }

            if (removedMember is not null)
                await Clients.Group(Group(live.Id)).SendAsync("memberUpdated", removedMember);
            await BroadcastSeatChanges(live, voiceSeatChanges);
            await Clients.Group(Group(live.Id)).SendAsync("cinemaSeatsChanged", seats);
            await Clients.Group(Group(live.Id)).SendAsync("cinemaSeatCountChanged", count);
            if (tabooChanged) await BroadcastTaboo(live);
        }
        finally { live.ActivityChange.Release(); }
    }

    public async Task TakeSeat(int seatIndex, int? expectedVoicePrice = null, Guid? operationId = null)
    {
        await socialFeatures.ChangeGate.WaitAsync(Context.ConnectionAborted);
        try { await TakeSeatCore(seatIndex, expectedVoicePrice, operationId); }
        finally { socialFeatures.ChangeGate.Release(); }
    }

    public async Task<GoldWheelStateView> GetGoldWheelState()
    {
        var (live, me) = Current();
        if (live.Id != GoldParty.RoomId || goldWheel is null || me.AccountId is not { } accountId)
            throw new HubException("Çark durumu yalnızca Altın Partisi üyelerine açıktır.");
        return await goldWheel.GetAsync(accountId, Context.ConnectionAborted);
    }

    public async Task<GoldWheelLeaderAvatar[]> GetGoldWheelLeaderboardAvatars()
    {
        var (live, me) = Current();
        if (live.Id != GoldParty.RoomId || goldWheel is null || me.AccountId is not { } accountId)
            throw new HubException("Çark sıralaması yalnızca Altın Partisi üyelerine açıktır.");
        return await goldWheel.GetLeaderboardAvatarsAsync(accountId, Context.ConnectionAborted);
    }

    public async Task<GoldWheelLeaderAvatar[]> GetGoldWheelParticipantAvatars()
    {
        var (live, me) = Current();
        if (live.Id != GoldParty.RoomId || goldWheel is null || me.AccountId is not { } accountId)
            throw new HubException("Çark katılımcıları yalnızca Altın Partisi üyelerine açıktır.");
        return await goldWheel.GetParticipantAvatarsAsync(accountId, Context.ConnectionAborted);
    }

    public async Task<GoldWheelStateView> PlaceGoldWheelBet(Guid roundId, Guid operationId, string color, int amount)
    {
        var (live, me) = Current();
        if (live.Id != GoldParty.RoomId || goldWheel is null || me.AccountId is not { } accountId)
            throw new HubException("Bahis yalnızca Altın Partisi üyelerine açıktır.");
        var name = me.DisplayName;
        GoldWheelStateView state;
        try
        {
            state = await goldWheel.BetAsync(accountId, name, roundId, operationId, color, amount,
                Context.ConnectionAborted);
        }
        catch (GoldWalletInsufficientFundsException) { throw new HubException("Bakiye yetersiz."); }
        await Clients.Group(Group(live.Id)).SendAsync("goldWheelUpdated");
        await Clients.Group(AccountGroup(accountId)).SendAsync("walletBalanceChanged", await wallet.GetBalanceAsync(accountId));
        return state;
    }

    private async Task TakeSeatCore(int seatIndex, int? expectedVoicePrice, Guid? operationId)
    {
        var (live, me) = Current();
        if (live.ListenerOnly) throw new HubException("Bu odada koltuk bulunmuyor.");
        if (!live.IsPublic) throw new HubException("Koltuklar yalnızca public odalarda kullanılabilir.");
        await live.ActivityChange.WaitAsync(Context.ConnectionAborted);
        try
        {
            LiveMember updated;
            int assignedSeat;
            lock (live.Sync)
            {
                if (live.IsClosed || !live.Members.TryGetValue(me.ConnectionId, out var current))
                    throw new HubException("Önce odaya katılmalısın.");
                if (live.CinemaMode) throw new HubException("Film modunda ses koltukları kapalı.");
                if (live.IsPublic && current.CommunityRestrictedUntil is { } restrictedUntil)
                {
                    if (restrictedUntil <= LiveRoom.Now())
                    {
                        current = current with { CommunityRestrictedUntil = null, SeatBlocked = false };
                        live.Members[current.ConnectionId] = current;
                    }
                    else
                        throw new HubException($"Toplu rapor kısıtlaması nedeniyle {Math.Ceiling((restrictedUntil - LiveRoom.Now()) / 60000d):0} dakika koltuğa çıkamazsın.");
                }
                if (current.SeatBlocked)
                    throw new HubException("Ses süren dolduğu için tekrar koltuğa oturamazsın.");
                if (!live.SeatsRequired)
                    throw new HubException("Bu odada koltuklar kapalı.");
                if (seatIndex < 0 || seatIndex >= live.MicrophoneSeats)
                    throw new HubException("Koltuk bulunamadı.");
                if (current.SeatIndex is not null)
                    throw new HubException("Zaten bir koltuktasın.");
                if (current.InTabooVoice)
                    throw new HubException("Önce Tabu dairesinden ayrılmalısın.");
                if (current.AccountId is { } accountId &&
                    live.SeatCooldowns.TryGetValue(accountId, out var cooldownUntil))
                {
                    if (cooldownUntil > LiveRoom.Now())
                        throw new HubException($"Tekrar koltuğa oturmak için {Math.Ceiling((cooldownUntil - LiveRoom.Now()) / 1000d):0} saniye beklemelisin.");
                    live.SeatCooldowns.Remove(accountId);
                }
                if (current.AccountId is null)
                    throw new HubException("Sese çıkmak için hesap veya misafir profili oluşturmalısın.");
                var now = LiveRoom.Now();
                assignedSeat = live.Id == MeetingPoint.RoomId
                    ? MeetingPointSeats(seatIndex).FirstOrDefault(index => !live.Members.Values.Any(member => member.SeatIndex == index), -1)
                    : Enumerable.Range(0, live.MicrophoneSeats).FirstOrDefault(index =>
                        !(index == 0 && live.OwnerInitialSeatPending && current.AccountId != live.OwnerAccountId) &&
                        !(live.IsGroupRoom && live.DisconnectedOwner?.SeatIndex == index &&
                          live.OwnerReconnectUntil > now && current.AccountId != live.OwnerAccountId) &&
                        !live.Members.Values.Any(member => member.SeatIndex == index), -1);
                if (assignedSeat < 0)
                    throw new HubException("Boş koltuk bulunmuyor.");
            }
            if (live.IsDailyCardRoom && live.OwnerAccountId is null)
                await SetDailyOwnerAsync(live, null, me.AccountId);
            if (live.Id == GoldParty.RoomId)
            {
                if (expectedVoicePrice != GoldParty.SeatPrice || operationId is not { } seatOperation || seatOperation == Guid.Empty)
                    throw new HubException("Altın Partisi koltuğu için 2 altınlık işlemi onayla.");
                try
                {
                    await wallet.DebitAsync(me.AccountId!.Value, GoldParty.SeatPrice,
                        $"gold-party-seat:{seatOperation:N}", "Altın Partisi koltuğa çıkış");
                }
                catch (GoldWalletInsufficientFundsException exception) { throw new HubException(exception.Message); }
            }
            else
            {
                try { if (!live.IsDailyCardRoom) await usage.RecordVoiceJoinAsync(me.AccountId!.Value, expectedVoicePrice); }
                catch (RoomUsageLimitException exception) { throw new HubException(exception.Message); }
            }
            lock (live.Sync)
            {
                if (live.IsClosed || !live.Members.TryGetValue(me.ConnectionId, out var current))
                    throw new HubException("Önce odaya katılmalısın.");
                updated = current with
                {
                    SeatIndex = assignedSeat,
                    ExpiresAt = live.NewVoiceExpiry(current, LiveRoom.Now()),
                    SeatCooldownUntil = null
                };
                live.Members[me.ConnectionId] = updated;
            }
            await RemoveUnavailableOkey101FlagsAsync(live);
            await Clients.Group(Group(live.Id)).SendAsync("memberUpdated", updated);
            await PublishMeetingPointStateAsync(live);
            await Clients.Group(AccountGroup(me.AccountId!.Value)).SendAsync("walletBalanceChanged", await wallet.GetBalanceAsync(me.AccountId.Value));
        }
        finally { live.ActivityChange.Release(); }
    }

    public async Task LeaveSeat()
    {
        var (live, me) = Current();
        if (!live.IsPublic) throw new HubException("Koltuklar yalnızca public odalarda kullanılabilir.");
        if (live.IsGroupRoom && me.IsRoomOwner)
        {
            await LeaveRoom();
            return;
        }
        await live.ActivityChange.WaitAsync(Context.ConnectionAborted);
        try
        {
            LiveMember updated;
            LiveMember[] shifted;
            lock (live.Sync)
            {
                if (live.IsClosed || !live.Members.TryGetValue(me.ConnectionId, out var current))
                    throw new HubException("Önce odaya katılmalısın.");
                if (live.CinemaMode) throw new HubException("Film modunda ses koltukları kapalı.");
                if (current.SeatIndex is null) throw new HubException("Bir koltukta değilsin.");
                updated = current with { SeatIndex = null, Mic = false, ExpiresAt = null };
                live.Members[me.ConnectionId] = updated;
                shifted = live.CompactVoiceSeats();
            }
            await Clients.Group(Group(live.Id)).SendAsync("memberUpdated", updated);
            await BroadcastSeatChanges(live, shifted);
            await PublishMeetingPointStateAsync(live);
            bool tabooChanged;
            lock (live.Sync) tabooChanged = live.RemoveTabooPlayer(me.ConnectionId, LiveRoom.Now());
            if (tabooChanged) await BroadcastTaboo(live);
        }
        finally { live.ActivityChange.Release(); }
    }

    public async Task<MeetingPointView> GetMeetingPointState()
    {
        var (live, me) = Current();
        if (live.Id != MeetingPoint.RoomId || meetingPointService is null || me.AccountId is null)
            throw new HubException("Buluşma Noktası durumu alınamadı.");
        await live.ActivityChange.WaitAsync(Context.ConnectionAborted);
        try
        {
            var view = await meetingPointService.GetStateAsync(live, Context.ConnectionAborted);
            await Clients.Group(Group(live.Id)).SendAsync("meetingPointChanged", view, Context.ConnectionAborted);
            return view;
        }
        catch (Exception exception) when (exception is InvalidOperationException or KeyNotFoundException)
        { throw new HubException(exception.Message); }
        finally { live.ActivityChange.Release(); }
    }

    public async Task<MeetingPointView> AnswerMeetingPointOwnership(bool accept, int? expectedPrice)
    {
        var (live, me) = Current();
        if (live.Id != MeetingPoint.RoomId || meetingPointService is null || me.AccountId is not { } accountId)
            throw new HubException("Masa sahipliği yalnızca Buluşma Noktası üyelerine açıktır.");
        await live.ActivityChange.WaitAsync(Context.ConnectionAborted);
        try
        {
            if (accept && !await socialFeatures.IsEnabledAsync(SocialFeatureSettings.Gold, Context.ConnectionAborted))
                throw new HubException("Altın işlemleri şu anda kapalı.");
            if (accept && expectedPrice != MeetingPoint.OwnerPrice)
                throw new HubException("Masa sahipliği fiyatı değişti. Güncel fiyatı görmek için sayfayı yenile.");
            var view = await meetingPointService.AnswerOwnershipAsync(live, accountId, accept, Context.ConnectionAborted);
            LiveMember[] unlimitedOwners = [];
            if (accept)
            {
                lock (live.Sync)
                {
                    unlimitedOwners = live.Members.Values.Where(member =>
                        member.AccountId == accountId && MeetingPoint.TableForSeat(member.SeatIndex) is { } table &&
                        view.Owners.TryGetValue(table.ToString(System.Globalization.CultureInfo.InvariantCulture), out var owner) &&
                        owner == accountId).Select(member => member with { ExpiresAt = null }).ToArray();
                    foreach (var owner in unlimitedOwners)
                        live.Members[owner.ConnectionId] = owner;
                }
            }
            foreach (var owner in unlimitedOwners)
                await Clients.Group(Group(live.Id)).SendAsync("memberUpdated", owner, Context.ConnectionAborted);
            await Clients.Group(Group(live.Id)).SendAsync("meetingPointChanged", view, Context.ConnectionAborted);
            await Clients.Group(AccountGroup(accountId)).SendAsync("walletBalanceChanged", await wallet.GetBalanceAsync(accountId));
            return view;
        }
        catch (Exception exception) when (exception is InvalidOperationException or GoldWalletInsufficientFundsException or GoldTransactionConflictException)
        { throw new HubException(exception.Message); }
        finally { live.ActivityChange.Release(); }
    }

    public async Task<MeetingPointView> OrderMeetingPointCoffee(Guid recipientAccountId, string coffeeId, Guid operationId)
    {
        var (live, me) = Current();
        if (live.Id != MeetingPoint.RoomId || meetingPointService is null || me.AccountId is not { } payer)
            throw new HubException("Kahve siparişi yalnızca Buluşma Noktası üyelerine açıktır.");
        await live.ActivityChange.WaitAsync(Context.ConnectionAborted);
        try
        {
            if (!await socialFeatures.IsEnabledAsync(SocialFeatureSettings.Gold, Context.ConnectionAborted))
                throw new HubException("Altın işlemleri şu anda kapalı.");
            var view = await meetingPointService.BuyCoffeeAsync(
                live, payer, recipientAccountId, coffeeId, operationId, Context.ConnectionAborted);
            await Clients.Group(Group(live.Id)).SendAsync("meetingPointChanged", view, Context.ConnectionAborted);
            await Clients.Group(AccountGroup(payer)).SendAsync("walletBalanceChanged", await wallet.GetBalanceAsync(payer));
            return view;
        }
        catch (Exception exception) when (exception is InvalidOperationException or GoldWalletInsufficientFundsException or GoldTransactionConflictException)
        { throw new HubException(exception.Message); }
        finally { live.ActivityChange.Release(); }
    }

    public async Task RemoveMeetingPointMemberFromTable(string targetConnectionId)
    {
        var (live, me) = Current();
        if (live.Id != MeetingPoint.RoomId || meetingPointService is null || me.AccountId is not { } ownerAccountId)
            throw new HubException("Masa yönetimi yalnızca Buluşma Noktası'nda kullanılabilir.");
        await live.ActivityChange.WaitAsync(Context.ConnectionAborted);
        try
        {
            var view = await meetingPointService.GetStateAsync(live, Context.ConnectionAborted);
            LiveMember target;
            lock (live.Sync)
            {
                EnsureCurrentMember(live, me);
                if (!live.Members.TryGetValue(targetConnectionId, out target!) ||
                    !MeetingPoint.SameTable(me.SeatIndex, target.SeatIndex) ||
                    MeetingPoint.TableForSeat(me.SeatIndex) is not { } table ||
                    !view.Owners.TryGetValue(table.ToString(System.Globalization.CultureInfo.InvariantCulture), out var owner) ||
                    owner != ownerAccountId || target.AccountId == ownerAccountId)
                    throw new HubException("Yalnızca masa sahibi kendi masasındaki başka bir kişiyi çıkarabilir.");
                target = target with { SeatIndex = null, Mic = false, ExpiresAt = null, InTabooVoice = false };
                live.Members[targetConnectionId] = target;
                if (target.AccountId is { } accountId) live.DisconnectedVoice.Remove(accountId);
            }
            await Clients.Group(Group(live.Id)).SendAsync("memberUpdated", target, Context.ConnectionAborted);
            await PublishMeetingPointStateAsync(live);
        }
        finally { live.ActivityChange.Release(); }
    }

    private static int[] MeetingPointSeats(int seatIndex) => MeetingPoint.TableForSeat(seatIndex) switch
    {
        0 => [0, 1],
        1 => [2, 3],
        2 => [4, 5],
        3 => [6, 7, 8, 9],
        _ => []
    };

    private async Task PublishMeetingPointStateAsync(LiveRoom live)
    {
        if (live.Id != MeetingPoint.RoomId || meetingPointService is null) return;
        var view = await meetingPointService.GetStateAsync(live, Context.ConnectionAborted);
        await Clients.Group(Group(live.Id)).SendAsync("meetingPointChanged", view, Context.ConnectionAborted);
    }

    public Task AddSeat() => ChangeSeats(null);
    public Task RemoveSeat(int seatIndex) => ChangeSeats(seatIndex);

    private async Task ChangeSeats(int? removedIndex)
    {
        var (live, me) = Current();
        await live.ActivityChange.WaitAsync(Context.ConnectionAborted);
        try
        {
            if (me.AccountId is not { } accountId || !live.IsPublic || live.OwnerAccountId is null)
                throw new HubException("Koltukları değiştirme yetkin yok.");
            int count;
            lock (live.Sync)
            {
                if (live.IsClosed || !live.SeatsRequired || !live.Members.ContainsKey(me.ConnectionId))
                    throw new HubException("Koltuklar kullanılamıyor.");
                if (live.CinemaMode) throw new HubException("Film modunda ses koltukları kapalı.");
                if (removedIndex is int index && (index < 0 || index >= live.MicrophoneSeats))
                    throw new HubException("Koltuk bulunamadı.");
                if (removedIndex is int ownerSeat && (live.Members.Values.Any(member => member.IsRoomOwner && member.SeatIndex == ownerSeat) ||
                    live.DisconnectedOwner?.SeatIndex == ownerSeat))
                    throw new HubException("Kurucunun koltuğu silinemez.");
                count = live.MicrophoneSeats + (removedIndex is null ? 1 : -1);
                if (count is < 1 or > 20) throw new HubException("Koltuk sayısı 1 ile 20 arasında olmalı.");
            }
            if (!await rooms.SetSeatCountAsync(live.Id, accountId, count))
                throw new HubException("Koltuk sayısı değiştirilemedi.");
            var changed = new List<LiveMember>();
            var tabooChanged = false;
            lock (live.Sync)
            {
                live.MicrophoneSeats = count;
                if (removedIndex is int index)
                {
                    foreach (var member in live.Members.Values.Where(member => member.SeatIndex >= index).ToArray())
                    {
                        var updated = member.SeatIndex == index
                            ? member with { SeatIndex = null, Mic = false, ExpiresAt = null }
                            : member with { SeatIndex = member.SeatIndex - 1 };
                        live.Members[member.ConnectionId] = updated;
                        changed.Add(updated);
                        if (member.SeatIndex == index)
                            tabooChanged |= live.RemoveTabooPlayer(member.ConnectionId, LiveRoom.Now());
                    }
                    foreach (var (id, saved) in live.DisconnectedVoice.ToArray())
                    {
                        if (saved.SeatIndex == index) live.DisconnectedVoice.Remove(id);
                        else if (saved.SeatIndex > index)
                            live.DisconnectedVoice[id] = (saved.ExpiresAt, saved.ReconnectUntil, saved.SeatIndex - 1, saved.InTabooVoice);
                    }
                    if (live.DisconnectedOwner is { SeatIndex: { } savedSeat } owner && savedSeat > index)
                        live.DisconnectedOwner = owner with { SeatIndex = savedSeat - 1 };
                }
            }
            foreach (var member in changed) await Clients.Group(Group(live.Id)).SendAsync("memberUpdated", member);
            await Clients.Group(Group(live.Id)).SendAsync("seatCountChanged", count);
            if (tabooChanged) await BroadcastTaboo(live);
        }
        finally { live.ActivityChange.Release(); }
    }

    public async Task MoveToListener(string targetConnectionId)
    {
        var (live, me) = Current();
        await live.ActivityChange.WaitAsync(Context.ConnectionAborted);
        try
        {
            LiveMember updated;
            bool tabooChanged;
            LiveMember[] shifted;
            lock (live.Sync)
            {
                if (live.IsClosed || !live.UsesVoiceSeats || me.AccountId is null ||
                    live.OwnerAccountId != me.AccountId || !live.Members.ContainsKey(me.ConnectionId))
                    throw new HubException("Dinleyiciye yalnızca oda kurucusu indirebilir.");
                if (!live.Members.TryGetValue(targetConnectionId, out var target) || target.SeatIndex is null ||
                    target.AccountId == me.AccountId)
                    throw new HubException("Koltuktaki kişi bulunamadı.");
                updated = target with { SeatIndex = null, Mic = false, ExpiresAt = null };
                live.Members[target.ConnectionId] = updated;
                if (target.AccountId is { } targetId) live.DisconnectedVoice.Remove(targetId);
                tabooChanged = live.RemoveTabooPlayer(target.ConnectionId, LiveRoom.Now());
                shifted = live.CompactVoiceSeats();
            }
            await Clients.Group(Group(live.Id)).SendAsync("memberUpdated", updated);
            await BroadcastSeatChanges(live, shifted);
            if (tabooChanged) await BroadcastTaboo(live);
        }
        finally { live.ActivityChange.Release(); }
    }

    public async Task SetAvatar(string avatarId)
    {
        await socialFeatures.ChangeGate.WaitAsync(Context.ConnectionAborted);
        try { await SetAvatarCore(avatarId); }
        finally { socialFeatures.ChangeGate.Release(); }
    }

    private async Task SetAvatarCore(string avatarId)
    {
        if (!await avatars.IsSelectableAsync(avatarId, Context.ConnectionAborted))
            throw new HubException("Seçilen avatar geçersiz.");
        var (live, me) = Current();
        if (me.AccountId is null)
            throw new HubException("Avatar seçmek için profil oluşturmalısın.");
        if (!await moderation.CanSelectAvatarAsync(me.AccountId.Value, avatarId, Context.ConnectionAborted))
            throw new HubException("Bu avatarı seçme yetkin yok.");
        if (await avatars.GetPriceAsync(avatarId, Context.ConnectionAborted) > 0 &&
            !await moderation.IsAdministratorAsync(me.AccountId.Value, Context.ConnectionAborted) &&
            !(await wallet.GetAvatarWalletAsync(me.AccountId.Value)).OwnedAvatars.ContainsKey(avatarId))
        {
            if (await socialFeatures.IsEnabledAsync(SocialFeatureSettings.Gold, Context.ConnectionAborted))
                throw new HubException("Bu avatarı önce satın almalısın.");
            if (await avatars.GetAccountAvatarAsync(me.AccountId.Value, Context.ConnectionAborted) != avatarId)
                throw new HubException("Önce profilinden bu avatarı seçmelisin.");
        }

        await live.ActivityChange.WaitAsync(Context.ConnectionAborted);
        try
        {
            LiveMember updated;
            bool tabooChanged;
            lock (live.Sync)
            {
                if (live.IsClosed || !live.Members.TryGetValue(Context.ConnectionId, out var current))
                    throw new HubException("Önce odaya katılmalısın.");
                updated = current with { AvatarId = avatarId };
                live.Members[Context.ConnectionId] = updated;
                tabooChanged = (live.TabooGame?.UpdateAvatar(Context.ConnectionId, avatarId) ?? false) ||
                    live.TabooSelections.ContainsKey(Context.ConnectionId);
            }
            await Clients.Group(Group(live.Id)).SendAsync("memberUpdated", updated);
            if (tabooChanged) await BroadcastTaboo(live);
        }
        finally { live.ActivityChange.Release(); }
    }

    public async Task KickMember(string targetConnectionId)
    {
        var (live, me) = Current();
        (string ConnectionId, LiveRoom Room)[] removedConnections;
        await live.ActivityChange.WaitAsync(Context.ConnectionAborted);
        try
        {
            if (me.AccountId is not { } actorAccountId)
                throw new HubException("Odadaki kişileri çıkarma yetkin yok.");
            var publicAdmin = live.IsPublic && !live.IsGroupRoom &&
                await moderation.CanManagePublicMembersAsync(actorAccountId, Context.ConnectionAborted);
            var controlRoomAdmin = live.IsAdminControlRoom &&
                await moderation.CanAccessAdminMenuAsync(actorAccountId, "public-rooms", Context.ConnectionAborted);
            publicAdmin |= controlRoomAdmin;
            if (!publicAdmin && !await rooms.CanKickAsync(live.Id, actorAccountId))
                throw new HubException("Odadaki kişileri çıkarma yetkin yok.");
            LiveMember? target;
            lock (live.Sync)
            {
                if (live.IsClosed || !live.Members.ContainsKey(me.ConnectionId))
                    throw new HubException("Önce odaya katılmalısın.");
                live.Members.TryGetValue(targetConnectionId, out target);
            }
            if (target is null) return;
            if (target.AccountId is { } protectedAdminId &&
                await moderation.IsAdministratorAsync(protectedAdminId, Context.ConnectionAborted))
                throw new HubException("Yönetici hesapları odadan çıkarılamaz.");
            if (publicAdmin && (target.AccountId == actorAccountId || target.AccountId is { } adminTarget &&
                await moderation.IsAdministratorAsync(adminTarget, Context.ConnectionAborted)))
                throw new HubException("Kendini veya başka bir admin hesabını çıkaramazsın.");
            if (target.IsRoomOwner) throw new HubException("Oda kurucusu odadan çıkarılamaz.");
            if (live.IsPublic && live.OwnerAccountId is not null && target.AccountId is null)
                throw new HubException("Profili olmayan kişi kalıcı olarak engellenemez.");
            if (!publicAdmin && target.AccountId is { } targetAccountId &&
                !await rooms.KickAccountAsync(live.Id, actorAccountId, targetAccountId))
                throw new HubException("Bu kişiyi odadan çıkarma yetkin yok.");
            lock (live.Sync)
            {
                if (target.AccountId is { } id) live.DisconnectedVoice.Remove(id);
                var connectionIds = target.AccountId is { } id2
                    ? live.Members.Values.Where(member => member.AccountId == id2).Select(member => member.ConnectionId).ToArray()
                    : [targetConnectionId];
                removedConnections = connectionIds.Select(connectionId => (ConnectionId: connectionId, Room: presence.Untrack(connectionId)))
                    .Where(entry => entry.Room == live)
                    .Select(entry => (entry.ConnectionId, entry.Room!)).ToArray();
            }
        }
        finally { live.ActivityChange.Release(); }

        await Task.WhenAll(removedConnections.Select(async entry =>
        {
            try { await Clients.Client(entry.ConnectionId).SendAsync("removedFromRoom"); }
            finally { await LeaveAsync(entry.Room, entry.ConnectionId); }
        }));
    }

    public async Task<long> BanPublicMember(string targetConnectionId, int? hours, int? days, string reason)
    {
        var (source, actor) = Current();
        if (!source.IsPublic || source.IsGroupRoom || actor.AccountId is not { } actorId ||
            !await moderation.CanAccessAdminMenuAsync(actorId, "ban", Context.ConnectionAborted))
            throw new HubException("Public oda engeli uygulama yetkin yok.");
        long expiresAt;
        try { expiresAt = ModerationService.PublicBanExpiry(hours, days); }
        catch (ArgumentException exception) { throw new HubException(exception.Message); }
        reason = reason?.Trim() ?? "";
        if (reason.Length is < 5 or > 500) throw new HubException("Engelleme nedeni 5-500 karakter arasında olmalı.");
        LiveMember target;
        lock (source.Sync)
        {
            if (source.IsClosed || !source.Members.ContainsKey(actor.ConnectionId) ||
                !source.Members.TryGetValue(targetConnectionId, out var selected))
                throw new HubException("Kişi artık bu odada değil.");
            target = selected;
        }
        if (target.AccountId is not { } targetId || targetId == actorId ||
            await moderation.IsAdministratorAsync(targetId, Context.ConnectionAborted))
            throw new HubException("Kendini, başka bir admini veya hesabı olmayan bir katılımcıyı engelleyemezsin.");
        var ban = await moderation.BanPublicAccountAsync(targetId, actorId, reason, expiresAt, Context.ConnectionAborted);
        var removed = new List<(LiveRoom Room, string ConnectionId)>();
        foreach (var live in presence.Rooms.Where(room => room.IsPublic))
        {
            await live.ActivityChange.WaitAsync();
            try
            {
                LiveMember[] matches;
                lock (live.Sync)
                    matches = live.Members.Values.Where(member => member.AccountId == targetId)
                        .OrderByDescending(member => member.IsRoomOwner).ToArray();
                foreach (var member in matches)
                {
                    if (!live.IsDailyCardRoom && member.IsRoomOwner && member.AccountId is { } owner)
                    {
                        await CloseOwnedRoomLockedAsync(live, owner);
                        break;
                    }
                    await RevokeDepartingModeratorAsync(live, member);
                    lock (live.Sync)
                    {
                        if (presence.Untrack(member.ConnectionId) != live) continue;
                        if (member.AccountId is { } account) live.DisconnectedVoice.Remove(account);
                        removed.Add((live, member.ConnectionId));
                    }
                }
            }
            finally { live.ActivityChange.Release(); }
        }
        await Task.WhenAll(removed.Select(async entry =>
        {
            try { await Clients.Client(entry.ConnectionId).SendAsync("removedFromRoom"); }
            finally { await LeaveAsync(entry.Room, entry.ConnectionId); }
        }));
        return ban.ExpiresAt;
    }

    private Task<bool> CanManageRoomAsync(LiveRoom room, Guid accountId) =>
        room.IsAdminControlRoom
            ? moderation.CanAccessAdminMenuAsync(accountId, "public-rooms", Context.ConnectionAborted)
            : rooms.CanKickAsync(room.Id, accountId);

    private async Task EnsurePublicAccountAllowedAsync(bool isPublic, Guid? accountId, bool isPrimaryAdmin)
    {
        if (isPublic && !isPrimaryAdmin && accountId is { } id &&
            await moderation.IsBannedAsync(id, Context.ConnectionAborted))
            throw new HubException("Bu hesabın public odalara erişimi geçici olarak kısıtlandı.");
    }

    public async Task<ScreenShareState> StartScreenShare()
    {
        var (live, me) = Current();
        await live.ActivityChange.WaitAsync(Context.ConnectionAborted);
        try
        {
            ScreenShareState share;
            lock (live.Sync)
            {
                if (live.IsClosed || live.OwnerAccountId is null || !live.Members.TryGetValue(me.ConnectionId, out var actor))
                    throw new HubException("Ekran paylaşımı yalnızca özel odalarda kullanılabilir.");
                if (!actor.IsRoomOwner && !actor.CanInvite && !actor.CanKick)
                    throw new HubException("Ekran paylaşımını yalnızca kurucu veya moderatör başlatabilir.");
                if (live.ScreenShare is not null)
                    throw new HubException("Odada zaten bir ekran paylaşılıyor.");
                share = new ScreenShareState(me.ConnectionId, Guid.NewGuid());
                live.ScreenShare = share;
            }
            await Clients.Group(Group(live.Id)).SendAsync("screenShareChanged", share);
            return share;
        }
        finally { live.ActivityChange.Release(); }
    }

    public async Task StopScreenShare(Guid shareId)
    {
        var (live, me) = Current();
        await live.ActivityChange.WaitAsync(Context.ConnectionAborted);
        try
        {
            lock (live.Sync)
            {
                if (!live.Members.TryGetValue(me.ConnectionId, out var actor) || live.IsClosed)
                    throw new HubException("Önce odaya katılmalısın.");
                if (live.ScreenShare is not { } share || share.ShareId != shareId)
                    throw new HubException("Ekran paylaşımı artık aktif değil.");
                if (share.ConnectionId != me.ConnectionId && !actor.IsRoomOwner && !actor.CanInvite && !actor.CanKick)
                    throw new HubException("Ekran paylaşımını yalnızca paylaşan kişi veya oda yöneticisi durdurabilir.");
                live.ScreenShare = null;
            }
            await Clients.Group(Group(live.Id)).SendAsync("screenShareChanged", (ScreenShareState?)null);
        }
        finally { live.ActivityChange.Release(); }
    }

    public async Task ScreenSignal(string targetConnectionId, Guid shareId, JsonElement payload)
    {
        var (live, me) = Current();
        lock (live.Sync)
        {
            if (live.IsClosed || live.OwnerAccountId is null || live.ScreenShare is not { } share ||
                share.ShareId != shareId || !live.Members.ContainsKey(me.ConnectionId) ||
                !live.Members.ContainsKey(targetConnectionId) || targetConnectionId == me.ConnectionId ||
                share.ConnectionId != me.ConnectionId && share.ConnectionId != targetConnectionId)
                throw new HubException("Ekran paylaşımı bağlantısı geçersiz.");
            if (share.ConnectionId != me.ConnectionId &&
                (ContainsSendingMediaSdp(payload, "audio") || ContainsSendingMediaSdp(payload, "video")))
                throw new HubException("İzleyici ekran paylaşımına medya gönderemez.");
        }
        await Clients.Client(targetConnectionId).SendAsync("screenSignal", me.ConnectionId, shareId, payload);
    }

    /// <summary>Relays WebRTC offers/answers/ICE candidates between two members of the same room.</summary>
    public async Task Signal(string targetConnectionId, JsonElement payload)
    {
        var (live, me) = Current();
        var sendingVideo = ContainsSendingMediaSdp(payload, "video");
        if (sendingVideo && !await socialFeatures.IsEnabledAsync(SocialFeatureSettings.RoomCamera, Context.ConnectionAborted))
            throw new HubException("Kamera özelliği yönetici tarafından kapatıldı.");
        bool sameRoom;
        lock (live.Sync)
        {
            if (!live.Members.TryGetValue(me.ConnectionId, out var current) || live.IsClosed)
                throw new HubException("Önce odaya katılmalısın.");
            var sendingAudio = ContainsSendingMediaSdp(payload, "audio");
            var hasCinemaSeat = live.CanUseYouTube && live.CinemaMode && live.CinemaSeats.ContainsKey(current.ConnectionId);
            if (live.IsPublic && !live.IsGroupRoom && sendingVideo && !hasCinemaSeat)
                throw new HubException("Kamera public odalarda yalnızca sinema koltuğundayken açılabilir.");
            if ((!live.IsPublic || live.IsGroupRoom) && !current.CanUseCamera && sendingVideo)
                throw new HubException("Kamera açmak için oda kurucusunun izni gerekli.");
            if (current.IsMuted && sendingAudio)
                throw new HubException("Mikrofonun oda yöneticisi tarafından susturuldu.");
            if (live.Id == MeetingPoint.RoomId && sendingVideo)
                throw new HubException("Buluşma Noktası'nda kamera ve görüntülü bağlantı kullanılamaz.");
            if (live.MicrophoneLocked && sendingAudio && !current.IsRoomOwner && !(live.IsOneToOne && current.CanKick) && !current.CanUseMicrophone)
                throw new HubException("Mikrofonlar oda kurucusu tarafından kilitlendi.");
            if (live.CameraLocked && sendingVideo && !current.IsRoomOwner && !(live.IsOneToOne && current.CanKick))
                throw new HubException("Kameralar oda kurucusu tarafından kilitlendi.");
            if (live.HasVoiceLimit && sendingAudio &&
                (!live.IsInVoice(current, LiveRoom.Now()) ||
                 current.ExpiresAt is null && !(live.Id == MeetingPoint.RoomId && current.SeatIndex is not null)))
                throw new HubException("Ses göndermek için ses veya sinema koltuğuna ya da Tabu dairesine katılmalısın.");
            sameRoom = live.Members.ContainsKey(targetConnectionId);
            if (live.Id == MeetingPoint.RoomId &&
                (!live.Members.TryGetValue(targetConnectionId, out var meetingPointTarget) ||
                 !MeetingPoint.SameTable(current.SeatIndex, meetingPointTarget.SeatIndex) ||
                 !live.IsInVoice(current, LiveRoom.Now()) || !live.IsInVoice(meetingPointTarget, LiveRoom.Now())))
                throw new HubException("Ses bağlantısı yalnızca aynı masada oturan kişiler arasında kurulabilir.");
            if (!sameRoom && me.AccountId is { } senderAccountId)
            {
                var isOkeyTablePeer = okey101Matchmaking.GetTableForAccount(senderAccountId) is { } table &&
                    table.ContainsPlayerInRoom(senderAccountId, live.Id) &&
                    okey101Matchmaking.IsTablePeer(senderAccountId, targetConnectionId);
                var isTeamGameTablePeer = okey101Matchmaking.GetTeamGameTable(senderAccountId) is { } teamGameTable &&
                    teamGameTable.ContainsPlayerInRoom(senderAccountId, live.Id) &&
                    okey101Matchmaking.IsTeamGameTablePeer(senderAccountId, targetConnectionId);
                var isRoomPairGameTablePeer = okey101Matchmaking.GetRoomPairGameTable(senderAccountId) is { } pairGameTable &&
                    pairGameTable.ContainsPlayerInRoom(senderAccountId, live.Id) &&
                    okey101Matchmaking.IsRoomPairGameTablePeer(senderAccountId, targetConnectionId);
                sameRoom = isOkeyTablePeer || isTeamGameTablePeer || isRoomPairGameTablePeer;
                if (sameRoom && sendingVideo)
                    throw new HubException("Eşleşme masasında odalar arasında yalnızca ses paylaşılabilir.");
            }
        }
        if (sameRoom) await Clients.Client(targetConnectionId).SendAsync("signal", me.ConnectionId, payload);
    }

    public override async Task OnDisconnectedAsync(Exception? exception)
    {
        var live = presence.ForConnection(Context.ConnectionId);
        if (live is not null)
        {
            await live.ActivityChange.WaitAsync();
            try
            {
                LiveMember? departing;
                lock (live.Sync)
                {
                    live.Members.TryGetValue(Context.ConnectionId, out departing);
                    if (live.HasVoiceLimit && !live.IsDailyCardRoom &&
                        live.Members.TryGetValue(Context.ConnectionId, out var disconnected) &&
                        disconnected.AccountId is { } voiceAccount &&
                        disconnected.ExpiresAt is { } voiceExpiry && voiceExpiry > LiveRoom.Now() &&
                        live.IsInVoice(disconnected, LiveRoom.Now()) &&
                        !live.Members.Values.Any(other => other.ConnectionId != Context.ConnectionId && other.AccountId == voiceAccount && live.IsInVoice(other, LiveRoom.Now())))
                        live.DisconnectedVoice[voiceAccount] = (voiceExpiry, LiveRoom.Now() + (live.IsGroupRoom && disconnected.IsRoomOwner ? 30_000L : 120_000L), disconnected.SeatIndex, disconnected.InTabooVoice);
                    if (live.IsGroupRoom && !live.IsDailyCardRoom &&
                        live.Members.TryGetValue(Context.ConnectionId, out var member) &&
                        member.IsRoomOwner &&
                        !live.Members.Values.Any(other =>
                            other.ConnectionId != Context.ConnectionId && other.AccountId == member.AccountId && live.IsInVoice(other, LiveRoom.Now())))
                    {
                        live.DisconnectedOwner = member;
                        if (!live.OwnerTimeExpired)
                            live.OwnerReconnectUntil = LiveRoom.Now() + 30_000L;
                    }
                }
                var closeAdminRoom = live.IsPublic && !live.IsDailyCardRoom && live.CardKind is null &&
                    departing is { IsRoomOwner: true, AccountId: { } adminOwnerId } &&
                    !live.Members.Values.Any(member => member.ConnectionId != Context.ConnectionId &&
                        member.AccountId == adminOwnerId && !member.IsAdminMonitor) &&
                    await moderation.IsAdministratorAsync(adminOwnerId);
                if (closeAdminRoom)
                    await CloseOwnedRoomLockedAsync(live, departing!.AccountId!.Value);
                try
                {
                    if (!closeAdminRoom && departing is not null) await RevokeDepartingModeratorAsync(live, departing);
                }
                finally
                {
                    if (!closeAdminRoom && presence.ForConnection(Context.ConnectionId) == live)
                        await LeaveLockedAsync(live, Context.ConnectionId, connectionLost: true);
                }
            }
            finally { live.ActivityChange.Release(); }
        }
        await base.OnDisconnectedAsync(exception);
    }

    private async Task LeaveAsync(LiveRoom live, string connectionId)
    {
        await live.ActivityChange.WaitAsync();
        try
        {
            await LeaveLockedAsync(live, connectionId);
        }
        finally { live.ActivityChange.Release(); }
    }

    // The caller holds ActivityChange through the removal and all resulting broadcasts.
    private async Task LeaveLockedAsync(LiveRoom live, string connectionId, bool preserveDailyOwner = false,
        bool connectionLost = false, bool relinquishDailyOwner = false)
    {
        LiveMember? dailyOwner;
        lock (live.Sync)
        {
            live.TournamentWatches.Remove(connectionId);
            dailyOwner = live.IsDailyCardRoom &&
                live.Members.TryGetValue(connectionId, out var owner) && owner.IsRoomOwner ? owner : null;
        }
        long? returnUntil = null;
        if (dailyOwner?.AccountId is { } ownerAccountId)
        {
            if (relinquishDailyOwner)
            {
                Guid? successor;
                var now = LiveRoom.Now();
                lock (live.Sync)
                    successor = live.Members.Values
                        .Where(member => member.ConnectionId != connectionId &&
                            member.AccountId is not null && member.AccountId != ownerAccountId &&
                            !member.IsAdminMonitor && !member.IsHiddenFromListeners &&
                            live.IsInVoice(member, now))
                        .OrderBy(member => member.SeatIndex ?? int.MaxValue)
                        .Select(member => member.AccountId).FirstOrDefault();
                await SetDailyOwnerAsync(live, ownerAccountId, successor, rooms, Clients, logger,
                    compactSeats: true, bypassGracePeriod: true);
                dailyOwner = null;
            }
            else
            {
                returnUntil = LiveRoom.Now() + 30_000L;
                try { returnUntil = await rooms.BeginDailyOwnerReturnAsync(live.Id, ownerAccountId, returnUntil.Value); }
                catch (Exception exception) when (connectionLost)
                {
                    logger?.LogError(exception, "Could not persist daily room {RoomId} owner disconnect; recovery will retry.", live.Id);
                }
            }
        }
        lock (live.Sync)
        {
            if (live.IsDailyCardRoom &&
                live.Members.TryGetValue(connectionId, out var departing) && departing.IsRoomOwner)
            {
                var now = LiveRoom.Now();
                live.DisconnectedOwner = departing;
                live.OwnerReconnectUntil = returnUntil;
                if (departing.AccountId is { } departingAccount && departing.ExpiresAt is { } expiry &&
                    expiry > now && live.IsInVoice(departing, now))
                    live.DisconnectedVoice[departingAccount] = (expiry, returnUntil!.Value, departing.SeatIndex, departing.InTabooVoice);
            }
        }
        LiveMember? removed;
        LiveMember? newHost = null;
        LiveMember[] shifted;
        bool tabooChanged;
        bool teamGameStopped;
        bool screenShareEnded;
        bool disableAdminBackground;
        bool pistiCountdownChanged = false;
        bool publicGameParticipantsChanged = false;
        long? pistiStartAt = null;
        Guid[]? publicGameParticipants = null;
        Dictionary<string, int>? cinemaSeats = null;
        bool karaokeSingerLeft = false;
        lock (live.Sync)
        {
            if (!live.Members.Remove(connectionId, out removed)) return;
            if (live.KaraokeSingerConnectionId == connectionId)
            {
                live.KaraokeSingerConnectionId = null;
                karaokeSingerLeft = live.KaraokeMode;
            }
            presence.QueueTaskRoomTime(live, removed, LiveRoom.Now());
            if (presence.ForConnection(connectionId) == live) presence.Untrack(connectionId);
            shifted = preserveDailyOwner ? [] : live.CompactVoiceSeats();
            if (live.IsGroupRoom && !live.IsOneToOne && live.ActiveGame == "pisti")
            {
                var previousStartAt = live.PistiStartAt;
                var seatedAccounts = live.Members.Values
                    .Where(member => member.AccountId is not null && CanJoinPublicGame(live, member))
                    .Select(member => member.AccountId!.Value)
                    .ToHashSet();
                publicGameParticipantsChanged = live.PublicGameParticipants.RemoveAll(id => !seatedAccounts.Contains(id)) > 0;
                if (live.PublicGameParticipants.Count < 2) live.PistiStartAt = null;
                pistiCountdownChanged = previousStartAt != live.PistiStartAt;
                pistiStartAt = live.PistiStartAt;
                if (publicGameParticipantsChanged) publicGameParticipants = live.PublicGameParticipants.ToArray();
            }
            disableAdminBackground = removed.AccountId is { } departingAccountId &&
                moderation.IsAdmin(departingAccountId) &&
                live.AdminBackgroundEnabled &&
                !live.Members.Values.Any(member => !member.IsHiddenFromListeners &&
                    member.AccountId is { } accountId && moderation.IsAdmin(accountId));
            if (live.CinemaSeats.Remove(connectionId))
                cinemaSeats = new Dictionary<string, int>(live.CinemaSeats);
            screenShareEnded = live.ScreenShare?.ConnectionId == connectionId;
            if (screenShareEnded) live.ScreenShare = null;
            tabooChanged = live.RemoveTabooPlayer(connectionId, LiveRoom.Now());
            teamGameStopped = removed.AccountId is { } leavingAccountId &&
                live.TeamGame?.ContainsPlayer(leavingAccountId) == true &&
                !live.Members.Values.Any(member => member.AccountId == leavingAccountId);
            if (teamGameStopped) live.TeamGame = null;
            live.GameStateSentAt.Remove(connectionId);
            if (removed.IsHost && live.Members.Count > 0)
            {
                var first = live.Members.Values.First();
                newHost = first with { IsHost = true };
                live.Members[first.ConnectionId] = newHost;
            }
        }
        if (karaokeSingerLeft)
            await Clients.Group(Group(live.Id)).SendAsync("karaokeChanged", true, (string?)null);
        if (dailyOwner is not null && returnUntil is { } deadline)
            dailyOwnerScheduler?.Schedule(live, deadline);
        var table = removed.AccountId is { } departingId ? okey101Matchmaking.GetTableForAccount(departingId) : null;
        var pairGameTable = removed.AccountId is { } departingPairGameId
            ? okey101Matchmaking.GetRoomPairGameTable(departingPairGameId) : null;
        var teamGamePairQueueRemoved = okey101Matchmaking.UnregisterConnection(connectionId);
        if (table is not null) await BroadcastOkey101Table(table);
        if (pairGameTable is not null) await BroadcastRoomPairGameTable(pairGameTable);
        if (removed.AccountId is { } removedId && okey101Matchmaking.RemovePairConsent(live.Id, removedId))
            await Clients.Group(Group(live.Id)).SendAsync("okey101PairConsentChanged", (Okey101PairQueue?)null);
        if (teamGamePairQueueRemoved)
            await Clients.Group(Group(live.Id)).SendAsync("teamGamePairConsentChanged", (TeamGamePairQueue?)null);
        if (teamGamePairQueueRemoved && (live.ActiveGame is "backgammon" or "memory-match"))
        {
            await Clients.Group(Group(live.Id)).SendAsync("pairGameQueueChanged", (RoomPairGameQueue?)null);
            await BroadcastPairGameWaitingPlayers();
        }
        await Groups.RemoveFromGroupAsync(connectionId, Group(live.Id));
        await Clients.Group(Group(live.Id)).SendAsync("memberLeft", removed.ConnectionId);
        if (publicGameParticipantsChanged)
            await Clients.Group(Group(live.Id)).SendAsync("publicGameParticipantsChanged", publicGameParticipants);
        if (pistiCountdownChanged)
            await Clients.Group(Group(live.Id)).SendAsync("pistiStartAtChanged", pistiStartAt);
        await PublishMeetingPointStateAsync(live);
        if (dailyOwner is not null)
            await Clients.Group(Group(live.Id)).SendAsync("dailyOwnerReturnChanged", returnUntil);
        await BroadcastSeatChanges(live, shifted);
        if (cinemaSeats is not null) await Clients.Group(Group(live.Id)).SendAsync("cinemaSeatsChanged", cinemaSeats);
        if (screenShareEnded) await Clients.Group(Group(live.Id)).SendAsync("screenShareChanged", (ScreenShareState?)null);
        if (newHost is not null) await Clients.Group(Group(live.Id)).SendAsync("memberUpdated", newHost);
        if (tabooChanged) await BroadcastTaboo(live);
        if (teamGameStopped) await Clients.Group(Group(live.Id)).SendAsync("teamGameChanged", (TeamGameView?)null);
        if (disableAdminBackground)
        {
            if (!await rooms.DisableAdminRoomBackgroundAsync(live.Id))
                throw new HubException("Oda arka planı güncellenemedi.");
            lock (live.Sync) live.AdminBackgroundEnabled = false;
            await Clients.Group(Group(live.Id)).SendAsync("roomAdminBackgroundChanged", false);
        }
        if (removed.AccountId is { } accountId &&
            moderation.IsAdmin(accountId) && !removed.IsHiddenFromListeners && !removed.IsAdminMonitor)
            await ResetPrimaryAdminVisibilityAsync(accountId);
    }

    private async Task ResetPrimaryAdminVisibilityAsync(Guid accountId)
    {
        await moderation.SetInvisibleModeAsync(accountId, true);
        foreach (var room in presence.Rooms)
        {
            LiveMember[] updated;
            bool disableAdminBackground;
            lock (room.Sync)
            {
                if (room.IsClosed) continue;
                updated = room.Members.Values
                    .Where(member => member.AccountId == accountId && !member.IsHiddenFromListeners && !member.IsAdminMonitor)
                    .Select(member => member with { IsHiddenFromListeners = true })
                    .ToArray();
                foreach (var member in updated)
                    room.Members[member.ConnectionId] = member;
                disableAdminBackground = updated.Length > 0 && room.AdminBackgroundEnabled &&
                    !room.Members.Values.Any(member => !member.IsHiddenFromListeners &&
                        member.AccountId is { } adminId && moderation.IsAdmin(adminId));
            }
            foreach (var member in updated)
                await Clients.Group(Group(room.Id)).SendAsync("memberUpdated", member);
            if (!disableAdminBackground) continue;
            if (!await rooms.DisableAdminRoomBackgroundAsync(room.Id))
                throw new HubException("Oda arka planı güncellenemedi.");
            lock (room.Sync) room.AdminBackgroundEnabled = false;
            await Clients.Group(Group(room.Id)).SendAsync("roomAdminBackgroundChanged", false);
        }
        await Clients.Group(AccountGroup(accountId)).SendAsync("adminInvisibleModeChanged", true);
    }

    private async Task AdvanceAsync(LiveRoom live, Guid currentItemId, bool markPlayed)
    {
        if (markPlayed && !live.ListenerOnly) await rooms.MarkPlayedAsync(live.Id, currentItemId);
        var queue = await rooms.GetQueueAsync(live.Id);
        var current = queue.FirstOrDefault(x => x.Id == currentItemId);
        var candidates = current is null
            ? queue.Where(x => !x.Played)
            : queue.Where(x => x.Position > current.Position && (!live.ListenerOnly || !x.Played));
        var next = live.ListenerOnly
            ? await FirstPlayableMusicItemAsync(candidates)
            : candidates.FirstOrDefault();
        if (markPlayed && live.ListenerOnly && current is not null &&
            !await rooms.RemoveQueueAsync(live.Id, currentItemId))
            throw new HubException("Çalan şarkı sıradan çıkarılamadı; tekrar dene.");
        lock (live.Sync)
        {
            if (live.Playback.ItemId != currentItemId) return;
            live.CurrentItem = next;
            live.Playback = next is null ? new PlaybackState(null, false, 0, LiveRoom.Now()) : new PlaybackState(next.Id, true, 0, LiveRoom.Now());
        }
        await BroadcastCurrentItem(live);
        await BroadcastPlayback(live);
    }

    private async Task<QueueItemDto?> FirstPlayableMusicItemAsync(IEnumerable<QueueItemDto> candidates)
    {
        foreach (var item in candidates)
            if (await youTubeDurationPolicy.RejectionAsync(item.Url, Context.ConnectionAborted) is null)
                return item;
        return null;
    }

    private async Task BroadcastQueue(LiveRoom live) =>
        await Clients.Group(Group(live.Id)).SendAsync("queue", await rooms.GetQueueAsync(live.Id));

    private Task BroadcastPlayback(LiveRoom live) => Clients.Group(Group(live.Id)).SendAsync("playback", live.Playback);

    private async Task BroadcastCurrentItem(LiveRoom live)
    {
        await Clients.Group(Group(live.Id)).SendAsync("currentItem", live.CurrentItem);
        if (okey101Matchmaking.GetFlags().Any(flag => flag.RoomId == live.Id && flag.Game == "cinema"))
        {
            await RemoveUnavailableOkey101FlagsAsync(live);
            await Clients.All.SendAsync("okey101FlagsChanged");
        }
    }

    private static void PausePlayback(LiveRoom live)
    {
        live.Playback = new PlaybackState(live.Playback.ItemId, false, live.CurrentPosition(), LiveRoom.Now());
    }

    private (LiveRoom Room, LiveMember Me) Current()
    {
        var live = presence.ForConnection(Context.ConnectionId) ?? throw new HubException("Önce odaya katılmalısın.");
        lock (live.Sync)
        {
            if (live.IsClosed) throw new HubException("Bu oda kapatıldı.");
            return live.Members.TryGetValue(Context.ConnectionId, out var me) ? (live, me) : throw new HubException("Önce odaya katılmalısın.");
        }
    }

    private static void EnsureMediaEnabled(LiveRoom live)
    {
        if (!live.CanUseYouTube)
            throw new HubException("YouTube oynatma yalnızca Şarkı Dinle odasında kullanılabilir.");
    }

    private async Task EnsureActivityFeatureEnabledAsync(LiveRoom live, string activity)
    {
        var feature = activity == "youtube" ? SocialFeatureSettings.RoomYouTube : SocialFeatureSettings.RoomGames;
        if (!await socialFeatures.IsEnabledAsync(feature, Context.ConnectionAborted))
            throw new HubException(activity == "youtube"
                ? "YouTube özelliği yönetici tarafından kapatıldı."
                : "Oyunlar yönetici tarafından kapatıldı.");
        if (activity != "youtube") await EnsureRoomGameVisibleAsync(live, activity);
        if (activity != "youtube" && !(await gameVisibility.GetAsync(Context.ConnectionAborted)).GetValueOrDefault(activity) &&
            !live.IsTestGameEnabled(activity))
            throw new HubException("Bu oyun şu anda kullanılamıyor.");
    }

    private async Task EnsureRoomGameVisibleAsync(LiveRoom live, string game)
    {
        if (!await gameVisibility.IsVisibleInRoomAsync(game, live, Context.ConnectionAborted))
            throw new HubException("Bu oyun bu oda türünde kullanılamıyor.");
    }

    internal static bool ContainsSendingMediaSdp(JsonElement payload, string kind)
    {
        if (payload.ValueKind != JsonValueKind.Object ||
            !payload.TryGetProperty("description", out var description) || description.ValueKind != JsonValueKind.Object ||
            !description.TryGetProperty("sdp", out var sdp) || sdp.ValueKind != JsonValueKind.String)
            return false;
        var lines = sdp.GetString()!.Split('\n').Select(line => line.TrimEnd('\r')).ToArray();
        var sessionDirection = lines.TakeWhile(line => !line.StartsWith("m="))
            .LastOrDefault(IsDirection) ?? "a=sendrecv";
        for (var i = 0; i < lines.Length; i++)
        {
            if (!lines[i].StartsWith($"m={kind} ", StringComparison.Ordinal)) continue;
            var parts = lines[i].Split(' ', StringSplitOptions.RemoveEmptyEntries);
            if (parts.Length > 1 && parts[1] == "0") continue;
            var direction = sessionDirection;
            for (var j = i + 1; j < lines.Length && !lines[j].StartsWith("m="); j++)
                if (IsDirection(lines[j])) direction = lines[j];
            if (direction is "a=sendrecv" or "a=sendonly") return true;
        }
        return false;
    }

    private static bool IsDirection(string line) =>
        line is "a=sendrecv" or "a=sendonly" or "a=recvonly" or "a=inactive";

    private static ChatMessage SystemMessage(string text) => new(Guid.NewGuid().ToString("N"), "", "", text, LiveRoom.Now(), true);
}
