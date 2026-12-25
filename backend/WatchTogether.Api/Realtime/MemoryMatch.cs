namespace WatchTogether.Api.Realtime;

public sealed record MemoryCard(int? Value, bool Matched);
public sealed record MemoryMatchSnapshot(
    Guid[] Players, MemoryCard[] Cards, int[] Scores, int Turn,
    bool Waiting, bool Finished, int? Winner, long? RoundEndsAt = null, long? TurnEndsAt = null);
public sealed record MemoryMatchCheckpoint(
    Guid[] Players, int[] Cards, bool[] Matched, int[] Scores, int[] Revealed, int Turn,
    long? RoundEndsAt = null, bool TimedOut = false, long? TurnEndsAt = null);

public sealed class MemoryMatch
{
    private const int PairCount = 8;
    private readonly Guid[] _players;
    private readonly int[] _cards;
    private readonly bool[] _matched;
    private readonly int[] _scores = new int[2];
    private readonly List<int> _revealed = [];
    private long? _roundEndsAt;
    private long? _turnEndsAt;
    public const int TurnDurationSeconds = 20;
    private bool _timedOut;
    private int _turn;

    public MemoryMatch(Guid first, Guid second, Func<int, int> random, int startingTurn = 0)
    {
        if (startingTurn is < 0 or > 1) throw new ArgumentOutOfRangeException(nameof(startingTurn));
        _players = [first, second];
        _turn = startingTurn;
        _cards = Enumerable.Range(0, PairCount).SelectMany(value => new[] { value, value }).ToArray();
        _matched = new bool[_cards.Length];
        StartRound(MemoryMatchSettingsService.Defaults.RoundDurationSeconds);
        for (var i = _cards.Length - 1; i > 0; i--)
        {
            var j = random(i + 1);
            (_cards[i], _cards[j]) = (_cards[j], _cards[i]);
        }
    }

    private MemoryMatch(MemoryMatchCheckpoint checkpoint)
    {
        if (checkpoint is null || checkpoint.Players is null || checkpoint.Cards is null ||
            checkpoint.Matched is null || checkpoint.Scores is null || checkpoint.Revealed is null ||
            checkpoint.Players.Length != 2 || checkpoint.Players[0] == Guid.Empty ||
            checkpoint.Players[1] == Guid.Empty || checkpoint.Players[0] == checkpoint.Players[1] ||
            checkpoint.Cards.Length is not (16 or 20) || checkpoint.Matched.Length != checkpoint.Cards.Length ||
            checkpoint.Scores.Length != 2 || checkpoint.Scores.Any(score => score < 0) ||
            checkpoint.Scores.Sum() > checkpoint.Cards.Length / 2 || checkpoint.Turn is < 0 or > 1 ||
            checkpoint.Revealed.Length > 2 || checkpoint.Revealed.Distinct().Count() != checkpoint.Revealed.Length ||
            checkpoint.Revealed.Any(index => index < 0 || index >= checkpoint.Cards.Length) ||
            checkpoint.Cards.Any(card => card < 0 || card >= checkpoint.Cards.Length / 2) ||
            Enumerable.Range(0, checkpoint.Cards.Length / 2).Any(value => checkpoint.Cards.Count(card => card == value) != 2) ||
            checkpoint.Revealed.Any(index => checkpoint.Matched[index]) ||
            checkpoint.Matched.Count(matched => matched) != checkpoint.Scores.Sum() * 2)
            throw new InvalidDataException("Kaydedilmiş Eşini Bul oyunu geçersiz.");
        _players = (Guid[])checkpoint.Players.Clone();
        _cards = (int[])checkpoint.Cards.Clone();
        _matched = (bool[])checkpoint.Matched.Clone();
        Array.Copy(checkpoint.Scores, _scores, _scores.Length);
        _revealed.AddRange(checkpoint.Revealed);
        _turn = checkpoint.Turn;
        _roundEndsAt = checkpoint.RoundEndsAt ??
            DateTimeOffset.UtcNow.AddSeconds(MemoryMatchSettingsService.Defaults.RoundDurationSeconds).ToUnixTimeMilliseconds();
        _timedOut = checkpoint.TimedOut;
        _turnEndsAt = checkpoint.TurnEndsAt ?? Now() + TurnDurationSeconds * 1000L;
        if (_revealed.Count == 2 && _cards[_revealed[0]] != _cards[_revealed[1]])
            HideMismatch();
    }

