using System.Collections.Concurrent;

namespace WatchTogether.Api.Realtime;

public sealed record Okey101Flag(
    Guid Id,
    Guid RoomId,
    string RoomName,
    string JoinCode,
    Guid OwnerAccountId,
    string OwnerName,
    bool PairRoom,
    long CreatedAt,
    long ExpiresAt,
    IReadOnlyList<Okey101FlagPlayer>? Players = null,
    string Game = "okey101",
    string? VideoTitle = null,
    string? VideoAuthor = null);

public sealed record Okey101FlagPlayer(string DisplayName, string? AvatarId, int SeatIndex);

public sealed record Okey101PairQueue(
    Guid RoomId,
    Guid[] PlayerIds,
    Guid[] ConsentedPlayerIds,
    long CreatedAt,
    long ExpiresAt,
    Dictionary<Guid, int>? ApprovedMaximums = null);

public sealed record Okey101PairQueueStats(int WaitingRooms, int WaitingPlayers, int PendingRooms);
public sealed record TeamGamePairQueue(Guid RoomId, string Game, Guid[] PlayerIds, Guid[] ConsentedPlayerIds,
    long CreatedAt, long ExpiresAt, RoomPairGamePlayer[]? RoomMembers = null);
public sealed record RoomPairGamePlayer(Guid AccountId, string DisplayName, string? AvatarId);
public sealed record RoomPairGameQueue(
    Guid RoomId, string Game, RoomPairGamePlayer Player, long CreatedAt, long ExpiresAt,
    RoomPairGamePlayer[] RoomMembers);
public sealed record RoomPairGameRoom(Guid RoomId, RoomPairGamePlayer[] Members);
public sealed record RoomPairGameView(
    string Game, Guid Id, RoomPairGamePlayer[] Players, RoomPairGameRoom[] Rooms,
    Guid[] ReadyPlayerIds, int? Countdown, long RematchAvailableAt, bool Started,
    int RoundNumber, int[] RoundWins, bool MatchFinished);

public sealed class RoomPairGameTable(
    Guid id, string game, Guid[] roomIds, RoomPairGamePlayer[] players, RoomPairGamePlayer[][] roomMembers,
    long rematchAvailableAt, int memoryMatchDurationSeconds)
{
    private readonly object _readySync = new();
    private readonly HashSet<Guid> _readyPlayerIds = [];
    private readonly int _memoryMatchDurationSeconds = memoryMatchDurationSeconds;
    private int? _countdown;
    private bool _started;
    private bool _analyticsRecorded;

    public Guid Id { get; } = id;
    public string Game { get; } = game;
    public Guid[] RoomIds { get; } = roomIds;
    public RoomPairGamePlayer[] Players { get; } = players;
    public RoomPairGameRoom[] Rooms { get; } =
        roomIds.Select((roomId, index) => new RoomPairGameRoom(roomId, roomMembers[index])).ToArray();
    public long RematchAvailableAt { get; } = rematchAvailableAt;
    public Guid[] PlayerIds => Players.Select(player => player.AccountId).ToArray();
    public Guid[] ReadyPlayerIds { get { lock (_readySync) return _readyPlayerIds.ToArray(); } }
    public int? Countdown { get { lock (_readySync) return _countdown; } }
    public bool Started { get { lock (_readySync) return _started; } }
    public bool MatchFinished { get { lock (_readySync) return _matchFinished; } }
    public bool TryMarkAnalyticsRecorded()
    {
        lock (_readySync)
        {
            if (_analyticsRecorded) return false;
            _analyticsRecorded = true;
            return true;
        }
    }
    public Backgammon? Backgammon { get; private set; } = game == "backgammon"
        ? new Backgammon(players[0].AccountId, players[1].AccountId, () => Random.Shared.Next(1, 7))
        : null;
    public MemoryMatch? MemoryMatch { get; private set; } = game == "memory-match"
        ? new MemoryMatch(players[0].AccountId, players[1].AccountId, Random.Shared.Next)
        : null;
    private readonly int[] _roundWins = new int[2];
    private int _roundNumber = 1;
    private bool _matchFinished;
    public SemaphoreSlim ChangeGate { get; } = new(1, 1);
    public ConcurrentDictionary<Guid, ConcurrentDictionary<string, byte>> Connections { get; } = new();

    public bool ContainsPlayerInRoom(Guid accountId, Guid roomId)
    {
        var index = Array.FindIndex(Players, player => player.AccountId == accountId);
        return index >= 0 && RoomIds[index] == roomId;
    }

    public bool SetReady(Guid accountId, bool ready)
    {
        lock (_readySync)
        {
            if (!PlayerIds.Contains(accountId))
                throw new InvalidOperationException("Bu eşleşmenin oyuncusu değilsin.");
            if (_started || _matchFinished)
                throw new InvalidOperationException("Oyun zaten başladı.");
            if (_countdown is not null)
            {
                if (!ready) throw new InvalidOperationException("Geri sayım başladı; hazırlık değiştirilemez.");
                return false;
            }
            if (ready) _readyPlayerIds.Add(accountId);
            else _readyPlayerIds.Remove(accountId);
            if (_readyPlayerIds.Count != Players.Length) return false;
            _countdown = 3;
            return true;
        }
    }

    public void SetCountdown(int seconds)
    {
        lock (_readySync)
        {
            if (_started || _countdown is null || seconds is < 1 or > 3)
                throw new InvalidOperationException("Eşleşme geri sayımı geçersiz.");
            _countdown = seconds;
        }
    }

    public void StartGame(int? memoryDurationSeconds = null)
    {
        lock (_readySync)
        {
            if (_countdown != 1 || _readyPlayerIds.Count != Players.Length)
                throw new InvalidOperationException("İki taraf da başlamadan oyun başlatılamaz.");
            _countdown = null;
            _started = true;
            MemoryMatch?.StartRound(memoryDurationSeconds ?? _memoryMatchDurationSeconds);
        }
    }

    public bool FinishRound(int? winner)
    {
        lock (_readySync)
        {
            if (!_started || _matchFinished)
                throw new InvalidOperationException("Aktif eşleşme eli bulunamadı.");
            if (winner is < 0 or > 1)
                throw new ArgumentOutOfRangeException(nameof(winner));
            _started = false;
            _countdown = null;
            _readyPlayerIds.Clear();
            if (winner is { } playerIndex && ++_roundWins[playerIndex] == 2)
            {
                _matchFinished = true;
                return true;
            }
            _roundNumber++;
            Backgammon = Game == "backgammon"
                ? new Backgammon(Players[0].AccountId, Players[1].AccountId, () => Random.Shared.Next(1, 7))
                : null;
            MemoryMatch = Game == "memory-match"
                ? new MemoryMatch(Players[0].AccountId, Players[1].AccountId, Random.Shared.Next)
                : null;
            return false;
        }
    }

    public RoomPairGameView View()
    {
        lock (_readySync)
            return new(Game, Id, Players, Rooms, _readyPlayerIds.ToArray(), _countdown, RematchAvailableAt,
                _started, _roundNumber, (int[])_roundWins.Clone(), _matchFinished);
    }
}

