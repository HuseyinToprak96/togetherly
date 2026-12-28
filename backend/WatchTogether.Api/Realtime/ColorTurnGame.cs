using System.Security.Cryptography;
using Microsoft.AspNetCore.SignalR;

namespace WatchTogether.Api.Realtime;

public sealed record ColorTurnCard(int Id, string? Color, string Kind, int? Number = null);
public sealed record ColorTurnPlayer(Guid AccountId, string Name, int CardCount, int Score, long? ReconnectUntil);
public sealed record ColorTurnDrawEffect(int Version, Guid AccountId, int Count, long StartedAt, long EndsAt);
public sealed record ColorTurnView(Guid Id, int Version, string Phase, int Round, int Capacity, ColorTurnPlayer[] Players,
    Guid? TurnAccountId, long? Deadline, int Direction, int StockCount, ColorTurnCard? TopCard,
    string? Color, ColorTurnCard[] Hand, int[] PlayableCardIds, Guid? UncalledAccountId,
    Guid? WinnerAccountId, int RoundPoints, int PendingDrawTwo, string Message, ColorTurnDrawEffect? DrawEffect,
    ColorTurnCard[] DrawTwoCards);
public sealed record ColorTurnMove(Guid Id, int Version, string Action, int? CardId = null, string? Color = null,
    bool CallLastCard = false);

internal sealed class ColorTurnGame
{
    public const string GameId = "renk-sirasi";
    private const int WinningScore = 500;
    internal const long TurnDuration = 30_000;
    internal const long ReconnectGrace = 60_000;
    internal const long DrawCardInterval = 300;
    internal const long DrawAnimationDuration = 300;
    internal const long DrawTwoAutoDelay = 500;
    internal static readonly IReadOnlyList<string> Colors = ["red", "yellow", "green", "blue"];

    private sealed class Player(Guid accountId, string name)
    {
        public Guid AccountId { get; } = accountId;
        public string Name { get; } = name;
        public List<ColorTurnCard> Hand { get; } = [];
        public int Score { get; set; }
        public long? ReconnectUntil { get; set; }
    }

    private sealed record DrawFour(int Actor, bool WasIllegal);
    private enum Phase { Lobby, OpeningColor, Turn, Drawn, DrawTwo, Challenge, RoundOver, MatchOver, Abandoned }

    private readonly List<Player> _players = [];
    private readonly List<ColorTurnCard> _stock = [];
    private readonly List<ColorTurnCard> _discard = [];
    private readonly List<ColorTurnCard> _drawTwoCards = [];
    private readonly Func<ColorTurnCard[]> _deal;
    private readonly Func<int, int> _chooseDealer;
    private readonly int _capacity;
    private readonly Guid _id = Guid.NewGuid();
    private Phase _phase;
    private int _version;
    private int _round;
    private int _dealer;
    private int _turn;
    private int _direction = 1;
    private long? _deadline;
    private string? _color;
    private int? _drawn;
    private int? _uncalled;
    private DrawFour? _drawFour;
    private int _drawTwo;
    private long? _drawTwoAutoAt;
    private int? _drawTwoWinner;
    private int? _winner;
    private int _roundPoints;
    private string _message = "Oynamak için masaya katıl.";
    private ColorTurnDrawEffect? _drawEffect;

    public ColorTurnGame(Func<ColorTurnCard[]>? deal = null, Func<int, int>? chooseDealer = null, bool isPairRoom = false)
    {
        _deal = deal ?? (() => Shuffle(CreateDeck()));
        _chooseDealer = chooseDealer ?? RandomNumberGenerator.GetInt32;
        _capacity = isPairRoom ? 2 : 6;
    }

    internal static ColorTurnCard[] CreateDeck()
    {
        var cards = new List<ColorTurnCard>(108);
        void Add(string? color, string kind, int? number = null) => cards.Add(new(cards.Count, color, kind, number));
        foreach (var color in Colors)
        {
            Add(color, "number", 0);
            for (var i = 0; i < 2; i++)
            {
                for (var number = 1; number <= 9; number++) Add(color, "number", number);
                foreach (var kind in new[] { "skip", "reverse", "draw-two" }) Add(color, kind);
            }
        }
        for (var i = 0; i < 4; i++)
        {
            Add(null, "wild");
            Add(null, "wild-four");
        }
        return cards.ToArray();
    }

