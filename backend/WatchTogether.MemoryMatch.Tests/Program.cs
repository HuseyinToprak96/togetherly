using WatchTogether.Api.Realtime;

var first = Guid.NewGuid();
var second = Guid.NewGuid();
MemoryMatch NewGame() => new(first, second, upper => upper - 1);
void Check(bool condition, string message)
{
    if (!condition) throw new Exception(message);
    Console.WriteLine($"PASS {message}");
}
void Reject(Action action, string message)
{
    try { action(); }
    catch (InvalidOperationException) { Console.WriteLine($"PASS {message}"); return; }
    throw new Exception(message);
}

var game = NewGame();
Check(game.Snapshot().Cards.Length == 36 && game.Snapshot().Cards.All(card => card.Value is null), "all 36 cards start hidden");
Reject(() => game.Flip(second, 0), "opponent cannot play out of turn");
Reject(() => game.Flip(first, -1), "invalid index rejected");
Reject(() => game.Flip(first, 36), "index outside the 6-by-6 board rejected");
game.Flip(first, 0);
Check(game.Snapshot().Cards.Count(card => card.Value is not null) == 1, "only selected card is revealed");
Reject(() => game.Flip(first, 0), "same card cannot be selected twice");
Check(game.Flip(first, 2), "different cards create a mismatch");
Check(game.Snapshot().Waiting && game.Snapshot().Cards.Count(card => card.Value is not null) == 2, "mismatched cards are visible while waiting");
Reject(() => game.Flip(first, 1), "cannot play while mismatch is visible");
game.HideMismatch();
Check(game.Snapshot().Turn == 1 && game.Snapshot().Cards.All(card => card.Value is null), "mismatch hides cards and changes turn");
game.Flip(second, 4);
Check(game.Flip(second, 6), "second player can mismatch");
game.HideMismatch();
Check(game.Snapshot().Turn == 0 && game.Snapshot().Cards.All(card => card.Value is null), "second mismatch returns turn to first player");
game.Flip(first, 4);
game.Flip(first, 6);
game.HideMismatch();
game.Flip(second, 0);
Check(!game.Flip(second, 1), "matching cards do not require a delay");
Check(game.Snapshot().Scores[1] == 1 && game.Snapshot().Turn == 1 &&
      game.Snapshot().Cards.Take(2).All(card => card.Matched && card.Value == 0), "match scores and keeps turn");
Reject(() => game.Flip(second, 0), "matched cards cannot be selected");

var snapshot = game.Snapshot();
snapshot.Players[1] = first;
snapshot.Scores[1] = 100;
snapshot.Cards[0] = new MemoryCard(null, false);
Check(game.Snapshot().Players[1] == second && game.Snapshot().Scores[1] == 1 && game.Snapshot().Cards[0].Matched,
    "snapshot cannot mutate game state");

for (var index = 2; index < 36; index += 2)
{
    game.Flip(second, index);
    game.Flip(second, index + 1);
    if (index == 14) Check(!game.Snapshot().Finished, "game continues after eight pairs");
}
Check(game.Snapshot().Finished && game.Snapshot().Winner == 1 && game.Snapshot().Scores[1] == 18,
    "all pairs complete the game and declare the winner");
Reject(() => game.Flip(second, 2), "finished game rejects further moves");

game = NewGame();
for (var index = 0; index < 18; index += 2)
{
    game.Flip(first, index);
    game.Flip(first, index + 1);
}
game.Flip(first, 18);
game.Flip(first, 20);
game.HideMismatch();
for (var index = 18; index < 36; index += 2)
{
    game.Flip(second, index);
    game.Flip(second, index + 1);
}
Check(game.Snapshot().Finished && game.Snapshot().Winner is null && game.Snapshot().Scores.SequenceEqual([9, 9]),
    "equal scores end in a draw");

game = new MemoryMatch(first, second, _ => 0);
var observed = new List<int>();
for (var index = 0; index < 36; index += 2)
{
    var player = game.Snapshot().Turn == 0 ? first : second;
    game.Flip(player, index);
    var mismatch = game.Flip(player, index + 1);
    var cards = game.Snapshot().Cards;
    observed.Add(cards[index].Value!.Value);
    observed.Add(cards[index + 1].Value!.Value);
    if (mismatch) game.HideMismatch();
}
Check(observed.GroupBy(value => value).Count(group => group.Count() == 2) == 18 &&
      !observed.SequenceEqual(Enumerable.Range(0, 18).SelectMany(value => new[] { value, value })),
    "shuffle preserves 18 pairs and changes their order");