public sealed record TeamGamePairTableRoom(Guid RoomId, RoomPairGamePlayer[] Members);
public sealed record TeamGamePairTableView(
    string Game, Guid Id, RoomPairGamePlayer[] Players, TeamGamePairTableRoom[] Rooms,
    Guid[] ReadyPlayerIds, int? Countdown, long RematchAvailableAt, bool Started,
    int RoundNumber, int[] RoundWins, bool MatchFinished);

public sealed class TeamGameTable(Guid id, string game, Guid[] roomIds, RoomPairGamePlayer[] players,
    RoomPairGamePlayer[][] roomMembers, long rematchAvailableAt, PrivateTeamGame match)
{
    private readonly object _readySync = new();
    private readonly HashSet<Guid> _readyPlayerIds = [];
    private int? _countdown;
    private bool _started;
    private bool _analyticsRecorded;
    public Guid Id { get; } = id;
    public string Game { get; } = game;
    public Guid[] RoomIds { get; } = roomIds;
    public RoomPairGamePlayer[] Players { get; } = players;
    public Guid[] PlayerIds { get; } = players.Select(player => player.AccountId).ToArray();
    public TeamGamePairTableRoom[] Rooms { get; } =
        roomIds.Distinct().Select((roomId, index) => new TeamGamePairTableRoom(roomId, roomMembers[index])).ToArray();
    public long RematchAvailableAt { get; } = rematchAvailableAt;
    public PrivateTeamGame Match { get; private set; } = match;
    public SemaphoreSlim ChangeGate { get; } = new(1, 1);
    public ConcurrentDictionary<Guid, ConcurrentDictionary<string, byte>> Connections { get; } = new();
    public Guid[] ReadyPlayerIds { get { lock (_readySync) return _readyPlayerIds.ToArray(); } }
    public int? Countdown { get { lock (_readySync) return _countdown; } }
    public bool Started { get { lock (_readySync) return _started; } }
    private readonly int[] _roundWins = new int[2];
    private int _roundNumber = 1;
    private bool _matchFinished;
    public bool MatchFinished { get { lock (_readySync) return _matchFinished; } }
    public bool TryMarkAnalyticsRecorded()
    {
        lock (_readySync)
        {
            if (_analyticsRecorded) return false;
            _analyticsRecorded = true;
            return true;
        }
    }
    public bool ContainsPlayerInRoom(Guid accountId, Guid roomId)
    {
        var index = Array.IndexOf(PlayerIds, accountId);
        return index >= 0 && RoomIds[index] == roomId;
    }

    public bool SetReady(Guid accountId, bool ready)
    {
        lock (_readySync)
        {
            if (!PlayerIds.Contains(accountId))
                throw new InvalidOperationException("Bu takım eşleşmesinin oyuncusu değilsin.");
            if (_started || _matchFinished)
                throw new InvalidOperationException("Oyun zaten başladı.");
            if (_countdown is not null)
            {
                if (!ready) throw new InvalidOperationException("Geri sayım başladı; hazırlık değiştirilemez.");
                return false;
            }
            if (ready) _readyPlayerIds.Add(accountId);
            else _readyPlayerIds.Remove(accountId);
            if (_readyPlayerIds.Count != PlayerIds.Length) return false;
            _countdown = 3;
            return true;
        }
    }
    public void SetCountdown(int seconds)
    {
        lock (_readySync)
        {
            if (_started || _countdown is null || seconds is < 1 or > 3)
                throw new InvalidOperationException("Takım oyunu geri sayımı geçersiz.");
            _countdown = seconds;
        }
    }
    public void StartGame()
    {
        lock (_readySync)
        {
            if (_countdown != 1 || _readyPlayerIds.Count != PlayerIds.Length)
                throw new InvalidOperationException("İki odadaki tüm oyuncular başlamadan oyun başlatılamaz.");
            _countdown = null;
            _started = true;
        }
    }

    public bool FinishRound(int? winningTeam)
    {
        lock (_readySync)
        {
            if (!_started || _matchFinished)
                throw new InvalidOperationException("Aktif takım oyunu eli bulunamadı.");
            if (winningTeam is < 0 or > 1)
                throw new ArgumentOutOfRangeException(nameof(winningTeam));
            _started = false;
            _countdown = null;
            _readyPlayerIds.Clear();
            if (winningTeam is { } team && ++_roundWins[team] == 2)
            {
                _matchFinished = true;
                return true;
            }
            _roundNumber++;
            Match = PrivateTeamGame.Create(Game, PlayerIds);
            return false;
        }
    }

    public TeamGamePairTableView View()
    {
        lock (_readySync)
            return new(Game, Id, Players, Rooms, _readyPlayerIds.ToArray(), _countdown,
                RematchAvailableAt, _started, _roundNumber, (int[])_roundWins.Clone(), _matchFinished);
    }
}

