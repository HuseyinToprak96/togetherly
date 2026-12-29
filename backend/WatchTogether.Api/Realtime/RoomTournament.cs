namespace WatchTogether.Api.Realtime;

public sealed record TournamentPlayer(Guid AccountId, string DisplayName, string? AvatarId);
public sealed record TournamentMatchView(Guid? Id, TournamentPlayer First, TournamentPlayer? Second,
    int[] Wins, Guid? Winner, bool Finished);
public sealed record TournamentRoundView(int Number, string Phase, TournamentMatchView[] Matches);
public sealed record TournamentView(string Game, string Mode, TournamentPlayer[] Players,
    TournamentRoundView[] Rounds, IReadOnlyDictionary<Guid, int> Points, Guid[] Forfeited,
    bool Started, bool Finished, Guid? Champion, long? NextRoundAt, Guid? WatchingMatch,
    BackgammonSnapshot? Backgammon, MemoryMatchSnapshot? MemoryMatch,
    TournamentMatchView[]? PreparedMatches = null);
public sealed record TournamentMatchCheckpoint(Guid Id, TournamentPlayer[] Players, int[] Wins,
    Guid? Winner, bool Finished, BackgammonSnapshot? Backgammon, MemoryMatchCheckpoint? MemoryMatch);
public sealed record TournamentSlotCheckpoint(TournamentPlayer First, TournamentPlayer? Second, TournamentMatchCheckpoint? Match);
public sealed record TournamentRoundCheckpoint(int Number, string Phase, TournamentSlotCheckpoint[] Slots);
public sealed record TournamentCheckpoint(string Game, string Mode, int MemoryDuration,
    TournamentPlayer[] Players, TournamentRoundCheckpoint[] Rounds, Dictionary<Guid, int> Points,
    Guid[] Forfeited, Dictionary<Guid, long> DisconnectedAt, TournamentPlayer?[][] LeagueRounds,
    int LeagueRound, bool Started, bool Finished, Guid? Champion, long? NextRoundAt,
    TournamentPlayer[]? PreparedPlayers = null);

public sealed class TournamentMatch(TournamentPlayer first, TournamentPlayer second, string game, int memoryDuration)
{
    public Guid Id { get; private set; } = Guid.NewGuid();
    public TournamentPlayer[] Players { get; } = [first, second];
    public int[] Wins { get; } = [0, 0];
    public Guid? Winner { get; private set; }
    public bool Finished { get; private set; }
    public Backgammon? Backgammon { get; private set; } = game == "backgammon"
        ? new Backgammon(first.AccountId, second.AccountId, () => Random.Shared.Next(1, 7)) : null;
    public MemoryMatch? MemoryMatch { get; private set; } = game == "memory-match"
        ? NewMemoryMatch(first, second, memoryDuration) : null;

    private static MemoryMatch NewMemoryMatch(TournamentPlayer first, TournamentPlayer second, int duration)
    {
        var game = new MemoryMatch(first.AccountId, second.AccountId, Random.Shared.Next);
        game.StartRound(duration);
        return game;
    }

    public void CompleteGame(int? winner, int memoryDuration)
    {
        if (Finished) throw new InvalidOperationException("Maç zaten tamamlandı.");
        if (Backgammon is not null)
        {
            if (winner is null) throw new InvalidOperationException("Tavla kazananı gerekli.");
            Winner = Players[winner.Value].AccountId;
            Finished = true;
            return;
        }
        if (winner is { } index) Wins[index]++;
        if (Wins.Max() >= 2)
        {
            Winner = Players[Array.IndexOf(Wins, Wins.Max())].AccountId;
            Finished = true;
        }
        else MemoryMatch = NewMemoryMatch(Players[0], Players[1], memoryDuration);
    }

    public void Forfeit(IReadOnlySet<Guid> absent)
    {
        if (Finished) return;
        var remaining = Players.Where(player => !absent.Contains(player.AccountId)).ToArray();
        if (remaining.Length == 2) return;
        Winner = remaining.Length == 1 ? remaining[0].AccountId : null;
        Finished = true;
    }

