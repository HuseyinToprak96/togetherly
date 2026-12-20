namespace WatchTogether.Api.Realtime;

public sealed record Okey101MatchView(
    int RoundNumber,
    int CompletedRounds,
    bool Finished,
    int[] PlayerScores,
    int[] TeamScores,
    Okey101RoundView Round);

public sealed class Okey101Match
{
    public const int RoundCount = 5;

    private readonly object _sync = new();
    private readonly Guid[] _players;
    private readonly int _firstPlayer;
    private readonly int[] _scores = new int[4];
    private readonly Func<int, int>? _random;
    private readonly Okey101Ruleset _rules;
    private int _completedRounds;
    private Okey101Round _round;

    public Okey101Match(IReadOnlyList<Guid> players, int firstPlayer, Okey101Ruleset? rules = null)
    {
        _rules = rules ?? new();
        _round = new Okey101Round(players, firstPlayer, System.Security.Cryptography.RandomNumberGenerator.GetInt32, _rules);
        _players = players.ToArray();
        _firstPlayer = firstPlayer;
    }

    internal Okey101Match(IReadOnlyList<Guid> players, int firstPlayer, Func<int, int> random, Okey101Ruleset? rules = null)
    {
        _rules = rules ?? new();
        _round = new Okey101Round(players, firstPlayer, random, _rules);
        _players = players.ToArray();
        _firstPlayer = firstPlayer;
        _random = random;
    }

    public Okey101Round CurrentRound
    {
        get { lock (_sync) return _round; }
    }

    public Okey101MatchView Snapshot(Guid accountId)
    {
        lock (_sync)
        {
            var round = _players.Contains(accountId) ? _round.Snapshot(accountId) : _round.SpectatorSnapshot();
            return new Okey101MatchView(
                Math.Min(_completedRounds + 1, _rules.Rounds), _completedRounds, _completedRounds == _rules.Rounds,
                (int[])_scores.Clone(), [_scores[0] + _scores[2], _scores[1] + _scores[3]], round);
        }
    }

    public void AdvanceRound(Guid accountId)
    {
        lock (_sync)
        {
            if (_completedRounds == _rules.Rounds) throw new InvalidOperationException("Karşılaşma sona erdi.");
            var view = _round.Snapshot(accountId);
            if (!view.Finished || view.PlayerScores is null) throw new InvalidOperationException("El henüz bitmedi.");
            var nextCompleted = _completedRounds + 1;
            Okey101Round? next = null;
            if (nextCompleted < _rules.Rounds)
            {
                var firstPlayer = (_firstPlayer + nextCompleted) % 4;
                next = _random is null
                    ? new Okey101Round(_players, firstPlayer, System.Security.Cryptography.RandomNumberGenerator.GetInt32, _rules)
                    : new Okey101Round(_players, firstPlayer, _random, _rules);
            }
            for (var seat = 0; seat < 4; seat++) _scores[seat] += view.PlayerScores[seat];
            _completedRounds = nextCompleted;
            if (next is not null) _round = next;
        }
    }
}
