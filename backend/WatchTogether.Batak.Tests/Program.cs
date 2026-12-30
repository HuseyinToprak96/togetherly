using WatchTogether.Api.Realtime;

static void Check(bool condition, string message)
{
    if (!condition) throw new Exception(message);
}
static void Reject(Action action, string message)
{
    try { action(); }
    catch (InvalidOperationException) { return; }
    throw new Exception(message);
}

static TeamPistiMatch PistiWithCards(Guid[] players)
{
    var cards = new[] { "spades", "hearts", "diamonds", "clubs" }
        .SelectMany(suit => Enumerable.Range(1, 13).Select(rank => $"{suit}-{rank}")).ToList();
    string[] prefix = ["spades-2", "spades-3", "spades-4", "spades-5",
        "hearts-5", "spades-11", "hearts-7", "hearts-8",
        "clubs-7", "hearts-11", "clubs-9", "clubs-10",
        "diamonds-7", "diamonds-11", "diamonds-8", "diamonds-9",
        "clubs-5", "clubs-6", "clubs-8", "clubs-12"];
    var desired = prefix.Concat(cards.Except(prefix)).ToArray();
    var choices = new Queue<int>();
    for (var index = cards.Count - 1; index > 0; index--)
    {
        var other = cards.IndexOf(desired[index]);
        choices.Enqueue(other);
        (cards[index], cards[other]) = (cards[other], cards[index]);
    }
    return new TeamPistiMatch(players, _ => choices.Dequeue());
}

var players = Enumerable.Range(0, 4).Select(_ => Guid.NewGuid()).ToArray();
var match = new BatakMatch(players, 0, upper => upper - 1);
var initial = players.Select(match.Snapshot).ToArray();
Check(initial.All(view => view.Hand.Length == 13) &&
      initial.SelectMany(view => view.Hand).Select(card => card.Id).Distinct().Count() == 52,
    "Deste dört oyuncuya eksiksiz ve tekrarsız dağıtılmalı.");
Check(match.Snapshot(Guid.NewGuid()).Hand.Length == 0, "İzleyici kartları görememeli.");
Reject(() => match.Bid(players[1], 8), "Sırası gelmeyen oyuncu ihale verememeli.");
Reject(() => match.Bid(players[0], 7), "İhale en az 8 olmalı.");
match.Bid(players[0], null);
match.Bid(players[1], 8);
Reject(() => match.Bid(players[2], 8), "İhale yükseltilmeli.");
match.Bid(players[2], 9);
match.Bid(players[3], null);
match.Bid(players[1], null);
Check(match.Snapshot(players[0]) is { Phase: "trump", HighestBid: 9, Bidder: var bidder } && bidder == players[2],
    "Son geçerli ihale koz seçmeli.");
Reject(() => match.ChooseTrump(players[1], "hearts"), "Kozu yalnızca ihaleyi alan oyuncu seçmeli.");
Reject(() => match.ChooseTrump(players[2], "invalid"), "Geçersiz koz reddedilmeli.");
match.ChooseTrump(players[2], "hearts");
Reject(() => match.PlayCard(players[1], initial[1].Hand[0].Id), "Sırası gelmeyen oyuncu kart atamamalı.");
Reject(() => match.PlayCard(players[0], initial[1].Hand[0].Id), "Oyuncu başkasının kartını atamamalı.");

