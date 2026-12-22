using System.Globalization;
using System.Security.Cryptography;
using System.Text.RegularExpressions;

namespace WatchTogether.Api.Realtime;

public sealed record TeamGameView(string Game, object State);
public sealed record PistiCardView(string Id, string Suit, int Rank);
public sealed record PistiPlayerView(Guid AccountId, int CardCount);
public sealed record PistiCaptureView(int Team, int Points, bool Pisti);
public sealed record PistiMatchView(int Round, string Phase, PistiPlayerView[] Players, Guid Turn, int[] TeamScores,
    int[] Captured, int StockCount, PistiCardView?[] Pile, PistiCardView[] Hand, PistiCaptureView? LastCapture);
public sealed record DrawingPoint(double X, double Y);
public sealed record DrawingStrokeView(DrawingPoint[] Points, string Color, double Width);
public sealed record DrawingPlayerView(Guid AccountId, int Score);
public sealed record DrawGuessMatchView(int Round, string Phase, DrawingPlayerView[] Players, Guid CurrentArtist,
    int CurrentTeam, int[] TeamScores, string? Prompt, DrawingStrokeView[] Strokes, Guid[] GuessedBy, int RemainingSeconds);
public sealed record QuizPlayerView(Guid AccountId, int Score, bool Answered);
public sealed record TeamQuizMatchView(int Round, string Phase, QuizPlayerView[] Players, Guid Turn, int[] TeamScores,
    string Category, string Question, string[] Options, int? AnsweredOption, int? CorrectOption);
public sealed record LudoPlayerView(Guid AccountId, string Color, int TokensHome, int TokensFinished, int[] Tokens);
public sealed record TeamLudoMatchView(LudoPlayerView[] Players, Guid Turn, int[] TeamScores, int? Die,
    string Phase, int[] LegalTokens, string? LastMove);
public sealed record WordChainPlayerView(Guid AccountId, int Score, int WordsPlayed);
public sealed record WordChainEntry(string Word, Guid AccountId, bool Valid);
public sealed record WordChainMatchView(WordChainPlayerView[] Players, Guid Turn, int[] TeamScores, string CurrentWord,
    string RequiredLetter, WordChainEntry[] RecentWords, string Phase);

public sealed class PrivateTeamGame
{
    private readonly string _game;
    private readonly Guid[] _players;
    private readonly BatakMatch? _batak;
    private readonly TeamPistiMatch? _pisti;
    private readonly DrawGuessMatch? _drawGuess;
    private readonly TeamQuizMatch? _quiz;
    private readonly TeamLudoMatch? _ludo;
    private readonly WordChainMatch? _wordChain;

    private PrivateTeamGame(string game, Guid[] players)
    {
        _game = game;
        _players = players;
        switch (game)
        {
            case "batak": _batak = new BatakMatch(players, 0); break;
            case "pisti": _pisti = new TeamPistiMatch(players); break;
            case "draw-guess": _drawGuess = new DrawGuessMatch(players); break;
            case "team-quiz": _quiz = new TeamQuizMatch(players); break;
            case "team-ludo": _ludo = new TeamLudoMatch(players); break;
            case "word-chain": _wordChain = new WordChainMatch(players); break;
            default: throw new ArgumentException("Bilinmeyen takım oyunu.", nameof(game));
        }
    }

    public string Game => _game;
    public bool ContainsPlayer(Guid accountId) => _players.Contains(accountId);
    public static bool IsKnown(string? game) => game is "batak" or "pisti" or "draw-guess" or "team-quiz" or "team-ludo" or "word-chain";
    public static bool IsAllowedInRoom(string? game, Guid? ownerAccountId) =>
        IsKnown(game) && (game is "pisti" or "draw-guess" or "team-quiz" || ownerAccountId is not null);
    public bool IsFinished => _game switch
    {
        "batak" => _batak!.Snapshot(_players[0]).Phase == "finished",
        "pisti" => _pisti!.Snapshot(_players[0]).Phase == "finished",
        "draw-guess" => _drawGuess!.Snapshot(_players[0]).Phase == "finished",
        "team-quiz" => _quiz!.Snapshot(_players[0]).Phase == "finished",
        "team-ludo" => _ludo!.Snapshot(_players[0]).Phase == "finished",
        "word-chain" => _wordChain!.Snapshot(_players[0]).Phase == "finished",
        _ => false
    };
    public int? WinningTeam
    {
        get
        {
            if (!IsFinished) throw new InvalidOperationException("Takım oyunu henüz bitmedi.");
            var scores = _game switch
            {
                "batak" => _batak!.Snapshot(_players[0]).TeamScores,
                "pisti" => _pisti!.Snapshot(_players[0]).TeamScores,
                "draw-guess" => _drawGuess!.Snapshot(_players[0]).TeamScores,
                "team-quiz" => _quiz!.Snapshot(_players[0]).TeamScores,
                "team-ludo" => _ludo!.Snapshot(_players[0]).TeamScores,
                "word-chain" => _wordChain!.Snapshot(_players[0]).TeamScores,
                _ => throw new InvalidOperationException("Bilinmeyen takım oyunu.")
            };
            return scores[0] == scores[1] ? null : scores[0] > scores[1] ? 0 : 1;
        }
    }
    public PrivateTeamGame Restart() => IsFinished
        ? new PrivateTeamGame(_game, _players)
        : throw new InvalidOperationException("Oyun devam ederken yeniden başlatılamaz.");

