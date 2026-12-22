namespace WatchTogether.Api.Realtime;

public sealed record BackgammonMove(int From, int To, int Die);
public sealed record BackgammonSnapshot(
    Guid[] Players, int[] Board, int[] Bar, int[] Off, int Turn,
    int[] Dice, int[] LastRoll, int? Winner, bool Mars, string Message,
    BackgammonMove[] LegalMoves);

public sealed class Backgammon
{
    private readonly Guid[] _players;
    private int[] _board = new int[24];
    private int[] _bar = new int[2];
    private int[] _off = new int[2];
    private int _turn;
    private readonly List<int> _dice = [];
    private int[] _lastRoll = [];
    private int? _winner;
    private string _message = "";

    public Backgammon(Guid first, Guid second, Func<int> roll)
    {
        _players = [first, second];
        _board[23] = 2; _board[12] = 5; _board[7] = 3; _board[5] = 5;
        _board[0] = -2; _board[11] = -5; _board[16] = -3; _board[18] = -5;
        int a, b;
        do { a = roll(); b = roll(); } while (a == b);
        _turn = a > b ? 0 : 1;
        _lastRoll = [a, b];
        _dice.AddRange(_lastRoll);
        _message = "Açılış zarları atıldı.";
    }

    private Backgammon(BackgammonSnapshot snapshot)
    {
        if (snapshot is null || snapshot.Players is null || snapshot.Board is null ||
            snapshot.Bar is null || snapshot.Off is null || snapshot.Dice is null ||
            snapshot.LastRoll is null || snapshot.Message is null ||
            snapshot.Players.Length != 2 || snapshot.Players[0] == Guid.Empty ||
            snapshot.Players[1] == Guid.Empty || snapshot.Players[0] == snapshot.Players[1] ||
            snapshot.Board.Length != 24 || snapshot.Bar.Length != 2 || snapshot.Off.Length != 2 ||
            snapshot.Turn is < 0 or > 1 || snapshot.Dice.Any(die => die is < 1 or > 6) ||
            snapshot.LastRoll.Length is not (0 or 2) ||
            snapshot.LastRoll.Any(die => die is < 1 or > 6) ||
            snapshot.Winner is < 0 or > 1)
            throw new InvalidDataException("Kaydedilmiş tavla oyunu geçersiz.");
        _players = (Guid[])snapshot.Players.Clone();
        _board = (int[])snapshot.Board.Clone();
        _bar = (int[])snapshot.Bar.Clone();
        _off = (int[])snapshot.Off.Clone();
        _turn = snapshot.Turn;
        _dice.AddRange(snapshot.Dice);
        _lastRoll = (int[])snapshot.LastRoll.Clone();
        _winner = snapshot.Winner;
        _message = snapshot.Message;
    }

    public static Backgammon Restore(BackgammonSnapshot snapshot) => new(snapshot);

    public BackgammonSnapshot Snapshot() => new(
        (Guid[])_players.Clone(), (int[])_board.Clone(), (int[])_bar.Clone(),
        (int[])_off.Clone(), _turn, _dice.ToArray(), (int[])_lastRoll.Clone(),
        _winner, _winner is { } winner && _off[1 - winner] == 0, _message,
        LegalMoves());

    public void Roll(Guid player, Func<int> roll)
    {
        EnsureTurn(player);
        if (_dice.Count != 0) throw new InvalidOperationException("Önce zarlarını oynamalısın.");
        var first = roll();
        var second = roll();
        _lastRoll = [first, second];
        _dice.Add(first);
        _dice.Add(second);
        if (first == second) { _dice.Add(first); _dice.Add(first); }
        _message = "Zarlar atıldı.";
        FinishTurnIfNeeded();
    }

    public void Move(Guid player, int from, int to, int die)
    {
        EnsureTurn(player);
        var move = new BackgammonMove(from, to, die);
        if (!LegalMoves().Contains(move)) throw new InvalidOperationException("Bu hamle kurallara uygun değil.");
        Apply(_board, _bar, _off, _turn, move);
        _dice.Remove(die);
        if (_off[_turn] == 15)
        {
            _winner = _turn;
            _dice.Clear();
            _message = _off[1 - _turn] == 0 ? "Mars!" : "Oyun tamamlandı.";
            return;
        }
        _message = "Hamle yapıldı.";
        FinishTurnIfNeeded();
    }