public sealed record Okey101TablePeer(Guid AccountId, string ConnectionId);

public sealed class Okey101Table
{
    public Guid Id { get; }
    public Guid[] RoomIds { get; }
    public Guid[] PlayerIds { get; }
    public Okey101Match Match { get; }
    public IReadOnlyDictionary<Guid, int> ApprovedMaximums { get; }
    public ConcurrentDictionary<Guid, ConcurrentDictionary<string, byte>> Connections { get; } = new();

    public Okey101Table(Guid id, Guid[] roomIds, Guid[] playerIds, Okey101Match match,
        IReadOnlyDictionary<Guid, int>? approvedMaximums = null)
    {
        Id = id;
        RoomIds = roomIds;
        PlayerIds = playerIds;
        Match = match;
        ApprovedMaximums = approvedMaximums ?? new Dictionary<Guid, int>();
    }

    public bool ContainsPlayerInRoom(Guid accountId, Guid roomId)
    {
        var index = Array.IndexOf(PlayerIds, accountId);
        return index >= 0 && RoomIds[index % 2] == roomId;
    }
}

public sealed class Okey101MatchmakingService
{
    private readonly object _sync = new();
    private readonly Dictionary<Guid, Okey101Flag> _flags = [];
    private readonly Dictionary<Guid, Okey101PairQueue> _pairQueue = [];
    private readonly Dictionary<Guid, Okey101Table> _tables = [];
    private readonly Dictionary<Guid, Guid> _accountTables = [];
    private readonly Dictionary<string, (Guid AccountId, Guid RoomId)> _connectionAccounts = [];
    private readonly Dictionary<(Guid RoomId, string Game), TeamGamePairQueue> _teamGamePairQueue = [];
    private readonly Dictionary<Guid, TeamGameTable> _teamGameTables = [];
    private readonly Dictionary<Guid, Guid> _accountTeamGameTables = [];
    private readonly Dictionary<(Guid RoomId, string Game), RoomPairGameQueue> _roomPairGameQueue = [];
    private readonly Dictionary<Guid, RoomPairGameTable> _roomPairGameTables = [];
    private readonly Dictionary<Guid, Guid> _accountRoomPairGameTables = [];
    public SemaphoreSlim FlagChange { get; } = new(1, 1);
    private const long FlagLifetimeMilliseconds = 30 * 60 * 1000;
    private const long PairLifetimeMilliseconds = 20 * 60 * 1000;
    private const long PairGameRematchDelayMilliseconds = 10_000;
    private const long TeamGameRematchDelayMilliseconds = 10_000;

    public IReadOnlyList<Okey101Flag> GetFlags()
    {
        lock (_sync)
        {
            var now = Now();
            var expired = _flags.Where(item => item.Value.ExpiresAt <= now).Select(item => item.Key).ToArray();
            foreach (var id in expired) _flags.Remove(id);
            return _flags.Values
                .Where(flag => !flag.PairRoom)
                .OrderByDescending(flag => flag.CreatedAt)
                .ToArray();
        }
    }

    public Okey101Flag? PostFlag(Guid roomId, string roomName, string joinCode, Guid ownerAccountId, string ownerName, string game = "okey101")
    {
        lock (_sync)
        {
            var existing = _flags.Values.FirstOrDefault(flag => flag.RoomId == roomId);
            if (existing is not null) return existing;
            var now = Now();
            var flag = new Okey101Flag(Guid.NewGuid(), roomId, roomName, joinCode, ownerAccountId, ownerName, false, now, now + FlagLifetimeMilliseconds,
                Game: game);
            _flags[flag.Id] = flag;
            return flag;
        }
    }

    public bool HasFlag(Guid roomId)
    {
        lock (_sync)
        {
            var now = Now();
            var expired = _flags.Where(item => item.Value.ExpiresAt <= now).Select(item => item.Key).ToArray();
            foreach (var id in expired) _flags.Remove(id);
            return _flags.Values.Any(flag => flag.RoomId == roomId);
        }
    }

    public bool CancelFlag(Guid roomId, Guid accountId, bool isRoomManager = false)
    {
        lock (_sync)
        {
            var flag = _flags.Values.FirstOrDefault(item => item.RoomId == roomId);
            if (flag is null || flag.OwnerAccountId != accountId && !isRoomManager) return false;
            return _flags.Remove(flag.Id);
        }
    }

    public bool RemoveFlag(Guid flagId)
    {
        lock (_sync) return _flags.Remove(flagId);
    }

    public Okey101Flag? GetFlag(Guid flagId)
    {
        lock (_sync)
        {
            if (!_flags.TryGetValue(flagId, out var flag) || flag.ExpiresAt <= Now())
            {
                _flags.Remove(flagId);
                return null;
            }
            return flag;
        }
    }