    public static PrivateTeamGame Create(string game, IReadOnlyList<Guid> players)
    {
        var validCount = game is "pisti" or "draw-guess" or "team-quiz"
            ? players.Count is 2 or 4
            : players.Count == 4;
        if (!validCount || players.Any(player => player == Guid.Empty) || players.Distinct().Count() != players.Count)
            throw new InvalidOperationException(game is "pisti" or "draw-guess" or "team-quiz"
                ? "Bu oyun için oda içinde iki veya dört farklı hesap bulunmalı."
                : "Takım oyunları için aynı özel odada dört farklı hesap bulunmalı.");
        return new PrivateTeamGame(game, players.ToArray());
    }

    public TeamGameView Snapshot(Guid accountId) => new(_game, _game switch
    {
        "batak" => _batak!.Snapshot(accountId),
        "pisti" => _pisti!.Snapshot(accountId),
        "draw-guess" => _drawGuess!.Snapshot(accountId),
        "team-quiz" => _quiz!.Snapshot(accountId),
        "team-ludo" => _ludo!.Snapshot(accountId),
        "word-chain" => _wordChain!.Snapshot(accountId),
        _ => throw new InvalidOperationException("Bilinmeyen takım oyunu.")
    });

    public void Bid(Guid accountId, int? bid) => Require("batak", () => _batak!.Bid(accountId, bid));
    public void ChooseTrump(Guid accountId, string suit) => Require("batak", () => _batak!.ChooseTrump(accountId, suit));
    public void PlayBatakCard(Guid accountId, string cardId) => Require("batak", () => _batak!.PlayCard(accountId, cardId));
    public void AdvanceBatakRound(Guid accountId) => Require("batak", () => _batak!.AdvanceRound(accountId));
    public void PlayPistiCard(Guid accountId, string cardId) => Require("pisti", () => _pisti!.Play(accountId, cardId));
    public void AddDrawingStroke(Guid accountId, DrawingStrokeView stroke) => Require("draw-guess", () => _drawGuess!.AddStroke(accountId, stroke));
    public void ClearDrawing(Guid accountId) => Require("draw-guess", () => _drawGuess!.Clear(accountId));
    public void GuessDrawing(Guid accountId, string guess) => Require("draw-guess", () => _drawGuess!.Guess(accountId, guess));
    public void AnswerQuiz(Guid accountId, int option) => Require("team-quiz", () => _quiz!.Answer(accountId, option));
    public void AdvanceQuiz(Guid accountId) => Require("team-quiz", () => _quiz!.Advance(accountId));
    public void RollLudo(Guid accountId) => Require("team-ludo", () => _ludo!.Roll(accountId));
    public void MoveLudo(Guid accountId, int token) => Require("team-ludo", () => _ludo!.Move(accountId, token));
    public void SubmitWord(Guid accountId, string word) => Require("word-chain", () => _wordChain!.Submit(accountId, word));

    private void Require(string game, Action action)
    {
        if (_game != game) throw new InvalidOperationException("Bu hamle seçili oyunda kullanılamıyor.");
        action();
    }
}

public sealed class TeamPistiMatch
{
    private static readonly string[] Suits = ["spades", "hearts", "diamonds", "clubs"];
    private readonly Guid[] _players;
    private readonly List<PistiCardView>[] _hands;
    private readonly List<PistiCardView> _deck = [];
    private readonly List<PistiCardView> _pile = [];
    private readonly int[] _scores = [0, 0];
    private readonly int[] _captured = [0, 0];
    private int _deckIndex;
    private int _turn;
    private bool _finished;
    private PistiCaptureView? _lastCapture;
    private int _lastCaptureTeam;
    private bool _initialPileCaptured;