for (var deal = 1; deal <= 5; deal++)
{
    if (deal > 1)
    {
        var view = match.Snapshot(players[0]);
        var leader = view.Turn;
        match.Bid(leader, 8);
        for (var index = 0; index < 3; index++) match.Bid(match.Snapshot(players[0]).Turn, null);
        match.ChooseTrump(leader, "clubs");
    }
    var beforeDeal = match.Snapshot(players[0]);
    for (var play = 0; play < 52; play++)
    {
        var view = match.Snapshot(players[0]);
        var current = match.Snapshot(view.Turn);
        Check(current.LegalCardIds.Length > 0, "Sıradaki oyuncunun geçerli kartı olmalı.");
        var illegal = current.Hand.FirstOrDefault(card => !current.LegalCardIds.Contains(card.Id));
        if (illegal is not null)
            Reject(() => match.PlayCard(view.Turn, illegal.Id), "Renk, koz ve yükseltme kuralları uygulanmalı.");
        match.PlayCard(view.Turn, current.LegalCardIds[0]);
    }
    var finished = match.Snapshot(players[0]);
    Check(finished.TeamTricks.Sum() == 13 && finished.Players.All(player => player.CardCount == 0),
        "Her elde 13 oyun tamamlanmalı.");
    var bidderTeam = Array.IndexOf(players, finished.Bidder!.Value) % 2;
    var won = finished.TeamTricks[bidderTeam] >= finished.HighestBid!.Value;
    Check(finished.TeamScores[bidderTeam] == beforeDeal.TeamScores[bidderTeam] +
          (won ? finished.TeamTricks[bidderTeam] : -finished.HighestBid.Value) &&
          finished.TeamScores[1 - bidderTeam] == beforeDeal.TeamScores[1 - bidderTeam] + finished.TeamTricks[1 - bidderTeam],
        "İhale başarısı ve rakibin aldığı eller doğru puanlanmalı.");
    Check(finished.Phase == (deal == 5 ? "finished" : "roundFinished"), "El durumu doğru ilerlemeli.");
    if (deal < 5)
    {
        Reject(() => match.AdvanceRound(Guid.NewGuid()), "İzleyici sonraki eli başlatamamalı.");
        match.AdvanceRound(players[0]);
    }
}
Reject(() => match.AdvanceRound(players[0]), "Bitmiş karşılaşma ilerletilememeli.");

var forced = new BatakMatch(players, 0, upper => upper - 1);
for (var index = 0; index < 3; index++) forced.Bid(players[index], null);
Reject(() => forced.Bid(players[3], null), "Herkes pas derse son oyuncu ihale vermeli.");
forced.Bid(players[3], 8);
Check(forced.Snapshot(players[3]).Phase == "trump", "Zorunlu ihale sonrası koz seçilmeli.");

var raised = new BatakMatch(players, 0, upper => upper - 1);
raised.Bid(players[0], 8);
for (var index = 1; index < 4; index++) raised.Bid(players[index], null);
raised.ChooseTrump(players[0], "hearts");
raised.PlayCard(players[0], "spades-6");
var nextCards = raised.Snapshot(players[1]);
Check(nextCards.LegalCardIds.Order().SequenceEqual(new[] { "spades-11", "spades-7" }),
    "Renk izlenmeli ve mümkünse yerdeki kart yükseltilmeli.");
Reject(() => raised.PlayCard(players[1], "spades-3"), "Yükseltme mümkünken küçük kart atılamamalı.");
Reject(() => raised.PlayCard(players[1], "hearts-2"), "Aynı renk varken koz atılamamalı.");
raised.PlayCard(players[1], "spades-11");
Check(raised.Snapshot(players[2]).LegalCardIds.SequenceEqual(["spades-12"]),
    "Daha büyük kartı olan oyuncu eli yükseltmeli.");

var teamGame = PrivateTeamGame.Create("pisti", players);
var pistiView = teamGame.Snapshot(players[0]);
Check(pistiView.Game == "pisti", "Başlatılan oyun kimliği korunmalı.");
Check(teamGame.Snapshot(Guid.NewGuid()).State is PistiMatchView { Hand.Length: 0 },
    "İzleyici Pişti elini görememeli.");
Reject(() => teamGame.PlayPistiCard(Guid.NewGuid(), "invalid"), "Takım dışı hesap oyun hamlesi yapamamalı.");
var pistiStart = (PistiMatchView)pistiView.State;
Check(pistiStart.Hand.Length == 4 && pistiStart.Players.Length == 4, "Pişti dört oyuncuya dörder kart dağıtmalı.");
teamGame.PlayPistiCard(pistiStart.Turn, pistiStart.Hand[0].Id);
Check(((PistiMatchView)teamGame.Snapshot(players[0]).State).Turn == players[1],
    "Pişti sırası saat yönünde ilerlemeli.");