    private void EnsureTurn(Guid player)
    {
        if (_winner is not null) throw new InvalidOperationException("Oyun sona erdi.");
        if (_players[_turn] != player) throw new InvalidOperationException("Sıra sende değil.");
    }

    private void FinishTurnIfNeeded()
    {
        if (_dice.Count > 0 && LegalMoves().Length > 0) return;
        if (_dice.Count > 0) _message = "Oynanabilecek hamle kalmadı; sıra geçti.";
        _dice.Clear();
        _turn = 1 - _turn;
    }

    private BackgammonMove[] LegalMoves()
    {
        if (_winner is not null || _dice.Count == 0) return [];
        var candidates = new List<(BackgammonMove Move, int Count)>();
        foreach (var die in _dice.Distinct())
        {
            foreach (var move in SingleMoves(_board, _bar, _off, _turn, die))
            {
                var board = (int[])_board.Clone();
                var bar = (int[])_bar.Clone();
                var off = (int[])_off.Clone();
                Apply(board, bar, off, _turn, move);
                var remaining = new List<int>(_dice);
                remaining.Remove(die);
                candidates.Add((move, 1 + MaxMoves(board, bar, off, _turn, remaining)));
            }
        }
        if (candidates.Count == 0) return [];
        var maximum = candidates.Max(candidate => candidate.Count);
        var legal = candidates.Where(candidate => candidate.Count == maximum);
        if (maximum == 1 && _dice.Distinct().Count() > 1)
        {
            var highest = legal.Max(candidate => candidate.Move.Die);
            legal = legal.Where(candidate => candidate.Move.Die == highest);
        }
        return legal.Select(candidate => candidate.Move).Distinct().ToArray();
    }

    private static int MaxMoves(int[] board, int[] bar, int[] off, int player, List<int> dice)
    {
        var maximum = 0;
        foreach (var die in dice.Distinct())
        {
            foreach (var move in SingleMoves(board, bar, off, player, die))
            {
                var nextBoard = (int[])board.Clone();
                var nextBar = (int[])bar.Clone();
                var nextOff = (int[])off.Clone();
                Apply(nextBoard, nextBar, nextOff, player, move);
                var remaining = new List<int>(dice);
                remaining.Remove(die);
                maximum = Math.Max(maximum, 1 + MaxMoves(nextBoard, nextBar, nextOff, player, remaining));
            }
        }
        return maximum;
    }

    private static IEnumerable<BackgammonMove> SingleMoves(int[] board, int[] bar, int[] off, int player, int die)
    {
        var sign = player == 0 ? 1 : -1;
        if (bar[player] > 0)
        {
            var target = player == 0 ? 24 - die : die - 1;
            if (board[target] * sign >= -1) yield return new BackgammonMove(24, target, die);
            yield break;
        }
        var canBearOff = off[player] + Enumerable.Range(player == 0 ? 0 : 18, 6)
            .Sum(index => Math.Max(0, board[index] * sign)) == 15;
        for (var from = 0; from < 24; from++)
        {
            if (board[from] * sign <= 0) continue;
            var target = from + (player == 0 ? -die : die);
            if (target is >= 0 and < 24)
            {
                if (board[target] * sign >= -1) yield return new BackgammonMove(from, target, die);
                continue;
            }
            if (!canBearOff) continue;
            var distance = player == 0 ? from + 1 : 24 - from;
            var fartherExists = player == 0
                ? Enumerable.Range(from + 1, 5 - from).Any(index => board[index] * sign > 0)
                : Enumerable.Range(18, from - 18).Any(index => board[index] * sign > 0);
            if (die == distance || (die > distance && !fartherExists))
                yield return new BackgammonMove(from, -1, die);
        }
    }

    private static void Apply(int[] board, int[] bar, int[] off, int player, BackgammonMove move)
    {
        var sign = player == 0 ? 1 : -1;
        if (move.From == 24) bar[player]--;
        else board[move.From] -= sign;
        if (move.To == -1) { off[player]++; return; }
        if (board[move.To] == -sign) { board[move.To] = 0; bar[1 - player]++; }
        board[move.To] += sign;
    }
}