    public TeamPistiMatch(Guid[] players, Func<int, int>? nextInt = null)
    {
        if (players.Length is not (2 or 4) || players.Any(player => player == Guid.Empty) || players.Distinct().Count() != players.Length)
            throw new ArgumentException("Pişti için iki veya dört farklı oyuncu gerekir.", nameof(players));
        _players = players;
        _hands = players.Select(_ => new List<PistiCardView>()).ToArray();
        var cards = Suits.SelectMany(suit => Enumerable.Range(1, 13).Select(rank =>
            new PistiCardView($"{suit}-{rank}", suit, rank))).ToList();
        Shuffle(cards, nextInt ?? RandomNumberGenerator.GetInt32);
        _pile.AddRange(cards.Take(4));
        _deck.AddRange(cards.Skip(4));
        Deal();
    }

    public PistiMatchView Snapshot(Guid accountId)
    {
        var seat = Array.IndexOf(_players, accountId);
        return new PistiMatchView(1, _finished ? "finished" : "playing",
            _players.Select((player, index) => new PistiPlayerView(player, _hands[index].Count)).ToArray(),
            _players[_turn], (int[])_scores.Clone(), (int[])_captured.Clone(), _deck.Count - _deckIndex,
            _pile.Select((card, index) => !_initialPileCaptured && index < 3 ? null : card).ToArray(),
            seat < 0 ? [] : _hands[seat].ToArray(), _lastCapture);
    }

    public void Play(Guid accountId, string cardId)
    {
        var seat = EnsureTurn(accountId);
        var card = _hands[seat].FirstOrDefault(item => item.Id == cardId)
            ?? throw new InvalidOperationException("Bu kart elinde değil.");
        _hands[seat].Remove(card);
        var captures = _pile.Count > 0 && (card.Rank == 11 || _pile[^1].Rank == card.Rank);
        var pisti = captures && _pile.Count == 1 && card.Rank != 11;
        if (captures)
        {
            var cards = _pile.Append(card).ToArray();
            var team = seat % 2;
            var points = cards.Sum(CardPoints) + (pisti ? 10 : 0);
            _scores[team] += points;
            _captured[team] += cards.Length;
            _lastCaptureTeam = team;
            _lastCapture = new PistiCaptureView(team, points, pisti);
            _pile.Clear();
            _initialPileCaptured = true;
        }
        else
        {
            _pile.Add(card);
            _lastCapture = null;
        }
        _turn = (_turn + 1) % _players.Length;
        if (_hands.All(hand => hand.Count == 0))
        {
            if (_deckIndex < _deck.Count) Deal();
            else Finish();
        }
    }

    private int EnsureTurn(Guid accountId)
    {
        if (_finished) throw new InvalidOperationException("Oyun tamamlandı.");
        var seat = Array.IndexOf(_players, accountId);
        if (seat < 0) throw new InvalidOperationException("Bu oyunda değilsin.");
        if (seat != _turn) throw new InvalidOperationException("Sıra sende değil.");
        return seat;
    }

    private void Deal()
    {
        foreach (var hand in _hands)
            for (var index = 0; index < 4 && _deckIndex < _deck.Count; index++)
                hand.Add(_deck[_deckIndex++]);
    }

    private void Finish()
    {
        if (_pile.Count > 0)
        {
            _scores[_lastCaptureTeam] += _pile.Sum(CardPoints);
            _captured[_lastCaptureTeam] += _pile.Count;
            _pile.Clear();
        }
        var majorityTeam = _captured[0] == _captured[1] ? -1 : _captured[0] > _captured[1] ? 0 : 1;
        if (majorityTeam >= 0) _scores[majorityTeam] += 3;
        _finished = true;
    }

    private static int CardPoints(PistiCardView card) =>
        card.Rank == 1 || card.Rank == 11 ? 1 :
        card.Id == "clubs-2" ? 2 : card.Id == "diamonds-10" ? 3 : 0;

    private static void Shuffle<T>(IList<T> cards, Func<int, int> nextInt)
    {
        for (var index = cards.Count - 1; index > 0; index--)
        {
            var other = nextInt(index + 1);
            (cards[index], cards[other]) = (cards[other], cards[index]);
        }
    }
}