foreach (var count in new[] { 2, 4 })
{
    var pistiPlayers = players.Take(count).ToArray();
    var pisti = PistiWithCards(pistiPlayers);
    var start = pisti.Snapshot(players[0]);
    Check(start.Pile.Length == 4 && start.Pile.Take(3).All(card => card is null) &&
          start.Pile[3]?.Id == "spades-5" && start.StockCount == 48 - 4 * count &&
          start.Players.All(player => player.CardCount == 4),
        "Pişti başlangıcında üç kapalı ve bir açık kart ile oyunculara dörder kart dağıtılmalı.");
    Check(pisti.Snapshot(Guid.NewGuid()).Pile.Take(3).All(card => card is null),
        "İzleyici kapalı kartların değerlerini görmemeli.");
    var pendingPile = PistiWithCards(pistiPlayers);
    pendingPile.Play(players[0], "hearts-7");
    Check(pendingPile.Snapshot(players[1]).Pile is [null, null, null, { Id: "spades-5" }, { Id: "hearts-7" }],
        "İlk deste alınana kadar kapalı kartlar sonraki hamlelerde de gizli kalmalı.");
    pisti.Play(players[0], "hearts-5");
    var captured = pisti.Snapshot(players[1]);
    Check(captured.Pile.Length == 0 && captured.Captured[0] == 5 && captured.LastCapture is { Pisti: false },
        "İlk açık kart eşleşince kapalı kartlar da alınmalı ve pişti sayılmamalı.");
    pisti.Play(players[1], "clubs-7");
    if (count == 4)
    {
        pisti.Play(players[2], "diamonds-7");
    }
    else
    {
        pisti.Play(players[0], "hearts-7");
    }
    Check(pisti.Snapshot(players[1]).LastCapture is { Pisti: true, Points: 10 },
        "Tek kart aynı değerli vale dışındaki kartla alınırsa pişti olmalı.");

    while (pisti.Snapshot(players[0]).Phase != "finished")
    {
        var turn = pisti.Snapshot(players[0]).Turn;
        pisti.Play(turn, pisti.Snapshot(turn).Hand[0].Id);
    }
    Check(pisti.Snapshot(players[0]).Captured.Sum() == 52,
        "Oyun sonunda kapalı kartlar dahil 52 kart hesaplanmalı.");

    foreach (var singleCard in new[] { "clubs-7", "hearts-11" })
    {
        var jack = PistiWithCards(pistiPlayers);
        jack.Play(players[0], "hearts-5");
        jack.Play(players[1], singleCard);
        if (count == 4)
        {
            jack.Play(players[2], singleCard == "clubs-7" ? "diamonds-7" : "diamonds-11");
            jack.Play(players[3], "clubs-5");
        }
        jack.Play(players[0], "spades-11");
        var result = jack.Snapshot(players[1]);
        Check(result.Pile.Length == 0 && result.LastCapture is { Pisti: false } &&
              result.LastCapture.Points == (count == 2 && singleCard == "hearts-11" ? 2 : 1),
            "Vale tek kartı veya valeyi alabilir ama pişti bonusu kazanmaz.");
    }
}

var drawGame = PrivateTeamGame.Create("draw-guess", players);
var drawingView = (DrawGuessMatchView)drawGame.Snapshot(players[0]).State;
Check(drawingView.Prompt is not null &&
      players.Skip(1).All(player => ((DrawGuessMatchView)drawGame.Snapshot(player).State).Prompt is null),
    "Çizim kelimesini yalnızca çizen oyuncu görmeli.");
Reject(() => drawGame.GuessDrawing(players[1], drawingView.Prompt!),
    "Rakip oyuncu çizim kelimesini tahmin edememeli.");
drawGame.GuessDrawing(players[2], drawingView.Prompt!);
var nextDrawing = (DrawGuessMatchView)drawGame.Snapshot(players[1]).State;
Check(nextDrawing.Round == 2 && nextDrawing.CurrentArtist == players[1] && nextDrawing.Prompt is not null &&
      ((DrawGuessMatchView)drawGame.Snapshot(players[0]).State).Prompt is null,
    "Doğru tahmin yeni turu başlatmalı ve gizli kelimeyi yeni çizere açmalı.");