    public Okey101PairQueue? SetPairConsent(Guid roomId, Guid[] playerIds, Guid accountId, bool consent, int approvedMaximum = 0)
    {
        lock (_sync)
        {
            if (consent && approvedMaximum < 0) throw new ArgumentOutOfRangeException(nameof(approvedMaximum));
            var now = Now();
            var existing = _pairQueue.TryGetValue(roomId, out var queue) ? queue : null;
            if (consent && playerIds.Any(id => _accountTables.ContainsKey(id) || _accountTeamGameTables.ContainsKey(id) ||
                    _accountRoomPairGameTables.ContainsKey(id) ||
                    _roomPairGameQueue.Values.Any(queue => queue.Player.AccountId == id) ||
                    _teamGamePairQueue.Values.Any(queue => queue.PlayerIds.Contains(id))))
                throw new InvalidOperationException("Oyunculardan biri zaten bir 101 Okey masasında.");
            if (existing is not null && existing.ExpiresAt > now)
            {
                if (!consent)
                {
                    _pairQueue.Remove(roomId);
                    return null;
                }
                if (!existing.PlayerIds.Contains(accountId)) throw new InvalidOperationException("Bu ikili odanın oyuncusu değilsin.");
                if (!existing.PlayerIds.ToHashSet().SetEquals(playerIds))
                    throw new InvalidOperationException("Odadaki oyuncular değişti; eşleşmeyi iptal edip yeniden onaylayın.");
                var consented = existing.ConsentedPlayerIds.Append(accountId).Distinct().ToArray();
                var approved = new Dictionary<Guid, int>(existing.ApprovedMaximums ?? []);
                approved[accountId] = approvedMaximum;
                existing = existing with { ConsentedPlayerIds = consented, ApprovedMaximums = approved };
                _pairQueue[roomId] = existing;
            }
            else
            {
                if (!consent) return null;
                if (playerIds.Length != 2 || playerIds.Any(id => id == Guid.Empty) || playerIds.Distinct().Count() != 2)
                    throw new InvalidOperationException("İkili oda eşleşmesi için iki oyuncu gerekir.");
                if (!playerIds.Contains(accountId))
                    throw new InvalidOperationException("Bu ikili odanın oyuncusu değilsin.");
                existing = new Okey101PairQueue(roomId, playerIds, [accountId], now, now + PairLifetimeMilliseconds,
                    new() { [accountId] = approvedMaximum });
                _pairQueue[roomId] = existing;
            }
            return existing;
        }
    }

    public Okey101Table? ConsumeOpposingPair(Guid roomId, Okey101Ruleset rules)
    {
        lock (_sync)
        {
            var now = Now();
            if (!_pairQueue.TryGetValue(roomId, out var first) ||
                first.ConsentedPlayerIds.Length != 2 ||
                first.ExpiresAt <= now)
                return null;
            var second = _pairQueue.Values.FirstOrDefault(other =>
                other.RoomId != roomId &&
                other.ConsentedPlayerIds.Length == 2 &&
                other.ExpiresAt > now &&
                other.PlayerIds.All(id => !_accountTables.ContainsKey(id)) &&
                !other.PlayerIds.Intersect(first.PlayerIds).Any() &&
                other.PlayerIds.All(id => _connectionAccounts.Values.Any(connection => connection.AccountId == id && connection.RoomId == other.RoomId)));
            if (second is null) return null;
            if (first.PlayerIds.Any(_accountTables.ContainsKey) ||
                !first.PlayerIds.All(id => _connectionAccounts.Values.Any(connection => connection.AccountId == id && connection.RoomId == first.RoomId))) return null;

            _pairQueue.Remove(roomId);
            _pairQueue.Remove(second.RoomId);
            var playerIds = new[] { first.PlayerIds[0], second.PlayerIds[0], first.PlayerIds[1], second.PlayerIds[1] };
            var approvedMaximums = (first.ApprovedMaximums ?? []).Concat(second.ApprovedMaximums ?? [])
                .ToDictionary(item => item.Key, item => item.Value);
            var table = new Okey101Table(Guid.NewGuid(), [first.RoomId, second.RoomId], playerIds,
                new Okey101Match(playerIds, Random.Shared.Next(4), rules, bestOfThree: true), approvedMaximums);
            _tables[table.Id] = table;
            foreach (var playerId in playerIds) _accountTables[playerId] = table.Id;
            foreach (var (connectionId, connection) in _connectionAccounts)
                if (table.ContainsPlayerInRoom(connection.AccountId, connection.RoomId))
                    table.Connections.GetOrAdd(connection.AccountId, _ => new()).TryAdd(connectionId, 0);
            return table;
        }
    }

    public Okey101PairQueue? GetPairQueue(Guid roomId)
    {
        lock (_sync)
        {
            if (!_pairQueue.TryGetValue(roomId, out var queue) || queue.ExpiresAt <= Now())
            {
                _pairQueue.Remove(roomId);
                return null;
            }

            return queue;
        }
    }

    public Okey101PairQueueStats GetPairQueueStats()
    {
        lock (_sync)
        {
            var now = Now();
            foreach (var roomId in _pairQueue.Where(entry => entry.Value.ExpiresAt <= now).Select(entry => entry.Key).ToArray())
                _pairQueue.Remove(roomId);

            bool IsConnected(Guid accountId, Guid roomId) =>
                !_accountTables.ContainsKey(accountId) &&
                _connectionAccounts.Values.Any(connection => connection.AccountId == accountId && connection.RoomId == roomId);

            var waitingRooms = _pairQueue.Values.Count(queue =>
                queue.ConsentedPlayerIds.Length == 2 &&
                queue.PlayerIds.All(accountId => IsConnected(accountId, queue.RoomId)));
            var pendingRooms = _pairQueue.Values.Count(queue =>
                queue.ConsentedPlayerIds.Length == 1 &&
                queue.ConsentedPlayerIds.All(accountId => IsConnected(accountId, queue.RoomId)));
            return new Okey101PairQueueStats(waitingRooms, waitingRooms * 2, pendingRooms);
        }
    }