    public TournamentMatchCheckpoint Checkpoint() => new(Id, Players.ToArray(), Wins.ToArray(),
        Winner, Finished, Backgammon?.Snapshot(), MemoryMatch?.Checkpoint());

    public static TournamentMatch Restore(TournamentMatchCheckpoint saved, string game, int duration)
    {
        if (saved.Id == Guid.Empty || saved.Players is not { Length: 2 } ||
            saved.Players[0] is null || saved.Players[1] is null ||
            saved.Players[0].AccountId == Guid.Empty || saved.Players[1].AccountId == Guid.Empty ||
            saved.Players[0].AccountId == saved.Players[1].AccountId ||
            saved.Wins is not { Length: 2 } || saved.Wins.Any(value => value < 0 || value > 2) ||
            saved.Winner is { } winner && (!saved.Finished || saved.Players.All(player => player.AccountId != winner)) ||
            (game == "backgammon" ? saved.Backgammon is null || saved.MemoryMatch is not null ||
                saved.Backgammon.Players is null ||
                !saved.Backgammon.Players.SequenceEqual(saved.Players.Select(player => player.AccountId)) :
                saved.MemoryMatch is null || saved.Backgammon is not null ||
                saved.MemoryMatch.Players is null ||
                !saved.MemoryMatch.Players.SequenceEqual(saved.Players.Select(player => player.AccountId))))
            throw new InvalidDataException("Kaydedilmiş turnuva maçı geçersiz.");
        var match = new TournamentMatch(saved.Players[0], saved.Players[1], game, duration)
        {
            Id = saved.Id, Winner = saved.Winner, Finished = saved.Finished,
            Backgammon = saved.Backgammon is null ? null : Backgammon.Restore(saved.Backgammon),
            MemoryMatch = saved.MemoryMatch is null ? null : MemoryMatch.Restore(saved.MemoryMatch),
        };
        Array.Copy(saved.Wins, match.Wins, 2);
        return match;
    }
}

public sealed record TournamentSlot(TournamentPlayer First, TournamentPlayer? Second, TournamentMatch? Match)
{
    public bool Finished => Match?.Finished ?? true;
    public Guid? Winner => Match is null ? First.AccountId : Match.Winner;
}

public sealed class TournamentRound(int number, string phase, IReadOnlyList<TournamentSlot> slots)
{
    public int Number { get; } = number;
    public string Phase { get; } = phase;
    public IReadOnlyList<TournamentSlot> Slots { get; } = slots;
    public bool Finished => Slots.All(slot => slot.Finished);
}

public sealed class RoomTournament(string game, string mode, int memoryDuration)
{
    private readonly List<TournamentPlayer> _players = [];
    private readonly List<TournamentRound> _rounds = [];
    private readonly Dictionary<Guid, int> _points = [];
    private readonly HashSet<Guid> _forfeited = [];
    private readonly Dictionary<Guid, long> _disconnectedAt = [];
    private readonly Dictionary<Guid, long> _mismatchEndsAt = [];
    private readonly List<TournamentPlayer?[]> _leagueRounds = [];
    private TournamentPlayer[]? _preparedPlayers;
    private int _leagueRound;

    public string Game { get; } = game is "backgammon" or "memory-match"
        ? game : throw new ArgumentOutOfRangeException(nameof(game));
    public string Mode { get; } = mode is "league" or "elimination"
        ? mode : throw new ArgumentOutOfRangeException(nameof(mode));
    public IReadOnlyList<TournamentPlayer> Players => _players;
    public IReadOnlyList<TournamentRound> Rounds => _rounds;
    public IReadOnlyDictionary<Guid, int> Points => _points;
    public IReadOnlySet<Guid> Forfeited => _forfeited;
    public bool Started { get; private set; }
    public bool HasPreparedMatches => _preparedPlayers is not null;
    public bool Finished { get; private set; }
    public Guid? Champion { get; private set; }
    public long? NextRoundAt { get; private set; }
    public TournamentRound? CurrentRound => _rounds.LastOrDefault();