    private static ColorTurnCard[] Shuffle(ColorTurnCard[] cards)
    {
        for (var i = cards.Length - 1; i > 0; i--)
        {
            var j = RandomNumberGenerator.GetInt32(i + 1);
            (cards[i], cards[j]) = (cards[j], cards[i]);
        }
        return cards;
    }

    private ColorTurnCard? Top => _discard.Count == 0 ? null : _discard[^1];
    private bool Timed => _deadline is not null;
    internal bool AutomaticDrawDue(long now) => _phase == Phase.DrawTwo && _drawTwoAutoAt <= now;
    private int Next(int seats = 1) => (_turn + _direction * seats + _players.Count) % _players.Count;
    private Guid? Account(int? index) => index is { } seat ? _players[seat].AccountId : null;

    public ColorTurnView ViewFor(Guid? viewer)
    {
        var player = _players.FindIndex(p => p.AccountId == viewer);
        var hand = player < 0 ? [] : _players[player].Hand.ToArray();
        return new(_id, _version, _phase switch
        {
            Phase.OpeningColor => "opening-color", Phase.RoundOver => "round-over",
            Phase.DrawTwo => "draw-two", Phase.MatchOver => "match-over", _ => _phase.ToString().ToLowerInvariant(),
        }, _round, _capacity, _players.Select(p => new ColorTurnPlayer(p.AccountId, p.Name, p.Hand.Count, p.Score,
            p.ReconnectUntil)).ToArray(), Timed ? Account(_turn) : null, _deadline, _direction, _stock.Count, Top,
            _color, hand, player == _turn && _phase is Phase.Turn or Phase.Drawn or Phase.DrawTwo
                ? hand.Where(CanPlay).Select(c => c.Id).ToArray() : [],
            Account(_uncalled), Account(_winner), _roundPoints, _drawTwo, _message, _drawEffect,
            _phase == Phase.DrawTwo ? _drawTwoCards.ToArray() : []);
    }

    public void Apply(Guid accountId, string name, bool manager, HashSet<Guid> online, ColorTurnMove move, long now)
    {
        if (move.Id != _id || move.Version != _version)
            throw new HubException("Masa güncellendi. Güncel duruma göre tekrar dene.");
        if (_drawEffect is { } effect && now < effect.EndsAt)
            throw new HubException("Kart çekilişi tamamlanana kadar bekle.");
        if (_deadline <= now) throw new HubException("Hamle süresi doldu.");
        var counts = _players.ToDictionary(p => p.AccountId, p => p.Hand.Count);
        var previousRound = _round;
        var player = _players.FindIndex(p => p.AccountId == accountId);
        switch (move.Action)
        {
            case "join" when _phase == Phase.Lobby && player < 0 && _players.Count < _capacity:
                _players.Add(new(accountId, name));
                break;
            case "leave" when _phase == Phase.Lobby && player >= 0:
                _players.RemoveAt(player);
                break;
            case "start" when manager && _phase is Phase.Lobby or Phase.RoundOver:
                if (_players.Count(p => online.Contains(p.AccountId)) < 2 && _phase == Phase.Lobby)
                    throw new HubException("Başlamak için masada en az 2 oyuncu gerekli.");
                if (_phase == Phase.Lobby) _players.RemoveAll(p => !online.Contains(p.AccountId));
                if (_players.Any(p => !online.Contains(p.AccountId)))
                    throw new HubException("Yeni el için oyuncuların yeniden bağlanmasını bekle.");
                _dealer = _round == 0 ? _chooseDealer(_players.Count) : (_dealer + 1) % _players.Count;
                StartRound(now);
                break;
            case "reset" when manager && _phase is Phase.MatchOver or Phase.Abandoned:
                _players.RemoveAll(p => !online.Contains(p.AccountId));
                foreach (var p in _players)
                {
                    p.Hand.Clear();
                    p.Score = 0;
                    p.ReconnectUntil = null;
                }
                _round = _dealer = _turn = _roundPoints = 0;
                _direction = 1;
                _color = null;
                _drawn = _uncalled = null;
                _drawFour = null;
                _drawTwo = 0;
                _drawTwoCards.Clear();
                _drawTwoAutoAt = null;
                _drawTwoWinner = null;
                _winner = null;
                _stock.Clear();
                _discard.Clear();
                _phase = Phase.Lobby;
                _message = "Yeni maç için oyuncular masaya katılabilir.";
                break;
            case "call" when player >= 0 && _uncalled == player:
                _uncalled = null;
                _message = $"{name}: Son kart!";
                break;
            case "catch" when player >= 0 && _uncalled is { } missed && missed != player:
                _uncalled = null;
                var caught = _players[missed];
                var penalty = TakeCards(missed, 2);
                _message = $"{caught.Name} son kartı bildirmedi ve {penalty} kart çekti.";
                break;
            case "color" when player == _turn && _phase == Phase.OpeningColor:
                _color = RequireColor(move.Color);
                SetTurn(_turn, now);
                _message = $"{name} başlangıç rengini seçti.";
                break;
            case "play" when player == _turn && _phase is Phase.Turn or Phase.Drawn or Phase.DrawTwo:
                var card = _players[player].Hand.Find(c => c.Id == move.CardId);
                if (card is null || !CanPlay(card)) throw new HubException("Bu kartı şu anda oynayamazsın.");
                Play(card, card.Color ?? RequireColor(move.Color), move.CallLastCard, now);
                break;
            case "draw" when player == _turn && _phase == Phase.Turn:
                Draw(now);
                break;
            case "pass" when player == _turn && _phase == Phase.Drawn:
                _message = $"{name} çektiği kartı oynamadı.";
                SetTurn(Next(), now);
                break;
            case "accept" or "challenge" when player == _turn && _phase == Phase.Challenge:
                ResolveDrawFour(move.Action == "challenge", now);
                break;
            case "accept-draw" when player == _turn && _phase == Phase.DrawTwo:
                if (_players[player].Hand.Any(card => card.Kind == "draw-two"))
                    throw new HubException("Elinde +2 varken ceza kartlarını kabul edemezsin.");
                if (_drawTwoAutoAt > now)
                    throw new HubException("Ceza kartları otomatik olarak çekilecek.");
                ResolveDrawTwo(now);
                break;
            default:
                throw new HubException("Bu işlem masanın şu anki durumunda yapılamaz.");
        }
        _version++;
        RecordDraw(counts, previousRound, now);
    }

