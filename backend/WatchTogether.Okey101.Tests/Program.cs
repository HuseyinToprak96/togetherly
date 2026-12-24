using WatchTogether.Api.Realtime;

static void Check(bool condition, string message)
{
    if (!condition) throw new InvalidOperationException(message);
}

static Okey101Placement Tile(int id, Okey101Color color, int number) =>
    new(new Okey101Tile(id, color, number), color, number);

static Okey101Placement Joker(int id, Okey101Color color, int number) =>
    new(new Okey101Tile(id, Okey101Color.Red, 1, true), color, number);

static Okey101Placement FalseJoker(int id, Okey101Color color, int number) =>
    new(new Okey101Tile(id, color, number, IsFalseJoker: true), color, number);

static void Reject(Action action, string message)
{
    try { action(); }
    catch (InvalidOperationException) { return; }
    throw new InvalidOperationException(message);
}

static Func<int, int> ShuffleForFirstHand(IReadOnlyList<int> tileIds)
{
    var target = new int?[106];
    target[0] = 0;
    for (var index = 0; index < tileIds.Count; index++) target[105 - 4 * index] = tileIds[index];
    var used = target.Where(id => id.HasValue).Select(id => id!.Value).ToHashSet();
    var rest = Enumerable.Range(0, 106).Where(id => !used.Contains(id)).GetEnumerator();
    for (var index = 0; index < target.Length; index++)
        if (target[index] is null)
        {
            if (!rest.MoveNext()) throw new InvalidOperationException("Eksik taş.");
            target[index] = rest.Current;
        }
    var shuffled = Enumerable.Range(0, 106).ToArray();
    var choices = new Queue<int>();
    for (var index = shuffled.Length - 1; index > 0; index--)
    {
        var targetIndex = Array.IndexOf(shuffled, target[index]!.Value, 0, index + 1);
        choices.Enqueue(targetIndex);
        (shuffled[index], shuffled[targetIndex]) = (shuffled[targetIndex], shuffled[index]);
    }
    return _ => choices.Dequeue();
}

var red = Okey101Color.Red;
var blue = Okey101Color.Blue;
var black = Okey101Color.Black;
var yellow = Okey101Color.Yellow;

Check(Okey101Rules.IsValidMeld([Tile(1, red, 10), Joker(2, red, 11), Tile(3, red, 12)]), "Okey seri boşluğunu tamamlamalı.");
Check(Okey101Rules.IsValidMeld([Tile(1, red, 9), Tile(2, blue, 9), Joker(3, black, 9)]), "Okey farklı renkli aynı sayı perini tamamlamalı.");
Check(Okey101Rules.IsValidMeld([Tile(1, red, 9), Tile(2, red, 10), FalseJoker(3, red, 11)]), "Sahte okey kendi taş değerinde kullanılabilmeli.");
Check(!Okey101Rules.IsValidMeld([Tile(1, red, 9), Tile(2, red, 10), FalseJoker(3, red, 12)]), "Sahte okey başka taşın yerine kullanılamamalı.");
Check(!Okey101Rules.IsValidMeld([Tile(1, red, 12), Tile(2, red, 13), Tile(3, red, 1)]), "13-1 dönüşü geçersiz olmalı.");
Check(!Okey101Rules.IsValidMeld([Tile(1, red, 9), Tile(2, red, 9), Tile(3, blue, 9)]), "Aynı renkli taşlar aynı sette kullanılamamalı.");
Check(!Okey101Rules.IsValidMeld([Tile(1, red, 8), Tile(1, red, 9), Tile(3, red, 10)]), "Aynı fiziksel taş iki kez kullanılamamalı.");
Check(!Okey101Rules.IsValidMeld([new(new Okey101Tile(1, red, 8), red, 9), Tile(2, red, 10), Tile(3, red, 11)]), "Normal taş başka bir taş olarak sunulamamalı.");