public sealed class DrawGuessMatch
{
    private static readonly string[] Words =
    [
        "deniz feneri", "bisiklet", "gökkuşağı", "dondurma", "astronot", "şemsiye", "kelebek", "karpuz",
        "uçurtma", "kaplumbağa", "gitar", "tren", "piyano", "volkan", "kaktüs", "penguen",
    ];
    private readonly Guid[] _players;
    private readonly int[] _scores = [0, 0];
    private readonly List<DrawingStrokeView> _strokes = [];
    private readonly HashSet<Guid> _guessed = [];
    private readonly HashSet<string> _usedWords = new(StringComparer.Create(CultureInfo.GetCultureInfo("tr-TR"), true));
    private string _prompt = "";
    private int _round = 1;
    private int _artistIndex;
    private bool _finished;
    private long _roundStartedAt;
    private readonly Func<long> _now;

    public DrawGuessMatch(Guid[] players)
        : this(players, () => DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()) { }

    internal DrawGuessMatch(Guid[] players, Func<long> now)
    {
        if (players.Length is not (2 or 4) || players.Any(player => player == Guid.Empty) || players.Distinct().Count() != players.Length)
            throw new ArgumentException("Çiz & Tahmin için iki veya dört farklı oyuncu gerekir.", nameof(players));
        _players = players;
        _now = now;
        StartRound();
    }

    public DrawGuessMatchView Snapshot(Guid accountId)
    {
        var teamScores = (int[])_scores.Clone();
        var remaining = _finished ? 0 : Math.Max(0, 60 - (int)((_now() - _roundStartedAt) / 1000));
        return new DrawGuessMatchView(_round, _finished ? "finished" : "drawing",
            _players.Select((player, index) => new DrawingPlayerView(player, _players.Length == 2 ? _scores[index] : _scores[index % 2])).ToArray(),
            _players[_artistIndex], _artistIndex % 2, teamScores,
            accountId == _players[_artistIndex] ? _prompt : null, _strokes.ToArray(), _guessed.ToArray(), remaining);
    }

    public void AddStroke(Guid accountId, DrawingStrokeView stroke)
    {
        EnsureArtist(accountId);
        if (stroke is null || stroke.Points is null || stroke.Points.Length is < 1 or > 250 || stroke.Points.Any(point =>
                point is null || !double.IsFinite(point.X) || !double.IsFinite(point.Y) ||
                point.X is < 0 or > 100 || point.Y is < 0 or > 100) ||
            stroke.Color is null || !Regex.IsMatch(stroke.Color, "^#[0-9a-fA-F]{6}$") ||
            !double.IsFinite(stroke.Width) || stroke.Width is < 1 or > 10)
            throw new InvalidOperationException("Çizim verisi geçersiz.");
        if (_strokes.Count >= 100) throw new InvalidOperationException("Çizim sınırına ulaşıldı.");
        _strokes.Add(stroke);
    }

    public void Clear(Guid accountId)
    {
        EnsureArtist(accountId);
        _strokes.Clear();
    }

    public void Guess(Guid accountId, string guess)
    {
        if (_finished) throw new InvalidOperationException("Oyun tamamlandı.");
        var seat = Array.IndexOf(_players, accountId);
        if (_players.Length == 2
            ? seat < 0 || seat == _artistIndex
            : seat < 0 || seat % 2 != _artistIndex % 2 || seat == _artistIndex)
            throw new InvalidOperationException(_players.Length == 2
                ? "Çizeni tahmin edemezsin."
                : "Bu kelimeyi yalnızca takım arkadaşın tahmin edebilir.");
        if (string.IsNullOrWhiteSpace(guess) || guess.Length > 80) throw new InvalidOperationException("Tahmin geçersiz.");
        if (!StringComparer.Create(CultureInfo.GetCultureInfo("tr-TR"), true).Equals(Normalize(guess), _prompt))
            throw new InvalidOperationException("Tahmin doğru değil.");
        if (!_guessed.Add(accountId)) throw new InvalidOperationException("Bu turda zaten tahmin yaptın.");
        if (_players.Length == 2)
        {
            var elapsed = Math.Max(0, _now() - _roundStartedAt);
            var points = Math.Max(10, 100 - (int)(elapsed * 90 / 60_000));
            _scores[seat] += points;
        }
        else _scores[_artistIndex % 2] += 1;
        if (_round >= 8) _finished = true;
        else
        {
            _round++;
            _artistIndex = (_artistIndex + 1) % _players.Length;
            StartRound();
        }
    }

    private void EnsureArtist(Guid accountId)
    {
        if (_finished) throw new InvalidOperationException("Oyun tamamlandı.");
        if (_players[_artistIndex] != accountId) throw new InvalidOperationException("Çizimi yalnızca sıradaki oyuncu yapabilir.");
    }