    public bool Tick(HashSet<Guid> online, long now)
    {
        var counts = _players.ToDictionary(p => p.AccountId, p => p.Hand.Count);
        var previousRound = _round;
        var changed = false;
        if (_phase == Phase.Lobby)
            changed = _players.RemoveAll(p => !online.Contains(p.AccountId)) > 0;
        else if (Timed || _phase == Phase.RoundOver)
        {
            foreach (var player in _players)
            {
                long? until = online.Contains(player.AccountId) ? null : player.ReconnectUntil ?? now + ReconnectGrace;
                if (until == player.ReconnectUntil) continue;
                player.ReconnectUntil = until;
                changed = true;
            }
            if (_players.FirstOrDefault(p => p.ReconnectUntil <= now) is { } missing)
            {
                _message = $"{missing.Name} geri dönmediği için maç sona erdi.";
                _phase = Phase.Abandoned;
                _deadline = null;
                _uncalled = null;
                _winner = null;
                _roundPoints = 0;
                changed = true;
            }
            else if (_phase == Phase.DrawTwo && _drawTwoAutoAt <= now)
            {
                ResolveDrawTwo(now);
                changed = true;
            }
            else if (_deadline <= now)
            {
                var name = _players[_turn].Name;
                if (_phase == Phase.Challenge) ResolveDrawFour(false, now);
                else if (_phase == Phase.DrawTwo)
                {
                    var stackedCard = _players[_turn].Hand.FirstOrDefault(card => card.Kind == "draw-two");
                    if (stackedCard is not null) Play(stackedCard, stackedCard.Color!, false, now);
                    else ResolveDrawTwo(now);
                }
                else if (_phase == Phase.OpeningColor)
                {
                    _color = Colors.OrderByDescending(color => _players[_turn].Hand.Count(c => c.Color == color)).First();
                    SetTurn(_turn, now);
                    _message = $"{name} süreyi aştı. Başlangıç rengi otomatik seçildi.";
                }
                else
                {
                    var count = _phase == Phase.Turn ? TakeCards(_turn, 1) : 0;
                    SetTurn(Next(), now);
                    _message = count == 1 ? $"{name} süreyi aştı; bir kart çekti ve sırasını geçti."
                        : $"{name} süreyi aştı ve sırasını geçti.";
                }
                changed = true;
            }
        }
        if (changed)
        {
            _version++;
            RecordDraw(counts, previousRound, now);
        }
        return changed;
    }

