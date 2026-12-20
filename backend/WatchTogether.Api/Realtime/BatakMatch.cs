using System.Security.Cryptography;

namespace WatchTogether.Api.Realtime;

public sealed record BatakCard(string Id, string Suit, int Rank);
public sealed record BatakPlayerView(Guid AccountId, int CardCount, int Tricks);
public sealed record BatakPlayedCard(Guid Player, BatakCard Card);
public sealed record BatakTableView(
    int Round, string Phase, BatakPlayerView[] Players, Guid Turn, int[] TeamScores,
    int[] TeamTricks, int? HighestBid, Guid? Bidder, string? Trump,
    BatakPlayedCard[] Trick, BatakCard[] Hand, string[] LegalCardIds);

public sealed class BatakMatch
{
    private static readonly string[] Suits = ["spades", "hearts", "diamonds", "clubs"];
    private readonly object _sync = new();
    private readonly Guid[] _players;
    private readonly Func<int, int> _random;
    private readonly List<BatakCard>[] _hands = [[], [], [], []];
    private readonly int[] _scores = [0, 0];
    private readonly int[] _tricks = [0, 0, 0, 0];
    private readonly bool[] _passed = new bool[4];
    private readonly List<BatakPlayedCard> _trick = [];
    private BatakPlayedCard[] _lastTrick = [];
    private int _round = 1;
    private int _leader;
    private int _turn;
    private int? _highestBid;
    private int? _bidder;
    private string? _trump;
    private string _phase = "auction";

    public BatakMatch(IReadOnlyList<Guid> players, int firstPlayer)
        : this(players, firstPlayer, RandomNumberGenerator.GetInt32) { }

    internal BatakMatch(IReadOnlyList<Guid> players, int firstPlayer, Func<int, int> random)
    {
        if (players.Count != 4 || players.Any(player => player == Guid.Empty) || players.Distinct().Count() != 4)
            throw new ArgumentException("Batak için dört farklı oyuncu gerekir.", nameof(players));
        if (firstPlayer is < 0 or > 3) throw new ArgumentOutOfRangeException(nameof(firstPlayer));
        _players = players.ToArray();
        _leader = firstPlayer;
        _random = random;
        Deal();
    }

    public BatakTableView Snapshot(Guid accountId)
    {
        lock (_sync)
        {
            var seat = Array.IndexOf(_players, accountId);
            return new BatakTableView(
                _round, _phase,
                _players.Select((player, index) => new BatakPlayerView(player, _hands[index].Count, _tricks[index])).ToArray(),
                _players[_turn], (int[])_scores.Clone(), [_tricks[0] + _tricks[2], _tricks[1] + _tricks[3]],
                _highestBid, _bidder is { } bidder ? _players[bidder] : null, _trump,
                _trick.Count == 0 ? (BatakPlayedCard[])_lastTrick.Clone() : _trick.ToArray(),
                seat < 0 ? [] : _hands[seat].ToArray(),
                seat == _turn && _phase == "playing" ? LegalCards(seat).Select(card => card.Id).ToArray() : []);
        }
    }

    public void Bid(Guid accountId, int? bid)
    {
        lock (_sync)
        {
            var seat = EnsureTurn(accountId, "auction");
            if (bid is null)
            {
                if (_bidder is null && _passed.Count(value => !value) == 1)
                    throw new InvalidOperationException("Son oyuncu en az 8 el ihale vermeli.");
                _passed[seat] = true;
            }
            else
            {
                if (bid is < 8 or > 13 || bid <= (_highestBid ?? 0))
                    throw new InvalidOperationException("İhale 8 ile 13 arasında ve önceki ihaleden yüksek olmalı.");
                _highestBid = bid;
                _bidder = seat;
            }
            if (_bidder is { } winner && (_highestBid == 13 || _passed.Count(value => value) == 3))
            {
                _phase = "trump";
                _turn = winner;
                return;
            }
            do { _turn = (_turn + 1) % 4; } while (_passed[_turn]);
        }
    }

    public void ChooseTrump(Guid accountId, string suit)
    {
        lock (_sync)
        {
            EnsureTurn(accountId, "trump");
            if (!Suits.Contains(suit, StringComparer.Ordinal))
                throw new InvalidOperationException("Geçerli bir koz seçmelisin.");
            _trump = suit;
            _turn = _leader;
            _phase = "playing";
        }
    }