    private void StartRound()
    {
        _strokes.Clear();
        _guessed.Clear();
        _roundStartedAt = _now();
        var available = Words.Where(word => !_usedWords.Contains(Normalize(word))).ToArray();
        _prompt = available[RandomNumberGenerator.GetInt32(available.Length)];
        _usedWords.Add(Normalize(_prompt));
    }

    private static string Normalize(string value) => value.Trim().ToLower(CultureInfo.GetCultureInfo("tr-TR"));
}

public sealed class TeamQuizMatch
{
    private static readonly (string Category, string Question, string[] Options, int Correct)[] Questions =
    [
        ("DOĞA & BİLİM", "Bir bal arısı, yaşamı boyunca yaklaşık ne kadar bal üretir?", ["Yarım çay kaşığı", "Bir çay kaşığı", "Bir litre", "Bir fincan"], 1),
        ("COĞRAFYA", "Türkiye'nin en uzun nehri hangisidir?", ["Kızılırmak", "Fırat", "Sakarya", "Yeşilırmak"], 0),
        ("BİLİM", "Güneş sistemindeki en büyük gezegen hangisidir?", ["Dünya", "Mars", "Jüpiter", "Venüs"], 2),
        ("SANAT", "Mona Lisa tablosunu kim yapmıştır?", ["Van Gogh", "Leonardo da Vinci", "Picasso", "Monet"], 1),
        ("HAYVANLAR", "Bir örümceğin kaç bacağı vardır?", ["Altı", "Sekiz", "On", "On iki"], 1),
        ("TÜRKİYE", "İstanbul hangi iki kıta üzerinde yer alır?", ["Avrupa ve Asya", "Asya ve Afrika", "Avrupa ve Afrika", "Asya ve Amerika"], 0),
        ("DOĞA", "Dünyanın en büyük okyanusu hangisidir?", ["Atlas", "Hint", "Arktik", "Pasifik"], 3),
        ("BİLİM", "Suyun kimyasal formülü nedir?", ["CO2", "H2O", "O2", "NaCl"], 1),
    ];
    private readonly Guid[] _players;
    private readonly int[] _playerScores;
    private readonly int[] _teamScores = [0, 0];
    private int _questionIndex;
    private int? _answered;
    private bool _finished;

    public TeamQuizMatch(Guid[] players)
    {
        if (players.Length is not (2 or 4) || players.Any(player => player == Guid.Empty) || players.Distinct().Count() != players.Length)
            throw new ArgumentException("Bilgi yarışması için iki veya dört farklı oyuncu gerekir.", nameof(players));
        _players = players;
        _playerScores = new int[players.Length];
    }

    public TeamQuizMatchView Snapshot(Guid accountId)
    {
        var question = Questions[_questionIndex];
        return new TeamQuizMatchView(_questionIndex + 1, _finished ? "finished" : _answered is null ? "answering" : "revealed",
            _players.Select((player, index) => new QuizPlayerView(player, _playerScores[index], player == _players[_questionIndex % _players.Length] && _answered is not null)).ToArray(),
            _players[_questionIndex % _players.Length], (int[])_teamScores.Clone(), question.Category, question.Question, question.Options,
            _answered, _answered is null ? null : question.Correct);
    }

    public void Answer(Guid accountId, int option)
    {
        EnsureTurn(accountId);
        var question = Questions[_questionIndex];
        if (option < 0 || option >= question.Options.Length) throw new InvalidOperationException("Yanıt seçeneği geçersiz.");
        _answered = option;
        if (option == question.Correct)
        {
            var seat = _questionIndex % _players.Length;
            _playerScores[seat]++;
            _teamScores[_players.Length == 2 ? seat : seat % 2]++;
        }
    }

    public void Advance(Guid accountId)
    {
        if (_answered is null) throw new InvalidOperationException("Önce soruyu yanıtla.");
        if (_players[_questionIndex % _players.Length] != accountId) throw new InvalidOperationException("Sonraki soruya yalnızca yanıtlayan oyuncu geçebilir.");
        if (_questionIndex == Questions.Length - 1) _finished = true;
        else { _questionIndex++; _answered = null; }
    }

    private void EnsureTurn(Guid accountId)
    {
        if (_finished || _answered is not null) throw new InvalidOperationException("Bu soru artık yanıtlanamıyor.");
        if (_players[_questionIndex % _players.Length] != accountId) throw new InvalidOperationException("Bu soruda yanıt sırası sende değil.");
    }
}