    public static MemoryMatch Restore(MemoryMatchCheckpoint checkpoint) => new(checkpoint);

    public MemoryMatchCheckpoint Checkpoint() => new(
        (Guid[])_players.Clone(), (int[])_cards.Clone(), (bool[])_matched.Clone(),
        (int[])_scores.Clone(), _revealed.ToArray(), _turn, _roundEndsAt, _timedOut, _turnEndsAt);

    private static long Now() => DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();

    public void StartRound(int durationSeconds)
    {
        if (!MemoryMatchSettingsService.IsValid(new MemoryMatchSettings(durationSeconds)))
            throw new ArgumentOutOfRangeException(nameof(durationSeconds));
        if (_timedOut || _scores.Sum() == _cards.Length / 2)
            throw new InvalidOperationException("Tur zaten sona erdi.");
        _roundEndsAt = DateTimeOffset.UtcNow.AddSeconds(durationSeconds).ToUnixTimeMilliseconds();
        _turnEndsAt = Now() + TurnDurationSeconds * 1000L;
    }

    public bool ExpireRound(long now)
    {
        if (_timedOut || _scores.Sum() == _cards.Length / 2 || _roundEndsAt is not { } endsAt || now < endsAt)
            return false;
        _timedOut = true;
        _revealed.Clear();
        return true;
    }

    public MemoryMatchSnapshot Snapshot()
    {
        var finished = _timedOut || _scores.Sum() == _cards.Length / 2;
        var winner = finished && _scores[0] != _scores[1] ? (_scores[0] > _scores[1] ? 0 : 1) : (int?)null;
        return new MemoryMatchSnapshot(
            (Guid[])_players.Clone(),
            _cards.Select((value, index) => new MemoryCard(
                _matched[index] || _revealed.Contains(index) ? value : null, _matched[index])).ToArray(),
            (int[])_scores.Clone(), _turn, _revealed.Count == 2, finished, winner, _roundEndsAt,
            finished || _revealed.Count == 2 ? null : _turnEndsAt);
    }

    public bool Flip(Guid player, int index)
    {
        if (_timedOut || _scores.Sum() == _cards.Length / 2) throw new InvalidOperationException("Oyun sona erdi.");
        if (_roundEndsAt is { } endsAt && DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() >= endsAt)
            throw new InvalidOperationException("Tur süresi doldu.");
        if (_players[_turn] != player) throw new InvalidOperationException("Sıra sende değil.");
        if (_turnEndsAt is { } turnEndsAt && Now() >= turnEndsAt)
            throw new InvalidOperationException("Hamle süresi doldu.");
        if (_revealed.Count == 2) throw new InvalidOperationException("Kartların kapanmasını bekle.");
        if (index < 0 || index >= _cards.Length || _matched[index] || _revealed.Contains(index))
            throw new InvalidOperationException("Bu kart açılamaz.");

        _revealed.Add(index);
        if (_revealed.Count < 2) return false;
        if (_cards[_revealed[0]] != _cards[_revealed[1]]) return true;

        foreach (var card in _revealed) _matched[card] = true;
        _scores[_turn]++;
        _revealed.Clear();
        _turnEndsAt = Now() + TurnDurationSeconds * 1000L;
        return false;
    }

    public bool AutoFlip(long now, Func<int, int> random, out bool mismatch)
    {
        mismatch = false;
        if (_timedOut || _scores.Sum() == _cards.Length / 2 || _revealed.Count == 2 ||
            _turnEndsAt is not { } deadline || now < deadline ||
            _roundEndsAt is { } roundEnd && now >= roundEnd) return false;
        while (_revealed.Count < 2)
        {
            var available = Enumerable.Range(0, _cards.Length)
                .Where(index => !_matched[index] && !_revealed.Contains(index)).ToArray();
            _revealed.Add(available[random(available.Length)]);
        }
        mismatch = _cards[_revealed[0]] != _cards[_revealed[1]];
        if (!mismatch)
        {
            foreach (var card in _revealed) _matched[card] = true;
            _scores[_turn]++;
            _revealed.Clear();
            _turnEndsAt = now + TurnDurationSeconds * 1000L;
        }
        return true;
    }

    public void HideMismatch()
    {
        if (_revealed.Count != 2) throw new InvalidOperationException("Kapatılacak kart yok.");
        _revealed.Clear();
        _turn = 1 - _turn;
        _turnEndsAt = Now() + TurnDurationSeconds * 1000L;
    }
}
