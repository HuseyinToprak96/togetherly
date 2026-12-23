using System.Reflection;
using WatchTogether.Api.Realtime;

var first = Guid.NewGuid();
var second = Guid.NewGuid();

Backgammon NewGame()
{
    var rolls = new Queue<int>([2, 5]);
    return new Backgammon(first, second, () => rolls.Dequeue());
}

void Set(Backgammon game, string field, object value) =>
    typeof(Backgammon).GetField(field, BindingFlags.NonPublic | BindingFlags.Instance)!.SetValue(game, value);

void Position(Backgammon game, int[] board, int[] bar, int[] off, int turn, params int[] dice)
{
    Set(game, "_board", board);
    Set(game, "_bar", bar);
    Set(game, "_off", off);
    Set(game, "_turn", turn);
    var current = (List<int>)typeof(Backgammon).GetField("_dice", BindingFlags.NonPublic | BindingFlags.Instance)!.GetValue(game)!;
    current.Clear();
    current.AddRange(dice);
}

void Check(bool condition, string message)
{
    if (!condition) throw new Exception(message);
    Console.WriteLine($"PASS {message}");
}

var opening = NewGame().Snapshot();
Check(opening.Turn == 1 && opening.Dice.SequenceEqual([2, 5]) &&
      opening.Board.Sum(n => Math.Max(0, n)) == 15 &&
      opening.Board.Sum(n => Math.Max(0, -n)) == 15, "opening roll and starting setup");
var openingTies = new Queue<int>([3, 3, 6, 2]);
var afterTie = new Backgammon(first, second, () => openingTies.Dequeue()).Snapshot();
Check(afterTie.Turn == 0 && afterTie.Dice.SequenceEqual([6, 2]), "equal opening dice are rolled again");

var game = NewGame();
var board = new int[24];
board[5] = 1; board[10] = 14; board[4] = -2;
Position(game, board, [0, 0], [0, 0], 0, 1, 2);
Check(game.Snapshot().LegalMoves.Where(m => m.From == 5).All(m => m.Die == 2),
    "plays the order that permits both dice");

game = NewGame();
board = new int[24]; board[23] = 1; board[22] = -2;
Position(game, board, [0, 0], [14, 0], 0, 1, 2);
Check(game.Snapshot().LegalMoves.SequenceEqual([new BackgammonMove(23, 21, 2)]),
    "chooses the die order that allows both moves");
game.Move(first, 23, 21, 2);
Check(game.Snapshot().LegalMoves.SequenceEqual([new BackgammonMove(21, 20, 1)]),
    "remaining die must be played after first move");

game = NewGame();
board = new int[24]; board[0] = 1;
Position(game, board, [0, 0], [14, 0], 0, 1, 6);
Check(game.Snapshot().LegalMoves.SequenceEqual([new BackgammonMove(0, -1, 6)]),
    "higher die is mandatory when only one die can be played");
game.Move(first, 0, -1, 6);
Check(game.Snapshot().Winner == 0 && game.Snapshot().Mars, "bearing off last checker wins as mars");

game = NewGame();
board = new int[24]; board[12] = 14; board[23] = -2; board[22] = -1;
Position(game, board, [1, 0], [0, 0], 0, 1, 2);
var entry = game.Snapshot().LegalMoves;
Check(entry.Length == 1 && entry[0] == new BackgammonMove(24, 22, 2), "bar entry is mandatory and blocked points are excluded");
game.Move(first, 24, 22, 2);
Check(game.Snapshot().Bar[0] == 0 && game.Snapshot().Bar[1] == 1 && game.Snapshot().Board[22] == 1,
    "entering on a blot hits it");

game = NewGame();
board = new int[24]; board[11] = -14; board[1] = 1;
Position(game, board, [0, 1], [0, 0], 1, 2);
Check(game.Snapshot().LegalMoves.SequenceEqual([new BackgammonMove(24, 1, 2)]),
    "second player enters in the opposite direction");
game.Move(second, 24, 1, 2);
Check(game.Snapshot().Bar[0] == 1 && game.Snapshot().Board[1] == -1,
    "second player can hit on entry");

game = NewGame();
board = new int[24]; board[4] = 1; board[2] = 1;
Position(game, board, [0, 0], [13, 0], 0, 6);
Check(game.Snapshot().LegalMoves.SequenceEqual([new BackgammonMove(4, -1, 6)]),
    "oversized die bears off only the farthest checker");

