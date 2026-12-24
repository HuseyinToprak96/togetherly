using System.Security.Cryptography;

namespace WatchTogether.Api.Realtime;

public sealed record Okey101MoveTile(int TileId, Okey101Color Color, int Number);
public sealed record Okey101PlayerView(Guid AccountId, int TileCount, bool Opened);
public sealed record Okey101MeldView(Guid Owner, bool IsPair, Okey101Placement[] Tiles);
public sealed record Okey101DiscardView(Guid Owner, Okey101Tile Tile);
public sealed record Okey101RoundView(
    Okey101Tile Indicator,
    Okey101PlayerView[] Players,
    Okey101Tile[] MyTiles,
    Okey101MeldView[] Melds,
    Okey101Tile? LastDiscard,
    Okey101DiscardView[] DiscardHistory,
    int StockCount,
    Guid Turn,
    bool MustDraw,
    bool Finished,
    Guid? Winner,
    bool StockExhausted,
    int[]? PlayerScores,
    int[]? TeamScores,
    int OpeningPoints,
    int OpeningPairs);

public sealed record Okey101Ruleset(
    int OpeningPoints = 101,
    int OpeningPairs = 5,
    bool AllowPairOpening = true,
    int UnopenedPenalty = 202,
    int WinnerBonus = 101,
    int Rounds = 5);

// Each round is accessed under its own lock; only Snapshot exposes state to a player.
public sealed class Okey101Round
{
    private readonly object _sync = new();
    private readonly Guid[] _players;
    private readonly List<Okey101Tile>[] _hands = [[], [], [], []];
    private readonly List<Okey101Tile> _stock;
    private readonly List<Okey101Tile> _discards = [];
    private readonly List<Okey101DiscardView> _discardHistory = [];
    private readonly List<(Guid Owner, bool IsPair, Okey101Placement[] Tiles)> _melds = [];
    private readonly bool[] _opened = new bool[4];
    private readonly bool[] _openedAsPairs = new bool[4];
    private readonly Okey101Ruleset _rules;
    private int _turn;
    private bool _mustDraw;
    private int? _takenDiscard;
    private bool _finished;
    private bool _stockExhausted;
    private Guid? _winner;

    public Okey101Tile Indicator { get; }

    public Okey101Round(IReadOnlyList<Guid> players, int firstPlayer)
        : this(players, firstPlayer, RandomNumberGenerator.GetInt32, new()) { }

    internal Okey101Round(IReadOnlyList<Guid> players, int firstPlayer, Func<int, int> nextRandom, Okey101Ruleset? rules = null)
    {
        if (players.Count != 4 || players.Any(player => player == Guid.Empty) || players.Distinct().Count() != 4)
            throw new ArgumentException("Oyun için dört farklı hesap gerekir.", nameof(players));
        if (firstPlayer is < 0 or >= 4) throw new ArgumentOutOfRangeException(nameof(firstPlayer));
        ArgumentNullException.ThrowIfNull(nextRandom);
        _players = players.ToArray();
        _turn = firstPlayer;
        _rules = rules ?? new();

        var physical = new List<(int Id, Okey101Color Color, int Number, bool IsFalse)>();
        foreach (var color in Enum.GetValues<Okey101Color>())
            for (var number = 1; number <= 13; number++)
                for (var copy = 0; copy < 2; copy++)
                    physical.Add((physical.Count, color, number, false));
        physical.Add((physical.Count, Okey101Color.Red, 1, true));
        physical.Add((physical.Count, Okey101Color.Red, 1, true));

        for (var i = physical.Count - 1; i > 0; i--)
        {
            var j = nextRandom(i + 1);
            if (j < 0 || j > i) throw new InvalidOperationException("Geçersiz karıştırma değeri.");
            (physical[i], physical[j]) = (physical[j], physical[i]);
        }

        var indicatorIndex = physical.FindIndex(tile => !tile.IsFalse);
        var indicator = physical[indicatorIndex];
        physical.RemoveAt(indicatorIndex);
        Indicator = new Okey101Tile(indicator.Id, indicator.Color, indicator.Number);
        var jokerNumber = indicator.Number == 13 ? 1 : indicator.Number + 1;
        var tiles = physical.Select(tile => tile.IsFalse
            ? new Okey101Tile(tile.Id, indicator.Color, jokerNumber, IsFalseJoker: true)
            : new Okey101Tile(tile.Id, tile.Color, tile.Number,
                tile.Color == indicator.Color && tile.Number == jokerNumber)).ToList();

        for (var count = 0; count < 21; count++)
            for (var seat = 0; seat < 4; seat++)
                _hands[seat].Add(TakeLast(tiles));
        _hands[_turn].Add(TakeLast(tiles));
        _stock = tiles;
    }