    public TournamentCheckpoint Checkpoint() => new(Game, Mode, memoryDuration, _players.ToArray(),
        _rounds.Select(round => new TournamentRoundCheckpoint(round.Number, round.Phase,
            round.Slots.Select(slot => new TournamentSlotCheckpoint(slot.First, slot.Second, slot.Match?.Checkpoint())).ToArray())).ToArray(),
        new(_points), _forfeited.ToArray(), new(_disconnectedAt), _leagueRounds.ToArray(), _leagueRound,
        Started, Finished, Champion, NextRoundAt, _preparedPlayers);

    public static RoomTournament Restore(TournamentCheckpoint saved)
    {
        if (saved.Game is not ("backgammon" or "memory-match") || saved.Mode is not ("league" or "elimination") ||
            !MemoryMatchSettingsService.IsValid(new MemoryMatchSettings(saved.MemoryDuration)) ||
            saved.Players is null || saved.Players.Length > 16 ||
            saved.Players.Any(player => player is null || player.AccountId == Guid.Empty) ||
            saved.Players.Select(player => player.AccountId).Distinct().Count() != saved.Players.Length ||
            saved.Rounds is null || saved.Points is null || saved.Forfeited is null ||
            saved.DisconnectedAt is null || saved.LeagueRounds is null || saved.LeagueRound < 0 ||
            saved.LeagueRound > saved.LeagueRounds.Length)
            throw new InvalidDataException("Kaydedilmiş turnuva geçersiz.");
        var result = new RoomTournament(saved.Game, saved.Mode, saved.MemoryDuration)
        {
            _leagueRound = saved.LeagueRound, Started = saved.Started, Finished = saved.Finished,
            Champion = saved.Champion, NextRoundAt = saved.NextRoundAt,
        };
        result._players.AddRange(saved.Players);
        var playerIds = saved.Players.Select(player => player.AccountId).ToHashSet();
        if (saved.PreparedPlayers is { } prepared &&
            (saved.Started || prepared.Length != saved.Players.Length ||
             prepared.Any(player => player is null || !playerIds.Contains(player.AccountId)) ||
             prepared.Select(player => player.AccountId).Distinct().Count() != prepared.Length))
            throw new InvalidDataException("Kaydedilmiş turnuva eşleşmeleri geçersiz.");
        result._preparedPlayers = saved.PreparedPlayers?.Select(player =>
            saved.Players.Single(existing => existing.AccountId == player.AccountId)).ToArray();
        if (saved.Points.Keys.Any(id => !playerIds.Contains(id)) ||
            saved.Forfeited.Any(id => !playerIds.Contains(id)) ||
            saved.DisconnectedAt.Keys.Any(id => !playerIds.Contains(id)) ||
            saved.LeagueRounds.Any(round => round is null || round.Length < 2 || round.Length % 2 != 0 ||
                round.Count(player => player is null) > 1 ||
                round.Any(player => player is not null && !playerIds.Contains(player.AccountId))))
            throw new InvalidDataException("Kaydedilmiş turnuva oyuncuları geçersiz.");
        var matchIds = new HashSet<Guid>();
        foreach (var round in saved.Rounds)
        {
            if (round is null || round.Slots is null || round.Slots.Any(slot =>
                slot is null || slot.First is null || !playerIds.Contains(slot.First.AccountId) ||
                (slot.Second is null) != (slot.Match is null) ||
                slot.Second is not null && !playerIds.Contains(slot.Second.AccountId) ||
                slot.Match is not null && (!matchIds.Add(slot.Match.Id) ||
                    slot.Match.Players is not { Length: 2 } ||
                    slot.Match.Players[0] is null || slot.Match.Players[1] is null ||
                    slot.Match.Players[0].AccountId != slot.First.AccountId ||
                    slot.Match.Players[1].AccountId != slot.Second!.AccountId)))
                throw new InvalidDataException("Kaydedilmiş turnuva eşleşmeleri geçersiz.");
            result._rounds.Add(new TournamentRound(round.Number, round.Phase, round.Slots.Select(slot =>
                new TournamentSlot(slot.First, slot.Second, slot.Match is null ? null :
                    TournamentMatch.Restore(slot.Match, saved.Game, saved.MemoryDuration))).ToArray()));
        }
        foreach (var (id, points) in saved.Points) result._points[id] = points;
        result._forfeited.UnionWith(saved.Forfeited);
        foreach (var (id, since) in saved.DisconnectedAt) result._disconnectedAt[id] = since;
        result._leagueRounds.AddRange(saved.LeagueRounds);
        return result;
    }