    public bool RemovePairConsent(Guid roomId, Guid accountId)
    {
        lock (_sync)
        {
            if (!_pairQueue.TryGetValue(roomId, out var queue) || !queue.PlayerIds.Contains(accountId))
                return false;
            return _pairQueue.Remove(roomId);
        }
    }

    public bool HasCompleteOpposingPair(Guid roomId)
    {
        lock (_sync)
        {
            var now = Now();
            if (!_pairQueue.TryGetValue(roomId, out var first) ||
                first.ConsentedPlayerIds.Length != 2 ||
                first.ExpiresAt <= now) return false;
            return _pairQueue.Values.Any(other =>
                other.RoomId != roomId &&
                other.ConsentedPlayerIds.Length == 2 &&
                other.ExpiresAt > now);
        }
    }

    public Okey101Table? GetTableForAccount(Guid accountId)
    {
        lock (_sync)
            return _accountTables.TryGetValue(accountId, out var tableId) ? _tables.GetValueOrDefault(tableId) : null;
    }

    private static long Now() => DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();

    public void RegisterConnection(Guid accountId, string connectionId, Guid roomId)
    {
        lock (_sync)
        {
            _connectionAccounts[connectionId] = (accountId, roomId);
            if (_accountTables.TryGetValue(accountId, out var tableId) &&
                _tables.TryGetValue(tableId, out var table) && table.ContainsPlayerInRoom(accountId, roomId))
                table.Connections.GetOrAdd(accountId, _ => new()).TryAdd(connectionId, 0);
            if (_accountTeamGameTables.TryGetValue(accountId, out var teamGameTableId) &&
                _teamGameTables.TryGetValue(teamGameTableId, out var teamGameTable) &&
                teamGameTable.ContainsPlayerInRoom(accountId, roomId))
                teamGameTable.Connections.GetOrAdd(accountId, _ => new()).TryAdd(connectionId, 0);
            if (_accountRoomPairGameTables.TryGetValue(accountId, out var roomPairGameTableId) &&
                _roomPairGameTables.TryGetValue(roomPairGameTableId, out var roomPairGameTable) &&
                roomPairGameTable.ContainsPlayerInRoom(accountId, roomId))
                roomPairGameTable.Connections.GetOrAdd(accountId, _ => new()).TryAdd(connectionId, 0);
        }
    }

    public bool UnregisterConnection(string connectionId)
    {
        lock (_sync)
        {
            if (!_connectionAccounts.Remove(connectionId, out var connection)) return false;
            foreach (var table in _tables.Values)
                if (table.Connections.TryGetValue(connection.AccountId, out var connections))
                    connections.TryRemove(connectionId, out _);
            foreach (var table in _teamGameTables.Values)
                if (table.Connections.TryGetValue(connection.AccountId, out var connections))
                    connections.TryRemove(connectionId, out _);
            var pairQueueRemoved = false;
            if (!_connectionAccounts.Values.Any(other =>
                    other.AccountId == connection.AccountId && other.RoomId == connection.RoomId))
            {
                foreach (var key in _teamGamePairQueue
                    .Where(item => item.Key.RoomId == connection.RoomId && item.Value.PlayerIds.Contains(connection.AccountId))
                    .Select(item => item.Key).ToArray())
                    pairQueueRemoved |= _teamGamePairQueue.Remove(key);
                foreach (var key in _roomPairGameQueue
                    .Where(item => item.Key.RoomId == connection.RoomId && item.Value.Player.AccountId == connection.AccountId)
                    .Select(item => item.Key).ToArray())
                    pairQueueRemoved |= _roomPairGameQueue.Remove(key);
            }
            foreach (var table in _roomPairGameTables.Values)
                if (table.Connections.TryGetValue(connection.AccountId, out var connections))
                    connections.TryRemove(connectionId, out _);
            return pairQueueRemoved;
        }
    }