IReadOnlyList<Okey101Placement>[] opening =
[
    [Tile(1, red, 10), Tile(2, red, 11), Tile(3, red, 12), Tile(4, red, 13)],
    [Tile(5, blue, 7), Tile(6, blue, 8), Tile(7, blue, 9)],
    [Tile(8, red, 11), Tile(9, blue, 11), Tile(10, black, 11)]
];
Check(Okey101Rules.IsValidSeriesOpening(opening), "103 puanlık seri açılabilmeli.");
Check(!Okey101Rules.IsValidSeriesOpening(opening[..2]), "101 altı seri açılamamalı.");
Check(!Okey101Rules.IsValidSeriesOpening([opening[0], opening[0]]), "Aynı taş farklı perlerde tekrar kullanılamamalı.");

IReadOnlyList<Okey101Placement>[] pairs =
[
    [Tile(1, red, 1), Tile(2, red, 1)],
    [Tile(3, blue, 2), Tile(4, blue, 2)],
    [Tile(5, black, 3), Tile(6, black, 3)],
    [Tile(7, yellow, 4), Tile(8, yellow, 4)],
    [Tile(9, red, 5), Tile(10, red, 5)]
];
Check(Okey101Rules.IsValidPairOpening(pairs), "Beş çift açılabilmeli.");
Check(!Okey101Rules.IsValidPairOpening(pairs[..4]), "Beşten az çift açılamamalı.");
Check(!Okey101Rules.IsValidPairOpening([.. pairs, pairs[0]]), "Aynı çift tekrar kullanılamamalı.");
Check(!Okey101Rules.IsValidPairOpening([.. pairs[..4], new[] { Tile(9, red, 5), Tile(10, blue, 5) }]), "Farklı renkler çift oluşturmamalı.");

var players = Enumerable.Range(0, 4).Select(_ => Guid.NewGuid()).ToArray();
var round = new Okey101Round(players, 0, upper => upper - 1);
var initial = players.Select(round.Snapshot).ToArray();
Check(initial[0].MyTiles.Length == 22 && initial.Skip(1).All(view => view.MyTiles.Length == 21), "İlk oyuncu 22, diğerleri 21 taş almalı.");
Check(initial[0].PlayerScores is null && initial[0].TeamScores is null, "Puanlar el bitmeden açıklanmamalı.");
Check(initial[0].StockCount == 20 && initial[0].Indicator.Number == 1, "Gösterge ve kapalı taşlar dağıtılmalı.");
var dealt = initial.SelectMany(view => view.MyTiles).Append(initial[0].Indicator).ToArray();
Check(dealt.Select(tile => tile.Id).Distinct().Count() == 86, "Dağıtılan taşlar ve gösterge benzersiz olmalı.");
Check(dealt.Count(tile => tile.IsFalseJoker) == 2, "İki sahte okey dağıtılmalı.");
Check(dealt.Where(tile => tile.IsFalseJoker).All(tile => !tile.IsJoker && tile.Color == red && tile.Number == 2),
    "Sahte okey göstergeyi izleyen taşı temsil etmeli.");
Check(dealt.Where(tile => tile.IsJoker).All(tile => !tile.IsFalseJoker && tile.Color == red && tile.Number == 2),
    "Gerçek okeyler göstergeyi izleyen taş olmalı.");
Reject(() => round.Snapshot(Guid.NewGuid()), "Masa dışındaki kullanıcı elleri görememeli.");
Reject(() => round.DrawFromStock(players[0]), "İlk oyuncu taş çekmeden atmalı.");
Reject(() => round.Discard(players[1], initial[1].MyTiles[0].Id), "Sıra dışı oyuncu taş atamamalı.");
Reject(() => round.Discard(players[0], initial[1].MyTiles[0].Id), "Rakibin taşı atılamamalı.");
Reject(() => round.Open(players[0], false, [[new(-1, red, 1), new(-2, red, 2), new(-3, red, 3)]]),
    "Sahip olunmayan taşlarla açılamamalı.");
Check(round.Snapshot(players[0]).MyTiles.Length == 22, "Geçersiz hamle eli değiştirmemeli.");
var discarded = initial[0].MyTiles[0];
round.Discard(players[0], discarded.Id);
round.TakeLastDiscard(players[1]);
Check(round.Snapshot(players[1]).MyTiles.Any(tile => tile.Id == discarded.Id), "Yandaki taş sonraki oyuncuya geçmeli.");
Reject(() => round.Discard(players[1], discarded.Id), "Yandan alınan taş işlenmeden atılamamalı.");
Reject(() => round.DrawFromStock(players[1]), "Aynı turda iki kez taş çekilememeli.");