    public void Join(TournamentPlayer player)
    {
        if (Started) throw new InvalidOperationException("Turnuva başladı.");
        if (player.AccountId == Guid.Empty) throw new InvalidOperationException("Üye hesabı gerekli.");
        if (_players.Any(existing => existing.AccountId == player.AccountId)) return;
        if (_players.Count >= 16) throw new InvalidOperationException("Turnuva kontenjanı dolu.");
        _players.Add(player);
        _preparedPlayers = null;
    }

    public void Leave(Guid accountId)
    {
        if (Started) throw new InvalidOperationException("Başlayan turnuvadan ayrılamazsın.");
        if (_players.RemoveAll(player => player.AccountId == accountId) != 0) _preparedPlayers = null;
    }

    public void Prepare()
    {
        if (Started) throw new InvalidOperationException("Turnuva zaten başladı.");
        if (_players.Count is < 3 or > 16) throw new InvalidOperationException("Turnuva için 3-16 oyuncu gerekli.");
        _preparedPlayers = _players.ToArray();
        Random.Shared.Shuffle(_preparedPlayers);
    }

    public void Start(long now)
    {
        if (Started) throw new InvalidOperationException("Turnuva zaten başladı.");
        if (_players.Count is < 3 or > 16) throw new InvalidOperationException("Turnuva için 3-16 oyuncu gerekli.");
        if (_preparedPlayers is null) Prepare();
        var shuffled = _preparedPlayers!;
        _preparedPlayers = null;
        Started = true;
        foreach (var player in shuffled) _points[player.AccountId] = 0;
        if (Mode == "league")
        {
            PrepareLeague(shuffled);
            AddLeagueRound(now);
        }
        else AddEliminationRound(shuffled, "elimination", now);
    }

    private void PrepareLeague(TournamentPlayer[] players)
    {
        var rotation = players.Cast<TournamentPlayer?>().ToList();
        if (rotation.Count % 2 != 0) rotation.Add(null);
        for (var round = 0; round < rotation.Count - 1; round++)
        {
            var pairings = new TournamentPlayer?[rotation.Count];
            for (var i = 0; i < rotation.Count / 2; i++)
            {
                pairings[i * 2] = rotation[i];
                pairings[i * 2 + 1] = rotation[rotation.Count - 1 - i];
            }
            _leagueRounds.Add(pairings);
            var last = rotation[^1];
            rotation.RemoveAt(rotation.Count - 1);
            rotation.Insert(1, last);
        }
    }

    private void AddLeagueRound(long now)
    {
        var pairs = _leagueRounds[_leagueRound++];
        var slots = new List<TournamentSlot>();
        for (var index = 0; index < pairs.Length; index += 2)
        {
            var first = pairs[index] ?? pairs[index + 1]!;
            var second = pairs[index] is null ? null : pairs[index + 1];
            slots.Add(CreateSlot(first, second));
        }
        AddRound("league", slots, now);
    }