    private void RecordDraw(Dictionary<Guid, int> previousCounts, int previousRound, long now)
    {
        if (_phase == Phase.Lobby)
        {
            _drawEffect = null;
            return;
        }
        foreach (var player in _players)
        {
            var before = _round != previousRound ? 7 : previousCounts.GetValueOrDefault(player.AccountId);
            var count = player.Hand.Count - before;
            if (count <= 0) continue;
            var duration = DrawAnimationDuration + (count - 1) * DrawCardInterval;
            _drawEffect = new(_version, player.AccountId, count, now, now + duration);
            if (_deadline is not null) _deadline += duration;
            if (_drawTwoAutoAt is not null) _drawTwoAutoAt += duration;
            return;
        }
    }

    private void StartRound(long now)
    {
        _round++;
        _roundPoints = 0;
        _direction = 1;
        _winner = null;
        _drawTwo = 0;
        _drawTwoCards.Clear();
        _drawTwoAutoAt = null;
        _drawTwoWinner = null;
        _stock.Clear();
        _stock.AddRange(_deal());
        _discard.Clear();
        foreach (var player in _players) player.Hand.Clear();
        for (var card = 0; card < 7; card++)
            for (var seat = 1; seat <= _players.Count; seat++)
                TakeCards((_dealer + seat) % _players.Count, 1);

        var deferred = new List<ColorTurnCard>();
        while (_stock[^1].Kind == "wild-four")
        {
            deferred.Add(_stock[^1]);
            _stock.RemoveAt(_stock.Count - 1);
        }
        _discard.Add(_stock[^1]);
        _stock.RemoveAt(_stock.Count - 1);
        foreach (var card in deferred)
            _stock.Insert(RandomNumberGenerator.GetInt32(_stock.Count + 1), card);
        var opening = _discard[0];
        _color = opening.Color;
        _turn = _dealer;
        SetTurn(Next(), now);
        _message = $"{_round}. el başladı.";
        switch (opening.Kind)
        {
            case "reverse":
                _direction = -1;
                SetTurn(_dealer, now);
                _message += " Açılış kartı yönü değiştirdi.";
                break;
            case "draw-two":
                TakeCards(_turn, 2);
                SetTurn(Next(), now);
                _message += " İlk oyuncu 2 kart çekti ve sırasını geçti.";
                break;
            case "skip":
                SetTurn(Next(), now);
                _message += " İlk oyuncunun sırası atlandı.";
                break;
            case "wild":
                _phase = Phase.OpeningColor;
                _message += " İlk oyuncu başlangıç rengini seçiyor.";
                break;
        }
    }

    private void ResolveDrawTwo(long now)
    {
        var target = _turn;
        var count = TakeCards(target, _drawTwo);
        var winner = _drawTwoWinner;
        _drawTwo = 0;
        _drawTwoCards.Clear();
        _drawTwoAutoAt = null;
        _drawTwoWinner = null;
        _message = $"{_players[target].Name} {count} kart çekti ve sırasını geçti.";
        if (winner is { } roundWinner) FinishRound(roundWinner);
        else SetTurn(Next(), now);
    }

    private static string RequireColor(string? color) =>
        color is not null && Colors.Contains(color) ? color : throw new HubException("Geçerli bir renk seç.");

    private bool CanPlay(ColorTurnCard card) => _phase == Phase.DrawTwo
        ? card.Kind == "draw-two"
        : (_phase != Phase.Drawn || _drawn == card.Id) &&
          (card.Color is null || card.Color == _color ||
           Top?.Kind == card.Kind && (card.Kind != "number" || Top.Number == card.Number));

    private ColorTurnCard? TakeCard(int player)
    {
        if (_stock.Count == 0 && _discard.Count > 1)
        {
            var top = _discard[^1];
            _discard.RemoveAt(_discard.Count - 1);
            _stock.AddRange(Shuffle(_discard.ToArray()));
            _discard.Clear();
            _discard.Add(top);
        }
        if (_stock.Count == 0) return null;
        var card = _stock[^1];
        _stock.RemoveAt(_stock.Count - 1);
        _players[player].Hand.Add(card);
        if (_uncalled == player) _uncalled = null;
        return card;
    }

    private int TakeCards(int player, int count)
    {
        var taken = 0;
        while (taken < count && TakeCard(player) is not null) taken++;
        return taken;
    }