    public Okey101RoundView Snapshot(Guid accountId)
    {
        lock (_sync)
        {
            var seat = Array.IndexOf(_players, accountId);
            if (seat < 0) throw new InvalidOperationException("Bu masada oyuncu değilsin.");
            return SnapshotCore(seat);
        }
    }

    public Okey101RoundView SpectatorSnapshot()
    {
        lock (_sync) return SnapshotCore(null);
    }

    private Okey101RoundView SnapshotCore(int? seat)
    {
        var scores = _finished ? CalculateScores() : null;
        return new Okey101RoundView(Indicator,
            _players.Select((player, index) => new Okey101PlayerView(player, _hands[index].Count, _opened[index])).ToArray(),
            seat is { } playerSeat ? _hands[playerSeat].ToArray() : [],
            _melds.Select(meld => new Okey101MeldView(meld.Owner, meld.IsPair, meld.Tiles.ToArray())).ToArray(),
            _discards.LastOrDefault(), _discardHistory.ToArray(), _stock.Count, _players[_turn], _mustDraw, _finished, _winner, _stockExhausted,
            scores, scores is null ? null : [scores[0] + scores[2], scores[1] + scores[3]],
            _rules.OpeningPoints, _rules.OpeningPairs);
    }

    public void DrawFromStock(Guid accountId)
    {
        lock (_sync)
        {
            var seat = EnsureTurn(accountId);
            if (!_mustDraw) throw new InvalidOperationException("Bu tur zaten taş aldın.");
            if (_stock.Count == 0) throw new InvalidOperationException("Çekilecek taş kalmadı.");
            _hands[seat].Add(TakeLast(_stock));
            _mustDraw = false;
        }
    }

    public void TakeLastDiscard(Guid accountId)
    {
        lock (_sync)
        {
            var seat = EnsureTurn(accountId);
            if (!_mustDraw) throw new InvalidOperationException("Bu tur zaten taş aldın.");
            if (_discards.Count == 0) throw new InvalidOperationException("Alınacak taş yok.");
            var tile = TakeLast(_discards);
            _hands[seat].Add(tile);
            _takenDiscard = tile.Id;
            _mustDraw = false;
        }
    }

    public void Open(Guid accountId, bool pairs, IReadOnlyList<IReadOnlyList<Okey101MoveTile>> groups)
    {
        lock (_sync)
        {
            var seat = EnsureTurn(accountId);
            if (_mustDraw) throw new InvalidOperationException("Önce taş çekmelisin.");
            if (_opened[seat]) throw new InvalidOperationException("Elini zaten açtın.");
            var placements = ResolveGroups(seat, groups);
            if (!(pairs
                ? _rules.AllowPairOpening && Okey101Rules.IsValidPairOpening(placements, _rules.OpeningPairs)
                : Okey101Rules.IsValidSeriesOpening(placements, _rules.OpeningPoints)))
                throw new InvalidOperationException("Açılış geçerli değil.");
            var used = placements.SelectMany(group => group).Select(p => p.Tile.Id).ToHashSet();
            if (_hands[seat].Count <= used.Count) throw new InvalidOperationException("Atmak için elinde taş kalmalı.");
            if (_takenDiscard is { } taken && !used.Contains(taken))
                throw new InvalidOperationException("Yandan aldığın taşı açılışta kullanmalısın.");

            _hands[seat].RemoveAll(tile => used.Contains(tile.Id));
            foreach (var group in placements) _melds.Add((accountId, pairs, group.ToArray()));
            _opened[seat] = true;
            _openedAsPairs[seat] = pairs;
            _takenDiscard = null;
        }
    }

