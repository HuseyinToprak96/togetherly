using Microsoft.AspNetCore.SignalR;
using WatchTogether.Api.Realtime;

var dealer = Guid.NewGuid();
var first = Guid.NewGuid();
var spectator = Guid.NewGuid();
HashSet<Guid> online = [dealer, first, spectator];
const long now = 100_000;

void Check(bool condition, string message)
{
    if (!condition) throw new Exception(message);
    Console.WriteLine($"PASS {message}");
}

void Reject(Action action, string message)
{
    try { action(); }
    catch (HubException) { Check(true, message); return; }
    throw new Exception(message);
}

ColorTurnCard Find(string? color, string kind, int? number = null) =>
    ColorTurnGame.CreateDeck().First(c => c.Color == color && c.Kind == kind && c.Number == number);

ColorTurnCard Number(string color, int number) => Find(color, "number", number);

ColorTurnGame Setup(ColorTurnCard opening, ColorTurnCard[] firstCards, ColorTurnCard[]? draws = null,
    ColorTurnCard[]? dealerCards = null, ColorTurnCard? replacement = null)
{
    draws ??= [];
    dealerCards ??= [];
    var remaining = ColorTurnGame.CreateDeck().Except(firstCards.Concat(dealerCards).Concat(draws).Append(opening)
        .Concat(replacement is null ? [] : [replacement])).ToList();
    var sequence = new List<ColorTurnCard>();
    for (var i = 0; i < 7; i++)
    {
        sequence.Add(i < firstCards.Length ? firstCards[i] : remaining[0]);
        if (i >= firstCards.Length) remaining.RemoveAt(0);
        sequence.Add(i < dealerCards.Length ? dealerCards[i] : remaining[0]);
        if (i >= dealerCards.Length) remaining.RemoveAt(0);
    }
    sequence.Add(opening);
    if (replacement is not null) sequence.Add(replacement);
    sequence.AddRange(draws);
    sequence.AddRange(remaining);
    sequence.Reverse();
    var game = new ColorTurnGame(() => sequence.ToArray(), _ => 0);
    Move(game, dealer, "join");
    Move(game, first, "join");
    Move(game, dealer, "start");
    return game;
}

void Move(ColorTurnGame game, Guid player, string action, ColorTurnCard? card = null, string? color = null,
    bool call = false, long at = now)
{
    var view = game.ViewFor(player);
    if (at == now && view.DrawEffect is { } effect) at = Math.Max(at, effect.EndsAt);
    game.Apply(player, player == first ? "Deniz" : "Ece", player == dealer, online,
        new(view.Id, view.Version, action, card?.Id, color, call), at);
}

void AutoDrawTwo(ColorTurnGame game)
{
    var pending = game.ViewFor(null);
    game.Tick(online, pending.Deadline!.Value - ColorTurnGame.TurnDuration + ColorTurnGame.DrawTwoAutoDelay);
}

var classic = ColorTurnGame.CreateDeck();
Check(classic.Length == 108 && classic.Select(c => c.Id).Distinct().Count() == 108 &&
    ColorTurnGame.Colors.All(color => classic.Count(c => c.Color == color) == 25 &&
        classic.Count(c => c.Color == color && c.Number == 0) == 1 &&
        Enumerable.Range(1, 9).All(number => classic.Count(c => c.Color == color && c.Number == number) == 2) &&
        new[] { "reverse", "skip", "draw-two" }.All(kind => classic.Count(c => c.Color == color && c.Kind == kind) == 2)) &&
    classic.Count(c => c.Color is null && c.Kind == "wild") == 4 &&
    classic.Count(c => c.Color is null && c.Kind == "wild-four") == 4, "complete 108-card classic deck and action card distribution");

var unstarted = new ColorTurnGame();
Move(unstarted, dealer, "join");
Reject(() => Move(unstarted, dealer, "start"), "one player cannot start");
Move(unstarted, first, "join");
Reject(() => Move(unstarted, first, "start"), "only a room manager starts play");
Move(unstarted, dealer, "start");
Check(unstarted.ViewFor(first).Hand.Length >= 7 && unstarted.ViewFor(spectator).Hand.Length == 0,
    "two players can start and spectators get no hand");

var pairTable = new ColorTurnGame(isPairRoom: true);
Move(pairTable, dealer, "join");
Move(pairTable, first, "join");
Reject(() => Move(pairTable, spectator, "join"), "a pair table cannot seat a third account");
Check(pairTable.ViewFor(null) is { Capacity: 2, Players.Length: 2 } && unstarted.ViewFor(null).Capacity == 6,
    "pair and group tables expose their own seat limit");