var plannedHand = new[] { 18, 20, 22, 24, 38, 40, 42, 21, 46, 72, 16 };
var openingRound = new Okey101Round(players, 0, ShuffleForFirstHand(plannedHand));
IReadOnlyList<Okey101MoveTile>[] moves =
[
    [new(18, red, 10), new(20, red, 11), new(22, red, 12), new(24, red, 13)],
    [new(38, blue, 7), new(40, blue, 8), new(42, blue, 9)],
    [new(21, red, 11), new(46, blue, 11), new(72, black, 11)]
];
Reject(() => openingRound.Open(players[0], false, [.. moves, moves[0]]),
    "Aynı fiziksel taş iki perde kullanılamamalı.");
Check(openingRound.Snapshot(players[0]).MyTiles.Length == 22, "Geçersiz açılış eli değiştirmemeli.");
openingRound.Open(players[0], false, moves);
var opened = openingRound.Snapshot(players[0]);
Check(opened.Players[0].Opened && opened.MyTiles.Length == 12 && opened.Melds.Length == 3,
    "Geçerli açılış taşları masaya taşınmalı.");
opened.Melds[0].Tiles[0] = Joker(-1, yellow, 1);
Check(openingRound.Snapshot(players[0]).Melds[0].Tiles[0].Tile.Id == 18, "Görünüm değişikliği sunucu durumunu değiştirmemeli.");
Reject(() => openingRound.AddToMeld(players[0], 0, [new(-1, red, 9)]), "Elde olmayan taş işlenememeli.");
openingRound.AddToMeld(players[0], 0, [new(16, red, 9)]);
Check(openingRound.Snapshot(players[0]).Melds[0].Tiles.Length == 5 && openingRound.Snapshot(players[0]).MyTiles.Length == 11,
    "Geçerli taş masadaki pere işlenmeli.");

var winningHand = new[] { 18, 20, 22, 24, 38, 40, 42, 21, 46, 72, 44, 47, 48, 50, 52, 54, 56, 78, 80, 82, 16, 17 };
var winningRound = new Okey101Round(players, 0, ShuffleForFirstHand(winningHand));
winningRound.Open(players[0], false, moves);
winningRound.PlayMeld(players[0], [new(44, blue, 10), new(47, blue, 11), new(48, blue, 12), new(50, blue, 13)]);
winningRound.PlayMeld(players[0], [new(52, black, 1), new(54, black, 2), new(56, black, 3)]);
winningRound.PlayMeld(players[0], [new(78, yellow, 1), new(80, yellow, 2), new(82, yellow, 3)]);
winningRound.AddToMeld(players[0], 0, [new(17, red, 9)]);
winningRound.Discard(players[0], 16);
var result = winningRound.Snapshot(players[1]);
Check(result.Finished && result.Winner == players[0] && result.PlayerScores!.SequenceEqual([-101, 202, 202, 202]),
    "Kazanan ve açmayan oyuncuların puanları uygulanmalı.");
Check(result.TeamScores!.SequenceEqual([101, 404]), "Karşılıklı oturan oyuncular takım olmalı.");

var exhaustedRound = new Okey101Round(players, 2, upper => upper - 1);
while (!exhaustedRound.Snapshot(players[0]).Finished)
{
    var view = exhaustedRound.Snapshot(players[0]);
    var player = view.Turn;
    if (view.MustDraw) exhaustedRound.DrawFromStock(player);
    var ownView = exhaustedRound.Snapshot(player);
    exhaustedRound.Discard(player, ownView.MyTiles[0].Id);
}
var exhausted = exhaustedRound.Snapshot(players[0]);
Check(exhausted.StockCount == 0 && exhausted.StockExhausted && exhausted.Winner is null, "Kapalı taşlar bitince el beraberlikle durmalı.");
Check(exhausted.TeamScores!.SequenceEqual([404, 404]), "Kapalı taşlar bitince açmayanlara ceza uygulanmalı.");
Reject(() => exhaustedRound.DrawFromStock(exhausted.Turn), "Biten elde hamle yapılamamalı.");
try
{
    _ = new Okey101Round([players[0], players[0], players[2], players[3]], 0);
    throw new InvalidOperationException("Tekrar eden oyuncular reddedilmeli.");
}
catch (ArgumentException) { }