    public RoomPairGameTable? JoinRoomPairGameQueue(Guid roomId, string game, RoomPairGamePlayer player,
        RoomPairGamePlayer[]? roomMembers = null, int memoryMatchDurationSeconds = 90)
    {
        if (game is not ("backgammon" or "memory-match"))
            throw new InvalidOperationException("Bu oyun ikili oda eşleşmesinde kullanılamıyor.");
        if (player.AccountId == Guid.Empty || string.IsNullOrWhiteSpace(player.DisplayName))
            throw new InvalidOperationException("Oyuncu bilgileri geçersiz.");
        var members = (roomMembers ?? [player])
            .Where(member => member.AccountId != Guid.Empty && !string.IsNullOrWhiteSpace(member.DisplayName))
            .DistinctBy(member => member.AccountId)
            .ToArray();
        if (!members.Any(member => member.AccountId == player.AccountId))
            members = [player, .. members];
        lock (_sync)
        {
            var now = Now();
            foreach (var expiredQueueKey in _roomPairGameQueue.Where(item => item.Value.ExpiresAt <= now).Select(item => item.Key).ToArray())
                _roomPairGameQueue.Remove(expiredQueueKey);
            if (_accountRoomPairGameTables.TryGetValue(player.AccountId, out var existingTableId))
            {
                var existingTable = _roomPairGameTables.GetValueOrDefault(existingTableId);
                if (existingTable?.Game == game && existingTable.ContainsPlayerInRoom(player.AccountId, roomId))
                    return existingTable;
                throw new InvalidOperationException("Zaten eşleşmiş bir oyundasın.");
            }
            if (_accountTables.ContainsKey(player.AccountId) || _accountTeamGameTables.ContainsKey(player.AccountId))
                throw new InvalidOperationException("Oyuncu zaten eşleşmiş bir oyunda.");
            if (_pairQueue.Values.Any(queue => queue.PlayerIds.Contains(player.AccountId)) ||
                _teamGamePairQueue.Values.Any(queue => queue.PlayerIds.Contains(player.AccountId)))
                throw new InvalidOperationException("Oyuncu başka bir eşleşmeyi bekliyor.");
            if (!_connectionAccounts.Values.Any(connection => connection.AccountId == player.AccountId && connection.RoomId == roomId))
                throw new InvalidOperationException("Oyuncu artık bu odada değil.");

            var key = (roomId, game);
            if (_roomPairGameQueue.TryGetValue(key, out var existingQueue) && existingQueue.Player.AccountId == player.AccountId)
                return null;
            if (_roomPairGameQueue.Values.Any(queue => queue.Player.AccountId == player.AccountId))
                throw new InvalidOperationException("Zaten bir eşleşme bekliyorsun.");
            if (_roomPairGameQueue.Keys.Any(queueKey => queueKey.RoomId == roomId))
                throw new InvalidOperationException("Bu odadan başka bir oyuncu eşleşme bekliyor.");

            var opponent = _roomPairGameQueue.Values
                .Where(queue => queue.Game == game && queue.RoomId != roomId &&
                    queue.ExpiresAt > now &&
                    !_accountRoomPairGameTables.ContainsKey(queue.Player.AccountId) &&
                    !_accountTables.ContainsKey(queue.Player.AccountId) &&
                    !_accountTeamGameTables.ContainsKey(queue.Player.AccountId) &&
                    _connectionAccounts.Values.Any(connection => connection.AccountId == queue.Player.AccountId && connection.RoomId == queue.RoomId))
                .OrderBy(queue => queue.CreatedAt)
                .FirstOrDefault();
            if (opponent is null)
            {
                _roomPairGameQueue[key] = new RoomPairGameQueue(
                    roomId, game, player, now, now + PairLifetimeMilliseconds, members);
                return null;
            }

            _roomPairGameQueue.Remove((opponent.RoomId, game));
            var players = new[] { opponent.Player, player };
            var table = new RoomPairGameTable(Guid.NewGuid(), game, [opponent.RoomId, roomId], players,
                [opponent.RoomMembers, members], now + PairGameRematchDelayMilliseconds, memoryMatchDurationSeconds);
            _roomPairGameTables[table.Id] = table;
            foreach (var participant in players)
                _accountRoomPairGameTables[participant.AccountId] = table.Id;
            foreach (var (connectionId, connection) in _connectionAccounts)
                if (table.ContainsPlayerInRoom(connection.AccountId, connection.RoomId))
                    table.Connections.GetOrAdd(connection.AccountId, _ => new()).TryAdd(connectionId, 0);
            return table;
        }
    }

    public RoomPairGameQueue? GetRoomPairGameQueue(Guid roomId, string game)
    {
        lock (_sync)
        {
            var key = (roomId, game);
            if (!_roomPairGameQueue.TryGetValue(key, out var queue) || queue.ExpiresAt <= Now())
            {
                _roomPairGameQueue.Remove(key);
                return null;
            }
            return queue;
        }
    }

    public IReadOnlyDictionary<string, int> GetRoomPairGameWaitingPlayers()
    {
        lock (_sync)
        {
            var now = Now();
            foreach (var key in _roomPairGameQueue.Where(item => item.Value.ExpiresAt <= now).Select(item => item.Key).ToArray())
                _roomPairGameQueue.Remove(key);
            return new Dictionary<string, int>
            {
                ["backgammon"] = _roomPairGameQueue.Values.Count(queue => queue.Game == "backgammon"),
                ["memory-match"] = _roomPairGameQueue.Values.Count(queue => queue.Game == "memory-match"),
            };
        }
    }

    public bool CancelRoomPairGameQueue(Guid roomId, string game, Guid accountId)
    {
        lock (_sync)
        {
            var key = (roomId, game);
            if (!_roomPairGameQueue.TryGetValue(key, out var queue) || queue.Player.AccountId != accountId)
                return false;
            return _roomPairGameQueue.Remove(key);
        }
    }

    public bool RemoveRoomPairGameQueue(Guid roomId, string game)
    {
        lock (_sync) return _roomPairGameQueue.Remove((roomId, game));
    }

    public RoomPairGameTable? GetRoomPairGameTable(Guid accountId)
    {
        lock (_sync)
            return _accountRoomPairGameTables.TryGetValue(accountId, out var id)
                ? _roomPairGameTables.GetValueOrDefault(id) : null;
    }

    public bool SetRoomPairGameReady(Guid accountId, Guid roomId, string game, bool ready)
    {
        lock (_sync)
        {
            if (!_accountRoomPairGameTables.TryGetValue(accountId, out var tableId) ||
                !_roomPairGameTables.TryGetValue(tableId, out var table) ||
                table.Game != game || !table.ContainsPlayerInRoom(accountId, roomId))
                throw new InvalidOperationException("Aktif eşleşme bulunamadı.");
            return table.SetReady(accountId, ready);
        }
    }

    public RoomPairGameTable? GetRoomPairGameTable(Guid roomId, string game)
    {
        lock (_sync)
            return _roomPairGameTables.Values.FirstOrDefault(table =>
                table.Game == game && table.RoomIds.Contains(roomId));
    }

    public IReadOnlyList<RoomPairGameView> GetRoomPairGameTables()
    {
        RoomPairGameTable[] tables;
        lock (_sync) tables = _roomPairGameTables.Values.ToArray();
        return tables.Select(table => table.View()).ToArray();
    }