    private void AddEliminationRound(IReadOnlyList<TournamentPlayer> players, string phase, long now)
    {
        if (players.Count <= 1)
        {
            Champion = players.FirstOrDefault()?.AccountId;
            Finished = true;
            NextRoundAt = null;
            return;
        }
        var bracketSize = 1;
        while (bracketSize < players.Count) bracketSize *= 2;
        var byes = bracketSize - players.Count;
        var slots = new List<TournamentSlot>();
        for (var index = 0; index < byes; index++) slots.Add(CreateSlot(players[index], null));
        for (var index = byes; index < players.Count; index += 2)
            slots.Add(CreateSlot(players[index], players[index + 1]));
        AddRound(phase, slots, now);
    }

    private TournamentSlot CreateSlot(TournamentPlayer first, TournamentPlayer? second)
    {
        if (second is null) return new TournamentSlot(first, null, null);
        var match = new TournamentMatch(first, second, Game, memoryDuration);
        match.Forfeit(_forfeited);
        return new TournamentSlot(first, second, match);
    }

    private void AddRound(string phase, IReadOnlyList<TournamentSlot> slots, long now)
    {
        _rounds.Add(new TournamentRound(_rounds.Count + 1, phase, slots));
        UpdateRoundCompletion(now);
    }

    public TournamentMatch GetMatch(Guid matchId) =>
        CurrentRound?.Slots.Select(slot => slot.Match).FirstOrDefault(match => match?.Id == matchId)
        ?? throw new InvalidOperationException("Bu maç artık oynanmıyor.");

    public bool CanWatch(Guid? accountId, Guid matchId)
    {
        var round = CurrentRound;
        if (round is null || !round.Slots.Any(slot => slot.Match?.Id == matchId)) return false;
        var active = round.Slots.Select(slot => slot.Match).FirstOrDefault(match =>
            match is { Finished: false } && match.Players.Any(player => player.AccountId == accountId));
        return active is null || active.Id == matchId;
    }

    public TournamentView ViewFor(Guid? accountId, Guid? requestedMatch)
    {
        var active = CurrentRound?.Slots.Select(slot => slot.Match).FirstOrDefault(match =>
            match is { Finished: false } && match.Players.Any(player => player.AccountId == accountId));
        var selected = active ?? (requestedMatch is { } id && CanWatch(accountId, id)
            ? CurrentRound?.Slots.Select(slot => slot.Match).FirstOrDefault(match => match?.Id == id)
            : null);
        return new TournamentView(Game, Mode, _players.ToArray(),
            _rounds.Select(round => new TournamentRoundView(round.Number, round.Phase,
                round.Slots.Select(slot => new TournamentMatchView(slot.Match?.Id, slot.First, slot.Second,
                    slot.Match?.Wins.ToArray() ?? [], slot.Winner, slot.Finished)).ToArray())).ToArray(),
            new Dictionary<Guid, int>(_points), _forfeited.ToArray(), Started, Finished, Champion, NextRoundAt,
            selected?.Id, selected?.Backgammon?.Snapshot(), selected?.MemoryMatch?.Snapshot(), PreparedMatches());
    }

    private TournamentMatchView[]? PreparedMatches()
    {
        if (_preparedPlayers is not { } players) return null;
        var pairs = new List<(TournamentPlayer first, TournamentPlayer? second)>();
        if (Mode == "league")
        {
            var rotation = players.Cast<TournamentPlayer?>().ToList();
            if (rotation.Count % 2 != 0) rotation.Add(null);
            for (var i = 0; i < rotation.Count / 2; i++)
                pairs.Add((rotation[i] ?? rotation[rotation.Count - 1 - i]!,
                    rotation[i] is null ? null : rotation[rotation.Count - 1 - i]));
        }
        else
        {
            var size = 1;
            while (size < players.Length) size *= 2;
            var byes = size - players.Length;
            for (var i = 0; i < byes; i++) pairs.Add((players[i], null));
            for (var i = byes; i < players.Length; i += 2) pairs.Add((players[i], players[i + 1]));
        }
        return pairs.Select(pair => new TournamentMatchView(null, pair.first, pair.second, [], null, false)).ToArray();
    }

    public void CompleteGame(Guid matchId, int? winner, long now)
    {
        var match = GetMatch(matchId);
        match.CompleteGame(winner, memoryDuration);
        UpdateRoundCompletion(now);
    }