foreach (var turn in new[] { 0, 1 })
{
    game = NewGame();
    board = new int[24];
    var sign = turn == 0 ? 1 : -1;
    int Point(int distance) => turn == 0 ? distance - 1 : 24 - distance;
    board[Point(4)] = 3 * sign;
    board[Point(3)] = 6 * sign;
    board[Point(2)] = 3 * sign;
    board[Point(1)] = sign;
    Position(game, board, [0, 0], turn == 0 ? [2, 0] : [0, 2], turn, 6, 4);
    var options = game.Snapshot().LegalMoves;
    Check(options.Contains(new BackgammonMove(Point(4), -1, 4)) &&
          options.Contains(new BackgammonMove(Point(4), -1, 6)) &&
          !options.Any(m => m.From == Point(3) && m.To == -1 && m.Die == 6),
        $"player {turn + 1} can choose exact or oversized die on farthest point");
    game.Move(turn == 0 ? first : second, Point(4), -1, 6);
    Check(game.Snapshot().Off[turn] == 3 &&
          game.Snapshot().LegalMoves.Contains(new BackgammonMove(Point(4), -1, 4)),
        $"player {turn + 1} can bear off with remaining die");

    game = NewGame();
    board = new int[24];
    board[Point(6)] = sign;
    board[Point(4)] = sign;
    Position(game, board, [0, 0], turn == 0 ? [13, 0] : [0, 13], turn, 6, 4);
    options = game.Snapshot().LegalMoves;
    Check(options.Contains(new BackgammonMove(Point(6), -1, 6)) &&
          options.Contains(new BackgammonMove(Point(4), -1, 4)) &&
          !options.Contains(new BackgammonMove(Point(4), -1, 6)),
        $"player {turn + 1} must not overshoot a farther checker");
}

game = NewGame();
board = new int[24]; board[3] = 4;
Position(game, board, [0, 0], [11, 0], 0, 4, 4, 4, 4);
for (var i = 0; i < 4; i++) game.Move(first, 3, -1, 4);
Check(game.Snapshot().Winner == 0 && game.Snapshot().Off[0] == 15,
    "doubles bear off all four checkers");

game = NewGame();
board = new int[24]; board[0] = 1; board[6] = 1;
Position(game, board, [0, 0], [13, 0], 0, 1);
Check(game.Snapshot().LegalMoves.All(m => m.To != -1),
    "bearing off is forbidden while a checker is outside home");

game = NewGame();
board = new int[24]; board[23] = -1;
Position(game, board, [0, 0], [1, 14], 1, 1);
game.Move(second, 23, -1, 1);
Check(game.Snapshot().Winner == 1 && !game.Snapshot().Mars, "normal win when opponent has borne off");

game = NewGame();
board = new int[24]; board[23] = -2; board[22] = -2;
Position(game, board, [1, 0], [0, 0], 0);
var blockedRolls = new Queue<int>([1, 2]);
game.Roll(first, () => blockedRolls.Dequeue());
Check(game.Snapshot().Turn == 1 && game.Snapshot().Dice.Length == 0, "blocked turn passes automatically");

game = NewGame();
Position(game, new int[24], [0, 0], [0, 0], 0);
var doubles = new Queue<int>([4, 4]);
board = new int[24]; board[23] = 15;
Position(game, board, [0, 0], [0, 0], 0);
game.Roll(first, () => doubles.Dequeue());
Check(game.Snapshot().Dice.Count(d => d == 4) == 4, "doubles provide four moves");
try { game.Move(second, 23, 19, 4); throw new Exception("opponent moved out of turn"); }
catch (InvalidOperationException) { Console.WriteLine("PASS rejects moves out of turn"); }
try { game.Move(first, 23, 18, 4); throw new Exception("illegal move accepted"); }
catch (InvalidOperationException) { Console.WriteLine("PASS rejects illegal moves"); }

var random = new Random(5821);
int NextDie() => random.Next(1, 7);
for (var round = 0; round < 4; round++)
{
    game = new Backgammon(first, second, NextDie);
    for (var step = 0; step < 3000; step++)
    {
        var state = game.Snapshot();
        CheckCounts(state);
        if (state.Winner is not null) break;
        if (state.Dice.Length == 0) game.Roll(state.Players[state.Turn], NextDie);
        else
        {
            if (state.LegalMoves.Length == 0) throw new Exception("active turn has no legal moves");
            var move = state.LegalMoves[random.Next(state.LegalMoves.Length)];
            game.Move(state.Players[state.Turn], move.From, move.To, move.Die);
        }
    }
    Check(game.Snapshot().Winner is not null, $"random complete game {round + 1}");
}

void CheckCounts(BackgammonSnapshot state)
{
    for (var player = 0; player < 2; player++)
    {
        var sign = player == 0 ? 1 : -1;
        var count = state.Board.Sum(point => Math.Max(0, point * sign)) + state.Bar[player] + state.Off[player];
        if (count != 15) throw new Exception($"checker count changed for player {player}");
    }
}