var redFive = Number("red", 5);
var blueFive = Number("blue", 5);
var greenFour = Number("green", 4);
var redThree = Number("red", 3);
var redReverse = Find("red", "reverse");
var redSkip = Find("red", "skip");
var redTwo = Find("red", "draw-two");
var wild = Find(null, "wild");
var wildFour = Find(null, "wild-four");
var drawGame = Setup(redFive, [blueFive, greenFour], [redThree]);
var beforeDraw = drawGame.ViewFor(first);
Check(beforeDraw.Hand.Length == 7 && beforeDraw.PlayableCardIds.Contains(blueFive.Id) &&
    !beforeDraw.PlayableCardIds.Contains(greenFour.Id), "rank matching works across colors; incompatible cards are rejected");
Reject(() => Move(drawGame, dealer, "draw"), "opponent cannot take another player's turn");
Reject(() => Move(drawGame, first, "play", greenFour), "client cannot force an incompatible card");
Move(drawGame, first, "draw");
Check(drawGame.ViewFor(first).Phase == "drawn" && drawGame.ViewFor(first).PlayableCardIds.SequenceEqual([redThree.Id]),
    "voluntary draw permits only the drawn card");
var drawEffect = drawGame.ViewFor(first).DrawEffect!;
Check(drawEffect is { Count: 1, AccountId: var drawingPlayer, StartedAt: now } && drawingPlayer == first &&
    drawEffect.EndsAt == now + ColorTurnGame.DrawAnimationDuration &&
    drawGame.ViewFor(spectator).DrawEffect == drawEffect &&
    drawGame.ViewFor(first).Deadline == drawEffect.EndsAt + ColorTurnGame.TurnDuration,
    "all viewers receive the same timed draw and the player retains a full turn");
Reject(() => Move(drawGame, first, "play", redThree, at: drawEffect.EndsAt - 1),
    "a player cannot move while the draw animation is in progress");
Reject(() => drawGame.Apply(first, "Deniz", false, online, new(beforeDraw.Id, beforeDraw.Version, "pass"), now),
    "a stale or replayed command cannot change the current turn");
Move(drawGame, first, "play", redThree);
Check(drawGame.ViewFor(dealer).TopCard == redThree, "the drawn card can be played immediately");

var twoPlayer = Setup(redFive, [redReverse, redSkip, redTwo],
    dealerCards: Enumerable.Range(1, 7).Select(number => Number("green", number)).ToArray());
Move(twoPlayer, first, "play", redReverse);
Check(twoPlayer.ViewFor(first) is { TurnAccountId: var reversedTurn, Direction: -1 } && reversedTurn == first,
    "with two players Reverse gives the same player another turn");
Move(twoPlayer, first, "play", redSkip);
Check(twoPlayer.ViewFor(dealer).TurnAccountId == first, "two-player Skip gives the same player another turn");
Move(twoPlayer, first, "play", redTwo);
Check(twoPlayer.ViewFor(dealer) is { Phase: "draw-two", TurnAccountId: var penalizedTurn, PendingDrawTwo: 2 } &&
    penalizedTurn == dealer, "Draw Two passes a two-card penalty to the next player");
Reject(() => Move(twoPlayer, dealer, "accept-draw"), "a player cannot bypass the automatic penalty delay");
twoPlayer.Tick(online, now + ColorTurnGame.DrawTwoAutoDelay - 1);
Check(twoPlayer.ViewFor(dealer).Phase == "draw-two", "automatic penalty waits half a second");
AutoDrawTwo(twoPlayer);
Check(twoPlayer.ViewFor(dealer) is { Phase: "turn", TurnAccountId: var resumedTurn, Hand.Length: 9 } && resumedTurn == first,
    "a player without Draw Two automatically draws and loses their turn");

var blueTwo = Find("blue", "draw-two");
var greenTwo = Find("green", "draw-two");
var yellowTwo = Find("yellow", "draw-two");
var stackedTwos = Setup(redFive, [redTwo, blueTwo], dealerCards: [greenTwo, yellowTwo]);
Move(stackedTwos, first, "play", redTwo);
var firstPenalty = stackedTwos.ViewFor(dealer);
Check(firstPenalty is { Phase: "draw-two", PendingDrawTwo: 2 } &&
    firstPenalty.PlayableCardIds.SequenceEqual([greenTwo.Id, yellowTwo.Id]) &&
    firstPenalty.DrawTwoCards.Select(card => card.Id).SequenceEqual([redTwo.Id]),
    "a pending Draw Two only allows another Draw Two to be stacked");
Move(stackedTwos, dealer, "play", greenTwo);
Check(stackedTwos.ViewFor(first) is { Phase: "draw-two", PendingDrawTwo: 4, TurnAccountId: var nextPlayer } &&
    nextPlayer == first, "stacking a second Draw Two increases the pending penalty to four");
Reject(() => Move(stackedTwos, first, "accept-draw"),
    "a player who still has a Draw Two cannot accept the pending penalty");