var match = new Okey101Match(players, 0, upper => upper - 1);
Reject(() => match.AdvanceRound(players[0]), "Bitmemiş el ilerletilememeli.");
for (var roundIndex = 0; roundIndex < Okey101Match.RoundCount; roundIndex++)
{
    var matchRound = match.CurrentRound;
    Check(matchRound.Snapshot(players[0]).Turn == players[roundIndex % 4], "Başlayan oyuncu her elde ilerlemeli.");
    while (!matchRound.Snapshot(players[0]).Finished)
    {
        var view = matchRound.Snapshot(players[0]);
        if (view.MustDraw) matchRound.DrawFromStock(view.Turn);
        matchRound.Discard(view.Turn, matchRound.Snapshot(view.Turn).MyTiles[0].Id);
    }
    Reject(() => match.AdvanceRound(Guid.NewGuid()), "Masada olmayan kullanıcı eli ilerletememeli.");
    match.AdvanceRound(players[0]);
}
var matchResult = match.Snapshot(players[0]);
Check(matchResult.Finished && matchResult.CompletedRounds == 5 && matchResult.TeamScores.SequenceEqual([2020, 2020]),
    "Beş elin takım puanları bir kez toplanmalı.");
Reject(() => match.AdvanceRound(players[0]), "Biten karşılaşma tekrar ilerletilememeli.");

Check(match.Snapshot(Guid.NewGuid()).Round.MyTiles.Length == 0,
    "İzleyici görünümü oyuncuların taşlarını göstermemeli.");

var matchmaking = new Okey101MatchmakingService();
var roomA = Guid.NewGuid();
var roomB = Guid.NewGuid();
for (var index = 0; index < players.Length; index++)
    matchmaking.RegisterConnection(players[index], $"peer-{index}", index < 2 ? roomA : roomB);
matchmaking.SetPairConsent(roomA, players[..2], players[0], true, 0);
matchmaking.SetPairConsent(roomA, players[..2], players[1], true, 5);
matchmaking.SetPairConsent(roomB, players[2..], players[2], true);
Check(matchmaking.ConsumeOpposingPair(roomA, new()) is null, "Dört onay olmadan masa oluşmamalı.");
matchmaking.SetPairConsent(roomB, players[2..], players[3], true);
var table = matchmaking.ConsumeOpposingPair(roomA, new()) ?? throw new InvalidOperationException("Masa oluşmalı.");
Check(table.ApprovedMaximums[players[0]] == 0 && table.ApprovedMaximums[players[1]] == 5,
    "Her oyuncunun onayladığı azami ücret masaya taşınmalı.");
Check(table.PlayerIds.SequenceEqual([players[0], players[2], players[1], players[3]]),
    "Aynı odadaki oyuncular karşılıklı takım olmalı.");
Check(table.ContainsPlayerInRoom(players[0], roomA) && !table.ContainsPlayerInRoom(players[0], roomB),
    "Masa erişimi oyuncunun eşleştiği odayla sınırlandırılmalı.");
Check(matchmaking.GetTablePeerConnectionIds(players[0]).Order().SequenceEqual(new[] { "peer-1", "peer-2", "peer-3" }),
    "Masa oluşturulurken mevcut bağlantılar eşlere bildirilmelidir.");
var tablePeers = matchmaking.GetTablePeers(players[0]);
Check(tablePeers.Length == 3 && tablePeers.Any(peer => peer.AccountId == players[2] && peer.ConnectionId == "peer-2") &&
    tablePeers.Any(peer => peer.AccountId == players[3] && peer.ConnectionId == "peer-3") &&
    tablePeers.Any(peer => peer.AccountId == players[1] && peer.ConnectionId == "peer-1"),
    "Ses bağlantıları doğru oyuncu hesaplarıyla eşleşmelidir.");