    public void Forfeit(Guid accountId, long now)
    {
        Forfeit([accountId], now);
    }

    private void Forfeit(IEnumerable<Guid> accountIds, long now)
    {
        if (!Started || Finished) return;
        foreach (var accountId in accountIds)
            if (_players.Any(player => player.AccountId == accountId)) _forfeited.Add(accountId);
        foreach (var match in CurrentRound?.Slots.Select(slot => slot.Match).OfType<TournamentMatch>() ?? [])
            match.Forfeit(_forfeited);
        UpdateRoundCompletion(now);
    }

    public void MarkMismatch(Guid matchId, long now) => _mismatchEndsAt[matchId] = now + 1500;

    public bool Tick(long now, IReadOnlySet<Guid> present)
    {
        if (!Started)
        {
            var removed = _players.RemoveAll(player => !present.Contains(player.AccountId)) != 0;
            if (removed) _preparedPlayers = null;
            return removed;
        }
        if (Finished) return false;
        var changed = false;
        var expired = new List<Guid>();
        foreach (var player in _players.Where(player => !_forfeited.Contains(player.AccountId)))
        {
            if (present.Contains(player.AccountId))
            {
                if (_disconnectedAt.Remove(player.AccountId)) changed = true;
            }
            else if (_disconnectedAt.TryGetValue(player.AccountId, out var since))
            {
                if (now - since >= 60_000) expired.Add(player.AccountId);
            }
            else
            {
                _disconnectedAt[player.AccountId] = now;
                changed = true;
            }
        }
        if (expired.Count != 0)
        {
            Forfeit(expired, now);
            changed = true;
        }
        foreach (var match in CurrentRound?.Slots.Select(slot => slot.Match).OfType<TournamentMatch>() ?? [])
        {
            if (match.Finished || match.MemoryMatch is not { } game) continue;
            if (_mismatchEndsAt.TryGetValue(match.Id, out var mismatchAt) && now >= mismatchAt)
            {
                _mismatchEndsAt.Remove(match.Id);
                if (game.Snapshot().Waiting) game.HideMismatch();
                changed = true;
            }
            if (game.ExpireRound(now)) changed = true;
            else if (game.AutoFlip(now, Random.Shared.Next, out var mismatch))
            {
                if (mismatch) MarkMismatch(match.Id, now);
                changed = true;
            }
            var snapshot = game.Snapshot();
            if (snapshot.Finished)
            {
                CompleteGame(match.Id, snapshot.Winner, now);
                _mismatchEndsAt.Remove(match.Id);
                changed = true;
            }
        }
        return Advance(now) || changed;
    }

    private void UpdateRoundCompletion(long now)
    {
        if (CurrentRound?.Finished == true && NextRoundAt is null) NextRoundAt = now + 3000;
    }

    public bool Advance(long now)
    {
        if (Finished || NextRoundAt is not { } next || now < next || CurrentRound is not { Finished: true } round)
            return false;
        NextRoundAt = null;
        if (round.Phase == "league")
        {
            foreach (var slot in round.Slots.Where(slot => slot.Match is not null && slot.Winner is not null))
                _points[slot.Winner!.Value]++;
            if (_leagueRound < _leagueRounds.Count) AddLeagueRound(now);
            else
            {
                var eligible = _players.Where(player => !_forfeited.Contains(player.AccountId)).ToArray();
                var best = eligible.Length == 0 ? [] : eligible.Where(player => _points[player.AccountId] == eligible.Max(p => _points[p.AccountId])).ToArray();
                Random.Shared.Shuffle(best);
                AddEliminationRound(best, "playoff", now);
            }
        }
        else
        {
            var winners = round.Slots.Select(slot => slot.Winner)
                .Where(id => id is not null && !_forfeited.Contains(id.Value))
                .Select(id => _players.Single(player => player.AccountId == id)).ToArray();
            AddEliminationRound(winners, round.Phase, now);
        }
        return true;
    }
}