public sealed class TeamLudoMatch
{
    private static readonly string[] Colors = ["coral", "blue", "green", "gold"];
    private static readonly HashSet<int> SafeSpaces = [0, 8, 13, 21, 26, 34, 39, 47];
    private readonly Guid[] _players;
    private readonly int[][] _tokens = [Enumerable.Repeat(-1, 4).ToArray(), Enumerable.Repeat(-1, 4).ToArray(),
        Enumerable.Repeat(-1, 4).ToArray(), Enumerable.Repeat(-1, 4).ToArray()];
    private int _turn;
    private int? _die;
    private int[] _legalTokens = [];
    private bool _finished;
    private string? _lastMove;

    public TeamLudoMatch(Guid[] players) => _players = players;

    public TeamLudoMatchView Snapshot(Guid accountId)
    {
        var scores = new[] { _tokens[0].Count(value => value == 57) + _tokens[2].Count(value => value == 57),
            _tokens[1].Count(value => value == 57) + _tokens[3].Count(value => value == 57) };
        return new TeamLudoMatchView(
            _players.Select((player, index) => new LudoPlayerView(player, Colors[index],
                _tokens[index].Count(value => value == -1), _tokens[index].Count(value => value == 57), (int[])_tokens[index].Clone())).ToArray(),
            _players[_turn], scores, _die, _finished ? "finished" : _die is null ? "rolling" : "moving",
            (int[])_legalTokens.Clone(), _lastMove);
    }

    public void Roll(Guid accountId)
    {
        EnsureTurn(accountId);
        if (_die is not null) throw new InvalidOperationException("Önce zarla gelen hamleni yap.");
        _die = RandomNumberGenerator.GetInt32(1, 7);
        _legalTokens = _tokens[_turn].Select((progress, index) => (progress, index))
            .Where(item => item.progress == -1 ? _die == 6 : item.progress < 57 && item.progress + _die <= 57)
            .Select(item => item.index).ToArray();
        _lastMove = $"Zar {_die}";
        if (_legalTokens.Length == 0) AdvanceTurn();
    }

    public void Move(Guid accountId, int token)
    {
        EnsureTurn(accountId);
        if (_die is null || !_legalTokens.Contains(token)) throw new InvalidOperationException("Bu taşı zarla oynayamazsın.");
        var roll = _die.Value;
        var oldProgress = _tokens[_turn][token];
        var nextProgress = oldProgress == -1 ? 0 : oldProgress + roll;
        _tokens[_turn][token] = nextProgress;
        var captured = 0;
        if (nextProgress < 52)
        {
            var boardPosition = (_turn * 13 + nextProgress) % 52;
            if (!SafeSpaces.Contains(boardPosition))
            {
                for (var opponent = 0; opponent < 4; opponent++)
                {
                    if (opponent % 2 == _turn % 2) continue;
                    for (var otherToken = 0; otherToken < 4; otherToken++)
                    {
                        var progress = _tokens[opponent][otherToken];
                        if (progress >= 0 && progress < 52 && (opponent * 13 + progress) % 52 == boardPosition)
                        { _tokens[opponent][otherToken] = -1; captured++; }
                    }
                }
            }
        }
        _lastMove = captured > 0 ? $"{Colors[_turn]} taşı rakip taşı yakaladı." : $"{Colors[_turn]} taşı ilerledi.";
        if (_tokens[0].All(value => value == 57) && _tokens[2].All(value => value == 57) ||
            _tokens[1].All(value => value == 57) && _tokens[3].All(value => value == 57))
        { _finished = true; _die = null; _legalTokens = []; }
        else if (roll == 6) { _die = null; _legalTokens = []; }
        else AdvanceTurn();
    }

    private void EnsureTurn(Guid accountId)
    {
        if (_finished) throw new InvalidOperationException("Oyun tamamlandı.");
        if (_players[_turn] != accountId) throw new InvalidOperationException("Sıra sende değil.");
    }

    private void AdvanceTurn()
    {
        _turn = (_turn + 1) % 4;
        _die = null;
        _legalTokens = [];
    }
}

public sealed class WordChainMatch
{
    private readonly Guid[] _players;
    private readonly int[] _scores = [0, 0];
    private readonly int[] _playedBy = new int[4];
    private readonly HashSet<string> _used = new(StringComparer.Create(CultureInfo.GetCultureInfo("tr-TR"), true));
    private readonly List<WordChainEntry> _recent = [];
    private int _turn;
    private string _currentWord;
    private bool _finished;