Check(matchmaking.GetTablePeers(Guid.NewGuid()).Length == 0, "Masa dışındaki kullanıcı eş bağlantılarını görememeli.");
matchmaking.RegisterConnection(players[2], "peer-2-extra", roomB);
Check(matchmaking.GetTablePeers(players[0]).Count(peer => peer.AccountId == players[2]) == 2,
    "Aynı oyuncunun bütün bağlantıları eşleştirilmelidir.");
matchmaking.RegisterConnection(players[2], "peer-2-wrong-room", roomA);
Check(!matchmaking.GetTablePeers(players[0]).Any(peer => peer.ConnectionId == "peer-2-wrong-room"),
    "Rakibin farklı odadaki bağlantısı masa sesine eklenmemelidir.");
matchmaking.UnregisterConnection("peer-2-wrong-room");
Reject(() => matchmaking.SetPairConsent(roomA, players[..2], players[0], true),
    "Masa oyuncusu aynı anda başka eşleşmeye katılamamalı.");
matchmaking.UnregisterConnection("peer-2");
Check(!matchmaking.GetTablePeerConnectionIds(players[0]).Contains("peer-2"), "Ayrılan bağlantı masadan kaldırılmalı.");
matchmaking.RegisterConnection(players[2], "peer-2-new", roomB);
Check(matchmaking.GetTablePeerConnectionIds(players[0]).Contains("peer-2-new"),
    "Yeniden bağlanan oyuncu tekrar masanın ses eşlerine eklenmeli.");
Check(matchmaking.GetTablePeers(players[0]).Any(peer => peer.AccountId == players[2] && peer.ConnectionId == "peer-2-new") &&
    !matchmaking.GetTablePeers(players[0]).Any(peer => peer.ConnectionId == "peer-2"),
    "Yeniden bağlantının hesap eşlemesi güncellenmelidir.");
Check(matchmaking.RemoveTable(table.Id), "Tamamlanan masa kaldırılabilmeli.");
matchmaking.SetPairConsent(roomA, players[..2], players[0], true);
Check(matchmaking.RemovePairConsent(roomA, players[0]), "Oyuncu ayrıldığında bekleyen onay kaldırılmalı.");

var teamRoomA = Guid.NewGuid();
var teamRoomB = Guid.NewGuid();
var teamPlayers = Enumerable.Range(0, 4).Select(_ => Guid.NewGuid()).ToArray();
for (var index = 0; index < teamPlayers.Length; index++)
    matchmaking.RegisterConnection(teamPlayers[index], $"team-peer-{index}", index < 2 ? teamRoomA : teamRoomB);
matchmaking.SetTeamGamePairConsent(teamRoomA, "pisti", teamPlayers[..2], teamPlayers[0], true);
matchmaking.SetTeamGamePairConsent(teamRoomA, "pisti", teamPlayers[..2], teamPlayers[1], true);
matchmaking.SetTeamGamePairConsent(teamRoomB, "pisti", teamPlayers[2..], teamPlayers[2], true);
matchmaking.SetTeamGamePairConsent(teamRoomB, "pisti", teamPlayers[2..], teamPlayers[3], true);
var teamTable = matchmaking.ConsumeOpposingTeamGamePair(teamRoomA, "pisti") ??
    throw new InvalidOperationException("İkili oda takım oyunu eşleşmesi oluşmalı.");
Check(teamTable.PlayerIds.SequenceEqual([teamPlayers[0], teamPlayers[2], teamPlayers[1], teamPlayers[3]]),
    "İkili oda takım eşleşmesi aynı odadaki oyuncuları karşılıklı takım yapmalı.");
Check(teamTable.ContainsPlayerInRoom(teamPlayers[0], teamRoomA) &&
    !teamTable.ContainsPlayerInRoom(teamPlayers[0], teamRoomB),
    "Takım oyunu oyuncu oda erişimi doğru sınırlandırılmalı.");
Check(matchmaking.GetTeamGameTablePeers(teamPlayers[0]).Length == 3,
    "Takım oyunu masasında üç rakip/eş ses bağlantısı bulunmalı.");