var quizGame = PrivateTeamGame.Create("team-quiz", players);
Reject(() => quizGame.AnswerQuiz(players[1], 0), "Yanıt sırası olmayan oyuncu soruyu cevaplayamamalı.");
quizGame.AnswerQuiz(players[0], 1);
var quizAnswer = (TeamQuizMatchView)quizGame.Snapshot(players[0]).State;
Check(quizAnswer.Phase == "revealed" && quizAnswer.CorrectOption is not null &&
      quizAnswer.TeamScores.SequenceEqual([quizAnswer.CorrectOption == 1 ? 1 : 0, 0]),
    "Bilgi yarışması yanıtı yalnızca doğruysa takıma puan vermeli.");
quizGame.AdvanceQuiz(players[0]);
Check(((TeamQuizMatchView)quizGame.Snapshot(players[1]).State).Turn == players[1],
    "Sonraki soru sıradaki oyuncuya geçmeli.");
var fixedQuiz = new TeamQuizMatch(players, _ => 0);
fixedQuiz.Answer(players[0], 0);
Check(fixedQuiz.Snapshot(players[0]) is { Phase: "revealed", CorrectOption: 0, TeamScores: [1, 0] },
    "Doğru bilgi yarışması yanıtı takıma puan vermeli.");

var wordGame = PrivateTeamGame.Create("word-chain", players);
wordGame.SubmitWord(players[0], "zebra");
Check(((WordChainMatchView)wordGame.Snapshot(players[1]).State) is
    { CurrentWord: "zebra", RequiredLetter: "a", Turn: var nextWordTurn } && nextWordTurn == players[1],
    "Kelime zinciri Türkçe sözlükteki kelimeyle doğru ilerlemeli.");
wordGame.SubmitWord(players[1], "araba");
wordGame.SubmitWord(players[2], "ağaç");
wordGame.SubmitWord(players[3], "çorap");
wordGame.SubmitWord(players[0], "pasta");
Reject(() => wordGame.SubmitWord(players[1], "araba"), "Kullanılmış kelime tekrar oynanamamalı.");
Reject(() => wordGame.SubmitWord(players[1], "abartı"), "Yerel sözlükte olmayan kelime kabul edilmemeli.");

var ludoGame = PrivateTeamGame.Create("team-ludo", players);
var ludoView = (TeamLudoMatchView)ludoGame.Snapshot(players[0]).State;
Reject(() => ludoGame.RollLudo(players[1]), "Sırası gelmeyen oyuncu zar atamamalı.");
var ludoTurn = ludoView.Turn;
for (var attempt = 0; attempt < 100 && ((TeamLudoMatchView)ludoGame.Snapshot(ludoTurn).State).Phase != "moving"; attempt++)
{
    ludoGame.RollLudo(ludoTurn);
    var afterRoll = (TeamLudoMatchView)ludoGame.Snapshot(ludoTurn).State;
    if (afterRoll.Phase == "moving")
    {
        ludoGame.MoveLudo(ludoTurn, afterRoll.LegalTokens[0]);
        break;
    }
    ludoTurn = afterRoll.Turn;
}
Check(((TeamLudoMatchView)ludoGame.Snapshot(players[0]).State).Players.Any(player => player.Tokens.Any(token => token >= 0)),
    "Altı atan oyuncu taşını oyun yoluna çıkarabilmeli.");

Reject(() => PrivateTeamGame.Create("batak", players.Take(3).ToArray()),
    "Dört kişi tamamlanmadan Batak başlatılamamalı.");
Check(PrivateTeamGame.Create("pisti", players.Take(3).ToArray()).Players.Count == 3,
    "Pişti üç kişiyle de başlatılabilmeli.");
Check(PrivateTeamGame.IsAllowedInRoom("batak", players[0]) &&
      !PrivateTeamGame.IsAllowedInRoom("batak", null),
    "Takım oyunları yalnızca kurucusu olan ikili veya grup odalarında kullanılmalı.");

Check(TurkishWordBank.Contains("şemsiye") && !TurkishWordBank.Contains("uydurmaca"),
    "Kelime zinciri yerel Türkçe sözlük kullanmalı.");
Console.WriteLine("Özel takım oyunları; Batak, Pişti, çizim/tahmin, bilgi yarışı, Ludo ve kelime zinciri kuralları başarılı.");
