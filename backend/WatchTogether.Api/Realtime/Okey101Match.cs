namespace WatchTogether.Api.Realtime;

public sealed record Okey101MatchView(
    int RoundNumber,
    int CompletedRounds,
    bool Finished,
    int[] PlayerScores,
    int[] TeamScores,
    Okey101RoundView Round,
    int[]? TeamWins = null,
    bool BestOfThree = false);

public sealed class Okey101Match
{
    public const int RoundCount = 5;

    private readonly object _sync = new();
    private readonly Guid[] _players;
    private readonly int _firstPlayer;
    private readonly int[] _scores = new int[4];
    private readonly Func<int, int>? _random;
    private readonly Okey101Ruleset _rules;
    private readonly bool _bestOfThree;
    private readonly int[] _teamWins = new int[2];
    private bool _matchFinished;
    private int _completedRounds;
    private Okey101Round _round;

    public Okey101Match(IReadOnlyList<Guid> players, int firstPlayer, Okey101Ruleset? rules = null,
        bool bestOfThree = false)
    {
        _rules = rules ?? new();
        _bestOfThree = bestOfThree;
        _round = new Okey101Round(players, firstPlayer, System.Security.Cryptography.RandomNumberGenerator.GetInt32, _rules);
        _players = players.ToArray();
        _firstPlayer = firstPlayer;
    }

    internal Okey101Match(IReadOnlyList<Guid> players, int firstPlayer, Func<int, int> random,
        Okey101Ruleset? rules = null, bool bestOfThree = false)
    {
        _rules = rules ?? new();
        _bestOfThree = bestOfThree;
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
                _bestOfThree ? (_matchFinished ? _completedRounds : _completedRounds + 1) :
                    Math.Min(_completedRounds + 1, _rules.Rounds),
                _completedRounds,
                _bestOfThree ? _matchFinished : _completedRounds == _rules.Rounds,
                (int[])_scores.Clone(), [_scores[0] + _scores[2], _scores[1] + _scores[3]], round,
                _bestOfThree ? (int[])_teamWins.Clone() : null, _bestOfThree);
        }
    }

    public void AdvanceRound(Guid accountId)
    {
        lock (_sync)
        {
            if (_bestOfThree ? _matchFinished : _completedRounds == _rules.Rounds)
                throw new InvalidOperationException("Karşılaşma sona erdi.");
            var view = _round.Snapshot(accountId);
            if (!view.Finished || view.PlayerScores is null) throw new InvalidOperationException("El henüz bitmedi.");
            var nextCompleted = _completedRounds + 1;
            Okey101Round? next = null;
            if (_bestOfThree)
            {
                var teamZeroScore = view.PlayerScores[0] + view.PlayerScores[2];
                var teamOneScore = view.PlayerScores[1] + view.PlayerScores[3];
                if (teamZeroScore != teamOneScore)
                {
                    var winningTeam = teamZeroScore < teamOneScore ? 0 : 1;
                    _teamWins[winningTeam]++;
                    _matchFinished = _teamWins[winningTeam] == 2;
                }
            }
            if ((!_bestOfThree && nextCompleted < _rules.Rounds) ||
                (_bestOfThree && !_matchFinished))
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