Check(matchmaking.RemoveTeamGameTable(teamTable.Id),
    "Tamamlanan ikili oda takım oyunu masası kaldırılmalı.");

var pistiPlayers = teamPlayers[..2];
var pistiMatch = PrivateTeamGame.Create("pisti", pistiPlayers);
Check(pistiMatch.ContainsPlayer(pistiPlayers[0]) && pistiMatch.ContainsPlayer(pistiPlayers[1]),
    "İki kişilik Pişti iki farklı oyuncuyla oluşturulmalı.");
Check(pistiMatch.Snapshot(pistiPlayers[0]).State is PistiMatchView,
    "İki kişilik Pişti görünümü alınabilmeli.");
var pistiSnapshot = pistiMatch.Snapshot(pistiPlayers[0]).State as PistiMatchView ??
    throw new InvalidOperationException("Pişti görünümü beklenmeli.");
Check(pistiSnapshot.Players.Length == 2,
    "İki kişilik Pişti iki oyuncu göstermeli.");

var drawGuessMatch = PrivateTeamGame.Create("draw-guess", pistiPlayers);
var drawSnapshot = drawGuessMatch.Snapshot(pistiPlayers[0]).State as DrawGuessMatchView ??
    throw new InvalidOperationException("Çiz & Tahmin görünümü beklenmeli.");
Check(drawSnapshot.Players.Length == 2 && drawSnapshot.RemainingSeconds is > 0 and <= 60,
    "İki kişilik Çiz & Tahmin iki oyuncu ve geri sayım göstermeli.");
long gameTime = 10_000;
var quickGuess = new DrawGuessMatch(pistiPlayers, () => gameTime);
var quickPrompt = quickGuess.Snapshot(pistiPlayers[0]).Prompt ??
    throw new InvalidOperationException("Çizen oyuncu gizli kelimeyi görmeli.");
quickGuess.Guess(pistiPlayers[1], quickPrompt);
var quickScore = ((DrawGuessMatchView)quickGuess.Snapshot(pistiPlayers[1])).TeamScores[1];
gameTime = 10_000;
var lateGuess = new DrawGuessMatch(pistiPlayers, () => gameTime);
var latePrompt = lateGuess.Snapshot(pistiPlayers[0]).Prompt ??
    throw new InvalidOperationException("Çizen oyuncu gizli kelimeyi görmeli.");
gameTime += 30_000;
lateGuess.Guess(pistiPlayers[1], latePrompt);
var lateScore = ((DrawGuessMatchView)lateGuess.Snapshot(pistiPlayers[1])).TeamScores[1];
Check(quickScore == 100 && lateScore == 55 && quickScore > lateScore,
    "Hızlı doğru tahmin daha yüksek puan kazandırmalı.");

var quizMatch = PrivateTeamGame.Create("team-quiz", pistiPlayers);
var quizSnapshot = quizMatch.Snapshot(pistiPlayers[0]).State as TeamQuizMatchView ??
    throw new InvalidOperationException("Bilgi yarışması görünümü beklenmeli.");
Check(quizSnapshot.Players.Length == 2 && quizSnapshot.Turn == pistiPlayers[0],
    "İki kişilik bilgi yarışması sırayla iki oyuncuya dönmeli.");

var oneRoundMatch = new Okey101Match(players, 0, upper => upper - 1, new Okey101Ruleset(Rounds: 1));
var oneRound = oneRoundMatch.CurrentRound;
while (!oneRound.Snapshot(players[0]).Finished)
{
    var view = oneRound.Snapshot(players[0]);
    if (view.MustDraw) oneRound.DrawFromStock(view.Turn);
    oneRound.Discard(view.Turn, oneRound.Snapshot(view.Turn).MyTiles[0].Id);
}
oneRoundMatch.AdvanceRound(players[0]);
Check(oneRoundMatch.Snapshot(players[0]) is { Finished: true, RoundNumber: 1, CompletedRounds: 1 },
    "Yönetici tarafından belirlenen tek elli karşılaşma doğru bitmeli.");

Console.WriteLine("101 Okey per, açılış ve tur kontrolleri başarılı.");