    public Okey101TablePeer[] GetRoomPairGameTablePeers(Guid accountId)
    {
        lock (_sync)
        {
            if (!_accountRoomPairGameTables.TryGetValue(accountId, out var tableId) ||
                !_roomPairGameTables.TryGetValue(tableId, out var table)) return [];
            return table.Connections
                .Where(item => item.Key != accountId)
                .SelectMany(item => item.Value.Keys.Select(connectionId => new Okey101TablePeer(item.Key, connectionId)))
                .ToArray();
        }
    }

    public bool IsRoomPairGameTablePeer(Guid senderAccountId, string targetConnectionId)
    {
        lock (_sync)
        {
            if (!_accountRoomPairGameTables.TryGetValue(senderAccountId, out var tableId) ||
                !_roomPairGameTables.TryGetValue(tableId, out var table)) return false;
            return table.Connections.Any(item => item.Value.ContainsKey(targetConnectionId));
        }
    }

    public bool RemoveRoomPairGameTable(Guid tableId)
    {
        lock (_sync)
        {
            if (!_roomPairGameTables.Remove(tableId, out var table)) return false;
            foreach (var player in table.Players) _accountRoomPairGameTables.Remove(player.AccountId);
            return true;
        }
    }

    public string[] GetTablePeerConnectionIds(Guid accountId)
        => GetTablePeers(accountId).Select(peer => peer.ConnectionId).ToArray();

    public Okey101TablePeer[] GetTablePeers(Guid accountId)
    {
        lock (_sync)
        {
            if (!_accountTables.TryGetValue(accountId, out var tableId) ||
                !_tables.TryGetValue(tableId, out var table)) return [];
            return table.Connections
                .Where(item => item.Key != accountId)
                .SelectMany(item => item.Value.Keys.Select(connectionId => new Okey101TablePeer(item.Key, connectionId)))
                .ToArray();
        }
    }

    public bool IsTablePeer(Guid senderAccountId, string targetConnectionId)
    {
        lock (_sync)
        {
            if (!_accountTables.TryGetValue(senderAccountId, out var tableId) ||
                !_tables.TryGetValue(tableId, out var table)) return false;
            return table.Connections.Any(item => item.Value.ContainsKey(targetConnectionId));
        }
    }

    public bool RemoveTable(Guid tableId)
    {
        lock (_sync)
        {
            if (!_tables.Remove(tableId, out var table)) return false;
            foreach (var playerId in table.PlayerIds) _accountTables.Remove(playerId);
            return true;
        }
    }

    public TeamGamePairQueue? SetTeamGamePairConsent(Guid roomId, string game, Guid[] playerIds, Guid accountId,
        bool consent, RoomPairGamePlayer[]? roomMembers = null)
    {
        if (!PrivateTeamGame.IsKnown(game)) throw new InvalidOperationException("Bilinmeyen takım oyunu.");
        lock (_sync)
        {
            var key = (roomId, game);
            _teamGamePairQueue.TryGetValue(key, out var existing);
            if (consent && playerIds.Any(id => _accountTables.ContainsKey(id) || _accountTeamGameTables.ContainsKey(id) ||
                    _accountRoomPairGameTables.ContainsKey(id) ||
                    _pairQueue.Values.Any(queue => queue.PlayerIds.Contains(id)) ||
                    _roomPairGameQueue.Values.Any(queue => queue.Player.AccountId == id)))
                throw new InvalidOperationException("Oyunculardan biri zaten eşleşmiş bir oyunda.");
            if (consent && _teamGamePairQueue.Any(item => item.Key != key && item.Value.PlayerIds.Intersect(playerIds).Any()))
                throw new InvalidOperationException("Oyunculardan biri başka bir takım oyunu eşleşmesi bekliyor.");
            if (existing is not null && existing.ExpiresAt > Now())
            {
                if (!consent) { _teamGamePairQueue.Remove(key); return null; }
                if (!existing.PlayerIds.Contains(accountId))
                    throw new InvalidOperationException("Bu ikili odanın oyuncusu değilsin.");
                if (!existing.PlayerIds.ToHashSet().SetEquals(playerIds))
                    throw new InvalidOperationException("Odadaki oyuncular değişti; eşleşmeyi iptal edip yeniden onaylayın.");
                existing = existing with { ConsentedPlayerIds = existing.ConsentedPlayerIds.Append(accountId).Distinct().ToArray() };
                _teamGamePairQueue[key] = existing;
                return existing;
            }
            if (!consent) return null;
            if (playerIds.Length != 2 || playerIds.Any(id => id == Guid.Empty) ||
                playerIds.Distinct().Count() != 2 || !playerIds.Contains(accountId))
                throw new InvalidOperationException("İkili oda eşleşmesi için iki oyuncu gerekir.");
            existing = new TeamGamePairQueue(roomId, game, playerIds, [accountId], Now(), Now() + PairLifetimeMilliseconds,
                roomMembers);
            _teamGamePairQueue[key] = existing;
            return existing;
        }
    }

    public TeamGamePairQueue? GetTeamGamePairQueue(Guid roomId, string game)
    {
        lock (_sync)
        {
            var key = (roomId, game);
            if (!_teamGamePairQueue.TryGetValue(key, out var queue) || queue.ExpiresAt <= Now())
            { _teamGamePairQueue.Remove(key); return null; }
            return queue;
        }
    }

    public bool RemoveTeamGamePairConsent(Guid roomId, Guid accountId)
    {
        lock (_sync)
        {
            var keys = _teamGamePairQueue.Where(item => item.Key.RoomId == roomId && item.Value.PlayerIds.Contains(accountId))
                .Select(item => item.Key).ToArray();
            foreach (var key in keys) _teamGamePairQueue.Remove(key);
            return keys.Length > 0;
        }
    }

    public bool RemoveTeamGamePairQueue(Guid roomId, string game)
    {
        lock (_sync) return _teamGamePairQueue.Remove((roomId, game));
    }