    public WordChainMatch(Guid[] players)
    {
        _players = players;
        _currentWord = "karpuz";
        _used.Add(_currentWord);
        _recent.Add(new WordChainEntry("karpuz", players[0], true));
        _playedBy[0] = 1;
    }

    public WordChainMatchView Snapshot(Guid accountId) => new(
        _players.Select((player, index) => new WordChainPlayerView(player, _playedBy[index], _playedBy[index])).ToArray(),
        _players[_turn], (int[])_scores.Clone(), _currentWord, _currentWord[^1].ToString(),
        _recent.TakeLast(8).ToArray(), _finished ? "finished" : "playing");

    public void Submit(Guid accountId, string word)
    {
        if (_finished) throw new InvalidOperationException("Oyun tamamlandı.");
        var seat = Array.IndexOf(_players, accountId);
        if (seat < 0) throw new InvalidOperationException("Bu oyunda değilsin.");
        if (seat != _turn) throw new InvalidOperationException("Sıra sende değil.");
        var normalized = Normalize(word);
        var comparer = StringComparer.Create(CultureInfo.GetCultureInfo("tr-TR"), true);
        if (normalized.Length is < 2 or > 40 || !TurkishWordBank.Contains(normalized))
            throw new InvalidOperationException("Bu kelime yerel Türkçe sözlükte bulunamadı.");
        if (!comparer.Equals(normalized[..1], _currentWord[^1].ToString()))
            throw new InvalidOperationException($"Kelime “{_currentWord[^1]}” harfiyle başlamalı.");
        if (!_used.Add(normalized)) throw new InvalidOperationException("Bu kelime daha önce kullanıldı.");
        _currentWord = normalized;
        _recent.Add(new WordChainEntry(word.Trim(), accountId, true));
        _playedBy[seat]++;
        _scores[seat % 2]++;
        if (_recent.Count >= 30) _finished = true;
        else _turn = (_turn + 1) % 4;
    }

    private static string Normalize(string? word)
    {
        if (string.IsNullOrWhiteSpace(word)) return "";
        var trimmed = word.Trim().ToLower(CultureInfo.GetCultureInfo("tr-TR"));
        return Regex.IsMatch(trimmed, "^[a-zçğıöşü]+$", RegexOptions.CultureInvariant) ? trimmed : "";
    }
}