    public void PlayCard(Guid accountId, string cardId)
    {
        lock (_sync)
        {
            var seat = EnsureTurn(accountId, "playing");
            var card = LegalCards(seat).FirstOrDefault(item => item.Id == cardId)
                ?? throw new InvalidOperationException("Bu kartı oynayamazsın.");
            if (_trick.Count == 0) _lastTrick = [];
            _hands[seat].Remove(card);
            _trick.Add(new BatakPlayedCard(accountId, card));
            if (_trick.Count < 4)
            {
                _turn = (_turn + 1) % 4;
                return;
            }

            var ledSuit = _trick[0].Card.Suit;
            var winner = _trick.MaxBy(play => CardStrength(play.Card, ledSuit, _trump!))!;
            var winnerSeat = Array.IndexOf(_players, winner.Player);
            _tricks[winnerSeat]++;
            _turn = winnerSeat;
            _lastTrick = _trick.ToArray();
            _trick.Clear();
            if (_hands.All(hand => hand.Count == 0))
            {
                var bidderTeam = _bidder!.Value % 2;
                var teamTricks = new[] { _tricks[0] + _tricks[2], _tricks[1] + _tricks[3] };
                _scores[bidderTeam] += teamTricks[bidderTeam] >= _highestBid!.Value ? teamTricks[bidderTeam] : -_highestBid.Value;
                _scores[1 - bidderTeam] += teamTricks[1 - bidderTeam];
                _phase = _round == 5 ? "finished" : "roundFinished";
            }
        }
    }

    public void AdvanceRound(Guid accountId)
    {
        lock (_sync)
        {
            if (!_players.Contains(accountId)) throw new InvalidOperationException("Masada değilsin.");
            if (_phase != "roundFinished") throw new InvalidOperationException("Sonraki el henüz başlamıyor.");
            _round++;
            _leader = (_leader + 1) % 4;
            Deal();
        }
    }

    private void Deal()
    {
        var deck = Suits.SelectMany(suit => Enumerable.Range(2, 13)
            .Select(rank => new BatakCard($"{suit}-{rank}", suit, rank))).ToList();
        for (var index = deck.Count - 1; index > 0; index--)
        {
            var swap = _random(index + 1);
            (deck[index], deck[swap]) = (deck[swap], deck[index]);
        }
        foreach (var hand in _hands) hand.Clear();
        for (var index = 0; index < deck.Count; index++) _hands[index % 4].Add(deck[index]);
        foreach (var hand in _hands)
            hand.Sort((left, right) => left.Suit == right.Suit ? right.Rank.CompareTo(left.Rank) :
                Array.IndexOf(Suits, left.Suit).CompareTo(Array.IndexOf(Suits, right.Suit)));
        Array.Clear(_tricks);
        Array.Clear(_passed);
        _trick.Clear();
        _lastTrick = [];
        _highestBid = null;
        _bidder = null;
        _trump = null;
        _turn = _leader;
        _phase = "auction";
    }

    private int EnsureTurn(Guid accountId, string phase)
    {
        var seat = Array.IndexOf(_players, accountId);
        if (seat < 0) throw new InvalidOperationException("Masada değilsin.");
        if (_phase != phase) throw new InvalidOperationException("Bu hamle şu anda yapılamaz.");
        if (seat != _turn) throw new InvalidOperationException("Sıra sende değil.");
        return seat;
    }

    private List<BatakCard> LegalCards(int seat)
    {
        var hand = _hands[seat];
        if (_trick.Count == 0) return [.. hand];
        var ledSuit = _trick[0].Card.Suit;
        var following = hand.Where(card => card.Suit == ledSuit).ToList();
        if (following.Count > 0)
        {
            if (ledSuit != _trump && _trick.Any(play => play.Card.Suit == _trump)) return following;
            var highest = _trick.Where(play => play.Card.Suit == ledSuit).Max(play => play.Card.Rank);
            var higher = following.Where(card => card.Rank > highest).ToList();
            return higher.Count > 0 ? higher : following;
        }
        var trumps = hand.Where(card => card.Suit == _trump).ToList();
        if (trumps.Count == 0) return [.. hand];
        var highestTrump = _trick.Where(play => play.Card.Suit == _trump).Select(play => play.Card.Rank).DefaultIfEmpty(0).Max();
        var higherTrumps = trumps.Where(card => card.Rank > highestTrump).ToList();
        return higherTrumps.Count > 0 ? higherTrumps : trumps;
    }

    private static int CardStrength(BatakCard card, string ledSuit, string trump) =>
        card.Rank + (card.Suit == trump ? 100 : card.Suit == ledSuit ? 50 : 0);
}