Move(stackedTwos, first, "play", blueTwo);
Check(stackedTwos.ViewFor(dealer) is { Phase: "draw-two", PendingDrawTwo: 6, TurnAccountId: var lastPlayer } &&
    lastPlayer == dealer, "each stacked Draw Two adds two cards to the penalty");
Move(stackedTwos, dealer, "play", yellowTwo);
Check(stackedTwos.ViewFor(first) is { Phase: "draw-two", PendingDrawTwo: 8, TurnAccountId: var exhaustedPlayer } &&
    exhaustedPlayer == first && stackedTwos.ViewFor(first).PlayableCardIds.Length == 0 &&
    stackedTwos.ViewFor(spectator).DrawTwoCards.Select(card => card.Id)
        .SequenceEqual([redTwo.Id, greenTwo.Id, blueTwo.Id, yellowTwo.Id]),
    "the chain continues while each player still has a Draw Two");
AutoDrawTwo(stackedTwos);
Check(stackedTwos.ViewFor(first) is { Phase: "turn", PendingDrawTwo: 0, TurnAccountId: var resumedStackTurn } &&
    resumedStackTurn == dealer && stackedTwos.ViewFor(first).Hand.Length == 13,
    "the first player without a Draw Two draws all eight cards and loses their turn");
var stackedEffect = stackedTwos.ViewFor(dealer).DrawEffect!;
Check(stackedEffect.Count == 8 && stackedEffect.AccountId == first &&
    stackedEffect.EndsAt - stackedEffect.StartedAt == ColorTurnGame.DrawAnimationDuration + 7 * ColorTurnGame.DrawCardInterval &&
    stackedTwos.ViewFor(dealer).Deadline == stackedEffect.EndsAt + ColorTurnGame.TurnDuration,
    "stacked penalties animate every card and preserve the next player's full turn");
var timedStack = Setup(redFive, [redTwo], dealerCards: [greenTwo]);
Move(timedStack, first, "play", redTwo);
var timedStackTurn = timedStack.ViewFor(dealer);
timedStack.Tick(online, timedStackTurn.Deadline!.Value);
Check(timedStack.ViewFor(first) is { Phase: "draw-two", PendingDrawTwo: 4, TurnAccountId: var timedStackNext } &&
    timedStackNext == first, "a timed-out player automatically stacks a held Draw Two");

var openingWild = Setup(wild, [redThree]);
Check(openingWild.ViewFor(first).Phase == "opening-color", "opening Wild lets the first player set the color");
Move(openingWild, first, "color", color: "red");
Check(openingWild.ViewFor(first) is { Phase: "turn", TurnAccountId: var wildTurn } && wildTurn == first,
    "choosing the opening color does not consume the first player's turn");
var timedOpeningWild = Setup(wild, [redThree]);
var timedOpeningTurn = timedOpeningWild.ViewFor(first);
timedOpeningWild.Tick(online, timedOpeningTurn.Deadline!.Value);
Check(timedOpeningWild.ViewFor(first) is { Phase: "turn", TurnAccountId: var timedWildTurn } && timedWildTurn == first,
    "timed opening color selection does not consume the first player's turn");
var openingReverse = Setup(redReverse, []);
Check(openingReverse.ViewFor(dealer) is { TurnAccountId: var openingTurn, Direction: -1 } && openingTurn == dealer,
    "opening Reverse starts with the dealer in the opposite direction");
Check(Setup(wildFour, [], replacement: redFive).ViewFor(first) is { TopCard: var top, StockCount: 93 } && top == redFive,
    "opening Wild Draw Four is replaced and returned to the deck");
Check(Setup(redTwo, []).ViewFor(first) is { Hand.Length: 9, TurnAccountId: var openingDrawTurn } && openingDrawTurn == dealer,
    "an opening Draw Two penalizes and skips the first player");

var bluff = Setup(redFive, [wildFour, redThree]);
Reject(() => Move(bluff, first, "play", wildFour, "purple"), "Wild Draw Four requires a valid color");
Move(bluff, first, "play", wildFour, "green");
Check(bluff.ViewFor(spectator) is { Phase: "challenge", Hand.Length: 0, Color: "green" },
    "spectators see the challenge but not its result or the played hand");
Reject(() => Move(bluff, spectator, "challenge"), "spectators cannot challenge a card");
Move(bluff, dealer, "challenge");
Check(bluff.ViewFor(first).Hand.Length == 10 && bluff.ViewFor(dealer).Hand.Length == 7 &&
    bluff.ViewFor(dealer).TurnAccountId == dealer, "valid challenge gives +4 to the offender and preserves the challenger's turn");

var greenHand = Enumerable.Range(1, 7).Select(number => Number("green", number)).ToArray();
var legalFour = Setup(redFive, [wildFour, .. greenHand.Take(6)]);
Move(legalFour, first, "play", wildFour, "green");
Move(legalFour, dealer, "challenge");
Check(legalFour.ViewFor(dealer).Hand.Length == 13 && legalFour.ViewFor(dealer).TurnAccountId == first,
    "failed challenge costs six cards and forfeits the challenger's turn");

