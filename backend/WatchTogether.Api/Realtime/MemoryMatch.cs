namespace WatchTogether.Api.Realtime;

public sealed record MemoryCard(int? Value, bool Matched);
public sealed record MemoryMatchSnapshot(
    Guid[] Players, MemoryCard[] Cards, int[] Scores, int Turn,
    bool Waiting, bool Finished, int? Winner);

public sealed class MemoryMatch
{
    private const int PairCount = 18;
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