public static class TurkishWordBank
{
    private static readonly HashSet<string> Words = new(StringComparer.Create(CultureInfo.GetCultureInfo("tr-TR"), true))
    {
        "abajur", "abanoz", "abi", "abide", "abla", "acele", "acemi", "acı", "açacak", "açelya", "açlık",
        "adam", "adalet", "adım", "adres", "afiş", "ağaç", "ağız", "ahşap", "aile", "akıl", "akşam", "alışveriş",
        "anahtar", "anne", "araba", "armut", "arpa", "arı", "asansör", "aslan", "asker", "askı", "at", "ateş",
        "avlu", "ay", "ayak", "ayna", "ayran", "azim", "baba", "bahar", "bahçe", "bal", "balık", "bardak",
        "baş", "başak", "başarı", "bavul", "baykuş", "bebek", "bekçi", "belge", "benek", "bere", "besin",
        "beyaz", "bez", "bıçak", "biber", "bisiklet", "bitki", "böcek", "börek", "bulut", "burun", "buz",
        "cadde", "cam", "can", "cayır", "ceket", "cep", "cevap", "ceviz", "cilt", "cimri", "civciv", "coğrafya",
        "çadır", "çakıl", "çanta", "çay", "çekirdek", "çekiç", "çember", "çene", "çerçeve", "çevre", "çınar",
        "çizgi", "çocuk", "çorap", "çorba", "dağ", "dalga", "damla", "dans", "defter", "değirmen", "deniz",
        "dere", "dergi", "diken", "dil", "dilek", "din", "diz", "doğa", "domates", "don", "dost", "duvar",
        "duman", "dünya", "dürbün", "ekmek", "ekran", "el", "elma", "emanet", "emek", "engel", "erik", "eşek",
        "et", "etek", "ev", "evren", "fare", "fener", "fırça", "fırın", "fidan", "fikir", "fil", "film", "fincan",
        "fırtına", "fok", "forma", "fotoğraf", "fren", "futbol", "füze", "gemi", "genç", "gergef", "geyik",
        "gezegen", "gitar", "göl", "gömlek", "gök", "gökkuşağı", "gölge", "göz", "gözlük", "gül", "güneş",
        "güvercin", "haber", "hacı", "hafta", "halı", "halka", "hamur", "harita", "hasat", "hava", "havlu",
        "hayal", "hayat", "hayvan", "hedef", "heyecan", "hindi", "hoca", "horoz", "ırmak", "ıslak", "ızgara",
        "iğne", "iklim", "ilçe", "incir", "inek", "insan", "ip", "iplik", "iş", "işçi", "ışık", "iz", "jilet",
        "judo", "kabak", "kabuk", "kaçak", "kadın", "kahve", "kalem", "kalp", "kamyon", "kapı", "kaplan",
        "kaplumbağa", "kar", "karınca", "karpuz", "kart", "kasa", "kasap", "kaşık", "kavun", "kayak", "kayısı",
        "kedi", "kelebek", "kemik", "kereviz", "kestane", "keçi", "kıraç", "kırmızı", "kış", "kıyı", "kitap",
        "kivi", "koku", "kol", "koltuk", "konak", "konser", "korku", "koşu", "kovan", "koyun", "köprü",
        "köpek", "köy", "kravat", "krem", "kristal", "kroki", "kule", "kulak", "kum", "kumaş", "kurabiye",
        "kurt", "kuş", "kutu", "kuyruk", "kuzu", "kürek", "kütüphane", "labirent", "lamba", "leblebi", "leke",
        "limon", "limonata", "lira", "lokanta", "lodos", "lütfen", "macera", "mahalle", "makas", "makarna",
        "makas", "martı", "masa", "masal", "matematik", "maymun", "melek", "merak", "merdiven", "merkez",
        "mermer", "meydan", "meyve", "mızrak", "misafir", "mısır", "misket", "model", "motor", "müze", "nabız",
        "nağme", "nakış", "nar", "nasihat", "nefes", "nehir", "nem", "nerede", "nesil", "nesne", "neşe", "niyet",
        "nişan", "nokta", "orman", "oyun", "ödev", "öğrenci", "öğretmen", "öksürük", "ölçü", "ömür", "önlük",
        "ördek", "örnek", "örtü", "öykü", "özlem", "pabuç", "pahalı", "paket", "palto", "panda", "papatya",
        "para", "park", "parmak", "pasta", "patates", "patika", "pazar", "pencere", "penguen", "perde",
        "pergel", "peynir", "pide", "pil", "pilot", "pipo", "pirinç", "piyano", "piyasa", "plan", "plaj",
        "posta", "portakal", "porsuk", "prens", "prenses", "pul", "pusula", "radyo", "raf", "rakam", "randevu",
        "rapor", "resim", "robot", "roket", "roman", "rüya", "sabun", "saç", "sahil", "sahne", "sakin", "sakız",
        "salata", "salıncak", "sandalye", "sarı", "sarma", "saat", "satranç", "saz", "sebze", "sepet", "serçe",
        "sevgi", "sıcak", "simit", "sinema", "sinek", "sirke", "siyah", "soğan", "sofra", "soğuk", "sokak",
        "somun", "sonbahar", "soru", "sözlük", "spor", "su", "sucuk", "suluk", "süpürge", "sürpriz", "süt",
        "şair", "şaka", "şapka", "şarkı", "şato", "şeftali", "şeker", "şelale", "şemsiye", "şerit", "şişe",
        "şoför", "şömine", "şubat", "şükür", "tabak", "tablo", "tahıl", "takım", "takvim", "talih", "tamir",
        "tarih", "tarla", "tartı", "taş", "tavşan", "tavuk", "tebeşir", "tekerlek", "telefon", "televizyon",
        "teleskop", "tembel", "temiz", "teneke", "terazi", "terlik", "ters", "teslim", "testi", "tırtıl",
        "tırnak", "tohum", "top", "toprak", "torba", "tren", "triko", "tuhaf", "turşu", "tutku", "tuval",
        "uçak", "uçurtma", "ufuk", "umut", "usta", "uzay", "üzüm", "vakit", "valiz", "vapur", "vazo", "vecize",
        "vergi", "vezne", "vida", "video", "vitrin", "viyadük", "vücut", "yağ", "yağmur", "yalan", "yaprak",
        "yarış", "yastık", "yatak", "yavru", "yaz", "yazar", "yemek", "yengeç", "yıldız", "yılan", "yol", "yorgan",
        "yüz", "yüzük", "zambak", "zarf", "zebra", "zeytin", "zil", "zincir", "ziyaret", "zor", "zürafa"
    };

    public static bool Contains(string word) => Words.Contains(word);
}
