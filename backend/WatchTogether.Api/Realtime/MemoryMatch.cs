namespace WatchTogether.Api.Realtime;

public sealed record MemoryCard(int? Value, bool Matched);
public sealed record MemoryMatchSnapshot(
    Guid[] Players, MemoryCard[] Cards, int[] Scores, int Turn,
    bool Waiting, bool Finished, int? Winner);
public sealed record MemoryMatchCheckpoint(
    Guid[] Players, int[] Cards, bool[] Matched, int[] Scores, int[] Revealed, int Turn);

public sealed class MemoryMatch
{
    private const int PairCount = 10;
    private readonly Guid[] _players;
    private readonly int[] _cards;
    private readonly bool[] _matched = new bool[PairCount * 2];
    private readonly int[] _scores = new int[2];
    private readonly List<int> _revealed = [];
    private int _turn;

    public MemoryMatch(Guid first, Guid second, Func<int, int> random)
    {
        _players = [first, second];
        _cards = Enumerable.Range(0, PairCount).SelectMany(value => new[] { value, value }).ToArray();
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
            checkpoint.Cards.Length != PairCount * 2 || checkpoint.Matched.Length != PairCount * 2 ||
            checkpoint.Scores.Length != 2 || checkpoint.Scores.Any(score => score < 0) ||
            checkpoint.Scores.Sum() > PairCount || checkpoint.Turn is < 0 or > 1 ||
            checkpoint.Revealed.Length > 2 || checkpoint.Revealed.Distinct().Count() != checkpoint.Revealed.Length ||
            checkpoint.Revealed.Any(index => index < 0 || index >= PairCount * 2) ||
            checkpoint.Cards.Any(card => card < 0 || card >= PairCount) ||
            Enumerable.Range(0, PairCount).Any(value => checkpoint.Cards.Count(card => card == value) != 2) ||
            checkpoint.Revealed.Any(index => checkpoint.Matched[index]) ||
            checkpoint.Matched.Count(matched => matched) != checkpoint.Scores.Sum() * 2)
            throw new InvalidDataException("Kaydedilmiş Eşini Bul oyunu geçersiz.");
        _players = (Guid[])checkpoint.Players.Clone();
        _cards = (int[])checkpoint.Cards.Clone();
        Array.Copy(checkpoint.Matched, _matched, _matched.Length);
        Array.Copy(checkpoint.Scores, _scores, _scores.Length);
        _revealed.AddRange(checkpoint.Revealed);
        _turn = checkpoint.Turn;
        if (_revealed.Count == 2 && _cards[_revealed[0]] != _cards[_revealed[1]])
            HideMismatch();
    }

    public static MemoryMatch Restore(MemoryMatchCheckpoint checkpoint) => new(checkpoint);

    public MemoryMatchCheckpoint Checkpoint() => new(
        (Guid[])_players.Clone(), (int[])_cards.Clone(), (bool[])_matched.Clone(),
        (int[])_scores.Clone(), _revealed.ToArray(), _turn);

    public MemoryMatchSnapshot Snapshot()
    {
        var finished = _scores.Sum() == PairCount;
        var winner = finished && _scores[0] != _scores[1] ? (_scores[0] > _scores[1] ? 0 : 1) : (int?)null;
        return new MemoryMatchSnapshot(
            (Guid[])_players.Clone(),
            _cards.Select((value, index) => new MemoryCard(
                _matched[index] || _revealed.Contains(index) ? value : null, _matched[index])).ToArray(),
            (int[])_scores.Clone(), _turn, _revealed.Count == 2, finished, winner);
    }

    public bool Flip(Guid player, int index)
    {
        if (_scores.Sum() == PairCount) throw new InvalidOperationException("Oyun sona erdi.");
        if (_players[_turn] != player) throw new InvalidOperationException("Sıra sende değil.");
        if (_revealed.Count == 2) throw new InvalidOperationException("Kartların kapanmasını bekle.");
        if (index < 0 || index >= _cards.Length || _matched[index] || _revealed.Contains(index))
            throw new InvalidOperationException("Bu kart açılamaz.");

        _revealed.Add(index);
        if (_revealed.Count < 2) return false;
        if (_cards[_revealed[0]] != _cards[_revealed[1]]) return true;

        foreach (var card in _revealed) _matched[card] = true;
        _scores[_turn]++;
        _revealed.Clear();
        return false;
    }

    public void HideMismatch()
    {
        if (_revealed.Count != 2) throw new InvalidOperationException("Kapatılacak kart yok.");
        _revealed.Clear();
        _turn = 1 - _turn;
    }
}