    private void Draw(long now)
    {
        _uncalled = null;
        var name = _players[_turn].Name;
        var card = TakeCard(_turn);
        if (card is not null && CanPlay(card))
        {
            _phase = Phase.Drawn;
            _drawn = card.Id;
            _deadline = now + TurnDuration;
            _message = $"{name} çektiği kartı oynayabilir veya pas geçebilir.";
        }
        else
        {
            _message = card is null ? "Çekilebilecek kart kalmadı. Sıra geçti." : $"{name} kart çekti ve sırasını geçti.";
            SetTurn(Next(), now);
        }
    }

    private void Play(ColorTurnCard card, string color, bool called, long now)
    {
        var actor = _turn;
        var player = _players[actor];
        var illegalWild = card.Kind == "wild-four" && player.Hand.Any(c => c.Color == _color && c.Color is not null);
        player.Hand.Remove(card);
        _discard.Add(card);
        _color = color;
        _message = $"{player.Name} kart oynadı.";
        var uncalled = player.Hand.Count == 1 && !called ? actor : (int?)null;
        if (player.Hand.Count == 1 && called) _message += " Son kart!";
        if (card.Kind == "wild-four")
        {
            SetTurn(Next(), now);
            _drawFour = new(actor, illegalWild);
            _phase = Phase.Challenge;
            _uncalled = uncalled;
            _message = $"{player.Name} +4 oynadı. Sıradaki oyuncu kabul edebilir veya itiraz edebilir.";
            if (player.Hand.Count == 1 && called) _message += " Son kart!";
            return;
        }
        if (card.Kind == "draw-two")
        {
            _drawTwo = _phase == Phase.DrawTwo ? _drawTwo + 2 : 2;
            _drawTwoCards.Add(card);
            if (player.Hand.Count == 0) _drawTwoWinner ??= actor;
            SetTurn(Next(), now);
            _phase = Phase.DrawTwo;
            _drawTwoAutoAt = _players[_turn].Hand.Any(c => c.Kind == "draw-two") ? null : now + DrawTwoAutoDelay;
            _uncalled = uncalled;
            _message = $"{player.Name} +2 oynadı. Ceza {_drawTwo} karta çıktı. " +
                $"{_players[_turn].Name} elinde +2 varsa atarak aktarır; yoksa cezayı çeker.";
            return;
        }
        var seats = 1;
        switch (card.Kind)
        {
            case "skip":
                seats = 2;
                _message += $" {_players[Next()].Name} sırasını kaybetti.";
                break;
            case "reverse":
                _direction *= -1;
                seats = _players.Count == 2 ? 2 : 1;
                _message += " Yön değişti.";
                break;
        }
        if (player.Hand.Count == 0) FinishRound(actor);
        else
        {
            SetTurn(Next(seats), now);
            _uncalled = uncalled;
        }
    }

    private void ResolveDrawFour(bool challenge, long now)
    {
        var pending = _drawFour ?? throw new InvalidOperationException("No pending Wild Draw Four.");
        _drawFour = null;
        var validChallenge = challenge && pending.WasIllegal;
        var target = validChallenge ? pending.Actor : _turn;
        var count = TakeCards(target, challenge && !validChallenge ? 6 : 4);
        _message = (challenge ? (validChallenge ? "İtiraz haklı. " : "İtiraz haksız. ") : "") +
            $"{_players[target].Name} {count} kart çekti.";
        if (_players[pending.Actor].Hand.Count == 0) FinishRound(pending.Actor);
        else SetTurn(validChallenge ? _turn : Next(), now);
    }

    private void SetTurn(int player, long now)
    {
        _turn = player;
        _drawn = _uncalled = null;
        _phase = Phase.Turn;
        _deadline = now + TurnDuration;
    }

    private void FinishRound(int winner)
    {
        _winner = winner;
        _phase = Phase.RoundOver;
        _deadline = null;
        _uncalled = null;
        _drawTwo = 0;
        _drawTwoCards.Clear();
        _drawTwoAutoAt = null;
        _drawTwoWinner = null;
        _roundPoints = _players.SelectMany(p => p.Hand).Sum(c => c.Number ?? (c.Color is null ? 50 : 20));
        _players[winner].Score += _roundPoints;
        if (_players[winner].Score >= WinningScore) _phase = Phase.MatchOver;
        _message += $" {_players[winner].Name} {_roundPoints} puanla eli kazandı.";
    }
}