    public void PlayMeld(Guid accountId, IReadOnlyList<Okey101MoveTile> group)
    {
        lock (_sync)
        {
            var seat = EnsureTurn(accountId);
            if (_mustDraw) throw new InvalidOperationException("Önce taş çekmelisin.");
            if (!_opened[seat]) throw new InvalidOperationException("Önce elini açmalısın.");
            var resolved = ResolveGroups(seat, [group])[0];
            var isPair = _openedAsPairs[seat];
            if (!(isPair ? Okey101Rules.IsValidPair(resolved) : Okey101Rules.IsValidMeld(resolved)))
                throw new InvalidOperationException("Per geçerli değil.");
            TakePlayedTiles(seat, resolved);
            _melds.Add((accountId, isPair, resolved));
        }
    }

    public void AddToMeld(Guid accountId, int meldIndex, IReadOnlyList<Okey101MoveTile> tiles)
    {
        lock (_sync)
        {
            var seat = EnsureTurn(accountId);
            if (_mustDraw) throw new InvalidOperationException("Önce taş çekmelisin.");
            if (!_opened[seat]) throw new InvalidOperationException("Önce elini açmalısın.");
            if (meldIndex < 0 || meldIndex >= _melds.Count || _melds[meldIndex].IsPair || tiles.Count == 0)
                throw new InvalidOperationException("Bu pere taş işlenemez.");
            var added = ResolveGroups(seat, [tiles])[0];
            var existing = _melds[meldIndex];
            var combined = existing.Tiles.Concat(added).ToArray();
            if (!Okey101Rules.IsValidMeld(combined)) throw new InvalidOperationException("Taşlar bu pere işlenemez.");
            TakePlayedTiles(seat, added);
            _melds[meldIndex] = (existing.Owner, false, combined);
        }
    }

    public void Discard(Guid accountId, int tileId)
    {
        lock (_sync)
        {
            var seat = EnsureTurn(accountId);
            if (_mustDraw) throw new InvalidOperationException("Önce taş çekmelisin.");
            if (_takenDiscard is not null) throw new InvalidOperationException("Yandan aldığın taşı işlemeden atamazsın.");
            var index = _hands[seat].FindIndex(tile => tile.Id == tileId);
            if (index < 0) throw new InvalidOperationException("Bu taş elinde değil.");
            if (_hands[seat].Count == 1 && !_opened[seat])
                throw new InvalidOperationException("Elini açmadan bitiremezsin.");
            var tile = _hands[seat][index];
            _hands[seat].RemoveAt(index);
            _discards.Add(tile);
            _discardHistory.Add(new Okey101DiscardView(accountId, tile));
            if (_hands[seat].Count == 0)
            {
                _finished = true;
                _winner = accountId;
                return;
            }
            _turn = (_turn + 1) % 4;
            _mustDraw = true;
            if (_stock.Count == 0)
            {
                _finished = true;
                _stockExhausted = true;
            }
        }
    }

    private Okey101Placement[][] ResolveGroups(int seat, IReadOnlyList<IReadOnlyList<Okey101MoveTile>> groups)
    {
        var hand = _hands[seat].ToDictionary(tile => tile.Id);
        return groups.Select(group => group.Select(move =>
        {
            if (!hand.TryGetValue(move.TileId, out var tile))
                throw new InvalidOperationException("Bu taş elinde değil.");
            return new Okey101Placement(tile, move.Color, move.Number);
        }).ToArray()).ToArray();
    }

    private void TakePlayedTiles(int seat, IReadOnlyList<Okey101Placement> placements)
    {
        var used = placements.Select(p => p.Tile.Id).ToHashSet();
        if (_hands[seat].Count <= used.Count) throw new InvalidOperationException("Atmak için elinde taş kalmalı.");
        _hands[seat].RemoveAll(tile => used.Contains(tile.Id));
        if (_takenDiscard is { } taken && used.Contains(taken)) _takenDiscard = null;
    }

    private int EnsureTurn(Guid accountId)
    {
        if (_finished) throw new InvalidOperationException("El sona erdi.");
        if (_players[_turn] != accountId) throw new InvalidOperationException("Sıra sende değil.");
        return _turn;
    }

    private int[] CalculateScores() => _players.Select((player, seat) =>
        player == _winner ? -_rules.WinnerBonus : _opened[seat] ? _hands[seat].Sum(tile => tile.Number) : _rules.UnopenedPenalty).ToArray();

    private static T TakeLast<T>(List<T> list)
    {
        var last = list[^1];
        list.RemoveAt(list.Count - 1);
        return last;
    }
}