var redActions = ColorTurnGame.CreateDeck().Where(c => c.Color == "red" && c.Kind is "reverse" or "skip").ToArray();
var penaltyCards = classic.Where(c => c.Color == "blue" && c.Kind != "number").ToArray();
var priorDraws = Enumerable.Range(6, 4).Select(number => Number("green", number)).ToArray();
var initialVictimHand = ColorTurnGame.CreateDeck().Where(c => c.Color is null && c != wildFour).ToArray();
var finalFour = Setup(redFive, [.. redActions, .. ColorTurnGame.CreateDeck().Where(c => c.Color == "red" && c.Kind == "draw-two"), wildFour],
    [.. priorDraws, .. penaltyCards], initialVictimHand);
foreach (var card in finalFour.ViewFor(first).Hand.Where(c => c.Kind != "wild-four").ToArray())
{
    Move(finalFour, first, "play", card, call: true);
    if (finalFour.ViewFor(dealer).Phase == "draw-two") AutoDrawTwo(finalFour);
}
Check(finalFour.ViewFor(first).UncalledAccountId is null, "last-card call can be sent atomically with the play");
Move(finalFour, first, "play", wildFour, "red");
Check(finalFour.ViewFor(dealer).WinnerAccountId is null, "a final Wild Draw Four waits for the decision before scoring");
Move(finalFour, dealer, "challenge");
var final = finalFour.ViewFor(first);
Check(final.WinnerAccountId == first && final.RoundPoints == 500 &&
    final.Players.Single(p => p.AccountId == first).Score == 500 && final.Phase == "match-over",
    "scoring includes the final penalty, counts numeric/action/joker values and wins at exactly 500");
Move(finalFour, dealer, "reset");
Check(finalFour.ViewFor(first) is { Phase: "lobby", Hand.Length: 0 } &&
    finalFour.ViewFor(first).Players.All(p => p.Score == 0), "rematch resets points and hands");

var calls = Setup(redFive, [.. redActions, redTwo, wild, redThree]);
foreach (var card in redActions.Append(redTwo).Append(wild))
{
    Move(calls, first, "play", card, color: "red");
    if (calls.ViewFor(dealer).Phase == "draw-two") AutoDrawTwo(calls);
}
Check(calls.ViewFor(dealer).UncalledAccountId == first, "the last-card call remains catchable until the next turn action");
Move(calls, dealer, "catch");
Check(calls.ViewFor(first).Hand.Length == 3 && calls.ViewFor(dealer).UncalledAccountId is null, "catching a missed call adds two cards exactly once");
Reject(() => Move(calls, dealer, "catch"), "a missed call cannot be penalized twice");

var recycle = Setup(redFive, [redReverse]);
Move(recycle, first, "play", redReverse);
for (var i = 1; recycle.ViewFor(dealer).StockCount != 0; i++)
    recycle.Tick(online, now + i * ColorTurnGame.TurnDuration);
var beforeRecycle = recycle.ViewFor(null);
recycle.Tick(online, beforeRecycle.Deadline!.Value);
var afterRecycle = recycle.ViewFor(null);
Check(afterRecycle.TopCard == redReverse && afterRecycle.Players.Sum(player => player.CardCount) ==
    beforeRecycle.Players.Sum(player => player.CardCount) + 1, "empty stock recycles the discard but preserves the visible top");

var reconnect = Setup(redFive, [redThree]);
var hand = reconnect.ViewFor(first).Hand;
HashSet<Guid> disconnected = [dealer];
reconnect.Tick(disconnected, now + 500);
Check(reconnect.ViewFor(first).Players.Single(p => p.AccountId == first).ReconnectUntil == now + 500 + ColorTurnGame.ReconnectGrace,
    "disconnect grants a bounded grace window");
reconnect.Tick(online, now + 5_000);
Check(reconnect.ViewFor(first).Hand.SequenceEqual(hand) && reconnect.ViewFor(first).Players.All(p => p.ReconnectUntil is null),
    "the same account reconnects with its original hand");
Reject(() => Move(reconnect, first, "draw", at: now + ColorTurnGame.TurnDuration), "a move at the deadline is rejected");
reconnect.Tick(disconnected, now + ColorTurnGame.TurnDuration);
Check(reconnect.ViewFor(dealer).TurnAccountId == dealer, "timeout automatically advances the table");
reconnect.Tick(disconnected, now + ColorTurnGame.TurnDuration + ColorTurnGame.ReconnectGrace);
Check(reconnect.ViewFor(dealer).Phase == "abandoned", "a missing player cannot stall the match beyond the grace window");