    public TeamGameTable? ConsumeOpposingTeamGamePair(Guid roomId, string game)
    {
        lock (_sync)
        {
            var key = (roomId, game);
            if (!_teamGamePairQueue.TryGetValue(key, out var first) || first.ConsentedPlayerIds.Length != 2 ||
                first.ExpiresAt <= Now()) return null;
            var secondEntry = _teamGamePairQueue.FirstOrDefault(entry =>
                entry.Key.Game == game && entry.Key.RoomId != roomId &&
                entry.Value.ConsentedPlayerIds.Length == 2 && entry.Value.ExpiresAt > Now() &&
                entry.Value.PlayerIds.All(id => !_accountTables.ContainsKey(id) && !_accountTeamGameTables.ContainsKey(id) &&
                    !_accountRoomPairGameTables.ContainsKey(id)) &&
                !entry.Value.PlayerIds.Intersect(first.PlayerIds).Any() &&
                entry.Value.PlayerIds.All(id => _connectionAccounts.Values.Any(connection =>
                    connection.AccountId == id && connection.RoomId == entry.Key.RoomId)));
            if (secondEntry.Value is null ||
                first.PlayerIds.Any(id => _accountTables.ContainsKey(id) || _accountTeamGameTables.ContainsKey(id) ||
                    _accountRoomPairGameTables.ContainsKey(id)) ||
                !first.PlayerIds.All(id => _connectionAccounts.Values.Any(connection => connection.AccountId == id && connection.RoomId == roomId)))
                return null;
            _teamGamePairQueue.Remove(key);
            _teamGamePairQueue.Remove(secondEntry.Key);
            var second = secondEntry.Value;
            var players = new[] { first.PlayerIds[0], second.PlayerIds[0], first.PlayerIds[1], second.PlayerIds[1] };
            var firstRoomMembers = first.RoomMembers ??
                first.PlayerIds.Select(id => new RoomPairGamePlayer(id, id.ToString("N"), null)).ToArray();
            var secondRoomMembers = second.RoomMembers ??
                second.PlayerIds.Select(id => new RoomPairGamePlayer(id, id.ToString("N"), null)).ToArray();
            var tablePlayers = players.Select((id, index) => index switch
            {
                0 => firstRoomMembers.FirstOrDefault(member => member.AccountId == id)
                    ?? new RoomPairGamePlayer(id, id.ToString("N"), null),
                1 => secondRoomMembers.FirstOrDefault(member => member.AccountId == id)
                    ?? new RoomPairGamePlayer(id, id.ToString("N"), null),
                2 => firstRoomMembers.FirstOrDefault(member => member.AccountId == id)
                    ?? new RoomPairGamePlayer(id, id.ToString("N"), null),
                _ => secondRoomMembers.FirstOrDefault(member => member.AccountId == id)
                    ?? new RoomPairGamePlayer(id, id.ToString("N"), null),
            }).ToArray();
            var table = new TeamGameTable(Guid.NewGuid(), game,
                [roomId, second.RoomId, roomId, second.RoomId],
                tablePlayers,
                [firstRoomMembers, secondRoomMembers],
                Now() + TeamGameRematchDelayMilliseconds,
                PrivateTeamGame.Create(game, players));
            _teamGameTables[table.Id] = table;
            foreach (var id in players) _accountTeamGameTables[id] = table.Id;
            foreach (var (connectionId, connection) in _connectionAccounts)
                if (table.ContainsPlayerInRoom(connection.AccountId, connection.RoomId))
                    table.Connections.GetOrAdd(connection.AccountId, _ => new()).TryAdd(connectionId, 0);
            return table;
        }
    }

    public TeamGameTable? GetTeamGameTable(Guid accountId)
    {
        lock (_sync)
            return _accountTeamGameTables.TryGetValue(accountId, out var id) ? _teamGameTables.GetValueOrDefault(id) : null;
    }

    public bool SetTeamGameTableReady(Guid accountId, Guid roomId, string game, bool ready)
    {
        lock (_sync)
        {
            if (!_accountTeamGameTables.TryGetValue(accountId, out var tableId) ||
                !_teamGameTables.TryGetValue(tableId, out var table) ||
                table.Game != game || !table.ContainsPlayerInRoom(accountId, roomId))
                throw new InvalidOperationException("Aktif takım oyunu eşleşmesi bulunamadı.");
            return table.SetReady(accountId, ready);
        }
    }

    public bool RemoveTeamGameTable(Guid tableId)
    {
        lock (_sync)
        {
            if (!_teamGameTables.Remove(tableId, out var table)) return false;
            foreach (var id in table.PlayerIds) _accountTeamGameTables.Remove(id);
            return true;
        }
    }

    public TeamGameTablePeer[] GetTeamGameTablePeers(Guid accountId)
    {
        lock (_sync)
        {
            if (!_accountTeamGameTables.TryGetValue(accountId, out var tableId) ||
                !_teamGameTables.TryGetValue(tableId, out var table)) return [];
            return table.Connections
                .Where(item => item.Key != accountId)
                .SelectMany(item => item.Value.Keys.Select(connectionId => new TeamGameTablePeer(item.Key, connectionId)))
                .ToArray();
        }
    }

    public bool IsTeamGameTablePeer(Guid senderAccountId, string targetConnectionId)
    {
        lock (_sync)
        {
            if (!_accountTeamGameTables.TryGetValue(senderAccountId, out var tableId) ||
                !_teamGameTables.TryGetValue(tableId, out var table)) return false;
            return table.Connections.Any(item => item.Value.ContainsKey(targetConnectionId));
        }
    }
}

public sealed record TeamGameTablePeer(Guid AccountId, string ConnectionId);
