using System.Net;
using System.Globalization;
using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Text.Json.Nodes;
using System.Text.Json;
using Google.Apis.Auth.OAuth2;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Http.Features;
using Microsoft.AspNetCore.Hosting.Server;
using Microsoft.AspNetCore.Hosting.Server.Features;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.AspNetCore.SignalR;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Logging.Abstractions;
using WatchTogether.Api.Controllers;
using WatchTogether.Api.Authentication;
using WatchTogether.Api.Hubs;
using WatchTogether.Api.Moderation;
using WatchTogether.Api.Payments;
using WatchTogether.Api.Realtime;
using WatchTogether.Application.Providers;
using WatchTogether.Application.Contracts;
using WatchTogether.Domain.Entities;
using WatchTogether.Infrastructure;
using WatchTogether.Infrastructure.Persistence;

await CustomRoleTests.Run();
await IpBanTests.Run();
await DeviceBanTests.Run();
GoldWheelRulesTests.Run();

foreach (var playerCount in Enumerable.Range(3, 14))
{
    var tournament = new RoomTournament("backgammon", "league", 90);
    var contestants = Enumerable.Range(0, playerCount)
        .Select(index => new TournamentPlayer(Guid.NewGuid(), $"Oyuncu {index + 1}", null)).ToArray();
    foreach (var contestant in contestants) tournament.Join(contestant);
    tournament.Start(0);
    var pairings = new HashSet<(Guid, Guid)>();
    while (!tournament.Finished && tournament.CurrentRound?.Phase == "league")
    {
        var matches = tournament.CurrentRound.Slots.Select(slot => slot.Match).OfType<TournamentMatch>().ToArray();
        foreach (var match in matches)
        {
            var pair = match.Players.Select(player => player.AccountId).Order().ToArray();
            Check(pairings.Add((pair[0], pair[1])), "league opponents meet only once");
            tournament.CompleteGame(match.Id, 0, 0);
        }
        Check(tournament.Advance(3000), "league advances when all matches finish");
    }
    Check(pairings.Count == playerCount * (playerCount - 1) / 2,
        "league schedules every pair exactly once for 3-16 players");

    var knockout = new RoomTournament("backgammon", "elimination", 90);
    foreach (var contestant in contestants) knockout.Join(contestant);
    knockout.Start(0);
    var knockoutGames = 0;
    while (!knockout.Finished)
    {
        var matches = knockout.CurrentRound!.Slots.Select(slot => slot.Match).OfType<TournamentMatch>().ToArray();
        foreach (var match in matches)
        {
            knockout.CompleteGame(match.Id, 0, 0);
            knockoutGames++;
            if (matches.Any(other => !other.Finished))
                Check(knockout.NextRoundAt is null, "elimination round waits for every match");
        }
        Check(knockout.Advance(3000), "completed elimination round advances");
    }
    Check(knockout.Champion is not null && knockoutGames == playerCount - 1,
        "random byes produce one champion and n-1 matches for 3-16 players");
}

var tournamentSeries = new RoomTournament("memory-match", "elimination", 90);
var tournamentPlayers = Enumerable.Range(0, 3)
    .Select(index => new TournamentPlayer(Guid.NewGuid(), $"Oyuncu {index + 1}", null)).ToArray();
var tiedLeague = new RoomTournament("backgammon", "league", 90);
foreach (var contestant in tournamentPlayers) tiedLeague.Join(contestant);
tiedLeague.Start(0);
while (tiedLeague.CurrentRound?.Phase == "league")
{
    var match = tiedLeague.CurrentRound.Slots.Select(slot => slot.Match).OfType<TournamentMatch>().Single();
    var firstIndex = Array.FindIndex(tournamentPlayers, player => player.AccountId == match.Players[0].AccountId);
    var secondIndex = Array.FindIndex(tournamentPlayers, player => player.AccountId == match.Players[1].AccountId);
    tiedLeague.CompleteGame(match.Id, (firstIndex + 1) % 3 == secondIndex ? 0 : 1, 0);
    tiedLeague.Advance(3000);
}
Check(!tiedLeague.Finished && tiedLeague.CurrentRound?.Phase == "playoff" &&
      tiedLeague.Points.Values.All(points => points == 1),
    "a tied league starts a playoff instead of declaring a champion");
while (!tiedLeague.Finished)
{
    foreach (var match in tiedLeague.CurrentRound!.Slots.Select(slot => slot.Match).OfType<TournamentMatch>())
        tiedLeague.CompleteGame(match.Id, 0, 0);
    tiedLeague.Advance(3000);
}
Check(tiedLeague.Champion is not null, "league playoff produces one champion");
foreach (var contestant in tournamentPlayers) tournamentSeries.Join(contestant);
tournamentSeries.Start(0);
var tournamentMatch = tournamentSeries.CurrentRound!.Slots.Select(slot => slot.Match).OfType<TournamentMatch>().Single();
Check(!tournamentSeries.CanWatch(tournamentMatch.Players[0].AccountId, Guid.NewGuid()),
    "players cannot request a nonexistent match");
tournamentSeries.CompleteGame(tournamentMatch.Id, 0, 0);
tournamentSeries.CompleteGame(tournamentMatch.Id, null, 0);
tournamentSeries.CompleteGame(tournamentMatch.Id, 1, 0);
Check(!tournamentMatch.Finished && tournamentSeries.NextRoundAt is null,
    "memory match draws do not count as a win and the round waits for two wins");
tournamentSeries.CompleteGame(tournamentMatch.Id, 0, 0);
Check(tournamentMatch.Finished && tournamentMatch.Winner == tournamentMatch.Players[0].AccountId &&
      !tournamentSeries.Advance(2999) && tournamentSeries.Advance(3000),
    "memory match requires two wins and the next round starts after the transition");

var watchTournament = new RoomTournament("backgammon", "elimination", 90);
foreach (var index in Enumerable.Range(0, 4))
    watchTournament.Join(new TournamentPlayer(Guid.NewGuid(), $"Oyuncu {index + 1}", null));
watchTournament.Start(0);
var concurrentMatches = watchTournament.CurrentRound!.Slots.Select(slot => slot.Match).OfType<TournamentMatch>().ToArray();
var watchingPlayer = concurrentMatches[0].Players[0].AccountId;
Check(watchTournament.CanWatch(watchingPlayer, concurrentMatches[0].Id) &&
      !watchTournament.CanWatch(watchingPlayer, concurrentMatches[1].Id) &&
      watchTournament.CanWatch(null, concurrentMatches[1].Id),
    "active players can only watch their own match while spectators may select another");
var restrictedView = watchTournament.ViewFor(watchingPlayer, concurrentMatches[1].Id);
Check(restrictedView.WatchingMatch == concurrentMatches[0].Id &&
      restrictedView.Backgammon?.Players.Contains(watchingPlayer) == true,
    "a player requesting another match receives only their own game state");
watchTournament.CompleteGame(concurrentMatches[0].Id, 0, 0);
Check(watchTournament.CanWatch(watchingPlayer, concurrentMatches[1].Id) &&
      watchTournament.NextRoundAt is null && !watchTournament.Advance(3000),
    "finished players can spectate but the next round waits for every match");

foreach (var mode in new[] { "elimination", "league" })
foreach (var count in Enumerable.Range(3, 14))
{
    var prepared = new RoomTournament("backgammon", mode, 90);
    foreach (var index in Enumerable.Range(0, count))
        prepared.Join(new TournamentPlayer(Guid.NewGuid(), $"Hazır {index}", null));
    prepared.Prepare();
    var preview = prepared.ViewFor(null, null).PreparedMatches!;
    Check(!prepared.Started && prepared.CurrentRound is null && preview.Length > 0,
        "preparing creates a preview without starting games");
    prepared = RoomTournament.Restore(JsonSerializer.Deserialize<TournamentCheckpoint>(
        JsonSerializer.Serialize(prepared.Checkpoint()))!);
    prepared.Start(0);
    var actual = prepared.CurrentRound!.Slots;
    Check(preview.Select(m => (m.First.AccountId, m.Second?.AccountId))
            .SequenceEqual(actual.Select(slot => (slot.First.AccountId, slot.Second?.AccountId))) &&
          actual.Where(slot => slot.Second is not null).All(slot => slot.Match?.Backgammon is not null),
        "prepared matches survive restore and all start together with identical pairings");
}
var changedRoster = new RoomTournament("backgammon", "elimination", 90);
foreach (var index in Enumerable.Range(0, 3))
    changedRoster.Join(new TournamentPlayer(Guid.NewGuid(), $"Katılımcı {index}", null));
changedRoster.Prepare();
changedRoster.Leave(changedRoster.Players[0].AccountId);
Check(!changedRoster.HasPreparedMatches && changedRoster.ViewFor(null, null).PreparedMatches is null,
    "changing the roster invalidates prepared pairings");

var restoredTournament = RoomTournament.Restore(JsonSerializer.Deserialize<TournamentCheckpoint>(
    JsonSerializer.Serialize(watchTournament.Checkpoint()))!);
Check(restoredTournament.CurrentRound?.Slots.Count == 2 &&
      restoredTournament.CurrentRound.Slots.Single(slot => slot.Match?.Id == concurrentMatches[0].Id).Finished &&
      !restoredTournament.CanWatch(concurrentMatches[1].Players[0].AccountId, concurrentMatches[0].Id),
    "restart restores match progress and keeps active-player spectating restrictions");
var savedTournamentMatch = concurrentMatches[1].Checkpoint();
var inconsistentPlayersRejected = false;
try
{
    TournamentMatch.Restore(savedTournamentMatch with
    {
        Backgammon = savedTournamentMatch.Backgammon! with { Players = [Guid.NewGuid(), Guid.NewGuid()] }
    }, "backgammon", 90);
}
catch (InvalidDataException) { inconsistentPlayersRejected = true; }
Check(inconsistentPlayersRejected, "tournament restore rejects game state belonging to different players");

var disconnectTournament = new RoomTournament("backgammon", "elimination", 90);
foreach (var index in Enumerable.Range(0, 4))
    disconnectTournament.Join(new TournamentPlayer(Guid.NewGuid(), $"Bağlantı {index + 1}", null));
disconnectTournament.Start(0);
var disconnectMatch = disconnectTournament.CurrentRound!.Slots.Select(slot => slot.Match).OfType<TournamentMatch>().First();
var allConnected = disconnectTournament.Players.Select(player => player.AccountId).ToHashSet();
var absent = disconnectMatch.Players.Select(player => player.AccountId).ToHashSet();
var othersConnected = allConnected.Except(absent).ToHashSet();
disconnectTournament.Tick(1000, othersConnected);
disconnectTournament.Tick(60999, othersConnected);
Check(!disconnectMatch.Finished, "disconnected players receive the full 60-second grace period");
disconnectTournament.Tick(61000, othersConnected);
Check(disconnectMatch.Finished && disconnectMatch.Winner is null &&
      absent.All(id => disconnectTournament.Forfeited.Contains(id)) && disconnectTournament.NextRoundAt is null,
    "both players forfeiting together eliminates both while other matches keep the round open");
var reconnectTournament = new RoomTournament("backgammon", "elimination", 90);
foreach (var contestant in tournamentPlayers) reconnectTournament.Join(contestant);
reconnectTournament.Start(0);
var reconnectMatch = reconnectTournament.CurrentRound!.Slots.Select(slot => slot.Match).OfType<TournamentMatch>().Single();
var reconnecting = reconnectMatch.Players[0].AccountId;
var reconnectAll = reconnectTournament.Players.Select(player => player.AccountId).ToHashSet();
var reconnectMissing = reconnectAll.Where(id => id != reconnecting).ToHashSet();
reconnectTournament.Tick(1000, reconnectMissing);
reconnectTournament.Tick(30000, reconnectAll);
reconnectTournament.Tick(61000, reconnectMissing);
reconnectTournament.Tick(120999, reconnectMissing);
Check(!reconnectMatch.Finished, "reconnection resets the 60-second grace period");
reconnectTournament.Tick(121000, reconnectMissing);
Check(reconnectMatch.Finished && reconnectMatch.Winner == reconnectMatch.Players[1].AccountId,
    "a player disconnected for a fresh 60 seconds forfeits to their opponent");

var staticTestRoot = Path.Combine(Path.GetTempPath(), $"togetherly-static-{Guid.NewGuid():N}");
Directory.CreateDirectory(Path.Combine(staticTestRoot, "assets"));
try
{
    await File.WriteAllTextAsync(Path.Combine(staticTestRoot, "index.html"), "index");
    await File.WriteAllTextAsync(Path.Combine(staticTestRoot, "assets", "app-abc_def-.js"), "hashed");
    await File.WriteAllTextAsync(Path.Combine(staticTestRoot, "assets", "app.js"), "unversioned");
    var staticBuilder = WebApplication.CreateBuilder(new WebApplicationOptions
    {
        WebRootPath = staticTestRoot,
        EnvironmentName = "Production"
    });
    staticBuilder.Logging.ClearProviders();
    staticBuilder.WebHost.UseUrls("http://127.0.0.1:0");
    await using var staticApp = staticBuilder.Build();
    var staticOptions = WatchTogether.Api.StaticFileCaching.CreateOptions();
    staticApp.UseDefaultFiles();
    staticApp.UseStaticFiles(staticOptions);
    staticApp.MapFallbackToFile("index.html", staticOptions);
    await staticApp.StartAsync();
    var address = staticApp.Services.GetRequiredService<IServer>().Features.Get<IServerAddressesFeature>()!.Addresses.Single();
    using var client = new HttpClient { BaseAddress = new Uri(address) };
    using var root = await client.GetAsync("/");
    using var fallback = await client.GetAsync("/room/abc");
    using var direct = await client.GetAsync("/index.html");
    using var versioned = await client.GetAsync("/assets/app-abc_def-.js");
    using var unversioned = await client.GetAsync("/assets/app.js");
    using var conditional = new HttpRequestMessage(HttpMethod.Get, "/room/abc");
    conditional.Headers.IfNoneMatch.Add(fallback.Headers.ETag!);
    using var notModified = await client.SendAsync(conditional);
    Check(root.Headers.CacheControl?.NoCache == true && fallback.Headers.CacheControl?.NoCache == true &&
          direct.Headers.CacheControl?.NoCache == true && notModified.StatusCode == HttpStatusCode.NotModified &&
          notModified.Headers.CacheControl?.NoCache == true,
        "index is revalidated for root, direct and client-side routes");
    Check(versioned.Headers.CacheControl?.MaxAge == TimeSpan.FromDays(365) &&
          versioned.Headers.CacheControl.Extensions.Any(extension => extension.Name == "immutable") &&
          unversioned.Headers.CacheControl is null,
        "only fingerprinted assets get immutable caching, including hashes containing dashes and underscores");
    await staticApp.StopAsync();
}
finally
{
    Directory.Delete(staticTestRoot, recursive: true);
}

var admin = Guid.NewGuid();
var other = Guid.NewGuid();
var giftRoom = new LiveRoom(Guid.NewGuid(), true, false, null, false);
giftRoom.Members["recipient"] = new LiveMember("recipient", "Deniz", false, false, false, other);
var firstRoomGift = giftRoom.SetMemberGift("recipient", other, "heart");
var secondRoomGift = giftRoom.SetMemberGift("recipient", other, "crown");
Check(firstRoomGift is not null && secondRoomGift is not null &&
      secondRoomGift.Revision > firstRoomGift.Revision &&
      giftRoom.Members["recipient"].LastGift == secondRoomGift &&
      giftRoom.SetMemberGift("recipient", admin, "star") is null,
    "only the latest room gift is retained on its recipient and a different account cannot replace it");
var tipOperation = (admin, Guid.NewGuid());
var firstRoomTip = giftRoom.SetMemberGift("recipient", other, "gold", tipOperation);
var laterRoomGift = giftRoom.SetMemberGift("recipient", other, "star");
var retriedRoomTip = giftRoom.SetMemberGift("recipient", other, "gold", tipOperation);
Check(firstRoomTip == retriedRoomTip && giftRoom.Members["recipient"].LastGift == laterRoomGift,
    "retrying a gold transfer does not replace a more recent room gift");
giftRoom.Members.Remove("recipient");
Check(giftRoom.SetMemberGift("recipient", other, "star") is null,
    "a gift finishing after the recipient leaves does not recreate their room state");
var taskDefinitions = new[]
{
    new DailyTaskDefinition("friend-call", 2, "gold", 1, 5),
    new DailyTaskDefinition("friend-message", 2, "gold", 2),
}.Concat(Enumerable.Range(2, 8).Select(index =>
    new DailyTaskDefinition("public-room", 60, "gold", index + 1))).ToArray();
Check(DailyTaskRules.Valid(taskDefinitions) &&
      !DailyTaskRules.Valid(taskDefinitions[..9]) &&
      !DailyTaskRules.Valid(taskDefinitions.Select((item, index) =>
          index == 0 ? item with { CallMinutes = 0 } : item).ToArray()),
    "daily tasks require ten valid definitions and a minimum call duration");
var gameTaskTypes = new[] { "backgammon", "batak", "draw-guess", "team-quiz", "team-ludo", "word-chain", "element-parkour" };
Check(gameTaskTypes.All(type => DailyTaskRules.Valid(
          Enumerable.Range(1, 10).Select(amount => new DailyTaskDefinition(type, 1, "gold", amount)).ToArray())),
    "daily tasks accept every supported game type");
var legacyTaskDefinitions = taskDefinitions.Select(task => task with { Reward = "voice", RewardAmount = 1 }).ToArray();
var normalizedTaskDefinitions = DailyTaskRules.NormalizeGoldRewards(legacyTaskDefinitions);
Check(DailyTaskRules.Valid(normalizedTaskDefinitions) &&
      normalizedTaskDefinitions.Select(task => task.RewardAmount).SequenceEqual(Enumerable.Range(1, 10)),
    "legacy daily task settings keep their goals but normalize rewards to 1 through 10 gold");
Check(DailyTaskRules.PeriodKey(DateTimeOffset.Parse("2026-12-22T08:59:59Z")) == "20261221" &&
      DailyTaskRules.PeriodKey(DateTimeOffset.Parse("2026-12-22T09:00:00Z")) == "20261222",
    "daily task period changes at noon in Turkey");
var activeGamePeriod = DailyTaskRules.Period(DateTimeOffset.Parse("2026-12-23T09:00:00Z"));
var gamePeriodsToSettle = DailyGamePrizeService.PreviousPeriods(activeGamePeriod);
Check(gamePeriodsToSettle.Length == 7 &&
      gamePeriodsToSettle[0] == activeGamePeriod.AddDays(-1) &&
      gamePeriodsToSettle[^1] == activeGamePeriod.AddDays(-7),
    "daily game prize settlement includes the period that just closed at noon in Turkey");
var taskProgress = new FirebaseDailyTaskProgress { ActiveSince = 100 };
var firstCall = Guid.NewGuid();
var secondCall = Guid.NewGuid();
var thirdCall = Guid.NewGuid();
var personOne = Guid.NewGuid();
var personTwo = Guid.NewGuid();
DailyTaskRules.Apply(taskProgress, taskDefinitions, new("friend-message", "early-message", 110, PersonId: personOne));
DailyTaskRules.Apply(taskProgress, taskDefinitions, new("friend-call", "short-call", 120, 299, personOne, firstCall));
DailyTaskRules.Apply(taskProgress, taskDefinitions, new("friend-call", "first-call", 121, 300, personOne, firstCall));
DailyTaskRules.Apply(taskProgress, taskDefinitions, new("friend-call", "repeat-person", 122, 300, personOne, secondCall));
Check(taskProgress.Current == 1 && taskProgress.Completed == 0,
    "call tasks count distinct people only after a single call reaches the minimum");
DailyTaskRules.Apply(taskProgress, taskDefinitions, new("friend-call", "second-person", 123, 300, personTwo, thirdCall));
DailyTaskRules.Apply(taskProgress, taskDefinitions, new("friend-message", "stale-message", 122, PersonId: personOne));
Check(taskProgress.Completed == 1 && taskProgress.Current == 0 && taskProgress.Gold == 1,
    "completing a task grants its ordered gold reward and does not count earlier activity");
DailyTaskRules.Apply(taskProgress, taskDefinitions, new("friend-message", "message-one", 124, PersonId: personOne));
DailyTaskRules.Apply(taskProgress, taskDefinitions, new("friend-message", "message-one", 124, PersonId: personTwo));
DailyTaskRules.Apply(taskProgress, taskDefinitions, new("friend-message", "message-two", 125, PersonId: personTwo));
Check(taskProgress.Completed == 2 && taskProgress.Gold == 3 && taskProgress.Current == 0,
    "message tasks count each person and event once and award ordered gold only once");
Check(UsernameRegistry.IsValidNewUsername("Ayşe123"), "new usernames accept Unicode letters and digits");
Check(UsernameRegistry.NormalizeNewUsername("AYŞE123") == "Ayşe123",
    "new usernames start with a capital letter and rest are lowercase");
Check(!UsernameRegistry.IsValidNewUsername("Admin123") &&
      !UsernameRegistry.IsValidNewUsername("Götüzel123") &&
      !UsernameRegistry.IsValidNewUsername("Siktir123"),
    "admin and profanity usernames are rejected");
Check(UsernameRegistry.IsValidNewUsername("Abcdefghijk1234"), "new usernames allow exactly 15 characters");
Check(!UsernameRegistry.IsValidNewUsername("Abcdefghijk12345"), "new usernames reject more than 15 characters");
Check(!UsernameRegistry.IsValidNewUsername("Name 123") && !UsernameRegistry.IsValidNewUsername("Name_123"),
    "new usernames reject spaces and punctuation");
var usernamePolicyConfig = new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?>
{
    ["Firebase:DatabaseUrl"] = "https://example.test"
}).Build();
var usernamePolicyDatabase = new FirebaseRealtimeDatabase(new HttpClient(new FakeFirebase()),
    GoogleCredential.FromAccessToken("test"), usernamePolicyConfig);
var usernamePolicyFeatures = new SocialFeatureSettings(usernamePolicyDatabase);
await usernamePolicyFeatures.SetUsernameChangePolicyAsync(new UsernameChangePolicy(24, 50));
Check(await usernamePolicyFeatures.GetUsernameChangePolicyAsync() == new UsernameChangePolicy(24, 50),
    "username change cooldown and inappropriate-name price are configurable");
var inappropriateAccountId = Guid.NewGuid();
var inappropriateChangeId = Guid.NewGuid();
var inappropriateActorId = Guid.NewGuid();
var inappropriatePolicyConfig = new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?>
{
    ["Firebase:DatabaseUrl"] = "https://example.test",
    ["Moderation:AdminAccountIds:0"] = inappropriateActorId.ToString()
}).Build();
var inappropriateDb = new FirebaseRealtimeDatabase(new HttpClient(new FakeFirebase()),
    GoogleCredential.FromAccessToken("test"), inappropriatePolicyConfig);
var inappropriateModeration = new ModerationService(inappropriateDb, inappropriatePolicyConfig);
var inappropriateUsernames = new UsernameRegistry(inappropriateDb);
await new SocialFeatureSettings(inappropriateDb).SetUsernameChangePolicyAsync(new UsernameChangePolicy(24, 50));
await inappropriateDb.PatchRootAsync(new Dictionary<string, object?>
{
    [$"accounts/{inappropriateAccountId:N}"] = new FirebaseAccountRecord(
        inappropriateAccountId, "", "", "Kotuad", "", 0),
    [$"usernameChanges/{inappropriateAccountId:N}/{inappropriateChangeId:N}"] =
        new UsernameChangeRequestRecord(inappropriateChangeId, inappropriateAccountId,
            "Eskiad", "KotuAd", DateTimeOffset.UtcNow.ToUnixTimeMilliseconds())
});
await usernamePolicyFeatures.SetUsernameChangePolicyAsync(new UsernameChangePolicy(24, 50));
var inappropriateController = new ModerationController(inappropriateDb, null!, inappropriateModeration,
    new RoomPresence(), null!, inappropriateUsernames, new TestHubContext())
{
    ControllerContext = new ControllerContext
    {
        HttpContext = new DefaultHttpContext
        {
            User = new ClaimsPrincipal(new ClaimsIdentity(
                [new Claim(ClaimTypes.NameIdentifier, inappropriateActorId.ToString())], "test"))
        }
    }
};
Check(await inappropriateController.MarkUsernameChangeInappropriate(
    inappropriateAccountId, inappropriateChangeId, default) is NoContentResult,
    "inappropriate username changes receive an admin review result");
var inappropriateAccount = await inappropriateDb.GetAsync<FirebaseAccountRecord>($"accounts/{inappropriateAccountId:N}");
Check(inappropriateAccount is { UsernameWasInappropriate: true, UsernameChangeAvailableAt: > 0 } &&
      Regex.IsMatch(inappropriateAccount.DisplayName, @"\AUygunsuz\d{5}\z"),
    "inappropriate usernames become Uygunsuz plus a five-digit temporary name");
Check(UsernameRegistry.IsValid("Legacy User Name"), "legacy usernames remain valid for existing account lookup");
var config = new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?>
{
    ["Firebase:DatabaseUrl"] = "https://example.invalid",
    ["Moderation:AdminAccountIds:0"] = admin.ToString(),
    ["YouTube:ApiKey"] = "test-key",
}).Build();
await GoldWheelServiceTests.Run(config);
var durationPolicy = new YouTubeDurationPolicy(new TestYouTubeClients(), config, NullLogger<YouTubeDurationPolicy>.Instance);
await CheckDurationPolicy();

async Task CheckDurationPolicy()
{
    var shortUrl = "https://youtu.be/boundry0001";
    Check(await durationPolicy.RejectionAsync(shortUrl, default) is null, "exactly seven minutes is allowed");
    Check(await durationPolicy.RejectionAsync("https://www.youtube.com/watch?v=longlonglng", default) is not null,
        "seven minutes and one second is rejected");
    Check(await durationPolicy.RejectionAsync("https://youtube.com/live/livestream1", default) is not null &&
          await durationPolicy.RejectionAsync("https://youtube.com/watch?v=unknown0001", default) is not null,
        "live videos and videos with unknown duration are rejected");
    Check(await durationPolicy.RejectionAsync("https://example.com/song", default) is null,
        "the YouTube duration limit does not affect other providers");
    try
    {
        await durationPolicy.RejectionAsync("https://youtube.com/watch?v=error000001", default);
        throw new Exception("YouTube duration API errors must not allow playback");
    }
    catch (HubException) { }
}
var handler = new FakeFirebase();
var database = new FirebaseRealtimeDatabase(new HttpClient(handler), GoogleCredential.FromAccessToken("test"), config);
var checkpointBackgammon = new Backgammon(admin, other, new Queue<int>([6, 2]).Dequeue);
var restoredBackgammon = Backgammon.Restore(checkpointBackgammon.Snapshot()).Snapshot();
Check(restoredBackgammon.Players.SequenceEqual(checkpointBackgammon.Snapshot().Players) &&
      restoredBackgammon.Board.SequenceEqual(checkpointBackgammon.Snapshot().Board) &&
      restoredBackgammon.Dice.SequenceEqual(checkpointBackgammon.Snapshot().Dice),
    "backgammon checkpoints restore the exact board and turn");
var checkpointMemory = new MemoryMatch(admin, other, _ => 0);
checkpointMemory.Flip(admin, 0);
var restoredMemory = MemoryMatch.Restore(checkpointMemory.Checkpoint()).Snapshot();
Check(restoredMemory.Players.SequenceEqual(checkpointMemory.Snapshot().Players) &&
      restoredMemory.Cards[0] == checkpointMemory.Snapshot().Cards[0] &&
      restoredMemory.Scores.SequenceEqual(checkpointMemory.Snapshot().Scores),
    "memory-match checkpoints restore hidden card order and revealed cards");
Check(MemoryMatchSettingsService.IsValid(new MemoryMatchSettings(30)) &&
      MemoryMatchSettingsService.IsValid(new MemoryMatchSettings(600)) &&
      !MemoryMatchSettingsService.IsValid(new MemoryMatchSettings(29)) &&
      !MemoryMatchSettingsService.IsValid(new MemoryMatchSettings(601)),
    "memory-match round duration settings enforce the supported 30–600 second range");
var okey101BestOfThree = new Okey101Match([admin, other, Guid.NewGuid(), Guid.NewGuid()], 0,
    bestOfThree: true).Snapshot(Guid.Empty);
Check(okey101BestOfThree.BestOfThree && okey101BestOfThree.TeamWins?.SequenceEqual([0, 0]) == true &&
      !okey101BestOfThree.Finished,
    "cross-room Okey 101 matches expose best-of-three state from the first round");
var okey101SeriesPlayers = new[] { admin, other, Guid.NewGuid(), Guid.NewGuid() };
var okey101Series = new Okey101Match(okey101SeriesPlayers, 0, bestOfThree: true);
for (var round = 0; round < 5; round++)
{
    var matchRound = okey101Series.CurrentRound;
    while (!matchRound.SpectatorSnapshot().Finished)
    {
        var state = matchRound.SpectatorSnapshot();
        var activePlayer = state.Turn;
        if (state.MustDraw) matchRound.DrawFromStock(activePlayer);
        matchRound.Discard(activePlayer, matchRound.Snapshot(activePlayer).MyTiles[0].Id);
    }
    okey101Series.AdvanceRound(okey101SeriesPlayers[0]);
}
Check(okey101Series.Snapshot(Guid.Empty) is { Finished: false, RoundNumber: 6, TeamWins: not null } seriesResult &&
      seriesResult.TeamWins.SequenceEqual([0, 0]),
    "tied cross-room Okey 101 rounds do not award a win and continue the series");
var timedMemory = new MemoryMatch(admin, other, upperBound => upperBound - 1);
timedMemory.Flip(admin, 0);
timedMemory.Flip(admin, 1);
var memoryDeadline = timedMemory.Snapshot().RoundEndsAt!.Value;
Check(!timedMemory.ExpireRound(memoryDeadline - 1) &&
      timedMemory.ExpireRound(memoryDeadline) &&
      timedMemory.Snapshot() is { Finished: true, Winner: 0 } &&
      MemoryMatch.Restore(timedMemory.Checkpoint()).Snapshot().Finished,
    "memory-match round expiration is deadline-checked and persists the winner");
var timeoutNow = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
var timeoutCards = Enumerable.Range(0, 8).SelectMany(value => new[] { value, value }).ToArray();
MemoryMatch TimeoutGame(int[] revealed) => MemoryMatch.Restore(new MemoryMatchCheckpoint(
    [admin, other], timeoutCards, new bool[16], [0, 0], revealed, 0,
    timeoutNow + 90_000, false, timeoutNow + 20_000));
var autoMatch = TimeoutGame([]);
Check(!autoMatch.AutoFlip(timeoutNow + 19_999, _ => 0, out _) &&
      autoMatch.AutoFlip(timeoutNow + 20_000, _ => 0, out var autoMismatch) && !autoMismatch &&
      autoMatch.Snapshot() is { Turn: 0, Waiting: false } autoMatched &&
      autoMatched.Scores[0] == 1 && autoMatched.TurnEndsAt == timeoutNow + 40_000 &&
      !autoMatch.AutoFlip(timeoutNow + 20_000, _ => 0, out _),
    "memory timeout matches two random cards once and grants another 20 seconds");
var autoPartial = TimeoutGame([0]);
Check(autoPartial.AutoFlip(timeoutNow + 20_000, _ => 1, out var partialMismatch) && partialMismatch &&
      autoPartial.Snapshot() is { Turn: 0, Waiting: true } partialSnapshot &&
      partialSnapshot.Cards[0].Value == 0 && partialSnapshot.Cards[2].Value == 1,
    "memory timeout keeps the manually opened card and opens one random card");
autoPartial.HideMismatch();
Check(autoPartial.Snapshot() is { Turn: 1, Waiting: false, TurnEndsAt: not null } &&
      MemoryMatch.Restore(autoPartial.Checkpoint()).Snapshot().TurnEndsAt == autoPartial.Snapshot().TurnEndsAt,
    "mismatch gives the next player a persisted fresh deadline");
var autoPartialMatch = TimeoutGame([0]);
Check(autoPartialMatch.AutoFlip(timeoutNow + 20_000, _ => 0, out var partialMatchedMismatch) &&
      !partialMatchedMismatch && autoPartialMatch.Snapshot() is { Turn: 0, Waiting: false } partialMatched &&
      partialMatched.Scores[0] == 1 && partialMatched.TurnEndsAt == timeoutNow + 40_000,
    "matching an already opened card extends the same player's turn");
var roundBeforeTurn = MemoryMatch.Restore(new MemoryMatchCheckpoint(
    [admin, other], timeoutCards, new bool[16], [0, 0], [], 0,
    timeoutNow + 10_000, false, timeoutNow + 20_000));
Check(!roundBeforeTurn.AutoFlip(timeoutNow + 20_000, _ => 0, out _) &&
      roundBeforeTurn.ExpireRound(timeoutNow + 20_000),
    "the overall round deadline takes precedence over automatic turns");
var legacyCards = Enumerable.Range(0, 10).SelectMany(value => new[] { value, value }).ToArray();
var legacyMemory = MemoryMatch.Restore(new MemoryMatchCheckpoint(
    [admin, other], legacyCards, new bool[20], [0, 0], [], 0));
for (var index = 0; index < legacyCards.Length; index += 2)
{
    legacyMemory.Flip(admin, index);
    legacyMemory.Flip(admin, index + 1);
}
Check(legacyMemory.Snapshot() is { Finished: true, Winner: 0 } legacySnapshot &&
      legacySnapshot.Cards.Length == 20 && legacySnapshot.Scores[0] == 10,
    "legacy 20-card memory-match checkpoints remain playable through all ten pairs");
var okey101Settings = new Okey101SettingsService(database);
var okey101Matchmaking = new Okey101MatchmakingService();
var firstPairRoom = Guid.NewGuid();
var secondPairRoom = Guid.NewGuid();
var pairPlayers = Enumerable.Range(0, 4).Select(_ => Guid.NewGuid()).ToArray();
for (var index = 0; index < pairPlayers.Length; index++)
    okey101Matchmaking.RegisterConnection(pairPlayers[index], $"team-pair-{index}", index < 2 ? firstPairRoom : secondPairRoom);
var firstPairQueue = okey101Matchmaking.SetTeamGamePairConsent(firstPairRoom, "pisti", pairPlayers[..2], pairPlayers[0], true)!;
firstPairQueue = okey101Matchmaking.SetTeamGamePairConsent(firstPairRoom, "pisti", pairPlayers[..2], pairPlayers[1], true)!;
Check(firstPairQueue.ConsentedPlayerIds.Length == 2 &&
      okey101Matchmaking.ConsumeOpposingTeamGamePair(firstPairRoom, "pisti") is null,
    "A fully confirmed paired room waits until a second room confirms the same game.");
okey101Matchmaking.SetTeamGamePairConsent(secondPairRoom, "pisti", pairPlayers[2..], pairPlayers[2], true);
okey101Matchmaking.SetTeamGamePairConsent(secondPairRoom, "pisti", pairPlayers[2..], pairPlayers[3], true);
var pairedTeamTable = okey101Matchmaking.ConsumeOpposingTeamGamePair(secondPairRoom, "pisti");
Check(pairedTeamTable is not null && pairedTeamTable.PlayerIds.Length == 4 &&
      pairPlayers.All(player => okey101Matchmaking.GetTeamGameTable(player) == pairedTeamTable),
    "Two confirmed rooms with the same game receive one shared four-player table.");
var pendingPairRoom = Guid.NewGuid();
var pendingPairAccount = Guid.NewGuid();
okey101Matchmaking.RegisterConnection(pendingPairAccount, "team-pair-pending", pendingPairRoom);
okey101Matchmaking.SetTeamGamePairConsent(pendingPairRoom, "batak",
    [pendingPairAccount, Guid.NewGuid()], pendingPairAccount, true);
var duplicateQueueRejected = false;
try
{
    okey101Matchmaking.SetTeamGamePairConsent(Guid.NewGuid(), "pisti",
        [pendingPairAccount, Guid.NewGuid()], pendingPairAccount, true);
}
catch (InvalidOperationException) { duplicateQueueRejected = true; }
Check(duplicateQueueRejected, "A player cannot wait for multiple team-game matches at once.");
Check(okey101Matchmaking.UnregisterConnection("team-pair-pending") &&
      okey101Matchmaking.GetTeamGamePairQueue(pendingPairRoom, "batak") is null,
    "A pending team-game pair queue is cleared when its player disconnects.");
var teamFirstRoom = Guid.NewGuid();
var teamSecondRoom = Guid.NewGuid();
var teamFirstOne = new RoomPairGamePlayer(Guid.NewGuid(), "Takım A1", "fox");
var teamFirstTwo = new RoomPairGamePlayer(Guid.NewGuid(), "Takım A2", "owl");
var teamSecondOne = new RoomPairGamePlayer(Guid.NewGuid(), "Takım B1", "cat");
var teamSecondTwo = new RoomPairGamePlayer(Guid.NewGuid(), "Takım B2", "bear");
foreach (var (player, room, connectionId) in new[] {
    (teamFirstOne, teamFirstRoom, "team-first-one"),
    (teamFirstTwo, teamFirstRoom, "team-first-two"),
    (teamSecondOne, teamSecondRoom, "team-second-one"),
    (teamSecondTwo, teamSecondRoom, "team-second-two"),
})
    okey101Matchmaking.RegisterConnection(player.AccountId, connectionId, room);
okey101Matchmaking.SetTeamGamePairConsent(teamFirstRoom, "batak",
    [teamFirstOne.AccountId, teamFirstTwo.AccountId], teamFirstOne.AccountId, true,
    [teamFirstOne, teamFirstTwo]);
okey101Matchmaking.SetTeamGamePairConsent(teamFirstRoom, "batak",
    [teamFirstOne.AccountId, teamFirstTwo.AccountId], teamFirstTwo.AccountId, true);
okey101Matchmaking.SetTeamGamePairConsent(teamSecondRoom, "batak",
    [teamSecondOne.AccountId, teamSecondTwo.AccountId], teamSecondOne.AccountId, true,
    [teamSecondOne, teamSecondTwo]);
okey101Matchmaking.SetTeamGamePairConsent(teamSecondRoom, "batak",
    [teamSecondOne.AccountId, teamSecondTwo.AccountId], teamSecondTwo.AccountId, true);
var teamTable = okey101Matchmaking.ConsumeOpposingTeamGamePair(teamFirstRoom, "batak");
Check(teamTable is not null &&
      teamTable.View().Rooms.Length == 2 &&
      teamTable.View().Players.Length == 4 &&
      teamTable.View().Rooms.All(room => room.Members.Length == 2) &&
      !teamTable.Started,
    "A two-versus-two match exposes both room rosters before the ready countdown.");
foreach (var player in teamTable!.PlayerIds)
    okey101Matchmaking.SetTeamGameTableReady(player, teamTable.RoomIds[Array.IndexOf(teamTable.PlayerIds, player)],
        "batak", true);
teamTable.SetCountdown(2);
teamTable.SetCountdown(1);
teamTable.StartGame();
Check(teamTable.Started &&
      teamTable.ReadyPlayerIds.ToHashSet().SetEquals(teamTable.PlayerIds),
    "All four players must confirm before a 2v2 team game starts.");
teamTable.FinishRound(1);
Check(!teamTable.Started && teamTable.View() is { RoundNumber: 2, MatchFinished: false } teamRoundView &&
      teamRoundView.RoundWins.SequenceEqual([0, 1]),
    "A 2v2 team-game table advances to a fresh round and records its winner.");
foreach (var player in teamTable.PlayerIds)
    okey101Matchmaking.SetTeamGameTableReady(player,
        teamTable.RoomIds[Array.IndexOf(teamTable.PlayerIds, player)], "batak", true);
teamTable.SetCountdown(1);
teamTable.StartGame();
teamTable.FinishRound(1);
Check(teamTable.View() is { MatchFinished: true } &&
      teamTable.View().RoundWins.SequenceEqual([0, 2]),
    "A team reaches match victory after winning two rounds.");
var firstRoomGameRoom = Guid.NewGuid();
var secondRoomGameRoom = Guid.NewGuid();
var firstRoomGamePlayer = new RoomPairGamePlayer(Guid.NewGuid(), "Tavla oyuncusu", "fox");
var secondRoomGamePlayer = new RoomPairGamePlayer(Guid.NewGuid(), "Rakip oyuncu", "cat");
var firstRoomSpectator = new RoomPairGamePlayer(Guid.NewGuid(), "Oda izleyicisi", "owl");
var secondRoomSpectator = new RoomPairGamePlayer(Guid.NewGuid(), "Rakip izleyicisi", "bear");
okey101Matchmaking.RegisterConnection(firstRoomGamePlayer.AccountId, "room-game-first", firstRoomGameRoom);
okey101Matchmaking.RegisterConnection(secondRoomGamePlayer.AccountId, "room-game-second", secondRoomGameRoom);
Check(okey101Matchmaking.JoinRoomPairGameQueue(firstRoomGameRoom, "backgammon", firstRoomGamePlayer,
          [firstRoomGamePlayer, firstRoomSpectator]) is null &&
      okey101Matchmaking.GetRoomPairGameQueue(firstRoomGameRoom, "backgammon")?.Player == firstRoomGamePlayer,
    "A seated one-to-one room player can wait alone for an external backgammon opponent.");
var pairedRoomGame = okey101Matchmaking.JoinRoomPairGameQueue(secondRoomGameRoom, "backgammon", secondRoomGamePlayer,
    [secondRoomGamePlayer, secondRoomSpectator]);
Check(pairedRoomGame is not null && pairedRoomGame.Backgammon?.Snapshot().Players.ToHashSet()
          .SetEquals([firstRoomGamePlayer.AccountId, secondRoomGamePlayer.AccountId]) == true &&
      pairedRoomGame.View().Rooms[0].Members.Length == 2 &&
      pairedRoomGame.View().Rooms[1].Members.Length == 2 &&
      okey101Matchmaking.GetRoomPairGameTable(firstRoomGameRoom, "backgammon") == pairedRoomGame &&
      okey101Matchmaking.GetRoomPairGameQueue(firstRoomGameRoom, "backgammon") is null,
    "Matched players receive one shared game and each room's full roster is visible.");
Check(!okey101Matchmaking.SetRoomPairGameReady(firstRoomGamePlayer.AccountId, firstRoomGameRoom, "backgammon", true) &&
      !pairedRoomGame!.Started &&
      okey101Matchmaking.SetRoomPairGameReady(secondRoomGamePlayer.AccountId, secondRoomGameRoom, "backgammon", true) &&
      pairedRoomGame.Countdown == 3 && !pairedRoomGame.Started,
    "Both room players must confirm before the shared countdown begins.");
pairedRoomGame!.SetCountdown(2);
pairedRoomGame.SetCountdown(1);
pairedRoomGame.StartGame();
Check(pairedRoomGame.Started &&
      pairedRoomGame.ReadyPlayerIds.ToHashSet().SetEquals([firstRoomGamePlayer.AccountId, secondRoomGamePlayer.AccountId]),
    "The matched game starts only after the synchronized three-second countdown.");
pairedRoomGame.FinishRound(0);
Check(pairedRoomGame.View() is { RoundNumber: 2, MatchFinished: false } roomRoundView &&
      roomRoundView.RoundWins.SequenceEqual([1, 0]) &&
      pairedRoomGame.MemoryMatch is null,
    "A matched backgammon series records each round and creates a new round state.");
foreach (var player in pairedRoomGame.PlayerIds)
    okey101Matchmaking.SetRoomPairGameReady(player,
        pairedRoomGame.RoomIds[Array.IndexOf(pairedRoomGame.PlayerIds, player)], "backgammon", true);
pairedRoomGame.SetCountdown(1);
pairedRoomGame.StartGame();
pairedRoomGame.FinishRound(0);
Check(pairedRoomGame.View() is { MatchFinished: true } &&
      pairedRoomGame.View().RoundWins.SequenceEqual([2, 0]),
    "A matched game ends when one player wins two rounds.");
Check(okey101Matchmaking.GetRoomPairGameTablePeers(firstRoomGamePlayer.AccountId)
          .Any(peer => peer.ConnectionId == "room-game-second") &&
      okey101Matchmaking.IsRoomPairGameTablePeer(firstRoomGamePlayer.AccountId, "room-game-second"),
    "Paired players receive signaling peers across their rooms.");
var rematchFirstRoom = Guid.NewGuid();
var rematchSecondRoom = Guid.NewGuid();
var rematchFirstPlayer = new RoomPairGamePlayer(Guid.NewGuid(), "Yeniden oyuncu", null);
var rematchSecondPlayer = new RoomPairGamePlayer(Guid.NewGuid(), "Yeniden rakip", null);
okey101Matchmaking.RegisterConnection(rematchFirstPlayer.AccountId, "rematch-first", rematchFirstRoom);
okey101Matchmaking.RegisterConnection(rematchSecondPlayer.AccountId, "rematch-second", rematchSecondRoom);
var rematchWindowStartedAt = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
okey101Matchmaking.JoinRoomPairGameQueue(rematchFirstRoom, "backgammon", rematchFirstPlayer);
var rematchTable = okey101Matchmaking.JoinRoomPairGameQueue(rematchSecondRoom, "backgammon", rematchSecondPlayer);
var rematchWindowEndedAt = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
Check(rematchTable is not null &&
      rematchTable.View().RematchAvailableAt >= rematchWindowStartedAt + 10_000 &&
      rematchTable.View().RematchAvailableAt <= rematchWindowEndedAt + 10_000 &&
      okey101Matchmaking.RemoveRoomPairGameTable(rematchTable.Id) &&
      okey101Matchmaking.GetRoomPairGameTable(rematchFirstRoom, "backgammon") is null &&
      okey101Matchmaking.GetRoomPairGameTable(rematchSecondRoom, "backgammon") is null &&
      okey101Matchmaking.JoinRoomPairGameQueue(rematchFirstRoom, "backgammon", rematchFirstPlayer) is null,
    "A rematch unlocks after ten seconds and removing the match releases both players for a fresh queue.");
var waitingMemoryRoom = Guid.NewGuid();
var waitingMemoryPlayer = new RoomPairGamePlayer(Guid.NewGuid(), "Hafıza oyuncusu", null);
okey101Matchmaking.RegisterConnection(waitingMemoryPlayer.AccountId, "room-game-memory", waitingMemoryRoom);
okey101Matchmaking.JoinRoomPairGameQueue(waitingMemoryRoom, "memory-match", waitingMemoryPlayer);
Check(okey101Matchmaking.CancelRoomPairGameQueue(waitingMemoryRoom, "memory-match", waitingMemoryPlayer.AccountId) &&
      okey101Matchmaking.GetRoomPairGameQueue(waitingMemoryRoom, "memory-match") is null,
    "A one-to-one player can cancel an unmatched game search.");
await CheckWebPushSubscriptions();

async Task CheckWebPushSubscriptions()
{
    var push = new WebPushService(database, config);
    var first = await push.GetKeysAsync(default);
    var second = await push.GetKeysAsync(default);
    Check(first == second, "Web Push reuses persisted VAPID keys across service instances");
    using var clientKey = ECDiffieHellman.Create(ECCurve.NamedCurves.nistP256);
    var parameters = clientKey.ExportParameters(false);
    var p256dh = Microsoft.AspNetCore.WebUtilities.WebEncoders.Base64UrlEncode([4, .. parameters.Q.X!, .. parameters.Q.Y!]);
    var auth = Microsoft.AspNetCore.WebUtilities.WebEncoders.Base64UrlEncode(RandomNumberGenerator.GetBytes(16));
    const string endpoint = "https://web.push.apple.com/test-subscription";
    Check(WebPushService.ValidSubscription(endpoint, p256dh, auth), "valid Apple subscriptions are accepted");
    foreach (var invalid in new[]
    {
        "http://web.push.apple.com/test", "https://127.0.0.1/test",
        "https://web.push.apple.com.evil.invalid/test", "https://web.push.apple.com:444/test",
        "https://user@web.push.apple.com/test"
    })
        Check(!WebPushService.ValidSubscription(invalid, p256dh, auth), "untrusted Web Push destination is rejected");
    Check(!WebPushService.ValidSubscription(endpoint, "invalid", auth), "malformed encryption keys are rejected");
    var firstDevice = new WebPushDevice(admin, "session-one", endpoint, p256dh, auth);
    await push.SaveAsync(firstDevice, default);
    await push.SaveAsync(firstDevice with { AccountId = other, SessionHash = "session-two" }, default);
    await push.RemoveAsync(admin, endpoint, default);
    var stored = await database.GetAsync<WebPushDevice>(WebPushService.DevicePath(WebPushService.DeviceKey(endpoint)));
    Check(stored?.AccountId == other, "old account cannot remove a device rebound to the new account");
    Check(await database.GetAsync<bool>($"{WebPushService.AccountPath(admin)}/{WebPushService.DeviceKey(endpoint)}") == false,
        "device is removed from the previous account's delivery index");
}

var rooms = new RoomService(database, Array.Empty<IMediaProvider>());
var presence = new RoomPresence();
var moderation = new ModerationService(database, config);
Check(await moderation.IsInvisibleModeEnabledAsync(admin) && !await moderation.IsInvisibleModeEnabledAsync(other),
    "primary admins default to invisible while other accounts default to visible");
await moderation.SetInvisibleModeAsync(admin, false);
var games = new GameVisibilityService(database);
var tabooCards = new TabooCardService(database);
var avatars = new AvatarVisibilityService(database);
var tabooCardsController = new AdminTabooCardsController(tabooCards, moderation);
var socialFeatures = new SocialFeatureSettings(database);
var wallet = new GoldWalletService(database, socialFeatures);
var balanceReadDatabase = new FirebaseRealtimeDatabase(new HttpClient(new FakeFirebase()),
    GoogleCredential.FromAccessToken("test"), config);
var balanceReadAccount = Guid.NewGuid();
await balanceReadDatabase.TryCreateAsync($"wallets/{balanceReadAccount:N}", new
{
    balance = 19,
    dailyTasks = new { current = new { taskCurrents = "unreadable auxiliary data" } }
});
Check(await new GoldWalletService(balanceReadDatabase, new SocialFeatureSettings(balanceReadDatabase))
          .GetBalanceAsync(balanceReadAccount) == 19,
    "wallet balance reads do not deserialize unrelated daily task records");
await CheckGoldPartyAccess();
await CheckMeetingPoint();

async Task CheckGoldPartyAccess()
{
    var isolatedDatabase = new FirebaseRealtimeDatabase(new HttpClient(new FakeFirebase()),
        GoogleCredential.FromAccessToken("test"), config);
    var goldFeatures = new SocialFeatureSettings(isolatedDatabase);
    var goldRooms = new RoomService(isolatedDatabase, Array.Empty<IMediaProvider>(), config);
    var roomsAdmin = Guid.NewGuid();
    var gameRoomsMember = Guid.NewGuid();
    var gameRoomsAdmin = Guid.NewGuid();
    var gamesAdmin = Guid.NewGuid();
    var otherAdmin = Guid.NewGuid();
    var menuOnlyMember = Guid.NewGuid();
    await SetAdminFixtureAsync(isolatedDatabase, roomsAdmin, "public-rooms");
    await SetAdminFixtureAsync(isolatedDatabase, gameRoomsAdmin, "game-rooms");
    await SetAdminFixtureAsync(isolatedDatabase, gamesAdmin, "games");
    await SetAdminFixtureAsync(isolatedDatabase, otherAdmin, "reports");
    await SetAdminFixtureAsync(isolatedDatabase, menuOnlyMember, "public-rooms", "game-rooms");
    await isolatedDatabase.PatchRootAsync(new Dictionary<string, object?>
    {
        [$"customRoles/accounts/{menuOnlyMember:N}"] = new CustomRoleAssignment([menuOnlyMember])
    });
    Check(await new ModerationService(isolatedDatabase, config).CanAccessAdminMenuAsync(menuOnlyMember, "public-rooms"),
        "a role can grant public room management without admin identity");
    var menuOnlyModeration = new ModerationService(isolatedDatabase, config);
    var menuOnlyPresence = new RoomPresence();
    var menuOnlyHub = new TestHubContext();
    var gameAccess = new AdminGameRoomAccessController(isolatedDatabase, menuOnlyModeration, menuOnlyPresence, menuOnlyHub);
    var goldAccess = new AdminGoldPartyController(isolatedDatabase, menuOnlyModeration, menuOnlyPresence, menuOnlyHub);
    var meetingAccess = new AdminMeetingPointController(isolatedDatabase, menuOnlyModeration, menuOnlyPresence, menuOnlyHub);
    As(gameAccess, menuOnlyMember);
    As(goldAccess, menuOnlyMember);
    As(meetingAccess, menuOnlyMember);
    Check(await gameAccess.SetAccess(menuOnlyMember, new(true), default) is ForbidResult &&
          await goldAccess.SetPublicAccess(new(true), default) is ForbidResult &&
          await meetingAccess.SetAccess(menuOnlyMember, new(true), default) is ForbidResult &&
          await meetingAccess.SetAllUsersAccess(new(true), default) is ForbidResult,
        "panel access alone cannot grant restricted room access");
    await isolatedDatabase.TryCreateAsync($"accounts/{gameRoomsMember:N}",
        new FirebaseAccountRecord(gameRoomsMember, "", "", "Game member", "", 0));
    await isolatedDatabase.PatchRootAsync(new Dictionary<string, object?>
    {
        [GameRoomAccess.AccessPath(gameRoomsMember)] = true
    });
    Check((await goldRooms.GetPublicRoomsAsync()).Any(room => room.Id == GoldParty.RoomId),
        "Altın Partisi is seeded as a public room");
    foreach (var account in new[] { admin, roomsAdmin, gameRoomsAdmin, gameRoomsMember })
        Check(await goldRooms.GetAsync(GoldParty.RoomId, account) is not null &&
              await goldRooms.GetByCodeAsync(GoldParty.JoinCode, account) is not null,
            "primary, public-room and game-room authorized members can enter Altın Partisi");
    foreach (var account in new Guid?[] { null, other, gamesAdmin, otherAdmin, menuOnlyMember })
        Check(await goldRooms.GetAsync(GoldParty.RoomId, account) is null &&
              await goldRooms.GetByCodeAsync(GoldParty.JoinCode, account) is null,
            "accounts without game-room or public-room permission cannot enter Altın Partisi");
    var controller = new RoomsController(goldRooms, new RoomPresence(), null!, goldFeatures,
        new ModerationService(isolatedDatabase, config), null!, isolatedDatabase, null!)
    {
        ControllerContext = new ControllerContext { HttpContext = new DefaultHttpContext() }
    };
    foreach (var (account, expected) in new[]
             { (admin, true), (roomsAdmin, true), (gameRoomsAdmin, true), (gameRoomsMember, true), (gamesAdmin, false), (otherAdmin, false), (menuOnlyMember, false), (other, false) })
    {
        controller.HttpContext.User = new ClaimsPrincipal(new ClaimsIdentity(
            [new Claim(ClaimTypes.NameIdentifier, account.ToString())], "test"));
        var result = await controller.Public();
        Check(result.Result is OkObjectResult { Value: IReadOnlyList<RoomSummaryDto> visible } &&
              visible.Any(room => room.Id == GoldParty.RoomId) == expected,
            "Altın Partisi listing includes individually authorized members without granting access to games admins");
    }
    var reportPresence = new RoomPresence();
    var activeReportRoomId = Guid.NewGuid();
    var activeReportRoom = reportPresence.GetOrCreate(activeReportRoomId, true, false, null, false);
    activeReportRoom.Members["reporter-connection"] = new LiveMember(
        "reporter-connection", "Game member", false, false, false, gameRoomsMember);
    var reportTarget = Guid.NewGuid();
    activeReportRoom.Members["target-connection"] = new LiveMember(
        "target-connection", "Rapor hedefi", false, false, false, reportTarget);
    var memberModerationController = new ModerationController(isolatedDatabase, goldRooms,
        new ModerationService(isolatedDatabase, config), reportPresence, null!, null!, new TestHubContext())
    {
        ControllerContext = new ControllerContext { HttpContext = new DefaultHttpContext
        {
            User = new ClaimsPrincipal(new ClaimsIdentity(
                [new Claim(ClaimTypes.NameIdentifier, gameRoomsMember.ToString())], "test"))
        } }
    };
    Check(await memberModerationController.Me(default) is
          { Result: OkObjectResult { Value: ModerationAccessDto { IsAdmin: false, CanViewGameRooms: true } } },
        "member access response exposes the game strip without granting admin status");
    var reportId = Guid.NewGuid();
    var reportCreatedAt = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
    var userReport = new FirebaseModerationReportRecord(reportId, gameRoomsMember, "Game member",
        reportTarget, "Rapor hedefi", Guid.NewGuid(), "test reason", reportCreatedAt, "open");
    await isolatedDatabase.PatchRootAsync(new Dictionary<string, object?>
    {
        [$"accounts/{reportTarget:N}"] = new FirebaseAccountRecord(reportTarget, "", "", "Rapor hedefi", "", reportCreatedAt),
        [$"moderation/reports/{reportId:N}"] = userReport
    });
    Check(await memberModerationController.MyReports(default) is
          { Result: OkObjectResult { Value: IReadOnlyList<ReportedAccountDto> myReports } } &&
          myReports is [{ AccountId: var reportedId, DisplayName: "Rapor hedefi" }] && reportedId == reportTarget,
        "members only receive the accounts they have reported");
    Check(await memberModerationController.WithdrawReport(reportTarget, default) is NoContentResult &&
          await isolatedDatabase.GetAsync<FirebaseModerationReportRecord>($"moderation/reports/{reportId:N}") is
              { Status: "withdrawn" },
        "withdrawing a report clears the member flag and marks the report withdrawn");
    Check(await memberModerationController.Report(
              new CreateUserReportRequest(reportTarget, activeReportRoomId, "Uygunsuz davranış"), default) is AcceptedResult,
        "a room member can report another active member");
    var submittedReports = await isolatedDatabase.GetAsync<Dictionary<string, FirebaseModerationReportRecord>>(
        "moderation/reports");
    var submittedReport = submittedReports!.Values.Single(report =>
        report.ReporterAccountId == gameRoomsMember && report.TargetAccountId == reportTarget && report.Status == "open");
    Check(await memberModerationController.Report(
              new CreateUserReportRequest(reportTarget, activeReportRoomId, "Tekrar rapor"), default) is ConflictObjectResult,
        "a reporter cannot create duplicate open reports for the same account");
    Check(await memberModerationController.MyReports(default) is
          { Result: OkObjectResult { Value: IReadOnlyList<ReportedAccountDto> activeReports } } &&
          activeReports is [{ AccountId: var activeReportedId, DisplayName: "Rapor hedefi" }] && activeReportedId == reportTarget,
        "a newly submitted report immediately appears in the reporter's active reported-account list");
    var reportAdminController = new ModerationController(isolatedDatabase, goldRooms,
        new ModerationService(isolatedDatabase, config), reportPresence, null!, null!, new TestHubContext())
    {
        ControllerContext = new ControllerContext { HttpContext = new DefaultHttpContext
        {
            User = new ClaimsPrincipal(new ClaimsIdentity(
                [new Claim(ClaimTypes.NameIdentifier, admin.ToString())], "test"))
        } }
    };
    Check(await reportAdminController.ReviewReport(submittedReport.Id, default) is NoContentResult &&
          await memberModerationController.MyReports(default) is
              { Result: OkObjectResult { Value: IReadOnlyList<ReportedAccountDto> reviewedReports } } &&
          reviewedReports.Any(report => report.AccountId == reportTarget),
        "reviewing a report does not remove the reporter's marker");
    Check(await memberModerationController.WithdrawReport(reportTarget, default) is NoContentResult &&
          await isolatedDatabase.GetAsync<FirebaseModerationReportRecord>($"moderation/reports/{submittedReport.Id:N}") is
              { Status: "reviewed", ReporterWithdrawn: true, ReviewedBy: not null, ReviewedAt: not null } &&
          await memberModerationController.MyReports(default) is
              { Result: OkObjectResult { Value: IReadOnlyList<ReportedAccountDto> withdrawnReports } } &&
          !withdrawnReports.Any(report => report.AccountId == reportTarget),
        "withdrawing a reviewed report clears the marker while preserving review history");
    await isolatedDatabase.PatchRootAsync(new Dictionary<string, object?>
    {
        [$"moderation/reports/{reportId:N}"] = userReport with { Status = "withdrawn" }
    });
    Check(await reportAdminController.ReviewReport(reportId, default) is NoContentResult &&
          await memberModerationController.MyReports(default) is
              { Result: OkObjectResult { Value: IReadOnlyList<ReportedAccountDto> legacyReports } } &&
          !legacyReports.Any(report => report.AccountId == reportTarget),
        "reviewing a withdrawn legacy report does not reactivate its marker");

    var ownerReportRoomId = Guid.NewGuid();
    var ownerReportOwnerId = Guid.NewGuid();
    var ownerReportTargetId = Guid.NewGuid();
    var ownerReportAdminId = Guid.NewGuid();
    var ownerReportPresence = new RoomPresence();
    var ownerReportLiveRoom = ownerReportPresence.GetOrCreate(ownerReportRoomId, true, false,
        ownerReportOwnerId, false);
    ownerReportLiveRoom.Members["owner"] = new LiveMember(
        "owner", "Oda kurucusu", false, false, false, ownerReportOwnerId, IsRoomOwner: true);
    ownerReportLiveRoom.Members["reported"] = new LiveMember(
        "reported", "Moderatör", true, false, false, ownerReportTargetId, CanKick: true, SeatIndex: 0);
    await isolatedDatabase.PatchRootAsync(new Dictionary<string, object?>
    {
        [$"accounts/{ownerReportTargetId:N}"] = new FirebaseAccountRecord(
            ownerReportTargetId, "", "", "Moderatör", "", reportCreatedAt),
        [$"accounts/{ownerReportAdminId:N}"] = new FirebaseAccountRecord(
            ownerReportAdminId, "", "", "Admin", "", reportCreatedAt),
        [$"rooms/{ownerReportRoomId:N}"] = new FirebaseRoomRecord
        {
            Id = ownerReportRoomId,
            IsPublic = true,
            OwnerAccountId = ownerReportOwnerId,
            Permissions = [new FirebaseRoomPermission(ownerReportTargetId, true, true)],
            CameraAllowedAccountIds = [ownerReportTargetId]
        }
    });
    await SetAdminFixtureAsync(isolatedDatabase, ownerReportAdminId, "reports");
    var ownerReportController = new ModerationController(isolatedDatabase, goldRooms,
        new ModerationService(isolatedDatabase, config), ownerReportPresence, null!, null!, new TestHubContext())
    {
        ControllerContext = new ControllerContext { HttpContext = new DefaultHttpContext
        {
            User = new ClaimsPrincipal(new ClaimsIdentity(
                [new Claim(ClaimTypes.NameIdentifier, ownerReportOwnerId.ToString())], "test"))
        } }
    };
    Check(await ownerReportController.Report(new CreateUserReportRequest(
              ownerReportTargetId, ownerReportRoomId, "Uygunsuz davranış"), default) is AcceptedResult &&
          await isolatedDatabase.GetAsync<bool>(
              $"rooms/{ownerReportRoomId:N}/ownerReportedAccounts/{ownerReportTargetId:N}") &&
          ownerReportPresence.ForRoom(ownerReportRoomId)?.Members["reported"] is
              { IsRoomReportedByOwner: true, SeatIndex: null, Mic: false, CanKick: false, SeatBlocked: true },
        "a public group room owner's report persists and immediately demotes a moderator to listener");
    Check(await ownerReportController.WithdrawOwnerRoomReport(
              ownerReportRoomId, ownerReportTargetId, default) is NoContentResult &&
          await isolatedDatabase.GetAsync<bool>(
              $"rooms/{ownerReportRoomId:N}/ownerReportedAccounts/{ownerReportTargetId:N}") == false &&
          ownerReportPresence.ForRoom(ownerReportRoomId)?.Members["reported"] is
              { IsRoomReportedByOwner: false, CanKick: true, SeatBlocked: false },
        "only the room owner can remove the persistent room report and restore moderation privileges");
    Check(await ownerReportController.Report(new CreateUserReportRequest(
              ownerReportAdminId, ownerReportRoomId, "Uygunsuz davranış"), default) is BadRequestObjectResult,
        "administrator accounts cannot be reported");

    var gameRoomAccessController = new AdminGameRoomAccessController(isolatedDatabase,
        new ModerationService(isolatedDatabase, config), new RoomPresence(), new TestHubContext())
    {
        ControllerContext = new ControllerContext { HttpContext = new DefaultHttpContext
        {
            User = new ClaimsPrincipal(new ClaimsIdentity(
                [new Claim(ClaimTypes.NameIdentifier, roomsAdmin.ToString())], "test"))
        } }
    };
    Check(await gameRoomAccessController.Members("Game member", default) is OkObjectResult
          { Value: GameRoomAccessMember[] gameMembers } &&
          gameMembers.Any(member => member.Id == gameRoomsMember && member.Allowed) &&
          await gameRoomAccessController.SetAccess(gameRoomsMember, new(false), default) is NoContentResult &&
          await goldRooms.GetAsync(GoldParty.RoomId, gameRoomsMember) is null,
        "public-room admins can search members, grant and revoke individual game access");
    Check(await gameRoomAccessController.SetAccess(gameRoomsAdmin, new(true), default) is NotFoundObjectResult,
        "game-room access cannot be granted to a non-member admin account");
    gameRoomAccessController.HttpContext.User = new ClaimsPrincipal(new ClaimsIdentity(
        [new Claim(ClaimTypes.NameIdentifier, otherAdmin.ToString())], "test"));
    Check(await gameRoomAccessController.Members(null, default) is ForbidResult,
        "administrators without public-room permission cannot manage game-room access");
    var adminController = new AdminPublicRoomsController(goldRooms, isolatedDatabase,
        new ModerationService(isolatedDatabase, config), new RoomPresence(), new TestHubContext(), null!)
    {
        ControllerContext = new ControllerContext { HttpContext = new DefaultHttpContext
        {
            User = new ClaimsPrincipal(new ClaimsIdentity(
                [new Claim(ClaimTypes.NameIdentifier, roomsAdmin.ToString())], "test"))
        } }
    };
    Check(await adminController.SetClosed(GoldParty.RoomId, new(true), default) is NoContentResult &&
          await goldRooms.GetByCodeAsync(GoldParty.JoinCode, roomsAdmin) is null,
        "public-room admins can close Altın Partisi");
    Check(await adminController.SetClosed(GoldParty.RoomId, new(false), default) is NoContentResult &&
          await goldRooms.GetByCodeAsync(GoldParty.JoinCode, roomsAdmin) is not null,
        "public-room admins can reopen Altın Partisi");
    var settingsController = new AdminGoldWheelController(
        new GoldWheelService(isolatedDatabase, new GoldWalletService(isolatedDatabase, new SocialFeatureSettings(isolatedDatabase)), new TestHubContext()),
        new ModerationService(isolatedDatabase, config))
    {
        ControllerContext = new ControllerContext { HttpContext = new DefaultHttpContext
        {
            User = new ClaimsPrincipal(new ClaimsIdentity(
                [new Claim(ClaimTypes.NameIdentifier, otherAdmin.ToString())], "test"))
        } }
    };
    Check(await settingsController.Get(default) is ForbidResult &&
          await settingsController.Set(new GoldWheelSettings(), default) is ForbidResult,
        "admins without public-room permission cannot read or change wheel settings");
    settingsController.HttpContext.User = new ClaimsPrincipal(new ClaimsIdentity(
        [new Claim(ClaimTypes.NameIdentifier, roomsAdmin.ToString())], "test"));
    var wheelSettings = new GoldWheelSettings(20, 5, 2, 500, 2);
    Check(await settingsController.Set(wheelSettings, default) is OkObjectResult &&
          await settingsController.Get(default) is OkObjectResult { Value: GoldWheelSettings saved } && saved == wheelSettings,
        "authorized admins can save wheel settings");
    Check(await settingsController.Set(wheelSettings with { MaximumColors = 0 }, default) is BadRequestObjectResult,
        "wheel settings reject invalid limits");
    var partyPresence = new RoomPresence();
    var partyAccessController = new AdminGoldPartyController(isolatedDatabase,
        new ModerationService(isolatedDatabase, config), partyPresence, new TestHubContext())
    {
        ControllerContext = new ControllerContext { HttpContext = new DefaultHttpContext
        {
            User = new ClaimsPrincipal(new ClaimsIdentity(
                [new Claim(ClaimTypes.NameIdentifier, otherAdmin.ToString())], "test"))
        } }
    };
    Check(await partyAccessController.SetPublicAccess(new(true), default) is ForbidResult,
        "admins without public-room permission cannot make Altın Partisi public");
    partyAccessController.HttpContext.User = new ClaimsPrincipal(new ClaimsIdentity(
        [new Claim(ClaimTypes.NameIdentifier, roomsAdmin.ToString())], "test"));
    Check(await partyAccessController.SetPublicAccess(new(true), default) is OkObjectResult &&
          await goldRooms.GetAsync(GoldParty.RoomId) is not null &&
          await goldRooms.GetByCodeAsync(GoldParty.JoinCode) is not null,
        "authorized admins can expose Altın Partisi to all accounts");
    controller.HttpContext.User = new ClaimsPrincipal(new ClaimsIdentity());
    Check(await controller.Public() is { Result: OkObjectResult { Value: IReadOnlyList<RoomSummaryDto> publicPartyRooms } } &&
          publicPartyRooms.Any(room => room.Id == GoldParty.RoomId),
        "public access setting makes Altın Partisi visible in the anonymous public-room listing");
    var partyLive = partyPresence.GetOrCreate(GoldParty.RoomId, true, false, null, false, 4);
    partyLive.Members["party-admin"] = new LiveMember("party-admin", "Admin", false, false, true, roomsAdmin);
    partyLive.Members["party-member"] = new LiveMember("party-member", "Oyuncu", false, false, false, other);
    partyPresence.Track("party-admin", GoldParty.RoomId);
    partyPresence.Track("party-member", GoldParty.RoomId);
    Check(await partyAccessController.SetPublicAccess(new(false), default) is OkObjectResult &&
          await goldRooms.GetAsync(GoldParty.RoomId) is null &&
          await goldRooms.GetByCodeAsync(GoldParty.JoinCode) is null &&
          partyLive.Members.ContainsKey("party-admin") && !partyLive.Members.ContainsKey("party-member"),
        "turning off public access restores admin-only visibility and entry");
    await isolatedDatabase.PatchRootAsync(new Dictionary<string, object?>
    {
        ["settings/socialFeatures/gold"] = false
    });
    controller.HttpContext.User = new ClaimsPrincipal(new ClaimsIdentity(
        [new Claim(ClaimTypes.NameIdentifier, roomsAdmin.ToString())], "test"));
    Check(await controller.Public() is { Result: OkObjectResult { Value: IReadOnlyList<RoomSummaryDto> goldDisabledRooms } } &&
          !goldDisabledRooms.Any(room => room.Category == "Oyun" || room.Id == GoldParty.RoomId),
        "turning off the gold feature hides game rooms and Altın Partisi");
    await isolatedDatabase.PatchRootAsync(new Dictionary<string, object?>
    {
        ["settings/socialFeatures/gold"] = true
    });
}

async Task CheckMeetingPoint()
{
    var isolatedDatabase = new FirebaseRealtimeDatabase(new HttpClient(new FakeFirebase { NormalizeMeetingPointState = true }),
        GoogleCredential.FromAccessToken("test"), config);
    var isolatedFeatures = new SocialFeatureSettings(isolatedDatabase);
    var isolatedWallet = new GoldWalletService(isolatedDatabase, isolatedFeatures);
    var meetingPoint = new MeetingPointRoomService(isolatedDatabase, isolatedWallet);
    var firstAccount = Guid.NewGuid();
    var secondAccount = Guid.NewGuid();
    var thirdAccount = Guid.NewGuid();
    await isolatedWallet.CreditAsync(firstAccount, 50, "meeting-point-first", "test");
    await isolatedWallet.CreditAsync(secondAccount, 50, "meeting-point-second", "test");

    var publicRooms = new RoomService(isolatedDatabase, Array.Empty<IMediaProvider>());
    Check((await publicRooms.GetPublicRoomsAsync()).Any(room => room.Id == MeetingPoint.RoomId),
        "Buluşma Noktası is seeded as a public room");
    Check(await publicRooms.GetByCodeAsync(MeetingPoint.JoinCode, firstAccount) is null &&
          await publicRooms.GetAsync(MeetingPoint.RoomId, firstAccount) is null,
        "Buluşma Noktası cannot be joined or retrieved without an explicit account grant");
    await isolatedDatabase.PatchRootAsync(new Dictionary<string, object?>
    {
        [MeetingPoint.AccessPath(firstAccount)] = true
    });
    Check(await publicRooms.GetByCodeAsync(MeetingPoint.JoinCode, firstAccount) is not null &&
          await publicRooms.GetByCodeAsync(MeetingPoint.JoinCode, thirdAccount) is null,
        "the Buluşma Noktası allowlist grants only the selected account");
    var publicRoomController = new RoomsController(publicRooms, new RoomPresence(), null!, isolatedFeatures, moderation, null!,
        isolatedDatabase, null!)
    {
        ControllerContext = new ControllerContext { HttpContext = new DefaultHttpContext
        {
            User = new ClaimsPrincipal(new ClaimsIdentity(
                [new Claim(ClaimTypes.NameIdentifier, thirdAccount.ToString())], "test"))
        } }
    };
    var globalPresence = new RoomPresence();
    var globalLive = globalPresence.GetOrCreate(MeetingPoint.RoomId, true, false, null, false, MeetingPoint.SeatCount);
    globalLive.Members["explicit"] = new LiveMember("explicit", "Explicit", false, false, false, firstAccount);
    globalLive.Members["global"] = new LiveMember("global", "Global", false, false, false, thirdAccount);
    var accessController = new AdminMeetingPointController(isolatedDatabase, moderation, globalPresence, new TestHubContext())
    {
        ControllerContext = new ControllerContext { HttpContext = new DefaultHttpContext
        {
            User = new ClaimsPrincipal(new ClaimsIdentity(
                [new Claim(ClaimTypes.NameIdentifier, admin.ToString())], "test"))
        } }
    };
    Check(await accessController.GetAllUsersAccess(default) is OkObjectResult { Value: MeetingPointAllUsersAccess { Enabled: false } } &&
          await accessController.SetAllUsersAccess(new(true), default) is OkObjectResult,
        "admins can enable global Buluşma Noktası access");
    Check(await publicRooms.GetByCodeAsync(MeetingPoint.JoinCode, thirdAccount) is not null &&
          await publicRooms.GetAsync(MeetingPoint.RoomId, thirdAccount) is not null &&
          await publicRooms.GetByCodeAsync(MeetingPoint.JoinCode) is null &&
          await publicRoomController.Public() is { Result: OkObjectResult { Value: IReadOnlyList<RoomSummaryDto> visibleRooms } } &&
          visibleRooms.Any(room => room.Id == MeetingPoint.RoomId),
        "global access includes existing and future member accounts without exposing the room to anonymous users");
    Check(await accessController.SetAllUsersAccess(new(false), default) is OkObjectResult &&
          !globalLive.Members.ContainsKey("global") && globalLive.Members.ContainsKey("explicit") &&
          await publicRooms.GetByCodeAsync(MeetingPoint.JoinCode, thirdAccount) is null &&
          await publicRooms.GetByCodeAsync(MeetingPoint.JoinCode, firstAccount) is not null,
        "turning off global access removes unlisted members and preserves individual access");
    Check(MeetingPoint.TableForSeat(0) == 0 && MeetingPoint.TableForSeat(1) == 0 &&
          MeetingPoint.TableForSeat(2) == 1 && MeetingPoint.TableForSeat(5) == 2 &&
          MeetingPoint.TableForSeat(9) == 3 && MeetingPoint.TableForSeat(10) is null &&
          MeetingPoint.SameTable(6, 9) && !MeetingPoint.SameTable(1, 2),
        "the ten fixed seats map to four isolated tables");

    var live = new LiveRoom(MeetingPoint.RoomId, true, false, null, false, MeetingPoint.SeatCount);
    var empty = await meetingPoint.GetStateAsync(live);
    Check(empty.Owners.Count == 0 && empty.Offers.Count == 0 && empty.Coffees.Count == 0,
        "an empty meeting point can initialize and load its Firebase state");
    var sparseSeats = new LiveRoom(MeetingPoint.RoomId, true, false, null, false, MeetingPoint.SeatCount);
    sparseSeats.Members["left"] = new LiveMember("left", "Left", false, false, false, firstAccount, SeatIndex: 0);
    sparseSeats.Members["right"] = new LiveMember("right", "Right", false, false, false, secondAccount, SeatIndex: 6);
    Check(sparseSeats.CompactVoiceSeats().Length == 0 && sparseSeats.Members["right"].SeatIndex == 6,
        "leaving a table does not compact seat indices into another table");
    live.Members["first"] = new LiveMember("first", "First", false, false, false, firstAccount, SeatIndex: 0);
    var initial = await meetingPoint.GetStateAsync(live);
    Check(initial.Offers["0"].AccountId == firstAccount,
        "the first seated person receives the first table ownership offer");
    Check((await meetingPoint.GetStateAsync(live)).Offers["0"].AccountId == firstAccount,
        "numeric table keys survive Firebase's array representation on subsequent reads");
    live.Members["third"] = new LiveMember("third", "Third", false, false, false, thirdAccount, SeatIndex: 4);
    await meetingPoint.GetStateAsync(live);
    var sparseOffers = await meetingPoint.GetStateAsync(live);
    Check(sparseOffers.Offers["0"].AccountId == firstAccount && sparseOffers.Offers["2"].AccountId == thirdAccount,
        "sparse Firebase table arrays retain their numeric indices");
    await isolatedWallet.CreditAsync(thirdAccount, 19, "meeting-insufficient", "test");
    try
    {
        await meetingPoint.AnswerOwnershipAsync(live, thirdAccount, true);
        throw new Exception("meeting point ownership accepted less than twenty gold");
    }
    catch (GoldWalletInsufficientFundsException) { }
    Check(await isolatedWallet.GetBalanceAsync(thirdAccount) == 19 &&
          (await meetingPoint.GetStateAsync(live)).Offers["2"].AccountId == thirdAccount,
        "insufficient ownership funds leave the offer and balance unchanged");
    live.Members.Remove("third");
    live.Members["second"] = new LiveMember("second", "Second", false, false, false, secondAccount, SeatIndex: 1);
    var declined = await meetingPoint.AnswerOwnershipAsync(live, firstAccount, false);
    Check(declined.Offers["0"].AccountId == secondAccount,
        "declining ownership offers it to the next seated table member");
    var owner = await meetingPoint.AnswerOwnershipAsync(live, secondAccount, true);
    Check(owner.Owners["0"] == secondAccount && await isolatedWallet.GetBalanceAsync(secondAccount) == 30,
        "accepting ownership charges exactly twenty gold");

    var operationId = Guid.NewGuid();
    var order = await meetingPoint.BuyCoffeeAsync(live, firstAccount, secondAccount, "turkish", operationId);
    var coffee = order.Coffees.Single(item => item.AccountId == secondAccount);
    Check(coffee.CoffeeId == "turkish" && coffee.ExpiresAt - order.ServerTime <= 5 * 60 * 1000 &&
          coffee.ExpiresAt - order.ServerTime >= 5 * 60 * 1000 - 1000 &&
          await isolatedWallet.GetBalanceAsync(firstAccount) == 45,
        "coffee is charged server-side and delivered to its recipient for five minutes");
    await meetingPoint.BuyCoffeeAsync(live, firstAccount, secondAccount, "turkish", operationId);
    Check(await isolatedWallet.GetBalanceAsync(firstAccount) == 45,
        "retrying the same coffee operation does not charge twice");
    live.Members["third"] = new LiveMember("third", "Third", false, false, false, thirdAccount, SeatIndex: 2);
    try
    {
        await meetingPoint.BuyCoffeeAsync(live, firstAccount, thirdAccount, "latte", Guid.NewGuid());
        throw new Exception("cross-table coffee order was accepted");
    }
    catch (InvalidOperationException exception) when (exception.Message.Contains("kendi masandaki", StringComparison.Ordinal)) { }
    live.Members.Clear();
    await meetingPoint.GetStateAsync(live);
    Check((await meetingPoint.GetStateAsync(live)).Owners.Count == 0,
        "an empty room remains readable after its last seated member leaves");
}

await CheckDailyTasks();

async Task CheckDailyTasks()
{
    var isolatedHandler = new FakeFirebase();
    var isolatedDatabase = new FirebaseRealtimeDatabase(new HttpClient(isolatedHandler),
        GoogleCredential.FromAccessToken("test"), config);
    var isolatedFeatures = new SocialFeatureSettings(isolatedDatabase);
    var isolatedWallet = new GoldWalletService(isolatedDatabase, isolatedFeatures);
    var service = new DailyTaskService(isolatedDatabase);
    var now = DateTimeOffset.UtcNow;
    var period = DailyTaskRules.Period(now);
    var current = DailyTaskRules.PeriodKey(now);
    var damagedAccount = Guid.NewGuid();
    await isolatedDatabase.TryCreateAsync($"wallets/{damagedAccount:N}", new
    {
        balance = 12,
        dailyTasks = new { invalid = new { taskCurrents = "unreadable auxiliary data" } }
    });
    var unrelatedEvent = new DailyTaskEvent("friend-message", "message:isolation", now.ToUnixTimeMilliseconds());
    await service.EnqueueAsync(damagedAccount, unrelatedEvent);
    var recordedEvents = await isolatedDatabase.GetAsync<Dictionary<string, FirebaseDailyTaskEvent>>(
        $"wallets/{damagedAccount:N}/dailyTaskEvents");
    Check(recordedEvents?.Values.Single().Id == unrelatedEvent.Id &&
          await isolatedWallet.GetBalanceAsync(damagedAccount) == 12,
        "task events can be queued without deserializing unrelated wallet data");
    await isolatedDatabase.TryCreateAsync($"accounts/{damagedAccount:N}",
        new FirebaseAccountRecord(damagedAccount, "", "", "Test", "", 0));
    var isolatedTasksController = new DailyTasksController(service, isolatedDatabase, new ModerationService(isolatedDatabase, config));
    As(isolatedTasksController, damagedAccount);
    Check(await isolatedTasksController.Get(default) is OkObjectResult &&
          await isolatedTasksController.Status(default) is OkObjectResult &&
          await isolatedTasksController.Seen(new(current), default) is NoContentResult &&
          await isolatedDatabase.GetAsync<string>($"wallets/{damagedAccount:N}/dailyTasksSeenPeriod") == current,
        "viewing and marking today's tasks ignores unrelated malformed wallet history");
    var nextTasks = taskDefinitions.ToArray();
    await service.SetNextAsync(nextTasks, now);
    Check((await service.DefinitionsAsync(period)).SequenceEqual(DailyTaskService.Defaults) &&
          (await service.DefinitionsAsync(period.AddDays(1))).SequenceEqual(nextTasks) &&
          (await service.DefinitionsAsync(period.AddDays(2))).SequenceEqual(nextTasks),
        "task configuration starts next noon and repeats until changed");
    var switches = new DailyTaskSettings
    {
        EnabledChanges = new() { ["0000000002000"] = false, ["0000000005000"] = true }
    };
    Check(switches.IsEnabledAt(1000) && !switches.IsEnabledAt(3000) && switches.IsEnabledAt(6000) &&
          switches.EnabledMilliseconds(1000, 7000) == 3000,
        "task progress excludes periods when the feature is disabled");
    var fractional = new FirebaseDailyTaskProgress();
    var shortTasks = Enumerable.Repeat(new DailyTaskDefinition("public-room", 60, "voice", 1), 10).ToArray();
    DailyTaskRules.Apply(fractional, shortTasks, new("public-room", "one", 1600, 2, StartedAt: 100));
    DailyTaskRules.Apply(fractional, shortTasks, new("public-room", "two", 2100, 1, StartedAt: 1600));
    Check(fractional.Current == 2 && fractional.RemainderMilliseconds == 0,
        "duration tracking preserves fractional seconds without double counting");

    var account = Guid.NewGuid();
    var person = Guid.NewGuid();
    var outboxAccount = Guid.NewGuid();
    var nowPeriodStart = DailyTaskService.NewProgress(period).ActiveSince;
    var queuedAt = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
    var queuedSession = Guid.NewGuid();
    await isolatedDatabase.PatchRootAsync(new Dictionary<string, object?>
    {
        [$"accounts/{outboxAccount:N}"] = new FirebaseAccountRecord(outboxAccount, "", "", "Outbox", "", 0)
    });
    var queuedEvent = new DailyTaskEvent("public-room", "queued-room-session", queuedAt, 60,
        StartedAt: Math.Max(nowPeriodStart, queuedAt - 60_000), RoomSessionId: queuedSession);
    await service.EnqueueAsync(outboxAccount, queuedEvent with { OccurredAt = queuedAt - 1 });
    await service.EnqueueAsync(outboxAccount, queuedEvent);
    Check((await service.PendingAccountsAsync()).Contains(outboxAccount),
        "daily task activity is persisted in the wallet outbox before processing");
    await service.ProcessPendingAsync(outboxAccount);
    var outboxWallet = await isolatedDatabase.GetAsync<FirebaseWalletRecord>($"wallets/{outboxAccount:N}");
    Check(outboxWallet?.DailyTasks.GetValueOrDefault(current) is { Current: 60 } &&
          outboxWallet.DailyTaskEvents.Count == 0 &&
          !(await service.PendingAccountsAsync()).Contains(outboxAccount),
        "outbox processing counts the latest session sample once and removes the durable pending marker");
    var rewardAccount = Guid.NewGuid();
    var currentTasks = await service.DefinitionsAsync(period);
    var rewardTasks = Enumerable.Range(1, 10)
        .Select(amount => new DailyTaskDefinition("taboo", 1, "gold", amount)).ToArray();
    await isolatedDatabase.PatchRootAsync(new Dictionary<string, object?>
    {
        [$"accounts/{rewardAccount:N}"] = new FirebaseAccountRecord(rewardAccount, "", "", "Ödül üyesi", "", 0)
    });
    await isolatedDatabase.UpdateAsync<DailyTaskSettings>("settings/dailyTasks", settings =>
    {
        settings.Versions[current] = rewardTasks;
        return settings;
    });
    var taskRewardEvent = new DailyTaskEvent("taboo", "task-gold-reward", DateTimeOffset.UtcNow.ToUnixTimeMilliseconds());
    await service.RecordAsync(rewardAccount, taskRewardEvent);
    await service.RecordAsync(rewardAccount, taskRewardEvent);
    var taskRewardWallet = await isolatedDatabase.GetAsync<FirebaseWalletRecord>($"wallets/{rewardAccount:N}");
    Check(taskRewardWallet is { Balance: 55 } &&
          taskRewardWallet.DailyTasks.GetValueOrDefault(current) is { Completed: 10, Gold: 55 } &&
          taskRewardWallet.Transactions["daily-task:" + current + ":1"].Amount == 1 &&
          taskRewardWallet.Transactions["daily-task:" + current + ":10"].Amount == 10,
        "daily task gold is credited with its progress once and retries cannot duplicate the balance");
    await isolatedDatabase.UpdateAsync<DailyTaskSettings>("settings/dailyTasks", settings =>
    {
        settings.Versions[current] = currentTasks;
        return settings;
    });
    var orphanAccount = Guid.NewGuid();
    await isolatedDatabase.PatchRootAsync(new Dictionary<string, object?>
    {
        [$"accounts/{orphanAccount:N}"] = new FirebaseAccountRecord(orphanAccount, "", "", "Orphan", "", 0)
    });
    isolatedHandler.FailNextPutPath = "dailyTaskPendingAccounts";
    try { await service.EnqueueAsync(orphanAccount, queuedEvent); throw new Exception("injected marker failure was ignored"); }
    catch (HttpRequestException) { }
    Check((await isolatedDatabase.GetAsync<FirebaseWalletRecord>($"wallets/{orphanAccount:N}"))?.DailyTaskEvents.Count == 1,
        "an event remains durable when its pending-account marker write fails");
    await service.RecoverPendingPageAsync(null);
    Check((await service.PendingAccountsAsync()).Contains(orphanAccount) &&
          (await service.PendingAccountsAsync()).Contains(damagedAccount),
        "wallet reconciliation finds pending accounts without deserializing unrelated wallet data");
    await service.ProcessPendingAsync(orphanAccount);
    var recoveredWallet = await isolatedDatabase.GetAsync<FirebaseWalletRecord>($"wallets/{orphanAccount:N}");
    Check(recoveredWallet?.DailyTasks.GetValueOrDefault(current) is { Current: 60 } &&
          recoveredWallet.DailyTaskEvents.Count == 0,
        "wallet reconciliation recovers activity stranded without a pending-account marker");
    await isolatedDatabase.DeleteAsync($"wallets/{damagedAccount:N}");
    await isolatedDatabase.DeleteAsync($"dailyTaskPendingAccounts/{damagedAccount:N}");
    var sessionId = Guid.NewGuid();
    var sessionProgress = new FirebaseDailyTaskProgress();
    var session = new DailyTaskEvent("public-room", "session", 6100, 6, StartedAt: 100, RoomSessionId: sessionId);
    DailyTaskRules.Apply(sessionProgress, shortTasks, session);
    DailyTaskRules.Apply(sessionProgress, shortTasks, session);
    DailyTaskRules.Apply(sessionProgress, shortTasks, session with { OccurredAt = 4100, Amount = 4 });
    DailyTaskRules.Apply(sessionProgress, shortTasks, session with { OccurredAt = 10600, Amount = 11 });
    Check(sessionProgress.Current == 10 && sessionProgress.RemainderMilliseconds == 500,
        "room sessions count elapsed time once even when samples are delayed, duplicated or reordered");
    DailyTaskRules.Apply(sessionProgress, shortTasks, new("public-room", "second-session", 11100, 6,
        StartedAt: 5100, RoomSessionId: Guid.NewGuid()));
    Check(sessionProgress.Current == 11 && sessionProgress.RemainderMilliseconds == 0,
        "overlapping room sessions do not count the same time twice");
    var disabledProgress = new FirebaseDailyTaskProgress();
    DailyTaskRules.Apply(disabledProgress, shortTasks,
        session with { OccurredAt = 7100, Amount = 7 }, switches);
    DailyTaskRules.Apply(disabledProgress, shortTasks,
        session with { OccurredAt = 8100, Amount = 8 }, switches);
    Check(disabledProgress.Current == 5 && disabledProgress.RemainderMilliseconds == 0,
        "room session checkpoints exclude disabled intervals without counting them again");
    var trackingPresence = new RoomPresence();
    var trackedRoom = trackingPresence.GetOrCreate(Guid.NewGuid(), true, false, account, false);
    var trackedMember = new LiveMember("tracked", "Üye", false, false, true, account)
        { TaskJoinedAt = 100, TaskSessionId = sessionId };
    trackedRoom.Members[trackedMember.ConnectionId] = trackedMember;
    trackingPresence.RequestClose(trackedRoom, account);
    Check(trackingPresence.TryRemoveTaskEvent(out var roomExit) &&
          roomExit.AccountId == account && roomExit.Event.RoomSessionId == sessionId &&
          roomExit.Event.StartedAt == 100 && roomExit.Event.Type == "group-room",
        "closing a room records the departing member's full session");
    var old = DailyTaskService.Key(period.AddDays(-1));
    await isolatedDatabase.PatchRootAsync(new Dictionary<string, object?>
    {
        [$"accounts/{account:N}"] = new FirebaseAccountRecord(account, "", "", "Görev üyesi", "", 0),
        [$"accounts/{person:N}"] = new FirebaseAccountRecord(person, "", "", "Arkadaş", "", 0),
        [$"wallets/{account:N}"] = new FirebaseWalletRecord
        {
            Balance = 20,
            DailyTasks = new()
            {
                [current] = new FirebaseDailyTaskProgress
                    { VoiceJoins = 1, TimeExtensions = 2, FriendRequests = 1, PairMatchRights = 1 },
                [old] = new FirebaseDailyTaskProgress { VoiceJoins = 9 }
            }
        }
    });
    await isolatedWallet.RecordDailyUsageAsync(account, 0, false, 2, 0);
    await isolatedWallet.RecordDailyUsageAsync(account, 0, false, 2, 2);
    var paymentId = Guid.NewGuid();
    var roomId = Guid.NewGuid();
    var payment = await isolatedWallet.ReserveCardTimeExtensionAsync(roomId,
        new FirebaseCardTimeExtensionOperation(paymentId, account, account, 3, 0,
            GoldWalletService.TurkeyDay(now), TaskPeriod: current));
    await isolatedWallet.ReserveCardTimeExtensionAsync(roomId,
        new FirebaseCardTimeExtensionOperation(paymentId, account, account, 3, 0,
            GoldWalletService.TurkeyDay(now), TaskPeriod: current));
    await isolatedWallet.RefundCardTimeExtensionAsync(account, paymentId, roomId);
    await isolatedWallet.RefundCardTimeExtensionAsync(account, paymentId, roomId);
    var allowanceId = Guid.NewGuid();
    await isolatedWallet.ReserveFriendRequestAllowanceAsync(account, allowanceId, person, GoldWalletService.TurkeyDay(now), 0, current);
    await isolatedWallet.ReserveFriendRequestAllowanceAsync(account, allowanceId, person, GoldWalletService.TurkeyDay(now), 0, current);
    await isolatedWallet.RefundFriendRequestAllowanceAsync(account, allowanceId);
    await isolatedWallet.RefundFriendRequestAllowanceAsync(account, allowanceId);
    var matchOperation = Guid.NewGuid();
    var paymentAccount = Guid.NewGuid();
    await isolatedDatabase.PatchRootAsync(new Dictionary<string, object?>
    {
        [$"wallets/{paymentAccount:N}"] = new FirebaseWalletRecord { Balance = 20 }
    });
    try
    {
        await isolatedWallet.ReserveMatchPaymentAsync(paymentAccount, Guid.NewGuid(), 5, 0);
        throw new Exception("unapproved match charge accepted");
    }
    catch (GoldTransactionConflictException) { }
    Check(await isolatedWallet.GetBalanceAsync(paymentAccount) == 20,
        "a free-only match approval cannot charge gold when the right is unavailable");
    await isolatedDatabase.UpdateAsync<FirebaseWalletRecord>($"wallets/{paymentAccount:N}", record =>
    {
        record.DailyTasks[current] = new FirebaseDailyTaskProgress { PairMatchRights = 1 };
        return record;
    });
    var freeMatch = Guid.NewGuid();
    await isolatedWallet.ReserveMatchPaymentAsync(paymentAccount, freeMatch, 5, 0);
    await isolatedWallet.ReserveMatchPaymentAsync(paymentAccount, freeMatch, 5, 0);
    await isolatedWallet.RefundMatchPaymentBatchAsync(freeMatch, [paymentAccount]);
    await isolatedWallet.RefundMatchPaymentBatchAsync(freeMatch, [paymentAccount]);
    var paidMatch = Guid.NewGuid();
    await isolatedWallet.ReserveMatchPaymentAsync(paymentAccount, paidMatch, 5, 5);
    await isolatedWallet.CaptureMatchPaymentAsync(paymentAccount, paidMatch);
    await isolatedWallet.CommitMatchPaymentBatchAsync(paidMatch);
    var paidMatch2 = Guid.NewGuid();
    await isolatedWallet.ReserveMatchPaymentAsync(paymentAccount, paidMatch2, 5, 5);
    await isolatedWallet.RefundMatchPaymentBatchAsync(paidMatch2, [paymentAccount]);
    await isolatedWallet.RefundMatchPaymentBatchAsync(paidMatch2, [paymentAccount]);
    var orphanMatch = Guid.NewGuid();
    await isolatedWallet.ReserveMatchPaymentAsync(paymentAccount, orphanMatch, 5, 5);
    await isolatedWallet.ReserveMatchPaymentAsync(paymentAccount, orphanMatch, 5, 5);
    await isolatedWallet.RecoverPendingMatchPaymentsAsync(null, long.MaxValue);
    Check((await isolatedDatabase.GetAsync<FirebaseWalletRecord>($"wallets/{paymentAccount:N}"))!.Balance == 20 &&
          (await isolatedDatabase.GetAsync<FirebaseWalletRecord>($"wallets/{paymentAccount:N}"))!
              .MatchPayments[orphanMatch.ToString("N")].Refunded,
        "an uncaptured match reservation is refunded by persistent recovery");
    var capturedMatch = Guid.NewGuid();
    await isolatedWallet.ReserveMatchPaymentAsync(paymentAccount, capturedMatch, 5, 5);
    await isolatedWallet.CaptureMatchPaymentAsync(paymentAccount, capturedMatch);
    await isolatedWallet.CommitMatchPaymentBatchAsync(capturedMatch);
    await isolatedWallet.RecoverPendingMatchPaymentsAsync(null, long.MaxValue);
    Check(!(await isolatedDatabase.GetAsync<FirebaseWalletRecord>($"wallets/{paymentAccount:N}"))!
              .MatchPayments[capturedMatch.ToString("N")].Refunded,
        "committed match payments are not refunded by the recovery scan");
    try
    {
        await isolatedWallet.RefundMatchPaymentBatchAsync(capturedMatch);
        throw new Exception("committed match payment was refunded");
    }
    catch (GoldTransactionConflictException) { }
    var cancelledMatch = Guid.NewGuid();
    await isolatedWallet.ReserveMatchPaymentAsync(paymentAccount, cancelledMatch, 5, 5);
    await isolatedWallet.CaptureMatchPaymentAsync(paymentAccount, cancelledMatch);
    await isolatedWallet.RefundMatchPaymentBatchAsync(cancelledMatch, [paymentAccount]);
    await isolatedWallet.RefundMatchPaymentBatchAsync(cancelledMatch, [paymentAccount]);
    Check((await isolatedDatabase.GetAsync<FirebaseWalletRecord>($"wallets/{paymentAccount:N}"))!
              .MatchPayments[cancelledMatch.ToString("N")].Refunded,
        "captured match cancellation refunds are idempotent");

    var interruptedPlayers = new[] { Guid.NewGuid(), Guid.NewGuid() };
    var interruptedMatch = Guid.NewGuid();
    await isolatedDatabase.PatchRootAsync(interruptedPlayers.ToDictionary(
        player => $"wallets/{player:N}", _ => (object?)new FirebaseWalletRecord { Balance = 20 }));
    await isolatedWallet.BeginMatchPaymentBatchAsync(interruptedMatch, interruptedPlayers);
    foreach (var player in interruptedPlayers)
        await isolatedWallet.ReserveMatchPaymentAsync(player, interruptedMatch, 5, 5);
    await isolatedWallet.CaptureMatchPaymentAsync(interruptedPlayers[0], interruptedMatch);
    await isolatedWallet.RecoverPendingMatchPaymentsAsync(null, long.MaxValue);
    var interruptedWallets = await Task.WhenAll(interruptedPlayers.Select(player =>
        isolatedDatabase.GetAsync<FirebaseWalletRecord>($"wallets/{player:N}")));
    Check(interruptedWallets.All(item => item?.Balance == 20 &&
            item.MatchPayments[interruptedMatch.ToString("N")].Refunded) &&
          (await isolatedDatabase.GetAsync<FirebaseMatchPaymentBatch>(
              $"matchPaymentBatches/{interruptedMatch:N}"))?.Status == "refunded",
        "recovery refunds every participant after a crash during partial payment capture");

    var retryPlayers = new[] { Guid.NewGuid(), Guid.NewGuid() };
    var retryMatch = Guid.NewGuid();
    await isolatedDatabase.PatchRootAsync(retryPlayers.ToDictionary(
        player => $"wallets/{player:N}", _ => (object?)new FirebaseWalletRecord { Balance = 20 }));
    await isolatedWallet.BeginMatchPaymentBatchAsync(retryMatch, retryPlayers);
    foreach (var player in retryPlayers)
    {
        await isolatedWallet.ReserveMatchPaymentAsync(player, retryMatch, 5, 5);
        await isolatedWallet.CaptureMatchPaymentAsync(player, retryMatch);
    }
    isolatedHandler.FailPutPathOnAttempt = $"wallets/{retryPlayers.Order().Last():N}";
    isolatedHandler.FailPutCountdown = 1;
    try
    {
        await isolatedWallet.RefundMatchPaymentBatchAsync(retryMatch);
        throw new Exception("injected partial match refund failure was not observed");
    }
    catch (HttpRequestException) { }
    var firstRetryWallet = (await isolatedDatabase.GetAsync<FirebaseWalletRecord>(
        $"wallets/{retryPlayers[0]:N}"))!;
    var secondRetryWallet = (await isolatedDatabase.GetAsync<FirebaseWalletRecord>(
        $"wallets/{retryPlayers[1]:N}"))!;
    Check(new[] { firstRetryWallet, secondRetryWallet }.Count(item =>
              item.MatchPayments[retryMatch.ToString("N")].Refunded) == 1 &&
          (await isolatedDatabase.GetAsync<FirebaseMatchPaymentBatch>(
              $"matchPaymentBatches/{retryMatch:N}"))?.Status == "refunding",
        "a partial batch refund remains recoverable");
    await isolatedWallet.RefundMatchPaymentBatchAsync(retryMatch);
    var retriedWallets = await Task.WhenAll(retryPlayers.Select(player =>
        isolatedDatabase.GetAsync<FirebaseWalletRecord>($"wallets/{player:N}")));
    Check(retriedWallets.All(item => item?.Balance == 20 &&
            item.MatchPayments[retryMatch.ToString("N")].Refunded) &&
          (await isolatedDatabase.GetAsync<FirebaseMatchPaymentBatch>(
              $"matchPaymentBatches/{retryMatch:N}"))?.Status == "refunded",
        "retry completes a partially failed batch refund without double-crediting");

    var legacyPlayer = Guid.NewGuid();
    var legacyMatch = Guid.NewGuid();
    await isolatedDatabase.PatchRootAsync(new Dictionary<string, object?>
    {
        [$"wallets/{legacyPlayer:N}"] = new FirebaseWalletRecord
        {
            Balance = 15,
            MatchPayments = new()
            {
                [legacyMatch.ToString("N")] = new(5, 5, 5, null, false, 1, true)
            }
        }
    });
    await isolatedWallet.RecoverPendingMatchPaymentsAsync(null, long.MaxValue);
    var legacyWallet = (await isolatedDatabase.GetAsync<FirebaseWalletRecord>(
        $"wallets/{legacyPlayer:N}"))!;
    Check(legacyWallet.Balance == 15 && !legacyWallet.MatchPayments[legacyMatch.ToString("N")].Refunded,
        "legacy captured payments without an outcome marker are not incorrectly refunded");

    var paymentWallet = (await isolatedDatabase.GetAsync<FirebaseWalletRecord>($"wallets/{paymentAccount:N}"))!;
    if (paymentWallet.Balance != 15 || paymentWallet.DailyTasks[current].PairMatchRights != 0)
        throw new Exception($"match payment reserves and refunds rights or gold idempotently: balance={paymentWallet.Balance}, rights={paymentWallet.DailyTasks[current].PairMatchRights}");
    Console.WriteLine("PASS match payment reserves and refunds rights or gold idempotently");
    Check(await isolatedWallet.ConsumeDailyPairMatchRightAsync(account, current, matchOperation) &&
          await isolatedWallet.ConsumeDailyPairMatchRightAsync(account, current, matchOperation),
        "a daily free match right is consumed once and retried idempotently");
    await isolatedWallet.RefundDailyPairMatchRightAsync(account, current, matchOperation);
    await isolatedWallet.RefundDailyPairMatchRightAsync(account, current, matchOperation);
    var secondMatchOperation = Guid.NewGuid();
    Check(await isolatedWallet.ConsumeDailyPairMatchRightAsync(account, current, secondMatchOperation) &&
          !await isolatedWallet.ConsumeDailyPairMatchRightAsync(account, current, Guid.NewGuid()),
        "a failed match refunds its free right exactly once and rights cannot be overspent");
    var stored = (await isolatedDatabase.GetAsync<FirebaseWalletRecord>($"wallets/{account:N}"))!;
    Check(stored.Balance == 18 && stored.DailyTasks[current] is
            { VoiceJoins: 0, TimeExtensions: 2, FriendRequests: 1, PairMatchRights: 0 } &&
          stored.DailyTasks[old].VoiceJoins == 9 && payment.Amount == 0,
        "task rights expire by period, are consumed once and refunded exactly once");
    var flagPresence = new RoomPresence();
    var flagRoom = Guid.NewGuid();
    flagPresence.TrackTaskFlagJoin(flagRoom, account, "pisti", LiveRoom.Now() + 60_000);
    flagPresence.RecordTaskGame(["pisti"], [account, person], Guid.NewGuid(), flagRoom, "pisti");
    var events = new List<(Guid AccountId, DailyTaskEvent Event)>();
    while (flagPresence.TryRemoveTaskEvent(out var activity)) events.Add(activity);
    Check(events.Count(item => item.Event.Type == "flag-game") == 1 &&
          events.Any(item => item.AccountId == account && item.Event.Type == "flag-game") &&
          events.All(item => item.AccountId != person || item.Event.Type != "flag-game"),
        "only a player who joined through the flag receives flag game credit");
}
var adminRoomJoinRequests = new AdminRoomJoinRequestService(database, presence, moderation, socialFeatures);
Check(await moderation.CanAccessAdminMenuAsync(admin, "buttons") &&
      !await moderation.CanAccessAdminMenuAsync(other, "buttons"),
    "button settings access is limited to authorized administrators");
var usage = new RoomUsageService(database, wallet, socialFeatures, moderation);
var activityPayments = new RoomActivityPayments(database, wallet, socialFeatures, new RoomThemeService(database));
var roomCards = new RoomCardService(database, socialFeatures, NullLogger<RoomCardService>.Instance);
var dailyGames = new DailyGameService(database, roomCards, wallet);
var zipRoute = Enumerable.Range(0, 5).SelectMany(row =>
    row % 2 == 0 ? Enumerable.Range(row * 5, 5) : Enumerable.Range(row * 5, 5).Reverse()).ToArray();
var zipCheckpoints = new int[25];
for (var index = 0; index < zipRoute.Length; index += 4) zipCheckpoints[zipRoute[index]] = index / 4 + 1;
var delayedZipCheckpoints = zipCheckpoints.Select(checkpoint => checkpoint == 0 ? 0 : checkpoint - 1).ToArray();
Check(DailyGameService.IsValidZipPath(zipCheckpoints, zipRoute) &&
      !DailyGameService.IsValidZipPath(delayedZipCheckpoints, zipRoute) &&
      !DailyGameService.IsValidZipPath(zipCheckpoints, zipRoute.Select((cell, index) => index == 2 ? zipRoute[1] : cell).ToArray()),
    "Zip requires clue 1 as the starting cell, follows ordered checkpoints, and rejects reused cells");
const string sudokuPuzzle = "023056450120204501061034340610602305";
const string sudokuSolution = "123456456123234561561234345612612345";
var transposedSudoku = new string(Enumerable.Range(0, 6)
    .SelectMany(row => Enumerable.Range(0, 6).Select(column => sudokuSolution[column * 6 + row])).ToArray());
Check(DailyGameService.IsValidSudokuSolution(sudokuPuzzle, sudokuSolution) &&
      !DailyGameService.IsValidSudokuSolution(sudokuPuzzle, sudokuSolution[..^1] + "8") &&
      !DailyGameService.IsValidSudokuSolution(new string('0', 36), transposedSudoku),
    "Mini Sudoku validates 2-by-3 boxes, all rows and columns, and preserves givens");
Check(DailyGameService.ReviewPeriod(DateTimeOffset.Parse("2041-03-20T06:59:59Z")) is null &&
      DailyGameService.ReviewPeriod(DateTimeOffset.Parse("2041-03-20T07:00:00Z")) == "20410320" &&
      DailyGameService.ReviewPeriod(DateTimeOffset.Parse("2041-03-20T08:59:59Z")) == "20410320" &&
      DailyGameService.ReviewPeriod(DateTimeOffset.Parse("2041-03-20T09:00:00Z")) is null,
    "daily game review is available exactly from 10:00 until noon in Turkey");
Check(!DailyGameStreakReminderService.IsReminderWindow(DateTimeOffset.Parse("2041-03-20T07:59:00Z")) &&
      DailyGameStreakReminderService.IsReminderWindow(DateTimeOffset.Parse("2041-03-20T08:00:00Z")) &&
      !DailyGameStreakReminderService.IsReminderWindow(DateTimeOffset.Parse("2041-03-20T09:00:00Z")),
    "daily streak reminders run during the 11:00 Turkey hour before game reset");
foreach (var difficulty in new[] { "easy", "medium", "hard" })
{
    var zipDraft = DailyGameService.GenerateDraft("zip", difficulty);
    Check(DailyGameService.ValidateDraft("zip", zipDraft).ZipCheckpoints!.Count(x => x > 0) ==
          13 &&
          zipDraft.ZipCheckpoints!.Length == (difficulty == "easy" ? 25 : difficulty == "medium" ? 36 : 49),
        $"{difficulty} daily Zip has the expected size and clues");
    for (var sample = 0; sample < 40; sample++)
    {
        var draft = DailyGameService.GenerateDraft("sudoku", difficulty);
        var clues = draft.SudokuPuzzle!;
        var units = Enumerable.Range(0, 6).Select(row => Enumerable.Range(0, 6).Select(column => row * 6 + column).ToArray())
            .Concat(Enumerable.Range(0, 6).Select(column => Enumerable.Range(0, 6).Select(row => row * 6 + column).ToArray()))
            .Concat(Enumerable.Range(0, 3).SelectMany(boxRow => Enumerable.Range(0, 2)
                .Select(boxColumn => Enumerable.Range(0, 6)
                    .Select(index => (boxRow * 2 + index / 3) * 6 + boxColumn * 3 + index % 3).ToArray())))
            .ToArray();
        var remaining = clues.ToCharArray();
        while (true)
        {
            var changed = false;
            for (var cell = 0; cell < remaining.Length; cell++)
            {
                if (remaining[cell] != '0') continue;
                var used = units.Where(unit => unit.Contains(cell)).SelectMany(unit => unit)
                    .Select(index => remaining[index]).ToHashSet();
                var candidates = "123456".Where(digit => !used.Contains(digit)).ToArray();
                if (candidates.Length != 1) continue;
                remaining[cell] = candidates[0];
                changed = true;
            }
            if (!changed) break;
        }
        Check(clues.Count(value => value == '0') == (difficulty == "easy" ? 10 : difficulty == "medium" ? 14 : 18) &&
              units.All(unit => unit.Count(index => clues[index] != '0') >= 2) &&
              new string(remaining) == draft.SudokuSolution &&
              DailyGameService.ValidateDraft("sudoku", draft).SudokuSolution == draft.SudokuSolution,
            $"{difficulty} Sudoku sample {sample + 1} has balanced clues and a unique singles-only solution");
    }
}
foreach (var size in new[] { 5, 6, 7 })
{
    var route = Enumerable.Range(0, size).SelectMany(row =>
        row % 2 == 0 ? Enumerable.Range(row * size, size) : Enumerable.Range(row * size, size).Reverse()).ToArray();
    var clues = new int[size * size];
    clues[route[0]] = 1;
    clues[route[^1]] = 2;
    Check(DailyGameService.IsValidZipPath(clues, route) &&
          !DailyGameService.IsValidZipPath(clues, route[..^1]) &&
          !DailyGameService.IsValidZipPath(clues, route.Select((cell, index) => index == 1 ? route[0] : cell).ToArray()),
        $"{size}×{size} Zip checks complete non-repeating paths");
    clues[route[^1]] = 0;
    clues[route[^2]] = 2;
    Check(!DailyGameService.IsValidZipPath(clues, route), $"{size}×{size} Zip must end at the last clue");
}
foreach (var difficulty in new[] { "easy", "medium", "hard" })
{
    for (var attempt = 0; attempt < 10; attempt++)
    {
        var puzzle = DailyGameService.GenerateDraft("zip", difficulty);
        DailyGameService.ValidateDraft("zip", puzzle);
    }
}
foreach (var invalid in new[]
{
    new DailyGamePuzzleRecord("sudoku", null, new string('0', 36), null),
    new DailyGamePuzzleRecord("sudoku", null, new string('1', 36), null),
    new DailyGamePuzzleRecord("zip", Enumerable.Range(1, 25).ToArray(), null, null),
    new DailyGamePuzzleRecord("zip", Enumerable.Range(0, 25).Select(index => index == 0 ? 1 : index == 1 ? 2 : 0).ToArray(), null, null),
})
{
    try { DailyGameService.ValidateDraft(invalid.Type, invalid); throw new Exception("invalid draft accepted"); }
    catch (ArgumentException) { }
}
var reviewClock = new TestClock { Now = DateTimeOffset.Parse("2041-03-20T07:00:00Z") };
var reviewGames = new DailyGameService(database, roomCards, wallet, reviewClock);
Check(DailyGameService.NextEditablePeriod(DateTimeOffset.Parse("2041-03-20T08:59:59Z")) == "20410320" &&
      DailyGameService.NextEditablePeriod(DateTimeOffset.Parse("2041-03-20T09:00:00Z")) == "20410321",
    "next editable daily game date changes at noon in Turkey");
reviewClock.Now = DateTimeOffset.Parse("2042-06-01T10:00:00Z");
var tomorrow = await reviewGames.GetScheduledDraftsAsync("20420602");
var later = await reviewGames.GetScheduledDraftsAsync("20420603");
var tomorrowSaved = await reviewGames.UpdateDraftAsync(tomorrow.Period, "zip", tomorrow.Games["zip"].Revision, null, "easy", false);
var laterSaved = await reviewGames.UpdateDraftAsync(later.Period, "zip", later.Games["zip"].Revision, null, "hard", false);
var tomorrowSudokuSaved = await reviewGames.UpdateDraftAsync(tomorrow.Period, "sudoku",
    tomorrow.Games["sudoku"].Revision, null, "hard", false);
var laterSudokuSaved = await reviewGames.UpdateDraftAsync(later.Period, "sudoku",
    later.Games["sudoku"].Revision, null, "easy", false);
var reloadedTomorrow = await reviewGames.GetScheduledDraftsAsync("20420602");
var reloadedLater = await reviewGames.GetScheduledDraftsAsync("20420603");
Check(reloadedTomorrow.Games["zip"].Puzzle.ZipCheckpoints!.SequenceEqual(tomorrowSaved.Puzzle.ZipCheckpoints!) &&
      reloadedLater.Games["zip"].Puzzle.ZipCheckpoints!.SequenceEqual(laterSaved.Puzzle.ZipCheckpoints!) &&
      reloadedTomorrow.Games["zip"].Puzzle.ZipCheckpoints!.Length == 25 &&
      reloadedLater.Games["zip"].Puzzle.ZipCheckpoints!.Length == 49 &&
      reloadedTomorrow.Games["sudoku"].Difficulty == "hard" &&
      reloadedTomorrow.Games["sudoku"].Puzzle.SudokuPuzzle == tomorrowSudokuSaved.Puzzle.SudokuPuzzle &&
      reloadedLater.Games["sudoku"].Difficulty == "easy" &&
      reloadedLater.Games["sudoku"].Puzzle.SudokuPuzzle == laterSudokuSaved.Puzzle.SudokuPuzzle,
    "different future dates retain their independently generated games and Sudoku difficulties");
foreach (var invalidPeriod in new[] { "20420601", "20420531", "20420230", "2042/06/02", "../zip" })
{
    try { await reviewGames.GetScheduledDraftsAsync(invalidPeriod); throw new Exception("invalid scheduled date accepted"); }
    catch (DailyGameDraftConflictException) { }
}
reviewClock.Now = DateTimeOffset.Parse("2042-06-02T08:59:59Z");
await reviewGames.PrepareDraftsAsync(reviewClock.Now);
Check((await reviewGames.GetScheduledDraftsAsync("20420602")).Games["zip"].Revision == tomorrowSaved.Revision,
    "automatic preparation preserves a previously scheduled game");
reviewClock.Now = DateTimeOffset.Parse("2042-06-02T09:00:00Z");
try
{
    await reviewGames.UpdateDraftAsync("20420602", "zip", tomorrowSaved.Revision, null, "medium", false);
    throw new Exception("published scheduled draft changed");
}
catch (DailyGameDraftConflictException) { }
var tomorrowPublished = await reviewGames.GetOverviewAsync(null, reviewClock.Now);
Check(tomorrowPublished.Games.Single(game => game.Type == "zip").ZipCheckpoints!.SequenceEqual(tomorrowSaved.Puzzle.ZipCheckpoints!) &&
      tomorrowPublished.Games.Single(game => game.Type == "sudoku").SudokuPuzzle == tomorrowSudokuSaved.Puzzle.SudokuPuzzle &&
      tomorrowPublished.Games.Single(game => game.Type == "sudoku").Difficulty == "hard",
    "scheduled games and Sudoku difficulty publish unchanged at their date and cannot be edited after noon");
reviewClock.Now = DateTimeOffset.Parse("2042-06-03T09:00:00Z");
var laterPublished = await reviewGames.GetOverviewAsync(null, reviewClock.Now);
Check(laterPublished.Games.Single(game => game.Type == "zip").ZipCheckpoints!.SequenceEqual(laterSaved.Puzzle.ZipCheckpoints!) &&
      laterPublished.Games.Single(game => game.Type == "sudoku").Difficulty == "easy",
    "a later date publishes its own scheduled game");
var autoSizes = new HashSet<int>();
var autoSudokuDifficulties = new HashSet<string>();
for (var day = 0; day < 15; day++)
{
    reviewClock.Now = DateTimeOffset.Parse("2044-04-01T07:00:00Z").AddDays(day);
    var fallback = await reviewGames.GetOverviewAsync(null, reviewClock.Now.AddHours(2));
    var fallbackZip = fallback.Games.Single(game => game.Type == "zip").ZipCheckpoints!;
    var automaticDraft = (await reviewGames.GetReviewDraftsAsync())!.Games["zip"];
    var expectedSize = automaticDraft.Difficulty switch { "easy" => 25, "medium" => 36, "hard" => 49, _ => 0 };
    Check(fallbackZip.Length == expectedSize && automaticDraft.Puzzle.ZipCheckpoints!.Length == expectedSize &&
          DailyGameService.ValidateDraft("zip", automaticDraft.Puzzle).ZipCheckpoints!.Length == expectedSize &&
          DailyGameService.ValidateDraft("zip", new DailyGamePuzzleRecord("zip", fallbackZip, null, null)).ZipCheckpoints!.Length == expectedSize,
        "automatic daily Zip difficulty matches the draft and no-draft fallback");
    autoSizes.Add(expectedSize);
    var sudokuView = fallback.Games.Single(game => game.Type == "sudoku");
    var automaticSudokuDraft = (await reviewGames.GetReviewDraftsAsync())!.Games["sudoku"];
    Check(sudokuView.Difficulty == automaticSudokuDraft.Difficulty,
        "automatic daily Sudoku uses the same selected difficulty as its review draft");
    autoSudokuDifficulties.Add(automaticSudokuDraft.Difficulty);
}
Check(autoSizes.SetEquals(new[] { 25, 36, 49 }), "automatic Zip difficulty can select all three board sizes");
Check(autoSudokuDifficulties.SetEquals(new[] { "easy", "medium", "hard" }),
    "automatic daily Sudoku difficulty can select all three levels");
reviewClock.Now = DateTimeOffset.Parse("2041-03-20T07:00:00Z");
var review = (await reviewGames.GetReviewDraftsAsync())!;
var repeatedReview = (await reviewGames.GetReviewDraftsAsync())!;
Check(review.Games["zip"].Difficulty == repeatedReview.Games["zip"].Difficulty &&
      review.Games["zip"].Puzzle.ZipCheckpoints!.SequenceEqual(repeatedReview.Games["zip"].Puzzle.ZipCheckpoints!),
    "automatic daily Zip selection remains unchanged on repeated preparation");
var approvedDraft = await reviewGames.UpdateDraftAsync(review.Period, "zip", review.Games["zip"].Revision, null, null, true);
Check(approvedDraft.Approved, "approval marks the current draft");
var changedDraft = await reviewGames.UpdateDraftAsync(review.Period, "zip", approvedDraft.Revision, null, "hard", false);
var sudokuApproved = await reviewGames.UpdateDraftAsync(review.Period, "sudoku", review.Games["sudoku"].Revision, null, null, true);
var sudokuEdited = await reviewGames.UpdateDraftAsync(review.Period, "sudoku", sudokuApproved.Revision,
    sudokuApproved.Puzzle with { SudokuSolution = new string('1', 36) }, null, false);
Check(!sudokuEdited.Approved && sudokuEdited.Difficulty == "custom" &&
      sudokuEdited.Puzzle.SudokuSolution == sudokuApproved.Puzzle.SudokuSolution,
    "editing clears approval and the server computes the solution instead of trusting the submitted answer");
await reviewGames.UpdateDraftAsync(review.Period, "sudoku", sudokuEdited.Revision, null, null, true);
Check(!changedDraft.Approved && changedDraft.Revision == approvedDraft.Revision + 1,
    "regenerating after approval clears approval");
try
{
    await reviewGames.UpdateDraftAsync(review.Period, "zip", approvedDraft.Revision, null, null, true);
    throw new Exception("stale draft update accepted");
}
catch (DailyGameDraftConflictException) { }
var adminGamesController = new AdminDailyGamesController(reviewGames, moderation);
As(adminGamesController, other);
Check(await adminGamesController.Get(default) is ForbidResult &&
      await adminGamesController.Update("zip", new DailyGameDraftRequest(review.Period, changedDraft.Revision, null, null, true), default) is ForbidResult,
    "daily game draft access requires social admin permission");
As(adminGamesController, admin);
Check(await adminGamesController.Get(default) is OkObjectResult, "admin can review daily game drafts");
reviewClock.Now = DateTimeOffset.Parse("2041-03-20T09:00:00Z");
try
{
    await reviewGames.UpdateDraftAsync(review.Period, "zip", changedDraft.Revision, null, null, true);
    throw new Exception("late draft update accepted");
}
catch (DailyGameDraftConflictException) { }
var publishedReview = await reviewGames.GetOverviewAsync(null, reviewClock.Now);
Check(publishedReview.Games.Single(game => game.Type == "zip").ZipCheckpoints!.SequenceEqual(changedDraft.Puzzle.ZipCheckpoints!) &&
      publishedReview.Games.Single(game => game.Type == "sudoku").SudokuPuzzle == review.Games["sudoku"].Puzzle.SudokuPuzzle &&
      (await database.GetAsync<DailyGameDraft>($"dailyGameDrafts/{review.Period}/zip"))!.Frozen,
    "both approved and unapproved drafts publish unchanged at noon and become frozen");
reviewClock.Now = DateTimeOffset.Parse("2041-03-21T09:00:00Z");
var fallbackGames = await reviewGames.GetOverviewAsync(null, reviewClock.Now);
Check(fallbackGames.Games.All(game => game.Type == "zip" ? game.ZipCheckpoints is not null : game.SudokuPuzzle is not null),
    "daily games still publish when the review window was missed");
reviewClock.Now = DateTimeOffset.Parse("2041-03-22T07:00:00Z");
await database.TryCreateAsync("dailyGamePuzzles/20410322/zip", new DailyGamePuzzleRecord("zip", zipCheckpoints, null, null));
await reviewGames.GetReviewDraftsAsync();
reviewClock.Now = reviewClock.Now.AddHours(2);
var existingPublished = await reviewGames.GetOverviewAsync(null, reviewClock.Now);
Check(existingPublished.Games.Single(game => game.Type == "zip").ZipCheckpoints!.SequenceEqual(zipCheckpoints),
    "an existing published puzzle is never replaced by a review draft");
var compatibilityPeriod = DailyGameService.PeriodKey(DateTimeOffset.UtcNow);
await database.TryCreateAsync($"dailyGamePuzzles/{compatibilityPeriod}/zip",
    DailyGameService.GenerateDraft("zip", "hard"));
var compatibilityController = new DailyGamesController(dailyGames, database, moderation);
As(compatibilityController, Guid.Empty);
Check(await compatibilityController.Get() is ConflictObjectResult &&
      await compatibilityController.Get(zipBoardVersion: 2) is OkObjectResult,
    "legacy clients get an update message instead of an unsupported Zip board");
var dailyPuzzleDate = DateTimeOffset.Parse("2026-12-23T09:00:00Z");
var dailyPuzzle = await dailyGames.GetOverviewAsync(null, dailyPuzzleDate);
var sameDailyPuzzle = await dailyGames.GetOverviewAsync(null, dailyPuzzleDate.AddHours(1));
var nextDailyPuzzle = await dailyGames.GetOverviewAsync(null, dailyPuzzleDate.AddDays(1));
Check(dailyPuzzle.Period == sameDailyPuzzle.Period &&
      dailyPuzzle.Games[0].ZipCheckpoints!.SequenceEqual(sameDailyPuzzle.Games[0].ZipCheckpoints!) &&
      dailyPuzzle.Games[1].SudokuPuzzle == sameDailyPuzzle.Games[1].SudokuPuzzle &&
      dailyPuzzle.Period != nextDailyPuzzle.Period &&
      dailyPuzzle.Games[1].SudokuPuzzle != nextDailyPuzzle.Games[1].SudokuPuzzle &&
      dailyPuzzle.Games[1].SudokuPuzzle!.Length == 36 &&
      dailyPuzzle.Games.All(game => game.Leaders.Length == 0),
    "daily puzzle boards are shared for the Turkey period and change daily; Mini Sudoku is 6x6 without exposing solutions");
var dailyPlayer = Guid.NewGuid();
Check((await dailyGames.GetOverviewAsync(dailyPlayer, dailyPuzzleDate, canReplay: true)).CanReplay,
    "administrator access exposes replay mode without changing the official attempt");
var firstRun = await dailyGames.StartAsync(dailyPlayer, "Daily player", "sudoku", dailyPuzzleDate);
var retriedRun = await dailyGames.StartAsync(dailyPlayer, "Daily player", "sudoku", dailyPuzzleDate.AddSeconds(5));
var sudokuBoard = dailyPuzzle.Games[1].SudokuPuzzle!.ToCharArray();
bool SolveDailySudoku()
{
    var empty = Array.IndexOf(sudokuBoard, '0');
    if (empty < 0) return true;
    var row = empty / 6;
    var column = empty % 6;
    for (var digit = '1'; digit <= '6'; digit++)
    {
        if (Enumerable.Range(0, 6).Any(index =>
                sudokuBoard[row * 6 + index] == digit || sudokuBoard[index * 6 + column] == digit) ||
            Enumerable.Range(0, 2).SelectMany(boxRow => Enumerable.Range(0, 3).Select(boxColumn =>
                sudokuBoard[(row / 2 * 2 + boxRow) * 6 + column / 3 * 3 + boxColumn])).Any(value => value == digit))
            continue;
        sudokuBoard[empty] = digit;
        if (SolveDailySudoku()) return true;
        sudokuBoard[empty] = '0';
    }
    return false;
}
Check(firstRun.StartedAt == retriedRun.StartedAt && SolveDailySudoku() &&
      await wallet.GetBalanceAsync(dailyPlayer) == 1,
    "starting a daily attempt awards one participation gold idempotently and generated Mini Sudoku has a solution");
try
{
    await dailyGames.CompleteAsync(dailyPlayer, "sudoku",
        new DailyGameCompletion(SudokuSolution: new string('1', 36)), dailyPuzzleDate.AddSeconds(20));
    throw new Exception("invalid Sudoku was accepted");
}
catch (DailyGameInvalidSolutionException) { }
var hintCell = dailyPuzzle.Games[1].SudokuPuzzle!.IndexOf('0');
var firstHint = await dailyGames.UseHintAsync(dailyPlayer, "sudoku", firstRun.StartedAt, hintCell, null, false,
    dailyPuzzleDate.AddSeconds(10));
var resumedSudoku = (await dailyGames.GetOverviewAsync(dailyPlayer, dailyPuzzleDate.AddSeconds(10)))
    .Games.Single(game => game.Type == "sudoku");
Check(firstHint.SudokuDigit == sudokuBoard[hintCell].ToString() &&
      resumedSudoku.HintPenaltyMilliseconds == 5_000 &&
      resumedSudoku.HintAvailableAt == dailyPuzzleDate.AddSeconds(25).ToUnixTimeMilliseconds(),
    "a Sudoku hint reveals the correct digit and persists five seconds and the cooldown for resumed attempts");
try
{
    await dailyGames.UseHintAsync(dailyPlayer, "sudoku", firstRun.StartedAt, hintCell, null, false, dailyPuzzleDate.AddSeconds(24));
    throw new Exception("Sudoku hint cooldown was bypassed");
}
catch (InvalidOperationException) { }
var secondCell = dailyPuzzle.Games[1].SudokuPuzzle!.IndexOf('0', hintCell + 1);
await dailyGames.UseHintAsync(dailyPlayer, "sudoku", firstRun.StartedAt, secondCell, null, false, dailyPuzzleDate.AddSeconds(25));
var completedRun = await dailyGames.CompleteAsync(dailyPlayer, "sudoku",
    new DailyGameCompletion(SudokuSolution: new string(sudokuBoard)), dailyPuzzleDate.AddSeconds(25));
var duplicateCompletion = await dailyGames.CompleteAsync(dailyPlayer, "sudoku",
    new DailyGameCompletion(SudokuSolution: new string(sudokuBoard)), dailyPuzzleDate.AddMinutes(2));
var completedOverview = await dailyGames.GetOverviewAsync(dailyPlayer, dailyPuzzleDate.AddSeconds(25));
Check(completedRun.ElapsedMilliseconds == 35_000 && duplicateCompletion.ElapsedMilliseconds == 35_000 &&
      completedOverview.Games.Single(game => game.Type == "sudoku").Leaders is [{ ElapsedMilliseconds: 35_000 }] &&
      completedOverview.Games.Single(game => game.Type == "zip").Leaders.Length == 0 &&
      await wallet.GetBalanceAsync(dailyPlayer) == 1,
    "both hints count in the official completion and leaderboard, including a hint immediately before completion");
var resetDailyResults = await dailyGames.ResetCurrentPeriodAsync(dailyPuzzleDate.AddMinutes(3));
var resetDailyOverview = await dailyGames.GetOverviewAsync(dailyPlayer, dailyPuzzleDate.AddMinutes(3));
var restartedDailyAttempt = await dailyGames.StartAsync(dailyPlayer, "Daily player", "sudoku",
    dailyPuzzleDate.AddMinutes(4));
Check(resetDailyResults.Period == dailyPuzzle.Period && resetDailyResults.ResetRevision == 1 &&
      resetDailyOverview.ResetRevision == 1 &&
      resetDailyOverview.Games.Single(game => game.Type == "sudoku").StartedAt is null &&
      resetDailyOverview.Games.Single(game => game.Type == "sudoku").ElapsedMilliseconds is null &&
      resetDailyOverview.Games.Single(game => game.Type == "sudoku").Leaders.Length == 0 &&
      resetDailyOverview.Games.Single(game => game.Type == "sudoku").StreakDays == 0 &&
      resetDailyOverview.Games.Single(game => game.Type == "sudoku").SudokuPuzzle == dailyPuzzle.Games[1].SudokuPuzzle &&
      restartedDailyAttempt.StartedAt == dailyPuzzleDate.AddMinutes(4).ToUnixTimeMilliseconds() &&
      await wallet.GetBalanceAsync(dailyPlayer) == 1,
    "resetting daily results clears attempts but preserves puzzles and idempotent participation rewards");
As(adminGamesController, other);
Check(await adminGamesController.SetHintRules("zip", new(8, 3), default) is ForbidResult,
    "only authorized admins can change hint rules");
As(adminGamesController, admin);
Check(await adminGamesController.SetHintRules("zip", new(-1, 3), default) is BadRequestObjectResult &&
      await adminGamesController.SetHintRules("zip", new(8, 3), default) is OkObjectResult &&
      (await dailyGames.GetHintRulesAsync())["sudoku"] == new DailyGameHintRules(15, 5),
    "saving Zip rules validates the values and leaves Sudoku rules unchanged");
var zipHintDay = DateTimeOffset.Parse("2043-02-10T09:00:00Z");
var zipHintPeriod = DailyGameService.PeriodKey(zipHintDay);
Check(await database.TryCreateAsync($"dailyGamePuzzles/{zipHintPeriod}/zip",
    new DailyGamePuzzleRecord("zip", zipCheckpoints, null, null)), "seed a known Zip hint route");
var zipRun = await dailyGames.StartAsync(dailyPlayer, "Daily player", "zip", zipHintDay);
try
{
    await dailyGames.UseHintAsync(dailyPlayer, "zip", zipRun.StartedAt, null, [zipRoute[0], zipRoute[2]], false,
        zipHintDay.AddSeconds(9));
    throw new Exception("Zip hint accepted an invalid prefix");
}
catch (InvalidOperationException) { }
var zipHint = await dailyGames.UseHintAsync(dailyPlayer, "zip", zipRun.StartedAt, null, zipRoute[..21], false,
    zipHintDay.AddSeconds(10));
Check(zipHint.ZipCells!.SequenceEqual(zipRoute[21..24]) && zipHint.HintPenaltyMilliseconds == 3_000 &&
      zipHint.HintAvailableAt == zipHintDay.AddSeconds(18).ToUnixTimeMilliseconds(),
    "Zip hints reveal only the next three ordered cells, charge only when available, and use Zip's own rules");
var zipEndHint = await dailyGames.UseHintAsync(dailyPlayer, "zip", zipRun.StartedAt, null, zipRoute[..24], false, zipHintDay.AddSeconds(18));
var zipCompletion = await dailyGames.CompleteAsync(dailyPlayer, "zip", new DailyGameCompletion(ZipPath: zipRoute),
    zipHintDay.AddSeconds(20));
Check(zipEndHint.ZipCells!.SequenceEqual(zipRoute[24..]) && zipCompletion.ElapsedMilliseconds == 26_000,
    "Zip hints near the finish show only remaining cells and the finish time includes both penalties");
var reminderNow = DateTimeOffset.Parse("2041-03-20T08:00:00Z");
var reminderCurrentPeriod = DailyGameService.PeriodKey(reminderNow);
var reminderPreviousPeriod = DailyTaskService.Key(DailyTaskRules.Period(reminderNow).AddDays(-1));
var reminderEligible = Guid.NewGuid();
var reminderAlreadyPlayed = Guid.NewGuid();
await database.TryCreateAsync(DailyGameService.AttemptPath(reminderPreviousPeriod, "zip", reminderEligible),
    new DailyGameAttempt(reminderEligible, "Eligible", 1, 2, 1));
await database.TryCreateAsync(DailyGameService.AttemptPath(reminderPreviousPeriod, "sudoku", reminderAlreadyPlayed),
    new DailyGameAttempt(reminderAlreadyPlayed, "Already played", 1, 2, 1));
await database.TryCreateAsync(DailyGameService.AttemptPath(reminderCurrentPeriod, "sudoku", reminderAlreadyPlayed),
    new DailyGameAttempt(reminderAlreadyPlayed, "Already played", 3, 4, 1));
Check((await dailyGames.GetStreakReminderRecipientsAsync(reminderNow)).SequenceEqual([reminderEligible]),
    "streak reminders target previous-day finishers who have not completed that game today");
var leaderboardDate = dailyPuzzleDate.AddDays(10);
var leaderboardPeriod = DailyGameService.PeriodKey(leaderboardDate);
var leaderboardPlayers = Enumerable.Range(0, 13).Select(_ => Guid.NewGuid()).ToArray();
foreach (var game in new[] { "zip", "sudoku" })
    for (var index = 0; index < leaderboardPlayers.Length; index++)
    {
        var elapsed = index < 2 ? 1000 : index * 1000;
        await database.TryCreateAsync(DailyGameService.AttemptPath(leaderboardPeriod, game, leaderboardPlayers[index]),
            new DailyGameAttempt(leaderboardPlayers[index], $"Player {index}", 100, 100 + elapsed, elapsed));
    }
var lockedLeaders = await dailyGames.GetOverviewAsync(null, leaderboardDate);
var firstLeaders = await dailyGames.GetOverviewAsync(leaderboardPlayers[0], leaderboardDate);
var moreLeaders = await dailyGames.GetOverviewAsync(leaderboardPlayers[0], leaderboardDate,
    zipLeaderLimit: 10, sudokuLeaderLimit: 15);
Check(lockedLeaders.Games.All(game => game.Leaders.Length == 0 && !game.HasMoreLeaders) &&
      firstLeaders.Games.All(game => game.Leaders.Length == 5 && game.HasMoreLeaders &&
          game.Leaders.Select(leader => leader.Rank).Take(3).SequenceEqual([1, 1, 3])) &&
      moreLeaders.Games.Single(game => game.Type == "zip") is { Leaders.Length: 10, HasMoreLeaders: true } &&
      moreLeaders.Games.Single(game => game.Type == "sudoku") is { Leaders.Length: 13, HasMoreLeaders: false },
    "daily leaderboards remain locked until completion and load independently in batches without losing tied ranks");
var streakPlayer = Guid.NewGuid();
var streakDay = DateTimeOffset.Parse("2044-04-04T09:00:00Z");
async Task SeedStreakAttempt(Guid player, string game, DateTimeOffset day, bool completed)
{
    await database.TryCreateAsync(DailyGameService.AttemptPath(DailyGameService.PeriodKey(day), game, player),
        new DailyGameAttempt(player, "Seri oyuncusu", 100, completed ? 1100 : null, completed ? 1000 : null));
}
await SeedStreakAttempt(streakPlayer, "zip", streakDay.AddDays(-2), true);
await SeedStreakAttempt(streakPlayer, "zip", streakDay.AddDays(-1), true);
await SeedStreakAttempt(streakPlayer, "sudoku", streakDay.AddDays(-2), true);
await SeedStreakAttempt(streakPlayer, "sudoku", streakDay.AddDays(-1), false);
var beforeResetStreak = await dailyGames.GetOverviewAsync(streakPlayer, streakDay.AddSeconds(-1));
var pendingStreak = await dailyGames.GetOverviewAsync(streakPlayer, streakDay);
Check(beforeResetStreak.Games.Single(game => game.Type == "zip").StreakDays == 2 &&
      pendingStreak.Games.Single(game => game.Type == "zip").StreakDays == 2 &&
      pendingStreak.Games.Single(game => game.Type == "sudoku").StreakDays == 0,
    "legacy completed attempts build separate streaks and a started attempt does not count across the noon reset");
await SeedStreakAttempt(streakPlayer, "zip", streakDay, true);
var concurrentStreaks = await Task.WhenAll(Enumerable.Range(0, 4)
    .Select(_ => dailyGames.GetOverviewAsync(streakPlayer, streakDay)));
Check(concurrentStreaks.All(result => result.Games.Single(game => game.Type == "zip").StreakDays == 3) &&
      (await dailyGames.GetOverviewAsync(streakPlayer, streakDay.AddDays(1))).Games.Single(game => game.Type == "zip").StreakDays == 3 &&
      (await dailyGames.GetOverviewAsync(streakPlayer, streakDay.AddDays(2))).Games.Single(game => game.Type == "zip").StreakDays == 0,
    "same-day concurrent reads do not increase streak and a missed day breaks it");
await SeedStreakAttempt(streakPlayer, "zip", streakDay.AddDays(2), true);
var restartedStreak = await dailyGames.GetOverviewAsync(streakPlayer, streakDay.AddDays(2));
await dailyGames.GetOverviewAsync(streakPlayer, streakDay);
var streakRecord = await database.GetAsync<DailyGameStreak>($"dailyGameStreaks/{streakPlayer:N}/zip");
Check(restartedStreak.Games.Single(game => game.Type == "zip").StreakDays == 1 &&
      streakRecord is { LastPeriod: "20440406", Days: 1 },
    "a completion after a missed day starts a new streak and an older request cannot overwrite it");
var retryStreakPlayer = Guid.NewGuid();
await SeedStreakAttempt(retryStreakPlayer, "zip", streakDay, true);
handler.FailNextPutPath = $"dailyGameStreaks/{retryStreakPlayer:N}/zip";
try
{
    await dailyGames.GetOverviewAsync(retryStreakPlayer, streakDay);
    throw new Exception("streak write failure was hidden");
}
catch (HttpRequestException) { }
Check((await dailyGames.GetOverviewAsync(retryStreakPlayer, streakDay)).Games.Single(game => game.Type == "zip").StreakDays == 1,
    "a failed streak write is surfaced and the completed attempt repairs it on retry");
var prizeDay = dailyPuzzle.Period;
var prizeWinner = Guid.NewGuid();
var tiedWinner = Guid.NewGuid();
var existingCardWinner = Guid.NewGuid();
var slowerPlayer = Guid.NewGuid();
var uncompletedParticipant = Guid.NewGuid();
await roomCards.GrantAsync(existingCardWinner, Guid.NewGuid(), false, default);
await database.TryCreateAsync(DailyGameService.AttemptPath(prizeDay, "zip", prizeWinner),
    new DailyGameAttempt(prizeWinner, "Winner", 100, 5100, 5000));
await database.TryCreateAsync(DailyGameService.AttemptPath(prizeDay, "zip", tiedWinner),
    new DailyGameAttempt(tiedWinner, "Tied winner", 100, 5100, 5000));
await database.TryCreateAsync(DailyGameService.AttemptPath(prizeDay, "zip", existingCardWinner),
    new DailyGameAttempt(existingCardWinner, "Existing card winner", 100, 5100, 5000));
await database.TryCreateAsync(DailyGameService.AttemptPath(prizeDay, "zip", slowerPlayer),
    new DailyGameAttempt(slowerPlayer, "Slower", 100, 6100, 6000));
await database.TryCreateAsync(DailyGameService.AttemptPath(prizeDay, "zip", uncompletedParticipant),
    new DailyGameAttempt(uncompletedParticipant, "Still playing", 100));
await database.TryCreateAsync(DailyGameService.AttemptPath(prizeDay, "sudoku", prizeWinner),
    new DailyGameAttempt(prizeWinner, "Winner", 100, 4100, 4000));
await database.TryCreateAsync(DailyGameService.AttemptPath(prizeDay, "sudoku", existingCardWinner),
    new DailyGameAttempt(existingCardWinner, "Existing card winner", 100, 4100, 4000));
await dailyGames.AwardPreviousPeriodAsync(DateOnly.ParseExact(prizeDay, "yyyyMMdd", CultureInfo.InvariantCulture));
await dailyGames.AwardPreviousPeriodAsync(DateOnly.ParseExact(prizeDay, "yyyyMMdd", CultureInfo.InvariantCulture));
var prizeWinnerCards = await roomCards.AvailableAsync(prizeWinner);
var tiedWinnerCards = await roomCards.AvailableAsync(tiedWinner);
var existingWinnerCards = await roomCards.AvailableAsync(existingCardWinner);
Check(prizeWinnerCards.Count(card => card.ExpiresAt is not null) == 1 &&
      prizeWinnerCards.Count(card => card.ExpiresAt is null) == 1 &&
      tiedWinnerCards.Count(card => card.ExpiresAt is not null) == 1 &&
      tiedWinnerCards.Count(card => card.ExpiresAt is null) == 0 &&
      existingWinnerCards.Count(card => card.ExpiresAt is not null) == 1 &&
      existingWinnerCards.Count(card => card.ExpiresAt is null) == 2 &&
      (await roomCards.AvailableAsync(slowerPlayer)).Length == 0 &&
      await wallet.GetBalanceAsync(prizeWinner) == 102 &&
      await wallet.GetBalanceAsync(tiedWinner) == 51 &&
      await wallet.GetBalanceAsync(existingCardWinner) == 102 &&
      await wallet.GetBalanceAsync(slowerPlayer) == 1 &&
      await wallet.GetBalanceAsync(uncompletedParticipant) == 1,
    "daily prize plans award 1 gold for entering and 50 more to each tied first-place finisher alongside room cards");
var creationPayments = new RoomCreationPayments(database, wallet, rooms, roomCards);
await CheckRoomCardDistribution(false, 5);
await CheckRoomCardDistribution(true, 2);

async Task CheckRoomCardDistribution(bool goldEnabled, int expectedCount)
{
    var isolatedDatabase = new FirebaseRealtimeDatabase(new HttpClient(new FakeFirebase()),
        GoogleCredential.FromAccessToken("test"), config);
    var isolatedFeatures = new SocialFeatureSettings(isolatedDatabase);
    await isolatedFeatures.SetAsync(SocialFeatureSettings.Gold, goldEnabled);
    var service = new RoomCardService(isolatedDatabase, isolatedFeatures, NullLogger<RoomCardService>.Instance);
    var members = Enumerable.Range(0, 7).Select(_ => Guid.NewGuid()).ToArray();
    var guest = Guid.NewGuid();
    var bot = Guid.NewGuid();
    foreach (var member in members)
        await isolatedDatabase.TryCreateAsync($"accounts/{member:N}", new FirebaseAccountRecord(member, "", "", "Member", "", 0));
    await isolatedDatabase.TryCreateAsync($"accounts/{guest:N}", new FirebaseAccountRecord(guest, "", "", "Guest", "", 0, IsGuest: true));
    await isolatedDatabase.TryCreateAsync($"accounts/{bot:N}", new FirebaseAccountRecord(bot, "", "", "Bot", "", 0, IsBot: true));
    await service.RecordActivityAsync(guest);
    await service.RecordActivityAsync(bot);
    await service.RecordActivityAsync(members[0]);
    await service.DistributeAsync(default);
    foreach (var member in members.Skip(1)) await service.RecordActivityAsync(member);
    await service.DistributeAsync(default);
    await service.DistributeAsync(default);
    var results = await Task.WhenAll(members.Select(member => service.AvailableAsync(member)));
    Check(results.Count(cards => cards.Length == 1) == expectedCount &&
          results.All(cards => cards.Length <= 1) &&
          (await service.AvailableAsync(guest)).Length == 0 &&
          (await service.AvailableAsync(bot)).Length == 0,
        $"daily cards reach {expectedCount} distinct active members with gold {(goldEnabled ? "enabled" : "disabled")}");
    var before = results.Sum(cards => cards.Length);
    await service.SetSettingsAsync(new RoomCardSettings(false, 10, 10));
    await service.DistributeAsync(default);
    var after = await Task.WhenAll(members.Select(member => service.AvailableAsync(member)));
    Check(after.Sum(cards => cards.Length) == before, "disabled distribution creates no further cards");
}
var privateCalls = new PrivateCallRegistry();
var callTestPresence = new RoomPresence();
var hub = new TestHubContext();
using var adminRoomServices = new ServiceCollection().BuildServiceProvider();
var adminPrivateBots = new PrivateRoomBots(database, adminRoomServices.GetRequiredService<IServiceScopeFactory>(),
    presence, NullLogger<PrivateRoomBots>.Instance, hub);
var adminRoomsController = new AdminRoomsController(rooms, database, moderation, presence, hub, adminPrivateBots);
using (var moderationControllerServices = new ServiceCollection()
           .AddSingleton<FirebaseRealtimeDatabase>(database)
           .AddSingleton<IRoomService>(rooms)
           .AddSingleton<ModerationService>(moderation)
           .AddSingleton<RoomPresence>(presence)
           .AddSingleton<GoldWalletService>(wallet)
           .AddSingleton<UsernameRegistry>(new UsernameRegistry(database))
           .AddSingleton<IHubContext<RoomHub>>(hub)
           .AddTransient<ModerationController>()
           .BuildServiceProvider())
    Check(moderationControllerServices.GetRequiredService<ModerationController>() is not null,
        "moderation controller resolves using the registered room service interface");
var gamesController = new GameVisibilityController(games, socialFeatures, moderation, hub);
var roomsController = new AdminPublicRoomsController(rooms, database, moderation, presence, hub, games);

void As(ControllerBase controller, Guid id) => controller.ControllerContext = new ControllerContext
{
    HttpContext = new DefaultHttpContext
    {
        User = new ClaimsPrincipal(new ClaimsIdentity([new Claim(ClaimTypes.NameIdentifier, id.ToString())], "test")),
    },
};
void Check(bool valid, string message)
{
    if (!valid) throw new Exception(message);
    Console.WriteLine($"PASS {message}");
}
static Task SetAdminFixtureAsync(FirebaseRealtimeDatabase db, Guid accountId, params string[] menus) =>
    db.PatchRootAsync(new Dictionary<string, object?>
    {
        [$"customRoles/catalog/roles/{accountId:N}"] = new CustomRole(accountId, "Test role", "#64748B", menus),
        [$"customRoles/accounts/{accountId:N}"] = new CustomRoleAssignment([RoleAuthorizationStore.AdminRoleId, accountId]),
        [$"moderation/adminHistory/{accountId:N}"] = true
    });
{
    var bottlePresence = new RoomPresence();
    var bottleClients = new TestCallerClients(hub.Proxy);
    async Task VerifyBottleRoom(bool isPublic, bool isPair, RoomCardKind? cardKind, bool ownerPresent)
    {
        var id = Guid.NewGuid();
        var live = bottlePresence.GetOrCreate(id, isPublic, false, ownerPresent ? Guid.NewGuid() : null, isPair);
        live.CardKind = cardKind;
        var caller = $"bottle-{id:N}";
        var participant = $"bottle-peer-{id:N}";
        var spectator = $"bottle-listener-{id:N}";
        live.Members[caller] = new LiveMember(caller, "Bir", false, false, false, Guid.NewGuid(),
            ExpiresAt: LiveRoom.Now() + 60_000, SeatIndex: 0);
        live.Members[participant] = new LiveMember(participant, "İki", false, false, false, Guid.NewGuid(),
            ExpiresAt: LiveRoom.Now() + 60_000, SeatIndex: 1);
        live.Members[spectator] = new LiveMember(spectator, "Dinleyici", false, false, false, Guid.NewGuid(),
            ExpiresAt: isPublic ? LiveRoom.Now() + 60_000 : null);
        bottlePresence.Track(caller, id);
        var gameHub = new RoomHub(rooms, bottlePresence, usage, wallet, moderation, games, tabooCards, avatars,
            privateCalls, socialFeatures, activityPayments, okey101Settings, okey101Matchmaking, durationPolicy)
        {
            Context = new TestContext(caller),
            Clients = bottleClients
        };
        await gameHub.SetTruthOrDareGameOpen(true);
        await gameHub.SpinTruthOrDareBottle();
        var firstTarget = live.TruthOrDareBottle!.TargetConnectionId;
        await gameHub.SpinTruthOrDareBottle();
        var secondTarget = live.TruthOrDareBottle!.TargetConnectionId;
        Check(live.TruthOrDareGameOpen && firstTarget != secondTarget &&
              (isPair || firstTarget != spectator && secondTarget != spectator) &&
              bottleClients.GroupEvents.Contains(($"room:{id}", "truthOrDareBottleSpun")) &&
              bottleClients.GroupEvents.Contains(($"room:{id}", "truthOrDareGameOpenChanged")),
            $"bottle game synchronizes voice participants in room public={isPublic}, pair={isPair}, card={cardKind}");
    }
    await VerifyBottleRoom(false, true, null, true);
    await VerifyBottleRoom(false, false, null, true);
    await VerifyBottleRoom(true, false, RoomCardKind.Daily, true);
    await VerifyBottleRoom(true, false, RoomCardKind.Daily, false);
    await VerifyBottleRoom(true, false, RoomCardKind.Unlimited, true);
    await VerifyBottleRoom(true, false, null, true);

    foreach (var adminControl in new[] { false, true })
    {
        var deniedRoomId = Guid.NewGuid();
        var deniedRoom = bottlePresence.GetOrCreate(deniedRoomId, true, false, adminControl ? Guid.NewGuid() : null, false,
            isAdminControlRoom: adminControl);
        var connection = $"bottle-denied-{deniedRoomId:N}";
        deniedRoom.Members[connection] = new LiveMember(connection, "Dinleyici", false, false, false);
        bottlePresence.Track(connection, deniedRoomId);
        var gameHub = new RoomHub(rooms, bottlePresence, usage, wallet, moderation, games, tabooCards, avatars,
            privateCalls, socialFeatures, activityPayments, okey101Settings, okey101Matchmaking, durationPolicy)
        {
            Context = new TestContext(connection),
            Clients = bottleClients
        };
        try { await gameHub.SetTruthOrDareGameOpen(true); throw new Exception("platform room accepted bottle game"); }
        catch (HubException) { }
        try { await gameHub.SpinTruthOrDareBottle(); throw new Exception("platform room accepted bottle spin"); }
        catch (HubException) { }
        Check(!deniedRoom.TruthOrDareGameOpen && deniedRoom.TruthOrDareBottle is null,
            "platform and admin control rooms cannot open or spin the private-room bottle game");
    }
    As(gamesController, other);
    Check(await gamesController.SetRoomVisibility(GameVisibilityService.TruthOrDare,
        new(false, true, true), default) is ForbidResult,
        "non-admins cannot change game room visibility");
    As(gamesController, admin);
    Check(await gamesController.SetRoomVisibility("unknown", new(true, true, true), default) is BadRequestObjectResult &&
          await gamesController.SetRoomVisibility("backgammon", new(null, true, true), default) is BadRequestObjectResult,
        "game room visibility rejects unknown games and incomplete choices");
    Check(await gamesController.SetRoomVisibility(GameVisibilityService.TruthOrDare,
        new(false, true, false), default) is OkObjectResult,
        "admin can configure bottle game visibility independently by room type");
    var pair = bottlePresence.GetOrCreate(Guid.NewGuid(), false, false, Guid.NewGuid(), true);
    var publicGroup = bottlePresence.GetOrCreate(Guid.NewGuid(), true, false, Guid.NewGuid(), false);
    var privateGroup = bottlePresence.GetOrCreate(Guid.NewGuid(), false, false, Guid.NewGuid(), false);
    var platformRoom = bottlePresence.GetOrCreate(Guid.NewGuid(), true, false, null, false);
    Check(!await games.IsVisibleInRoomAsync(GameVisibilityService.TruthOrDare, pair) &&
          await games.IsVisibleInRoomAsync(GameVisibilityService.TruthOrDare, publicGroup) &&
          !await games.IsVisibleInRoomAsync(GameVisibilityService.TruthOrDare, privateGroup) &&
          await games.IsVisibleInRoomAsync("backgammon", pair) &&
          await games.IsVisibleInRoomAsync("backgammon", platformRoom),
        "game room visibility applies only to the selected game and private room categories");
    const string hiddenBottleCaller = "hidden-bottle-player";
    pair.Members[hiddenBottleCaller] = new LiveMember(hiddenBottleCaller, "Bir", false, false, false);
    bottlePresence.Track(hiddenBottleCaller, pair.Id);
    var hiddenBottleHub = new RoomHub(rooms, bottlePresence, usage, wallet, moderation, games, tabooCards, avatars,
        privateCalls, socialFeatures, activityPayments, okey101Settings, okey101Matchmaking, durationPolicy)
    {
        Context = new TestContext(hiddenBottleCaller),
        Clients = bottleClients
    };
    try { await hiddenBottleHub.SetTruthOrDareGameOpen(true); throw new Exception("hidden bottle game opened"); }
    catch (HubException) { }
    Check(!pair.TruthOrDareGameOpen, "server rejects opening a game hidden for the room type");
    await gamesController.SetRoomVisibility("backgammon", new(false, true, true), default);
    try { await hiddenBottleHub.SetActiveGame("backgammon"); throw new Exception("hidden game selected"); }
    catch (HubException) { }
    Check(pair.ActiveGame is null, "server rejects selecting another game hidden for the room type");
    try { await hiddenBottleHub.StartBackgammon(); throw new Exception("hidden game started"); }
    catch (HubException error)
    {
        Check(error.Message.Contains("oda türünde"), "server rejects directly starting a hidden game");
    }
    await gamesController.SetRoomVisibility("backgammon", new(true, true, true), default);
    await gamesController.SetRoomVisibility(GameVisibilityService.TruthOrDare, new(true, true, true), default);
}
var dailySeenMember = Guid.NewGuid();
var dailySeenOther = Guid.NewGuid();
var dailySeenGuest = Guid.NewGuid();
await database.PatchRootAsync(new Dictionary<string, object?>
{
    [$"accounts/{dailySeenMember:N}"] = new FirebaseAccountRecord(dailySeenMember, "", "", "Member", "", 0),
    [$"accounts/{dailySeenOther:N}"] = new FirebaseAccountRecord(dailySeenOther, "", "", "Other", "", 0),
    [$"accounts/{dailySeenGuest:N}"] = new FirebaseAccountRecord(dailySeenGuest, "", "", "Guest", "", 0, IsGuest: true),
    [$"wallets/{dailySeenMember:N}"] = new FirebaseWalletRecord { Balance = 42, DailyTasksSeenPeriod = "task-period" }
});
await SetAdminFixtureAsync(database, dailySeenOther);
var dailyGamesController = new DailyGamesController(dailyGames, database, moderation);
As(dailyGamesController, dailySeenMember);
bool IsNew(IActionResult result) => JsonSerializer.SerializeToElement(((OkObjectResult)result).Value)
    .GetProperty("isNew").GetBoolean();
var currentDailyPeriod = DailyGameService.PeriodKey(DateTimeOffset.UtcNow);
Check(IsNew(await dailyGamesController.Status(default)) &&
      await dailyGamesController.Seen(new DailyGamesSeenRequest("20000101"), default) is ConflictObjectResult &&
      IsNew(await dailyGamesController.Status(default)) &&
      await dailyGamesController.Seen(new DailyGamesSeenRequest(currentDailyPeriod, 0), default) is NoContentResult &&
      !IsNew(await dailyGamesController.Status(default)),
    "daily games badge clears only after the current period is viewed");
var seenWallet = (await database.GetAsync<FirebaseWalletRecord>($"wallets/{dailySeenMember:N}"))!;
Check(seenWallet.Balance == 42 && seenWallet.DailyTasksSeenPeriod == "task-period" &&
      seenWallet.DailyGamesSeenPeriod == currentDailyPeriod && seenWallet.DailyGamesSeenRevision == 0,
    "marking games seen preserves wallet balance and independent task status");
await database.TryCreateAsync(DailyGameService.AttemptPath(currentDailyPeriod, "zip", dailySeenMember),
    new DailyGameAttempt(dailySeenMember, "Member", 10, 20, 10));
await database.TryCreateAsync(DailyGameService.AttemptPath(currentDailyPeriod, "sudoku", dailySeenMember),
    new DailyGameAttempt(dailySeenMember, "Member", 10));
Check(await dailyGamesController.Reset(default) is ForbidResult,
    "non-admins cannot reset daily game results");
As(dailyGamesController, dailySeenOther);
var resetResponse = await dailyGamesController.Reset(default);
var resetJson = JsonSerializer.SerializeToElement(((OkObjectResult)resetResponse).Value);
var resetRevision = resetJson.GetProperty("resetRevision").GetInt32();
As(dailyGamesController, dailySeenMember);
Check(resetResponse is OkObjectResult && resetRevision == 1 &&
      await database.GetAsync<Dictionary<string, DailyGameAttempt>>(
          DailyGameService.AttemptsPath(currentDailyPeriod, "zip")) is null &&
      await database.GetAsync<Dictionary<string, DailyGameAttempt>>(
          DailyGameService.AttemptsPath(currentDailyPeriod, "sudoku")) is null &&
      IsNew(await dailyGamesController.Status(default)) &&
      await dailyGamesController.Seen(new DailyGamesSeenRequest(currentDailyPeriod, 0), default) is ConflictObjectResult &&
      await dailyGamesController.Seen(new DailyGamesSeenRequest(currentDailyPeriod, resetRevision), default) is NoContentResult &&
      !IsNew(await dailyGamesController.Status(default)),
    "any delegated admin can reset today's attempts and trigger a fresh games badge");
As(dailyGamesController, dailySeenOther);
Check(IsNew(await dailyGamesController.Status(default)), "daily games seen state is account-specific");
As(dailyGamesController, dailySeenGuest);
Check(await dailyGamesController.Status(default) is ForbidResult &&
      await dailyGamesController.Seen(new DailyGamesSeenRequest(currentDailyPeriod), default) is ForbidResult,
    "guests cannot modify member daily game seen state");
var falseJokerPlacement = new Okey101Placement(
    new Okey101Tile(1, Okey101Color.Red, 11, IsFalseJoker: true), Okey101Color.Red, 11);
Check(Okey101Rules.IsValidMeld([
        new(new Okey101Tile(2, Okey101Color.Red, 9), Okey101Color.Red, 9),
        new(new Okey101Tile(3, Okey101Color.Red, 10), Okey101Color.Red, 10),
        falseJokerPlacement]) &&
      !Okey101Rules.IsValidMeld([
        new(new Okey101Tile(2, Okey101Color.Red, 9), Okey101Color.Red, 9),
        new(new Okey101Tile(3, Okey101Color.Red, 10), Okey101Color.Red, 10),
        falseJokerPlacement with { Number = 12 }]),
    "false jokers represent only their exact tile value");
await CheckBulkRights();
await CheckGroupMessages();
async Task CheckBulkRights()
{
    var fake = new FakeFirebase();
    var db = new FirebaseRealtimeDatabase(new HttpClient(fake), GoogleCredential.FromAccessToken("test"), config);
    var settings = new SocialFeatureSettings(db);
    var mod = new ModerationService(db, config);
    var bank = new GoldWalletService(db, settings);
    var cardService = new RoomCardService(db, settings, NullLogger<RoomCardService>.Instance);
    var roomUsage = new RoomUsageService(db, bank, settings, mod);
    var controller = new BulkRightsController(db, cardService, bank, mod);
    var member = Guid.NewGuid();
    var second = Guid.NewGuid();
    var guest = Guid.NewGuid();
    var bot = Guid.NewGuid();
    var late = Guid.NewGuid();
    var memberAdmin = Guid.NewGuid();
    var day = GoldWalletService.TurkeyDay();
    await db.PatchRootAsync(new Dictionary<string, object?>
    {
        [$"accounts/{member:N}"] = new FirebaseAccountRecord(member, "", "", "Member", "", 0),
        [$"accounts/{second:N}"] = new FirebaseAccountRecord(second, "", "", "Second", "", 0),
        [$"accounts/{guest:N}"] = new FirebaseAccountRecord(guest, "", "", "Guest", "", 0, IsGuest: true),
        [$"accounts/{bot:N}"] = new FirebaseAccountRecord(bot, "", "", "Bot", "", 0, IsBot: true),
        [$"wallets/{member:N}"] = new FirebaseWalletRecord
        {
            Balance = 50,
            DailyUsage = new() { [day] = new FirebaseDailyRoomUsageRecord { PublicRoomJoins = 20, TimeExtensions = 8, FriendRequests = 3 } }
        }
    });
    await SetAdminFixtureAsync(db, memberAdmin, "members");
    await settings.SetOperationTariffsAsync(new OperationTariffs(VoiceEntry: 2, TimeExtension: 3));
    var id = Guid.NewGuid();
    var amounts = new BulkRightsAmounts(2, 2, 2, 3, 2, 10);
    As(controller, memberAdmin);
    Check(await controller.Create(new(id, amounts), default) is ForbidResult, "bulk gold requires gold permission");
    Check(await controller.Create(new(Guid.NewGuid(), new(1, 0, 0, 0, 0, 0)), default) is OkObjectResult,
        "members administrators may grant cards without gold permission");
    As(controller, other);
    Check(await controller.Create(new(id, amounts), default) is ForbidResult, "bulk rights require members permission");
    As(controller, admin);
    Check(await controller.Create(new(id, amounts), default) is OkObjectResult, "bulk job snapshots eligible members");
    Check(await controller.Create(new(id, amounts with { Gold = 11 }), default) is ConflictObjectResult,
        "bulk job parameters cannot change on retry");
    await db.PatchRootAsync(new Dictionary<string, object?>
    {
        [$"accounts/{late:N}"] = new FirebaseAccountRecord(late, "", "", "Late", "", 0)
    });
    fake.FailNextPutPath = $"bulkRightsJobs/{id:N}/completed/{member:N}";
    try { await controller.Advance(id, default); throw new Exception("injected bulk failure was not observed"); }
    catch (HttpRequestException) { }
    await Task.WhenAll(controller.Advance(id, default), controller.Advance(id, default));
    var status = JsonSerializer.SerializeToElement(((OkObjectResult)await controller.Status(id, default)).Value);
    Check(status.GetProperty("total").GetInt32() == 2 && status.GetProperty("completed").GetInt32() == 2,
        "interrupted and concurrent bulk retries complete the original snapshot");
    Check((await cardService.AvailableAsync(member)).Length == 3 && (await cardService.AvailableAsync(second)).Length == 3 &&
          (await cardService.AvailableAsync(guest)).Length == 0 && (await cardService.AvailableAsync(bot)).Length == 0 &&
          (await cardService.AvailableAsync(late)).Length == 0 && await bank.GetBalanceAsync(member) == 60 &&
          await bank.GetBalanceAsync(second) == 10,
        "bulk retries grant each selected card and gold once and exclude guests, bots and later members");
    var grantedCards = await cardService.AvailableAsync(member);
    Check(grantedCards.Count(card => card.ExpiresAt is null) == 2 &&
          grantedCards.Count(card => card.ExpiresAt > DateTimeOffset.UtcNow.AddHours(23).ToUnixTimeMilliseconds()) == 1,
        "bulk cards provide at most one 24-hour card plus the requested unlimited cards");
    var rightsController = new RoomCardsController(cardService, roomUsage, settings, mod, db, hub);
    As(rightsController, member);
    var rights = JsonSerializer.SerializeToElement(((OkObjectResult)await rightsController.Rights(default)).Value);
    Check(rights.GetProperty("voiceRemaining").GetInt32() == 2 && rights.GetProperty("extensionsRemaining").GetInt32() == 3 &&
          rights.GetProperty("friendRequestsRemaining").GetInt32() == 2,
        "bonus rights remain available after previously paid usage");
    await roomUsage.RecordVoiceJoinAsync(member, 0);
    await roomUsage.RecordVoiceJoinAsync(member, 0);
    await roomUsage.RecordVoiceJoinAsync(member, 2);
    await roomUsage.RecordTimeExtensionAsync(member, 0);
    var room = Guid.NewGuid();
    var first = Guid.NewGuid();
    var firstPayment = await bank.ReserveCardTimeExtensionAsync(room, new(first, member, member, 3, 0, day));
    var secondPayment = await bank.ReserveCardTimeExtensionAsync(room, new(Guid.NewGuid(), member, member, 3, 0, day));
    await bank.RefundCardTimeExtensionAsync(member, first, room);
    var restored = await bank.ReserveCardTimeExtensionAsync(room, new(Guid.NewGuid(), member, member, 3, 0, day));
    var paid = await bank.ReserveCardTimeExtensionAsync(room, new(Guid.NewGuid(), member, member, 3, 3, day));
    var friendOp = Guid.NewGuid();
    await bank.ReserveFriendRequestAllowanceAsync(member, friendOp, Guid.NewGuid(), day, 0);
    await bank.RefundFriendRequestAllowanceAsync(member, friendOp);
    rights = JsonSerializer.SerializeToElement(((OkObjectResult)await rightsController.Rights(default)).Value);
    Check(firstPayment.Amount == 0 && secondPayment.Amount == 0 && restored.Amount == 0 && paid.Amount == 3 &&
          await bank.GetBalanceAsync(member) == 55 && rights.GetProperty("friendRequestsRemaining").GetInt32() == 2,
        "bonus usage charges only after exhaustion and refunds restore allowances");
    var yesterday = DateTime.UtcNow.AddDays(-1).ToString("yyyyMMdd");
    await bank.GrantBulkRightsAsync(member, Guid.NewGuid(), new(yesterday, 7, 7, 7, 0));
    rights = JsonSerializer.SerializeToElement(((OkObjectResult)await rightsController.Rights(default)).Value);
    Check(rights.GetProperty("friendRequestsRemaining").GetInt32() == 2,
        "rights granted for an earlier day do not carry into today");
}
async Task CheckGroupMessages()
{
    var db = new FirebaseRealtimeDatabase(new HttpClient(new FakeFirebase()),
        GoogleCredential.FromAccessToken("test"), config);
    var settings = new SocialFeatureSettings(db);
    var groupWallet = new GoldWalletService(db, settings);
    var controller = new GroupMessagesController(db, groupWallet, settings, hub);
    var owner = Guid.NewGuid();
    var member = Guid.NewGuid();
    var laterMember = Guid.NewGuid();
    var extraFriends = Enumerable.Range(0, 8).Select(_ => Guid.NewGuid()).ToArray();
    Guid[] accounts = [owner, member, laterMember, .. extraFriends];
    var root = new Dictionary<string, object?>();
    foreach (var id in accounts)
        root[$"accounts/{id:N}"] = new FirebaseAccountRecord(id, "", "", id.ToString("N"), "", 1);
    root[$"accounts/{laterMember:N}"] = new FirebaseAccountRecord(laterMember, "private@example.test", "", "Yeni üye", "test-hash", 1,
        AvatarId: "hero-star", About: "Merhaba");
    foreach (var friend in accounts.Where(id => id != owner))
    {
        root[$"friendships/{owner:N}/{friend:N}"] = true;
        root[$"friendships/{friend:N}/{owner:N}"] = true;
    }
    root[$"wallets/{owner:N}"] = new FirebaseWalletRecord { Balance = 20 };
    await db.PatchRootAsync(root);
    await settings.SetTariffAsync(SocialFeatureSettings.GroupMessages, new(5, 60));
    Check((await settings.GetAsync())[SocialFeatureSettings.GroupMessages] &&
          (await settings.GetTariffsAsync())[SocialFeatureSettings.GroupMessages] == new SocialTariff(5, 60),
        "group messaging has its own enabled setting and configurable tariff");
    var groupId = Guid.NewGuid();
    As(controller, owner);
    var created = await controller.Create(new(groupId, "Friends", [member]), default);
    Check(created is OkObjectResult, "registered account creates a group with an existing friend");
    Check(await controller.Create(new(Guid.NewGuid(), "Empty", []), default) is BadRequestObjectResult,
        "group creation requires at least one invited friend");
    var firstOperation = Guid.NewGuid();
    var firstMessage = new SendGroupMessageRequest("hello group", firstOperation, 5, 60, false);
    Check(await controller.Send(groupId, firstMessage, default) is ConflictObjectResult &&
          await groupWallet.GetBalanceAsync(owner) == 20,
        "group tariff must be confirmed before shared access begins");
    var confirmed = firstMessage with { ConfirmStart = true };
    Check(await controller.Send(groupId, confirmed, default) is OkObjectResult &&
          await controller.Send(groupId, confirmed, default) is OkObjectResult &&
          await groupWallet.GetBalanceAsync(owner) == 15,
        "the group starter pays once and retries do not duplicate the debit or message");
    Check(await controller.React(groupId, firstOperation, new("♥️"), default) is OkObjectResult &&
          await controller.React(groupId, firstOperation, new("not an emoji"), default) is BadRequestObjectResult,
        "group members can react using only the allowed emoji");
    As(controller, member);
    Check(await controller.React(groupId, firstOperation, new("😄"), default) is OkObjectResult,
        "another group member can add a reaction");
    var groupReactions = ((GroupMessagePage)((OkObjectResult)await controller.GetMessages(groupId, null, default)).Value!)
        .Messages.Single().Reactions!;
    Check(groupReactions[owner.ToString("N")] == "♥️" && groupReactions[member.ToString("N")] == "😄",
        "group reactions persist for each participant");
    var memberAccess = JsonSerializer.SerializeToElement(((OkObjectResult)await controller.Access(groupId, default)).Value);
    Check(memberAccess.GetProperty(nameof(GroupMessageAccess.Active)).GetBoolean(),
        "one payer's active session gives the whole group message access");
    As(controller, owner);
    var beforeMemberEvents = hub.GroupEvents.Count;
    Check(await controller.AddMember(groupId, new(laterMember), default) is OkObjectResult,
        "only the group owner can add a registered friend");
    As(controller, laterMember);
    var updatedGroups = (GroupMessageSummary[])((OkObjectResult)await controller.List(default)).Value!;
    var memberProfile = updatedGroups.Single(group => group.Id == groupId).Members.Single(profile => profile.Id == laterMember);
    Check(memberProfile is { DisplayName: "Yeni üye", AvatarId: "hero-star", About: "Merhaba" } &&
          hub.GroupEvents.Skip(beforeMemberEvents).Count(item => item.Method == "groupMembershipChanged" &&
              new[] { owner, member, laterMember }.Select(RoomHub.AccountGroup).Contains(item.Group)) == 3,
        "all current group members receive membership changes and see member profiles");
    As(controller, member);
    updatedGroups = (GroupMessageSummary[])((OkObjectResult)await controller.List(default)).Value!;
    Check(updatedGroups.Single(group => group.Id == groupId).Members.Any(profile => profile.Id == laterMember && profile.DisplayName == "Yeni üye"),
        "group members see names and avatars of participants who are not their friends");
    var groupFriends = new FriendsController(db, new RoomPresence(), hub, settings,
        new SocialOperations(db, groupWallet, hub, settings), privateCalls, new ModerationService(db, config));
    As(groupFriends, member);
    ((ClaimsIdentity)groupFriends.User.Identity!).AddClaim(new Claim("username_unique", "true"));
    Check(await groupFriends.GetTargetTariffs(laterMember, null, groupId) is OkObjectResult &&
          await groupFriends.Add(new(TargetAccountId: laterMember, GroupId: groupId)) is AcceptedResult,
        "group members can request friendship without sharing a voice room");
    As(groupFriends, extraFriends[7]);
    ((ClaimsIdentity)groupFriends.User.Identity!).AddClaim(new Claim("username_unique", "true"));
    Check(await groupFriends.GetTargetTariffs(laterMember, null, groupId) is ForbidResult &&
          await groupFriends.Add(new(TargetAccountId: laterMember, GroupId: groupId)) is ForbidResult,
        "nonmembers cannot use a group to view tariffs or send friend requests");
    As(controller, laterMember);
    var lateHistory = (GroupMessagePage)((OkObjectResult)await controller.GetMessages(groupId, null, default)).Value!;
    Check(lateHistory.Messages.Count == 0 &&
          await controller.React(groupId, firstOperation, new("♥️"), default) is NotFoundObjectResult,
        "members added later cannot see or react to messages from before joining");
    As(controller, member);
    var secondOperation = Guid.NewGuid();
    Check(await controller.Send(groupId, new("shared session", secondOperation, 5, 60), default) is OkObjectResult &&
          await groupWallet.GetBalanceAsync(owner) == 15,
        "another member can message during the shared paid session without paying again");
    As(controller, laterMember);
    lateHistory = (GroupMessagePage)((OkObjectResult)await controller.GetMessages(groupId, null, default)).Value!;
    Check(lateHistory.Messages.Count == 1 && lateHistory.Messages[0].Text == "shared session",
        "new group members can read messages sent after they joined");
    As(controller, owner);
    foreach (var id in extraFriends.Take(7))
        Check(await controller.AddMember(groupId, new(id), default) is OkObjectResult,
            "group owner can add friends up to the ten-person limit");
    Check(await controller.AddMember(groupId, new(extraFriends[7]), default) is ConflictObjectResult,
        "group membership is capped at ten");
    As(controller, member);
    Check(await controller.RemoveMember(groupId, laterMember, default) is ForbidResult,
        "non-owners cannot remove group members");
    As(controller, owner);
    var beforeRemovalEvents = hub.GroupEvents.Count;
    Check(await controller.RemoveMember(groupId, laterMember, default) is NoContentResult &&
          hub.GroupEvents.Skip(beforeRemovalEvents).Any(item => item == (RoomHub.AccountGroup(laterMember), "groupMembershipChanged")) &&
          hub.GroupEvents.Skip(beforeRemovalEvents).Any(item => item == (RoomHub.AccountGroup(member), "groupMembershipChanged")),
        "removal notifies both the removed member and remaining members");
    As(groupFriends, laterMember);
    ((ClaimsIdentity)groupFriends.User.Identity!).AddClaim(new Claim("username_unique", "true"));
    Check(await groupFriends.GetTargetTariffs(member, null, groupId) is ForbidResult &&
          await groupFriends.Add(new(TargetAccountId: member, GroupId: groupId)) is ForbidResult,
        "removed members cannot use the former group to send friend requests");
    Check(await controller.TransferOwner(groupId, new(member), default) is NoContentResult &&
          await controller.Leave(groupId, default) is NoContentResult,
        "owner transfers group ownership before leaving");
    As(controller, member);
    var formerOwnerResult = await controller.TransferOwner(groupId, new(owner), default);
    Check(formerOwnerResult is BadRequestObjectResult,
        $"former owners cannot reclaim group ownership after leaving ({formerOwnerResult.GetType().Name})");
    await settings.SetAsync(SocialFeatureSettings.GroupMessages, false);
    Check(await controller.Create(new(Guid.NewGuid(), "Closed", [laterMember]), default) is ConflictObjectResult &&
          await controller.Send(groupId, new("closed", Guid.NewGuid(), 5, 60), default) is ConflictObjectResult,
        "administrators can disable new group creation and messages");
    Check(await controller.GetMessages(groupId, null, default) is OkObjectResult,
        "disabling group messaging preserves access to existing history");
}
var reportTestDatabase = new FirebaseRealtimeDatabase(new HttpClient(new FakeFirebase()),
    GoogleCredential.FromAccessToken("test"), config);
using var pushServices = new ServiceCollection().AddHttpClient().BuildServiceProvider();
var testPushQueue = new WebPushQueue(pushServices.GetRequiredService<IServiceScopeFactory>(),
    pushServices.GetRequiredService<IHttpClientFactory>(), config, NullLogger<WebPushQueue>.Instance);
var reportModeration = new ModerationService(reportTestDatabase, config);
var reportDailyLoginNotifications = new AdminDailyLoginNotifications(reportTestDatabase, reportModeration,
    testPushQueue, NullLogger<AdminDailyLoginNotifications>.Instance);
var loginAlertAccount = Guid.NewGuid();
await reportDailyLoginNotifications.RecordFirstLoginAsync(loginAlertAccount, "İlk giriş", default);
await reportDailyLoginNotifications.RecordFirstLoginAsync(loginAlertAccount, "İlk giriş", default);
var loginAlertPage = await reportDailyLoginNotifications.GetCurrentAsync(admin, default);
Check(loginAlertPage.UnreadCount == 1 && loginAlertPage.Notifications is [{ AccountId: var firstLoginAccount }] &&
      firstLoginAccount == loginAlertAccount,
    "daily first-login alerts are deduplicated per account within the current noon-to-noon window");
Check(AdminDailyLoginNotifications.WindowKey(new DateTimeOffset(2026, 12, 29, 8, 59, 0, TimeSpan.Zero)) == "2026122812" &&
      AdminDailyLoginNotifications.WindowKey(new DateTimeOffset(2026, 12, 29, 9, 0, 0, TimeSpan.Zero)) == "2026122912",
    "first-login notification windows switch at exactly noon in Turkey");
await reportDailyLoginNotifications.MarkCurrentSeenAsync(admin, default);
Check((await reportDailyLoginNotifications.GetCurrentAsync(admin, default)).UnreadCount == 0,
    "opening the member section clears the unread first-login count");
var newMemberAccount = Guid.NewGuid();
await reportDailyLoginNotifications.RecordNewMemberAsync(newMemberAccount, "Yeni üye", default);
await reportDailyLoginNotifications.RecordNewMemberAsync(newMemberAccount, "Yeni üye", default);
var newMemberNotifications = await reportDailyLoginNotifications.GetUnseenNewMembersAsync(default);
Check(newMemberNotifications.UnreadCount == 1 &&
      newMemberNotifications.Notifications is [{ AccountId: var notifiedMember }] &&
      notifiedMember == newMemberAccount,
    "new-member notifications are deduplicated and remain separate from daily first-login alerts");
await reportDailyLoginNotifications.MarkNewMembersSeenAsync([newMemberAccount], default);
Check((await reportDailyLoginNotifications.GetUnseenNewMembersAsync(default)).UnreadCount == 0,
    "viewing new-member notifications clears only the selected unseen member");
var analyticsRoomId = Guid.NewGuid();
var activityAuditForFilters = new ActivityAuditService(reportTestDatabase, NullLogger<ActivityAuditService>.Instance);
var roomAnalyticsPresence = new RoomPresence();
var roomAnalyticsService = new RoomUsageAnalyticsService(reportTestDatabase, roomAnalyticsPresence,
    NullLogger<RoomUsageAnalyticsService>.Instance);
var occupancyRoom = roomAnalyticsPresence.GetOrCreate(Guid.NewGuid(), true, false, null, false);
occupancyRoom.Members["occupant-one"] = new LiveMember("occupant-one", "Oyuncu bir", false, false, false);
occupancyRoom.Members["occupant-two"] = new LiveMember("occupant-two", "Oyuncu iki", false, false, false);
await roomAnalyticsService.RecordSnapshotAsync(default);
var occupancyMetrics = await roomAnalyticsService.GetDailyOccupancyAsync(
    DateOnly.FromDateTime(DateTime.UtcNow), DateOnly.FromDateTime(DateTime.UtcNow), default);
Check(occupancyMetrics[DateTime.UtcNow.ToString("yyyy-MM-dd")].PeakOccupants == 2 &&
      occupancyMetrics[DateTime.UtcNow.ToString("yyyy-MM-dd")].PeakRooms == 1,
    "room occupancy analytics sample current active rooms and aggregate daily peaks");
var puzzlePeriod = DailyTaskRules.PeriodKey(DateTimeOffset.UtcNow);
var puzzleAccount = Guid.NewGuid();
var ongoingPuzzleAccount = Guid.NewGuid();
var puzzleAttemptStartedAt = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
await reportTestDatabase.PatchRootAsync(new Dictionary<string, object?>
{
    [$"{DailyGameService.AttemptsPath(puzzlePeriod, "zip")}/{puzzleAccount:N}"] =
        new DailyGameAttempt(puzzleAccount, "Bulmaca oyuncusu", puzzleAttemptStartedAt,
            puzzleAttemptStartedAt + 1_000, 1_000),
    [$"{DailyGameService.AttemptsPath(puzzlePeriod, "zip")}/{ongoingPuzzleAccount:N}"] =
        new DailyGameAttempt(ongoingPuzzleAccount, "Devam eden", puzzleAttemptStartedAt)
}, default);
var puzzleMetrics = await roomAnalyticsService.GetDailyPuzzleMetricsAsync(
    DateOnly.FromDateTime(DateTime.UtcNow), DateOnly.FromDateTime(DateTime.UtcNow), default);
Check(puzzleMetrics["zip"].Attempts >= 2 && puzzleMetrics["zip"].Completions >= 1 &&
      puzzleMetrics["zip"].UniquePlayers >= 2,
    "daily puzzle analytics include attempts, completions and distinct players");
var filterAuditAccount = Guid.NewGuid();
await activityAuditForFilters.RecordAsync(filterAuditAccount, "Filtre üyesi", analyticsRoomId, "Analiz odası",
    "ui", "room.button", "observed");
await activityAuditForFilters.RecordAsync(filterAuditAccount, "Filtre üyesi", analyticsRoomId, "Analiz odası",
    "hub", "RoomHub.StartPrivateTeamGame", "success");
await activityAuditForFilters.RecordAsync(filterAuditAccount, "Filtre üyesi", analyticsRoomId, "Analiz odası",
    "hub", "RoomHub.JoinRoom", "success");
await activityAuditForFilters.RecordAsync(filterAuditAccount, "Filtre üyesi", analyticsRoomId, "Analiz odası",
    "http", "POST Rooms.Join", "success", 201);
var filteredActivity = await activityAuditForFilters.QueryAsync(DateOnly.FromDateTime(DateTime.UtcNow),
    filterAuditAccount, analyticsRoomId, false, null, default, "ui", "button");
Check(filteredActivity.Entries is [{ Source: "ui", Action: "room.button" }],
    "activity audit filters by source and action while preserving account and room scopes");
Check(ActivityAuditDescriptions.Describe("ui", "room.open-games") == "Oda: Oyunlar düğmesine basıldı" &&
      ActivityAuditDescriptions.Describe("ui", "lobby.nav-rooms") == "Odalar bölümüne girdi" &&
      ActivityAuditDescriptions.Describe("ui", "lobby.nav-games") == "Günlük oyunlar bölümüne girdi" &&
      ActivityAuditDescriptions.Describe("ui", "lobby.nav-tasks") == "Günlük görevler bölümüne girdi" &&
      ActivityAuditDescriptions.Describe("ui", "lobby.nav-messages") == "Mesajlar bölümüne girdi" &&
      ActivityAuditDescriptions.Describe("ui", "lobby.profile-gold-history") == "Altın geçmişine baktı" &&
      ActivityAuditDescriptions.Describe("ui", "lobby.screen") == "Ana sayfayı açtı" &&
      ActivityAuditDescriptions.Describe("ui", "room.mic-on") == "Mikrofonunu açtı" &&
      ActivityAuditDescriptions.Describe("hub", "RoomHub.TakeSeat") == "Mikrofon koltuğuna oturdu" &&
      ActivityAuditDescriptions.Describe("http", "POST Auth.Login") == "Hesaba giriş isteği" &&
      ActivityAuditDescriptions.Describe("http", "POST Unknown.Action") == "Sunucu isteği (işlem türü belirtilmemiş)" &&
      ActivityAuditDescriptions.Describe("ui", "admin.section-service-requests").Contains("Servis istekleri") &&
      ActivityAuditDescriptions.Describe("ui", "room.private text") == "Oda: Arayüz hareketi",
    "activity descriptions are understandable without exposing arbitrary UI text");
var paginationNow = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
var activityRows = Enumerable.Range(0, 360).Select(index =>
{
    var key = $"{paginationNow - 1000 + index:D13}-{index:x32}";
    return new ActivityAuditEntry(key, paginationNow - 1000 + index, null, null, null, null,
        index % 2 == 0 ? "ui" : "hub", "room.open-games", "observed", null);
}).ToDictionary(entry => entry.Id, entry => entry);
var pagedActivityDb = new FirebaseRealtimeDatabase(new HttpClient(new PagedFirebase<ActivityAuditEntry>(activityRows)),
    GoogleCredential.FromAccessToken("test"), config);
var pagedActivity = new ActivityAuditService(pagedActivityDb, NullLogger<ActivityAuditService>.Instance);
var auditFirst = await pagedActivity.QueryAsync(DateOnly.FromDateTime(DateTime.UtcNow), null, null, false, null, default, "ui", "Oyunlar");
var auditSecond = await pagedActivity.QueryAsync(DateOnly.FromDateTime(DateTime.UtcNow), null, null, false, auditFirst.NextCursor, default, "ui", "Oyunlar");
Check(auditFirst.Entries.Length == 100 && auditFirst.NextCursor is not null && auditSecond.Entries.Length == 80 &&
      auditSecond.NextCursor is null && auditFirst.Entries.Concat(auditSecond.Entries).Select(entry => entry.Id).Distinct().Count() == 180 &&
      auditFirst.Entries.Zip(auditFirst.Entries.Skip(1)).All(pair => string.CompareOrdinal(pair.First.Id, pair.Second.Id) > 0),
    "filtered activity pages include every matching entry newest first without duplicates");
var hiddenAuditActor = Guid.NewGuid();
var mixedActivityRows = activityRows.ToDictionary(item => item.Key, item =>
    item.Value with { AccountId = int.Parse(item.Key[^2..], NumberStyles.HexNumber) % 2 == 0 ? hiddenAuditActor : null });
var mixedActivityDb = new FirebaseRealtimeDatabase(new HttpClient(new PagedFirebase<ActivityAuditEntry>(mixedActivityRows)),
    GoogleCredential.FromAccessToken("test"), config);
var mixedActivity = new ActivityAuditService(mixedActivityDb, NullLogger<ActivityAuditService>.Instance);
var mixedFirst = await mixedActivity.QueryAsync(DateOnly.FromDateTime(DateTime.UtcNow), null, null, false, null, default,
    excludedAccounts: new HashSet<Guid> { hiddenAuditActor });
var mixedSecond = await mixedActivity.QueryAsync(DateOnly.FromDateTime(DateTime.UtcNow), null, null, false, mixedFirst.NextCursor, default,
    excludedAccounts: new HashSet<Guid> { hiddenAuditActor });
Check(mixedFirst.Entries.Length == 100 && mixedSecond.Entries.Length == 80 && mixedSecond.NextCursor is null &&
      mixedFirst.Entries.Concat(mixedSecond.Entries).All(entry => entry.AccountId != hiddenAuditActor),
    "protected actors are excluded before activity pagination");
var dailyActivityDate = DateOnly.FromDateTime(DateTime.UtcNow);
var dailyActivityStart = new DateTimeOffset(dailyActivityDate.ToDateTime(TimeOnly.MinValue, DateTimeKind.Utc))
    .ToUnixTimeMilliseconds();
var dailyActiveAccount = Guid.NewGuid();
var oldestActivityAccount = Guid.NewGuid();
var dailyInactiveAccount = Guid.NewGuid();
var dailyGuestAccount = Guid.NewGuid();
var dailyBotAccount = Guid.NewGuid();
var dailyFutureAccount = Guid.NewGuid();
var dailyActivityAccounts = new Dictionary<string, FirebaseAccountRecord>
{
    [dailyActiveAccount.ToString("N")] = new(dailyActiveAccount, "", "", "Etkin", "", 0),
    [oldestActivityAccount.ToString("N")] = new(oldestActivityAccount, "", "", "Eski etkin", "", 0),
    [dailyInactiveAccount.ToString("N")] = new(dailyInactiveAccount, "", "", "Pasif", "", 0),
    [dailyGuestAccount.ToString("N")] = new(dailyGuestAccount, "", "", "Misafir", "", 0, IsGuest: true),
    [dailyBotAccount.ToString("N")] = new(dailyBotAccount, "", "", "Bot", "", 0, IsBot: true),
    [dailyFutureAccount.ToString("N")] = new(dailyFutureAccount, "", "", "Gelecek hesap", "", dailyActivityStart + 86_400_000)
};
var dailyActivityRows = Enumerable.Range(0, 1_205).Select(index =>
{
    var timestamp = dailyActivityStart + 10_000 + index;
    var key = $"{timestamp:D13}-{index:x32}";
    var accountId = index == 0 ? oldestActivityAccount : dailyActiveAccount;
    return new ActivityAuditEntry(key, timestamp, accountId, null, null, null, "ui", "lobby.screen", "observed", null);
}).ToDictionary(entry => entry.Id, entry => entry);
var dailyActivityDb = new FirebaseRealtimeDatabase(
    new HttpClient(new PagedFirebase<ActivityAuditEntry>(dailyActivityRows, dailyActivityAccounts)),
    GoogleCredential.FromAccessToken("test"), config);
var dailyActivityReport = await new ActivityAuditService(dailyActivityDb, NullLogger<ActivityAuditService>.Instance)
    .GetDailyActivityAsync(dailyActivityDate, default);
Check(dailyActivityReport.ActiveUsers.Length == 2 &&
      dailyActivityReport.ActiveUsers.Single(user => user.AccountId == dailyActiveAccount).LastActiveAt ==
          dailyActivityStart + 11_204 &&
      dailyActivityReport.ActiveUsers.Single(user => user.AccountId == oldestActivityAccount).LastActiveAt ==
          dailyActivityStart + 10_000 &&
      dailyActivityReport.InactiveUsers.Select(user => user.AccountId).ToHashSet()
          .SetEquals([dailyInactiveAccount, dailyGuestAccount]) &&
      dailyActivityReport.InactiveUsers.Single(user => user.AccountId == dailyGuestAccount).IsGuest,
    "daily activity scans beyond 1,001 events, keeps each user's last event, and excludes bots and future accounts");
var serviceRows = Enumerable.Range(0, 360).Select(index =>
{
    var key = $"{paginationNow - 1000 + index:D13}-{index:x32}";
    return new ServiceRequestEntry(key, paginationNow - 1000 + index, index % 2 == 0 ? "outbound" : "inbound",
        index % 2 == 0 ? "Firebase" : "Uygulama sunucusu", "GET", "success", 200, null, 1, null, null, null);
}).ToDictionary(entry => entry.Id, entry => entry);
var pagedServiceDb = new FirebaseRealtimeDatabase(new HttpClient(new PagedFirebase<ServiceRequestEntry>(serviceRows)),
    GoogleCredential.FromAccessToken("test"), config);
var serviceLog = new ServiceRequestLog(NullLogger<ServiceRequestLog>.Instance);
var serviceStore = new ServiceRequestStore(pagedServiceDb, serviceLog);
var serviceFirst = await serviceStore.QueryAsync(DateOnly.FromDateTime(DateTime.UtcNow), false, null, default, "outbound", "Firebase", true);
var serviceSecond = await serviceStore.QueryAsync(DateOnly.FromDateTime(DateTime.UtcNow), false, serviceFirst.NextCursor, default, "outbound", "Firebase", true);
Check(serviceFirst.Entries.Length == 100 && serviceFirst.NextCursor is not null && serviceSecond.Entries.Length == 80 &&
      serviceSecond.NextCursor is null && serviceFirst.Entries.Concat(serviceSecond.Entries).Select(entry => entry.Id).Distinct().Count() == 180 &&
      serviceFirst.Entries.Zip(serviceFirst.Entries.Skip(1)).All(pair => string.CompareOrdinal(pair.First.Id, pair.Second.Id) > 0),
    "filtered service pages include every matching entry newest first without duplicates");
var serviceController = new AdminServiceRequestsController(serviceStore, new ModerationService(reportTestDatabase, config));
As(serviceController, Guid.NewGuid());
Check(await serviceController.Get(DateTime.UtcNow.ToString("yyyy-MM-dd"), false, null, default) is ForbidResult,
    "service request logs require primary administrator access");
As(serviceController, admin);
Check(await serviceController.Get(DateTime.UtcNow.ToString("yyyy-MM-dd"), true, null, default, successOnly: true) is BadRequestObjectResult &&
      await serviceController.Get(DateTime.UtcNow.ToString("yyyy-MM-dd"), false, null, default, "invalid") is BadRequestObjectResult,
    "service request filters reject conflicting outcomes and unknown directions");
var suppressionLog = new ServiceRequestLog(NullLogger<ServiceRequestLog>.Instance);
var trackingHandler = new ServiceRequestHandler(suppressionLog, new HttpContextAccessor(), "Firebase") { InnerHandler = new FakeFirebase() };
var trackingDb = new FirebaseRealtimeDatabase(new HttpClient(trackingHandler), GoogleCredential.FromAccessToken("test"), config);
await trackingDb.PatchRootAsync(new Dictionary<string, object?> { ["serviceRequestLog/20250101/all/test"] = "test" });
await trackingDb.GetAsync<object>("serviceRequestLog/20250101/all/test");
Check(!suppressionLog.Reader.TryRead(out _), "service request persistence and reads do not recursively log themselves");
await trackingDb.GetAsync<object>("accounts/test");
Check(suppressionLog.Reader.TryRead(out var normalFirebaseRequest) && normalFirebaseRequest.Service == "Firebase",
    "ordinary Firebase requests remain observable");
suppressionLog.Add("inbound", "Uygulama sunucusu", "GET Auth.Me", 302, null, 2);
Check(suppressionLog.Reader.TryRead(out var redirectRequest) && redirectRequest.Outcome == "redirect",
    "redirects are distinguished from successful and failed service responses");
var saturatedLog = new ServiceRequestLog(NullLogger<ServiceRequestLog>.Instance);
for (var index = 0; index < 4097; index++) saturatedLog.Add("outbound", "Firebase", "GET", 200, null, 0);
Check(saturatedLog.Dropped == 1, "service request queue overflow is counted");
var sparseRows = Enumerable.Range(0, 5200).Select(index =>
{
    var key = $"{paginationNow - 6000 + index:D13}-{index:x32}";
    return new ServiceRequestEntry(key, paginationNow - 6000 + index, "inbound", "Uygulama sunucusu",
        "GET", "success", 200, null, 1, null, null, null);
}).ToDictionary(entry => entry.Id, entry => entry);
var sparseDb = new FirebaseRealtimeDatabase(new HttpClient(new PagedFirebase<ServiceRequestEntry>(sparseRows)),
    GoogleCredential.FromAccessToken("test"), config);
var sparsePage = await new ServiceRequestStore(sparseDb, serviceLog).QueryAsync(
    DateOnly.FromDateTime(DateTime.UtcNow), false, null, default, "outbound");
Check(sparsePage.Entries.Length == 0 && sparsePage.NextCursor is not null,
    "sparse service filters bound each scan and allow continuing to older records");
var roomUsageForFilters = await activityAuditForFilters.GetRoomUsageAsync(
    DateOnly.FromDateTime(DateTime.UtcNow), DateOnly.FromDateTime(DateTime.UtcNow), default);
Check(roomUsageForFilters[DateTime.UtcNow.ToString("yyyy-MM-dd")].Joins == 1 &&
      roomUsageForFilters[DateTime.UtcNow.ToString("yyyy-MM-dd")].UniqueUsers == 1,
    "daily room analytics count successful entries and distinct accounts");
var gameAnalytics = new GameAnalyticsService(reportTestDatabase, NullLogger<GameAnalyticsService>.Instance);
var pistiTestDatabase = new FirebaseRealtimeDatabase(new HttpClient(new FakeFirebase()),
    GoogleCredential.FromAccessToken("test"), config);
var pistiTestAnalytics = new GameAnalyticsService(pistiTestDatabase, NullLogger<GameAnalyticsService>.Instance);
var directPairPistiRoom = presence.GetOrCreate(Guid.NewGuid(), false, false, null, true, 2, false);
directPairPistiRoom.ActiveGame = "pisti";
var directPairPistiIds = new[] { Guid.NewGuid(), Guid.NewGuid() };
directPairPistiRoom.Members["direct-pisti-one"] =
    new LiveMember("direct-pisti-one", "Pişti Bir", false, false, true, directPairPistiIds[0]);
directPairPistiRoom.Members["direct-pisti-two"] =
    new LiveMember("direct-pisti-two", "Pişti İki", false, false, false, directPairPistiIds[1]);
presence.Track("direct-pisti-one", directPairPistiRoom.Id);
presence.Track("direct-pisti-two", directPairPistiRoom.Id);
var directPairPistiHubs = directPairPistiIds.Select((_, index) => new RoomHub(rooms, presence, usage, wallet,
    moderation, games, tabooCards, avatars, privateCalls, socialFeatures, activityPayments, okey101Settings,
    okey101Matchmaking, durationPolicy)
{
    Context = new TestContext(index == 0 ? "direct-pisti-one" : "direct-pisti-two"),
    Clients = new TestCallerClients(hub.Proxy),
}).ToArray();
await directPairPistiHubs[0].SetPrivateTeamGamePairConsent("pisti", true);
await directPairPistiHubs[1].StartPrivateTeamGame();
Check(((PistiMatchView)directPairPistiRoom.TeamGame!.Snapshot(directPairPistiIds[1]).State).Players.Length == 2 &&
      okey101Matchmaking.GetTeamGamePairQueue(directPairPistiRoom.Id, "pisti") is null,
    "one-to-one Pişti offers direct play and clears a pending pair-match queue when chosen");
var pistiCountdownPresence = new RoomPresence();
var pistiCountdownHub = new TestHubContext();
var pistiCountdownService = new PistiStartCountdownService(pistiCountdownPresence, pistiCountdownHub,
    pistiTestAnalytics, NullLogger<PistiStartCountdownService>.Instance);
var threePlayerPistiRoomId = Guid.NewGuid();
var threePlayerPistiRoom = pistiCountdownPresence.GetOrCreate(threePlayerPistiRoomId, true, false, admin, false, 4, true);
threePlayerPistiRoom.ActiveGame = "pisti";
var threePlayerPistiIds = Enumerable.Range(0, 3).Select(_ => Guid.NewGuid()).ToArray();
for (var index = 0; index < threePlayerPistiIds.Length; index++)
{
    var connectionId = $"countdown-pisti-{index}";
    threePlayerPistiRoom.Members[connectionId] = new LiveMember(connectionId, $"Pişti {index}", false, false,
        false, threePlayerPistiIds[index], SeatIndex: index);
    pistiCountdownPresence.Track(connectionId, threePlayerPistiRoomId);
}
threePlayerPistiRoom.PublicGameParticipants.AddRange(threePlayerPistiIds);
threePlayerPistiRoom.PistiStartAt = LiveRoom.Now() - 1;
await pistiCountdownService.ProcessRoomAsync(threePlayerPistiRoom);
var threePlayerPistiSnapshot = (PistiMatchView)threePlayerPistiRoom.TeamGame!.Snapshot(threePlayerPistiIds[0]).State;
Check(threePlayerPistiSnapshot.Players.Length == 3 && threePlayerPistiSnapshot.PlayerScores is { Length: 3 } &&
      threePlayerPistiSnapshot.PlayerCaptured is { Length: 3 } &&
      pistiCountdownHub.Proxy.Arguments.Any(item => item.Method == "teamGameChanged"),
    "three-player pişti starts after its countdown with individual scores and broadcasts");
var scoredThreePlayerPisti = new TeamPistiMatch(threePlayerPistiIds, _ => 0);
while (scoredThreePlayerPisti.Snapshot(threePlayerPistiIds[0]).Phase != "finished")
{
    var turn = scoredThreePlayerPisti.Snapshot(threePlayerPistiIds[0]);
    var currentPlayer = turn.Turn;
    var hand = scoredThreePlayerPisti.Snapshot(currentPlayer).Hand;
    scoredThreePlayerPisti.Play(currentPlayer, hand[0].Id);
}
var completedThreePlayerPisti = scoredThreePlayerPisti.Snapshot(threePlayerPistiIds[0]);
Check(completedThreePlayerPisti.PlayerCaptured?.Sum() == 52 &&
      completedThreePlayerPisti.PlayerScores?.Length == 3,
    "three-player pişti awards captured cards and points individually through game completion");
var insufficientPistiRoom = pistiCountdownPresence.GetOrCreate(Guid.NewGuid(), true, false, admin, false, 4, true);
insufficientPistiRoom.ActiveGame = "pisti";
insufficientPistiRoom.PistiStartAt = LiveRoom.Now() - 1;
await pistiCountdownService.ProcessRoomAsync(insufficientPistiRoom);
Check(insufficientPistiRoom.PistiStartAt is null && insufficientPistiRoom.TeamGame is null,
    "pişti countdown cancels when fewer than two eligible players remain");
var timeoutPresence = new RoomPresence();
var timeoutRoom = timeoutPresence.GetOrCreate(Guid.NewGuid(), false, false, admin, false);
timeoutRoom.ActiveGame = "memory-match";
timeoutRoom.MemoryMatch = MemoryMatch.Restore(new MemoryMatchCheckpoint(
    [admin, other], timeoutCards, new bool[16], [0, 0], [], 0,
    DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() + 90_000, false,
    DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() - 1));
var timeoutHub = new TestHubContext();
var timeoutWorker = new MemoryMatchTimeoutService(timeoutPresence, new Okey101MatchmakingService(), timeoutHub,
    reportTestDatabase, gameAnalytics, NullLogger<MemoryMatchTimeoutService>.Instance);
await timeoutWorker.StartAsync(default);
var timeoutWait = System.Diagnostics.Stopwatch.StartNew();
while (timeoutWait.Elapsed < TimeSpan.FromSeconds(5))
{
    await Task.Delay(100);
    lock (timeoutRoom.Sync)
    {
        var state = timeoutRoom.MemoryMatch!.Snapshot();
        if (!state.Waiting && (state.Turn == 1 || state.Scores[0] == 1) &&
            timeoutHub.Proxy.Arguments.Any(item => item.Method == "memoryMatchChanged")) break;
    }
}
await timeoutWorker.StopAsync(default);
Check(timeoutRoom.MemoryMatch.Snapshot() is { Waiting: false } timeoutResult &&
      (timeoutResult.Turn == 1 || timeoutResult.Scores[0] == 1) &&
      timeoutHub.Proxy.Arguments.Any(item => item.Method == "memoryMatchChanged"),
    "memory timeout worker advances and broadcasts without player interaction");
var timeoutPairPresence = new RoomPresence();
var timeoutPairMatchmaking = new Okey101MatchmakingService();
var timeoutPairRoomOne = timeoutPairPresence.GetOrCreate(Guid.NewGuid(), false, false, admin, true);
var timeoutPairRoomTwo = timeoutPairPresence.GetOrCreate(Guid.NewGuid(), false, false, other, true);
var timeoutPairPlayerOne = new RoomPairGamePlayer(admin, "Bir", null);
var timeoutPairPlayerTwo = new RoomPairGamePlayer(other, "İki", null);
timeoutPairMatchmaking.RegisterConnection(admin, "timeout-pair-one", timeoutPairRoomOne.Id);
timeoutPairMatchmaking.RegisterConnection(other, "timeout-pair-two", timeoutPairRoomTwo.Id);
timeoutPairMatchmaking.JoinRoomPairGameQueue(timeoutPairRoomOne.Id, "memory-match", timeoutPairPlayerOne, [timeoutPairPlayerOne]);
var timeoutPairTable = timeoutPairMatchmaking.JoinRoomPairGameQueue(timeoutPairRoomTwo.Id, "memory-match",
    timeoutPairPlayerTwo, [timeoutPairPlayerTwo])!;
timeoutPairMatchmaking.SetRoomPairGameReady(admin, timeoutPairRoomOne.Id, "memory-match", true);
timeoutPairMatchmaking.SetRoomPairGameReady(other, timeoutPairRoomTwo.Id, "memory-match", true);
timeoutPairTable.SetCountdown(1);
timeoutPairTable.StartGame();
var timeoutPairGame = MemoryMatch.Restore(new MemoryMatchCheckpoint(
    [admin, other], timeoutCards, Enumerable.Range(0, 16).Select(index => index >= 2).ToArray(),
    [7, 0], [], 0, DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() + 90_000, false,
    DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() - 1));
typeof(RoomPairGameTable).GetProperty(nameof(RoomPairGameTable.MemoryMatch))!.SetValue(timeoutPairTable, timeoutPairGame);
timeoutPairRoomOne.ActiveGame = timeoutPairRoomTwo.ActiveGame = "memory-match";
timeoutPairRoomOne.MemoryMatch = timeoutPairRoomTwo.MemoryMatch = timeoutPairGame;
var timeoutPairHub = new TestHubContext();
var timeoutPairWorker = new MemoryMatchTimeoutService(timeoutPairPresence, timeoutPairMatchmaking, timeoutPairHub,
    reportTestDatabase, gameAnalytics, NullLogger<MemoryMatchTimeoutService>.Instance);
await timeoutPairWorker.StartAsync(default);
var timeoutPairWait = System.Diagnostics.Stopwatch.StartNew();
while (timeoutPairWait.Elapsed < TimeSpan.FromSeconds(5) &&
       !(timeoutPairTable.View().RoundNumber == 2 &&
         timeoutPairHub.GroupEvents.Count(item => item.Item2 == "pairGameTableChanged") >= 2))
    await Task.Delay(100);
await timeoutPairWorker.StopAsync(default);
Check(timeoutPairTable.View() is { RoundNumber: 2, Started: false } timeoutPairView &&
      timeoutPairView.RoundWins.SequenceEqual([1, 0]) &&
      timeoutPairHub.GroupEvents.Any(item => item == ($"room:{timeoutPairRoomOne.Id}", "memoryMatchChanged")) &&
      timeoutPairHub.GroupEvents.Any(item => item == ($"room:{timeoutPairRoomTwo.Id}", "memoryMatchChanged")),
    "memory timeout advances matched series and broadcasts to both rooms");
var analyticsPlayerOne = Guid.NewGuid();
var analyticsPlayerTwo = Guid.NewGuid();
var analyticsMatchId = Guid.NewGuid();
await gameAnalytics.RecordStartedAsync(analyticsMatchId, "team-quiz", "oyuncu-eşleşmesi", analyticsRoomId,
    "Analiz odası", false,
    [new GameAnalyticsParticipant(analyticsPlayerOne, "Analiz bir", analyticsRoomId, 0),
        new GameAnalyticsParticipant(analyticsPlayerTwo, "Analiz iki", analyticsRoomId, 1)]);
var analyticsDay = DateOnly.FromDateTime(DateTime.UtcNow);
var gameAnalyticsPage = await gameAnalytics.QueryAsync(analyticsDay, analyticsDay, "team-quiz",
    "oyuncu-eşleşmesi", analyticsPlayerOne, null, default);
Check(gameAnalyticsPage.Summary.TotalMatches == 1 && gameAnalyticsPage.Summary.UniquePlayers == 2 &&
      gameAnalyticsPage.Summary.Games is [{ Game: "team-quiz", Matches: 1, UniquePlayers: 2 }] &&
      gameAnalyticsPage.Summary.MatchTypes["oyuncu-eşleşmesi"] == 1 &&
      gameAnalyticsPage.Matches is [{ RoomName: "Analiz odası", IsPublic: false, Players.Length: 2 }] &&
      gameAnalyticsPage.Matches[0].Players.Single(player => player.AccountId == analyticsPlayerTwo).Team == 1,
    "game analytics records opponents, room type, team assignments and preference totals");
var analyticsDelegate = Guid.NewGuid();
var unconfiguredAdminName = Guid.NewGuid();
await reportTestDatabase.PatchRootAsync(new Dictionary<string, object?>
{
    [$"accounts/{admin:N}"] = new FirebaseAccountRecord(admin, "", "", "Admin", "", 0),
    [$"accounts/{analyticsDelegate:N}"] = new FirebaseAccountRecord(analyticsDelegate, "", "", "Yetkili admin", "", 0),
    [$"accounts/{unconfiguredAdminName:N}"] = new FirebaseAccountRecord(unconfiguredAdminName, "", "", "Admin", "", 0)
});
await SetAdminFixtureAsync(reportTestDatabase, analyticsDelegate, "overview");
var hiddenAnalyticsMatch = Guid.NewGuid();
var hiddenAnalyticsOpponent = Guid.NewGuid();
await gameAnalytics.RecordStartedAsync(hiddenAnalyticsMatch, "team-quiz", "oyuncu-eşleşmesi", analyticsRoomId,
    "Analiz odası", false,
    [new GameAnalyticsParticipant(analyticsDelegate, "Yönetici", analyticsRoomId, 0),
        new GameAnalyticsParticipant(hiddenAnalyticsOpponent, "Diğer oyuncu", analyticsRoomId, 1)]);
await gameAnalytics.RecordStartedAsync(Guid.NewGuid(), "taboo", "oda", analyticsRoomId, "Analiz odası", true,
    [new GameAnalyticsParticipant(admin, "Asıl yönetici", analyticsRoomId, 0),
        new GameAnalyticsParticipant(Guid.NewGuid(), "Diğer oyuncu", analyticsRoomId, 1)]);
var privacyController = new AdminAnalyticsController(reportTestDatabase,
    new ModerationService(reportTestDatabase, config), new RoomPresence(), gameAnalytics, activityAuditForFilters,
    roomAnalyticsService, reportDailyLoginNotifications);
As(privacyController, analyticsDelegate);
Check(await privacyController.DailyActivity(analyticsDay.ToString("yyyy-MM-dd"), default) is ForbidResult,
    "delegated admins cannot access the primary-admin daily activity report");
Check(await privacyController.DailyMemberLogins(default) is ForbidResult &&
      await privacyController.MarkDailyMemberLoginsSeen(default) is ForbidResult,
    "delegated admins cannot read or clear the primary-admin member-login badge");
Check(await privacyController.NewMemberNotifications(default) is ForbidResult &&
      await privacyController.MarkNewMemberNotificationsSeen([], default) is ForbidResult,
    "delegated admins cannot read or clear new-member notifications");
As(privacyController, unconfiguredAdminName);
Check(await privacyController.DailyActivity(analyticsDay.ToString("yyyy-MM-dd"), default) is ForbidResult,
    "an account named Admin without configured primary-admin access is denied the daily activity report");
Check(await privacyController.DailyMemberLogins(default) is ForbidResult,
    "an account named Admin without configured primary-admin access cannot read login notifications");
As(privacyController, analyticsDelegate);
var delegateMatches = (GameAnalyticsPage)((OkObjectResult)await privacyController.GameMatches(
    analyticsDay.ToString("yyyy-MM-dd"), analyticsDay.ToString("yyyy-MM-dd"),
    "team-quiz", "oyuncu-eşleşmesi", null, null, default)).Value!;
Check(delegateMatches.Summary.TotalMatches == 1 &&
      delegateMatches.Matches.All(match => match.Players.All(player => player.AccountId != analyticsDelegate)),
    "delegated analytics excludes protected players from matches and summaries before filtering and pagination");
var opponentMatches = (GameAnalyticsPage)((OkObjectResult)await privacyController.GameMatches(
    analyticsDay.ToString("yyyy-MM-dd"), analyticsDay.ToString("yyyy-MM-dd"),
    "team-quiz", null, hiddenAnalyticsOpponent, null, default)).Value!;
Check(opponentMatches.Summary.TotalMatches == 0 && opponentMatches.Matches.Length == 0,
    "filtering by an opponent cannot reveal a protected administrator's match");
var primaryPlayerMatches = (GameAnalyticsPage)((OkObjectResult)await privacyController.GameMatches(
    analyticsDay.ToString("yyyy-MM-dd"), analyticsDay.ToString("yyyy-MM-dd"),
    "taboo", null, admin, null, default)).Value!;
Check(primaryPlayerMatches.Summary.TotalMatches == 0 && primaryPlayerMatches.Matches.Length == 0,
    "delegated administrators cannot view the primary administrator's game matches");
As(privacyController, admin);
var dailyActivityResponse = await privacyController.DailyActivity(analyticsDay.ToString("yyyy-MM-dd"), default);
Check(dailyActivityResponse is OkObjectResult { Value: DailyActivityReport } &&
      ((DailyActivityReport)((OkObjectResult)dailyActivityResponse).Value!).InactiveUsers
          .Any(user => user.AccountId == admin),
    "the account named Admin can access their daily activity report");
Check(await privacyController.DailyActivity("not-a-date", default) is BadRequestObjectResult &&
      await privacyController.DailyActivity(DateOnly.FromDateTime(DateTime.UtcNow.AddDays(-90))
          .ToString("yyyy-MM-dd"), default) is BadRequestObjectResult,
    "daily activity rejects malformed dates and dates outside the 90-day audit retention window");
Check(await privacyController.DailyMemberLogins(default) is OkObjectResult &&
      await privacyController.MarkDailyMemberLoginsSeen(default) is NoContentResult,
    "the primary administrator can read and clear the new daily first-login badge");
var seenMember = Guid.NewGuid();
var unseenMember = Guid.NewGuid();
await reportDailyLoginNotifications.RecordNewMemberAsync(seenMember, "Görülen üye", default);
await reportDailyLoginNotifications.RecordNewMemberAsync(unseenMember, "Yeni üye", default);
Check(await privacyController.MarkNewMemberNotificationsSeen(["invalid"], default) is BadRequestObjectResult &&
      (await reportDailyLoginNotifications.GetUnseenNewMembersAsync(default)).UnreadCount == 2,
    "invalid new-member identifiers are rejected without clearing notifications");
Check(await privacyController.MarkNewMemberNotificationsSeen([seenMember.ToString()], default) is NoContentResult &&
      (await reportDailyLoginNotifications.GetUnseenNewMembersAsync(default)).Notifications is [{ AccountId: var remainingMember }] &&
      remainingMember == unseenMember,
    "standard serialized account identifiers clear only the selected new-member notifications");
var primaryMatches = (GameAnalyticsPage)((OkObjectResult)await privacyController.GameMatches(
    analyticsDay.ToString("yyyy-MM-dd"), analyticsDay.ToString("yyyy-MM-dd"),
    "team-quiz", "oyuncu-eşleşmesi", null, null, default)).Value!;
Check(primaryMatches.Matches.Any(match => match.Players.Any(player => player.AccountId == analyticsDelegate)),
    "primary administrators retain access to delegated administrator game analytics");
await gameAnalytics.CompleteAsync(analyticsMatchId, "Takım 1", "completed");
var completedMatchAnalytics = await gameAnalytics.QueryAsync(analyticsDay, analyticsDay,
    "team-quiz", "oyuncu-eşleşmesi", analyticsPlayerOne, null, default);
Check(completedMatchAnalytics.Matches is [{ EndReason: "completed", Result: "Takım 1", EndedAt: not null }],
    "game analytics retain completion time, result and end reason");
var pairMatchOne = Guid.NewGuid();
var pairMatchTwo = Guid.NewGuid();
var memoryMatch = Guid.NewGuid();
await gameAnalytics.RecordPairGameResultAsync(pairMatchOne, "backgammon",
    analyticsPlayerOne, analyticsPlayerTwo, analyticsPlayerOne);
await gameAnalytics.RecordPairGameResultAsync(pairMatchOne, "backgammon",
    analyticsPlayerOne, analyticsPlayerTwo, analyticsPlayerOne);
await gameAnalytics.RecordPairGameResultAsync(pairMatchTwo, "backgammon",
    analyticsPlayerOne, analyticsPlayerTwo, analyticsPlayerTwo);
await gameAnalytics.RecordPairGameResultAsync(memoryMatch, "memory-match",
    analyticsPlayerOne, analyticsPlayerTwo, analyticsPlayerOne);
var backgammonStats = await gameAnalytics.GetPairGameStatsAsync("backgammon", analyticsPlayerOne, default);
var opponentBackgammonStats = await gameAnalytics.GetPairGameStatsAsync("backgammon", analyticsPlayerTwo, default);
var memoryStats = await gameAnalytics.GetPairGameStatsAsync("memory-match", analyticsPlayerOne, default);
Check(backgammonStats is { Played: 2, Wins: 1, Losses: 1, WinPercentage: 50 } &&
      opponentBackgammonStats is { Played: 2, Wins: 1, Losses: 1, WinPercentage: 50 } &&
      memoryStats is { Played: 1, Wins: 1, Losses: 0, WinPercentage: 100 },
    "pair game statistics are lifetime, game-specific and idempotent");
var abandonedMatchId = Guid.NewGuid();
await gameAnalytics.RecordStartedAsync(abandonedMatchId, "pisti", "oda", analyticsRoomId,
    "Analiz odası", true,
    [new GameAnalyticsParticipant(Guid.NewGuid(), "Oyuncu A", analyticsRoomId, 0),
        new GameAnalyticsParticipant(Guid.NewGuid(), "Oyuncu B", analyticsRoomId, 1)]);
await gameAnalytics.CompleteAsync(abandonedMatchId, null, "abandoned");
var abandonedMatchAnalytics = await gameAnalytics.QueryAsync(analyticsDay, analyticsDay,
    "pisti", "oda", null, null, default);
Check(abandonedMatchAnalytics.Matches is [{ EndReason: "abandoned", Result: null, EndedAt: not null }],
    "game analytics distinguish abandoned matches from completed matches");
await gameAnalytics.RecordStartedAsync(Guid.NewGuid(), "backgammon", "oda", analyticsRoomId,
    "Analiz odası", true,
    [new GameAnalyticsParticipant(Guid.NewGuid(), "Başka oyuncu", analyticsRoomId, null),
        new GameAnalyticsParticipant(Guid.NewGuid(), "Diğer oyuncu", analyticsRoomId, null)]);
var playerFilteredAnalytics = await gameAnalytics.QueryAsync(analyticsDay, analyticsDay, null, null,
    analyticsPlayerOne, null, default);
Check(playerFilteredAnalytics.Summary.TotalMatches == 1 &&
      playerFilteredAnalytics.Summary.Games is [{ Game: "team-quiz", Matches: 1, UniquePlayers: 2 }],
    "game preference summaries honor the selected player filter");
for (var index = 0; index < 50; index++)
    await gameAnalytics.RecordStartedAsync(Guid.NewGuid(), "pisti", "oda", analyticsRoomId, "Analiz odası", true,
        [new GameAnalyticsParticipant(analyticsPlayerOne, "Analiz bir", analyticsRoomId, 0),
            new GameAnalyticsParticipant(analyticsPlayerTwo, "Analiz iki", analyticsRoomId, 1)]);
var firstAnalyticsPage = await gameAnalytics.QueryAsync(analyticsDay, analyticsDay, null, null, null, null, default);
var secondAnalyticsPage = await gameAnalytics.QueryAsync(analyticsDay, analyticsDay, null, null, null,
    firstAnalyticsPage.NextCursor, default);
Check(firstAnalyticsPage.Summary.TotalMatches == 55 && firstAnalyticsPage.Matches.Length == 50 &&
      firstAnalyticsPage.NextCursor is not null && secondAnalyticsPage.Matches.Length == 5 &&
      secondAnalyticsPage.NextCursor is null,
    "game match analytics paginate without dropping records and keep the full summary");
As(privacyController, analyticsDelegate);
var privacyFirstPage = (GameAnalyticsPage)((OkObjectResult)await privacyController.GameMatches(
    analyticsDay.ToString("yyyy-MM-dd"), analyticsDay.ToString("yyyy-MM-dd"), null, null, null, null, default)).Value!;
var privacySecondPage = (GameAnalyticsPage)((OkObjectResult)await privacyController.GameMatches(
    analyticsDay.ToString("yyyy-MM-dd"), analyticsDay.ToString("yyyy-MM-dd"), null, null, null, privacyFirstPage.NextCursor, default)).Value!;
Check(privacyFirstPage.Summary.TotalMatches == 53 && privacyFirstPage.Matches.Length == 50 &&
      privacySecondPage.Matches.Length == 3 && privacySecondPage.NextCursor is null &&
      privacyFirstPage.Matches.Concat(privacySecondPage.Matches).All(match => match.Players.All(player => player.AccountId != analyticsDelegate)),
    "protected matches stay hidden across analytics pages and summary totals");
var parkourPlayers = new[]
{
    new GameAnalyticsParticipant(Guid.NewGuid(), "Kor", analyticsRoomId, 0),
    new GameAnalyticsParticipant(Guid.NewGuid(), "Su", analyticsRoomId, 0)
};
await gameAnalytics.RecordStartedAsync(Guid.NewGuid(), "element-parkour", "oda", analyticsRoomId,
    "İkili parkur", false, parkourPlayers);
var okeyPairRoomIds = new[] { analyticsRoomId, Guid.NewGuid(), analyticsRoomId, Guid.NewGuid() };
var okeyPairPlayers = Enumerable.Range(0, 4)
    .Select(index => new GameAnalyticsParticipant(Guid.NewGuid(), $"Okey {index + 1}",
        okeyPairRoomIds[index], index / 2)).ToArray();
await gameAnalytics.RecordStartedAsync(Guid.NewGuid(), "okey101", "takım-eşleşmesi", analyticsRoomId,
    "Eşleşmeli oda", false, okeyPairPlayers);
var okeyPairAnalytics = await gameAnalytics.QueryAsync(analyticsDay, analyticsDay, "okey101",
    "takım-eşleşmesi", null, null, default);
Check(okeyPairAnalytics.Summary.TotalMatches == 1 &&
      okeyPairAnalytics.Matches[0].Players.Select(player => player.Team).SequenceEqual([0, 0, 1, 1]) &&
      (await gameAnalytics.QueryAsync(analyticsDay, analyticsDay, "element-parkour", null, null,
          null, default)).Summary.TotalMatches == 1,
    "game analytics include co-op parkour and team-matched 101 Okey");
var gameAnalyticsController = new AdminAnalyticsController(reportTestDatabase,
    new ModerationService(reportTestDatabase, config), new RoomPresence(), gameAnalytics, activityAuditForFilters,
    roomAnalyticsService, reportDailyLoginNotifications);
As(gameAnalyticsController, admin);
Check(await gameAnalyticsController.GameMatches(analyticsDay.ToString("yyyy-MM-dd"),
        analyticsDay.ToString("yyyy-MM-dd"), null, null, null, null, default) is OkObjectResult,
    "administrators can query filtered game match analytics");
As(gameAnalyticsController, other);
Check(await gameAnalyticsController.GameMatches(analyticsDay.ToString("yyyy-MM-dd"),
        analyticsDay.ToString("yyyy-MM-dd"), null, null, null, null, default) is ForbidResult,
    "non-admins cannot view game match analytics");
var reportTestPresence = new RoomPresence();
var reportRoomId = Guid.NewGuid();
var reporter = Guid.NewGuid();
var reported = Guid.NewGuid();
var secondReporter = Guid.NewGuid();
var departedReporter = Guid.NewGuid();
var reportRoom = reportTestPresence.GetOrCreate(reportRoomId, true, false, null, false);
foreach (var (account, connection) in new[] { (reporter, "r1"), (reported, "r2"), (secondReporter, "r3") })
    reportRoom.Members.Add(connection, new LiveMember(connection, connection, false, false, false, account));
var groupPublicRoomId = Guid.NewGuid();
var groupPublicRoom = reportTestPresence.GetOrCreate(groupPublicRoomId, true, false, Guid.NewGuid(), false);
groupPublicRoom.Members.Add("g1", new LiveMember("g1", "Raporlayan", false, false, false, reporter));
groupPublicRoom.Members.Add("g2", new LiveMember("g2", "Raporlanan", false, false, false, reported));
var privateGameRoomId = Guid.NewGuid();
var privateGameOwner = Guid.NewGuid();
await reportTestDatabase.PatchRootAsync(new Dictionary<string, object?>
{
    [$"rooms/{privateGameRoomId:N}"] = new FirebaseRoomRecord
    {
        Id = privateGameRoomId, Name = "Private game test", JoinCode = "PRIVATE1",
        OwnerAccountId = privateGameOwner, IsPublic = false, ActiveGame = "taboo", YouTubeEnabled = true
    }
});
var privateGameRoom = reportTestPresence.GetOrCreate(privateGameRoomId, false, true, privateGameOwner, false);
privateGameRoom.ActiveGame = "taboo";
privateGameRoom.Members.Add("private-game-owner", new LiveMember("private-game-owner", "Owner",
    false, false, false, privateGameOwner, IsRoomOwner: true, InTabooVoice: true));
reportRoom.ActiveGame = "okey101";
var reportRecords = new[]
{
    new FirebaseModerationReportRecord(Guid.NewGuid(), reporter, "r1", reported, "r2", reportRoomId, "reason", 1, "open"),
    new FirebaseModerationReportRecord(Guid.NewGuid(), reporter, "r1", reported, "r2", reportRoomId, "reason", 2, "open"),
    new FirebaseModerationReportRecord(Guid.NewGuid(), secondReporter, "r3", reported, "r2", reportRoomId, "reason", 3, "open"),
    new FirebaseModerationReportRecord(Guid.NewGuid(), departedReporter, "gone", reported, "r2", reportRoomId, "reason", 4, "open"),
    new FirebaseModerationReportRecord(Guid.NewGuid(), reported, "r2", reporter, "r1", reportRoomId, "reason", 5, "reviewed"),
    new FirebaseModerationReportRecord(Guid.NewGuid(), reporter, "g1", reported, "g2", groupPublicRoomId, "reason", 6, "open"),
};
await reportTestDatabase.PatchRootAsync(reportRecords.ToDictionary(
    report => $"moderation/reports/{report.Id:N}", report => (object?)report));
var reportRoomsController = new AdminPublicRoomsController(rooms, reportTestDatabase,
    new ModerationService(reportTestDatabase, config), reportTestPresence, hub, games);
As(reportRoomsController, admin);
var reportSummaries = (List<PublicRoomReportSummary>)((OkObjectResult)
    await reportRoomsController.ReportAlerts(default)).Value!;
var platformReportSummary = reportSummaries.Single(summary => summary.RoomId == reportRoomId);
var groupReportSummary = reportSummaries.Single(summary => summary.RoomId == groupPublicRoomId);
Check(platformReportSummary.ParticipantCount == 3 &&
      platformReportSummary.Targets is [{ AccountId: var reportTargetId, ReporterCount: 2 }] && reportTargetId == reported,
    "public room report alerts count unique current reporters and ignore reviewed reports");
Check(groupReportSummary.ParticipantCount == 2 &&
      groupReportSummary.Targets is [{ AccountId: var groupTargetId, ReporterCount: 1 }] && groupTargetId == reported,
    "public user-created group rooms are included in room report alerts");
As(reportRoomsController, other);
Check(await reportRoomsController.ReportAlerts(default) is ForbidResult,
    "room report alerts require administrator permissions");
var roomsOnlyAdmin = Guid.NewGuid();
var reportsOnlyAdmin = Guid.NewGuid();
var roomsAndReportsAdmin = Guid.NewGuid();
await reportTestDatabase.PatchRootAsync(new Dictionary<string, object?>
{
    [$"rooms/{reportRoomId:N}"] = new FirebaseRoomRecord { Id = reportRoomId, Name = "Public test", IsPublic = true },
    [$"rooms/{groupPublicRoomId:N}"] = new FirebaseRoomRecord { Id = groupPublicRoomId, Name = "Group test", IsPublic = true, OwnerAccountId = Guid.NewGuid() },
    [$"rooms/{Guid.Empty:N}"] = new FirebaseRoomRecord { Id = Guid.Empty, Name = "Private test", IsPublic = false }
});
await SetAdminFixtureAsync(reportTestDatabase, roomsOnlyAdmin, "public-rooms");
await SetAdminFixtureAsync(reportTestDatabase, reportsOnlyAdmin, "reports");
await SetAdminFixtureAsync(reportTestDatabase, roomsAndReportsAdmin, "public-rooms", "reports");
As(reportRoomsController, roomsOnlyAdmin);
Check(await reportRoomsController.ReportAlerts(default) is ForbidResult,
    "room report alerts require reports permission as well as public rooms permission");
As(reportRoomsController, reportsOnlyAdmin);
Check(await reportRoomsController.ReportAlerts(default) is ForbidResult,
    "room report alerts require public rooms permission as well as reports permission");
As(reportRoomsController, roomsAndReportsAdmin);
Check(await reportRoomsController.ReportAlerts(default) is OkObjectResult,
    "delegated administrators with both permissions can view room report alerts");
var activityController = new AdminActivityController(new ActivityAuditService(reportTestDatabase,
    NullLogger<ActivityAuditService>.Instance), new ModerationService(reportTestDatabase, config), reportTestDatabase);
var privacyAudit = new ActivityAuditService(reportTestDatabase, NullLogger<ActivityAuditService>.Instance);
await privacyAudit.RecordAsync(roomsAndReportsAdmin, "Atanmış yönetici", groupPublicRoomId, "Group test",
    "ui", "room.button", "observed");
await privacyAudit.RecordAsync(admin, "Asıl yönetici", groupPublicRoomId, "Group test",
    "ui", "room.button", "observed");
await privacyAudit.RecordAsync(reporter, "Üye", groupPublicRoomId, "Group test", "ui", "room.button", "observed");
As(activityController, roomsOnlyAdmin);
Check(await activityController.Get(DateTime.UtcNow.ToString("yyyy-MM-dd"), null, groupPublicRoomId,
        false, null, default) is OkObjectResult,
    "public-room administrators can view a public room's scoped activity timeline");
var delegatedTimeline = (ActivityAuditPage)((OkObjectResult)await activityController.Get(
    DateTime.UtcNow.ToString("yyyy-MM-dd"), null, groupPublicRoomId, false, null, default)).Value!;
Check(delegatedTimeline.Entries.Any(entry => entry.AccountId == reporter) &&
      delegatedTimeline.Entries.All(entry => entry.AccountId != roomsAndReportsAdmin && entry.AccountId != admin),
    "delegated room timelines show members but hide primary and delegated administrators");
var filteredDelegateTimeline = (ActivityAuditPage)((OkObjectResult)await activityController.Get(
    DateTime.UtcNow.ToString("yyyy-MM-dd"), roomsAndReportsAdmin, groupPublicRoomId, false, null, default)).Value!;
Check(filteredDelegateTimeline.Entries.Length == 0, "account filtering cannot reveal a protected administrator");
await reportTestDatabase.PatchRootAsync(new Dictionary<string, object?>
{
    [$"customRoles/accounts/{roomsAndReportsAdmin:N}"] = null,
    [$"moderation/adminHistory/{roomsAndReportsAdmin:N}"] = true
});
var formerAdminTimeline = (ActivityAuditPage)((OkObjectResult)await activityController.Get(
    DateTime.UtcNow.ToString("yyyy-MM-dd"), roomsAndReportsAdmin, groupPublicRoomId, false, null, default)).Value!;
Check(formerAdminTimeline.Entries.Length == 0, "former administrators remain protected in room timelines");
await SetAdminFixtureAsync(reportTestDatabase, roomsAndReportsAdmin, "public-rooms", "reports");
Check(await activityController.Get(DateTime.UtcNow.ToString("yyyy-MM-dd"), null, Guid.Empty,
        false, null, default) is ForbidResult,
    "public-room administrators cannot use the scoped activity timeline for private rooms");
As(activityController, admin);
var primaryTimeline = (ActivityAuditPage)((OkObjectResult)await activityController.Get(
    DateTime.UtcNow.ToString("yyyy-MM-dd"), roomsAndReportsAdmin, groupPublicRoomId, false, null, default)).Value!;
Check(primaryTimeline.Entries.Any(entry => entry.AccountId == roomsAndReportsAdmin),
    "primary administrators can view delegated administrator activity");
var httpActivityResult = await activityController.Get(DateTime.UtcNow.ToString("yyyy-MM-dd"),
    filterAuditAccount, analyticsRoomId, false, null, default, "http");
Check(httpActivityResult is OkObjectResult { Value: ActivityAuditPage { Entries: [{ Source: "http" }] } } &&
      await activityController.Get(DateTime.UtcNow.ToString("yyyy-MM-dd"), null, null,
          false, null, default, "other") is BadRequestObjectResult,
    "activity source filters include HTTP requests and reject unknown sources");
var listedPublicRooms = (AdminPublicRoom[])((OkObjectResult)
    await reportRoomsController.List(default)).Value!;
Check(listedPublicRooms.Single(room => room.Id == groupPublicRoomId) is
      { CanManage: false, OwnerAccountId: not null, MemberCount: 2, Participants.Length: 2 },
    "admin public-room listings include active user-created groups without granting platform controls");
As(reportRoomsController, admin);
var listedPrivateRooms = (AdminPublicRoom[])((OkObjectResult)
    await reportRoomsController.ListPrivateRooms(default)).Value!;
Check(listedPrivateRooms is [{ Id: var privateRoomId, IsPublic: false, IsOneToOne: false }] &&
      privateRoomId == privateGameRoomId,
    "only primary admins can list currently open private rooms for game testing");
Check(await reportRoomsController.SetActiveGame(privateGameRoomId,
        new SetAdminPublicRoomActiveGameRequest("okey101"), default) is NoContentResult &&
      privateGameRoom.ActiveGame == "okey101" && !privateGameRoom.CanUseYouTube &&
      privateGameRoom.Members["private-game-owner"] is { InTabooVoice: false, SeatIndex: 0 } &&
      (await reportTestDatabase.GetAsync<FirebaseRoomRecord>($"rooms/{privateGameRoomId:N}")) is
          { ActiveGame: "okey101", YouTubeEnabled: false },
    "admin game assignment disables YouTube and restores a departing Taboo seat");
var activeGameBeforeTestList = privateGameRoom.ActiveGame;
var roomEventsBeforeTestList = hub.GroupEvents.Count;
Check(await reportRoomsController.SetTestGames(privateGameRoomId,
        new SetAdminPrivateRoomTestGamesRequest(["backgammon"]), default) is NoContentResult &&
      privateGameRoom.ActiveGame == activeGameBeforeTestList &&
      privateGameRoom.TestGameIds.SetEquals(["backgammon"]) &&
      (await reportTestDatabase.GetAsync<FirebaseRoomRecord>($"rooms/{privateGameRoomId:N}")) is
          { ActiveGame: "okey101", TestGameIds: ["backgammon"] } &&
      hub.GroupEvents.Skip(roomEventsBeforeTestList).Contains(($"room:{privateGameRoomId}", "roomTestGamesChanged")),
    "adding a private-room test game changes only its game list and broadcasts it to current occupants");
Check(await reportRoomsController.SetTestGames(privateGameRoomId,
        new SetAdminPrivateRoomTestGamesRequest(["unknown"]), default) is BadRequestObjectResult &&
      privateGameRoom.TestGameIds.SetEquals(["backgammon"]),
    "private room test lists reject unknown games without changing the saved list");
As(reportRoomsController, roomsOnlyAdmin);
Check(await reportRoomsController.SetTestGames(privateGameRoomId,
        new SetAdminPrivateRoomTestGamesRequest(["taboo"]), default) is ForbidResult,
    "delegated public-room admins cannot change private-room test games");
Check(!reportTestPresence.IsGameFlagAvailable(reportRoomId, "okey101") &&
      reportTestPresence.IsGameFlagAvailable(privateGameRoomId, "okey101"),
    "game flags are unavailable in public rooms and available in open private group rooms");
As(reportRoomsController, roomsOnlyAdmin);
Check(await reportRoomsController.ListPrivateRooms(default) is ForbidResult,
    "public-room delegated admins cannot view private room metadata");
var managedControlRoom = (AdminPublicRoom)((OkObjectResult)
    await reportRoomsController.ControlRoom(default)).Value!;
Check(managedControlRoom.IsAdminControlRoom && managedControlRoom.Name == "Yönetim odası",
    "authorized public-room admins receive the shared control room");
var controlRoomService = new RoomService(reportTestDatabase, Array.Empty<IMediaProvider>());
var controlRoomDto = await controlRoomService.GetAdminControlRoomAsync(roomsOnlyAdmin);
Check(controlRoomDto.IsAdminControlRoom && !controlRoomDto.CanInvite && controlRoomDto.CanKick &&
      controlRoomDto.OwnerAccountId == Guid.Empty &&
      (await controlRoomService.GetAdminControlRoomAsync(roomsAndReportsAdmin)).Id == controlRoomDto.Id,
    "control room persists as a shared multi-admin room with moderator features");
Check(await controlRoomService.GetAsync(controlRoomDto.Id, roomsOnlyAdmin) is null &&
      await controlRoomService.GetByCodeAsync(controlRoomDto.JoinCode, roomsOnlyAdmin) is null &&
      await controlRoomService.GetByCodeForPrimaryAdminAsync(controlRoomDto.JoinCode, admin) is null &&
      (await controlRoomService.GetByCodeForAdminControlRoomAsync(controlRoomDto.JoinCode, roomsOnlyAdmin))?.Id == controlRoomDto.Id &&
      !(await controlRoomService.GetPublicRoomsAsync()).Any(room => room.Id == controlRoomDto.Id),
    "control room is excluded from ordinary room discovery and accessible only through its dedicated service path");
var botHandler = new FakeFirebase();
var botDatabase = new FirebaseRealtimeDatabase(new HttpClient(botHandler), GoogleCredential.FromAccessToken("test"), config);
var botOkey101Settings = new Okey101SettingsService(botDatabase);
var botOkey101Matchmaking = new Okey101MatchmakingService();
var botRooms = new RoomService(botDatabase, Array.Empty<IMediaProvider>());
var botPresence = new RoomPresence();
var botHubContext = new TestHubContext();
using (var botServices = new ServiceCollection()
    .AddSingleton(botDatabase)
    .AddSingleton(new SocialFeatureSettings(botDatabase))
    .AddSingleton<IRoomService>(botRooms)
    .AddSingleton(new AvatarVisibilityService(botDatabase))
    .BuildServiceProvider())
{
    var botService = new PublicRoomBots(botDatabase, botServices.GetRequiredService<IServiceScopeFactory>(),
        botPresence, botHubContext, NullLogger<PublicRoomBots>.Instance);
    var botController = new PublicRoomBotsController(botService, moderation);
    As(botController, other);
    Check(await botController.Get(default) is ForbidResult &&
          await botController.Set(new(true, 20), default) is ForbidResult &&
          await botController.RefreshAvatars(default) is ForbidResult,
        "only admins can inspect or change public room bots");
    As(botController, admin);
    Check(await botService.GetSettingsAsync() == new PublicRoomBotSettings(true, 20),
        "public room bots default to twenty enabled");
    Check(await botController.Set(new(true, 101), default) is BadRequestObjectResult &&
          await botController.Set(new(null, 20), default) is BadRequestObjectResult,
        "public room bot settings validate the count and enabled state");
    var unrelatedPrivateRoom = await botRooms.CreateAsync(new CreateRoomRequest("Private", "Owner",
        OwnerAccountId: Guid.NewGuid(), IsPublic: true));
    var start = LiveRoom.Now();
    await botService.ReconcileAsync(start);
    var botOverview = await botService.GetOverviewAsync();
    var originalPublicAvatars = botOverview.Bots.ToDictionary(bot => bot.Id, bot => bot.AvatarId);
    var refreshedPublicOverview = (PublicRoomBotOverview)((OkObjectResult)
        (await botController.RefreshAvatars(default))).Value!;
    var refreshedPublicProfiles = await botDatabase.GetAsync<Dictionary<string, RoomBot>>("publicRoomBotProfiles");
    var refreshedPublicAccountAvatars = new Dictionary<string, string?>();
    foreach (var bot in refreshedPublicOverview.Bots)
        refreshedPublicAccountAvatars[bot.Id] = (await botDatabase.GetAsync<FirebaseAccountRecord>($"accounts/{bot.Id}"))?.AvatarId;
    Check(refreshedPublicOverview.Bots.All(bot => bot.AvatarId != originalPublicAvatars[bot.Id] &&
              refreshedPublicProfiles![bot.Id].AvatarId == bot.AvatarId) &&
          refreshedPublicOverview.Bots.All(bot => refreshedPublicAccountAvatars[bot.Id] == bot.AvatarId) &&
          botPresence.Rooms.SelectMany(room => room.Bots).All(bot =>
              refreshedPublicOverview.Bots.Single(updated => updated.Id == bot.Id).AvatarId == bot.AvatarId),
        "admin avatar refresh rotates, persists and broadcasts public bot avatars");
    botOverview = refreshedPublicOverview;
    var publicBotRooms = botPresence.Rooms.Where(room => room.IsPublic && room.OwnerAccountId is null).ToArray();
    var firstLocations = publicBotRooms.SelectMany(room => room.Bots.Select(bot => (BotId: bot.Id, RoomId: room.Id)))
        .ToDictionary(item => item.BotId, item => item.RoomId);
    Check(botOverview.Bots.Length == 20 && firstLocations.Count == 20 &&
          botOverview.Bots.Select(bot => bot.DisplayName).Distinct().Count() == 20 &&
          botOverview.Bots.All(bot => System.Text.RegularExpressions.Regex.IsMatch(bot.DisplayName, @"^[A-Za-z]+\d{1,4}$") &&
              AvatarCatalog.IsValid(bot.AvatarId)) &&
          botPresence.ForRoom(unrelatedPrivateRoom.Id) is null &&
          publicBotRooms.All(room => room.Members.Count == 0 && botPresence.GetVoicePreview(room.Id).ListenerCount == room.Bots.Length),
        "bots have unique nicknames and avatars and count only as listeners");
    var botRoomsController = new RoomsController(botRooms, botPresence, botHubContext, socialFeatures, moderation, creationPayments, botDatabase, botOkey101Matchmaking);
    botRoomsController.ControllerContext = new ControllerContext { HttpContext = new DefaultHttpContext() };
    var publicPreviews = (RoomSummaryDto[])((OkObjectResult)(await botRoomsController.Public()).Result!).Value!;
    var serializedPreviews = System.Text.Json.JsonSerializer.Serialize(publicPreviews);
    Check(publicPreviews.Sum(room => room.ListenerCount) == 20 &&
          botOverview.Bots.All(bot => !serializedPreviews.Contains(bot.DisplayName, StringComparison.Ordinal)) &&
          !serializedPreviews.Contains("BotListeners", StringComparison.Ordinal),
        "public room previews count bots without exposing listener identities");
    await botService.ReconcileAsync(start + 59_000);
    Check(publicBotRooms.SelectMany(room => room.Bots.Select(bot => (bot.Id, RoomId: room.Id)))
        .All(item => firstLocations[item.Id] == item.RoomId),
        "bots remain in their rooms for at least one minute");
    await botService.ReconcileAsync(start + 1_800_000);
    Check(publicBotRooms.SelectMany(room => room.Bots.Select(bot => (bot.Id, RoomId: room.Id)))
        .All(item => firstLocations[item.Id] != item.RoomId),
        "bots move to another public room within their scheduled thirty-minute limit");
    var roomWithBots = publicBotRooms.OrderByDescending(room => room.Bots.Length).First();
    var firstPublicRoom = (await botRooms.GetAsync(roomWithBots.Id))!;
    var humanAccount = Guid.NewGuid();
    await botDatabase.PatchRootAsync(new Dictionary<string, object?>
    {
        [$"accounts/{humanAccount:N}"] = new FirebaseAccountRecord(humanAccount, "", "", "Human", "", start)
    });
    var realJoin = new RoomHub(botRooms, botPresence, usage, wallet, moderation, games, tabooCards, avatars, privateCalls, socialFeatures, activityPayments, botOkey101Settings, botOkey101Matchmaking, durationPolicy)
    {
        Context = new TestContext("bot-test-human", new ClaimsPrincipal(new ClaimsIdentity([
            new Claim(ClaimTypes.NameIdentifier, humanAccount.ToString()),
            new Claim("username_unique", "true")
        ], "test"))),
        Clients = new TestCallerClients(botHubContext.Proxy),
        Groups = botHubContext.Groups,
    };
    var botSnapshot = await realJoin.JoinRoom(firstPublicRoom.JoinCode, "Human");
    Check(botSnapshot.Members.Single().IsHost && botSnapshot.AdditionalListeners!.Count == botPresence.ForRoom(firstPublicRoom.Id)!.Bots.Length &&
          !JsonSerializer.Serialize(botSnapshot).Contains("\"Bots\"", StringComparison.OrdinalIgnoreCase),
        "room snapshots include listener profiles without a bot-labelled field");
    var targetBot = roomWithBots.Bots[0];
    var targetId = Guid.ParseExact(targetBot.Id, "N");
    var botAccount = await botDatabase.GetAsync<FirebaseAccountRecord>($"accounts/{targetBot.Id}");
    var botFeatures = new SocialFeatureSettings(botDatabase);
    var botWallet = new GoldWalletService(botDatabase, botFeatures);
    var botOperations = new SocialOperations(botDatabase, botWallet, botHubContext, botFeatures);
    var botFriends = new FriendsController(botDatabase, botPresence, botHubContext, botFeatures,
        botOperations, privateCalls, moderation);
    As(botFriends, humanAccount);
    ((ClaimsIdentity)botFriends.User.Identity!).AddClaim(new Claim("username_unique", "true"));
    var friendRequestFromListener = JsonSerializer.Deserialize<AddFriendRequest>(
        $$"""{"roomId":"{{firstPublicRoom.Id}}","targetAccountId":"{{targetId:D}}"}""",
        new JsonSerializerOptions(JsonSerializerDefaults.Web))!;
    Check(botAccount is { IsBot: true } && botAccount.DisplayName == targetBot.DisplayName &&
          botPresence.AreAccountsInRoom(firstPublicRoom.Id, humanAccount, targetId) &&
          await botFriends.Add(friendRequestFromListener) is OkObjectResult &&
          await botDatabase.GetAsync<bool>($"friendships/{targetBot.Id}/{humanAccount:N}"),
        "listener profile friend requests deserialize and are automatically accepted");
    await botFeatures.SetTariffAsync(SocialFeatureSettings.FriendRequests, new SocialTariff(1, null));
    await botFeatures.SetTariffAsync(SocialFeatureSettings.Pokes, new SocialTariff(2, null));
    await botFeatures.SetTariffAsync(SocialFeatureSettings.Messages, new SocialTariff(3, 10));
    await botFeatures.SetTariffAsync(SocialFeatureSettings.Calls, new SocialTariff(4, 10));
    var anotherBot = roomWithBots.Bots[1];
    var anotherBotId = Guid.ParseExact(anotherBot.Id, "N");
    var targetTariffs = (TargetSocialTariffs)((OkObjectResult)await botFriends.GetTargetTariffs(anotherBotId, firstPublicRoom.Id)).Value!;
    Check(targetTariffs.FriendRequests.Price == 0 &&
          await botFriends.Add(new(firstPublicRoom.Id, anotherBotId, ExpectedPrice: 0)) is OkObjectResult &&
          await botDatabase.GetAsync<bool>($"friendships/{anotherBot.Id}/{humanAccount:N}"),
        "bot friend requests are free and automatically accepted even with paid tariffs");
    targetTariffs = (TargetSocialTariffs)((OkObjectResult)await botFriends.GetTargetTariffs(targetId, null)).Value!;
    Check(targetTariffs.Pokes.Price == 0 && targetTariffs.Calls.Price == 0 &&
          await botFriends.Poke(targetId, new(null, 0)) is NoContentResult &&
          await botWallet.GetBalanceAsync(humanAccount) == 0,
        "bot pokes and calls are quoted free and pokes do not charge");
    var botMessages = new MessagesController(botDatabase, botHubContext, botFeatures, botOperations,
        new ModerationService(botDatabase, config));
    As(botMessages, humanAccount);
    using (var aborted = new CancellationTokenSource())
    {
        await botFeatures.ChangeGate.WaitAsync();
        try
        {
            botMessages.HttpContext.RequestAborted = aborted.Token;
            var waitingSend = botMessages.Send(targetId, new SendDirectMessageRequest("bekleyen", Guid.NewGuid()));
            var waitingAccess = botMessages.Access(targetId);
            aborted.Cancel();
            try
            {
                await Task.WhenAll(waitingSend, waitingAccess).WaitAsync(TimeSpan.FromSeconds(2));
                throw new Exception("cancelled message requests acquired the gate");
            }
            catch (OperationCanceledException) { }
            Check(botFeatures.ChangeGate.CurrentCount == 0,
                "cancelled message requests stop waiting without releasing another operation's gate");
        }
        finally
        {
            botMessages.HttpContext.RequestAborted = CancellationToken.None;
            botFeatures.ChangeGate.Release();
        }
    }
    var botAccess = (MessageAccess)((OkObjectResult)await botMessages.Access(targetId)).Value!;
    var botMessageId = Guid.NewGuid();
    var botMessageRequest = new SendDirectMessageRequest("merhaba", botMessageId);
    await botDatabase.PatchRootAsync(new Dictionary<string, object?>
    {
        [$"wallets/{humanAccount:N}/dailyTasks/invalid/taskCurrents"] = "unreadable auxiliary data"
    });
    Check(botAccess.Price == 0 && botAccess.DurationMinutes is null &&
          (await botMessages.Send(targetId, botMessageRequest)).Result is OkObjectResult &&
          (await botMessages.Send(targetId, botMessageRequest)).Result is OkObjectResult,
        "free messages and retries succeed even if unrelated wallet task history is unreadable");
    await botDatabase.DeleteAsync($"wallets/{humanAccount:N}/dailyTasks/invalid");
    var pendingDirectReply = await botDatabase.GetAsync<PendingDirectReply>(ChatReplyLifecycleService.DirectReplyPath(humanAccount, botMessageId));
    var replyService = new ChatReplyLifecycleService(botPresence, botServices.GetRequiredService<IServiceScopeFactory>(),
        botHubContext, NullLogger<ChatReplyLifecycleService>.Instance);
    Check(pendingDirectReply is not null, "direct message schedules a reply");
    await replyService.ProcessDirectRepliesAsync(pendingDirectReply!.DueAt - 1);
    var botConversation = await botDatabase.GetAsync<FirebaseDirectConversationRecord>(SocialOperations.ConversationPath(humanAccount, targetId));
    Check(botConversation!.Messages.Count == 1 && pendingDirectReply.DueAt >= botConversation.Messages[0].CreatedAt + 5_000 &&
          botHubContext.Proxy.Arguments.Any(item => item.Method == "directTyping" && item.Args.Last() is true),
        "direct reply shows typing without sending before five seconds");
    botHubContext.Proxy.FailNextSend = true;
    try { await replyService.ProcessDirectRepliesAsync(pendingDirectReply.DueAt); throw new Exception("notification failure was ignored"); }
    catch (IOException) { }
    await replyService.ProcessDirectRepliesAsync(pendingDirectReply.DueAt);
    await replyService.ProcessDirectRepliesAsync(pendingDirectReply.DueAt + 1);
    botConversation = await botDatabase.GetAsync<FirebaseDirectConversationRecord>(SocialOperations.ConversationPath(humanAccount, targetId));
    Check(botConversation!.Messages.Count == 2 && botConversation.Messages[1] is { Text: "selam" } reply &&
          reply.FromAccountId == targetId && reply.ToAccountId == humanAccount &&
          await botWallet.GetBalanceAsync(humanAccount) == 0 &&
          botHubContext.Proxy.Arguments.Any(item => item.Method == "directTyping" && item.Args.Last() is false),
        "bot replies once after five seconds even after notification failure");
    Check(await botMessages.SetTyping(targetId, new(true)) is NoContentResult &&
          await botMessages.SetTyping(Guid.NewGuid(), new(true)) is ForbidResult,
        "private typing is allowed only between friends");
    var botFriendOverview = (FriendsOverviewDto)((OkObjectResult)(await botFriends.Get()).Result!).Value!;
    Check(botFriendOverview.Friends.Single(friend => friend.Id == targetId).IsOnline,
        "a bot present in a room appears online to friends");
    var realFriend = Guid.NewGuid();
    await botDatabase.PatchRootAsync(new Dictionary<string, object?>
    {
        [$"accounts/{realFriend:N}"] = new FirebaseAccountRecord(realFriend, "", "", "Friend", "", start),
        [$"friendships/{humanAccount:N}/{realFriend:N}"] = true,
        [$"friendships/{realFriend:N}/{humanAccount:N}"] = true,
    });
    var directTypingEvents = botHubContext.GroupEvents.Count;
    Check(await botMessages.SetTyping(realFriend, new(true)) is NoContentResult &&
          await botMessages.SetTyping(realFriend, new(false)) is NoContentResult &&
          botHubContext.GroupEvents.Skip(directTypingEvents).SequenceEqual([
              (RoomHub.AccountGroup(realFriend), "directTyping"), (RoomHub.AccountGroup(realFriend), "directTyping")]) &&
          botHubContext.Proxy.Arguments.TakeLast(2).Select(item => item.Args.Last()).SequenceEqual([true, false]),
        "real friends receive start and stop typing events only in the recipient account group");
    var testGift = (await socialFeatures.GetGiftsAsync()).First();
    try { await realJoin.SendGift(targetBot.Id, testGift.Id, testGift.Amount, testGift.Fee); throw new Exception("paid gift to bot was allowed"); }
    catch (HubException exception) when (exception.Message.Contains("hediye gönderilemiyor")) { }
    await realJoin.SetChatTyping(true);
    await realJoin.SetChatTyping(false);
    Check(((TestCallerClients)realJoin.Clients).OtherGroupEvents.TakeLast(2).SequenceEqual([
              ($"room:{firstPublicRoom.Id}", "roomTyping"), ($"room:{firstPublicRoom.Id}", "roomTyping")]) &&
          botHubContext.Proxy.Arguments.TakeLast(2).Select(item => item.Args.Last()).SequenceEqual([true, false]),
        "room participants send start and stop typing to the other room members");
    await realJoin.SendChat("selam herkese");
    var pendingRoomReply = roomWithBots.PendingReplies.Single();
    await replyService.ProcessRoomRepliesAsync(pendingRoomReply.DueAt - 1);
    Check(roomWithBots.Chat.Last().Text == "selam herkese", "room replies do not appear before five seconds");
    await replyService.ProcessRoomRepliesAsync(pendingRoomReply.DueAt);
    Check(roomWithBots.Chat.TakeLast(2).Select(message => message.Text).SequenceEqual(["selam herkese", "Aleykümselam"]) &&
          roomWithBots.Bots.Any(bot => bot.Id == roomWithBots.Chat.Last().ConnectionId),
        "a room greeting receives a response from a present bot");
    await realJoin.SendChat("merhaba");
    var leavingReply = roomWithBots.PendingReplies.Single();
    var savedBots = roomWithBots.Bots;
    roomWithBots.Bots = savedBots.Where(bot => bot.Id != leavingReply.Message.ConnectionId).ToArray();
    await replyService.ProcessRoomRepliesAsync(leavingReply.DueAt);
    Check(roomWithBots.Chat.Last().Text == "merhaba" && roomWithBots.PendingReplies.Count == 0,
        "a departed participant does not send a pending room reply");
    roomWithBots.Bots = savedBots;
    await realJoin.LeaveRoom();
    var goldBeforeMusicRoomTests = await socialFeatures.IsEnabledAsync(SocialFeatureSettings.Gold);
    await socialFeatures.SetAsync(SocialFeatureSettings.Gold, true);
    var musicRoom = (await botRooms.GetByCodeAsync("PUB003"))!;
    var oldPlayedSong = (await botRooms.AddQueueAsync(musicRoom.Id, new("https://example.com/old", null, null, "Human")))!;
    await botRooms.MarkPlayedAsync(musicRoom.Id, oldPlayedSong.Id);
    var musicSnapshot = await realJoin.JoinRoom("PUB003", "Human");
    Check(musicSnapshot.ListenerOnly && musicSnapshot.Members.Single().ExpiresAt is null &&
          botPresence.GetVoicePreview(musicSnapshot.RoomId) is { VoiceCount: 0 },
        "music room joins as a listener without starting voice time");
    Check(!musicSnapshot.Queue.Any(item => item.Id == oldPlayedSong.Id) &&
          !(await botRooms.GetQueueAsync(musicSnapshot.RoomId)).Any(item => item.Id == oldPlayedSong.Id),
        "joining the music room removes previously played queue entries from storage and snapshot");
    var botRoomsAdmin = new AdminPublicRoomsController(botRooms, botDatabase, moderation, botPresence, botHubContext, games);
    As(botRoomsAdmin, admin);
    Check(await botRoomsAdmin.SetMicrophoneMode(musicSnapshot.RoomId, new(false), default) is ConflictObjectResult &&
          await botRoomsAdmin.SetSeats(musicSnapshot.RoomId, new(5), default) is ConflictObjectResult,
        "music room cannot be switched to microphone or seat modes");
    try { await realJoin.TakeSeat(0); throw new Exception("music room seat was available"); }
    catch (HubException) { }
    try { await realJoin.SetMedia(true, false); throw new Exception("music room microphone was available"); }
    catch (HubException) { }
    var musicLive = botPresence.ForRoom(musicSnapshot.RoomId)!;
    var otherMusicAccount = Guid.NewGuid();
    await wallet.CreditAsync(humanAccount, 10, "music-queue-test-human-funds", "Test bakiyesi");
    await wallet.CreditAsync(otherMusicAccount, 10, "music-queue-test-other-funds", "Test bakiyesi");
    var otherMusicHub = new RoomHub(botRooms, botPresence, usage, wallet, moderation, games, tabooCards, avatars, privateCalls, socialFeatures, activityPayments, botOkey101Settings, botOkey101Matchmaking, durationPolicy)
    {
        Context = new TestContext("other-music-listener"),
        Clients = new TestCallerClients(botHubContext.Proxy),
        Groups = botHubContext.Groups
    };
    musicLive.Members["other-music-listener"] = new LiveMember("other-music-listener", "Human", false, false, false, otherMusicAccount);
    botPresence.Track("other-music-listener", musicSnapshot.RoomId);
    try
    {
        await realJoin.SendGoldTip("already-left", Guid.NewGuid());
        throw new Exception("gold tip accepted a departed member");
    }
    catch (HubException exception) when (exception.Message.Contains("artık odada değil")) { }
    Check(await wallet.GetBalanceAsync(humanAccount) == 10 && socialFeatures.ChangeGate.CurrentCount == 1,
        "gold tips to departed members do not charge or leave the social gate locked");
    try { await realJoin.AddToQueue("https://youtube.com/watch?v=longlonglng"); throw new Exception("long music video was accepted"); }
    catch (HubException exception) when (exception.Message.Contains("7 dakikadan uzun")) { }
    Check((await botRooms.GetQueueAsync(musicSnapshot.RoomId)).Count == 0,
        "long YouTube videos are rejected before entering the music queue");
    var lowBalanceAccount = Guid.NewGuid();
    musicLive.Members["low-balance-listener"] = new LiveMember("low-balance-listener", "Low balance", false, false, false, lowBalanceAccount);
    botPresence.Track("low-balance-listener", musicSnapshot.RoomId);
    var lowBalanceHub = new RoomHub(botRooms, botPresence, usage, wallet, moderation, games, tabooCards, avatars, privateCalls,
        socialFeatures, activityPayments, botOkey101Settings, botOkey101Matchmaking, durationPolicy)
    {
        Context = new TestContext("low-balance-listener", new ClaimsPrincipal(new ClaimsIdentity([
            new Claim(ClaimTypes.NameIdentifier, lowBalanceAccount.ToString()),
            new Claim("username_unique", "true")
        ], "test"))),
        Clients = new TestCallerClients(botHubContext.Proxy),
        Groups = botHubContext.Groups
    };
    try { await lowBalanceHub.AddToQueue("https://www.youtube.com/watch?v=poor0000001"); throw new Exception("song was added without gold"); }
    catch (HubException exception) when (exception.Message.Contains("bakiyen yetersiz")) { }
    Check((await botRooms.GetQueueAsync(musicSnapshot.RoomId)).Count == 0 &&
          await wallet.GetBalanceAsync(lowBalanceAccount) == 0,
        "music room rejects song additions without one gold and leaves the queue unchanged");
    musicLive.Members.Remove("low-balance-listener");
    botPresence.Untrack("low-balance-listener");
    var firstSong = await realJoin.AddToQueue("https://www.youtube.com/watch?v=aaaaaaaaaaa");
    Check(await wallet.GetBalanceAsync(humanAccount) == 9,
        "adding a song in the music room debits one gold");
    var musicRoomCard = ((RoomSummaryDto[])((OkObjectResult)(await botRoomsController.Public()).Result!).Value!)
        .Single(item => item.Id == musicSnapshot.RoomId);
    Check(musicRoomCard.CurrentTrackTitle == firstSong.Title,
        "the music room card exposes the currently playing track title");
    var adminBackgroundCaller = new TestCallerClients(botHubContext.Proxy);
    var adminBackgroundHub = new RoomHub(botRooms, botPresence, usage, wallet, moderation, games, tabooCards, avatars,
        privateCalls, socialFeatures, activityPayments, botOkey101Settings, botOkey101Matchmaking, durationPolicy)
    {
        Context = new TestContext("primary-admin-background", new ClaimsPrincipal(new ClaimsIdentity([
            new Claim(ClaimTypes.NameIdentifier, admin.ToString()),
            new Claim("username_unique", "true")
        ], "test"))),
        Clients = adminBackgroundCaller,
        Groups = botHubContext.Groups,
    };
    var adminBackgroundSnapshot = await adminBackgroundHub.JoinRoom("PUB003", "Admin");
    try { await adminBackgroundHub.SetKaraokeMode(true); throw new Exception("built-in music room allowed karaoke"); }
    catch (HubException) { }
    var adminBackgroundRecord = await botDatabase.GetAsync<FirebaseRoomRecord>($"rooms/{musicSnapshot.RoomId:N}");
    var adminBackgroundCard = ((RoomSummaryDto[])((OkObjectResult)(await botRoomsController.Public()).Result!).Value!)
        .Single(item => item.Id == musicSnapshot.RoomId);
    Check(adminBackgroundSnapshot.AdminBackgroundEnabled && adminBackgroundRecord?.AdminBackgroundEnabled == true &&
          adminBackgroundCard.AdminBackgroundEnabled &&
          adminBackgroundCaller.GroupEvents.Any(item => item.Group == $"room:{musicSnapshot.RoomId}" &&
              item.Method == "roomAdminBackgroundChanged"),
        "primary admin entry persists the shared room background and broadcasts it to room members and cards");
    var lateViewerId = Guid.NewGuid();
    var lateViewerHub = new RoomHub(botRooms, botPresence, usage, wallet, moderation, games, tabooCards, avatars,
        privateCalls, socialFeatures, activityPayments, botOkey101Settings, botOkey101Matchmaking, durationPolicy)
    {
        Context = new TestContext("late-background-viewer", new ClaimsPrincipal(new ClaimsIdentity([
            new Claim(ClaimTypes.NameIdentifier, lateViewerId.ToString()),
            new Claim("username_unique", "true")
        ], "test"))),
        Clients = new TestCallerClients(botHubContext.Proxy),
        Groups = botHubContext.Groups,
    };
    Check((await lateViewerHub.JoinRoom("PUB003", "Late viewer")).AdminBackgroundEnabled,
        "later room participants receive the persisted admin background in their snapshot");
    await lateViewerHub.LeaveRoom();
    var visibilityController = new ModerationController(botDatabase, botRooms, moderation, botPresence, wallet,
        new UsernameRegistry(botDatabase), botHubContext);
    As(visibilityController, admin);
    var adminBackgroundLive = botPresence.Rooms.Single(room => room.Id == musicSnapshot.RoomId);
    Check((await visibilityController.SetInvisibleMode(new(true), default)).Result is OkObjectResult &&
          adminBackgroundLive.Members.Values.Single(member => member.AccountId == admin).IsHiddenFromListeners &&
          !adminBackgroundLive.AdminBackgroundEnabled &&
          (await botDatabase.GetAsync<FirebaseRoomRecord>($"rooms/{musicSnapshot.RoomId:N}"))?.AdminBackgroundEnabled == false &&
          botHubContext.GroupEvents.Contains(($"room:{musicSnapshot.RoomId}", "roomAdminBackgroundChanged")),
        "hiding the primary admin in an active room restores the room theme and broadcasts the change");
    Check((await visibilityController.SetInvisibleMode(new(false), default)).Result is OkObjectResult &&
          !adminBackgroundLive.Members.Values.Single(member => member.AccountId == admin).IsHiddenFromListeners &&
          adminBackgroundLive.AdminBackgroundEnabled &&
          (await botDatabase.GetAsync<FirebaseRoomRecord>($"rooms/{musicSnapshot.RoomId:N}"))?.AdminBackgroundEnabled == true &&
          botHubContext.GroupEvents.Count(item =>
              item == ($"room:{musicSnapshot.RoomId}", "roomAdminBackgroundChanged")) == 2,
        "making the primary admin visible again reapplies and broadcasts the admin background");
    await adminBackgroundHub.OnDisconnectedAsync(null);
    var revertedAdminBackgroundRecord = await botDatabase.GetAsync<FirebaseRoomRecord>($"rooms/{musicSnapshot.RoomId:N}");
    var revertedAdminBackgroundCard = ((RoomSummaryDto[])((OkObjectResult)(await botRoomsController.Public()).Result!).Value!)
        .Single(item => item.Id == musicSnapshot.RoomId);
    var revertedAdminBackgroundEvent = botHubContext.Proxy.Arguments.Last(item => item.Method == "roomAdminBackgroundChanged");
    Check(revertedAdminBackgroundRecord is { AdminBackgroundEnabled: false } &&
          !revertedAdminBackgroundCard.AdminBackgroundEnabled &&
          revertedAdminBackgroundEvent.Method == "roomAdminBackgroundChanged" &&
          revertedAdminBackgroundEvent.Args.Single() is false &&
          adminBackgroundCaller.GroupEvents.Count(item => item.Group == $"room:{musicSnapshot.RoomId}" &&
              item.Method == "roomAdminBackgroundChanged") == 2,
        "the shared background and room cards revert when the last primary admin leaves");
    await moderation.SetInvisibleModeAsync(admin, false);
    var adminBackgroundGroup = await botRooms.CreateAsync(new CreateRoomRequest("Admin background group", "Owner",
        OwnerAccountId: Guid.NewGuid(), IsPublic: true, PublicSeatsRequired: false));
    await botRooms.EnableAdminRoomBackgroundAsync(adminBackgroundGroup.Id);
    Check((await botRooms.GetGroupRoomsAsync()).Single(item => item.Id == adminBackgroundGroup.Id).AdminBackgroundEnabled,
        "group room cards expose the persisted admin background");
    var oldLongSong = await botRooms.AddQueueAsync(musicSnapshot.RoomId, new("https://youtube.com/watch?v=longlonglng", null, null, "Human"))
        ?? throw new Exception("old long video could not be added");
    var playbackBeforeQueueAdd = musicLive.Playback;
    var secondSong = await otherMusicHub.AddToQueue("https://www.youtube.com/watch?v=bbbbbbbbbbb");
    var thirdSong = await realJoin.AddToQueue("https://www.youtube.com/watch?v=ccccccccccc");
    Check(musicLive.Playback == playbackBeforeQueueAdd &&
          musicLive.Playback.ItemId == firstSong.Id && musicLive.Playback.Playing &&
          (await botRooms.GetQueueAsync(musicSnapshot.RoomId)).Single(item => item.Id == firstSong.Id).AddedByAccountId == humanAccount,
        "adding songs to an active queue leaves the current playback state unchanged");
    await realJoin.UpdatePlayback(new(firstSong.Id, true, 60));
    try { await realJoin.UpdatePlayback(new(firstSong.Id, false, 60)); throw new Exception("non-admin music listener paused the song"); }
    catch (HubException exception) when (exception.Message.Contains("oynatmayı yalnızca yönetici kontrol edebilir")) { }
    Check(musicLive.Playback.Playing, "non-admin listeners cannot pause music-room playback");
    var beforeBlockedSeek = musicLive.Playback;
    try { await otherMusicHub.UpdatePlayback(new(firstSong.Id, true, 90)); throw new Exception("another listener sought forward"); }
    catch (HubException exception) when (exception.Message.Contains("yalnızca sıraya ekleyen")) { }
    try { await realJoin.UpdatePlayback(new(firstSong.Id, true, 30)); throw new Exception("song contributor rewound"); }
    catch (HubException exception) when (exception.Message.Contains("geri sarılamaz")) { }
    foreach (var invalidPosition in new[] { double.NaN, double.PositiveInfinity, double.NegativeInfinity, -1 })
    {
        try { await realJoin.UpdatePlayback(new(firstSong.Id, true, invalidPosition)); throw new Exception("invalid playback position accepted"); }
        catch (HubException exception) when (exception.Message.Contains("konumu geçersiz")) { }
    }
    Check(musicLive.Playback == beforeBlockedSeek && musicLive.Playback.Playing,
        "only the contributor can seek forward and rejected backwards, unauthorized or invalid seeks leave playback unchanged");
    try { await otherMusicHub.TrackEnded(firstSong.Id); throw new Exception("music listener ended a song early"); }
    catch (HubException exception) when (exception.Message.Contains("henüz bitmedi")) { }
    Check(musicLive.Playback.ItemId == firstSong.Id, "early end notifications leave music-room playback unchanged");
    var musicAdminHub = new RoomHub(botRooms, botPresence, usage, wallet, moderation, games, tabooCards, avatars,
        privateCalls, socialFeatures, activityPayments, botOkey101Settings, botOkey101Matchmaking, durationPolicy)
    {
        Context = new TestContext("music-admin"),
        Clients = new TestCallerClients(botHubContext.Proxy),
        Groups = botHubContext.Groups
    };
    musicLive.Members["music-admin"] = new LiveMember("music-admin", "Admin", false, false, false, admin);
    botPresence.Track("music-admin", musicSnapshot.RoomId);
    var beforeAdminPause = musicLive.CurrentPosition();
    await musicAdminHub.UpdatePlayback(new(firstSong.Id, false, beforeAdminPause + 10));
    Check(!musicLive.Playback.Playing && Math.Abs(musicLive.Playback.Position - beforeAdminPause) < 0.1,
        "primary administrators can pause music-room playback without seeking");
    try { await realJoin.UpdatePlayback(new(firstSong.Id, true, beforeAdminPause)); throw new Exception("listener resumed music-room playback"); }
    catch (HubException exception) when (exception.Message.Contains("oynatmayı yalnızca yönetici kontrol edebilir")) { }
    Check(!musicLive.Playback.Playing, "non-admin listeners cannot resume music-room playback");
    await musicAdminHub.UpdatePlayback(new(firstSong.Id, true, beforeAdminPause + 10));
    Check(musicLive.Playback.Playing && Math.Abs(musicLive.Playback.Position - beforeAdminPause) < 0.1,
        "primary administrators can resume without seeking");
    var delegatedMusicAdmin = Guid.NewGuid();
    await SetAdminFixtureAsync(database, delegatedMusicAdmin);
    await musicAdminHub.UpdatePlayback(new(firstSong.Id, true, 40));
    musicLive.Members["music-admin"] = musicLive.Members["music-admin"] with { AccountId = delegatedMusicAdmin };
    await musicAdminHub.UpdatePlayback(new(firstSong.Id, true, 20));
    Check(musicLive.Playback.Position == 20, "primary and delegated administrators may rewind the music room");
    await musicAdminHub.UpdatePlayback(new(firstSong.Id, false, 20));
    Check(!musicLive.Playback.Playing, "delegated administrators can pause music-room playback");
    await musicAdminHub.UpdatePlayback(new(firstSong.Id, true, 20));
    Check(musicLive.Playback.Playing, "delegated administrators can resume music-room playback");
    try { await musicAdminHub.UpdatePlayback(new(firstSong.Id, true, 60)); throw new Exception("admin sought forward without adding song"); }
    catch (HubException exception) when (exception.Message.Contains("yalnızca sıraya ekleyen")) { }
    await realJoin.UpdatePlayback(new(firstSong.Id, true, 60));
    await otherMusicHub.UpdatePlayback(new(firstSong.Id, true, 60.75));
    await otherMusicHub.UpdatePlayback(new(firstSong.Id, true, 59.25));
    Check(musicLive.Playback.Position == 60,
        "small clock differences are normalized instead of accumulating unauthorized forward or backward seeks");
    await realJoin.UpdatePlayback(new(firstSong.Id, true, 60));
    try { await otherMusicHub.UpdatePlayback(new(firstSong.Id, false, musicLive.CurrentPosition())); throw new Exception("non-admin listener paused the song"); }
    catch (HubException exception) when (exception.Message.Contains("oynatmayı yalnızca yönetici kontrol edebilir")) { }
    Check(musicLive.Playback.Playing, "non-admin listeners cannot pause a song after resuming it");
    await musicAdminHub.UpdatePlayback(new(firstSong.Id, false, musicLive.CurrentPosition()));
    Check(!musicLive.Playback.Playing && musicLive.Playback.Position >= 60,
        "delegated administrators can pause playback without changing the song position");
    await musicAdminHub.UpdatePlayback(new(firstSong.Id, true, musicLive.CurrentPosition()));
    botPresence.Untrack("music-admin");
    musicLive.Members.Remove("music-admin");
    var beforeStaleSeek = musicLive.Playback;
    await otherMusicHub.UpdatePlayback(new(secondSong.Id, true, 120));
    Check(musicLive.Playback == beforeStaleSeek, "stale song playback updates cannot modify the current song");
    musicLive.CurrentItem = firstSong with { AddedByAccountId = null };
    try { await realJoin.UpdatePlayback(new(firstSong.Id, true, 120)); throw new Exception("legacy song allowed a forward seek"); }
    catch (HubException exception) when (exception.Message.Contains("yalnızca sıraya ekleyen")) { }
    musicLive.CurrentItem = firstSong;
    var blockedActions = 0;
    try { await realJoin.PlayYouTubeNow("ddddddddddd", "Song", null); } catch (HubException) { blockedActions++; }
    try { await realJoin.PlayItem(secondSong.Id); } catch (HubException) { blockedActions++; }
    try { await otherMusicHub.Next(firstSong.Id); } catch (HubException) { blockedActions++; }
    try { await realJoin.RemoveFromQueue(firstSong.Id); } catch (HubException) { blockedActions++; }
    Check(blockedActions == 4 && musicLive.Playback.ItemId == firstSong.Id &&
          (await botRooms.GetQueueAsync(musicSnapshot.RoomId)).Any(item => item.Id == firstSong.Id),
        "music room rejects direct play, skipping another account's song, and removal of the current song");
    As(botRoomsController, humanAccount);
    Check(await botRoomsController.AddQueue(musicSnapshot.RoomId, new("https://example.com", null, null, "Human")) is { Result: ConflictObjectResult } &&
          await botRoomsController.RemoveQueue(musicSnapshot.RoomId, firstSong.Id) is ConflictObjectResult,
        "music queue changes cannot bypass live playback through the REST endpoints");
    botHandler.FailNextPutPath = $"rooms/{musicSnapshot.RoomId:N}";
    try { await realJoin.Next(firstSong.Id); throw new Exception("music playback advanced despite a queue storage failure"); }
    catch (HttpRequestException) { }
    Check(musicLive.Playback.ItemId == firstSong.Id &&
          (await botRooms.GetQueueAsync(musicSnapshot.RoomId)).Any(item => item.Id == firstSong.Id),
        "a failed queue removal leaves the current song playing and available for retry");
    await realJoin.Next(firstSong.Id);
    Check(musicLive.Playback.ItemId == secondSong.Id &&
          (await botRooms.GetQueueAsync(musicSnapshot.RoomId)).Select(item => item.Id).SequenceEqual([oldLongSong.Id, secondSong.Id, thirdSong.Id]) &&
          botHubContext.Proxy.Arguments.Last(item => item.Method == "queue").Args[0] is IReadOnlyList<QueueItemDto> skippedQueue &&
          skippedQueue.Select(item => item.Id).SequenceEqual([oldLongSong.Id, secondSong.Id, thirdSong.Id]),
        "skipping advances past old long videos while retaining them in the queue");
    try { await realJoin.Next(secondSong.Id); throw new Exception("another account's song could be skipped"); }
    catch (HubException) { }
    musicLive.Playback = new PlaybackState(secondSong.Id, true, 420, LiveRoom.Now());
    await Task.WhenAll(realJoin.TrackEnded(secondSong.Id), otherMusicHub.TrackEnded(secondSong.Id));
    Check(musicLive.Playback.ItemId == thirdSong.Id &&
          (await botRooms.GetQueueAsync(musicSnapshot.RoomId)).Select(item => item.Id).SequenceEqual([oldLongSong.Id, thirdSong.Id]),
        "duplicate end notifications remove the finished song and advance the music queue only once");
    musicLive.Playback = new PlaybackState(thirdSong.Id, true, 420, LiveRoom.Now());
    await realJoin.TrackEnded(thirdSong.Id);
    Check(musicLive.Playback.ItemId is null && !musicLive.Playback.Playing &&
          (await botRooms.GetQueueAsync(musicSnapshot.RoomId)).Select(item => item.Id).SequenceEqual([oldLongSong.Id]),
        "music playback becomes idle after the last playable song");
    var legacySong = await botRooms.AddQueueAsync(musicSnapshot.RoomId, new("https://example.com/legacy", null, null, "Human"));
    var fourthSong = await realJoin.AddToQueue("https://www.youtube.com/watch?v=ddddddddddd");
    Check(musicLive.Playback.ItemId == legacySong!.Id, "the oldest unplayed song starts when the music queue is idle");
    try { await realJoin.Next(legacySong.Id); throw new Exception("legacy song could be skipped by display name"); }
    catch (HubException) { }
    await otherMusicHub.TrackEnded(legacySong.Id);
    Check(musicLive.Playback.ItemId == fourthSong.Id,
        "legacy songs advance automatically without granting skip permission by display name");
    musicLive.Playback = new PlaybackState(fourthSong.Id, true, 420, LiveRoom.Now());
    await otherMusicHub.TrackEnded(fourthSong.Id);
    var unavailableSong = await botRooms.AddQueueAsync(musicSnapshot.RoomId,
        new("https://youtube.com/watch?v=error000001", null, null, "Human"))
        ?? throw new Exception("unavailable video could not be added");
    try { await realJoin.AddToQueue("https://youtube.com/watch?v=boundry0001"); throw new Exception("queue changed when duration API was unavailable"); }
    catch (HubException exception) when (exception.Message.Contains("doğrulanamıyor")) { }
    Check(musicLive.Playback.ItemId is null &&
          (await botRooms.GetQueueAsync(musicSnapshot.RoomId)).Select(item => item.Id).SequenceEqual([oldLongSong.Id, unavailableSong.Id]),
        "duration API failures do not start old unverified songs or add a new queue entry");
    await realJoin.RemoveFromQueue(unavailableSong.Id);
    var boundarySong = await realJoin.AddToQueue("https://youtube.com/watch?v=boundry0001");
    Check(musicLive.Playback.ItemId == boundarySong.Id,
        "starting an idle music queue skips old long videos and allows exactly seven minutes");
    var afterEmptySong = await otherMusicHub.AddToQueue("https://youtube.com/watch?v=nextsong001");
    musicLive.Members.Remove("other-music-listener");
    botPresence.Untrack("other-music-listener");
    await realJoin.LeaveRoom();
    using (var emptyMusicServices = new ServiceCollection()
        .AddSingleton<IRoomService>(botRooms)
        .BuildServiceProvider())
    {
        var emptyMusicLifecycle = new RoomLifecycleService(botPresence,
            emptyMusicServices.GetRequiredService<IServiceScopeFactory>(), botHubContext,
            NullLogger<RoomLifecycleService>.Instance, durationPolicy, botOkey101Matchmaking);
        musicLive.Playback = new PlaybackState(boundarySong.Id, false, 1, LiveRoom.Now());
        await emptyMusicLifecycle.ProcessEmptyMusicRoomsAsync(default);
        Check(musicLive.Playback is { Playing: true, Position: 1 } && musicLive.Playback.ItemId == boundarySong.Id,
            "an empty music room resumes its current track for server-side queue timing");

        musicLive.Playback = new PlaybackState(boundarySong.Id, true, 420, LiveRoom.Now());
        await emptyMusicLifecycle.ProcessEmptyMusicRoomsAsync(default);
        Check(musicLive.Playback.ItemId == afterEmptySong.Id &&
              !(await botRooms.GetQueueAsync(musicSnapshot.RoomId)).Any(item => item.Id == boundarySong.Id),
            "an empty room removes the finished track and starts the next eligible queue item");

        musicLive.Playback = new PlaybackState(afterEmptySong.Id, true, 420, LiveRoom.Now());
        await emptyMusicLifecycle.ProcessEmptyMusicRoomsAsync(default);
        Check(musicLive.Playback.ItemId is null &&
              !(await botRooms.GetQueueAsync(musicSnapshot.RoomId)).Any(item => item.Id == afterEmptySong.Id),
            "an empty room removes the final track when its duration elapses");
    }
    var ordinaryRoom = (AdminPublicRoom)((OkObjectResult)await botRoomsAdmin.Create(new("Ordinary YouTube", 4, true, "youtube"))).Value!;
    await realJoin.JoinRoom(ordinaryRoom.JoinCode, "Human");
    var ordinarySong = await realJoin.AddToQueue("https://www.youtube.com/watch?v=longlonglng");
    try { await realJoin.TrackEnded(ordinarySong.Id); throw new Exception("public room song ended early"); }
    catch (HubException exception) when (exception.Message.Contains("henüz bitmedi")) { }
    try { await realJoin.Next(ordinarySong.Id); throw new Exception("ordinary listener skipped a public room song"); }
    catch (HubException exception) when (exception.Message.Contains("kurucu ve moderatörler")) { }
    var ordinaryLive = botPresence.Rooms.Single(room => room.Id == ordinaryRoom.Id);
    ordinaryLive.Playback = new PlaybackState(ordinarySong.Id, false, 421, LiveRoom.Now());
    try { await realJoin.TrackEnded(ordinarySong.Id); throw new Exception("paused public room song ended"); }
    catch (HubException exception) when (exception.Message.Contains("henüz bitmedi")) { }
    ordinaryLive.Playback = new PlaybackState(ordinarySong.Id, true, 421, LiveRoom.Now());
    await realJoin.TrackEnded(ordinarySong.Id);
    Check((await botRooms.GetQueueAsync(ordinaryRoom.Id)).Single(item => item.Id == ordinarySong.Id).Played,
        "other YouTube rooms continue keeping played queue entries");
    await realJoin.LeaveRoom();
    await socialFeatures.SetAsync(SocialFeatureSettings.Gold, goldBeforeMusicRoomTests);
    var botCallRegistry = new PrivateCallRegistry();
    botCallRegistry.Connect(humanAccount, "bot-call-human");
    var botCallHub = new PrivateCallHub(botCallRegistry, botDatabase, botFeatures, botWallet,
        NullLogger<PrivateCallHub>.Instance, botPresence, moderation)
    {
        Context = new TestContext("bot-call-human", new ClaimsPrincipal(new ClaimsIdentity([
            new Claim(ClaimTypes.NameIdentifier, humanAccount.ToString())
        ], "test"))),
        Clients = new TestCallerClients(botHubContext.Proxy),
        Groups = botHubContext.Groups
    };
    var botCallId = Guid.NewGuid();
    Check(await botCallHub.StartWithTariff(botCallId, targetId, 10, 0) &&
          botCallRegistry.IsInCall(humanAccount) && await botWallet.GetBalanceAsync(humanAccount) == 0,
        "a present bot can be called for free and leaves the call unanswered");
    await botCallHub.End(botCallId);
    var greetings = new LiveRoom(Guid.NewGuid(), true, false, null, false)
    {
        Bots = [new RoomBot("first", "First", "cat"), new RoomBot("second", "Second", "fox")]
    };
    Check(greetings.ReplyToGreeting("Nasılsınız?") is null &&
          greetings.ReplyToGreeting("Selam!") is { ConnectionId: "first", Text: "Aleykümselam" } &&
          greetings.ReplyToGreeting("Merhaba herkese") is { ConnectionId: "second", Text: "Merhaba" } &&
          greetings.ReplyToGreeting("selamlaşmak") is null,
        "bots take turns responding only to greetings");
    Check(await botController.Set(new(true, 100), default) is OkObjectResult &&
          (await botService.GetOverviewAsync()).Bots.Length == 100,
        "admin can increase the active bot count to one hundred");
    Check(await botController.Set(new(true, 3), default) is OkObjectResult &&
          (await botService.GetOverviewAsync()).Bots.Length == 3,
        "admin can reduce the active bot count");
    Check(await botController.Set(new(false, 3), default) is OkObjectResult &&
          (await botService.GetOverviewAsync()).Bots.Length == 0 &&
          botPresence.Rooms.All(room => room.Bots.Length == 0) &&
          await botService.GetSettingsAsync() == new PublicRoomBotSettings(false, 3) &&
          botHubContext.Proxy.Events.Contains("roomListenersChanged") &&
          !botHubContext.Proxy.Events.Contains("roomBotsChanged"),
        "disabling bots immediately clears rooms, broadcasts and persists settings");
    var storedBotProfiles = await botDatabase.GetAsync<Dictionary<string, RoomBot>>("publicRoomBotProfiles");
    var restartedBotService = new PublicRoomBots(botDatabase, botServices.GetRequiredService<IServiceScopeFactory>(),
        botPresence, botHubContext, NullLogger<PublicRoomBots>.Instance);
    await restartedBotService.SetSettingsAsync(new(true, 3));
    Check((await restartedBotService.GetOverviewAsync()).Bots.All(bot => storedBotProfiles!.ContainsKey(bot.Id)),
        "bot identities survive service restarts");

    var privateBots = new PrivateRoomBots(botDatabase, botServices.GetRequiredService<IServiceScopeFactory>(),
        botPresence, NullLogger<PrivateRoomBots>.Instance, botHubContext);
    var privateBotsController = new PrivateRoomBotsController(privateBots, moderation);
    As(privateBotsController, other);
    Check(await privateBotsController.Get(default) is ForbidResult &&
          await privateBotsController.Open(new(8, 2), default) is ForbidResult &&
          await privateBotsController.RefreshAvatars(default) is ForbidResult,
        "only admins can manage private bot rooms");
    As(privateBotsController, admin);
    var privateDefaults = await privateBots.GetAsync();
    Check(privateDefaults.Settings == new PrivateBotRoomSettings() && !privateDefaults.Settings.Enabled &&
          privateDefaults.State.NextOpenAt >= LiveRoom.Now() + 29 * 60_000L &&
          privateDefaults.State.NextOpenAt <= LiveRoom.Now() + 120 * 60_000L &&
          JsonSerializer.Deserialize<PrivateBotRoomState>("""{"nextOpenAt":1}""", new JsonSerializerOptions(JsonSerializerDefaults.Web))!.Rooms.Length == 0,
        "private bot room scheduling defaults to off while retaining its configured schedule");
    await privateBots.SetAsync(new(false));
    var botPrivateRoom = await privateBots.OpenAsync(8, 2);
    var privateRecord = await botDatabase.GetAsync<FirebaseRoomRecord>($"rooms/{botPrivateRoom.Id:N}");
    var privateRoomPreview = botPresence.GetVoicePreview(botPrivateRoom.Id);
    Check(privateRecord is { IsPublic: true, IsLocked: true, IsClosed: false } &&
          privateRoomPreview is { VoiceCount: 8, ListenerCount: 2 } &&
          botPresence.GetPrivateRoomParticipants(botPrivateRoom.Id).Count == 8 &&
          botPrivateRoom.ClosesAt - botPrivateRoom.OpenedAt is >= 3_600_000L and <= 21_600_000L &&
          !botPrivateRoom.Speakers.Concat(botPrivateRoom.Listeners).Any(storedBotProfiles!.ContainsKey),
        "locked private bot rooms use a separate pool and the requested counts and duration");
    As(botRoomsController, other);
    var groupCards = (RoomSummaryDto[])((OkObjectResult)(await botRoomsController.Groups()).Result!).Value!;
    var botPrivateCard = groupCards.Single(room => room.Id == botPrivateRoom.Id);
    var privateSerialized = JsonSerializer.Serialize(botPrivateCard);
    var privateProfiles = await botDatabase.GetAsync<Dictionary<string, RoomBot>>("privateRoomBotProfiles");
    Check(botPrivateCard is { IsLocked: true, VoiceCount: 8, ListenerCount: 2 } &&
          botPrivateCard.OwnerExpiresAt == botPrivateRoom.ClosesAt &&
          botPrivateRoom.Listeners.All(id => !privateSerialized.Contains(privateProfiles![id].DisplayName, StringComparison.Ordinal)),
        "private room cards show speakers but do not expose listeners");
    await privateBots.UpdateAsync(botPrivateRoom.Id, 20, 10);
    Check(botPresence.GetVoicePreview(botPrivateRoom.Id) is { VoiceCount: 20, ListenerCount: 10 } &&
          (await privateBots.GetAsync()).State.Rooms.Single().Speakers[0] == botPrivateRoom.Speakers[0],
        "admin can update private bot counts without changing the owner");
    privateProfiles = await botDatabase.GetAsync<Dictionary<string, RoomBot>>("privateRoomBotProfiles");
    var activePrivateBotIds = (await privateBots.GetAsync()).State.Rooms.Single().Speakers
        .Concat((await privateBots.GetAsync()).State.Rooms.Single().Listeners).ToArray();
    var originalPrivateAvatars = activePrivateBotIds.ToDictionary(id => id, id => privateProfiles![id].AvatarId);
    var refreshedPrivateOverview = (PrivateBotRoomOverview)((OkObjectResult)
        (await privateBotsController.RefreshAvatars(default))).Value!;
    privateProfiles = await botDatabase.GetAsync<Dictionary<string, RoomBot>>("privateRoomBotProfiles");
    var refreshedPrivateAccountAvatars = new Dictionary<string, string?>();
    foreach (var id in activePrivateBotIds)
        refreshedPrivateAccountAvatars[id] = (await botDatabase.GetAsync<FirebaseAccountRecord>($"accounts/{id}"))?.AvatarId;
    var activePrivateRoom = refreshedPrivateOverview.State.Rooms.Single();
    var livePrivateRoom = botPresence.ForRoom(activePrivateRoom.Id)!;
    Check(activePrivateBotIds.All(id => privateProfiles![id].AvatarId != originalPrivateAvatars[id]) &&
          activePrivateBotIds.All(id => refreshedPrivateAccountAvatars[id] == privateProfiles![id].AvatarId) &&
          livePrivateRoom.BotSpeakers.Concat(livePrivateRoom.Bots).All(bot => bot.AvatarId == privateProfiles![bot.Id].AvatarId) &&
          botHubContext.GroupEvents.Any(item => item.Group == $"room:{activePrivateRoom.Id}" && item.Method == "roomListenersChanged"),
        "admin avatar refresh rotates, persists and broadcasts private bot avatars");
    await privateBots.SetAsync(new(true, 3, 120, 120, 360, 360));
    var restoredPrivatePresence = new RoomPresence();
    var restoredPrivateBots = new PrivateRoomBots(botDatabase, botServices.GetRequiredService<IServiceScopeFactory>(),
        restoredPrivatePresence, NullLogger<PrivateRoomBots>.Instance);
    await restoredPrivateBots.GetAsync();
    Check(restoredPrivatePresence.GetVoicePreview(botPrivateRoom.Id) is { VoiceCount: 20, ListenerCount: 10 },
        "private bot room state survives restart");
    await privateBots.ReconcileAsync(botPrivateRoom.OpenedAt + 59 * 60_000L);
    Check((await privateBots.GetAsync()).State.Rooms.Length == 1, "private bot room stays open at least one hour");
    var botAdminRoomsController = new AdminRoomsController(botRooms, botDatabase, moderation, botPresence, botHubContext, privateBots);
    As(botAdminRoomsController, admin);
    var visibleBotRooms = (AdminManagedRoom[])((OkObjectResult)await botAdminRoomsController.List(default)).Value!;
    Check(visibleBotRooms.Single(room => room.Id == botPrivateRoom.Id) is { RoomType: "bot", OwnerIsBot: true } &&
          await botAdminRoomsController.Close(botPrivateRoom.Id, default) is NoContentResult &&
          (await privateBots.GetAsync()).State.Rooms.Length == 0 &&
          (await botDatabase.GetAsync<FirebaseRoomRecord>($"rooms/{botPrivateRoom.Id:N}"))!.IsClosed &&
          botHubContext.GroupEvents.Any(item => item.Group == $"room:{botPrivateRoom.Id}" && item.Method == "roomClosed"),
        "primary admin can find and close a private bot room from the all-rooms panel");
    await privateBots.SetAsync(new(true, 3, 1, 1, 360, 360));
    for (var attempt = 0; attempt < 4; attempt++)
        await privateBots.ReconcileAsync((await privateBots.GetAsync()).State.NextOpenAt);
    Check((await privateBots.GetAsync()).State.Rooms.Length == 3,
        "automatic scheduling never opens more than three private bot rooms");
    await privateBots.SetAsync(new(false, 3, 1, 1, 360, 360));
    Check((await privateBots.GetAsync()).State.Rooms.Length == 0,
        "private bot rooms close immediately when bot rooms are disabled");
    var orphanBot = Guid.NewGuid();
    var orphanRoomId = Guid.NewGuid();
    const string orphanJoinCode = "BOTROOM1";
    await botDatabase.PatchRootAsync(new Dictionary<string, object?>
    {
        [$"accounts/{orphanBot:N}"] = new FirebaseAccountRecord(orphanBot, "", "", "Atlas7846", "", 0, IsBot: true),
        [$"rooms/{orphanRoomId:N}"] = new FirebaseRoomRecord
        {
            Id = orphanRoomId, Name = "Atlas7846 Odası", JoinCode = orphanJoinCode,
            OwnerAccountId = orphanBot, IsPublic = true, IsLocked = true, MicrophoneSeats = 20
        },
        [$"joinCodes/{orphanJoinCode}"] = orphanRoomId.ToString("N")
    });
    await privateBots.SetAsync(new(false, 3, 1, 1, 360, 360));
    Check((await botDatabase.GetAsync<FirebaseRoomRecord>($"rooms/{orphanRoomId:N}")) is { IsClosed: true, ClosedByAdmin: true } &&
          await botDatabase.GetAsync<string>($"joinCodes/{orphanJoinCode}") is null &&
          (await privateBots.GetAsync()).State.Rooms.Length == 0,
        "disabling private bot rooms closes orphaned bot-owned rooms and releases their join codes");
    var stoppedAt = (await privateBots.GetAsync()).State.NextOpenAt;
    await privateBots.ReconcileAsync(stoppedAt + 1);
    Check((await privateBots.GetAsync()).State.Rooms.Length == 0,
        "disabled private bot room scheduling does not open another room when its timer expires");
    await botDatabase.PatchRootAsync(new Dictionary<string, object?>
    {
        ["settings/privateRoomBots"] = new { enabled = true, maxRooms = 3, minIntervalMinutes = 1,
            maxIntervalMinutes = 1, minDurationMinutes = 360, maxDurationMinutes = 360 },
        ["privateRoomBotState"] = new PrivateBotRoomState(LiveRoom.Now(), [])
    });
    await botDatabase.PatchRootAsync(new Dictionary<string, object?> { ["settings/privateRoomBots/enabledConfigured"] = null });
    var migratedPrivateBots = new PrivateRoomBots(botDatabase, botServices.GetRequiredService<IServiceScopeFactory>(),
        new RoomPresence(), NullLogger<PrivateRoomBots>.Instance);
    Check(!(await migratedPrivateBots.GetAsync()).Settings.Enabled &&
          !(await botDatabase.GetAsync<PrivateBotRoomSettings>("settings/privateRoomBots"))!.Enabled &&
          (await botDatabase.GetAsync<FirebaseRoomRecord>($"rooms/{orphanRoomId:N}"))!.IsClosed,
        "legacy auto-open settings migrate to disabled and stale bot rooms are cleaned on startup");
}
var historyAccount = Guid.NewGuid();
await database.PatchRootAsync(new Dictionary<string, object?>
{
    [$"wallets/{historyAccount:N}"] = new FirebaseWalletRecord
    {
        Transactions = new()
        {
            ["old"] = new("credit", 10, "older", 100),
            ["new"] = new("debit", -1, "newer", 200),
            ["gift-send:example"] = new("debit", -500, "Hediye gönderimi (475 altın alıcıya, 25 altın kesinti)", 300),
            ["gift-refund:example"] = new("credit", 500, "Hediye gönderimi başarısız olduğu için altın iadesi", 400)
        }
    }
});
var paymentsController = new PaymentsController(database, wallet, socialFeatures, new IyzicoCheckoutClient(new HttpClient(), config),
    config, NullLogger<PaymentsController>.Instance);
As(paymentsController, historyAccount);
var walletHistory = (FirebaseWalletTransactionRecord[])((OkObjectResult)(await paymentsController.GetWalletHistory()).Result!).Value!;
Check(walletHistory.Select(entry => entry.Description).SequenceEqual(["Hediye gönderimi başarısız olduğu için altın iadesi", "Hediye gönderimi", "newer", "older"]),
    "wallet history is newest first and hides gift fees without changing refunds");
Check(walletHistory[1].Amount == -500 &&
      (await database.GetAsync<FirebaseWalletRecord>($"wallets/{historyAccount:N}"))!.Transactions["gift-send:example"].Description.Contains("25 altın kesinti"),
    "gift history shows the full debit while retaining the stored transaction details");
var giftSender = Guid.NewGuid();
var giftRecipient = Guid.NewGuid();
var giftOperationId = Guid.NewGuid();
await wallet.CreditAsync(giftSender, 500, "gift-test-funds", "Test bakiyesi");
var giftResult = await wallet.SendGiftAsync(giftSender, giftRecipient, 500, 25, "Deniz", giftOperationId);
var giftRetry = await wallet.SendGiftAsync(giftSender, giftRecipient, 500, 25, "Deniz", giftOperationId);
var reusedGiftOperationRejected = false;
try { await wallet.SendGiftAsync(giftSender, Guid.NewGuid(), 500, 25, "Başka üye", giftOperationId); }
catch (GoldTransactionConflictException) { reusedGiftOperationRejected = true; }
var secondGiftSender = Guid.NewGuid();
await wallet.CreditAsync(secondGiftSender, 500, "second-gift-test-funds", "Test bakiyesi");
await wallet.SendGiftAsync(secondGiftSender, giftRecipient, 500, 25, "Deniz", giftOperationId);
As(paymentsController, giftSender);
walletHistory = (FirebaseWalletTransactionRecord[])((OkObjectResult)(await paymentsController.GetWalletHistory()).Result!).Value!;
Check(walletHistory.Any(entry => entry.Description == "Deniz kişisine hediye" && entry.Amount == -500) &&
      giftResult.RecipientAmount == 475 && giftRetry.SenderBalance == giftResult.SenderBalance &&
      await wallet.GetBalanceAsync(giftRecipient) == 950 && reusedGiftOperationRejected,
    "gift retries transfer once and operation IDs stay bound to sender and recipient");
As(paymentsController, Guid.NewGuid());
walletHistory = (FirebaseWalletTransactionRecord[])((OkObjectResult)(await paymentsController.GetWalletHistory()).Result!).Value!;
Check(walletHistory.Length == 0, "wallet history only returns the signed-in account's transactions");
var settingsCalls = new PrivateCallRegistry();
var settingsCallHub = new TestPrivateCallHubContext();
var socialController = new SocialFeaturesController(socialFeatures, settingsCalls, moderation, hub, settingsCallHub, avatars, presence);
var karaokeFeaturePresence = new RoomPresence();
var karaokeFeatureRoom = karaokeFeaturePresence.GetOrCreate(Guid.NewGuid(), true, true, Guid.NewGuid(), false);
karaokeFeatureRoom.KaraokeMode = true;
karaokeFeatureRoom.CinemaMode = true;
karaokeFeatureRoom.CinemaSeats["feature-singer"] = 0;
karaokeFeatureRoom.KaraokeSingerConnectionId = "feature-singer";
karaokeFeatureRoom.Members["feature-singer"] = new LiveMember("feature-singer", "Singer", true, false, false, Guid.NewGuid(),
    ExpiresAt: LiveRoom.Now() + 300_000);
var karaokeFeatureController = new SocialFeaturesController(socialFeatures, settingsCalls, moderation, hub, settingsCallHub, avatars, karaokeFeaturePresence);
As(karaokeFeatureController, admin);
var youtubeFeatureWasEnabled = await socialFeatures.IsEnabledAsync(SocialFeatureSettings.RoomYouTube);
await karaokeFeatureController.Set(SocialFeatureSettings.RoomYouTube, new(false), default);
Check(!karaokeFeatureRoom.CanUseYouTube && !karaokeFeatureRoom.KaraokeMode &&
      karaokeFeatureRoom.KaraokeSingerConnectionId is null && !karaokeFeatureRoom.CinemaMode &&
      karaokeFeatureRoom.Members["feature-singer"] is { Mic: true, SeatIndex: not null },
    "globally disabling YouTube clears karaoke and restores occupied voice seats");
await karaokeFeatureController.Set(SocialFeatureSettings.RoomYouTube, new(youtubeFeatureWasEnabled), default);
Check(!await socialFeatures.IsEnabledAsync(SocialFeatureSettings.VsRoomsTab) &&
      !(await socialFeatures.GetAsync())[SocialFeatureSettings.VsRoomsTab],
    "VS rooms tab defaults to hidden even when other settings exist");
As(socialController, other);
Check(await socialController.Set(SocialFeatureSettings.VsRoomsTab, new(true), default) is ForbidResult,
    "non-admins cannot enable the VS rooms tab");
var vsButtonsAdmin = Guid.NewGuid();
await SetAdminFixtureAsync(database, vsButtonsAdmin, "buttons");
As(socialController, vsButtonsAdmin);
var vsEvents = hub.Proxy.Events.Count(name => name == "socialFeaturesChanged");
Check(await socialController.Set(SocialFeatureSettings.VsRoomsTab, new(true), default) is OkObjectResult &&
      (await new SocialFeatureSettings(database).GetAsync())[SocialFeatureSettings.VsRoomsTab] &&
      hub.Proxy.Events.Count(name => name == "socialFeaturesChanged") == vsEvents + 1,
    "button administrators can enable and broadcast the persistent VS tab setting");
Check(await socialController.Set(SocialFeatureSettings.VsRoomsTab, new(false), default) is OkObjectResult &&
      !await new SocialFeatureSettings(database).IsEnabledAsync(SocialFeatureSettings.VsRoomsTab),
    "button administrators can hide the VS tab again");
await database.PatchRootAsync(new Dictionary<string, object?> { [$"customRoles/accounts/{vsButtonsAdmin:N}"] = null });
Check(!await socialFeatures.IsEnabledAsync(SocialFeatureSettings.ModernAppearance) &&
      !(await socialFeatures.GetAsync())[SocialFeatureSettings.ModernAppearance],
    "modern appearance is disabled by default");
As(socialController, other);
Check(await socialController.Set(SocialFeatureSettings.ModernAppearance, new(true), default) is ForbidResult,
    "non-admins cannot enable modern appearance");
As(socialController, admin);
var appearanceEvents = hub.Proxy.Events.Count(name => name == "socialFeaturesChanged");
Check(await socialController.Set(SocialFeatureSettings.ModernAppearance, new(true), default) is OkObjectResult &&
      await new SocialFeatureSettings(database).IsEnabledAsync(SocialFeatureSettings.ModernAppearance) &&
      hub.Proxy.Events.Count(name => name == "socialFeaturesChanged") == appearanceEvents + 1,
    "modern appearance setting persists and is broadcast");
Check(await socialController.Set(SocialFeatureSettings.ModernAppearance, new(false), default) is OkObjectResult &&
      !await new SocialFeatureSettings(database).IsEnabledAsync(SocialFeatureSettings.ModernAppearance),
    "modern appearance can be disabled again");
var appearanceThemeAdmin = Guid.NewGuid();
var appearanceSocialAdmin = Guid.NewGuid();
await SetAdminFixtureAsync(database, appearanceThemeAdmin, "themes");
await SetAdminFixtureAsync(database, appearanceSocialAdmin, "social");
As(socialController, appearanceSocialAdmin);
Check(await socialController.Set(SocialFeatureSettings.ModernAppearance, new(true), default) is ForbidResult,
    "social permission alone cannot manage modern appearance");
As(socialController, appearanceThemeAdmin);
Check(await socialController.Set(SocialFeatureSettings.ModernAppearance, new(true), default) is OkObjectResult &&
      await socialController.Set(SocialFeatureSettings.ModernAppearance, new(false), default) is OkObjectResult,
    "delegated theme administrators can manage modern appearance");
await database.PatchRootAsync(new Dictionary<string, object?>
{
    [$"customRoles/accounts/{appearanceThemeAdmin:N}"] = null,
    [$"customRoles/accounts/{appearanceSocialAdmin:N}"] = null
});
Check(await socialFeatures.GetDailyRoomUsageLimitsAsync() == new DailyRoomUsageLimits(10, 5),
    "daily room usage limits retain the existing default values");
Check(await socialFeatures.GetDailyFriendRequestLimitAsync() == 0, "friend request allowance defaults to zero");
As(socialController, other);
Check(await socialController.SetFriendRequestLimit(new(1), default) is ForbidResult,
    "non-admin cannot change friend request allowance");
Check(await socialController.SetDailyRoomUsageLimits(new(1, 1), default) is ForbidResult,
    "non-admin cannot change daily room usage limits");
As(socialController, admin);
Check(await socialController.SetFriendRequestLimit(new(-1), default) is BadRequestObjectResult &&
      await socialController.SetFriendRequestLimit(new(1), default) is OkObjectResult &&
      await new SocialFeatureSettings(database).GetDailyFriendRequestLimitAsync() == 1,
    "admin can configure a valid persistent friend request allowance");
Check(await socialController.SetDailyRoomUsageLimits(new(-1, 1), default) is BadRequestObjectResult &&
      await socialController.SetDailyRoomUsageLimits(new(1, 0), default) is OkObjectResult &&
      await socialFeatures.GetDailyRoomUsageLimitsAsync() == new DailyRoomUsageLimits(1, 0),
    "admin can configure validated persistent daily room usage limits");
var limitedUsageAccount = Guid.NewGuid();
await wallet.CreditAsync(limitedUsageAccount, 10, "daily-room-limit-test", "Test bakiyesi");
await socialFeatures.SetOperationTariffsAsync(new OperationTariffs(VoiceEntry: 2, TimeExtension: 3));
await usage.RecordVoiceJoinAsync(limitedUsageAccount);
await usage.RecordVoiceJoinAsync(limitedUsageAccount, expectedPrice: 2);
await usage.RecordTimeExtensionAsync(limitedUsageAccount, expectedPrice: 3);
Check(await wallet.GetBalanceAsync(limitedUsageAccount) == 5 &&
      (await usage.GetTodayUsageAsync(limitedUsageAccount)) is { PublicRoomJoins: 2, TimeExtensions: 1 },
    "configured daily limits are enforced for voice entry and time-extension charges");
var roomRightsController = new RoomCardsController(roomCards, usage, socialFeatures, moderation, database, hub);
As(roomRightsController, limitedUsageAccount);
var configuredRights = JsonSerializer.SerializeToElement(
    ((OkObjectResult)await roomRightsController.Rights(default)).Value);
Check(configuredRights.GetProperty("voiceRemaining").GetInt32() == 0 &&
      configuredRights.GetProperty("extensionsRemaining").GetInt32() == 0,
    "room rights report remaining usage from the configured daily limits");
var cardExtensionPayment = await wallet.ReserveCardTimeExtensionAsync(Guid.NewGuid(),
    new FirebaseCardTimeExtensionOperation(Guid.NewGuid(), limitedUsageAccount, limitedUsageAccount, 4, 4,
        GoldWalletService.TurkeyDay()));
Check(cardExtensionPayment.Amount == 4 && cardExtensionPayment.UsageCount == 2 &&
      await wallet.GetBalanceAsync(limitedUsageAccount) == 1,
    "card-room time extensions apply the configured daily allowance before charging");
await socialFeatures.SetOperationTariffsAsync(new OperationTariffs());
await socialFeatures.SetDailyRoomUsageLimitsAsync(new DailyRoomUsageLimits());
var allowanceOwner = Guid.NewGuid();
var allowanceTarget = Guid.NewGuid();
var paidTarget = Guid.NewGuid();
var allowanceRoom = presence.GetOrCreate(Guid.NewGuid(), true, false, null, false);
allowanceRoom.Members["allowance-owner"] = new LiveMember("allowance-owner", "Owner", false, false, false, allowanceOwner);
allowanceRoom.Members["allowance-target"] = new LiveMember("allowance-target", "Target", false, false, false, allowanceTarget);
allowanceRoom.Members["paid-target"] = new LiveMember("paid-target", "Target 2", false, false, false, paidTarget);
await database.PatchRootAsync(new Dictionary<string, object?>
{
    [$"accounts/{allowanceOwner:N}"] = new FirebaseAccountRecord(allowanceOwner, "", "", "Owner", "", 0),
    [$"accounts/{allowanceTarget:N}"] = new FirebaseAccountRecord(allowanceTarget, "", "", "Target", "", 0),
    [$"accounts/{paidTarget:N}"] = new FirebaseAccountRecord(paidTarget, "", "", "Target 2", "", 0),
    [$"wallets/{allowanceOwner:N}"] = new FirebaseWalletRecord { Balance = 3 }
});
await socialFeatures.SetTariffAsync(SocialFeatureSettings.FriendRequests, new SocialTariff(2, null));
var allowanceFriends = new FriendsController(database, presence, hub, socialFeatures,
    new SocialOperations(database, wallet, hub, socialFeatures), settingsCalls, moderation);
As(allowanceFriends, allowanceOwner);
((ClaimsIdentity)allowanceFriends.User.Identity!).AddClaim(new Claim("username_unique", "true"));
var allowanceOperation = Guid.NewGuid();
Check(((TargetSocialTariffs)((OkObjectResult)await allowanceFriends.GetTargetTariffs(allowanceTarget, allowanceRoom.Id)).Value!).FriendRequests.Price == 0 &&
      await allowanceFriends.Add(new(allowanceRoom.Id, allowanceTarget, allowanceOperation, 0)) is AcceptedResult &&
      await allowanceFriends.Add(new(allowanceRoom.Id, allowanceTarget, allowanceOperation, 0)) is AcceptedResult &&
      (await wallet.GetTodayUsageAsync(allowanceOwner))?.FriendRequests == 1 &&
      await wallet.GetBalanceAsync(allowanceOwner) == 3,
    "free request consumes exactly one allowance even when retried");
Check(((TargetSocialTariffs)((OkObjectResult)await allowanceFriends.GetTargetTariffs(paidTarget, allowanceRoom.Id)).Value!).FriendRequests.Price == 2 &&
      await allowanceFriends.Add(new(allowanceRoom.Id, paidTarget, Guid.NewGuid(), 0)) is ConflictObjectResult &&
      await allowanceFriends.Add(new(allowanceRoom.Id, paidTarget, Guid.NewGuid(), 2)) is AcceptedResult &&
      await wallet.GetBalanceAsync(allowanceOwner) == 1,
    "exhausted allowance requires confirmed tariff and charges it once");
var allowanceRights = new RoomCardsController(roomCards, usage, socialFeatures, moderation, database, hub);
As(allowanceRights, allowanceOwner);
var rightsJson = JsonSerializer.SerializeToNode(((OkObjectResult)await allowanceRights.Rights(default)).Value)!;
Check(rightsJson["friendRequestsRemaining"]!.GetValue<int>() == 0 &&
      !rightsJson["friendRequestsUnlimited"]!.GetValue<bool>(),
    "profile rights report the actual remaining friend request allowance");
var bonusTarget = Guid.NewGuid();
allowanceRoom.Members["bonus-target"] = new LiveMember("bonus-target", "Bonus", false, false, false, bonusTarget);
await database.PatchRootAsync(new Dictionary<string, object?>
{
    [$"accounts/{bonusTarget:N}"] = new FirebaseAccountRecord(bonusTarget, "", "", "Bonus", "", 0)
});
await wallet.GrantBulkRightsAsync(allowanceOwner, Guid.NewGuid(), new(GoldWalletService.TurkeyDay(), 0, 0, 1, 0));
rightsJson = JsonSerializer.SerializeToNode(((OkObjectResult)await allowanceRights.Rights(default)).Value)!;
var bonusOperation = Guid.NewGuid();
Check(rightsJson["friendRequestsRemaining"]!.GetValue<int>() == 1 &&
      ((TargetSocialTariffs)((OkObjectResult)await allowanceFriends.GetTargetTariffs(bonusTarget, allowanceRoom.Id)).Value!).FriendRequests.Price == 0 &&
      await allowanceFriends.Add(new(allowanceRoom.Id, bonusTarget, bonusOperation, 0)) is AcceptedResult &&
      await allowanceFriends.Add(new(allowanceRoom.Id, bonusTarget, bonusOperation, 0)) is AcceptedResult &&
      await wallet.GetBalanceAsync(allowanceOwner) == 1,
    "bulk friend allowance affects the real tariff and is consumed once on retry");
await socialFeatures.SetAsync(SocialFeatureSettings.Gold, false);
rightsJson = JsonSerializer.SerializeToNode(((OkObjectResult)await allowanceRights.Rights(default)).Value)!;
Check(rightsJson["friendRequestsUnlimited"]!.GetValue<bool>() &&
      ((TargetSocialTariffs)((OkObjectResult)await allowanceFriends.GetTargetTariffs(paidTarget, allowanceRoom.Id)).Value!).FriendRequests.Price == 0,
    "disabling gold makes friend requests unlimited without changing the configured allowance");
await socialFeatures.SetAsync(SocialFeatureSettings.Gold, true);
var raceAccount = Guid.NewGuid();
var raceOperation = Guid.NewGuid();
var raceTarget = Guid.NewGuid();
await wallet.ReserveFriendRequestAllowanceAsync(raceAccount, raceOperation, raceTarget, GoldWalletService.TurkeyDay(), 1);
await wallet.ReserveFriendRequestAllowanceAsync(raceAccount, raceOperation, raceTarget, GoldWalletService.TurkeyDay(), 1);
try
{
    await wallet.ReserveFriendRequestAllowanceAsync(raceAccount, Guid.NewGuid(), Guid.NewGuid(), GoldWalletService.TurkeyDay(), 1);
    throw new Exception("exhausted allowance was reserved");
}
catch (FriendRequestAllowanceChangedException) { }
await wallet.RefundFriendRequestAllowanceAsync(raceAccount, raceOperation);
await wallet.RefundFriendRequestAllowanceAsync(raceAccount, raceOperation);
Check((await wallet.GetTodayUsageAsync(raceAccount))?.FriendRequests == 0,
    "failed friend request allowance can be refunded idempotently");
var cancelledOperation = Guid.NewGuid();
var cancelledTarget = Guid.NewGuid();
await wallet.ReserveFriendRequestAllowanceAsync(raceAccount, cancelledOperation, cancelledTarget, GoldWalletService.TurkeyDay(), 1);
await database.PatchRootAsync(new Dictionary<string, object?> { [$"friendships/{raceAccount:N}/{cancelledTarget:N}"] = true });
try
{
    await new SocialOperations(database, wallet, hub, socialFeatures).ProcessAsync(new SocialOperation(
        cancelledOperation, raceAccount, cancelledTarget, SocialFeatureSettings.FriendRequests, 0,
        "Owner", "Target", DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(),
        FriendAllowanceDay: GoldWalletService.TurkeyDay(), FriendAllowanceLimit: 1));
    throw new Exception("invalid friend request succeeded");
}
catch (InvalidOperationException exception) when (exception.Message.StartsWith("Sosyal işlem artık")) { }
Check((await wallet.GetTodayUsageAsync(raceAccount))?.FriendRequests == 0,
    "invalid pending friend request restores its reserved allowance");
await socialFeatures.SetDailyFriendRequestLimitAsync(0);
await socialFeatures.SetTariffAsync(SocialFeatureSettings.FriendRequests, new SocialTariff(0, null));
var defaultGifts = await socialFeatures.GetGiftsAsync();
Check(defaultGifts.Length == 20 && defaultGifts.Select(gift => gift.Id).Distinct().Count() == 20 &&
      new[] { 2, 5, 10 }.All(amount => defaultGifts.Any(gift => gift.Amount == amount && gift.Fee == 0)),
    "twenty unique gifts include 2, 5 and 10 gold defaults");
GiftTariffRequest[] GiftRequests(IEnumerable<GiftTariff> gifts) =>
    gifts.Select(gift => new GiftTariffRequest(gift.Id, gift.Name, gift.Amount, gift.Fee)).ToArray();
As(socialController, other);
Check(await socialController.SetGifts(GiftRequests(defaultGifts), default) is ForbidResult,
    "non-admin cannot change gift tariffs");
As(socialController, admin);
var invalidGiftFee = GiftRequests(defaultGifts);
invalidGiftFee[0] = invalidGiftFee[0] with { Fee = invalidGiftFee[0].Amount };
var missingGiftFee = GiftRequests(defaultGifts);
missingGiftFee[0] = missingGiftFee[0] with { Fee = null };
var duplicateGift = GiftRequests(defaultGifts);
duplicateGift[0] = duplicateGift[1];
Check(await socialController.SetGifts(invalidGiftFee, default) is BadRequestObjectResult &&
      await socialController.SetGifts(missingGiftFee, default) is BadRequestObjectResult &&
      await socialController.SetGifts(duplicateGift, default) is BadRequestObjectResult &&
      await socialController.SetGifts(GiftRequests(defaultGifts.Skip(1)), default) is BadRequestObjectResult,
    "missing, duplicate and invalid gift tariffs are rejected");
var configuredGifts = defaultGifts.Select(gift => gift.Id == "flower" ? gift with { Amount = 13, Fee = 3 } : gift).ToArray();
await socialFeatures.SetAsync(SocialFeatureSettings.Gold, false);
Check(await socialController.SetGifts(GiftRequests(configuredGifts), default) is OkObjectResult &&
      (await new SocialFeatureSettings(database).GetGiftsAsync()).Single(gift => gift.Id == "flower") is { Amount: 13, Fee: 3 } &&
      hub.Proxy.Events.Contains("socialFeaturesChanged"),
    "gift prices and fixed fees persist and notify while gold is disabled");
await socialFeatures.SetAsync(SocialFeatureSettings.Gold, true);
var giftingSender = Guid.NewGuid();
var giftingRecipient = Guid.NewGuid();
var giftingRoom = presence.GetOrCreate(Guid.NewGuid(), true, false, null, false);
giftingRoom.Members["gifting-sender"] = new LiveMember("gifting-sender", "Sender", false, false, false, giftingSender);
giftingRoom.Members["gifting-recipient"] = new LiveMember("gifting-recipient", "Recipient", false, false, false, giftingRecipient);
presence.Track("gifting-sender", giftingRoom.Id);
var giftingHub = new RoomHub(rooms, presence, usage, wallet, moderation, games, tabooCards, avatars, privateCalls, socialFeatures, activityPayments, okey101Settings, okey101Matchmaking, durationPolicy)
{
    Context = new TestContext("gifting-sender"),
    Clients = new TestCallerClients(hub.Proxy)
};
await wallet.CreditAsync(giftingSender, 100, "gift-config-test", "Test");
foreach (var amount in new[] { 2, 5, 10 })
{
    var gift = configuredGifts.Single(item => item.Amount == amount);
    await giftingHub.SendGift("gifting-recipient", gift.Id, gift.Amount, gift.Fee);
}
await giftingHub.SendGift("gifting-recipient", "flower", 13, 3);
Check(await wallet.GetBalanceAsync(giftingSender) == 70 && await wallet.GetBalanceAsync(giftingRecipient) == 27,
    "low-value and configured gifts debit their price and credit the configured remainder");
Check(hub.Proxy.Arguments.Any(item => item.Method == "roomGiftReceived" &&
      item.Args.Single() is { } giftEffect &&
      giftEffect.GetType().GetProperty("TargetConnectionId")?.GetValue(giftEffect)?.ToString() == "gifting-recipient" &&
      giftEffect.GetType().GetProperty("GiftId")?.GetValue(giftEffect)?.ToString() == "flower"),
    "gift transfer broadcasts the flower effect to the recipient card");
Check(giftingRoom.Chat.Last().Text == "Sender, Recipient kişisine 13 altınlık hediye gönderdi.",
    "gift announcement shows its full value rather than the recipient's net amount");
foreach (var (id, amount, fee) in new[] { ("flower", 25, 3), ("flower", 13, 1), ("unknown", 13, 3) })
{
    try { await giftingHub.SendGift("gifting-recipient", id, amount, fee); throw new Exception("invalid gift confirmation accepted"); }
    catch (HubException) { }
}
await socialFeatures.ChangeGate.WaitAsync();
var pendingGift = giftingHub.SendGift("gifting-recipient", "flower", 13, 3);
await socialFeatures.SetGiftsAsync(configuredGifts.Select(gift => gift.Id == "flower" ? gift with { Amount = 14 } : gift).ToArray());
socialFeatures.ChangeGate.Release();
try { await pendingGift; throw new Exception("gift accepted after concurrent price change"); }
catch (HubException) { }
Check(await wallet.GetBalanceAsync(giftingSender) == 70 && await wallet.GetBalanceAsync(giftingRecipient) == 27,
    "stale prices, stale fees, unknown gifts and concurrent changes never transfer gold");
await socialFeatures.SetGiftsAsync(defaultGifts);
As(socialController, other);
var defaultFeatures = await socialFeatures.GetAsync();
Check(defaultFeatures.Where(item => item.Key is not (SocialFeatureSettings.ScreenShare or SocialFeatureSettings.ModernAppearance or SocialFeatureSettings.GoldPurchase or SocialFeatureSettings.VsRoomsTab)).All(item => item.Value) &&
      !defaultFeatures[SocialFeatureSettings.ScreenShare] &&
      !defaultFeatures[SocialFeatureSettings.ModernAppearance] &&
      await socialFeatures.IsEnabledAsync(SocialFeatureSettings.RoomLock) &&
      !await socialFeatures.IsEnabledAsync(SocialFeatureSettings.ScreenShare),
    "room lock defaults to visible and screen sharing to hidden, including with existing settings");
Check(await socialFeatures.GetCallDurationAsync() is null,
    "private calls default to unlimited duration");
Check(await socialController.Set(SocialFeatureSettings.Calls, new(false), default) is ForbidResult,
    "non-admin cannot change social features");
Check(await socialController.Set(SocialFeatureSettings.RoomLock, new(false), default) is ForbidResult &&
      await socialController.Set(SocialFeatureSettings.ScreenShare, new(true), default) is ForbidResult,
    "non-admin cannot change room feature visibility");
Check(await socialController.SetCallDuration(new(5), default) is ForbidResult,
    "non-admin cannot change call duration");
Check(await socialController.SetTariff(SocialFeatureSettings.Pokes, new(1, null), default) is ForbidResult,
    "non-admin cannot set social tariffs");
Check(await socialController.SetOperationTariffs(new(1, 2, 3, 4, 5, 6, 0, 0, 0, 0, 0, 0, 0, 0, 0), default) is ForbidResult,
    "non-admin cannot change operation tariffs");
As(socialController, admin);
Check(await socialController.SetOperationTariffs(new(1, 2, 3, 4, 5, -1, 0, 0, 0, 0, 0, 0, 0, 0, 0), default) is BadRequestObjectResult,
    "invalid operation tariffs are rejected");
Check(await socialController.SetOperationTariffs(new(1, 2, 3, 4, 5, 6, 0, 0, 0, 0, 0, 0, 0, 0, 0), default) is OkObjectResult &&
      ((OperationTariffs)((OkObjectResult)await socialController.GetOperationTariffs(default)).Value!) == new OperationTariffs() &&
      ((OperationTariffs)((OkObjectResult)await socialController.GetAdminOperationTariffs(default)).Value!).RoomCreation == 6,
    "administrators see their free prices while the settings retain configured prices");
As(socialController, other);
Check(((OperationTariffs)((OkObjectResult)await socialController.GetOperationTariffs(default)).Value!).RoomCreation == 6,
    "configured operation prices apply to other accounts");
await socialFeatures.SetOperationTariffsAsync(new OperationTariffs());
var creationOwner = Guid.NewGuid();
await database.PatchRootAsync(new Dictionary<string, object?>
{
    [$"wallets/{creationOwner:N}"] = new FirebaseWalletRecord { Balance = 10 },
    [$"accounts/{creationOwner:N}"] = new FirebaseAccountRecord(creationOwner, "", "", "Creator", "", 0)
});
var creationId = Guid.NewGuid();
var creationRequest = new CreateRoomRequest("Paid room", "Creator", creationOwner,
    IsPublic: true, OperationId: creationId, ExpectedPrice: 3);
var creation = new RoomCreationOperation(creationId, creationOwner, 3, creationRequest, 1);
var paidCreated = await creationPayments.ExecuteAsync(creation);
Check((await creationPayments.ExecuteAsync(creation)).Id == paidCreated.Id && await wallet.GetBalanceAsync(creationOwner) == 7,
    "retrying a paid room creation does not create or charge twice");
try { await creationPayments.ExecuteAsync(creation with { Request = creationRequest with { Name = "Different" } }); throw new Exception("changed room request accepted"); }
catch (GoldTransactionConflictException) { Console.WriteLine("PASS paid room creation rejects conflicting retries"); }
var failedId = Guid.NewGuid();
var invalidCreation = new RoomCreationOperation(failedId, creationOwner, 3,
    creationRequest with { OperationId = failedId, IsPublic = false, PublicSeatCount = 1 }, 1);
try { await creationPayments.ExecuteAsync(invalidCreation); throw new Exception("invalid room created"); }
catch (ArgumentException) { Check(await wallet.GetBalanceAsync(creationOwner) == 7, "invalid paid room creation is refunded"); }
var recoveryOwner = Guid.NewGuid();
var recoveryId = Guid.NewGuid();
await database.PatchRootAsync(new Dictionary<string, object?>
{
    [$"wallets/{recoveryOwner:N}"] = new FirebaseWalletRecord { Balance = 5 }
});
var recoveryRequest = new CreateRoomRequest("Recover", "Creator", recoveryOwner, IsPublic: true,
    OperationId: recoveryId, ExpectedPrice: 3);
var recoveryOperation = new RoomCreationOperation(recoveryId, recoveryOwner, 3, recoveryRequest, 1);
await database.TryCreateAsync($"roomCreationPayments/{recoveryOwner:N}/{recoveryId:N}", recoveryOperation);
await wallet.DebitAsync(recoveryOwner, 3, $"room-creation:{recoveryId:N}", "Oda oluşturma");
var recoveredRoom = await rooms.CreateAsync(recoveryRequest);
Check((await creationPayments.ProcessAsync(recoveryOperation)).Id == recoveredRoom.Id &&
      await wallet.GetBalanceAsync(recoveryOwner) == 2, "room creation recovery finishes an already created room without another debit");
var interruptedOwner = Guid.NewGuid();
var interruptedId = Guid.NewGuid();
await database.TryCreateAsync($"wallets/{interruptedOwner:N}", new FirebaseWalletRecord { Balance = 4 });
var interrupted = new RoomCreationOperation(interruptedId, interruptedOwner, 3,
    new CreateRoomRequest("Interrupted", "Creator", interruptedOwner, IsPublic: true, OperationId: interruptedId, ExpectedPrice: 3), 1);
handler.FailPatchCountdown = 2;
try { await creationPayments.ExecuteAsync(interrupted); throw new Exception("result write unexpectedly succeeded"); }
catch (HttpRequestException) { }
var resumedRoom = await creationPayments.ExecuteAsync(interrupted);
Check(resumedRoom.Id == interruptedId && await wallet.GetBalanceAsync(interruptedOwner) == 1,
    "result write failure resumes without a duplicate room or charge");
var unfundedOwner = Guid.NewGuid();
var unfundedId = Guid.NewGuid();
var unfunded = new RoomCreationOperation(unfundedId, unfundedOwner, 3,
    new CreateRoomRequest("Unfunded", "Creator", unfundedOwner, IsPublic: true, OperationId: unfundedId, ExpectedPrice: 3), 1);
try { await creationPayments.ExecuteAsync(unfunded); throw new Exception("unfunded room created"); }
catch (GoldWalletInsufficientFundsException)
{
    Check(await database.GetAsync<FirebaseRoomRecord>($"rooms/{unfundedId:N}") is null,
        "insufficient funds cannot create a paid room");
}
var creationController = new RoomsController(rooms, presence, hub, socialFeatures, moderation, creationPayments, database, okey101Matchmaking);
void CreationAs(Guid id) => creationController.ControllerContext = new ControllerContext
{
    HttpContext = new DefaultHttpContext
    {
        User = new ClaimsPrincipal(new ClaimsIdentity([
            new Claim(ClaimTypes.NameIdentifier, id.ToString()), new Claim("username_unique", "true")
        ], "test"))
    }
};
var roomSwitchOwner = Guid.NewGuid();
var roomSwitchFriend = Guid.NewGuid();
await database.PatchRootAsync(new Dictionary<string, object?>
{
    [$"accounts/{roomSwitchOwner:N}"] = new FirebaseAccountRecord(roomSwitchOwner, "", "", "Room switch owner", "", 0),
    [$"accounts/{roomSwitchFriend:N}"] = new FirebaseAccountRecord(roomSwitchFriend, "", "", "Room switch friend", "", 0),
    [$"friendships/{roomSwitchOwner:N}/{roomSwitchFriend:N}"] = true
});
var preservedDailyRoom = await rooms.CreateAsync(new CreateRoomRequest("Daily card room", "Owner",
    roomSwitchOwner, IsPublic: true), RoomCardKind.Daily);
var secondPrivateRoom = await rooms.CreateAsync(new CreateRoomRequest("Second private room", "Owner",
    roomSwitchOwner, IsOneToOne: true, InvitedFriendAccountId: roomSwitchFriend));
var preservedDailyRecord = await database.GetAsync<FirebaseRoomRecord>($"rooms/{preservedDailyRoom.Id:N}");
Check(preservedDailyRecord is { IsClosed: false, CardKind: RoomCardKind.Daily } &&
      await rooms.DeleteOwnedAsync(roomSwitchOwner, secondPrivateRoom.Id) &&
      await database.GetAsync<FirebaseRoomRecord>($"rooms/{preservedDailyRoom.Id:N}") is
          { IsClosed: false, CardKind: RoomCardKind.Daily, OwnerAccountId: var preservedOwner } &&
      preservedOwner == roomSwitchOwner,
    "closing a separate private room leaves the owner's daily-card room unchanged");
CreationAs(roomSwitchOwner);
var earlyRoomCreate = await creationController.Create(new CreateRoomRequest("Too soon", "Owner",
    IsOneToOne: true, InvitedFriendAccountId: roomSwitchFriend));
var cooldownUntil = await RoomCreationCooldown.GetActiveUntilAsync(database, roomSwitchOwner,
    DateTimeOffset.UtcNow.ToUnixTimeMilliseconds());
Check(earlyRoomCreate.Result is ConflictObjectResult &&
      cooldownUntil is { } activeCooldown &&
      await database.GetAsync<RoomCreationCooldownRecord>($"roomCreationCooldowns/{roomSwitchOwner:N}") is
          { Until: var storedCooldown } &&
      storedCooldown == activeCooldown &&
      await database.GetAsync<FirebaseRoomRecord>($"rooms/{preservedDailyRoom.Id:N}") is
          { IsClosed: false, CardKind: RoomCardKind.Daily },
    "room creation is blocked for 30 seconds after closing a private room without affecting the daily room");
Check(await RoomCreationCooldown.GetActiveUntilAsync(database, roomSwitchOwner, cooldownUntil!.Value) is null,
    "room creation becomes available when the 30-second post-close cooldown expires");
CreationAs(creationOwner);
var cardOwner = Guid.NewGuid();
await database.TryCreateAsync($"accounts/{cardOwner:N}", new FirebaseAccountRecord(cardOwner, "", "", "Card owner", "", 0));
var cardController = new RoomCardsController(roomCards, usage, socialFeatures, moderation, database, hub);
var unlimitedGrant = Guid.NewGuid();
As(cardController, other);
Check(await cardController.Grant(new(cardOwner, unlimitedGrant, true), default) is ForbidResult,
    "ordinary users cannot grant room cards");
As(cardController, admin);
Check(await cardController.Grant(new(cardOwner, unlimitedGrant, true), default) is OkObjectResult &&
      await cardController.Grant(new(cardOwner, unlimitedGrant, true), default) is OkObjectResult &&
      (await roomCards.AvailableAsync(cardOwner)).Count(card => card.ExpiresAt is null) == 1,
    "unlimited admin cards are visible and idempotent");
var timedGrant = Guid.NewGuid();
var grantStartedAt = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
Check(await cardController.Grant(new(cardOwner, timedGrant, false), default) is OkObjectResult &&
      (await roomCards.AvailableAsync(cardOwner)).Single(card => card.ExpiresAt is not null).ExpiresAt is { } cardTimedExpiry &&
      cardTimedExpiry >= grantStartedAt + 86_400_000 &&
      cardTimedExpiry <= DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() + 86_400_000,
    "admin can grant a separate 24-hour card");
Check(await cardController.Grant(new(cardOwner, Guid.NewGuid(), false), default) is ConflictObjectResult &&
      (await roomCards.AvailableAsync(cardOwner)).Count(card => card.ExpiresAt is not null) == 1,
    "a member can have at most one timed room card");
var cardRecipient = Guid.NewGuid();
await database.TryCreateAsync($"accounts/{cardRecipient:N}", new FirebaseAccountRecord(cardRecipient, "", "", "Card recipient", "", 0));
var giftGrant = timedGrant;
Check((await roomCards.AvailableAsync(cardOwner)).Count(card => card.ExpiresAt is not null) == 1,
    "admin cannot add a second timed card for gifting");
var cardGiftOperation = Guid.NewGuid();
var cardGiftConversationPath = SocialOperations.ConversationPath(cardOwner, cardRecipient);
As(cardController, cardOwner);
Check(await cardController.Gift(new(cardRecipient, $"m{giftGrant:N}", cardGiftOperation), default) is OkObjectResult &&
      await cardController.Gift(new(cardRecipient, $"m{giftGrant:N}", cardGiftOperation), default) is OkObjectResult &&
      !(await roomCards.AvailableAsync(cardOwner)).Any(card => card.Day == $"m{giftGrant:N}") &&
      (await roomCards.AvailableAsync(cardRecipient)).Any(card => card.ExpiresAt is not null) &&
      (await database.GetAsync<FirebaseDirectConversationRecord>(cardGiftConversationPath))!.Messages is
          [{ Id: var giftedCardMessageId, Type: "room-card-gift", Text: "24 saatlik oda açma kartı gönderildi." }] &&
      giftedCardMessageId == cardGiftOperation &&
      hub.Proxy.Arguments.Any(item => item.Method == "directMessageReceived" &&
          item.Args[0] is DirectMessageDto { Type: "room-card-gift", FromAccountId: var from, ToAccountId: var to } &&
          from == cardOwner && to == cardRecipient) &&
      hub.Proxy.Arguments.Any(item => item.Method == "directMessageSent" &&
          item.Args[0] is DirectMessageDto { Id: var messageId } && messageId == cardGiftOperation),
    "registered members can receive one room card and retry the gift safely");
var returnGiftOperation = Guid.NewGuid();
As(cardController, cardRecipient);
Check(await cardController.Gift(new(cardOwner, $"m{cardGiftOperation:N}", returnGiftOperation), default) is OkObjectResult &&
      (await roomCards.AvailableAsync(cardOwner)).Count(card => card.ExpiresAt is not null) == 1 &&
      !(await roomCards.AvailableAsync(cardRecipient)).Any(card => card.ExpiresAt is not null),
    "a timed room card can be returned while preserving the one-card limit");
var interruptedCardGiftOperation = Guid.NewGuid();
var recoveryCardGrant = Guid.NewGuid();
await roomCards.GrantAsync(cardOwner, recoveryCardGrant, true, default);
handler.FailNextPutPath = cardGiftConversationPath;
As(cardController, cardOwner);
try
{
    await cardController.Gift(new(cardRecipient, $"m{recoveryCardGrant:N}", interruptedCardGiftOperation), default);
    throw new Exception("injected card conversation failure was not observed");
}
catch (HttpRequestException) { }
var recoveredGift = (OkObjectResult)await cardController.Gift(new(cardRecipient, $"m{recoveryCardGrant:N}", interruptedCardGiftOperation), default);
var recoveredGiftJson = JsonSerializer.SerializeToElement(recoveredGift.Value);
Check(recoveredGiftJson.GetProperty("message").GetProperty("Id").GetGuid() == interruptedCardGiftOperation &&
      (await database.GetAsync<FirebaseDirectConversationRecord>(cardGiftConversationPath))!.Messages.Count(
          message => message.Id == interruptedCardGiftOperation && message.Type == "room-card-gift" &&
          message.Text == "Kalıcı kart gönderildi.") == 1 &&
      (await roomCards.AvailableAsync(cardRecipient)).Count(card => card.ExpiresAt is null) == 1,
    "retry completes the conversation record after a transferred card without duplicating the gift");
var selfGiftOperation = Guid.NewGuid();
As(cardController, cardOwner);
Check(await cardController.Gift(new(cardOwner, $"m{unlimitedGrant:N}", selfGiftOperation), default) is BadRequestObjectResult,
    "members cannot send room cards to themselves");
Check(await socialFeatures.IsEnabledAsync(SocialFeatureSettings.PublicRoomCreation) &&
      await socialFeatures.IsEnabledAsync(SocialFeatureSettings.PairRoomCreation),
    "both room creation switches are enabled by default");
As(socialController, other);
Check(await socialController.Set(SocialFeatureSettings.PublicRoomCreation, new(false), default) is ForbidResult,
    "non-admins cannot disable public room creation");
As(socialController, admin);
Check(await socialController.Set(SocialFeatureSettings.PublicRoomCreation, new(false), default) is OkObjectResult,
    "admins can disable public room creation");
CreationAs(cardOwner);
var availableCardDay = (await roomCards.AvailableAsync(cardOwner)).Single(card => card.ExpiresAt is not null).Day;
Check((await creationController.Create(new CreateRoomRequest("Disabled", "Owner", IsPublic: true,
        OperationId: Guid.NewGuid(), ExpectedPrice: 0, RoomCardDay: availableCardDay))).Result is ConflictObjectResult &&
      (await roomCards.AvailableAsync(cardOwner)).Any(card => card.Day == availableCardDay) &&
      await socialFeatures.IsEnabledAsync(SocialFeatureSettings.PairRoomCreation),
    "disabled public room creation rejects requests without consuming cards and leaves pair rooms enabled");
await socialController.Set(SocialFeatureSettings.PublicRoomCreation, new(true), default);
await socialController.Set(SocialFeatureSettings.PairRoomCreation, new(false), default);
Check((await creationController.Create(new CreateRoomRequest("Disabled pair", "Owner", IsOneToOne: true,
        InvitedFriendAccountId: Guid.NewGuid()))).Result is ConflictObjectResult &&
      await socialFeatures.IsEnabledAsync(SocialFeatureSettings.PublicRoomCreation),
    "pair room creation can be disabled independently");
await socialController.Set(SocialFeatureSettings.PairRoomCreation, new(true), default);
var previousGold = await socialFeatures.IsEnabledAsync(SocialFeatureSettings.Gold);
await socialFeatures.SetAsync(SocialFeatureSettings.Gold, false);
CreationAs(cardOwner);
Check((await creationController.Create(new CreateRoomRequest("No card", "Owner", IsPublic: true, ExpectedPrice: 0))).Result is ConflictObjectResult,
    "a public room still requires a card when gold is disabled");
var cardOperationId = Guid.NewGuid();
var cardRoomStartedAt = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
var cardRequest = new CreateRoomRequest("Card room", "Owner", IsPublic: true,
    ExpectedPrice: 0, OperationId: cardOperationId, RoomCardDay: availableCardDay);
Check((await creationController.Create(cardRequest)).Result is CreatedAtActionResult &&
      (await creationController.Create(cardRequest)).Result is CreatedAtActionResult &&
      (await roomCards.AvailableAsync(cardOwner)).Length == 1,
    "a room card is consumed once and room creation can be retried");
await socialFeatures.SetAsync(SocialFeatureSettings.PublicRoomCreation, false);
Check((await creationController.Create(cardRequest)).Result is CreatedAtActionResult,
    "disabling creation does not prevent retrying an already completed card operation");
await socialFeatures.SetAsync(SocialFeatureSettings.PublicRoomCreation, true);
var storedCardRoom = await database.GetAsync<FirebaseRoomRecord>($"rooms/{cardOperationId:N}");
Check(storedCardRoom?.CardKind == RoomCardKind.Daily &&
      storedCardRoom.CardRoomExpiresAt >= cardRoomStartedAt + 86_400_000 &&
      storedCardRoom.CardRoomExpiresAt <= DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() + 86_400_000,
    "rooms created with timed cards record a 24-hour deadline");
var ownershipRoomId = Guid.NewGuid();
var originalCardOwner = Guid.NewGuid();
await rooms.CreateAsync(new CreateRoomRequest("Ownership test", "Owner", originalCardOwner,
    IsPublic: true, OperationId: ownershipRoomId), RoomCardKind.Daily);
var ownershipRoom = await database.GetAsync<FirebaseRoomRecord>($"rooms/{ownershipRoomId:N}");
var nextCardOwner = Guid.NewGuid();
var formerFounderBlocked = Guid.NewGuid();
var moderatorBlocked = Guid.NewGuid();
var legacyBlocked = Guid.NewGuid();
var reblockedAccount = Guid.NewGuid();
var cardModerator = Guid.NewGuid();
await database.UpdateAsync<FirebaseRoomRecord>($"rooms/{ownershipRoomId:N}", room =>
{
    room.Permissions.Add(new FirebaseRoomPermission(cardModerator, false, true));
    room.KickedAccountIds.Add(legacyBlocked);
    return room;
});
Check(await rooms.KickAccountAsync(ownershipRoomId, originalCardOwner, formerFounderBlocked) &&
      await rooms.KickAccountAsync(ownershipRoomId, cardModerator, moderatorBlocked),
    "daily room founder and moderator can block accounts");
Check(await rooms.KickAccountAsync(ownershipRoomId, originalCardOwner, reblockedAccount) &&
      await rooms.UnblockAccountAsync(ownershipRoomId, originalCardOwner, reblockedAccount) &&
      await rooms.KickAccountAsync(ownershipRoomId, cardModerator, reblockedAccount) &&
      (await database.GetAsync<FirebaseRoomRecord>($"rooms/{ownershipRoomId:N}"))!
          .DailyRoomKickActors[reblockedAccount.ToString("N")] == cardModerator,
    "reblocking an unblocked account records the current actor");
var graceNow = LiveRoom.Now();
await rooms.BeginDailyOwnerReturnAsync(ownershipRoomId, originalCardOwner, graceNow + 30_000);
Check(!await rooms.TransferDailyRoomOwnerAsync(ownershipRoomId, originalCardOwner, nextCardOwner) &&
      await rooms.CompleteDailyOwnerReturnAsync(ownershipRoomId, originalCardOwner, graceNow + 29_999) &&
      await rooms.GetByCodeAsync(ownershipRoom!.JoinCode, formerFounderBlocked) is null,
    "daily room owners keep ownership when they return within 30 seconds");
var expiredGrace = LiveRoom.Now() - 1;
await rooms.BeginDailyOwnerReturnAsync(ownershipRoomId, originalCardOwner, expiredGrace);
var cardGraceRoom = new LiveRoom(ownershipRoomId, true, false, originalCardOwner, false)
{
    CardKind = RoomCardKind.Daily,
    CardRoomExpiresAt = ownershipRoom!.CardRoomExpiresAt,
    DisconnectedOwner = new LiveMember("founder", "Founder", false, false, true, originalCardOwner, IsRoomOwner: true, SeatIndex: 0),
    OwnerReconnectUntil = expiredGrace
};
cardGraceRoom.Members["second"] = new LiveMember("second", "Second", false, false, false, nextCardOwner,
    ExpiresAt: ownershipRoom.CardRoomExpiresAt, SeatIndex: 1);
Check(!await RoomHub.TransferExpiredDailyOwnerAsync(cardGraceRoom, rooms, hub.Clients, expiredGrace - 1) &&
      cardGraceRoom.OwnerAccountId == originalCardOwner &&
      await RoomHub.TransferExpiredDailyOwnerAsync(cardGraceRoom, rooms, hub.Clients, expiredGrace) &&
      cardGraceRoom.OwnerAccountId == nextCardOwner && cardGraceRoom.Members["second"].SeatIndex == 0,
    "daily owner transfers to the second seat only after the grace period");
var blockedAfterDailyTransfer = await rooms.GetBlockedAccountsAsync(ownershipRoomId, nextCardOwner);
Check(await rooms.GetByCodeAsync(ownershipRoom.JoinCode, formerFounderBlocked) is not null &&
      blockedAfterDailyTransfer.Count == 0 &&
      (await database.GetAsync<FirebaseRoomRecord>($"rooms/{ownershipRoomId:N}"))!.DailyRoomKickActors.Count == 0 &&
      await rooms.GetByCodeAsync(ownershipRoom.JoinCode, moderatorBlocked) is not null &&
      await rooms.GetByCodeAsync(ownershipRoom.JoinCode, legacyBlocked) is not null &&
      await rooms.GetByCodeAsync(ownershipRoom.JoinCode, reblockedAccount) is not null,
    "daily founder transfer clears founder, moderator and legacy blocks and permits re-entry");
var scheduledRoomId = Guid.NewGuid();
var scheduledOwner = Guid.NewGuid();
var scheduledSuccessor = Guid.NewGuid();
await rooms.CreateAsync(new CreateRoomRequest("Scheduled ownership", "Owner", scheduledOwner,
    IsPublic: true, OperationId: scheduledRoomId), RoomCardKind.Daily);
var scheduledRecord = (await database.GetAsync<FirebaseRoomRecord>($"rooms/{scheduledRoomId:N}"))!;
var scheduledLive = new LiveRoom(scheduledRoomId, true, false, scheduledOwner, false)
{
    CardKind = RoomCardKind.Daily,
    CardRoomExpiresAt = scheduledRecord.CardRoomExpiresAt,
    DisconnectedOwner = new LiveMember("founder", "Founder", false, false, true, scheduledOwner, IsRoomOwner: true, SeatIndex: 0)
};
scheduledLive.Members["successor"] = new LiveMember("successor", "Successor", false, false, false, scheduledSuccessor,
    ExpiresAt: scheduledRecord.CardRoomExpiresAt, SeatIndex: 1);
using (var schedulerServices = new ServiceCollection().AddSingleton<IRoomService>(rooms).BuildServiceProvider())
{
    var schedulerHub = new TestHubContext();
    var scheduler = new DailyOwnerReturnScheduler(schedulerServices.GetRequiredService<IServiceScopeFactory>(),
        schedulerHub, new TestApplicationLifetime(), NullLogger<DailyOwnerReturnScheduler>.Instance);
    var firstDeadline = LiveRoom.Now() + 700;
    await rooms.BeginDailyOwnerReturnAsync(scheduledRoomId, scheduledOwner, firstDeadline);
    scheduledLive.OwnerReconnectUntil = firstDeadline;
    scheduler.Schedule(scheduledLive, firstDeadline);
    scheduler.Schedule(scheduledLive, firstDeadline);
    Check(await rooms.CompleteDailyOwnerReturnAsync(scheduledRoomId, scheduledOwner, LiveRoom.Now()),
        "a scheduled owner can return before the deadline");
    var renewedDeadline = LiveRoom.Now() + 1500;
    await rooms.BeginDailyOwnerReturnAsync(scheduledRoomId, scheduledOwner, renewedDeadline);
    scheduledLive.OwnerReconnectUntil = renewedDeadline;
    scheduler.Schedule(scheduledLive, renewedDeadline);
    await Task.Delay(TimeSpan.FromMilliseconds(Math.Max(0, firstDeadline + 100 - LiveRoom.Now())));
    lock (scheduledLive.Sync)
        Check(scheduledLive.OwnerAccountId == scheduledOwner,
            "an old scheduled deadline cannot transfer a renewed owner grace period");
    var waitUntil = renewedDeadline + 3000;
    while (LiveRoom.Now() < waitUntil)
    {
        lock (scheduledLive.Sync)
            if (scheduledLive.OwnerAccountId == scheduledSuccessor) break;
        await Task.Delay(20);
    }
    await scheduledLive.ActivityChange.WaitAsync();
    try
    {
        Check(scheduledLive.OwnerAccountId == scheduledSuccessor &&
              (await database.GetAsync<FirebaseRoomRecord>($"rooms/{scheduledRoomId:N}"))?.OwnerAccountId == scheduledSuccessor,
            "the independent deadline scheduler persists and publishes the successor without lifecycle polling");
        Check(schedulerHub.Proxy.Events.IndexOf("memberUpdated") >= 0 &&
              schedulerHub.Proxy.Events.IndexOf("memberUpdated") < schedulerHub.Proxy.Events.IndexOf("roomOwnerChanged"),
            "the successor and seat updates arrive before the countdown is dismissed");
    }
    finally { scheduledLive.ActivityChange.Release(); }
}
Check(
      await rooms.TransferDailyRoomOwnerAsync(ownershipRoomId, originalCardOwner, nextCardOwner) &&
      (await database.GetAsync<FirebaseRoomRecord>($"rooms/{ownershipRoomId:N}"))?.OwnerAccountId == nextCardOwner &&
      (await rooms.GetOwnedRoomsAsync(nextCardOwner)).Any(room => room.Id == ownershipRoomId) &&
      !(await rooms.GetOwnedRoomsAsync(originalCardOwner)).Any(room => room.Id == ownershipRoomId),
    "daily room ownership transfer is retryable");
var newFounderBlocked = Guid.NewGuid();
Check(await rooms.KickAccountAsync(ownershipRoomId, nextCardOwner, newFounderBlocked) &&
      await rooms.TransferDailyRoomOwnerAsync(ownershipRoomId, originalCardOwner, nextCardOwner) &&
      await rooms.GetByCodeAsync(ownershipRoom.JoinCode, newFounderBlocked) is null,
    "retrying a previous daily transfer preserves the new founder's blocks");
await rooms.BeginDailyOwnerReturnAsync(ownershipRoomId, nextCardOwner, LiveRoom.Now() - 1);
var secondOwnerDeadline = (await database.GetAsync<FirebaseRoomRecord>($"rooms/{ownershipRoomId:N}"))!.DailyOwnerReturnUntil;
Check(await rooms.TransferDailyRoomOwnerAsync(ownershipRoomId, originalCardOwner, nextCardOwner) &&
      (await database.GetAsync<FirebaseRoomRecord>($"rooms/{ownershipRoomId:N}"))?.DailyOwnerReturnUntil == secondOwnerDeadline,
    "retrying an older transfer does not cancel the new founder's return window");
Check(!await rooms.TransferDailyRoomOwnerAsync(ownershipRoomId, originalCardOwner, Guid.NewGuid()) &&
      await rooms.TransferDailyRoomOwnerAsync(ownershipRoomId, nextCardOwner, null) &&
      await rooms.GetByCodeAsync(ownershipRoom.JoinCode, newFounderBlocked) is not null,
    "daily rooms reject stale transfers and clear blocks when the founder leaves");
var blockedWithoutFounder = Guid.NewGuid();
Check(await rooms.KickAccountAsync(ownershipRoomId, cardModerator, blockedWithoutFounder) &&
      await rooms.TransferDailyRoomOwnerAsync(ownershipRoomId, null, nextCardOwner) &&
      await rooms.GetByCodeAsync(ownershipRoom.JoinCode, blockedWithoutFounder) is not null &&
      (await rooms.GetBlockedAccountsAsync(ownershipRoomId, nextCardOwner)).Count == 0,
    "a new daily founder starts with an empty blocked list after an ownerless interval");
var cardDeadline = ownershipRoom!.CardRoomExpiresAt!.Value;
Check(!(await rooms.GetExpiredCardRoomIdsAsync(cardDeadline - 1)).Contains(ownershipRoomId) &&
      (await rooms.GetExpiredCardRoomIdsAsync(cardDeadline)).Contains(ownershipRoomId) &&
      !await rooms.CloseExpiredCardRoomAsync(ownershipRoomId, cardDeadline - 1) &&
      await rooms.CloseExpiredCardRoomAsync(ownershipRoomId, cardDeadline) &&
      !await rooms.CloseExpiredCardRoomAsync(ownershipRoomId, cardDeadline) &&
      await rooms.GetByCodeAsync(ownershipRoom.JoinCode) is null,
    "daily card rooms close at their deadline and cannot be rejoined");
var seatRoom = new LiveRoom(Guid.NewGuid(), true, false, nextCardOwner, false)
{
    CardKind = RoomCardKind.Daily,
    CardRoomExpiresAt = cardDeadline
};
seatRoom.Members["first"] = new LiveMember("first", "First", false, false, true, nextCardOwner, SeatIndex: 0);
seatRoom.Members["third"] = new LiveMember("third", "Third", false, false, false, Guid.NewGuid(), SeatIndex: 2);
Check(seatRoom.CompactVoiceSeats().Length == 1 && seatRoom.Members["third"].SeatIndex == 1 &&
      seatRoom.NewVoiceExpiry(seatRoom.Members["third"], LiveRoom.Now()) == cardDeadline,
    "daily room seats compact and voice lasts until the room deadline");
var publicSeatOwner = Guid.NewGuid();
var publicSeatRoom = new LiveRoom(Guid.NewGuid(), true, false, publicSeatOwner, false);
publicSeatRoom.Members["owner"] = new LiveMember("owner", "Owner", false, false, true, publicSeatOwner, SeatIndex: 0);
publicSeatRoom.Members["middle"] = new LiveMember("middle", "Middle", false, false, false, Guid.NewGuid(), SeatIndex: 1);
publicSeatRoom.Members["last"] = new LiveMember("last", "Last", false, false, false, Guid.NewGuid(), SeatIndex: 2);
publicSeatRoom.Members["middle"] = publicSeatRoom.Members["middle"] with { SeatIndex = null };
Check(publicSeatRoom.CompactVoiceSeats().Length == 1 &&
      publicSeatRoom.Members["last"].SeatIndex == 1,
    "public room seats compact after a middle seat becomes empty");
var unlimitedSeatOwner = Guid.NewGuid();
var unlimitedSeatRoom = new LiveRoom(Guid.NewGuid(), true, false, unlimitedSeatOwner, false)
{
    CardKind = RoomCardKind.Unlimited
};
unlimitedSeatRoom.Members["owner"] = new LiveMember("owner", "Owner", false, false, true, unlimitedSeatOwner, SeatIndex: 0);
unlimitedSeatRoom.Members["middle"] = new LiveMember("middle", "Middle", false, false, false, Guid.NewGuid(), SeatIndex: 1);
unlimitedSeatRoom.Members["last"] = new LiveMember("last", "Last", false, false, false, Guid.NewGuid(), SeatIndex: 2);
unlimitedSeatRoom.Members["middle"] = unlimitedSeatRoom.Members["middle"] with { SeatIndex = null };
Check(unlimitedSeatRoom.CompactVoiceSeats().Length == 1 &&
      unlimitedSeatRoom.Members["last"].SeatIndex == 1,
    "unlimited card public room seats compact after a member leaves");
var unlimitedOwner = Guid.NewGuid();
var unlimitedCard = Guid.NewGuid();
await database.TryCreateAsync($"accounts/{unlimitedOwner:N}", new FirebaseAccountRecord(unlimitedOwner, "", "", "Owner", "", 0));
await roomCards.GrantAsync(unlimitedOwner, unlimitedCard, true, default);
var unlimitedRoomId = Guid.NewGuid();
var unlimitedRoomStartedAt = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
await creationPayments.ExecuteAsync(new RoomCreationOperation(unlimitedRoomId, unlimitedOwner, 0,
    new CreateRoomRequest("Unlimited card", "Owner", unlimitedOwner, IsPublic: true, ExpectedPrice: 0,
        OperationId: unlimitedRoomId, RoomCardDay: $"m{unlimitedCard:N}"), unlimitedRoomStartedAt));
var unlimitedCardRoom = await database.GetAsync<FirebaseRoomRecord>($"rooms/{unlimitedRoomId:N}");
Check(unlimitedCardRoom?.CardKind == RoomCardKind.Unlimited &&
      unlimitedCardRoom.CardRoomExpiresAt >= unlimitedRoomStartedAt + 2_000_000 &&
      unlimitedCardRoom.CardRoomExpiresAt <= DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() + 2_000_000,
    "rooms created with unlimited cards record a 2000-second initial deadline");
var cardExtensions = new CardRoomTimeExtensions(database, wallet, socialFeatures, moderation, NullLogger<CardRoomTimeExtensions>.Instance);
await socialFeatures.SetAsync(SocialFeatureSettings.Gold, true);
await socialFeatures.SetOperationTariffsAsync(new OperationTariffs(TimeExtension: 3));
await database.TryCreateAsync($"wallets/{unlimitedOwner:N}", new FirebaseWalletRecord
{
    Balance = 10,
    DailyUsage = new() { [GoldWalletService.TurkeyDay()] = new FirebaseDailyRoomUsageRecord { TimeExtensions = 5 } }
});
var cardExtensionId = Guid.NewGuid();
handler.FailPutPathOnAttempt = $"rooms/{unlimitedRoomId:N}";
handler.FailPutCountdown = 2;
try { await cardExtensions.ExtendAsync(unlimitedRoomId, unlimitedOwner, cardExtensionId, 3); throw new Exception("extension finalization unexpectedly succeeded"); }
catch (HttpRequestException) { }
var extensionPending = await database.GetAsync<FirebaseRoomRecord>($"rooms/{unlimitedRoomId:N}");
Check(extensionPending?.PendingCardTimeExtension?.Id == cardExtensionId && await wallet.GetBalanceAsync(unlimitedOwner) == 7,
    "card room extension retains a paid operation when finalization fails");
var extended = await cardExtensions.ResumeAsync(unlimitedRoomId, extensionPending!.PendingCardTimeExtension!);
var retriedExtension = await cardExtensions.ExtendAsync(unlimitedRoomId, unlimitedOwner, cardExtensionId, 3);
Check(extended?.ExpiresAt == unlimitedCardRoom!.CardRoomExpiresAt + 500_000 &&
      retriedExtension == extended && await wallet.GetBalanceAsync(unlimitedOwner) == 7,
    "card room extension recovers without a duplicate charge or time extension");
var refundedExtensionId = Guid.NewGuid();
var refundOperation = new FirebaseCardTimeExtensionOperation(refundedExtensionId, unlimitedOwner, unlimitedOwner,
    3, 3, GoldWalletService.TurkeyDay());
await database.UpdateAsync<FirebaseRoomRecord>($"rooms/{unlimitedRoomId:N}", room =>
{
    room.PendingCardTimeExtension = refundOperation;
    return room;
});
await wallet.ReserveCardTimeExtensionAsync(unlimitedRoomId, refundOperation);
await database.UpdateAsync<FirebaseRoomRecord>($"rooms/{unlimitedRoomId:N}", room => { room.IsClosed = true; return room; });
var refundedExtension = await cardExtensions.ResumeAsync(unlimitedRoomId, refundOperation);
await cardExtensions.ResumeAsync(unlimitedRoomId, refundOperation);
Check(refundedExtension?.Refunded == true && await wallet.GetBalanceAsync(unlimitedOwner) == 7 &&
      (await wallet.GetTodayUsageAsync(unlimitedOwner))?.TimeExtensions == 6,
    "closing a room during extension refunds payment and usage exactly once");
var memberRefundOwner = Guid.NewGuid();
var memberRefundPayer = Guid.NewGuid();
var memberRefundRoom = await rooms.CreateAsync(new CreateRoomRequest("Member extension refund", "Owner",
    OwnerAccountId: memberRefundOwner, IsPublic: true), RoomCardKind.Unlimited);
await database.TryCreateAsync($"wallets/{memberRefundPayer:N}", new FirebaseWalletRecord { Balance = 7 });
var memberRefundOperation = new FirebaseCardTimeExtensionOperation(Guid.NewGuid(), memberRefundPayer,
    memberRefundOwner, 2, 2, GoldWalletService.TurkeyDay(), UseDailyAllowance: false);
await database.UpdateAsync<FirebaseRoomRecord>($"rooms/{memberRefundRoom.Id:N}", room =>
{
    room.PendingCardTimeExtension = memberRefundOperation;
    return room;
});
await wallet.ReserveCardTimeExtensionAsync(memberRefundRoom.Id, memberRefundOperation);
await database.UpdateAsync<FirebaseRoomRecord>($"rooms/{memberRefundRoom.Id:N}", room => { room.IsClosed = true; return room; });
var refundedMemberExtension = await cardExtensions.ResumeAsync(memberRefundRoom.Id, memberRefundOperation);
Check(refundedMemberExtension?.Refunded == true && await wallet.GetBalanceAsync(memberRefundPayer) == 7 &&
      (await wallet.GetTodayUsageAsync(memberRefundPayer))?.TimeExtensions == 0,
    "cancelling a member-paid room extension refunds gold without consuming daily personal time extensions");
await socialFeatures.SetAsync(SocialFeatureSettings.Gold, false);
await socialFeatures.SetOperationTariffsAsync(new OperationTariffs());
var invalidCardOperationId = Guid.NewGuid();
var invalidCardRequest = cardRequest with
{
    OperationId = invalidCardOperationId, RoomCardDay = $"m{unlimitedGrant:N}", PublicSeatCount = 0
};
Check((await creationController.Create(invalidCardRequest)).Result is ConflictObjectResult &&
      (await roomCards.AvailableAsync(cardOwner)).Length == 1,
    "a failed public room creation leaves its card available");
var interruptedCardGrant = Guid.NewGuid();
await roomCards.GrantAsync(cardOwner, interruptedCardGrant, false, default);
var interruptedCardId = Guid.NewGuid();
var interruptedCardRequest = cardRequest with { OperationId = interruptedCardId, RoomCardDay = $"m{interruptedCardGrant:N}" };
var interruptedCard = new RoomCreationOperation(interruptedCardId, cardOwner, 0,
    interruptedCardRequest with { OwnerAccountId = cardOwner }, 1);
handler.FailPutPathOnAttempt = $"manualRoomCards/{cardOwner:N}/{interruptedCardGrant:N}";
handler.FailPutCountdown = 2;
try { await creationPayments.ExecuteAsync(interruptedCard); throw new Exception("card release unexpectedly succeeded"); }
catch (HttpRequestException) { }
try { await creationPayments.ProcessAsync(interruptedCard); throw new Exception("failed card operation unexpectedly succeeded"); }
catch (GoldTransactionConflictException) { }
Check((await roomCards.AvailableAsync(cardOwner)).Any(card => card.Day == $"m{interruptedCardGrant:N}"),
    "interrupted card release recovers without losing the card");
var competingGrant = Guid.NewGuid();
await roomCards.GrantAsync(cardOwner, competingGrant, true, default);
var competingIds = new[] { Guid.NewGuid(), Guid.NewGuid() };
async Task<bool> TryReserveCompetingCard(Guid operationId)
{
    try { await roomCards.ReserveAsync(cardOwner, $"m{competingGrant:N}", operationId); return true; }
    catch (GoldTransactionConflictException) { return false; }
}
var competingResults = await Task.WhenAll(competingIds.Select(TryReserveCompetingCard));
Check(competingResults.Count(result => result) == 1, "concurrent operations cannot reserve the same card");
await roomCards.ReleaseAsync(cardOwner, $"m{competingGrant:N}", competingIds[Array.IndexOf(competingResults, true)]);
var expiredGrant = Guid.NewGuid();
await database.TryCreateAsync($"manualRoomCards/{cardOwner:N}/{expiredGrant:N}",
    new RoomCardGrant(cardOwner, DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() - 1));
try { await roomCards.ReserveAsync(cardOwner, $"m{expiredGrant:N}", Guid.NewGuid()); throw new Exception("expired card accepted"); }
catch (GoldTransactionConflictException)
{
    Check((await roomCards.AvailableAsync(cardOwner)).All(card => card.Day != $"m{expiredGrant:N}"),
        "expired cards are neither visible nor usable");
}
await socialFeatures.SetAsync(SocialFeatureSettings.Gold, previousGold);
await socialFeatures.SetOperationTariffsAsync(new OperationTariffs(RoomCreation: 4));
CreationAs(creationOwner);
Check((await creationController.Create(creationRequest)).Result is CreatedAtActionResult &&
      await wallet.GetBalanceAsync(creationOwner) == 7, "retry preserves confirmed room price after a tariff change");
var mismatchedRequest = new CreateRoomRequest("Mismatch", "Creator", IsPublic: true, OperationId: Guid.NewGuid(), ExpectedPrice: 3);
Check((await creationController.Create(mismatchedRequest)).Result is ConflictObjectResult,
    "new room creation requires confirmation of the current tariff");
CreationAs(admin);
await database.TryCreateAsync($"wallets/{admin:N}", new FirebaseWalletRecord { Balance = 5 });
var adminCreate = new CreateRoomRequest("Admin free", "Admin", IsPublic: true, ExpectedPrice: 0);
var adminPublicCreation = await creationController.Create(adminCreate);
var adminPublicRoom = (RoomDto)((CreatedAtActionResult)adminPublicCreation.Result!).Value!;
Check(adminPublicCreation.Result is CreatedAtActionResult &&
      await wallet.GetBalanceAsync(admin) == 5 && adminPublicRoom.CardRoomExpiresAt is null,
    "admin-created public rooms are free and indefinite");
var adminRoomHub = new RoomHub(rooms, presence, usage, wallet, moderation, games, tabooCards, avatars,
    privateCalls, socialFeatures, activityPayments, okey101Settings, okey101Matchmaking, durationPolicy,
    database: database)
{
    Context = new TestContext("admin-owned-public-room", new ClaimsPrincipal(new ClaimsIdentity([
        new Claim(ClaimTypes.NameIdentifier, admin.ToString()),
        new Claim("username_unique", "true")
    ], "test"))),
    Clients = new TestCallerClients(hub.Proxy),
    Groups = hub.Groups
};
await adminRoomHub.JoinRoom(adminPublicRoom.JoinCode, "Admin");
await adminRoomHub.OnDisconnectedAsync(null);
Check(await database.GetAsync<FirebaseRoomRecord>($"rooms/{adminPublicRoom.Id:N}") is { IsClosed: true } &&
      await rooms.GetByCodeAsync(adminPublicRoom.JoinCode, admin) is null,
    "admin-owned public rooms close and cannot be rejoined after their admin leaves");
Check(((TestCallerClients)adminRoomHub.Clients).GroupEvents.Contains(
        ($"room:{adminPublicRoom.Id}", "roomClosed")),
    "admin-owned public room notifies members when closed");
var creationFriend = Guid.NewGuid();
var nonMutualCreationFriend = Guid.NewGuid();
await database.PatchRootAsync(new Dictionary<string, object?>
{
    [$"accounts/{admin:N}"] = new FirebaseAccountRecord(admin, "", "", "Admin", "", 0),
    [$"accounts/{creationFriend:N}"] = new FirebaseAccountRecord(creationFriend, "", "", "Friend", "", 0),
    [$"accounts/{nonMutualCreationFriend:N}"] = new FirebaseAccountRecord(nonMutualCreationFriend, "", "", "One-way friend", "", 0),
    [$"friendships/{admin:N}/{creationFriend:N}"] = true,
    [$"friendships/{creationFriend:N}/{admin:N}"] = true,
    [$"friendships/{creationOwner:N}/{creationFriend:N}"] = true,
    [$"friendships/{creationFriend:N}/{creationOwner:N}"] = true,
    [$"friendships/{creationOwner:N}/{nonMutualCreationFriend:N}"] = true
});
await database.UpdateAsync<RoomCreationCooldownRecord>($"roomCreationCooldowns/{admin:N}",
    cooldown => cooldown with { Until = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() - 1 });
CreationAs(admin);
var adminPairCreation = await creationController.Create(new CreateRoomRequest("Admin pair", "Admin", IsOneToOne: true,
    InvitedFriendAccountId: creationFriend, ExpectedPrice: 0));
var adminPairRoom = (RoomDto)((CreatedAtActionResult)adminPairCreation.Result!).Value!;
Check(adminPairRoom.PairRoomExpiresAt is null,
    "admin-created pair rooms are indefinite without a duration choice");
var adminPairHub = new RoomHub(rooms, presence, usage, wallet, moderation, games, tabooCards, avatars,
    privateCalls, socialFeatures, activityPayments, okey101Settings, okey101Matchmaking, durationPolicy,
    database: database)
{
    Context = new TestContext("admin-owned-pair-room", new ClaimsPrincipal(new ClaimsIdentity([
        new Claim(ClaimTypes.NameIdentifier, admin.ToString()),
        new Claim("username_unique", "true")
    ], "test"))),
    Clients = new TestCallerClients(hub.Proxy),
    Groups = hub.Groups
};
await adminPairHub.JoinRoom(adminPairRoom.JoinCode, "Admin");
await adminPairHub.OnDisconnectedAsync(null);
Check(await database.GetAsync<FirebaseRoomRecord>($"rooms/{adminPairRoom.Id:N}") is { IsClosed: false, PairRoomExpiresAt: null },
    "admin-created pair rooms stay open when the admin disconnects");
await socialFeatures.SetOperationTariffsAsync(new OperationTariffs(RoomCreation: 4, PrivateRoomCreation: 2));
await socialFeatures.SetPairRoomDurationSettingsAsync(new PairRoomDurationSettings(new(12, 2), new(24, 3)));
CreationAs(creationOwner);
var privateCreation = new CreateRoomRequest("Private", "Creator", IsOneToOne: true,
    InvitedFriendAccountId: creationFriend, OperationId: Guid.NewGuid(), ExpectedPrice: 4,
    PairDurationOption: "short", PairDurationHours: 12);
Check((await creationController.Create(privateCreation)).Result is ConflictObjectResult,
    "pair room creation checks the configured plan price");
var invitationEventsBefore = hub.GroupEvents.Count;
var privateRoomCreationResult = await creationController.Create(privateCreation with { ExpectedPrice = 2 });
Check(privateRoomCreationResult.Result is CreatedAtActionResult &&
      await wallet.GetBalanceAsync(creationOwner) == 5,
    "private room creation charges its own confirmed tariff");
var createdPairRoom = (RoomDto)((CreatedAtActionResult)privateRoomCreationResult.Result!).Value!;
var pairExtensions = new PairRoomTimeExtensions(database, wallet, socialFeatures, moderation);
var pairExtensionOperation = Guid.NewGuid();
var pairExpiryBeforeExtension = createdPairRoom.PairRoomExpiresAt!.Value;
var pairExtension = await pairExtensions.ExtendAsync(createdPairRoom.Id, creationOwner, pairExtensionOperation,
    "short", 12, 2);
var repeatedPairExtension = await pairExtensions.ExtendAsync(createdPairRoom.Id, creationOwner,
    pairExtensionOperation, "short", 12, 2);
Check(pairExtension.ExpiresAt == pairExpiryBeforeExtension + 12 * 3_600_000L &&
      repeatedPairExtension == pairExtension && await wallet.GetBalanceAsync(creationOwner) == 3,
    "pair room extensions charge once and retry idempotently");
await database.UpdateAsync<FirebaseRoomRecord>($"rooms/{createdPairRoom.Id:N}", room =>
{
    room.AcceptedAccountIds.Add(creationFriend);
    return room;
});
await wallet.CreditAsync(creationFriend, 3, "pair-extension-test-fund", "Test bakiyesi");
var invitedPairExtension = await pairExtensions.ExtendAsync(createdPairRoom.Id, creationFriend, Guid.NewGuid(),
    "long", 24, 3);
var oldOperationRetry = await pairExtensions.ExtendAsync(createdPairRoom.Id, creationOwner, pairExtensionOperation,
    "short", 12, 2);
Check(invitedPairExtension.ExpiresAt == pairExtension.ExpiresAt + 24 * 3_600_000L &&
      oldOperationRetry.ExpiresAt == invitedPairExtension.ExpiresAt && await wallet.GetBalanceAsync(creationFriend) == 0,
    "either accepted pair participant can extend and old retries preserve the current expiry");
Check(hub.GroupEvents.Skip(invitationEventsBefore)
        .SequenceEqual([(RoomHub.AccountGroup(creationFriend), "roomInvitationReceived")]),
    "one-to-one room creation notifies only the invited friend");
await socialFeatures.SetPairRoomDurationSettingsAsync(new PairRoomDurationSettings(new(12, 50), new(24, 80)));
var expiredPairRoom = await rooms.CreateAsync(new CreateRoomRequest("Expired pair", "Creator", creationOwner,
    IsOneToOne: true, InvitedFriendAccountId: creationFriend, PairDurationOption: "short", PairDurationHours: 12));
await database.UpdateAsync<FirebaseRoomRecord>($"rooms/{expiredPairRoom.Id:N}", room =>
{
    room.PairRoomExpiresAt = LiveRoom.Now() - 1;
    room.PendingPairRoomExtension = new(Guid.NewGuid(), creationOwner, expiredPairRoom.Id, 12, 50,
        LiveRoom.Now(), 50);
    return room;
});
Check(!await rooms.CloseExpiredPairRoomAsync(expiredPairRoom.Id, LiveRoom.Now()),
    "expired pair rooms wait while an extension payment is pending");
await database.UpdateAsync<FirebaseRoomRecord>($"rooms/{expiredPairRoom.Id:N}", room =>
{
    room.PendingPairRoomExtension = null;
    return room;
});
Check(await rooms.CloseExpiredPairRoomAsync(expiredPairRoom.Id, LiveRoom.Now()) &&
      await database.GetAsync<FirebaseRoomRecord>($"rooms/{expiredPairRoom.Id:N}") is null &&
      await database.GetAsync<Guid?>($"joinCodes/{expiredPairRoom.JoinCode}") is null,
    "expired pair rooms are removed with their join code");
await socialFeatures.SetOperationTariffsAsync(new OperationTariffs());
CreationAs(creationOwner);
Check(await rooms.CloseOwnedPublicRoomAsync(creationOwner, paidCreated.Id), "paid public room closes before opening another");
var notificationGrant = Guid.NewGuid();
await roomCards.GrantAsync(creationOwner, notificationGrant, true, default);
var notificationRoomRequest = new CreateRoomRequest("Friend room", "Creator", creationOwner, IsPublic: true,
    ExpectedPrice: 0, OperationId: Guid.NewGuid(), RoomCardDay: $"m{notificationGrant:N}");
var roomCreatedDuringCooldown = await creationController.Create(notificationRoomRequest);
Check(roomCreatedDuringCooldown.Result is ConflictObjectResult &&
      (await roomCards.AvailableAsync(creationOwner)).Any(card => card.Day == $"m{notificationGrant:N}"),
    "closing a public room blocks new rooms for 30 seconds without consuming an available card");
await database.UpdateAsync<RoomCreationCooldownRecord>($"roomCreationCooldowns/{creationOwner:N}",
    cooldown => cooldown with { Until = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() - 1 });
var publicRoomNotificationResult = await creationController.Create(new CreateRoomRequest(
    "Friend room", "Creator", creationOwner, IsPublic: true, ExpectedPrice: 0,
    OperationId: notificationRoomRequest.OperationId, RoomCardDay: $"m{notificationGrant:N}"));
var publicRoomNotification = (RoomDto)((CreatedAtActionResult)publicRoomNotificationResult.Result!).Value!;
Check(await database.GetAsync<FriendRoomOpenedNotification>(
          $"friendRoomOpenedNotifications/{creationFriend:N}/{publicRoomNotification.Id:N}") is not null &&
      await database.GetAsync<FriendRoomOpenedNotification>(
          $"friendRoomOpenedNotifications/{nonMutualCreationFriend:N}/{publicRoomNotification.Id:N}") is null &&
      hub.GroupEvents.Contains((RoomHub.AccountGroup(creationFriend), "friendRoomOpened")) &&
      !hub.GroupEvents.Contains((RoomHub.AccountGroup(nonMutualCreationFriend), "friendRoomOpened")),
    "public room notifications are persisted and sent only to mutual friends");
As(socialController, admin);
var roomFeatureEvents = hub.Proxy.Events.Count(name => name == "socialFeaturesChanged");
Check(await socialController.Set(SocialFeatureSettings.RoomLock, new(false), default) is OkObjectResult &&
      await socialController.Set(SocialFeatureSettings.ScreenShare, new(true), default) is OkObjectResult,
    "admin can change room feature visibility");
var roomModeFeatures = new[]
{
    SocialFeatureSettings.RoomSongMode, SocialFeatureSettings.RoomCinemaMode, SocialFeatureSettings.RoomKaraokeMode
};
var roomModeDefaults = await Task.WhenAll(roomModeFeatures.Select(feature => socialFeatures.IsEnabledAsync(feature)));
Check(roomModeFeatures.All(feature => SocialFeatureSettings.IsKnown(feature) &&
          SocialFeatureSettings.IsButtonFeature(feature)) &&
      roomModeDefaults.All(enabled => enabled),
    "song, cinema and karaoke modes are independently configurable buttons and enabled by default");
foreach (var feature in roomModeFeatures)
{
    Check(await socialController.Set(feature, new(false), default) is OkObjectResult &&
          !await socialFeatures.IsEnabledAsync(feature) &&
          await socialController.Set(feature, new(true), default) is OkObjectResult &&
          await socialFeatures.IsEnabledAsync(feature),
        $"{feature} can be toggled in admin button settings");
}
var persistedFeatures = await new SocialFeatureSettings(database).GetAsync();
Check(!persistedFeatures[SocialFeatureSettings.RoomLock] && persistedFeatures[SocialFeatureSettings.ScreenShare] &&
      hub.Proxy.Events.Count(name => name == "socialFeaturesChanged") == roomFeatureEvents + 2 + roomModeFeatures.Length * 2,
    "room feature visibility persists and is broadcast");
Check(await socialFeatures.IsEnabledAsync(SocialFeatureSettings.SeasonalWeather) &&
      await socialController.Set(SocialFeatureSettings.SeasonalWeather, new(false), default) is OkObjectResult &&
      !await socialFeatures.IsEnabledAsync(SocialFeatureSettings.SeasonalWeather) &&
      await socialController.Set(SocialFeatureSettings.SeasonalWeather, new(true), default) is OkObjectResult &&
      await socialFeatures.IsEnabledAsync(SocialFeatureSettings.SeasonalWeather),
    "seasonal weather effects are enabled by default and can be toggled in theme settings");
Check(SocialFeatureSettings.IsKnown(SocialFeatureSettings.NewYearMode) &&
      await socialFeatures.IsEnabledAsync(SocialFeatureSettings.NewYearMode) &&
      await socialController.Set(SocialFeatureSettings.NewYearMode, new(false), default) is OkObjectResult &&
      !await socialFeatures.IsEnabledAsync(SocialFeatureSettings.NewYearMode) &&
      await socialController.Set(SocialFeatureSettings.NewYearMode, new(true), default) is OkObjectResult &&
      await socialFeatures.IsEnabledAsync(SocialFeatureSettings.NewYearMode),
    "New Year mode is enabled by default and can be toggled in theme settings");
var notificationFeatureEvents = hub.Proxy.Events.Count(name => name == "socialFeaturesChanged");
Check(await socialController.Set(SocialFeatureSettings.NotifyFriendPublicRooms, new(false), default) is OkObjectResult &&
      !await socialFeatures.IsEnabledAsync(SocialFeatureSettings.NotifyFriendPublicRooms),
    "admins can disable public friend-room notifications");
CreationAs(creationOwner);
var publicRoomEventCount = hub.GroupEvents.Count(item => item.Method == "friendRoomOpened");
Check(await rooms.CloseOwnedPublicRoomAsync(creationOwner, publicRoomNotification.Id), "notification room closes before opening another");
var disabledNotificationGrant = Guid.NewGuid();
await roomCards.GrantAsync(creationOwner, disabledNotificationGrant, true, default);
var disabledNotificationRequest = new CreateRoomRequest(
    "Notifications off", "Creator", creationOwner, IsPublic: true, ExpectedPrice: 0,
    OperationId: Guid.NewGuid(), RoomCardDay: $"m{disabledNotificationGrant:N}");
Check((await creationController.Create(disabledNotificationRequest)).Result is ConflictObjectResult &&
      (await roomCards.AvailableAsync(creationOwner)).Any(card => card.Day == $"m{disabledNotificationGrant:N}"),
    "room close cooldown is enforced before attempting a card-backed creation");
await database.UpdateAsync<RoomCreationCooldownRecord>($"roomCreationCooldowns/{creationOwner:N}",
    cooldown => cooldown with { Until = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() - 1 });
var disabledNotificationRoomResult = await creationController.Create(disabledNotificationRequest);
var disabledNotificationRoom = (RoomDto)((CreatedAtActionResult)disabledNotificationRoomResult.Result!).Value!;
Check(await database.GetAsync<FriendRoomOpenedNotification>(
          $"friendRoomOpenedNotifications/{creationFriend:N}/{disabledNotificationRoom.Id:N}") is null &&
      hub.GroupEvents.Count(item => item.Method == "friendRoomOpened") == publicRoomEventCount,
    "disabled public-room notifications are neither persisted nor sent");
Check(await socialController.Set(SocialFeatureSettings.NotifyFriendPublicRooms, new(true), default) is OkObjectResult &&
      await socialFeatures.IsEnabledAsync(SocialFeatureSettings.NotifyFriendPublicRooms) &&
      hub.Proxy.Events.Count(name => name == "socialFeaturesChanged") == notificationFeatureEvents + 2,
    "admins can re-enable public friend-room notifications");
Check(await socialController.SetTariff(SocialFeatureSettings.RoomLock, new(1, null), default) is BadRequestObjectResult &&
      await socialController.SetTariff(SocialFeatureSettings.ScreenShare, new(1, null), default) is BadRequestObjectResult,
    "room visibility features do not accept social tariffs");
await socialController.Set(SocialFeatureSettings.RoomLock, new(true), default);
await socialController.Set(SocialFeatureSettings.ScreenShare, new(false), default);
Check(await socialController.Set("unknown", new(true), default) is BadRequestObjectResult &&
      await socialController.Set(SocialFeatureSettings.Calls, new(null), default) is BadRequestObjectResult,
    "invalid social feature changes are rejected");
Check(await socialController.SetCallDuration(new(0), default) is BadRequestObjectResult &&
      await socialController.SetCallDuration(new(43201), default) is BadRequestObjectResult,
    "invalid call durations are rejected");
Check(await socialController.SetTariff(SocialFeatureSettings.Pokes, new(-1, null), default) is BadRequestObjectResult &&
      await socialController.SetTariff(SocialFeatureSettings.Pokes, new(1, 5), default) is BadRequestObjectResult,
    "invalid social tariffs are rejected");
Check(await socialController.SetTariff(SocialFeatureSettings.Pokes, new(3, null), default) is OkObjectResult &&
      await socialFeatures.GetTariffAsync(SocialFeatureSettings.Pokes) == new SocialTariff(3, null),
    "admin can configure a social price");
await socialController.SetTariff(SocialFeatureSettings.Pokes, new(0, null), default);
Check(await socialController.SetCallDuration(new(5), default) is OkObjectResult &&
      await socialFeatures.GetCallDurationAsync() == 5,
    "admin can set call duration");
Check(await socialController.SetCallDuration(new(null), default) is OkObjectResult &&
      await socialFeatures.GetCallDurationAsync() is null,
    "admin can restore unlimited calls");
var settingsCaller = Guid.NewGuid();
var settingsRecipient = Guid.NewGuid();
var settingsCallId = Guid.NewGuid();
settingsCalls.Connect(settingsCaller, "settings-caller");
settingsCalls.Connect(settingsRecipient, "settings-recipient");
settingsCalls.Start(settingsCallId, settingsCaller, settingsRecipient, "settings-caller");
settingsCalls.Accept(settingsCallId, settingsRecipient, "settings-recipient");
Check(await socialController.Set(SocialFeatureSettings.Calls, new(false), default) is OkObjectResult &&
      !await socialFeatures.IsEnabledAsync(SocialFeatureSettings.Calls) &&
      settingsCallHub.Proxy.Events.Count(name => name == "callDisabled") == 2 &&
      hub.Proxy.Events.Contains("socialFeaturesChanged"),
    "disabling calls ends active calls and notifies both users");
try
{
    settingsCalls.SignalTarget(settingsCallId, settingsCaller, "settings-caller");
    throw new Exception("disabled call remains active");
}
catch (InvalidOperationException) { Console.WriteLine("PASS disabled call cannot continue signaling"); }
Check(await socialController.Set(SocialFeatureSettings.Calls, new(true), default) is OkObjectResult &&
      await socialFeatures.IsEnabledAsync(SocialFeatureSettings.Calls),
    "admin can re-enable calls");
var timedCalls = new PrivateCallRegistry();
var timedCaller = Guid.NewGuid();
var timedRecipient = Guid.NewGuid();
var timedCallId = Guid.NewGuid();
timedCalls.Connect(timedCaller, "timed-caller");
timedCalls.Connect(timedRecipient, "timed-recipient");
timedCalls.Start(timedCallId, timedCaller, timedRecipient, "timed-caller", durationMinutes: 5);
Check(timedCalls.ExpireDue(long.MaxValue).Length == 0,
    "a ringing call does not expire before it is answered");
var acceptedAt = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
var timedCall = timedCalls.Accept(timedCallId, timedRecipient, "timed-recipient");
var timedExpiry = timedCall.ExpiresAt ?? throw new Exception("timed call has no expiration");
Check(timedExpiry >= acceptedAt + 5 * 60_000 &&
      timedCalls.ExpireDue(timedExpiry - 1).Length == 0,
    "call duration starts when it is answered");
Check(timedCalls.ExpireDue(timedExpiry).Single().Id == timedCallId &&
      timedCalls.ExpireDue(timedExpiry).Single().Id == timedCallId,
    "expired calls remain queued until participants are notified");
timedCalls.AcknowledgeExpiry(timedCallId);
Check(timedCalls.ExpireDue(long.MaxValue).Length == 0,
    "expiry notification can be acknowledged");
var unlimitedCallId = Guid.NewGuid();
timedCalls.Start(unlimitedCallId, timedCaller, timedRecipient, "timed-caller");
Check(timedCalls.Accept(unlimitedCallId, timedRecipient, "timed-recipient").ExpiresAt is null &&
      timedCalls.ExpireDue(long.MaxValue).Length == 0,
    "unlimited calls do not expire");
As(gamesController, admin);
As(roomsController, admin);
foreach (var quizPlayerCount in new[] { 2, 4 })
{
    var quizPlayers = Enumerable.Range(0, quizPlayerCount).Select(_ => Guid.NewGuid()).ToArray();
    var quiz = new TeamQuizMatch(quizPlayers, _ => 0);
    var quizQuestions = new HashSet<string>(StringComparer.Create(new CultureInfo("tr-TR"), true));
    var expectedQuizScores = new int[2];
    var teamQuestionCounts = new int[2];
    for (var index = 0; index < 20; index++)
    {
        var state = quiz.Snapshot(quizPlayers[0]);
        var player = quizPlayers[index % quizPlayerCount];
        teamQuestionCounts[index % quizPlayerCount % 2]++;
        Check(state.Round == index + 1 && state.Phase == "answering" && state.Turn == player &&
              state.CorrectOption is null && !string.IsNullOrWhiteSpace(state.Category) &&
              !string.IsNullOrWhiteSpace(state.Question) && quizQuestions.Add(state.Question) &&
              state.Options.Length == 4 && state.Options.All(option => !string.IsNullOrWhiteSpace(option)) &&
              state.Options.Distinct(StringComparer.Create(new CultureInfo("tr-TR"), true)).Count() == 4,
            $"quiz question {index + 1} is valid and follows the player rotation ({quizPlayerCount} players)");
        quiz.Answer(player, 0);
        var revealed = quiz.Snapshot(player);
        Check(revealed.Phase == "revealed" && revealed.AnsweredOption == 0 &&
              revealed.CorrectOption is >= 0 and < 4,
            $"quiz question {index + 1} reveals a valid answer ({quizPlayerCount} players)");
        if (revealed.CorrectOption == 0) expectedQuizScores[index % quizPlayerCount % 2]++;
        Check(revealed.TeamScores.SequenceEqual(expectedQuizScores),
            $"quiz question {index + 1} awards the correct team ({quizPlayerCount} players)");
        quiz.Advance(player);
    }
    Check(quiz.Snapshot(quizPlayers[0]).Phase == "finished" && teamQuestionCounts.SequenceEqual(new[] { 10, 10 }),
        $"quiz finishes after 20 questions with 10 per team ({quizPlayerCount} players)");
}
var quizBankPlayers = new[] { Guid.NewGuid(), Guid.NewGuid() };
var reverseQuiz = new TeamQuizMatch(quizBankPlayers, upperBound => upperBound - 1);
var reverseQuizQuestions = new HashSet<string>();
for (var index = 0; index < 20; index++)
{
    var state = reverseQuiz.Snapshot(quizBankPlayers[0]);
    Check(reverseQuizQuestions.Add(state.Question) && reverseQuiz.Snapshot(quizBankPlayers[1]).Question == state.Question,
        $"randomized quiz question {index + 1} is unique and stable across snapshots");
    reverseQuiz.Answer(state.Turn, 0);
    reverseQuiz.Advance(state.Turn);
}
Check(reverseQuiz.Snapshot(quizBankPlayers[0]).Phase == "finished",
    "randomized quiz ends after 20 questions");
var quizBankQuestions = new HashSet<string>(StringComparer.Create(new CultureInfo("tr-TR"), true));
for (var index = 0; index < 100; index++)
{
    var firstDraw = true;
    var selectedIndex = index;
    var quiz = new TeamQuizMatch(quizBankPlayers, _ =>
    {
        if (!firstDraw) return 0;
        firstDraw = false;
        return selectedIndex;
    });
    var question = quiz.Snapshot(quizBankPlayers[0]);
    Check(quizBankQuestions.Add(question.Question) && !string.IsNullOrWhiteSpace(question.Question) &&
          !string.IsNullOrWhiteSpace(question.Category) && question.Options.Length == 4 &&
          question.Options.All(option => !string.IsNullOrWhiteSpace(option)) &&
          question.Options.Distinct(StringComparer.Create(new CultureInfo("tr-TR"), true)).Count() == 4,
        $"quiz bank question {index + 1} is distinct and valid");
    quiz.Answer(quizBankPlayers[0], 0);
    Check(quiz.Snapshot(quizBankPlayers[0]).CorrectOption is >= 0 and < 4,
        $"quiz bank question {index + 1} has a valid answer");
}
As(tabooCardsController, other);
Check(await tabooCardsController.Get(default) is ForbidResult &&
      await tabooCardsController.Create(new("Deneme", ["bir", "iki", "üç", "dört", "beş"]), default) is ForbidResult,
    "non-admin cannot read or change Taboo cards");
As(tabooCardsController, admin);
var originalCards = await tabooCards.GetAsync();
var tabooWordComparer = StringComparer.Create(new CultureInfo("tr-TR"), true);
Check(originalCards.Length == 2000 &&
      originalCards.Select(card => card.Word).Distinct(tabooWordComparer).Count() == 2000 &&
      originalCards.All(card => card.ForbiddenWords.Length == 5 &&
          card.ForbiddenWords.All(word => !string.IsNullOrWhiteSpace(word) &&
              !tabooWordComparer.Equals(word, card.Word)) &&
          card.ForbiddenWords.Distinct(tabooWordComparer).Count() == 5),
    "default Taboo deck contains 2000 distinct targets with five distinct forbidden words each");
var legacyTabooDatabase = new FirebaseRealtimeDatabase(new HttpClient(new FakeFirebase()),
    GoogleCredential.FromAccessToken("test"), config);
var deletedLegacyCardId = "default-000";
var legacyTabooCollection = new TabooCardCollection
{
    Cards = TabooGame.DefaultCards.Take(60)
        .Select((card, index) => (card, id: $"default-{index:D3}"))
        .Where(item => item.id != deletedLegacyCardId)
        .ToDictionary(item => item.id, item => item.card)
};
await legacyTabooDatabase.TryCreateAsync("settings/tabooCards", legacyTabooCollection);
var migratedTabooCards = await new TabooCardService(legacyTabooDatabase).GetAsync();
Check(migratedTabooCards.Length == 1999 &&
      migratedTabooCards.All(card => card.Id != deletedLegacyCardId) &&
      Enumerable.Range(60, 1940).All(index => migratedTabooCards.Any(card => card.Id == $"default-{index:D3}")),
    "original Taboo decks gain all expansions without restoring previously deleted cards");
var firstExpansionDatabase = new FirebaseRealtimeDatabase(new HttpClient(new FakeFirebase()),
    GoogleCredential.FromAccessToken("test"), config);
var firstExpansionCollection = new TabooCardCollection
{
    DefaultsVersion = 1,
    Cards = TabooGame.DefaultCards.Take(260)
        .Select((card, index) => (card, id: $"default-{index:D3}"))
        .Where(item => item.id != "default-060")
        .ToDictionary(item => item.id, item => item.card)
};
firstExpansionCollection.Cards["custom"] = TabooGame.DefaultCards[260] with { ForbiddenWords = ["bir", "iki", "üç", "dört", "beş"] };
await firstExpansionDatabase.TryCreateAsync("settings/tabooCards", firstExpansionCollection);
var firstExpansionService = new TabooCardService(firstExpansionDatabase);
var expandedCards = await firstExpansionService.GetAsync();
Check(expandedCards.Length == 1999 &&
      expandedCards.All(card => card.Id is not ("default-060" or "default-260")) &&
      expandedCards.Single(card => card.Id == "custom").ForbiddenWords[0] == "bir",
    "second expansion preserves deleted and custom cards without duplicate targets");
await firstExpansionService.DeleteAsync("default-261");
Check(!(await firstExpansionService.GetAsync()).Any(card => card.Id == "default-261"),
    "deleted expansion cards do not return on subsequent reads");
var secondExpansionDatabase = new FirebaseRealtimeDatabase(new HttpClient(new FakeFirebase()),
    GoogleCredential.FromAccessToken("test"), config);
var secondExpansionCollection = new TabooCardCollection
{
    DefaultsVersion = 2,
    Cards = TabooGame.DefaultCards.Take(460)
        .Select((card, index) => (card, id: $"default-{index:D3}"))
        .Where(item => item.id != "default-260")
        .ToDictionary(item => item.id, item => item.card)
};
secondExpansionCollection.Cards["custom"] = TabooGame.DefaultCards[460] with { ForbiddenWords = ["bir", "iki", "üç", "dört", "beş"] };
await secondExpansionDatabase.TryCreateAsync("settings/tabooCards", secondExpansionCollection);
var secondExpansionService = new TabooCardService(secondExpansionDatabase);
var latestCards = await secondExpansionService.GetAsync();
Check(latestCards.Length == 1999 &&
      latestCards.All(card => card.Id is not ("default-260" or "default-460")) &&
      latestCards.Single(card => card.Id == "custom").ForbiddenWords[0] == "bir" &&
      Enumerable.Range(461, 1539).All(index => latestCards.Any(card => card.Id == $"default-{index:D3}")),
    "third expansion preserves custom and previously deleted cards without adding duplicate targets");
await secondExpansionService.DeleteAsync("default-461");
Check(!(await secondExpansionService.GetAsync()).Any(card => card.Id == "default-461"),
    "deleting a third-expansion card remains effective after migration");
var thirdExpansionDatabase = new FirebaseRealtimeDatabase(new HttpClient(new FakeFirebase()),
    GoogleCredential.FromAccessToken("test"), config);
var thirdExpansionCollection = new TabooCardCollection
{
    DefaultsVersion = 3,
    Cards = TabooGame.DefaultCards.Take(700)
        .Select((card, index) => (card, id: $"default-{index:D3}"))
        .Where(item => item.id != "default-461")
        .ToDictionary(item => item.id, item => item.card)
};
thirdExpansionCollection.Cards["custom"] = TabooGame.DefaultCards[700] with { ForbiddenWords = ["bir", "iki", "üç", "dört", "beş"] };
thirdExpansionCollection.Cards["default-701"] = new TabooCard("Özel kart", ["bir", "iki", "üç", "dört", "beş"]);
await thirdExpansionDatabase.TryCreateAsync("settings/tabooCards", thirdExpansionCollection);
var thirdExpansionService = new TabooCardService(thirdExpansionDatabase);
var fourthExpansionCards = await thirdExpansionService.GetAsync();
Check(fourthExpansionCards.Length == 1999 &&
      fourthExpansionCards.All(card => card.Id is not ("default-461" or "default-700")) &&
      fourthExpansionCards.Single(card => card.Id == "custom").ForbiddenWords[0] == "bir" &&
      fourthExpansionCards.Single(card => card.Id == "default-701").Word == "Özel kart" &&
      Enumerable.Range(702, 1298).All(index => fourthExpansionCards.Any(card => card.Id == $"default-{index:D3}")),
    "fourth expansion preserves deleted and custom cards and avoids duplicate words or occupied IDs");
await thirdExpansionService.DeleteAsync("default-702");
Check(!(await thirdExpansionService.GetAsync()).Any(card => card.Id == "default-702"),
    "deleted fourth-expansion cards do not return on subsequent reads");
var fourthExpansionDatabase = new FirebaseRealtimeDatabase(new HttpClient(new FakeFirebase()),
    GoogleCredential.FromAccessToken("test"), config);
var fourthExpansionCollection = new TabooCardCollection
{
    DefaultsVersion = 4,
    Cards = TabooGame.DefaultCards.Take(1000)
        .Select((card, index) => (card, id: $"default-{index:D3}"))
        .Where(item => item.id != "default-702")
        .ToDictionary(item => item.id, item => item.card)
};
fourthExpansionCollection.Cards["custom"] = TabooGame.DefaultCards[1000] with { ForbiddenWords = ["bir", "iki", "üç", "dört", "beş"] };
fourthExpansionCollection.Cards["default-1001"] = new TabooCard("Özel kart", ["bir", "iki", "üç", "dört", "beş"]);
await fourthExpansionDatabase.TryCreateAsync("settings/tabooCards", fourthExpansionCollection);
var fourthExpansionService = new TabooCardService(fourthExpansionDatabase);
var fifthExpansionCards = await fourthExpansionService.GetAsync();
Check(fifthExpansionCards.Length == 1999 &&
      fifthExpansionCards.All(card => card.Id is not ("default-702" or "default-1000")) &&
      fifthExpansionCards.Single(card => card.Id == "custom").ForbiddenWords[0] == "bir" &&
      fifthExpansionCards.Single(card => card.Id == "default-1001").Word == "Özel kart" &&
      Enumerable.Range(1002, 998).All(index => fifthExpansionCards.Any(card => card.Id == $"default-{index:D3}")),
    "fifth expansion preserves deleted and custom cards and avoids duplicate words or occupied IDs");
await fourthExpansionService.DeleteAsync("default-1002");
Check(!(await fourthExpansionService.GetAsync()).Any(card => card.Id == "default-1002"),
    "deleted fifth-expansion cards do not return on subsequent reads");
var completeFifthExpansionDatabase = new FirebaseRealtimeDatabase(new HttpClient(new FakeFirebase()),
    GoogleCredential.FromAccessToken("test"), config);
await completeFifthExpansionDatabase.TryCreateAsync("settings/tabooCards", new TabooCardCollection
{
    DefaultsVersion = 5,
    Cards = TabooGame.DefaultCards.Take(1300)
        .Select((card, index) => (card, id: $"default-{index:D3}"))
        .ToDictionary(item => item.id, item => item.card)
});
var completeSixthExpansionCards = await new TabooCardService(completeFifthExpansionDatabase).GetAsync();
Check(completeSixthExpansionCards.Length == 2000 &&
      Enumerable.Range(1300, 700).All(index => completeSixthExpansionCards.Any(card => card.Id == $"default-{index:D3}")),
    "version-five Taboo decks gain all 700 new cards");
var fifthExpansionDatabase = new FirebaseRealtimeDatabase(new HttpClient(new FakeFirebase()),
    GoogleCredential.FromAccessToken("test"), config);
var fifthExpansionCollection = new TabooCardCollection
{
    DefaultsVersion = 5,
    Cards = TabooGame.DefaultCards.Take(1300)
        .Select((card, index) => (card, id: $"default-{index:D3}"))
        .Where(item => item.id != "default-1002")
        .ToDictionary(item => item.id, item => item.card)
};
fifthExpansionCollection.Cards["custom"] = TabooGame.DefaultCards[1300] with { ForbiddenWords = ["bir", "iki", "üç", "dört", "beş"] };
fifthExpansionCollection.Cards["default-1301"] = new TabooCard("Özel kart", ["bir", "iki", "üç", "dört", "beş"]);
await fifthExpansionDatabase.TryCreateAsync("settings/tabooCards", fifthExpansionCollection);
var fifthExpansionService = new TabooCardService(fifthExpansionDatabase);
var sixthExpansionCards = await fifthExpansionService.GetAsync();
Check(sixthExpansionCards.Length == 1999 &&
      sixthExpansionCards.All(card => card.Id is not ("default-1002" or "default-1300")) &&
      sixthExpansionCards.Single(card => card.Id == "custom").ForbiddenWords[0] == "bir" &&
      sixthExpansionCards.Single(card => card.Id == "default-1301").Word == "Özel kart" &&
      Enumerable.Range(1302, 698).All(index => sixthExpansionCards.Any(card => card.Id == $"default-{index:D3}")),
    "sixth expansion preserves deleted and custom cards and avoids duplicate words or occupied IDs");
await fifthExpansionService.DeleteAsync("default-1302");
Check(!(await fifthExpansionService.GetAsync()).Any(card => card.Id == "default-1302"),
    "deleted sixth-expansion cards do not return on subsequent reads");
Check(await tabooCardsController.Create(new("Deneme", ["bir"]), default) is BadRequestObjectResult,
    "Taboo cards require five forbidden words");
Check(await tabooCardsController.Create(new("Deneme", ["bir", "iki", "üç", "dört", "beş"]), default) is NoContentResult,
    "admin can add a Taboo card");
var addedCard = (await tabooCards.GetAsync()).Single(card => card.Word == "Deneme");
Check(await tabooCardsController.Create(new("deneme", ["bir", "iki", "üç", "dört", "beş"]), default) is BadRequestObjectResult,
    "duplicate Taboo target words are rejected");
Check(await tabooCardsController.Update(addedCard.Id, new("Değişen", ["bir", "iki", "üç", "dört", "beş"]), default) is NoContentResult &&
      (await tabooCards.GetAsync()).Any(card => card.Id == addedCard.Id && card.Word == "Değişen"),
    "Taboo edits persist");
var defaultCard = originalCards[0];
Check(await tabooCardsController.Delete(defaultCard.Id, default) is NoContentResult &&
      !(await tabooCards.GetAsync()).Any(card => card.Id == defaultCard.Id),
    "default Taboo cards can be deleted without returning");
Check(await tabooCardsController.Delete(addedCard.Id, default) is NoContentResult &&
      await tabooCardsController.Update(addedCard.Id, new("Deneme", ["bir", "iki", "üç", "dört", "beş"]), default) is NotFoundObjectResult,
    "deleted Taboo cards cannot be edited");
var defaults = await games.GetAsync();
Check(!defaults["element-parkour"] && defaults["backgammon"] && defaults["memory-match"] && defaults["taboo"] &&
      defaults["batak"] && defaults["pisti"] && defaults["draw-guess"] && defaults["team-quiz"] &&
      defaults["team-ludo"] && defaults["word-chain"], "team game defaults are visible and parkour is hidden");
Check(await gamesController.Set("unknown", new(true), default) is BadRequestObjectResult, "unknown game rejected");
Check(await gamesController.Set("element-parkour", new(null), default) is BadRequestObjectResult, "missing visibility rejected");
As(gamesController, other);
Check(await gamesController.Set("element-parkour", new(true), default) is ForbidResult, "non-admin cannot change game visibility");
Check(await gamesController.GetTariffs(default) is ForbidResult &&
      await gamesController.SetTariffs(new(1, 2, 3, 4, 5, 6), default) is ForbidResult,
    "non-admin cannot manage team game prices");
As(gamesController, admin);
Check(await gamesController.Set("element-parkour", new(true), default) is OkObjectResult &&
      (await games.GetAsync())["element-parkour"] && hub.Proxy.Events.Contains("gameVisibilityChanged"), "game visibility persists and notifies");
Check(await gamesController.SetTariffs(new(1, 2, 3, 4, 5, 6), default) is OkObjectResult &&
      await socialFeatures.GetPrivateTeamGameTariffsAsync() == new PrivateTeamGameTariffs(1, 2, 3, 4, 5, 6),
    "authorized admin can configure team game prices");
Check(await gamesController.SetTariffs(new(-1, 2, 3, 4, 5, 6), default) is BadRequestObjectResult &&
      await socialFeatures.GetPrivateTeamGameTariffsAsync() == new PrivateTeamGameTariffs(1, 2, 3, 4, 5, 6),
    "invalid team game prices do not overwrite saved tariffs");

var roomId = Guid.NewGuid();
await database.TryCreateAsync($"rooms/{roomId:N}", new FirebaseRoomRecord { Id = roomId, OwnerAccountId = admin, IsOneToOne = true });
var live = presence.GetOrCreate(roomId, false, false, admin, true);
live.Members.Add("player", new LiveMember("player", "Player", false, false, true, admin));
presence.Track("player", roomId);
var roomHub = new RoomHub(rooms, presence, null!, null!, moderation, games, tabooCards, avatars, privateCalls, socialFeatures, activityPayments, okey101Settings, okey101Matchmaking, durationPolicy)
{
    Context = new TestContext("player"),
    Clients = new TestCallerClients(hub.Proxy),
};
await roomHub.SetActiveGame("element-parkour");
await gamesController.Set("element-parkour", new(false), default);
Check(live.ActiveGame == "element-parkour", "hiding leaves an ongoing game open");
await roomHub.SetActiveGame(null);
try
{
    await roomHub.SetActiveGame("element-parkour");
    throw new Exception("hidden game was selectable");
}
catch (HubException) { Console.WriteLine("PASS hidden game cannot be selected"); }
live.TestGameIds.Add("element-parkour");
await roomHub.SetActiveGame("element-parkour");
Check(live.ActiveGame == "element-parkour",
    "a game hidden globally can be selected in a room where the primary admin added it for testing");

As(roomsController, other);
Check(AvatarCatalog.IsSelectable("dj-woman") && AvatarCatalog.IsSelectable("dj-man") &&
      await avatars.GetPriceAsync("dj-woman") == 0 && await avatars.GetPriceAsync("dj-man") == 0,
    "DJ portraits are valid free avatars");
Check(AvatarCatalog.IsSelectable("neon-woman") && AvatarCatalog.IsSelectable("moon-wolf") &&
      await avatars.GetPriceAsync("neon-woman") == 0 && await avatars.GetPriceAsync("moon-wolf") == 0,
    "new photo portraits are valid free avatars");
foreach (var avatarId in new[]
{
    "snow-leopard", "detective-raccoon", "space-explorer", "night-explorer",
    "night-explorer-woman", "sun-lion", "ocean-cat",
    "library-raven", "city-adventurer", "bamboo-panda", "steam-robot", "lantern-fox", "sugar-beet",
    "moon-wolf-woman", "moon-wolf-man", "golden-portrait-man", "flower-portrait-woman",
    "redhead-portrait-woman", "amber-portrait-woman", "brunette-portrait-woman", "neon-mask",
    "crimson-vampire", "vampire-queen", "angry-man",
})
{
    Check(AvatarCatalog.IsSelectable(avatarId) && await avatars.GetPriceAsync(avatarId) == 0,
        $"{avatarId} is a valid free portrait");
}
Check(await roomsController.Create(new("Forbidden", 10)) is ForbidResult, "non-admin cannot create public rooms");
Check(await roomsController.SetMicrophoneMode(Guid.NewGuid(), new(false), default) is ForbidResult,
    "non-admin cannot change microphone mode");
Check(await roomsController.SetDetails(Guid.NewGuid(), new("Forbidden", "Müzik"), default) is ForbidResult,
    "non-admin cannot edit public room details");
Check(await roomsController.SetFeatured(Guid.NewGuid(), new(true), default) is ForbidResult,
    "non-admin cannot select a featured public room");
As(roomsController, admin);
Check(await roomsController.Create(new("Test room", 0)) is BadRequestObjectResult &&
      await roomsController.Create(new("Test room", 21)) is BadRequestObjectResult,
    "seat counts outside one through twenty are rejected");
var oneSeatRoom = (AdminPublicRoom)((OkObjectResult)await roomsController.Create(new("One seat", 1))).Value!;
Check(oneSeatRoom.SeatCount == 1 &&
      (await rooms.GetAsync(oneSeatRoom.Id))!.MicrophoneSeats == 1 &&
      await roomsController.SetSeats(oneSeatRoom.Id, new(2), default) is NoContentResult &&
      await roomsController.SetSeats(oneSeatRoom.Id, new(1), default) is NoContentResult,
    "a public room can be created with one seat and later restored to one seat");
Check(await roomsController.Create(new("Taboo", 3, true, "game", "taboo")) is BadRequestObjectResult,
    "Taboo room creation still requires four seats");
{
    var isolatedDatabase = new FirebaseRealtimeDatabase(new HttpClient(new FakeFirebase()),
        GoogleCredential.FromAccessToken("test"), config);
    var isolatedRooms = new RoomService(isolatedDatabase, Array.Empty<IMediaProvider>());
    var defaultRoom = await isolatedRooms.CreateAsync(new CreateRoomRequest("Default seats", "Owner", IsPublic: true));
    var maximumRoom = await isolatedRooms.CreateAsync(new CreateRoomRequest("Maximum seats", "Owner", IsPublic: true, PublicSeatCount: 20));
    var groupRoom = await isolatedRooms.CreateAsync(new CreateRoomRequest("One-seat group", "Owner",
        OwnerAccountId: Guid.NewGuid(), IsPublic: true, PublicSeatCount: 1));
    Check(defaultRoom.MicrophoneSeats == 4 && maximumRoom.MicrophoneSeats == 20 && groupRoom.MicrophoneSeats == 1,
        "public room creation defaults to four seats and accepts one or twenty");
    try { await isolatedRooms.CreateAsync(new CreateRoomRequest("Invalid seats", "Owner", IsPublic: true, PublicSeatCount: 0)); throw new Exception("zero seats accepted"); }
    catch (ArgumentException) { }
    try { await isolatedRooms.CreateAsync(new CreateRoomRequest("Invalid seats", "Owner", IsPublic: true, PublicSeatCount: 21)); throw new Exception("twenty-one seats accepted"); }
    catch (ArgumentException) { }
}
Check(await roomsController.Create(new("Invalid category", 10, Category: "Invalid")) is BadRequestObjectResult,
    "admin cannot create a room with an unknown category");
var openMicRoom = (AdminPublicRoom)((OkObjectResult)await roomsController.Create(new("Open microphone", 10, false, Category: "Müzik"))).Value!;
Check(!(await rooms.GetByCodeAsync(openMicRoom.JoinCode))!.SeatsRequired, "open microphone mode is stored on creation");
Check(await roomsController.SetFeatured(openMicRoom.Id, new(true), default) is NoContentResult &&
      await FeaturedPublicRoom.GetAsync(database, default) == openMicRoom.Id,
    "admin can persist a featured public room selection");
var adminFeaturedRooms = (AdminPublicRoom[])((OkObjectResult)await roomsController.List(default)).Value!;
Check(adminFeaturedRooms.Single(room => room.Id == openMicRoom.Id).IsFeaturedPublicRoom,
    "admin public-room list identifies the selected featured room");
Check(await roomsController.SetFeatured(openMicRoom.Id, new(false), default) is NoContentResult &&
      await FeaturedPublicRoom.GetAsync(database, default) is null,
    "admin can clear the featured public room selection");
var chatNow = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
var oldRoomMessage = new FirebaseRoomChatMessageRecord("old-room-message", "former", "Former", "Old", chatNow - 16 * 60 * 1000);
var deletedRoomMessage = new FirebaseRoomChatMessageRecord("deleted-room-message", "former", "Former", "Review text",
    chatNow - 60_000, IsDeleted: true);
await database.TryCreateAsync($"roomChats/{openMicRoom.Id:N}",
    new FirebaseRoomChatRecord { Messages = [oldRoomMessage, deletedRoomMessage] });
var adminRoomChatHub = new RoomHub(rooms, presence, usage, wallet, moderation, games, tabooCards, avatars,
    privateCalls, socialFeatures, activityPayments, okey101Settings, okey101Matchmaking, durationPolicy,
    database: database)
{
    Context = new TestContext("room-chat-admin", new ClaimsPrincipal(new ClaimsIdentity([
        new Claim(ClaimTypes.NameIdentifier, admin.ToString()),
        new Claim(ClaimTypes.Name, "Admin"),
        new Claim("username_unique", "true")
    ], "test"))),
    Clients = new TestCallerClients(hub.Proxy),
    Groups = hub.Groups,
};
var adminChatSnapshot = await adminRoomChatHub.JoinRoom(openMicRoom.JoinCode, "Admin", 0);
Check(adminChatSnapshot.Chat.Single(message => message.Id == deletedRoomMessage.Id) is
        { IsDeleted: true, Text: "Review text" } &&
      adminChatSnapshot.Chat.All(message => message.Id != oldRoomMessage.Id) &&
      (await database.GetAsync<FirebaseRoomChatRecord>($"roomChats/{openMicRoom.Id:N}"))!.Messages
        .All(message => message.Id != oldRoomMessage.Id),
    "admins see room messages deleted within 15 minutes while older history is purged");
await adminRoomChatHub.SendChat("Message before member joins");
var previousRoomMessage = presence.ForRoom(openMicRoom.Id)!.Chat.Last();
await adminRoomChatHub.LeaveRoom();
var roomChatMemberId = Guid.NewGuid();
await database.TryCreateAsync($"accounts/{roomChatMemberId:N}",
    new FirebaseAccountRecord(roomChatMemberId, "", "", "Member", "", chatNow));
var nonAdminRoomChatHub = new RoomHub(rooms, presence, usage, wallet, moderation, games, tabooCards, avatars,
    privateCalls, socialFeatures, activityPayments, okey101Settings, okey101Matchmaking, durationPolicy,
    database: database)
{
    Context = new TestContext("room-chat-member", new ClaimsPrincipal(new ClaimsIdentity([
        new Claim(ClaimTypes.NameIdentifier, roomChatMemberId.ToString()),
        new Claim(ClaimTypes.Name, "Member"),
        new Claim("username_unique", "true")
    ], "test"))),
    Clients = new TestCallerClients(hub.Proxy),
    Groups = hub.Groups,
};
var nonAdminChatSnapshot = await nonAdminRoomChatHub.JoinRoom(openMicRoom.JoinCode, "Member", 0);
Check(!nonAdminChatSnapshot.Chat.Any(),
    "regular room members receive no previous live or deleted messages on joining");
var chatJoinClients = (TestCallerClients)nonAdminRoomChatHub.Clients;
Check(!chatJoinClients.OtherGroupEvents.Any(item => item.Group == $"room:{openMicRoom.Id}" && item.Method == "chat") &&
      presence.ForRoom(openMicRoom.Id)!.Chat.All(message => !message.System),
    "joining does not add or broadcast a chat announcement");
await nonAdminRoomChatHub.SendChat("Member message for admin review");
var memberRoomMessage = presence.ForRoom(openMicRoom.Id)!.Chat.Last();
Check(chatJoinClients.GroupEvents.Any(item => item.Group == $"room:{openMicRoom.Id}" && item.Method == "chat") &&
      memberRoomMessage.Text == "Member message for admin review",
    "messages sent after joining are broadcast to room members");
var adminDuringChatHub = new RoomHub(rooms, presence, usage, wallet, moderation, games, tabooCards, avatars,
    privateCalls, socialFeatures, activityPayments, okey101Settings, okey101Matchmaking, durationPolicy,
    database: database)
{
    Context = new TestContext("room-chat-admin-during", new ClaimsPrincipal(new ClaimsIdentity([
        new Claim(ClaimTypes.NameIdentifier, admin.ToString()),
        new Claim(ClaimTypes.Name, "Admin"),
        new Claim("username_unique", "true")
    ], "test"))),
    Clients = new TestCallerClients(hub.Proxy),
    Groups = hub.Groups,
};
await adminDuringChatHub.JoinRoom(openMicRoom.JoinCode, "Admin", 0);
await nonAdminRoomChatHub.ReactToChat(memberRoomMessage.Id, "♥️");
await adminDuringChatHub.ReactToChat(memberRoomMessage.Id, "😄");
var storedRoomReactions = (await database.GetAsync<FirebaseRoomChatRecord>($"roomChats/{openMicRoom.Id:N}"))!
    .Messages.Single(message => message.Id == memberRoomMessage.Id).Reactions!;
Check(storedRoomReactions[roomChatMemberId.ToString("N")] == "♥️" &&
      storedRoomReactions[admin.ToString("N")] == "😄" &&
      chatJoinClients.GroupEvents.Any(item => item.Method == "chatReactions"),
    "room reactions are persisted and broadcast to room members");
await nonAdminRoomChatHub.ReactToChat(memberRoomMessage.Id, "♥️");
Check(!presence.ForRoom(openMicRoom.Id)!.Chat.Single(message => message.Id == memberRoomMessage.Id)
    .Reactions!.ContainsKey(roomChatMemberId.ToString("N")), "selecting the same reaction removes it");
try
{
    await nonAdminRoomChatHub.ReactToChat(memberRoomMessage.Id, "invalid");
    throw new Exception("invalid room reaction was accepted");
}
catch (HubException) { }
try
{
    await adminDuringChatHub.DeleteChat(memberRoomMessage.Id);
    throw new Exception("admin deleted another member's message");
}
catch (HubException) { }
await nonAdminRoomChatHub.DeleteChat(memberRoomMessage.Id);
var storedRoomMessage = (await database.GetAsync<FirebaseRoomChatRecord>($"roomChats/{openMicRoom.Id:N}"))!
    .Messages.Single(message => message.Id == memberRoomMessage.Id);
Check(storedRoomMessage is { IsDeleted: true, Text: "Member message for admin review" },
    "room deletion preserves the original message and does not grant admins delete rights");
await adminDuringChatHub.LeaveRoom();
var chatEventsBeforeLeave = chatJoinClients.GroupEvents.Count(item => item.Group == $"room:{openMicRoom.Id}" && item.Method == "chat");
await nonAdminRoomChatHub.LeaveRoom();
Check(chatJoinClients.GroupEvents.Count(item => item.Group == $"room:{openMicRoom.Id}" && item.Method == "chat") == chatEventsBeforeLeave &&
      presence.ForRoom(openMicRoom.Id)!.Chat.All(message => !message.System),
    "leaving does not add or broadcast a chat announcement");
var nonAdminRejoinSnapshot = await nonAdminRoomChatHub.JoinRoom(openMicRoom.JoinCode, "Member", 0);
Check(!nonAdminRejoinSnapshot.Chat.Any(), "regular members receive no history when rejoining");
await nonAdminRoomChatHub.LeaveRoom();
var adminAfterDelete = await adminRoomChatHub.JoinRoom(openMicRoom.JoinCode, "Admin", 0);
Check(adminAfterDelete.Chat.Single(message => message.Id == memberRoomMessage.Id) is
        { IsDeleted: true, Text: "Member message for admin review" } &&
      adminAfterDelete.Chat.Any(message => message.Id == previousRoomMessage.Id),
    "admins can inspect deleted room messages after rejoining");
await adminRoomChatHub.LeaveRoom();
Check(openMicRoom.Category == "Müzik" &&
      (await rooms.GetPublicRoomsAsync()).Single(room => room.Id == openMicRoom.Id).Category == "Müzik",
    "chosen category is stored and shown on the public room card");
Check(await roomsController.SetDetails(openMicRoom.Id, new("  Renamed microphone  ", "İlişkiler"), default) is NoContentResult &&
      (await rooms.GetByCodeAsync(openMicRoom.JoinCode)) is { Name: "Renamed microphone", Category: "İlişkiler", SeatsRequired: false } &&
      (await rooms.GetPublicRoomsAsync()).Single(room => room.Id == openMicRoom.Id).Category == "İlişkiler" &&
      hub.Proxy.Events.Contains("roomNameChanged"),
    "admin can update the name and category without changing room settings and notify members");
Check(await roomsController.SetDetails(openMicRoom.Id, new(" ", "Müzik"), default) is BadRequestObjectResult &&
      await roomsController.SetDetails(openMicRoom.Id, new("Valid", "Invalid"), default) is BadRequestObjectResult &&
      (await rooms.GetByCodeAsync(openMicRoom.JoinCode))!.Name == "Renamed microphone",
    "invalid room details are rejected without modifying the room");
var privateDetailsRoom = await rooms.CreateAsync(new CreateRoomRequest("Private details", "Host"));
Check(await roomsController.SetDetails(privateDetailsRoom.Id, new("Changed", null), default) is NotFoundResult,
    "admin public room editing cannot modify private rooms");
var managedPrivateOwner = Guid.NewGuid();
await database.TryCreateAsync($"accounts/{managedPrivateOwner:N}",
    new FirebaseAccountRecord(managedPrivateOwner, "", "", "Private owner", "", 0));
var managedPrivateRoom = await rooms.CreateAsync(new CreateRoomRequest(
    "Admin managed private room", "Private owner", OwnerAccountId: managedPrivateOwner));
var managedPrivateLive = presence.GetOrCreate(managedPrivateRoom.Id, false, false, managedPrivateOwner, false);
managedPrivateLive.Members["admin-room-visitor"] = new LiveMember("admin-room-visitor", "Visitor", false, false, false);
presence.Track("admin-room-visitor", managedPrivateRoom.Id);
As(adminRoomsController, admin);
var managedRooms = (AdminManagedRoom[])((OkObjectResult)await adminRoomsController.List(default)).Value!;
Check(managedRooms.Single(room => room.Id == managedPrivateRoom.Id) is
      { RoomType: "private", OwnerDisplayName: "Private owner" },
    "primary admin can see personally owned private rooms in the all-rooms panel");
As(adminRoomsController, other);
Check(await adminRoomsController.List(default) is ForbidResult &&
      await adminRoomsController.Close(managedPrivateRoom.Id, default) is ForbidResult &&
      await adminRoomsController.SetInappropriateName(managedPrivateRoom.Id, default) is ForbidResult,
    "only the primary admin can view and close every room type");
As(adminRoomsController, admin);
var privateRoomNameEvents = hub.GroupEvents.Count;
Check(await adminRoomsController.SetInappropriateName(managedPrivateRoom.Id, default) is NoContentResult &&
      (await database.GetAsync<FirebaseRoomRecord>($"rooms/{managedPrivateRoom.Id:N}")) is { Name: "UYGUNSUZ" } &&
      managedPrivateLive.Name == "UYGUNSUZ" &&
      hub.GroupEvents.Skip(privateRoomNameEvents).Contains(($"room:{managedPrivateRoom.Id}", "roomNameChanged")),
    "primary admin can mark an open private room name inappropriate and notify its occupants");
Check(await adminRoomsController.SetInappropriateName(openMicRoom.Id, default) is NotFoundResult &&
      (await database.GetAsync<FirebaseRoomRecord>($"rooms/{openMicRoom.Id:N}"))!.Name == "Renamed microphone",
    "inappropriate-name moderation cannot change a public room");
Check(await adminRoomsController.Close(managedPrivateRoom.Id, default) is NoContentResult &&
      (await database.GetAsync<FirebaseRoomRecord>($"rooms/{managedPrivateRoom.Id:N}")) is { IsClosed: true, ClosedByAdmin: true } &&
      await rooms.GetByCodeAsync(managedPrivateRoom.JoinCode) is null &&
      presence.ForConnection("admin-room-visitor") is null &&
      hub.GroupEvents.Any(item => item.Group == $"room:{managedPrivateRoom.Id}" && item.Method == "roomClosed"),
    "primary admin can close a private room, invalidate its code, and remove its occupants");
Check(await roomsController.SetClosed(openMicRoom.Id, new(true), default) is NoContentResult &&
      await roomsController.SetDetails(openMicRoom.Id, new("Closed room", null), default) is NoContentResult &&
      (await database.GetAsync<FirebaseRoomRecord>($"rooms/{openMicRoom.Id:N}")) is { Name: "Closed room", Category: null, IsClosed: true } &&
      await roomsController.SetClosed(openMicRoom.Id, new(false), default) is NoContentResult,
    "admin can edit and reopen a closed public room");
var created = (AdminPublicRoom)((OkObjectResult)await roomsController.Create(new("Test room", 3))).Value!;
var stored = await database.GetAsync<FirebaseRoomRecord>($"rooms/{created.Id:N}");
Check(stored is { IsPublic: true, OwnerAccountId: null, MicrophoneSeats: 3 } && await rooms.GetByCodeAsync(created.JoinCode) is not null,
    "admin room is persistent and stores its seat count");
var gameRoom = (AdminPublicRoom)((OkObjectResult)await roomsController.Create(new("Game room", 4, true, "game", "backgammon"))).Value!;
var storedGameRoom = await database.GetAsync<FirebaseRoomRecord>($"rooms/{gameRoom.Id:N}");
Check(storedGameRoom is { ActiveGame: "backgammon", YouTubeEnabled: false, SeatsRequired: true },
    "admin can create a public game room with seats enabled and YouTube disabled");
var youtubeRoom = (AdminPublicRoom)((OkObjectResult)await roomsController.Create(new("YouTube room", 4, true, "youtube"))).Value!;
var storedYouTubeRoom = await database.GetAsync<FirebaseRoomRecord>($"rooms/{youtubeRoom.Id:N}");
Check(storedYouTubeRoom is { ActiveGame: null, YouTubeEnabled: true } &&
      (await rooms.GetByCodeAsync(youtubeRoom.JoinCode))!.CanUseYouTube,
    "admin can create a YouTube-enabled public room without a game");
Check(await roomsController.Create(new("Invalid room", 4, true, "chat", "memory-match")) is BadRequestObjectResult,
    "admin cannot assign a game to a chat room");
Check(await roomsController.Create(new("No seats", 4, false, "game", "memory-match")) is BadRequestObjectResult,
    "admin cannot create a game room without seats");
var publicTabooRoom = (AdminPublicRoom)((OkObjectResult)await roomsController.Create(new("Taboo room", 4, true, "game", "taboo"))).Value!;
Check((await database.GetAsync<FirebaseRoomRecord>($"rooms/{publicTabooRoom.Id:N}")) is { ActiveGame: "taboo", SeatsRequired: true },
    "admin can create a public Taboo room");
var publicPistiRoom = (AdminPublicRoom)((OkObjectResult)await roomsController.Create(new("Pisti room", 4, true, "game", "pisti"))).Value!;
Check((await database.GetAsync<FirebaseRoomRecord>($"rooms/{publicPistiRoom.Id:N}")) is { ActiveGame: "pisti", SeatsRequired: true },
    "admin can create a public pişti room");
Check(await roomsController.Create(new("Small Taboo room", 2, true, "game", "taboo")) is BadRequestObjectResult,
    "public Taboo rooms require at least four seats");
Check(await roomsController.SetMicrophoneMode(gameRoom.Id, new(false), default) is ConflictObjectResult,
    "admin cannot disable seats on a game room");

var seatedWinner = Guid.NewGuid();
var seatedLoser = Guid.NewGuid();
var noAudienceRoom = presence.GetOrCreate(Guid.NewGuid(), true, false, null, false);
noAudienceRoom.Members["winner"] = new LiveMember("winner", "Winner", false, false, false, seatedWinner, SeatIndex: 0);
noAudienceRoom.Members["loser"] = new LiveMember("loser", "Loser", true, false, false, seatedLoser, SeatIndex: 1);
Check(presence.ApplyPublicGameLoss(noAudienceRoom, [seatedWinner, seatedLoser], 0, 1000).Count == 0 &&
      noAudienceRoom.Members["loser"].SeatIndex == 1,
    "loser keeps their seat when no audience is present");
var audienceRoom = presence.GetOrCreate(Guid.NewGuid(), true, false, null, false);
audienceRoom.Members["winner"] = new LiveMember("winner", "Winner", false, false, false, seatedWinner, SeatIndex: 0);
audienceRoom.Members["loser"] = new LiveMember("loser", "Loser", true, false, false, seatedLoser, SeatIndex: 1);
audienceRoom.Members["listener"] = new LiveMember("listener", "Listener", false, false, false, Guid.NewGuid());
var cooldownNow = LiveRoom.Now();
var removedLoser = presence.ApplyPublicGameLoss(audienceRoom, [seatedWinner, seatedLoser], 0, cooldownNow).Single();
Check(removedLoser.SeatIndex is null && !removedLoser.Mic && removedLoser.SeatCooldownUntil == cooldownNow + 60_000 &&
      audienceRoom.SeatCooldowns[seatedLoser] == cooldownNow + 60_000,
    "loser leaves the seat and receives a 60-second cooldown when listeners are present");
presence.Track("loser", audienceRoom.Id);
var cooldownHub = new RoomHub(rooms, presence, usage, wallet, moderation, games, tabooCards, avatars, privateCalls, socialFeatures, activityPayments, okey101Settings, okey101Matchmaking, durationPolicy)
{
    Context = new TestContext("loser"),
    Clients = new TestCallerClients(hub.Proxy),
};
try
{
    await cooldownHub.TakeSeat(1);
    throw new Exception("loser bypassed the seat cooldown");
}
catch (HubException) { Console.WriteLine("PASS server rejects taking a seat during the cooldown"); }

var publicGameLive = presence.GetOrCreate(Guid.NewGuid(), true, false, null, false, 4, true);
publicGameLive.ActiveGame = "memory-match";
var publicPlayerOne = Guid.NewGuid();
var publicPlayerTwo = Guid.NewGuid();
var spectatorAccount = Guid.NewGuid();
publicGameLive.Members["public-player-one"] = new LiveMember("public-player-one", "One", false, false, false, publicPlayerOne, SeatIndex: 0);
publicGameLive.Members["public-player-two"] = new LiveMember("public-player-two", "Two", false, false, false, publicPlayerTwo, SeatIndex: 1);
publicGameLive.Members["public-spectator"] = new LiveMember("public-spectator", "Spectator", false, false, false, spectatorAccount);
presence.Track("public-player-one", publicGameLive.Id);
presence.Track("public-player-two", publicGameLive.Id);
presence.Track("public-spectator", publicGameLive.Id);
var spectatorHub = new RoomHub(rooms, presence, usage, wallet, moderation, games, tabooCards, avatars, privateCalls, socialFeatures, activityPayments, okey101Settings, okey101Matchmaking, durationPolicy, database: database)
{
    Context = new TestContext("public-spectator"),
    Clients = new TestCallerClients(hub.Proxy),
};
try
{
    await spectatorHub.StartMemoryMatch();
    throw new Exception("spectator started a public game");
}
catch (HubException) { Console.WriteLine("PASS spectators cannot start public games"); }
try
{
    await spectatorHub.SetActiveGame(null);
    throw new Exception("spectator changed the configured public game");
}
catch (HubException) { Console.WriteLine("PASS public room game selection is fixed"); }
var publicPlayerHub = new RoomHub(rooms, presence, usage, wallet, moderation, games, tabooCards, avatars, privateCalls, socialFeatures, activityPayments, okey101Settings, okey101Matchmaking, durationPolicy, database: database)
{
    Context = new TestContext("public-player-one"),
    Clients = new TestCallerClients(hub.Proxy),
};
await database.TryCreateAsync($"accounts/{publicPlayerOne:N}", new FirebaseAccountRecord(publicPlayerOne, "", "", "One", "", 0));
await database.TryCreateAsync($"wallets/{publicPlayerOne:N}", new FirebaseWalletRecord());
await avatars.SaveOptionsAsync("aurora-fox", new("general", 10));
try { await publicPlayerHub.SetAvatar("aurora-fox"); throw new Exception("unowned paid avatar was selectable in room"); }
catch (HubException) { }
await database.DeleteAsync("settings/avatarOptions/aurora-fox");
foreach (var avatarId in new[] { "admin-gold", "admin-crimson", "admin-sovereign" })
{
    try { await publicPlayerHub.SetAvatar(avatarId); throw new Exception("non-admin selected an admin avatar in a room"); }
    catch (HubException) { }
}
await SetAdminFixtureAsync(database, publicPlayerOne);
foreach (var avatarId in new[] { "admin-gold", "admin-crimson" })
{
    await publicPlayerHub.SetAvatar(avatarId);
    Check(publicGameLive.Members["public-player-one"].AvatarId == avatarId, "delegated admin uses their role avatar in a room");
}
foreach (var avatarId in new[] { "admin-sovereign", "bee" })
{
    await publicPlayerHub.SetAvatar(avatarId);
    Check(publicGameLive.Members["public-player-one"].AvatarId == avatarId,
        "delegated admins can use root and regular avatars in a room");
}
await avatars.SaveOptionsAsync("aurora-fox", new("general", 10));
await publicPlayerHub.SetAvatar("aurora-fox");
Check(publicGameLive.Members["public-player-one"].AvatarId == "aurora-fox",
    "delegated admins can select paid avatars in a room without owning them");
await database.DeleteAsync("settings/avatarOptions/aurora-fox");
await database.DeleteAsync($"customRoles/accounts/{publicPlayerOne:N}");
foreach (var avatarId in new[] { "aurora-fox", "moon-cat", "panda-star", "coral-axolotl", "cloud-dragon", "neon-robot", "berry-frog", "star-owl", "cosmic-whale", "meadow-bunny" })
    await wallet.AddAvatarAsync(publicPlayerOne, avatarId, purchase: false);
foreach (var avatarId in new[] { "hero-star", "hero-lightning", "hero-moon", "hero-nature", "astronaut", "wizard", "pirate", "ghost", "bee", "mushroom", "octopus", "aurora-fox", "moon-cat", "panda-star", "coral-axolotl", "cloud-dragon", "neon-robot", "berry-frog", "star-owl", "cosmic-whale", "meadow-bunny" })
{
    await publicPlayerHub.SetAvatar(avatarId);
    Check(publicGameLive.Members["public-player-one"].AvatarId == avatarId, $"{avatarId} can be selected in a room");
}
var publicPlayerTwoHub = new RoomHub(rooms, presence, usage, wallet, moderation, games, tabooCards, avatars, privateCalls, socialFeatures, activityPayments, okey101Settings, okey101Matchmaking, durationPolicy)
{
    Context = new TestContext("public-player-two"),
    Clients = new TestCallerClients(hub.Proxy),
};
var publicPlayerThree = Guid.NewGuid();
publicGameLive.Members["public-player-three"] = new LiveMember("public-player-three", "Three", false, false, false, publicPlayerThree, SeatIndex: 2);
presence.Track("public-player-three", publicGameLive.Id);
var publicPlayerThreeHub = new RoomHub(rooms, presence, usage, wallet, moderation, games, tabooCards, avatars, privateCalls, socialFeatures, activityPayments, okey101Settings, okey101Matchmaking, durationPolicy)
{
    Context = new TestContext("public-player-three"),
    Clients = new TestCallerClients(hub.Proxy),
};
await publicPlayerHub.SetPublicGameParticipation(true);
await publicPlayerTwoHub.SetPublicGameParticipation(true);
try
{
    await publicPlayerThreeHub.SetPublicGameParticipation(true);
    throw new Exception("public game accepted more participants than its capacity");
}
catch (HubException) { Console.WriteLine("PASS public game participation respects the two-player limit"); }
await publicPlayerHub.StartMemoryMatch();
Check(publicGameLive.MemoryMatch is not null &&
      publicGameLive.MemoryMatch.Snapshot().Players.OrderBy(id => id).SequenceEqual(new[] { publicPlayerOne, publicPlayerTwo }.OrderBy(id => id)),
    "only selected public game participants play");
Check(publicGameLive.Members["public-player-one"].SeatIndex == 0 &&
      publicGameLive.Members["public-player-two"].SeatIndex == 1 &&
      publicGameLive.Members["public-player-three"].SeatIndex == 2 &&
      publicGameLive.Members.ContainsKey("public-spectator"),
    "players and other voice members keep their seats when a public game starts");
Check(!publicGameLive.IsInVoice(publicGameLive.Members["public-spectator"], LiveRoom.Now()),
    "spectator sending likes is not in voice");
foreach (var count in new[] { 2, 3 })
{
    var ids = Enumerable.Range(0, count).Select(_ => Guid.NewGuid()).ToArray();
    var room = presence.GetOrCreate(Guid.NewGuid(), true, false, ids[0], false, 4, true);
    room.ActiveGame = "backgammon";
    for (var index = 0; index < count; index++)
    {
        var connectionId = $"direct-pair-{room.Id:N}-{index}";
        room.Members[connectionId] = new LiveMember(connectionId, $"Oyuncu {index}", false, false,
            index == 0, ids[index], IsRoomOwner: index == 0, SeatIndex: index);
        presence.Track(connectionId, room.Id);
    }
    var ownerConnection = room.Members.Values.Single(member => member.IsRoomOwner).ConnectionId;
    var ownerHub = new RoomHub(rooms, presence, usage, wallet, moderation, games, tabooCards, avatars, privateCalls,
        socialFeatures, activityPayments, okey101Settings, okey101Matchmaking, durationPolicy, database: database)
    { Context = new TestContext(ownerConnection), Clients = new TestCallerClients(hub.Proxy) };
    await ownerHub.SetGroupTwoPlayerMode("pair");
    Check(count == 2 ? room.Backgammon?.Snapshot().Players.SequenceEqual(ids) == true :
        room.Backgammon is null && room.PublicGameParticipants.Count == 0,
        "pair mode starts with exactly two seated players and requires selection when more are present");
}
foreach (var gameId in new[] { "backgammon", "memory-match" })
{
    foreach (var cardKind in new RoomCardKind?[] { RoomCardKind.Daily, RoomCardKind.Unlimited, null })
    {
        var groupOwner = Guid.NewGuid();
        var groupPlayerIds = Enumerable.Range(0, 3).Select(_ => Guid.NewGuid()).ToArray();
        var groupRoom = presence.GetOrCreate(Guid.NewGuid(), true, false, groupOwner, false, 4, true);
        groupRoom.CardKind = cardKind;
        groupRoom.ActiveGame = gameId;
        groupRoom.GroupTwoPlayerMode = "pair";
        var groupHubs = groupPlayerIds.Select((id, index) =>
        {
            var connectionId = $"group-two-player-{gameId}-{groupRoom.Id:N}-{index}";
            groupRoom.Members[connectionId] = new LiveMember(connectionId, $"Player {index}", false, false, false, id, SeatIndex: index);
            presence.Track(connectionId, groupRoom.Id);
            return new RoomHub(rooms, presence, usage, wallet, moderation, games, tabooCards, avatars, privateCalls,
                socialFeatures, activityPayments, okey101Settings, okey101Matchmaking, durationPolicy, database: database)
            {
                Context = new TestContext(connectionId),
                Clients = new TestCallerClients(hub.Proxy)
            };
        }).ToArray();
        await groupHubs[0].SetPublicGameParticipation(true);
        Check(groupRoom.Backgammon is null && groupRoom.MemoryMatch is null,
            $"{gameId} in group room {cardKind} waits for a second player");
        groupRoom.PublicGameParticipants.Add(groupPlayerIds[1]);
        try
        {
            if (gameId == "backgammon") await groupHubs[2].StartBackgammon();
            else await groupHubs[2].StartMemoryMatch();
            throw new Exception("group spectator started the game");
        }
        catch (HubException error)
        {
            Check(error.Message.Contains("oyuncu olarak katılmalısın"),
                $"{gameId} in group room {cardKind} cannot be started by a spectator");
        }
        groupRoom.PublicGameParticipants.Remove(groupPlayerIds[1]);
        await groupHubs[1].SetPublicGameParticipation(true);
        var selectedPlayers = gameId == "backgammon"
            ? groupRoom.Backgammon?.Snapshot().Players
            : groupRoom.MemoryMatch?.Snapshot().Players;
        Check(selectedPlayers is not null && selectedPlayers.SequenceEqual(groupPlayerIds[..2]),
            $"{gameId} in group room {cardKind} starts automatically with the two participants, not the owner or spectator");
        try { await groupHubs[2].SetPublicGameParticipation(true); throw new Exception("third group player joined"); }
        catch (HubException) { }
        try
        {
            if (gameId == "backgammon") await groupHubs[2].RollBackgammon();
            else await groupHubs[2].FlipMemoryCard(0);
            throw new Exception("group spectator played");
        }
        catch (HubException) { }
        Check(groupRoom.PublicGameParticipants.SequenceEqual(groupPlayerIds[..2]),
            $"{gameId} in group room {cardKind} keeps the spectator out of the game");
    }
}
foreach (var gameId in new[] { "backgammon", "memory-match" })
{
    var tournamentIds = Enumerable.Range(0, 5).Select(_ => Guid.NewGuid()).ToArray();
    var tournamentRoom = presence.GetOrCreate(Guid.NewGuid(), true, false, tournamentIds[0], false, 4, true);
    tournamentRoom.ActiveGame = gameId;
    var eventClients = Enumerable.Range(0, 5).Select(_ => new TestCallerClients(hub.Proxy)).ToArray();
    var tournamentHubs = tournamentIds.Select((id, index) =>
    {
        var connectionId = $"tournament-{gameId}-{tournamentRoom.Id:N}-{index}";
        tournamentRoom.Members[connectionId] = new LiveMember(connectionId, $"Oyuncu {index}", false, false,
            index == 0, id, IsRoomOwner: index == 0, SeatIndex: index < 4 ? index : null);
        presence.Track(connectionId, tournamentRoom.Id);
        return new RoomHub(rooms, presence, usage, wallet, moderation, games, tabooCards, avatars, privateCalls,
            socialFeatures, activityPayments, okey101Settings, okey101Matchmaking, durationPolicy)
        {
            Context = new TestContext(connectionId), Clients = eventClients[index]
        };
    }).ToArray();
    try { await tournamentHubs[1].SetGroupTwoPlayerMode("elimination"); throw new Exception("non-manager selected mode"); }
    catch (HubException) { }
    await tournamentHubs[0].SetGroupTwoPlayerMode("elimination");
    for (var index = 0; index < 4; index++) await tournamentHubs[index].JoinTournament(true);
    try { await tournamentHubs[4].JoinTournament(true); throw new Exception("listener joined tournament"); }
    catch (HubException) { }
    try { await tournamentHubs[1].StartTournament(); throw new Exception("non-manager started tournament"); }
    catch (HubException) { }
    if (gameId == "backgammon")
    {
        try { await tournamentHubs[0].StartTournament(); throw new Exception("unprepared tournament started"); }
        catch (HubException) { }
        try { await tournamentHubs[1].PrepareTournament(); throw new Exception("non-manager prepared tournament"); }
        catch (HubException) { }
        await tournamentHubs[0].PrepareTournament();
    }
    await tournamentHubs[0].StartTournament();
    var matches = tournamentRoom.Tournament!.CurrentRound!.Slots.Select(slot => slot.Match).OfType<TournamentMatch>().ToArray();
    var activePlayer = Array.IndexOf(tournamentIds, matches[0].Players[0].AccountId);
    try { await tournamentHubs[activePlayer].WatchTournamentMatch(matches[1].Id); throw new Exception("active player watched another match"); }
    catch (HubException) { }
    await tournamentHubs[4].WatchTournamentMatch(matches[1].Id);
    try
    {
        if (gameId == "backgammon") await tournamentHubs[4].TournamentRoll(matches[1].Id);
        else await tournamentHubs[4].TournamentFlip(matches[1].Id, 0);
        throw new Exception("spectator played in tournament");
    }
    catch (HubException) { }
    var deliveredViews = eventClients[0].ClientEvents.Where(item => item.Method == "tournamentChanged")
        .Select(item => item.Args[0]).OfType<TournamentView>().Where(view => view.Started).ToArray();
    Check(matches.Length == 2 && deliveredViews.Length == 5 &&
          deliveredViews.Where(view => view.WatchingMatch is not null).All(view =>
              view.Game == "backgammon" ? view.Backgammon is not null : view.MemoryMatch is not null),
        $"{gameId} tournament starts two simultaneous matches and sends filtered views separately");
}
var likeCountController = new MemberLikesController(database);
As(likeCountController, publicPlayerTwo);
async Task<int> ProfileLikes() =>
    ((MemberLikeCount)((OkObjectResult)await likeCountController.Me(default)).Value!).Count;
Check(await ProfileLikes() == 0 && likeCountController.Response.Headers.CacheControl == "no-store",
    "profile starts at zero likes and prevents caching");
var likeWatcher = new RoomHub(rooms, presence, usage, wallet, moderation, games, tabooCards, avatars, privateCalls,
    socialFeatures, activityPayments, okey101Settings, okey101Matchmaking, durationPolicy, database: database)
{
    Context = new TestContext("like-watcher", new ClaimsPrincipal(new ClaimsIdentity(
        [new Claim(ClaimTypes.NameIdentifier, spectatorAccount.ToString())], "test"))),
    Clients = new TestCallerClients(hub.Proxy),
    Groups = hub.Groups,
};
Check(await likeWatcher.WatchMemberLikes(publicPlayerTwo) is { LikeCount: 0, IsLiked: false, Revision: 0 } &&
      hub.GroupsAdded.Contains(("like-watcher", $"member-likes:{publicPlayerTwo:N}")),
    "a shared room permits a personal like-count subscription");
try { await likeWatcher.WatchMemberLikes(Guid.NewGuid()); throw new Exception("unrelated like subscription accepted"); }
catch (HubException) { }
await spectatorHub.LikeMember("public-player-two");
Check((await new MemberLikes(database).GetAsync(publicPlayerTwo, default)).Likers.Count == 1 &&
      hub.Proxy.Arguments.Any(item => item is { Method: "roomLike", Args: [RoomLikeEvent { TargetConnectionId: "public-player-two", LikerConnectionId: "public-spectator", LikeCount: 1, IsLiked: true }] }),
    "a listener can like a person in voice and the change is broadcast");
Check(hub.Proxy.Arguments.Any(item => item.Method == "memberLikeCountChanged" &&
      item.Args is [Guid target, int count, long revision] && target == publicPlayerTwo && count == 1 && revision == 1),
    "the liked account receives its count and revision for profile updates");
Check(((TestCallerClients)spectatorHub.Clients).GroupEvents.Contains(($"member-likes:{publicPlayerTwo:N}", "watchedMemberLikesChanged")) &&
      ((TestCallerClients)spectatorHub.Clients).GroupEvents.Contains((RoomHub.AccountGroup(spectatorAccount), "memberLikedByYou")),
    "a like updates authorized watchers and the liker's other sessions");
Check(await ProfileLikes() == 1, "profile count reflects a new like");
As(likeCountController, publicPlayerOne);
Check(await ProfileLikes() == 0, "profile count is restricted to the authenticated account");
As(likeCountController, publicPlayerTwo);
await spectatorHub.LikeMember("public-player-two");
var firstLike = await new MemberLikes(database).GetAsync(publicPlayerTwo, default);
var eventsBeforeDuplicate = hub.Proxy.Arguments.Count;
var duplicateLike = await spectatorHub.LikeMember("public-player-two");
Check(firstLike is { Revision: 1 } && firstLike.Likers.Count == 1 &&
      duplicateLike is { LikeCount: 1, IsLiked: true, Revision: 1 } &&
      hub.Proxy.Arguments.Count == eventsBeforeDuplicate,
    "repeated likes do not remove the like, increment the revision, or broadcast");
Check(await ProfileLikes() == 1, "profile count remains unchanged after repeated likes");
likeCountController.ControllerContext = new ControllerContext { HttpContext = new DefaultHttpContext() };
Check(await likeCountController.Me(default) is UnauthorizedResult, "profile count rejects a missing account identity");
try { await spectatorHub.LikeMember("public-spectator"); throw new Exception("listener self-like accepted"); }
catch (HubException error)
{
    Check(error.Message == "Kendini beğenemezsin.", "listeners receive the self-like error only for themselves");
}
try { await publicPlayerHub.LikeMember("public-spectator"); throw new Exception("listener target accepted"); }
catch (HubException error)
{
    Check(error.Message == "Yalnızca ses alanındaki kişileri beğenebilirsin.", "members cannot like a listener");
}
try { await spectatorHub.LikeMember("missing-member"); throw new Exception("unknown like target accepted"); }
catch (HubException error)
{
    Check(error.Message == "Kişi odada bulunamadı.", "members cannot like someone outside the room");
}
await publicPlayerHub.LikeMember("public-player-two");
Check((await new MemberLikes(database).GetAsync(publicPlayerTwo, default)).Likers.Count == 2,
    "liking another seated player increments their visible like count");
await publicPlayerHub.LikeMember("public-player-two");
Check((await new MemberLikes(database).GetAsync(publicPlayerTwo, default)).Likers.Count == 2,
    "a repeated like does not remove another member's like");
var anotherLikeRoom = presence.GetOrCreate(Guid.NewGuid(), true, false, null, false, 4, true);
anotherLikeRoom.Members["like-target-new-room"] = new LiveMember("like-target-new-room", "Two", false, false, false, publicPlayerTwo, SeatIndex: 0);
anotherLikeRoom.Members["liker-new-room"] = new LiveMember("liker-new-room", "One", false, false, false, publicPlayerOne);
presence.Track("like-target-new-room", anotherLikeRoom.Id);
presence.Track("liker-new-room", anotherLikeRoom.Id);
var newRoomLiker = new RoomHub(rooms, presence, usage, wallet, moderation, games, tabooCards, avatars, privateCalls, socialFeatures, activityPayments, okey101Settings, okey101Matchmaking, durationPolicy, database: database)
{
    Context = new TestContext("liker-new-room"),
    Clients = new TestCallerClients(hub.Proxy),
};
Check((await newRoomLiker.GetMemberLikeStates(null)).Single(state => state.ConnectionId == "like-target-new-room") is { LikeCount: 2, IsLiked: true },
    "likes and the liker state persist across rooms");
var restartedDatabase = new FirebaseRealtimeDatabase(new HttpClient(handler), GoogleCredential.FromAccessToken("test"), config);
Check((await new MemberLikes(restartedDatabase).GetAsync(publicPlayerTwo, default)).Likers.ContainsKey(publicPlayerOne.ToString("N")),
    "likes persist when the service and database client are recreated");
eventsBeforeDuplicate = hub.Proxy.Arguments.Count;
await newRoomLiker.LikeMember("like-target-new-room");
Check((await publicPlayerHub.GetMemberLikeStates("public-player-two")).Single() is { LikeCount: 2, IsLiked: true } &&
      hub.Proxy.Arguments.Count == eventsBeforeDuplicate,
    "a repeated like in another room remains liked and sends no event");
handler.FailNextPutPath = $"memberLikes/{publicPlayerTwo:N}";
try
{
    await new MemberLikes(database).AddAsync(Guid.NewGuid(), publicPlayerTwo, default);
    throw new Exception("failed like storage was reported as successful");
}
catch (HttpRequestException)
{
    Check((await new MemberLikes(database).GetAsync(publicPlayerTwo, default)).Likers.Count == 2,
        "failed like storage does not change the saved count");
}
var concurrentTarget = Guid.NewGuid();
var concurrentLikers = Enumerable.Range(0, 4).Select(_ => Guid.NewGuid()).ToArray();
await Task.WhenAll(concurrentLikers.Select(id => new MemberLikes(database).AddAsync(id, concurrentTarget, default)));
Check((await new MemberLikes(database).GetAsync(concurrentTarget, default)).Likers.Count == concurrentLikers.Length,
    "concurrent likes from different accounts are preserved");
var sameLiker = Guid.NewGuid();
var sameTarget = Guid.NewGuid();
var concurrentDuplicates = await Task.WhenAll(Enumerable.Range(0, 4)
    .Select(_ => new MemberLikes(database).AddAsync(sameLiker, sameTarget, default)));
var sameRecord = await new MemberLikes(database).GetAsync(sameTarget, default);
Check(concurrentDuplicates.Count(result => result.Added) == 1 && sameRecord.Likers.Count == 1 && sameRecord.Revision == 1,
    "concurrent likes from the same account are added only once");
publicGameLive.Members["public-player-one-alt"] = new LiveMember("public-player-one-alt", "One", false, false, false, publicPlayerOne, SeatIndex: 3);
try { await publicPlayerHub.LikeMember("public-player-one-alt"); throw new Exception("account self-like accepted through another connection"); }
catch (HubException error)
{
    Check(error.Message == "Kendini beğenemezsin.", "members cannot like themselves through another connection");
}
publicGameLive.Members.Remove("public-player-one-alt");
try { await publicPlayerHub.LikeMember("public-player-one"); throw new Exception("self-like accepted"); }
catch (HubException) { Console.WriteLine("PASS members cannot like themselves"); }

var tabooMembers = Enumerable.Range(0, 4)
    .Select(index => new LiveMember($"taboo-{index}", $"Player {index}", false, false, false, Guid.NewGuid(), SeatIndex: index))
    .ToArray();
var taboo = new TabooGame(tabooMembers, 10_000, new Random(7));
var clueGiverView = taboo.ViewFor(tabooMembers[0].ConnectionId);
var teammateView = taboo.ViewFor(tabooMembers[2].ConnectionId);
var opponentView = taboo.ViewFor(tabooMembers[1].ConnectionId);
Check(clueGiverView.Word is not null && clueGiverView.ForbiddenWords.Length == 5 &&
      teammateView.Word is null && opponentView.Word is not null && opponentView.ForbiddenWords.Length == 5 && opponentView.CanBuzz,
    "Taboo hides the card from teammates and shares it with the opposing team");
Check(!TabooGame.CanStart(presence.GetOrCreate(Guid.NewGuid(), true, false, null, false), 3) &&
      TabooGame.CanStart(presence.GetOrCreate(Guid.NewGuid(), true, false, null, false), 4),
    "Taboo requires an even active player count");
Check(taboo.Correct(tabooMembers[0].ConnectionId, 10_001) &&
      taboo.ViewFor(tabooMembers[0].ConnectionId).Scores[0] == 1,
    "Taboo correct answer awards a point");
Check(taboo.EndTurn(tabooMembers[0].ConnectionId, 10_002) &&
      taboo.ViewFor(tabooMembers[1].ConnectionId).CurrentTeam == 1,
    "Taboo alternates team turns");
var buzzerGame = new TabooGame(tabooMembers, 20_000, new Random(11));
Check(buzzerGame.Buzz(tabooMembers[1].ConnectionId, 20_001) &&
      buzzerGame.ViewFor(tabooMembers[0].ConnectionId).Scores[0] == -1 &&
      buzzerGame.ViewFor(tabooMembers[0].ConnectionId).Scores[1] == 1,
    "Taboo buzzer gives the opposing team a point and penalizes the active team");
Check(buzzerGame.AdvanceIfExpired(80_000) && buzzerGame.ViewFor(tabooMembers[1].ConnectionId).CurrentTeam == 1,
    "Taboo advances when the turn timer expires");
var timedGame = new TabooGame(tabooMembers, 1_000, new Random(9));
Check(timedGame.AdvanceIfExpired(61_000) &&
      timedGame.ViewFor(tabooMembers[1].ConnectionId) is { TransitionEndsAt: 66_000, Word: null },
    "Taboo starts a five-second transition with the next card hidden");
timedGame.SetPaused(true, 63_000);
Check(!timedGame.AdvanceIfExpired(70_000), "paused transition does not advance");
timedGame.SetPaused(false, 70_000);
Check(!timedGame.AdvanceIfExpired(72_999) && timedGame.AdvanceIfExpired(73_000) &&
      timedGame.ViewFor(tabooMembers[1].ConnectionId).Word is not null,
    "resuming preserves the remaining transition time");
var dynamicGame = new TabooGame(tabooMembers, 1_000, new Random(4));
var extraA = new LiveMember("extra-a", "Extra A", false, false, false, Guid.NewGuid());
var extraB = new LiveMember("extra-b", "Extra B", false, false, false, Guid.NewGuid());
dynamicGame.AddPlayer(extraA, 0, 1_001);
try { dynamicGame.AddPlayer(extraB, 0, 1_002); throw new Exception("unbalanced Taboo team accepted"); }
catch (InvalidOperationException) { }
dynamicGame.AddPlayer(extraB, 1, 1_002);
Check(dynamicGame.ViewFor(extraA.ConnectionId).Word is null && dynamicGame.ViewFor(extraB.ConnectionId).Word is not null &&
      dynamicGame.ViewFor("spectator").Word is null, "late players see only the card allowed for their team");
Check(dynamicGame.RemovePlayer(tabooMembers[0].ConnectionId, 1_003) &&
      dynamicGame.ViewFor(extraB.ConnectionId) is { CurrentTeam: 1, TransitionEndsAt: not null, Word: null },
    "departing clue giver advances to the next team with a countdown");
try { dynamicGame.AddPlayer(tabooMembers[0], 1, 1_004); throw new Exception("team change accepted"); }
catch (InvalidOperationException) { }
dynamicGame.AddPlayer(tabooMembers[0], 0, 1_004);
Check(dynamicGame.IsPlayer(tabooMembers[0].ConnectionId), "returning player can rejoin their original team");
var waitingGame = new TabooGame(tabooMembers.Take(2), 1_000, isOneToOne: true);
waitingGame.RemovePlayer(tabooMembers[0].ConnectionId, 2_000);
Check(waitingGame.ViewFor(tabooMembers[1].ConnectionId).WaitingForPlayers &&
      !waitingGame.AdvanceIfExpired(20_000), "empty team freezes the game instead of ending it");
waitingGame.AddPlayer(tabooMembers[0], 0, 20_000);
Check(!waitingGame.ViewFor(tabooMembers[1].ConnectionId).WaitingForPlayers &&
      waitingGame.ViewFor(tabooMembers[1].ConnectionId).TransitionEndsAt == 25_000,
    "returning player resumes the pending countdown");
var previewRoom = presence.GetOrCreate(Guid.NewGuid(), true, false, null, false);
previewRoom.Members["voice"] = new LiveMember("voice", "Voice", false, true, false, SeatIndex: 0, AvatarId: "hero-star");
previewRoom.Members["expired"] = new LiveMember("expired", "Expired", true, false, false, ExpiresAt: LiveRoom.Now() - 1, SeatIndex: 1);
previewRoom.Members["listener"] = new LiveMember("listener", "Listener", false, false, false);
previewRoom.Members["hidden-camera"] = new LiveMember("hidden-camera", "Hidden", false, true, false, IsHiddenFromListeners: true);
var voicePreview = presence.GetVoicePreview(previewRoom.Id);
Check(voicePreview is { VoiceCount: 1, ListenerCount: 2, CameraCount: 1 } &&
      voicePreview.VoiceMembers.Single() is { DisplayName: "Voice", AvatarId: "hero-star" },
    "room preview counts open cameras while excluding hidden members and expired voice sessions");
var previewOwner = Guid.NewGuid();
var previewInvitee = Guid.NewGuid();
var previewOutsider = Guid.NewGuid();
await database.PatchRootAsync(new Dictionary<string, object?>
{
    [$"accounts/{previewOwner:N}"] = new FirebaseAccountRecord(previewOwner, "", "", "Owner", "", 0, AvatarId: "wizard"),
    [$"accounts/{previewInvitee:N}"] = new FirebaseAccountRecord(previewInvitee, "", "", "Friend", "", 0, AvatarId: "hero-star"),
    [$"friendships/{previewOwner:N}/{previewInvitee:N}"] = true,
    [$"friendships/{previewInvitee:N}/{previewOwner:N}"] = true
});
var privatePreviewRoom = await rooms.CreateAsync(new CreateRoomRequest("Private", "Owner", previewOwner, IsOneToOne: true, InvitedFriendAccountId: previewInvitee));
var defaultPrivateRoom = await rooms.CreateAsync(new CreateRoomRequest(null, "Ignored name", previewOwner, IsOneToOne: true, InvitedFriendAccountId: previewInvitee));
await database.UpdateAsync<FirebaseRoomRecord>($"rooms/{privatePreviewRoom.Id:N}", record =>
{
    record.AcceptedAccountIds.Add(previewInvitee);
    return record;
});
Check(defaultPrivateRoom.Name == "Owner Odası", "unnamed private rooms use the authenticated creator's name");
var privatePreviewLive = presence.GetOrCreate(privatePreviewRoom.Id, false, false, previewOwner, true);
privatePreviewLive.Members["owner"] = new LiveMember("owner", "Owner", false, false, true, previewOwner, AvatarId: "bee");
privatePreviewLive.Members["friend"] = new LiveMember("friend", "Friend", false, false, false, previewInvitee, AvatarId: "hero-star");
var publicRoomsController = new RoomsController(rooms, presence, hub, socialFeatures, moderation, creationPayments, database, okey101Matchmaking);
publicRoomsController.ControllerContext = new ControllerContext { HttpContext = new DefaultHttpContext() };
var publicCards = (RoomSummaryDto[])((OkObjectResult)(await publicRoomsController.Public()).Result!).Value!;
Check(publicCards.Single(room => room.JoinCode == "PUB005") is { Name: "Bi Kahve", Category: "Sohbet" } &&
      publicCards.Single(room => room.JoinCode == "PUB006") is { Name: "Bi Mola", Category: "Sohbet" } &&
      (await rooms.GetByCodeAsync("PUB005"))?.Name == "Bi Kahve" &&
      (await rooms.GetByCodeAsync("PUB006"))?.Name == "Bi Mola",
    "new public rooms are listed and accessible by their join codes");
Check(publicCards.Single(room => room.Id == gameRoom.Id) is { VoiceCount: 0, VoiceCapacity: 4 } &&
      publicCards.Single(room => room.Id == openMicRoom.Id).VoiceCapacity is null &&
      publicCards.Single(room => room.JoinCode == "PUB003").VoiceCapacity is null,
    "public room cards expose seat capacity only for seated rooms");
var capacityLive = presence.GetOrCreate(gameRoom.Id, true, false, null, false, 4);
capacityLive.Members["capacity-one"] = new LiveMember("capacity-one", "One", false, false, false, SeatIndex: 0);
capacityLive.Members["capacity-two"] = new LiveMember("capacity-two", "Two", false, false, false, SeatIndex: 1);
publicCards = (RoomSummaryDto[])((OkObjectResult)(await publicRoomsController.Public()).Result!).Value!;
Check(publicCards.Single(room => room.Id == gameRoom.Id) is { VoiceCount: 2, VoiceCapacity: 4 },
    "public room cards show the occupied seat count and capacity");
capacityLive.Members.Clear();
As(publicRoomsController, previewOwner);
var ownerPreviews = (RoomSummaryDto[])((OkObjectResult)(await publicRoomsController.Mine()).Result!).Value!;
var privateCard = ownerPreviews.Single(room => room.Id == privatePreviewRoom.Id);
Check(privateCard is { VoiceCount: 2, VoiceCapacity: 2 } &&
      privateCard.OwnerDisplayName is null && privateCard.OwnerAvatarId is null &&
      privateCard.Participants is { } previewParticipants &&
      previewParticipants.Any(member => member.IsOwner && member.AvatarId == "bee") &&
      previewParticipants.Any(member => !member.IsOwner && member.AvatarId == "hero-star"),
    "private room preview includes the creator and live participants with their avatars");
privatePreviewLive.CanUseYouTube = true;
privatePreviewLive.Playback = new PlaybackState(Guid.NewGuid(), true, 0, LiveRoom.Now());
Check(presence.GetVoicePreview(privatePreviewRoom.Id).Activity == "youtube",
    "private room previews show active video");
privatePreviewLive.Playback = privatePreviewLive.Playback with { Playing = false };
Check(presence.GetVoicePreview(privatePreviewRoom.Id).Activity is null,
    "a selected but paused video is not exposed as playing");
privatePreviewLive.CanUseYouTube = false;
foreach (var selectedGame in new[] { "backgammon", "memory-match", "taboo", "element-parkour" })
{
    privatePreviewLive.ActiveGame = selectedGame;
    Check(presence.GetVoicePreview(privatePreviewRoom.Id).Activity == selectedGame,
        $"selected but unstarted game {selectedGame} is visible on the room card");
}
privatePreviewLive.ActiveGame = "memory-match";
privatePreviewLive.MemoryMatch = new MemoryMatch(previewOwner, previewInvitee, _ => 0);
ownerPreviews = (RoomSummaryDto[])((OkObjectResult)(await publicRoomsController.Mine()).Result!).Value!;
Check(ownerPreviews.Single(room => room.Id == privatePreviewRoom.Id).Activity == "memory-match",
    "private room cards identify the selected game");
privatePreviewLive.ActiveGame = null;
privatePreviewLive.MemoryMatch = null;
privatePreviewLive.Members.Remove("friend");
privatePreviewLive.Members.Remove("owner");
ownerPreviews = (RoomSummaryDto[])((OkObjectResult)(await publicRoomsController.Mine()).Result!).Value!;
Check(ownerPreviews.Single(room => room.Id == privatePreviewRoom.Id) is
      { OwnerDisplayName: null, OwnerAvatarId: null, Participants.Count: 2 } &&
      ownerPreviews.Single(room => room.Id == privatePreviewRoom.Id).Participants!.All(member => !member.IsInRoom),
    "pair-room members are marked outside the room when absent");
var privateDetails = (RoomDto)((OkObjectResult)(await publicRoomsController.Get(privatePreviewRoom.Id)).Result!).Value!;
var privateCodeDetails = (RoomDto)((OkObjectResult)(await publicRoomsController.GetByCode(privatePreviewRoom.JoinCode)).Result!).Value!;
Check(!privateDetails.Members.Any() && !privateCodeDetails.Members.Any(),
    "room details do not expose stored member identities outside the room");
privatePreviewLive.Members["owner"] = new LiveMember("owner", "Owner", false, false, true, previewOwner, AvatarId: "bee");
var groupPreview = presence.GetOrCreate(Guid.NewGuid(), false, false, previewOwner, false);
groupPreview.Members["owner"] = new LiveMember("owner", "Owner listener", false, false, true, previewOwner);
groupPreview.Members["expired"] = new LiveMember("expired", "Expired", true, false, false, ExpiresAt: LiveRoom.Now() - 1);
groupPreview.Members["voice"] = new LiveMember("voice", "Voice", false, false, false, previewInvitee,
    ExpiresAt: LiveRoom.Now() + 60_000, AvatarId: "panda-star");
Check(presence.GetVoicePreview(groupPreview.Id) is { VoiceCount: 1, ListenerCount: 2 } &&
      presence.GetPrivateRoomParticipants(groupPreview.Id).Single() is { DisplayName: "Voice", AvatarId: "panda-star", IsOwner: false } &&
      presence.GetPrivateRoomParticipants(previewRoom.Id).Count == 0,
    "private previews include muted voice participants but count listeners and expired members without listing them");
var seatedGroupPreview = presence.GetOrCreate(Guid.NewGuid(), true, false, previewOwner, false);
seatedGroupPreview.Members["listener"] = new LiveMember("listener", "Owner listener", false, false, true, previewOwner);
seatedGroupPreview.Members["voice"] = new LiveMember("voice", "Seated", false, false, false, previewInvitee, SeatIndex: 0);
Check(presence.GetVoicePreview(seatedGroupPreview.Id) is { VoiceCount: 1, ListenerCount: 1 } &&
      presence.GetPrivateRoomParticipants(seatedGroupPreview.Id).Single().DisplayName == "Seated",
    "group previews list only occupied voice seats and count a listening founder");
var founderExpiry = LiveRoom.Now() + 120_000;
seatedGroupPreview.Members["listener"] = seatedGroupPreview.Members["listener"] with { ExpiresAt = founderExpiry, SeatIndex = 1 };
seatedGroupPreview.Members["voice"] = seatedGroupPreview.Members["voice"] with { ExpiresAt = founderExpiry + 60_000, IsHost = true };
Check(presence.GetVoicePreview(seatedGroupPreview.Id).OwnerExpiresAt == founderExpiry,
    "room preview uses the founder's remaining time rather than the host's");
seatedGroupPreview.Members["listener"] = seatedGroupPreview.Members["listener"] with { ExpiresAt = LiveRoom.Now() - 1 };
Check(presence.GetVoicePreview(seatedGroupPreview.Id).OwnerExpiresAt is null,
    "expired founder time is not used for room ordering");
seatedGroupPreview.Members["listener"] = seatedGroupPreview.Members["listener"] with { ExpiresAt = founderExpiry };
seatedGroupPreview.DisconnectedOwner = seatedGroupPreview.Members["listener"];
seatedGroupPreview.OwnerReconnectUntil = LiveRoom.Now() + 30_000;
seatedGroupPreview.Members.Remove("listener");
Check(presence.GetVoicePreview(seatedGroupPreview.Id).OwnerExpiresAt == founderExpiry,
    "founder expiry is preserved during the reconnect grace period");
seatedGroupPreview.OwnerReconnectUntil = LiveRoom.Now() - 1;
Check(presence.GetVoicePreview(seatedGroupPreview.Id).OwnerExpiresAt is null &&
      presence.GetVoicePreview(previewRoom.Id).OwnerExpiresAt is null,
    "absent founders and rooms without founders have no founder expiry");
groupPreview.Members.Clear();
seatedGroupPreview.Members.Clear();
var snapshotPresence = new RoomPresence();
var snapshotRoom = snapshotPresence.GetOrCreate(Guid.NewGuid(), true, false, Guid.NewGuid(), false);
using (var snapshotStart = new ManualResetEventSlim())
{
    var writer = Task.Run(() =>
    {
        snapshotStart.Wait();
        for (var i = 0; i < 10_000; i++)
        {
            lock (snapshotRoom.Sync)
            {
                if (i % 2 == 0) snapshotRoom.Members["speaker"] = new LiveMember("speaker", "Speaker", false, false, false, SeatIndex: 0);
                else snapshotRoom.Members.Remove("speaker");
            }
            Thread.Yield();
        }
    });
    snapshotStart.Set();
    var snapshotsMatch = true;
    for (var i = 0; i < 10_000; i++)
    {
        var (snapshot, participants) = snapshotPresence.GetRoomCardPreview(snapshotRoom.Id);
        snapshotsMatch &= snapshot.VoiceCount == participants.Count;
    }
    await writer;
    Check(snapshotsMatch, "room card counts and participants remain consistent during concurrent changes");
}
As(publicRoomsController, previewOutsider);
var outsiderPreviews = (RoomSummaryDto[])((OkObjectResult)(await publicRoomsController.Mine()).Result!).Value!;
Check(outsiderPreviews.All(room => room.Id != privatePreviewRoom.Id), "unauthorized account cannot see private room preview");
await database.UpdateAsync<FirebaseRoomRecord>($"rooms/{privatePreviewRoom.Id:N}", record =>
{
    record.AcceptedAccountIds.Remove(previewInvitee);
    return record;
});
As(publicRoomsController, previewInvitee);
var pendingPreviews = (RoomInviteDto[])((OkObjectResult)(await publicRoomsController.Invitations()).Result!).Value!;
Check(pendingPreviews.Single(invite => invite.RoomId == privatePreviewRoom.Id).VoicePreview is null,
    "pending private invitation does not expose a voice preview");
Check(await rooms.GetOtherPrivateParticipantAsync(privatePreviewRoom.Id, previewOwner) is null,
    "pending invitee does not receive a room arrival notification");
Check(await rooms.AcceptInvitationAsync(privatePreviewRoom.Id, previewInvitee), "private preview invitation accepted");
var playlistsController = new PlaylistsController(database, rooms);
As(playlistsController, previewInvitee);
var createdRoomPlaylist = (PlaylistDto)((OkObjectResult)(await playlistsController.CreateRoom(privatePreviewRoom.Id, new CreatePlaylistRequest("Ortak"))).Result!).Value!;
Check((await playlistsController.AddTrackToRoom(privatePreviewRoom.Id, createdRoomPlaylist.Id,
        new AddPlaylistTrackRequest("https://www.youtube.com/watch?v=abcdefghijk", "Şarkı", null, "YouTube"))).Result is OkObjectResult,
    "both participants can add tracks to a one-to-one room playlist");
As(playlistsController, previewOwner);
var sharedPlaylists = (IReadOnlyList<PlaylistDto>)((OkObjectResult)(await playlistsController.GetRoom(privatePreviewRoom.Id)).Result!).Value!;
Check(sharedPlaylists.Single().Tracks.Count == 1, "the owner can see the other participant's room playlist changes");
As(playlistsController, previewOutsider);
Check((await playlistsController.GetRoom(privatePreviewRoom.Id)).Result is NotFoundResult,
    "an outsider cannot access a one-to-one room playlist");
As(playlistsController, previewOwner);
Check((await playlistsController.GetRoom(gameRoom.Id)).Result is NotFoundResult &&
      (await playlistsController.CreateRoom(gameRoom.Id, new CreatePlaylistRequest("Public"))).Result is NotFoundResult &&
      await playlistsController.DeleteRoom(gameRoom.Id, Guid.NewGuid()) is NotFoundResult &&
      (await playlistsController.AddTrackToRoom(gameRoom.Id, Guid.NewGuid(),
          new AddPlaylistTrackRequest("https://www.youtube.com/watch?v=abcdefghijk", "Şarkı", null, "YouTube"))).Result is NotFoundResult &&
      (await playlistsController.RemoveTrackFromRoom(gameRoom.Id, Guid.NewGuid(), Guid.NewGuid())).Result is NotFoundResult,
    "public rooms cannot access or change room playlists");
var playlistGroupOwner = Guid.NewGuid();
var playlistGroup = await rooms.CreateAsync(new CreateRoomRequest("Group", "Owner", playlistGroupOwner, IsPublic: true));
As(playlistsController, playlistGroupOwner);
Check((await playlistsController.GetRoom(playlistGroup.Id)).Result is NotFoundResult &&
      (await playlistsController.CreateRoom(playlistGroup.Id, new CreatePlaylistRequest("Group"))).Result is NotFoundResult,
    "group room founders cannot access or create room playlists");
Check(await rooms.GetOtherPrivateParticipantAsync(privatePreviewRoom.Id, previewOutsider) is null,
    "an unauthorized account cannot obtain the private room participant");
var acceptedPreviews = (RoomSummaryDto[])((OkObjectResult)(await publicRoomsController.Mine()).Result!).Value!;
Check(acceptedPreviews.Single(room => room.Id == privatePreviewRoom.Id).VoiceCount == 1,
    "accepted private room participant receives the voice preview");
var privateRoomJoiner = new ClaimsPrincipal(new ClaimsIdentity([
    new Claim(ClaimTypes.NameIdentifier, previewInvitee.ToString()),
    new Claim(ClaimTypes.Name, "Friend"),
    new Claim("username_unique", "true")
], "test"));
var privateRoomClients = new TestCallerClients(hub.Proxy);
var privateRoomJoinHub = new RoomHub(rooms, presence, usage, wallet, moderation, games, tabooCards, avatars, privateCalls, socialFeatures, activityPayments, okey101Settings, okey101Matchmaking, durationPolicy)
{
    Context = new TestContext("private-invitee", privateRoomJoiner),
    Clients = privateRoomClients,
    Groups = hub.Groups,
};
var privateRoomArrivalEvents = hub.Proxy.Events.Count(name => name == "privateRoomParticipantJoined");
await privateRoomJoinHub.JoinRoom(privatePreviewRoom.JoinCode, "Friend");
Check((await rooms.GetByCodeAsync(privatePreviewRoom.JoinCode, previewInvitee))!.CanUseCamera &&
      !await rooms.SetCameraPermissionAsync(privatePreviewRoom.Id, previewOwner, previewInvitee, false) &&
      (await rooms.GetByCodeAsync(privatePreviewRoom.JoinCode, previewInvitee))!.CanUseCamera,
    "accepted one-to-one participants retain camera access without a separate grant");
Check(hub.Proxy.Events.Count(name => name == "privateRoomParticipantJoined") == privateRoomArrivalEvents,
    "private room owner already in the room receives no arrival notification");
privatePreviewLive.Members.Remove("owner");
await privateRoomJoinHub.JoinRoom(privatePreviewRoom.JoinCode, "Friend");
Check(hub.Proxy.Events.Count(name => name == "privateRoomParticipantJoined") == privateRoomArrivalEvents + 1,
    "absent private room owner receives a notification when the invited participant joins");
Check(privateRoomClients.GroupEvents.Where(e => e.Method == "privateRoomParticipantJoined")
        .Select(e => e.Group).SequenceEqual([RoomHub.AccountGroup(previewOwner)]),
    "invitee arrival is sent to the owner's account group");
var privateRoomOwnerClients = new TestCallerClients(hub.Proxy);
var privateRoomOwnerHub = new RoomHub(rooms, presence, usage, wallet, moderation, games, tabooCards, avatars, privateCalls, socialFeatures, activityPayments, okey101Settings, okey101Matchmaking, durationPolicy)
{
    Context = new TestContext("private-owner", new ClaimsPrincipal(new ClaimsIdentity([
        new Claim(ClaimTypes.NameIdentifier, previewOwner.ToString()),
        new Claim(ClaimTypes.Name, "Owner"),
        new Claim("username_unique", "true")
    ], "test"))),
    Clients = privateRoomOwnerClients,
    Groups = hub.Groups,
};
await privateRoomOwnerHub.JoinRoom(privatePreviewRoom.JoinCode, "Owner");
Check(!privateRoomOwnerClients.GroupEvents.Any(e => e.Method == "privateRoomParticipantJoined"),
    "invitee already in the room receives no arrival notification");
privatePreviewLive.Members.Remove("private-invitee");
await privateRoomOwnerHub.JoinRoom(privatePreviewRoom.JoinCode, "Owner");
Check(privateRoomOwnerClients.GroupEvents.Where(e => e.Method == "privateRoomParticipantJoined")
        .Select(e => e.Group).SequenceEqual([RoomHub.AccountGroup(previewInvitee)]),
    "owner arrival is sent to the absent invitee's account group");
await privateRoomOwnerHub.SetRoomLocked(true);
var buttonAdmin = Guid.NewGuid();
await SetAdminFixtureAsync(database, buttonAdmin, "buttons");
Check(await moderation.CanAccessAdminMenuAsync(buttonAdmin, "buttons"),
    "delegated administrators can receive button-settings permissions");
var adminRoomRequest = await adminRoomJoinRequests.CreateAsync(previewOwner, "Owner", privatePreviewRoom.Id);
var adminRoomInbox = await adminRoomJoinRequests.GetRequestsAsync(buttonAdmin);
Check(adminRoomInbox.Any(request => request.Id == adminRoomRequest.Request.Id),
    "room administrator calls are delivered to button-settings administrators");
Check((await adminRoomJoinRequests.GetRequestsAsync(other)).Length == 0,
    "accounts without button settings cannot read administrator calls");
var adminRoomAccess = await adminRoomJoinRequests.CreateAccessAsync(buttonAdmin, adminRoomRequest.Request.Id);
Check(adminRoomAccess?.JoinCode == privatePreviewRoom.JoinCode,
    "authorized administrators receive short-lived access to the called room");
var delegatedRoomJoinClients = new TestCallerClients(hub.Proxy);
var delegatedRoomJoinHub = new RoomHub(rooms, presence, usage, wallet, moderation, games, tabooCards, avatars,
    privateCalls, socialFeatures, activityPayments, okey101Settings, okey101Matchmaking, durationPolicy, adminRoomJoinRequests: adminRoomJoinRequests)
{
    Context = new TestContext("buttons-admin", new ClaimsPrincipal(new ClaimsIdentity([
        new Claim(ClaimTypes.NameIdentifier, buttonAdmin.ToString()),
        new Claim(ClaimTypes.Name, "Admin"),
        new Claim("username_unique", "true")
    ], "test"))),
    Clients = delegatedRoomJoinClients,
    Groups = hub.Groups,
};
var delegatedJoinSnapshot = await delegatedRoomJoinHub.JoinRoom(adminRoomAccess!.JoinCode, "Admin");
Check(delegatedJoinSnapshot.IsOneToOne && delegatedJoinSnapshot.IsLocked &&
      !(await database.GetAsync<FirebaseRoomRecord>($"rooms/{privatePreviewRoom.Id:N}"))!.MemberAccountIds.Contains(admin),
    "a called administrator can join a locked two-person room without becoming a room participant");
await delegatedRoomJoinHub.LeaveRoom();
var delegatedRejoinSnapshot = await delegatedRoomJoinHub.JoinRoom(adminRoomAccess.JoinCode, "Admin");
Check(delegatedRejoinSnapshot.IsLocked &&
      await adminRoomJoinRequests.HasValidGrantAsync(buttonAdmin, privatePreviewRoom.Id),
    "a called administrator can rejoin the private room after leaving");
await delegatedRoomJoinHub.LeaveRoom();
var notificationsController = new NotificationsController(database, hub, adminRoomJoinRequests);
var repeatedArrivalAccount = Guid.NewGuid();
var repeatedArrivalRoom = Guid.NewGuid();
var firstArrival = await rooms.RecordRoomArrivalAsync(repeatedArrivalAccount,
    new RoomArrivalNotification(Guid.NewGuid(), repeatedArrivalRoom, "Pair room", "PAIR01", "First join", 100));
var replacedArrival = await rooms.RecordRoomArrivalAsync(repeatedArrivalAccount,
    new RoomArrivalNotification(Guid.NewGuid(), repeatedArrivalRoom, "Pair room", "PAIR01", "Latest join", 200));
var pendingArrivals = await database.GetAsync<Dictionary<string, RoomArrivalNotification>>(
    $"roomArrivalNotifications/{repeatedArrivalAccount:N}");
Check(pendingArrivals is { Count: 1 } &&
      pendingArrivals.Values.Single() is { ParticipantName: "Latest join", CreatedAt: 200 } &&
      replacedArrival.Id == firstArrival.Id,
    "unseen pair-room arrivals replace the previous notification with the latest join");
As(notificationsController, repeatedArrivalAccount);
Check(await notificationsController.MarkSeen(new([$"arrival:{replacedArrival.Id}"])) is NoContentResult,
    "pair-room arrival can be marked seen");
var nextArrival = await rooms.RecordRoomArrivalAsync(repeatedArrivalAccount,
    new RoomArrivalNotification(Guid.NewGuid(), repeatedArrivalRoom, "Pair room", "PAIR01", "After seen", 300));
pendingArrivals = await database.GetAsync<Dictionary<string, RoomArrivalNotification>>(
    $"roomArrivalNotifications/{repeatedArrivalAccount:N}");
Check(pendingArrivals is { Count: 2 } &&
      pendingArrivals.Values.Any(arrival => arrival.Id == nextArrival.Id && arrival.ParticipantName == "After seen"),
    "a new pair-room arrival is separate after the previous notification was seen");
As(notificationsController, admin);
var adminNotificationData = JsonSerializer.SerializeToElement(((OkObjectResult)await notificationsController.Get()).Value, new JsonSerializerOptions(JsonSerializerDefaults.Web));
Check(adminNotificationData.GetProperty("adminRoomRequests").EnumerateArray()
        .Any(request => request.GetProperty("id").GetGuid() == adminRoomRequest.Request.Id),
    "button administrators receive room calls in the notifications feed");
As(notificationsController, previewOwner);
var arrivalData = JsonSerializer.SerializeToElement(((OkObjectResult)await notificationsController.Get()).Value, new JsonSerializerOptions(JsonSerializerDefaults.Web));
var arrival = arrivalData.GetProperty("arrivals").EnumerateArray().Single();
Check(arrival.GetProperty("roomId").GetGuid() == privatePreviewRoom.Id &&
      arrival.GetProperty("participantName").GetString() == "Friend",
    "private room arrival is stored for the absent participant");
var seenId = $"friend:{previewInvitee}:2026-01-01";
Check(await notificationsController.MarkSeen(new([seenId])) is NoContentResult,
    "notification seen state is saved");
var seenData = JsonSerializer.SerializeToElement(((OkObjectResult)await notificationsController.Get()).Value);
Check(seenData.GetProperty("seenIds").EnumerateArray().Any(id => id.GetString() == seenId),
    "saved notification seen state is returned after a new request");
As(notificationsController, previewOutsider);
var otherSeenData = JsonSerializer.SerializeToElement(((OkObjectResult)await notificationsController.Get()).Value);
Check(otherSeenData.GetProperty("seenIds").GetArrayLength() == 0 &&
      otherSeenData.GetProperty("arrivals").GetArrayLength() == 0,
    "notification state is isolated per account");
Check(await notificationsController.MarkSeen(new([])) is BadRequestObjectResult,
    "empty seen requests are rejected");
As(notificationsController, previewOwner);
Check(await notificationsController.DeleteArrival(arrival.GetProperty("id").GetGuid()) is NoContentResult &&
      JsonSerializer.SerializeToElement(((OkObjectResult)await notificationsController.Get()).Value)
          .GetProperty("arrivals").GetArrayLength() == 0,
    "opening a room arrival removes only that account's notification");
As(notificationsController, creationFriend);
var friendRoomData = JsonSerializer.SerializeToElement(((OkObjectResult)await notificationsController.Get()).Value, new JsonSerializerOptions(JsonSerializerDefaults.Web));
Check(friendRoomData.GetProperty("friendRooms").EnumerateArray()
        .Any(item => item.GetProperty("roomId").GetGuid() == publicRoomNotification.Id) &&
      await notificationsController.DeleteFriendRoom(publicRoomNotification.Id) is NoContentResult &&
      !JsonSerializer.SerializeToElement(((OkObjectResult)await notificationsController.Get()).Value, new JsonSerializerOptions(JsonSerializerDefaults.Web))
          .GetProperty("friendRooms").EnumerateArray()
          .Any(item => item.GetProperty("roomId").GetGuid() == publicRoomNotification.Id),
    "friend-room notifications are returned and removed only for their recipient");

var persistentOwner = Guid.NewGuid();
var persistentFriend = Guid.NewGuid();
await database.PatchRootAsync(new Dictionary<string, object?>
{
    [$"accounts/{persistentOwner:N}"] = new FirebaseAccountRecord(persistentOwner, "", "", "Owner", "", 0),
    [$"accounts/{persistentFriend:N}"] = new FirebaseAccountRecord(persistentFriend, "", "", "Friend", "", 0),
    [$"friendships/{persistentOwner:N}/{persistentFriend:N}"] = true,
    [$"friendships/{persistentFriend:N}/{persistentOwner:N}"] = true
});
var persistentRoom = await rooms.CreateAsync(new CreateRoomRequest("Persistent", "Owner",
    persistentOwner, IsOneToOne: true, InvitedFriendAccountId: persistentFriend, RoomIcon: "couple"));
Check((await rooms.GetOwnedRoomsAsync(persistentOwner)).Single(room => room.Id == persistentRoom.Id).RoomIcon == "couple",
    "two-person room icon persists in its card summary");
try
{
    await rooms.CreateAsync(new CreateRoomRequest("Invalid icon", "Owner",
        persistentOwner, IsOneToOne: true, InvitedFriendAccountId: persistentFriend, RoomIcon: "invalid"));
    throw new Exception("invalid two-person room icon accepted");
}
catch (ArgumentException) { }
try
{
    await rooms.CreateAsync(new CreateRoomRequest("Invalid icon", "Owner", persistentOwner, RoomIcon: "couple"));
    throw new Exception("room icon accepted for a non-two-person room");
}
catch (ArgumentException) { }
Check(!await rooms.CanKickAsync(persistentRoom.Id, persistentFriend),
    "invited pair participant has no management rights before accepting");
CreationAs(persistentOwner);
Check(await creationController.SetPairVisibility(persistentRoom.Id, new(true)) is NoContentResult,
    "founder can show an empty pair room before its invitation is accepted");
var pendingVisibleResponse = (await creationController.VisiblePairs()).Result as OkObjectResult
    ?? throw new Exception("visible pair rooms response was not successful");
var pendingVisiblePairs = JsonSerializer.SerializeToElement(
    pendingVisibleResponse.Value, new JsonSerializerOptions(JsonSerializerDefaults.Web));
var pendingPairCard = pendingVisiblePairs.EnumerateArray()
    .Single(room => room.GetProperty("id").GetGuid() == persistentRoom.Id);
var pendingPairMembers = pendingPairCard.GetProperty("participants").EnumerateArray().ToArray();
Check(pendingPairMembers.Length == 2 &&
      pendingPairMembers.Select(member => member.GetProperty("displayName").GetString())
          .ToHashSet().SetEquals(["Owner", "Friend"]) &&
      pendingPairMembers.All(member => !member.GetProperty("isInRoom").GetBoolean()),
    "empty publicly visible pair cards show both participants outside the room");
Check(await creationController.SetPairVisibility(persistentRoom.Id, new(false)) is NoContentResult,
    "founder can hide the empty pair room again");
Check(await rooms.AcceptInvitationAsync(persistentRoom.Id, persistentFriend), "private room invitation accepted");
RoomHub PrivateLeaveHub(string connectionId, Guid accountId, RoomPresence? roomPresence = null) =>
    new(rooms, roomPresence ?? presence, usage, wallet, moderation, games, tabooCards, avatars, privateCalls, socialFeatures,
        activityPayments, okey101Settings, okey101Matchmaking, durationPolicy, database: database)
{
    Context = new TestContext(connectionId, new ClaimsPrincipal(new ClaimsIdentity([
        new Claim(ClaimTypes.NameIdentifier, accountId.ToString()),
        new Claim("username_unique", "true")
    ], "test"))),
    Clients = new TestCallerClients(hub.Proxy),
    Groups = hub.Groups,
};
var persistentOwnerHub = PrivateLeaveHub("persistent-owner", persistentOwner);
var persistentFriendHub = PrivateLeaveHub("persistent-friend", persistentFriend);
await persistentOwnerHub.JoinRoom(persistentRoom.JoinCode, "Owner");
await persistentFriendHub.JoinRoom(persistentRoom.JoinCode, "Friend");
Check(!(await rooms.GetVisiblePairRoomsAsync()).Any(room => room.Id == persistentRoom.Id),
    "pair rooms are hidden by default");
CreationAs(persistentFriend);
Check(await creationController.SetPairVisibility(persistentRoom.Id, new(true)) is ForbidResult,
    "only the founder can change pair room visibility");
CreationAs(persistentOwner);
Check(await creationController.SetPairVisibility(persistentRoom.Id, new(true)) is NoContentResult,
    "founder can show a pair room to everyone");
var visiblePair = (await rooms.GetVisiblePairRoomsAsync()).Single(room => room.Id == persistentRoom.Id);
Check(visiblePair.IsPairVisible && !visiblePair.CanEnter && visiblePair.JoinCode == "" &&
      await rooms.GetAsync(persistentRoom.Id, previewOutsider) is null &&
      await rooms.GetByCodeAsync(persistentRoom.JoinCode, previewOutsider) is null &&
      await rooms.JoinAsync(persistentRoom.JoinCode, new JoinRoomRequest("Outsider"), previewOutsider) is null,
    "visible pair room does not expose its code or allow outsiders to enter");
Check(await rooms.GetByCodeForPrimaryAdminAsync(persistentRoom.JoinCode, admin) is { IsOneToOne: true },
    "primary admin can resolve a private pair room");
Check(await creationController.SetPairVisibility(persistentRoom.Id, new(false)) is NoContentResult &&
      !(await rooms.GetVisiblePairRoomsAsync()).Any(room => room.Id == persistentRoom.Id),
    "founder can hide the pair room again");
var friendRoom = await rooms.GetAsync(persistentRoom.Id, persistentFriend);
Check(friendRoom is { CanKick: true, CanUseCamera: true } &&
      await rooms.RenameAsync(persistentRoom.Id, persistentFriend, "Shared room") &&
      !await rooms.RenameAsync(persistentRoom.Id, previewOutsider, "Unauthorized") &&
      !await rooms.DeleteOwnedAsync(persistentFriend, persistentRoom.Id),
    "accepted pair participant can manage but cannot delete the room, and outsiders cannot manage it");
try { await persistentFriendHub.KickMember("persistent-owner"); throw new Exception("friend removed the founder"); }
catch (HubException) { }
var friendScreen = await persistentFriendHub.StartScreenShare();
await persistentFriendHub.StopScreenShare(friendScreen.ShareId);
var twoPersonScreen = await persistentOwnerHub.StartScreenShare();
await persistentOwnerHub.StopScreenShare(twoPersonScreen.ShareId);
Check(presence.ForRoom(persistentRoom.Id)!.ScreenShare is null,
    "both pair participants can start and stop screen sharing");
await persistentFriendHub.SetMedia(true, true);
await persistentOwnerHub.SetMedia(true, true);
await persistentFriendHub.SetMicrophoneLocked(true);
await persistentFriendHub.SetCameraLocked(true);
var friendAfterLock = presence.ForRoom(persistentRoom.Id)!.Members["persistent-friend"];
var ownerAfterLock = presence.ForRoom(persistentRoom.Id)!.Members["persistent-owner"];
Check(friendAfterLock.Mic && friendAfterLock.Cam &&
      ownerAfterLock.Mic && ownerAfterLock.Cam &&
      !await rooms.SetPrivateRoomMuteAsync(persistentRoom.Id, persistentOwner, persistentFriend, true) &&
      !await rooms.SetCameraPermissionAsync(persistentRoom.Id, persistentOwner, persistentFriend, false),
    "both pair managers retain microphone and camera access under media locks");
await persistentFriendHub.SetMedia(false, false);
await persistentFriendHub.SetMedia(true, true);
await persistentFriendHub.SetMicrophoneLocked(false);
await persistentFriendHub.SetCameraLocked(false);
await persistentFriendHub.SetMedia(false, false);
await persistentOwnerHub.SetMedia(false, false);
await persistentFriendHub.SetRoomLocked(true);
await persistentFriendHub.SetRoomLocked(false);
var privateClosures = hub.Proxy.Events.Count(name => name == "roomClosed");
await persistentOwnerHub.LeaveRoom();
Check(presence.ForConnection("persistent-owner") is null &&
      presence.ForConnection("persistent-friend")?.Members.ContainsKey("persistent-friend") == true &&
      await rooms.GetByCodeAsync(persistentRoom.JoinCode, persistentOwner) is not null &&
      hub.Proxy.Events.Count(name => name == "roomClosed") == privateClosures,
    "founder leaving a two-person room does not close it or remove the other participant");
await persistentFriendHub.LeaveRoom();
Check(presence.ForConnection("persistent-friend") is null &&
      await rooms.GetByCodeAsync(persistentRoom.JoinCode, persistentFriend) is not null &&
      (await rooms.GetOwnedRoomsAsync(persistentOwner)).Any(room => room.Id == persistentRoom.Id) &&
      (await rooms.GetOwnedRoomsAsync(persistentFriend)).Any(room => room.Id == persistentRoom.Id),
    "an empty two-person room remains available to both participants");
await persistentFriendHub.JoinRoom(persistentRoom.JoinCode, "Friend");
await persistentOwnerHub.JoinRoom(persistentRoom.JoinCode, "Owner");
await persistentFriendHub.LeaveRoom();
Check(presence.ForConnection("persistent-owner")?.Members.ContainsKey("persistent-owner") == true &&
      await rooms.GetByCodeAsync(persistentRoom.JoinCode, persistentOwner) is not null,
    "both participants can rejoin, and the friend can leave without closing the room");
await persistentOwnerHub.LeaveRoom();
var pairCards = (RoomSummaryDto[])((OkObjectResult)(await creationController.Mine()).Result!).Value!;
var pairCardMembers = pairCards.Single(room => room.Id == persistentRoom.Id).Participants!;
Check(pairCardMembers.Count == 2 &&
      pairCardMembers.Single(member => member.IsOwner) is { DisplayName: "Owner", IsInRoom: false } &&
      pairCardMembers.Single(member => !member.IsOwner) is { DisplayName: "Friend", IsInRoom: false },
    "two-person room cards retain both members and show them outside the room after they leave");
privateCalls.Connect(persistentOwner, "pair-card-owner-online");
pairCards = (RoomSummaryDto[])((OkObjectResult)(await creationController.Mine()).Result!).Value!;
pairCardMembers = pairCards.Single(room => room.Id == persistentRoom.Id).Participants!;
Check(pairCardMembers.All(member => !member.IsInRoom),
    "being online elsewhere does not mark a pair-room participant as in the room");
await persistentOwnerHub.JoinRoom(persistentRoom.JoinCode, "Owner");
pairCards = (RoomSummaryDto[])((OkObjectResult)(await creationController.Mine()).Result!).Value!;
pairCardMembers = pairCards.Single(room => room.Id == persistentRoom.Id).Participants!;
Check(pairCardMembers.Single(member => member.IsOwner).IsInRoom &&
      !pairCardMembers.Single(member => !member.IsOwner).IsInRoom,
    "two-person room cards show room-specific participant presence");
await persistentOwnerHub.LeaveRoom();
privateCalls.Disconnect(persistentOwner, "pair-card-owner-online");

await database.PatchRootAsync(new Dictionary<string, object?>
{
    [$"wallets/{persistentOwner:N}"] = new FirebaseWalletRecord { Balance = 10 },
    [$"wallets/{persistentFriend:N}"] = new FirebaseWalletRecord { Balance = 10 }
});
await socialFeatures.SetOperationTariffsAsync(new OperationTariffs(PrivateYouTube: 3, PrivateBackgammon: 4,
    PrivateMemoryMatch: 5, PrivateTaboo: 2, PrivateBatak: 6));
await persistentOwnerHub.JoinRoom(persistentRoom.JoinCode, "Owner");
await persistentFriendHub.JoinRoom(persistentRoom.JoinCode, "Friend");
Check(await persistentOwnerHub.GetActivityPrice("youtube") == 3, "private YouTube price is quoted");
try { await persistentOwnerHub.SetYouTubeEnabledWithPrice(true, 2); throw new Exception("stale YouTube price accepted"); }
catch (HubException) { Check(await wallet.GetBalanceAsync(persistentOwner) == 10, "stale activity price does not charge"); }
await persistentOwnerHub.SetYouTubeEnabledWithPrice(true, 3);
await persistentFriendHub.SetYouTubeEnabledWithPrice(false, 0);
await persistentOwnerHub.SetYouTubeEnabledWithPrice(true, 0);
Check(await wallet.GetBalanceAsync(persistentOwner) == 7 &&
      await persistentFriendHub.GetActivityPrice("youtube") == 0,
    "purchased YouTube remains free for both participants");
await persistentOwnerHub.SetActiveGameWithPrice("backgammon", 4);
await persistentOwnerHub.SetActiveGameWithPrice(null, 0);
await persistentFriendHub.SetActiveGameWithPrice("backgammon", 0);
Check(await wallet.GetBalanceAsync(persistentOwner) == 3 && await wallet.GetBalanceAsync(persistentFriend) == 10,
    "a game is charged once per room, including when the other participant reopens it");
try { await persistentOwnerHub.SetActiveGameWithPrice("memory-match", 5); throw new Exception("insufficient funds accepted"); }
catch (HubException) { Check(await wallet.GetBalanceAsync(persistentOwner) == 3, "insufficient funds do not unlock an activity"); }
handler.FailNextPutPath = $"rooms/{persistentRoom.Id:N}";
try { await persistentFriendHub.SetActiveGameWithPrice("memory-match", 5); throw new Exception("activity write unexpectedly succeeded"); }
catch (HttpRequestException) { }
Check(await persistentFriendHub.GetActivityPrice("memory-match") == 0 && await wallet.GetBalanceAsync(persistentFriend) == 5,
    "interrupted activity purchase recovers without a second debit");
await persistentFriendHub.SetActiveGameWithPrice("memory-match", 0);
await persistentOwnerHub.SetPublicGameParticipation(true);
await persistentOwnerHub.StartMemoryMatch();
Check(presence.ForRoom(persistentRoom.Id)!.MemoryMatch is null &&
      okey101Matchmaking.GetRoomPairGameQueue(persistentRoom.Id, "memory-match")?.Player.AccountId == persistentOwner &&
      presence.ForRoom(persistentRoom.Id)!.PublicGameParticipants.SequenceEqual([persistentOwner]),
    "one selected one-to-one player queues for an external memory-match opponent while the other room member spectates");
await persistentOwnerHub.CancelRoomPairGameQueue("memory-match");
await persistentOwnerHub.StartMemoryMatch(true);
var localMemoryRoom = presence.ForRoom(persistentRoom.Id)!;
Check(localMemoryRoom.MemoryMatch!.Snapshot().Players[localMemoryRoom.MemoryMatch.Snapshot().Turn] == persistentOwner,
    "the first local memory-match game starts with the room owner");
MemoryMatch FinishedLocalMemory(Guid firstPlayer, Guid secondPlayer, int firstScore, int secondScore)
{
    var matchedPairs = firstScore + secondScore;
    return MemoryMatch.Restore(new MemoryMatchCheckpoint(
        [firstPlayer, secondPlayer], Enumerable.Range(0, 8).SelectMany(value => new[] { value, value }).ToArray(),
        Enumerable.Range(0, 16).Select(index => index < matchedPairs * 2).ToArray(),
        [firstScore, secondScore], [], 0, TimedOut: true));
}
localMemoryRoom.MemoryMatch = FinishedLocalMemory(persistentOwner, persistentFriend, 1, 2);
await persistentOwnerHub.StartMemoryMatch(true);
var localRematch = localMemoryRoom.MemoryMatch!.Snapshot();
Check(localRematch.Players.SequenceEqual([persistentOwner, persistentFriend]) &&
      localRematch.Turn == 1 && localRematch.Players[localRematch.Turn] == persistentFriend,
    "the previous guest winner starts the local rematch without changing player order");
try { await persistentOwnerHub.FlipMemoryCard(0); throw new Exception("owner played out of turn"); }
catch (HubException) { }
await persistentFriendHub.FlipMemoryCard(0);
localMemoryRoom.MemoryMatch = FinishedLocalMemory(persistentFriend, persistentOwner, 0, 1);
await persistentFriendHub.StartMemoryMatch(true);
Check(localMemoryRoom.MemoryMatch!.Snapshot().Turn == 0,
    "the previous owner winner starts even if the previous player order was reversed");
localMemoryRoom.MemoryMatch = FinishedLocalMemory(persistentOwner, persistentFriend, 1, 1);
await persistentOwnerHub.StartMemoryMatch(true);
Check(localMemoryRoom.MemoryMatch!.Snapshot().Turn == 0,
    "a drawn local game keeps the original owner-first behavior");
localMemoryRoom.MemoryMatch = FinishedLocalMemory(Guid.NewGuid(), persistentFriend, 0, 1);
await persistentOwnerHub.StartMemoryMatch(true);
Check(localMemoryRoom.MemoryMatch!.Snapshot().Turn == 0,
    "a previous game with different players does not determine the starting turn");
await socialFeatures.SetAsync(SocialFeatureSettings.Gold, false);
Check(await persistentFriendHub.GetActivityPrice("taboo") == 0, "private activities are free while gold is disabled");
await socialFeatures.SetAsync(SocialFeatureSettings.Gold, true);
Check(await persistentFriendHub.GetActivityPrice("taboo") == 2, "private activity tariffs return when gold is enabled");
await persistentFriendHub.LeaveRoom();
await persistentOwnerHub.LeaveRoom();
await persistentOwnerHub.JoinRoom(persistentRoom.JoinCode, "Owner");
Check(await persistentOwnerHub.GetActivityPrice("youtube") == 0, "purchased room activities survive leaving and rejoining");
Check(await persistentOwnerHub.GetActivityPrice("batak") == 6,
    "team game price can be quoted in a two-person room for paired matchmaking");
await persistentOwnerHub.LeaveRoom();
var privateTeamGameOwner = Guid.NewGuid();
await database.PatchRootAsync(new Dictionary<string, object?>
{
    [$"accounts/{privateTeamGameOwner:N}"] = new FirebaseAccountRecord(privateTeamGameOwner, "", "", "Team owner", "", 0),
    [$"wallets/{privateTeamGameOwner:N}"] = new FirebaseWalletRecord { Balance = 10 }
});
var privateTeamGameRoom = await rooms.CreateAsync(new CreateRoomRequest("Private team game", "Team owner", privateTeamGameOwner));
await socialFeatures.SetOperationTariffsAsync(new OperationTariffs(PrivateBatak: 4));
var privateTeamGameHub = PrivateLeaveHub("private-team-game-owner", privateTeamGameOwner);
await privateTeamGameHub.JoinRoom(privateTeamGameRoom.JoinCode, "Team owner");
Check(await privateTeamGameHub.GetActivityPrice("batak") == 4, "private group room quotes configured team game tariff");
try { await privateTeamGameHub.SetActiveGameWithPrice("batak", 3); throw new Exception("stale team game price accepted"); }
catch (HubException) { Check(await wallet.GetBalanceAsync(privateTeamGameOwner) == 10, "stale team game quote does not charge"); }
await privateTeamGameHub.SetActiveGameWithPrice("batak", 4);
Check(await wallet.GetBalanceAsync(privateTeamGameOwner) == 6, "starting a team game charges the configured tariff");
await privateTeamGameHub.SetActiveGameWithPrice(null, 0);
await privateTeamGameHub.SetActiveGameWithPrice("batak", 0);
Check(await wallet.GetBalanceAsync(privateTeamGameOwner) == 6, "a team game is charged once per room");
await privateTeamGameHub.LeaveRoom();
var publicTeamGameRoom = await rooms.CreateAsync(new CreateRoomRequest("Public team game", "Team owner",
    privateTeamGameOwner, IsPublic: true, PublicSeatCount: 6, PublicSeatsRequired: true));
var publicTeamGameHub = PrivateLeaveHub("public-team-game-owner", privateTeamGameOwner);
await publicTeamGameHub.JoinRoom(publicTeamGameRoom.JoinCode, "Team owner");
Check(await publicTeamGameHub.GetActivityPrice("batak") == 4, "public group room quotes the team game tariff");
await publicTeamGameHub.SetActiveGameWithPrice("batak", 4);
var publicTeamLive = presence.ForRoom(publicTeamGameRoom.Id)!;
lock (publicTeamLive.Sync)
{
    for (var index = 0; index < 3; index++)
        publicTeamLive.Members.Add($"team-player-{index}",
            new LiveMember($"team-player-{index}", $"Player {index}", false, false, false, Guid.NewGuid(), SeatIndex: index + 1));
    for (var index = 4; index < 6; index++)
        publicTeamLive.Members.Add($"team-waiter-{index}",
            new LiveMember($"team-waiter-{index}", $"Waiter {index}", false, false, false, Guid.NewGuid(), SeatIndex: index));
    publicTeamLive.Members.Add("team-spectator",
        new LiveMember("team-spectator", "Spectator", false, false, false, Guid.NewGuid()));
}
await publicTeamGameHub.SetPublicGameParticipation(true);
for (var index = 0; index < 3; index++)
{
    var connectionId = $"team-player-{index}";
    presence.Track(connectionId, publicTeamLive.Id);
    var teamPlayerHub = new RoomHub(rooms, presence, usage, wallet, moderation, games, tabooCards, avatars,
        privateCalls, socialFeatures, activityPayments, okey101Settings, okey101Matchmaking, durationPolicy)
    {
        Context = new TestContext(connectionId),
        Clients = new TestCallerClients(hub.Proxy),
    };
    await teamPlayerHub.SetPublicGameParticipation(true);
}
await publicTeamGameHub.StartPrivateTeamGame();
Check(publicTeamLive.TeamGame is not null &&
      !publicTeamLive.TeamGame.ContainsPlayer(publicTeamLive.Members["team-spectator"].AccountId!.Value) &&
      Enumerable.Range(4, 2).All(index => !publicTeamLive.TeamGame.ContainsPlayer(publicTeamLive.Members[$"team-waiter-{index}"].AccountId!.Value)),
    "public group team game uses only selected players and leaves other voice members available");
Check(Enumerable.Range(4, 2).All(index => publicTeamLive.Members[$"team-waiter-{index}"].SeatIndex == index),
    "unselected public team game players remain seated in voice");
await socialFeatures.SetAsync(SocialFeatureSettings.Gold, false);
var platformPisti = presence.GetOrCreate(publicPistiRoom.Id, true, false, null, false, 4, true);
platformPisti.ActiveGame = "pisti";
platformPisti.Name = publicPistiRoom.Name;
platformPisti.JoinCode = publicPistiRoom.JoinCode;
var platformPistiIds = Enumerable.Range(0, 4).Select(_ => Guid.NewGuid()).ToArray();
for (var index = 0; index < 4; index++)
{
    var connection = $"platform-pisti-{index}";
    platformPisti.Members[connection] = new LiveMember(connection, $"Pisti {index}", false, false, false,
        platformPistiIds[index], SeatIndex: index < 2 ? index : null);
    presence.Track(connection, platformPisti.Id);
}
var platformPistiHubs = Enumerable.Range(0, 4).Select(index => new RoomHub(rooms, presence, usage, wallet, moderation,
    games, tabooCards, avatars, privateCalls, socialFeatures, activityPayments, okey101Settings, okey101Matchmaking, durationPolicy)
{
    Context = new TestContext($"platform-pisti-{index}"),
    Clients = new TestCallerClients(hub.Proxy),
}).ToArray();
try { await platformPistiHubs[2].PostTeamGameFlag("pisti", 0); throw new Exception("public spectator posted a pişti flag"); }
catch (HubException) { Console.WriteLine("PASS public pişti flags are disabled"); }
try { await platformPistiHubs[0].PostTeamGameFlag("pisti", 0); throw new Exception("public owner posted a pişti flag"); }
catch (HubException) { Console.WriteLine("PASS public room owners cannot post pişti flags"); }
Check(!okey101Matchmaking.GetFlags().Any(flag => flag.RoomId == platformPisti.Id),
    "public rooms cannot publish game flags");
await platformPistiHubs[0].SetPublicGameParticipation(true);
await platformPistiHubs[1].SetPublicGameParticipation(true);
try { await platformPistiHubs[2].StartPrivateTeamGame(); throw new Exception("spectator started public pişti"); }
catch (HubException) { Console.WriteLine("PASS a public pişti spectator cannot start the game"); }
await platformPistiHubs[1].StartPrivateTeamGame();
Check(((PistiMatchView)platformPisti.TeamGame!.Snapshot(platformPistiIds[1]).State).Players.Length == 2,
    "a seated participant can start two-player pişti in a platform public room");
Check(!okey101Matchmaking.GetFlags().Any(flag => flag.RoomId == platformPisti.Id),
    "a public pişti flag is removed when the game starts");
lock (platformPisti.Sync)
{
    platformPisti.TeamGame = null;
    for (var index = 2; index < 4; index++)
        platformPisti.Members[$"platform-pisti-{index}"] =
            platformPisti.Members[$"platform-pisti-{index}"] with { SeatIndex = index };
}
await platformPistiHubs[2].SetPublicGameParticipation(true);
try { await platformPistiHubs[0].StartPrivateTeamGame(); throw new Exception("three-player platform pişti started"); }
catch (HubException) { Console.WriteLine("PASS platform pişti rejects three players"); }
await platformPistiHubs[3].SetPublicGameParticipation(true);
await platformPistiHubs[3].StartPrivateTeamGame();
Check(((PistiMatchView)platformPisti.TeamGame!.Snapshot(platformPistiIds[3]).State).Players.Length == 4,
    "a seated participant can start four-player pişti in a platform public room");
var privateFlagOwner = privateTeamGameOwner;
var privateFlagRoom = await rooms.CreateAsync(new CreateRoomRequest("Private flag room", "Flag owner", privateFlagOwner));
var privateFlagLive = presence.GetOrCreate(privateFlagRoom.Id, false, false, privateFlagOwner, false);
privateFlagLive.Name = privateFlagRoom.Name;
privateFlagLive.JoinCode = privateFlagRoom.JoinCode;
privateFlagLive.ActiveGame = "pisti";
privateFlagLive.Members.Add("private-flag-owner",
    new LiveMember("private-flag-owner", "Flag owner", false, false, false, privateFlagOwner,
        IsRoomOwner: true, SeatIndex: 0));
presence.Track("private-flag-owner", privateFlagRoom.Id);
var privateFlagHub = PrivateLeaveHub("private-flag-owner", privateFlagOwner);
Check(presence.IsGameFlagAvailable(privateFlagRoom.Id, "pisti"),
    "an open private group room can publish a pişti flag");
await privateFlagHub.PostTeamGameFlag("pisti", 0);
var privateFlag = okey101Matchmaking.GetFlags().Single(flag => flag.RoomId == privateFlagRoom.Id);
var flagController = new Okey101MatchmakingController(okey101Matchmaking, rooms, socialFeatures, moderation, wallet, presence, hub);
As(flagController, other);
Check(await flagController.JoinFlag(privateFlag.Id) is OkObjectResult,
    "a private group flag directs players to the flagged room");
await privateFlagHub.CancelOkey101Flag();
Check(!okey101Matchmaking.GetFlags().Any(flag => flag.RoomId == privateFlagRoom.Id),
    "private group room owner can remove its game flag");
var previousTeamGame = publicTeamLive.ActiveGame;
var previousTeamYouTube = publicTeamLive.CanUseYouTube;
var previousTeamCardKind = publicTeamLive.CardKind;
publicTeamLive.CanUseYouTube = true;
publicTeamLive.CinemaMode = true;
publicTeamLive.CurrentItem = new QueueItemDto(Guid.NewGuid(), "https://www.youtube.com/watch?v=abcdefghijk",
    "İlk video", "İlk kanal", null, "YouTube", 0, "Flag owner", false);
var previousFlagTariffs = await socialFeatures.GetOperationTariffsAsync();
await socialFeatures.SetOperationTariffsAsync(previousFlagTariffs with { Okey101Flag = 5 });
var cinemaFlagBalance = await wallet.GetBalanceAsync(privateTeamGameOwner);
foreach (var cardKind in new[] { RoomCardKind.Daily, RoomCardKind.Unlimited })
{
    publicTeamLive.CardKind = cardKind;
    Check(presence.IsGameFlagAvailable(publicTeamLive.Id, "cinema") &&
          !presence.IsGameFlagAvailable(privateFlagRoom.Id, "cinema"),
        $"{cardKind} card open group room supports cinema flags without exposing other rooms");
    await publicTeamGameHub.PostTeamGameFlag("cinema", 0);
    Check(await wallet.GetBalanceAsync(privateTeamGameOwner) == cinemaFlagBalance,
        $"{cardKind} cinema flag remains free when game flags have a fee");
    await publicTeamGameHub.CancelOkey101Flag();
}
await socialFeatures.SetOperationTariffsAsync(previousFlagTariffs);
await publicTeamGameHub.PostTeamGameFlag("cinema", 0);
var cinemaFlag = okey101Matchmaking.GetFlags().Single(flag => flag.RoomId == publicTeamLive.Id);
var listedCinema = ((OkObjectResult)(await flagController.GetFlags()).Result!).Value as IReadOnlyList<Okey101Flag>;
Check(listedCinema?.Single(flag => flag.Id == cinemaFlag.Id) is { VideoTitle: "İlk video", VideoAuthor: "İlk kanal" },
    "cinema flag exposes the current video title and author");
publicTeamLive.CurrentItem = publicTeamLive.CurrentItem with { Title = "Sonraki video", Author = "Başka kanal" };
listedCinema = ((OkObjectResult)(await flagController.GetFlags()).Result!).Value as IReadOnlyList<Okey101Flag>;
Check(listedCinema?.Single(flag => flag.Id == cinemaFlag.Id) is { VideoTitle: "Sonraki video", VideoAuthor: "Başka kanal" } &&
      await flagController.JoinFlag(cinemaFlag.Id) is OkObjectResult,
    "cinema flag updates its video and lets an eligible member join the room");
publicTeamLive.IsLocked = true;
Check(await flagController.JoinFlag(cinemaFlag.Id) is ConflictObjectResult &&
      okey101Matchmaking.GetFlag(cinemaFlag.Id) is null,
    "locking a room invalidates its cinema flag and prevents joining");
publicTeamLive.IsLocked = false;
await publicTeamGameHub.PostTeamGameFlag("cinema", 0);
await publicTeamGameHub.SetCinemaMode(false);
Check(!okey101Matchmaking.GetFlags().Any(flag => flag.RoomId == publicTeamLive.Id),
    "leaving cinema mode removes the cinema flag");
publicTeamLive.ActiveGame = previousTeamGame;
publicTeamLive.CanUseYouTube = previousTeamYouTube;
publicTeamLive.CardKind = previousTeamCardKind;
publicTeamLive.CurrentItem = null;
await publicTeamGameHub.SetActiveGameWithPrice("pisti", 0);
lock (publicTeamLive.Sync)
{
    for (var index = 1; index < 3; index++)
        publicTeamLive.Members[$"team-player-{index}"] = publicTeamLive.Members[$"team-player-{index}"] with { SeatIndex = null };
    for (var index = 4; index < 6; index++)
        publicTeamLive.Members[$"team-waiter-{index}"] = publicTeamLive.Members[$"team-waiter-{index}"] with { SeatIndex = null };
}
Check(!presence.IsGameFlagAvailable(publicTeamLive.Id, "pisti"),
    "public group rooms cannot expose pişti flags even when their seats are open");
await publicTeamGameHub.SetPublicGameParticipation(true);
var pistiPublicHubs = Enumerable.Range(0, 3).Select(index => new RoomHub(rooms, presence, usage, wallet, moderation,
    games, tabooCards, avatars, privateCalls, socialFeatures, activityPayments, okey101Settings, okey101Matchmaking, durationPolicy)
{
    Context = new TestContext($"team-player-{index}"),
    Clients = new TestCallerClients(hub.Proxy),
}).ToArray();
var groupPistiCountdownHub = new TestHubContext();
var groupPistiCountdownService = new PistiStartCountdownService(presence, groupPistiCountdownHub,
    pistiTestAnalytics, NullLogger<PistiStartCountdownService>.Instance);
await pistiPublicHubs[0].SetPublicGameParticipation(true);
Check(publicTeamLive.PistiStartAt is { } initialPistiStartAt && initialPistiStartAt > LiveRoom.Now(),
    "public group pişti starts a ten-second countdown with two selected players");
try { await publicTeamGameHub.StartPrivateTeamGame(); throw new Exception("public group pişti bypassed its countdown"); }
catch (HubException) { Console.WriteLine("PASS public group pişti waits for its countdown"); }
lock (publicTeamLive.Sync) publicTeamLive.PistiStartAt = LiveRoom.Now() - 1;
await groupPistiCountdownService.ProcessRoomAsync(publicTeamLive);
Check(((PistiMatchView)publicTeamLive.TeamGame!.Snapshot(privateTeamGameOwner).State).Players.Length == 2,
    "public group pişti auto-starts with two selected players when the countdown expires");
await publicTeamGameHub.SetActiveGameWithPrice(null, 0);
await publicTeamGameHub.SetActiveGameWithPrice("pisti", 0);
lock (publicTeamLive.Sync)
    for (var index = 1; index < 3; index++)
        publicTeamLive.Members[$"team-player-{index}"] = publicTeamLive.Members[$"team-player-{index}"] with { SeatIndex = index + 1 };
await publicTeamGameHub.SetPublicGameParticipation(true);
await pistiPublicHubs[0].SetPublicGameParticipation(true);
var countdownBeforeThirdPistiPlayer = publicTeamLive.PistiStartAt;
await pistiPublicHubs[1].SetPublicGameParticipation(true);
Check(publicTeamLive.PistiStartAt is { } threePlayerStartAt &&
      threePlayerStartAt == countdownBeforeThirdPistiPlayer,
    "third pişti player joins the existing countdown instead of restarting it");
lock (publicTeamLive.Sync) publicTeamLive.PistiStartAt = LiveRoom.Now() - 1;
await groupPistiCountdownService.ProcessRoomAsync(publicTeamLive);
Check(((PistiMatchView)publicTeamLive.TeamGame!.Snapshot(privateTeamGameOwner).State).Players.Length == 3,
    "public group pişti auto-starts with three individual players");
await publicTeamGameHub.SetActiveGameWithPrice(null, 0);
await publicTeamGameHub.SetActiveGameWithPrice("pisti", 0);
await publicTeamGameHub.SetPublicGameParticipation(true);
foreach (var playerHub in pistiPublicHubs) await playerHub.SetPublicGameParticipation(true);
lock (publicTeamLive.Sync) publicTeamLive.PistiStartAt = LiveRoom.Now() - 1;
await groupPistiCountdownService.ProcessRoomAsync(publicTeamLive);
Check(((PistiMatchView)publicTeamLive.TeamGame!.Snapshot(privateTeamGameOwner).State).Players.Length == 4,
    "public group pişti auto-starts with four selected players");
await socialFeatures.SetAsync(SocialFeatureSettings.Gold, true);
await publicTeamGameHub.LeaveRoom();
await persistentOwnerHub.JoinRoom(persistentRoom.JoinCode, "Owner");
await persistentFriendHub.JoinRoom(persistentRoom.JoinCode, "Friend");
await persistentOwnerHub.SetRoomLocked(true);
await persistentOwnerHub.LeaveRoom();
await persistentFriendHub.LeaveRoom();
Check((await rooms.GetOwnedRoomsAsync(persistentOwner)).Single(room => room.Id == persistentRoom.Id).IsLocked,
    "an empty two-person room retains its lock in the room list");
try { await persistentOwnerHub.JoinRoom(persistentRoom.JoinCode, "Owner"); throw new Exception("founder entered empty locked room"); }
catch (HubException) { }
await moderation.SetInvisibleModeAsync(admin, true);
var primaryAdminPrivateClients = new TestCallerClients(hub.Proxy);
var primaryAdminPrivateHub = new RoomHub(rooms, presence, usage, wallet, moderation, games, tabooCards, avatars,
    privateCalls, socialFeatures, activityPayments, okey101Settings, okey101Matchmaking, durationPolicy)
{
    Context = new TestContext("primary-admin-private", new ClaimsPrincipal(new ClaimsIdentity([
        new Claim(ClaimTypes.NameIdentifier, admin.ToString()),
        new Claim(ClaimTypes.Name, "Admin"),
        new Claim("username_unique", "true")
    ], "test"))),
    Clients = primaryAdminPrivateClients,
    Groups = hub.Groups,
};
var primaryAdminPrivateSnapshot = await primaryAdminPrivateHub.JoinRoom(persistentRoom.JoinCode, "Admin");
Check(primaryAdminPrivateSnapshot.IsOneToOne && primaryAdminPrivateSnapshot.IsLocked &&
      primaryAdminPrivateSnapshot.Members.Single(member => member.AccountId == admin).IsHiddenFromListeners &&
      !primaryAdminPrivateSnapshot.AdminBackgroundEnabled &&
      !primaryAdminPrivateClients.OtherGroupEvents.Any(item =>
          item.Method is "memberJoined" or "chat" or "roomAdminBackgroundChanged") &&
      primaryAdminPrivateClients.OtherGroupEvents.Any(item => item.Method == "signalPeerJoined") &&
      presence.GetVoicePreview(persistentRoom.Id) is { VoiceCount: 0, ListenerCount: 0 } &&
      presence.GetPrivateRoomParticipants(persistentRoom.Id).All(member => member.DisplayName != "Admin") &&
      !(await database.GetAsync<FirebaseRoomRecord>($"rooms/{persistentRoom.Id:N}"))!.MemberAccountIds.Contains(admin),
    "invisible primary admin can enter a locked pair room without appearing or becoming a room participant");
await primaryAdminPrivateHub.LeaveRoom();
Check(!primaryAdminPrivateClients.OtherGroupEvents.Any(item => item.Method == "chat"),
    "leaving a room while invisible does not announce the primary admin");
await moderation.SetInvisibleModeAsync(admin, false);
var visibleAdminClients = new TestCallerClients(hub.Proxy);
var visibleAdminHub = new RoomHub(rooms, presence, usage, wallet, moderation, games, tabooCards, avatars,
    privateCalls, socialFeatures, activityPayments, okey101Settings, okey101Matchmaking, durationPolicy)
{
    Context = new TestContext("primary-admin-visible-private", new ClaimsPrincipal(new ClaimsIdentity([
        new Claim(ClaimTypes.NameIdentifier, admin.ToString()),
        new Claim(ClaimTypes.Name, "Admin"),
        new Claim("username_unique", "true")
    ], "test"))),
    Clients = visibleAdminClients,
    Groups = hub.Groups,
};
var visibleAdminSnapshot = await visibleAdminHub.JoinRoom(persistentRoom.JoinCode, "Admin");
Check(!visibleAdminSnapshot.Members.Single(member => member.AccountId == admin).IsHiddenFromListeners &&
      visibleAdminSnapshot.AdminBackgroundEnabled,
    "primary admin can choose to be visible while in a private room");
await visibleAdminHub.LeaveRoom();
Check(await moderation.IsInvisibleModeEnabledAsync(admin) &&
      visibleAdminClients.GroupEvents.Any(item =>
          item.Group == RoomHub.AccountGroup(admin) && item.Method == "adminInvisibleModeChanged"),
    "primary admin automatically returns to invisible mode after leaving a room");
await moderation.SetInvisibleModeAsync(admin, false);
CreationAs(persistentOwner);
Check(await creationController.Unlock(persistentRoom.Id) is NoContentResult,
    "founder can unlock a pair room while a primary admin is present");
await persistentOwnerHub.JoinRoom(persistentRoom.JoinCode, "Owner");
await moderation.SetInvisibleModeAsync(admin, true);
var peerJoinEventCount = primaryAdminPrivateClients.OtherGroupEvents.Count;
var ownerAndAdminSnapshot = await primaryAdminPrivateHub.JoinRoom(persistentRoom.JoinCode, "Admin");
Check(ownerAndAdminSnapshot.Members.Count() == 2 &&
      primaryAdminPrivateClients.OtherGroupEvents.Skip(peerJoinEventCount)
          .Any(item => item.Method == "signalPeerJoined"),
    "hidden admin joins without exposing their member profile while announcing a media peer");
var pairWithAdminSnapshot = await persistentFriendHub.JoinRoom(persistentRoom.JoinCode, "Friend");
Check(pairWithAdminSnapshot.Members.Count() == 3 &&
      pairWithAdminSnapshot.Members.Any(member => member.AccountId == persistentOwner) &&
      pairWithAdminSnapshot.Members.Any(member => member.AccountId == persistentFriend) &&
      pairWithAdminSnapshot.Members.Single(member => member.AccountId == admin).IsHiddenFromListeners,
    "the accepted second participant can join beside the owner and primary admin, up to three total");
using (var voiceSignal = JsonDocument.Parse("""{"candidate":{"candidate":"candidate:1 1 udp 1 127.0.0.1 9 typ host","sdpMid":"0","sdpMLineIndex":0}}"""))
{
    var relayedSignals = hub.Proxy.Events.Count(item => item == "signal");
    await persistentFriendHub.Signal("primary-admin-private", voiceSignal.RootElement);
    await primaryAdminPrivateHub.Signal("persistent-friend", voiceSignal.RootElement);
    Check(hub.Proxy.Events.Count(item => item == "signal") == relayedSignals + 2,
        "audio signaling relays in both directions between a pair participant and the admin");
}
await persistentFriendHub.LeaveRoom();
await primaryAdminPrivateHub.LeaveRoom();
await persistentOwnerHub.LeaveRoom();
await moderation.SetInvisibleModeAsync(admin, false);
CreationAs(persistentFriend);
Check(await creationController.Unlock(persistentRoom.Id) is NoContentResult,
    "either participant can unlock an empty two-person room");
await persistentFriendHub.JoinRoom(persistentRoom.JoinCode, "Friend");
await persistentFriendHub.LeaveRoom();
var deletedActivityRoom = Guid.NewGuid();
var deletedPayment = new RoomActivityPayment(deletedActivityRoom, "youtube", persistentFriend, 2, 1);
await database.TryCreateAsync($"roomActivityPayments/{deletedActivityRoom:N}/youtube", deletedPayment);
try { await activityPayments.ProcessAsync(deletedPayment); throw new Exception("deleted room payment succeeded"); }
catch (KeyNotFoundException)
{
    Check(await wallet.GetBalanceAsync(persistentFriend) == 5 &&
          await database.GetAsync<RoomActivityPayment>($"roomActivityPayments/{deletedActivityRoom:N}/youtube") is null,
        "deleted room activity payment is refunded");
}
await socialFeatures.SetOperationTariffsAsync(new OperationTariffs());

var themeOwner = Guid.NewGuid();
var themeOther = Guid.NewGuid();
await database.PatchRootAsync(new Dictionary<string, object?>
{
    [$"accounts/{themeOwner:N}"] = new FirebaseAccountRecord(themeOwner, "", "", "Theme owner", "", 0),
    [$"accounts/{themeOther:N}"] = new FirebaseAccountRecord(themeOther, "", "", "Other", "", 0),
    [$"wallets/{themeOwner:N}"] = new FirebaseWalletRecord { Balance = 10 },
    [$"wallets/{themeOther:N}"] = new FirebaseWalletRecord { Balance = 10 }
});
var themedRoom = await rooms.CreateAsync(new CreateRoomRequest("Themes", "Theme owner", themeOwner, IsPublic: true));
var roomThemes = new RoomThemeService(database);
var themePayments = new RoomActivityPayments(database, wallet, socialFeatures, roomThemes);
var themeController = new RoomThemesController(roomThemes, database, moderation, presence, hub, socialFeatures, themePayments, wallet);
var defaultThemes = await roomThemes.GetAsync();
Check(defaultThemes.Enabled && defaultThemes.Themes.Count == 21 &&
      defaultThemes.Themes.Any(theme => theme.Id == "night-lounge" && theme.Name == "Gece Salonu") &&
      new[] { "cloud-dawn", "moonlit-lake", "ocean-depths", "lakeside-patio", "moonlit-retreat" }
          .All(id => defaultThemes.Themes.Any(theme => theme.Id == id)) &&
      defaultThemes.Themes.All(theme => theme.Price == 0 && theme.IsDark),
    "twenty-one room themes including the new photo backgrounds are selectable and free by default");
As(themeController, persistentFriend);
Check(await themeController.Select(persistentRoom.Id, new("aurora", 0), default) is OkObjectResult,
    "accepted pair participant can select the room theme");
As(themeController, themeOther);
Check(await themeController.SetOptions("aurora", new(4, 9), default) is ForbidResult &&
      await themeController.Select(themedRoom.Id, new("aurora", 0), default) is ForbidResult,
    "non-admins cannot change theme prices and non-managers cannot select themes");
As(themeController, admin);
Check(await themeController.SetOptions("aurora", new(4, 9, false), default) is OkObjectResult &&
      await themeController.SetOptions("ocean", new(5, 0, true), default) is OkObjectResult &&
      (await roomThemes.GetAsync()).Themes.First().Id == "ocean" &&
      (await roomThemes.GetAsync()).Themes.Single(theme => theme.Id == "aurora").IsDark == false,
    "admins can set individual theme prices, display order, and light/dark tone");
As(themeController, themeOwner);
Check(await themeController.Select(themedRoom.Id, new("aurora", 0), default) is ConflictObjectResult &&
      await wallet.GetBalanceAsync(themeOwner) == 10,
    "stale theme prices never charge the room owner");
Check(await themeController.Select(themedRoom.Id, new("aurora", 4), default) is OkObjectResult &&
      await wallet.GetBalanceAsync(themeOwner) == 6 &&
      (await rooms.GetGroupRoomsAsync()).Single(room => room.Id == themedRoom.Id).ThemeId == "aurora",
    "paid theme selection charges once and appears in the room list");
Check(await themeController.Select(themedRoom.Id, new(null, 0), default) is OkObjectResult &&
      await themeController.Select(themedRoom.Id, new("aurora", 0), default) is OkObjectResult &&
      await wallet.GetBalanceAsync(themeOwner) == 6,
    "a purchased theme can be reselected for free");
await database.UpdateAsync<FirebaseRoomRecord>($"rooms/{themedRoom.Id:N}", room =>
{
    room.Permissions.Add(new FirebaseRoomPermission(themeOther, true, false));
    return room;
});
As(themeController, themeOther);
Check(await themeController.Select(themedRoom.Id, new(null, 0), default) is OkObjectResult &&
      await themeController.Select(themedRoom.Id, new("aurora", 0), default) is OkObjectResult,
    "moderators can apply a theme already purchased for the room");
As(themeController, admin);
await themeController.SetOptions("cosmos", new(9, 2), default);
await themeController.SetOptions("rain", new(2, 3), default);
As(themeController, themeOwner);
Check(await themeController.Select(themedRoom.Id, new("cosmos", 9), default) is ObjectResult { StatusCode: 402 } &&
      await wallet.GetBalanceAsync(themeOwner) == 6 && (await rooms.GetAsync(themedRoom.Id, themeOwner))!.ThemeId == "aurora",
    "insufficient gold does not change the theme or balance");
handler.FailNextPutPath = $"rooms/{themedRoom.Id:N}";
try { await themeController.Select(themedRoom.Id, new("rain", 2), default); throw new Exception("theme payment write unexpectedly succeeded"); }
catch (HttpRequestException) { }
Check(await themePayments.QuoteAsync(themedRoom.Id, "theme-rain", false) == 0 &&
      await wallet.GetBalanceAsync(themeOwner) == 4 &&
      await themeController.Select(themedRoom.Id, new("rain", 0), default) is OkObjectResult,
    "an interrupted theme purchase recovers without a second debit");
await socialFeatures.SetAsync(SocialFeatureSettings.Gold, false);
Check(await themeController.Select(themedRoom.Id, new("ocean", 0), default) is OkObjectResult &&
      await wallet.GetBalanceAsync(themeOwner) == 4, "themes are free while gold is disabled");
await socialFeatures.SetAsync(SocialFeatureSettings.Gold, true);
As(themeController, admin);
await themeController.SetEnabled(new(false), default);
As(themeController, themeOwner);
Check(await themeController.Select(themedRoom.Id, new(null, 0), default) is ConflictObjectResult &&
      (await rooms.GetAsync(themedRoom.Id, themeOwner))!.ThemeId == "ocean",
    "disabling selection preserves existing room themes");
As(themeController, admin);
await themeController.SetEnabled(new(true), default);
var removedThemePayment = new RoomActivityPayment(themedRoom.Id, "theme-cosmos", themeOther, 9, 1);
await database.TryCreateAsync($"roomActivityPayments/{themedRoom.Id:N}/theme-cosmos", removedThemePayment);
await themeController.Remove("cosmos", default);
try { await themePayments.ProcessAsync(removedThemePayment); throw new Exception("removed theme payment succeeded"); }
catch (RoomActivityUnavailableException) { }
Check(await wallet.GetBalanceAsync(themeOther) == 10 &&
      await database.GetAsync<RoomActivityPayment>($"roomActivityPayments/{themedRoom.Id:N}/theme-cosmos") is null,
    "pending payments for removed themes are refunded");
var themePng = Convert.FromBase64String("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lWQAAAAASUVORK5CYII=");
var themeFile = new FormFile(new MemoryStream(themePng), 0, themePng.Length, "image", "theme.png");
var addedTheme = (RoomTheme)((OkObjectResult)await themeController.Add("Görsel tema", themeFile, default)).Value!;
Check(((FileContentResult)await themeController.Image(addedTheme.Id, default)).FileContents.SequenceEqual(themePng) &&
      await themeController.Remove(addedTheme.Id, default) is NoContentResult &&
      await themeController.Image(addedTheme.Id, default) is NotFoundResult,
    "admins can upload and remove raster theme images");

var friendPresence = new PrivateCallRegistry();
friendPresence.Connect(previewInvitee, "friend-presence-1");
friendPresence.Connect(previewInvitee, "friend-presence-2");
friendPresence.Disconnect(previewInvitee, "friend-presence-1");
var friendsController = new FriendsController(database, presence, hub, socialFeatures,
    new SocialOperations(database, wallet, hub, socialFeatures), friendPresence, moderation);
As(friendsController, previewOwner);
var friendOverview = (FriendsOverviewDto)((OkObjectResult)(await friendsController.Get()).Result!).Value!;
Check(friendOverview.Friends.Single().AvatarId == "hero-star", "friends API returns the current account avatar");
Check(friendOverview.Friends.Single().IsOnline, "friend remains online while another connection is active");
friendPresence.Disconnect(previewInvitee, "friend-presence-2");
friendOverview = (FriendsOverviewDto)((OkObjectResult)(await friendsController.Get()).Result!).Value!;
Check(!friendOverview.Friends.Single().IsOnline, "friend is offline after their last connection disconnects");

var sortingOwner = Guid.NewGuid();
var olderOnline = Guid.NewGuid();
var newerOffline = Guid.NewGuid();
var legacyFriend = Guid.NewGuid();
var newlyAccepted = Guid.NewGuid();
await database.PatchRootAsync(new Dictionary<string, object?>
{
    [$"accounts/{olderOnline:N}"] = new FirebaseAccountRecord(olderOnline, "", "", "Online", "", 0),
    [$"accounts/{newerOffline:N}"] = new FirebaseAccountRecord(newerOffline, "", "", "Offline", "", 0),
    [$"accounts/{legacyFriend:N}"] = new FirebaseAccountRecord(legacyFriend, "", "", "Legacy", "", 0),
    [$"accounts/{newlyAccepted:N}"] = new FirebaseAccountRecord(newlyAccepted, "", "", "New", "", 0),
    [$"friendships/{sortingOwner:N}/{olderOnline:N}"] = true,
    [$"friendships/{sortingOwner:N}/{newerOffline:N}"] = true,
    [$"friendships/{sortingOwner:N}/{legacyFriend:N}"] = true,
    [$"friendshipDates/{sortingOwner:N}/{olderOnline:N}"] = 100L,
    [$"friendshipDates/{sortingOwner:N}/{newerOffline:N}"] = 200L,
    [$"friendRequests/{sortingOwner:N}/{newlyAccepted:N}"] = new FirebaseFriendRequestRecord(newlyAccepted, "New", 1)
});
friendPresence.Connect(olderOnline, "sort-online");
friendPresence.Connect(newlyAccepted, "sort-new");
As(friendsController, sortingOwner);
Check(await friendsController.Accept(newlyAccepted) is NoContentResult, "friend acceptance succeeds");
var friendshipAcceptedAt = await database.GetAsync<long>($"friendshipDates/{sortingOwner:N}/{newlyAccepted:N}");
Check(friendshipAcceptedAt > 0 && friendshipAcceptedAt == await database.GetAsync<long>($"friendshipDates/{newlyAccepted:N}/{sortingOwner:N}"),
    "friend acceptance records the same timestamp for both accounts");
var orderedFriends = (FriendsOverviewDto)((OkObjectResult)(await friendsController.Get()).Result!).Value!;
Check(orderedFriends.Friends.Select(friend => friend.Id).SequenceEqual([newlyAccepted, olderOnline, newerOffline, legacyFriend]),
    "friends are ordered online first, then newest first, with legacy friendships last");
Check(await friendsController.Remove(newlyAccepted) is NoContentResult &&
      await database.GetAsync<long>($"friendshipDates/{sortingOwner:N}/{newlyAccepted:N}") == 0 &&
      await database.GetAsync<long>($"friendshipDates/{newlyAccepted:N}/{sortingOwner:N}") == 0,
    "removing a friendship removes both timestamps");
var rejectRecipient = Guid.NewGuid();
var rejectedRequester = Guid.NewGuid();
await database.PatchRootAsync(new Dictionary<string, object?>
{
    [$"friendRequests/{rejectRecipient:N}/{rejectedRequester:N}"] =
        new FirebaseFriendRequestRecord(rejectedRequester, "Requester", 1),
    [$"sentFriendRequests/{rejectedRequester:N}/{rejectRecipient:N}"] =
        new FirebaseFriendRequestRecord(rejectRecipient, "Recipient", 1)
});
As(friendsController, rejectRecipient);
Check(await friendsController.Reject(rejectedRequester) is NoContentResult &&
      await database.GetAsync<FirebaseFriendRequestRecord>($"friendRequests/{rejectRecipient:N}/{rejectedRequester:N}") is null &&
      await database.GetAsync<FirebaseFriendRequestRecord>($"sentFriendRequests/{rejectedRequester:N}/{rejectRecipient:N}") is null &&
      await database.GetAsync<bool>($"friendships/{rejectRecipient:N}/{rejectedRequester:N}") != true &&
      hub.Proxy.Events.Count(name => name == "friendshipUpdated") >= 2,
    "rejecting a friend request removes both request records without creating a friendship and notifies both accounts");
Check(await friendsController.Reject(rejectedRequester) is NotFoundObjectResult,
    "rejecting an already removed friend request reports not found");
friendPresence.Disconnect(olderOnline, "sort-online");
friendPresence.Disconnect(newlyAccepted, "sort-new");
As(friendsController, previewOwner);
Check(await friendsController.Poke(previewOutsider) is ForbidResult &&
      await friendsController.Poke(previewOwner) is ForbidResult,
    "pokes cannot be sent to non-friends or oneself");
var initialPokes = await Task.WhenAll(friendsController.Poke(previewInvitee), friendsController.Poke(previewInvitee));
Check(initialPokes.Count(result => result is NoContentResult) == 1 &&
      initialPokes.Count(result => result is ConflictObjectResult) == 1,
    "concurrent first pokes deliver only one poke");
As(friendsController, previewInvitee);
var receivedPokes = (FriendPoke[])((OkObjectResult)(await friendsController.GetPokes()).Result!).Value!;
Check(receivedPokes.Length == 1 && receivedPokes[0].FromAccountId == previewOwner,
    "poke is persisted for the recipient");
var pokeTime = receivedPokes[0].CreatedAt;
Check(!SocialOperations.CanPoke(receivedPokes[0], previewOwner, pokeTime + 24 * 60 * 60 * 1000L - 1) &&
      SocialOperations.CanPoke(receivedPokes[0], previewOwner, pokeTime + 24 * 60 * 60 * 1000L),
    "poke cooldown expires at exactly 24 hours");
As(friendsController, previewOwner);
Check(!((FriendsOverviewDto)((OkObjectResult)(await friendsController.Get()).Result!).Value!).Friends
          .Single(friend => friend.Id == previewInvitee).CanPoke,
    "pending poke eligibility is exposed in the friend list");
await socialFeatures.SetAsync(SocialFeatureSettings.Pokes, false);
As(friendsController, previewOwner);
Check(await friendsController.Poke(previewInvitee) is ConflictObjectResult,
    "disabled pokes cannot be sent");
As(friendsController, previewInvitee);
Check(((FriendPoke[])((OkObjectResult)(await friendsController.GetPokes()).Result!).Value!).Length == 1,
    "existing pokes remain readable when disabled");
await socialFeatures.SetAsync(SocialFeatureSettings.Pokes, true);
await socialFeatures.SetAsync(SocialFeatureSettings.FriendRequests, false);
Check(await friendsController.Add(new(Guid.NewGuid(), previewOwner)) is ConflictObjectResult &&
      await friendsController.Accept(previewOwner) is ConflictObjectResult &&
      (await friendsController.Get()).Result is OkObjectResult,
    "disabled friend requests cannot be sent or accepted but remain readable");
var disabledRejectRecipient = Guid.NewGuid();
var disabledRejectRequester = Guid.NewGuid();
await database.PatchRootAsync(new Dictionary<string, object?>
{
    [$"friendRequests/{disabledRejectRecipient:N}/{disabledRejectRequester:N}"] =
        new FirebaseFriendRequestRecord(disabledRejectRequester, "Requester", 1),
    [$"sentFriendRequests/{disabledRejectRequester:N}/{disabledRejectRecipient:N}"] =
        new FirebaseFriendRequestRecord(disabledRejectRecipient, "Recipient", 1)
});
As(friendsController, disabledRejectRecipient);
Check(await friendsController.Reject(disabledRejectRequester) is NoContentResult &&
      await database.GetAsync<FirebaseFriendRequestRecord>($"friendRequests/{disabledRejectRecipient:N}/{disabledRejectRequester:N}") is null,
    "pending friend requests can still be rejected after new requests are disabled");
await socialFeatures.SetAsync(SocialFeatureSettings.FriendRequests, true);
As(friendsController, previewOutsider);
await friendsController.DismissPoke(receivedPokes[0].Id);
As(friendsController, previewInvitee);
Check(((FriendPoke[])((OkObjectResult)(await friendsController.GetPokes()).Result!).Value!).Length == 1,
    "another account cannot dismiss the recipient's poke");
await friendsController.DismissPoke(receivedPokes[0].Id);
Check(((FriendPoke[])((OkObjectResult)(await friendsController.GetPokes()).Result!).Value!).Length == 0,
    "recipient can dismiss the persisted poke");
As(friendsController, previewOwner);
Check(await friendsController.Poke(previewInvitee) is ConflictObjectResult,
    "dismissing a poke does not reset its cooldown");
As(friendsController, previewInvitee);
Check(await friendsController.Poke(previewOwner) is NoContentResult &&
      await friendsController.Poke(previewOwner) is ConflictObjectResult,
    "a reply poke reverses whose turn it is without permitting repeated replies");
await database.TryCreateAsync($"wallets/{previewOwner:N}", new FirebaseWalletRecord { Balance = 4 });
await socialFeatures.SetTariffAsync(SocialFeatureSettings.Pokes, new SocialTariff(7, null));
await socialFeatures.SetOperationTariffsAsync(new OperationTariffs(VoiceEntry: 8));
As(socialController, admin);
Check(await socialController.Set(SocialFeatureSettings.Gold, new(false), default) is OkObjectResult,
    "administrators can disable gold");
Check(await socialController.SetTariff(SocialFeatureSettings.Pokes, new(1, null), default) is OkObjectResult &&
      await socialController.SetOperationTariffs(new(0, 0, 3, 0, 0, 4, 0, 0, 0, 0, 0, 0, 0, 0, 0), default) is OkObjectResult,
    "administrators can change tariffs while gold is disabled");
await socialFeatures.SetOperationTariffsAsync(new OperationTariffs(VoiceEntry: 3, RoomCreation: 4,
    PrivateOkey101: 6, Okey101Flag: 5, Okey101Match: 7));
As(socialController, previewOwner);
Check(((OperationTariffs)((OkObjectResult)await socialController.GetOperationTariffs(default)).Value!).VoiceEntry == 0 &&
      ((Dictionary<string, SocialTariff>)((OkObjectResult)await socialController.GetTariffs(default)).Value!)[SocialFeatureSettings.Pokes].Price == 0 &&
      (await socialFeatures.GetOperationTariffsAsync()).VoiceEntry == 3 &&
      (await socialFeatures.GetTariffAsync(SocialFeatureSettings.Pokes)).Price == 1,
    "disabled gold exposes free prices without changing configured tariffs");
As(friendsController, previewOwner);
Check(await friendsController.Poke(previewInvitee) is NoContentResult &&
      await wallet.GetBalanceAsync(previewOwner) == 4,
    "disabled gold makes a configured paid social action free");
As(friendsController, previewInvitee);
Check(await friendsController.Poke(previewOwner) is NoContentResult,
    "a return poke immediately allows the original sender to poke again");
As(friendsController, previewOwner);
var freeRoomOwner = Guid.NewGuid();
await database.PatchRootAsync(new Dictionary<string, object?>
{
    [$"accounts/{freeRoomOwner:N}"] = new FirebaseAccountRecord(freeRoomOwner, "", "", "Free creator", "", 0),
    [$"wallets/{freeRoomOwner:N}"] = new FirebaseWalletRecord { Balance = 5 }
});
CreationAs(freeRoomOwner);
var goldDisabledGrant = Guid.NewGuid();
await roomCards.GrantAsync(freeRoomOwner, goldDisabledGrant, true, default);
Check((await creationController.Create(new CreateRoomRequest("Card while disabled", "Creator", IsPublic: true, ExpectedPrice: 0,
          OperationId: Guid.NewGuid(), RoomCardDay: $"m{goldDisabledGrant:N}"))).Result is CreatedAtActionResult &&
      await wallet.GetBalanceAsync(freeRoomOwner) == 5 &&
      !(await roomCards.AvailableAsync(freeRoomOwner)).Any(card => card.Day == $"m{goldDisabledGrant:N}"),
    "disabled gold requires a card and does not charge gold");
var freeGamePlayers = Enumerable.Range(0, 8).Select(_ => Guid.NewGuid()).ToArray();
var freeGamePeriod = DailyTaskRules.PeriodKey(DateTimeOffset.UtcNow);
foreach (var player in freeGamePlayers)
    await database.TryCreateAsync($"wallets/{player:N}", new FirebaseWalletRecord
    {
        Balance = 5,
        DailyTasks = new() { [freeGamePeriod] = new FirebaseDailyTaskProgress { PairMatchRights = 1 } }
    });
var freeGameMatchmaking = new Okey101MatchmakingService();
var freeGroup = presence.GetOrCreate(Guid.NewGuid(), false, false, freeGamePlayers[0], false);
freeGroup.ActiveGame = "okey101";
RoomHub FreeGameHub(string connection) => new(rooms, presence, usage, wallet, moderation, games, tabooCards, avatars,
    privateCalls, socialFeatures, activityPayments, okey101Settings, freeGameMatchmaking, durationPolicy)
{
    Context = new TestContext(connection),
    Clients = new TestCallerClients(hub.Proxy)
};
for (var index = 0; index < 4; index++)
{
    var connection = $"gold-disabled-group-{index}";
    freeGroup.Members[connection] = new LiveMember(connection, connection, false, false, index == 0,
        freeGamePlayers[index], SeatIndex: index);
    presence.Track(connection, freeGroup.Id);
}
await FreeGameHub("gold-disabled-group-0").StartOkey101(0, 0);
Check(freeGroup.Okey101 is not null, "gold-disabled group 101 starts for free despite configured tariffs");
var freePairHubs = new RoomHub[4];
for (var roomIndex = 0; roomIndex < 2; roomIndex++)
{
    var pair = presence.GetOrCreate(Guid.NewGuid(), false, false, freeGamePlayers[4 + roomIndex * 2], true);
    for (var index = 0; index < 2; index++)
    {
        var playerIndex = 4 + roomIndex * 2 + index;
        var connection = $"gold-disabled-pair-{playerIndex}";
        pair.Members[connection] = new LiveMember(connection, connection, false, false, index == 0, freeGamePlayers[playerIndex]);
        presence.Track(connection, pair.Id);
        freeGameMatchmaking.RegisterConnection(freeGamePlayers[playerIndex], connection, pair.Id);
        freePairHubs[playerIndex - 4] = FreeGameHub(connection);
    }
}
foreach (var pairHub in freePairHubs) await pairHub.SetOkey101PairConsent(true, 0);
Check(freeGameMatchmaking.GetTableForAccount(freeGamePlayers[4]) is not null,
    "gold-disabled pair 101 starts for free despite configured tariffs");
foreach (var player in freeGamePlayers)
{
    var playerWallet = (await database.GetAsync<FirebaseWalletRecord>($"wallets/{player:N}"))!;
    Check(playerWallet.Balance == 5 && playerWallet.DailyTasks[freeGamePeriod].PairMatchRights == 1,
        "gold-disabled 101 does not consume gold or earned free match rights");
}
var freeVoiceAccount = Guid.NewGuid();
await database.TryCreateAsync($"wallets/{freeVoiceAccount:N}", new FirebaseWalletRecord { Balance = 5 });
for (var index = 0; index < 11; index++) await usage.RecordVoiceJoinAsync(freeVoiceAccount, 0);
Check((await usage.GetTodayUsageAsync(freeVoiceAccount)).PublicRoomJoins == 11 &&
      await wallet.GetBalanceAsync(freeVoiceAccount) == 5,
    "disabled gold makes voice entries beyond the free allowance free");
As(socialController, admin);
await socialController.Set(SocialFeatureSettings.Gold, new(true), default);
Check((await socialFeatures.GetEffectiveOperationTariffsAsync()).VoiceEntry == 3 &&
      (await socialFeatures.GetEffectiveTariffAsync(SocialFeatureSettings.Pokes)).Price == 1,
    "reenabling gold restores configured tariffs");
await socialFeatures.SetOperationTariffsAsync(new OperationTariffs());
var paidPokeId = Guid.NewGuid();
Check(await friendsController.Poke(previewInvitee) is ConflictObjectResult,
    "paid pokes require confirmed price");
Check(await friendsController.Poke(previewInvitee, new(paidPokeId, 1)) is NoContentResult &&
      await friendsController.Poke(previewInvitee, new(paidPokeId, 1)) is NoContentResult &&
      await wallet.GetBalanceAsync(previewOwner) == 3,
    "a retried paid poke is charged once");
Check(await friendsController.Poke(previewInvitee, new(Guid.NewGuid(), 1)) is ConflictObjectResult &&
      await wallet.GetBalanceAsync(previewOwner) == 3,
    "a blocked paid poke does not charge the sender");
var blockedPendingPoke = new SocialOperation(Guid.NewGuid(), previewOwner, previewInvitee,
    SocialFeatureSettings.Pokes, 1, "Owner", "", DateTimeOffset.UtcNow.ToUnixTimeMilliseconds());
await wallet.ReserveSocialPaymentAsync(previewOwner, blockedPendingPoke.Id, SocialFeatureSettings.Pokes, previewInvitee, 1);
await database.TryCreateAsync($"socialOperations/{previewOwner:N}/{blockedPendingPoke.Id:N}", blockedPendingPoke);
Check(await friendsController.Poke(previewInvitee, new(blockedPendingPoke.Id, 1)) is ConflictObjectResult &&
      await wallet.GetBalanceAsync(previewOwner) == 3 &&
      await database.GetAsync<SocialOperation>($"socialOperations/{previewOwner:N}/{blockedPendingPoke.Id:N}") is null,
    "recovery refunds and removes a pending payment if a different poke already used the turn");
await database.PatchRootAsync(new Dictionary<string, object?>
{
    [SocialOperations.PokeStatePath(previewOwner, previewInvitee)] =
        new FriendPoke(paidPokeId, previewOwner, "Owner", DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() - 24 * 60 * 60 * 1000L)
});
handler.FailNextPatch = true;
var retryPokeId = Guid.NewGuid();
try
{
    await friendsController.Poke(previewInvitee, new(retryPokeId, 1));
    throw new Exception("failed poke write was hidden");
}
catch (HttpRequestException) { }
Check(await wallet.GetBalanceAsync(previewOwner) == 2 &&
      await friendsController.Poke(previewInvitee, new(retryPokeId, 1)) is NoContentResult &&
      await wallet.GetBalanceAsync(previewOwner) == 2,
    "a paid poke resumes after a delivery write failure without a second charge");
var guestPokeAccount = Guid.NewGuid();
await database.PatchRootAsync(new Dictionary<string, object?>
{
    [$"accounts/{guestPokeAccount:N}"] = new FirebaseAccountRecord(guestPokeAccount, "", "", "Guest", "", 0, IsGuest: true),
    [$"friendships/{guestPokeAccount:N}/{previewInvitee:N}"] = true,
    [$"friendships/{previewInvitee:N}/{guestPokeAccount:N}"] = true
});
As(friendsController, guestPokeAccount);
Check(await friendsController.Poke(previewInvitee, new(Guid.NewGuid(), 1)) is ObjectResult { StatusCode: 402 },
    "guests do not bypass paid social actions");
await socialFeatures.SetTariffAsync(SocialFeatureSettings.Pokes, new SocialTariff(0, null));
var callerAccount = Guid.NewGuid();
var recipientAccount = Guid.NewGuid();
var callId = Guid.NewGuid();
privateCalls.Connect(callerAccount, "caller");
Check(privateCalls.Start(callId, callerAccount, recipientAccount, "caller") is null,
    "offline recipient does not create an active call");
privateCalls.Connect(recipientAccount, "recipient");
privateCalls.Connect(recipientAccount, "recipient-other-tab");
privateCalls.Start(callId, callerAccount, recipientAccount, "caller");
try { privateCalls.SignalTarget(callId, callerAccount, "caller"); throw new Exception("unaccepted call signaled"); }
catch (InvalidOperationException) { }
var missedRegistry = new PrivateCallRegistry();
var callerCallHub = new PrivateCallHub(missedRegistry, database, socialFeatures, wallet, NullLogger<PrivateCallHub>.Instance, callTestPresence, moderation)
{
    Context = new TestContext("missed-caller", new ClaimsPrincipal(new ClaimsIdentity([
        new Claim(ClaimTypes.NameIdentifier, previewOwner.ToString()), new Claim(ClaimTypes.Name, "Owner")
    ], "test"))),
    Clients = new TestCallerClients(hub.Proxy),
    Groups = hub.Groups
};
var recipientCallHub = new PrivateCallHub(missedRegistry, database, socialFeatures, wallet, NullLogger<PrivateCallHub>.Instance, callTestPresence, moderation)
{
    Context = new TestContext("missed-recipient", new ClaimsPrincipal(new ClaimsIdentity([
        new Claim(ClaimTypes.NameIdentifier, previewInvitee.ToString()), new Claim(ClaimTypes.Name, "Friend")
    ], "test"))),
    Clients = new TestCallerClients(hub.Proxy),
    Groups = hub.Groups
};
await callerCallHub.OnConnectedAsync();
await socialFeatures.SetCallDurationAsync(5);
try
{
    await callerCallHub.Start(Guid.NewGuid(), previewInvitee);
    throw new Exception("call started with stale duration");
}
catch (HubException) { Console.WriteLine("PASS changed call duration requires confirmation again"); }
await socialFeatures.SetCallDurationAsync(null);
try
{
    await callerCallHub.Start(Guid.NewGuid(), previewInvitee);
    throw new Exception("offline call was allowed");
}
catch (HubException) { Console.WriteLine("PASS offline calls are rejected"); }
As(friendsController, previewInvitee);
var missedCalls = (FriendMissedCall[])((OkObjectResult)(await friendsController.GetMissedCalls()).Result!).Value!;
Check(missedCalls.Length == 0 && !missedRegistry.IsInCall(previewOwner),
    "offline attempts create neither a call nor a missed-call notification");
await recipientCallHub.OnConnectedAsync();
var onlineMissedId = Guid.NewGuid();
Check(await callerCallHub.Start(onlineMissedId, previewInvitee), "an online recipient can still be called");
await callerCallHub.End(onlineMissedId);
missedCalls = (FriendMissedCall[])((OkObjectResult)(await friendsController.GetMissedCalls()).Result!).Value!;
Check(missedCalls.Length == 1 && missedCalls[0].FromAccountId == previewOwner,
    "a genuine unanswered online call still persists a missed call");
As(friendsController, previewOutsider);
await friendsController.DismissMissedCall(missedCalls[0].Id);
As(friendsController, previewInvitee);
Check(((FriendMissedCall[])((OkObjectResult)(await friendsController.GetMissedCalls()).Result!).Value!).Length == 1,
    "another account cannot dismiss the missed call");
await friendsController.DismissMissedCall(missedCalls[0].Id);
await socialFeatures.SetCallDurationAsync(5);
var quotedCallId = Guid.NewGuid();
Check(await callerCallHub.StartWithTerms(quotedCallId, previewInvitee, 5),
    "caller can start a call with the confirmed duration");
await socialFeatures.SetCallDurationAsync(null);
var quotedExpiry = await recipientCallHub.Accept(quotedCallId);
Check(quotedExpiry >= DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() + 4 * 60_000,
    "changing duration while ringing preserves the caller's confirmed terms");
await callerCallHub.End(quotedCallId);
await socialFeatures.SetTariffAsync(SocialFeatureSettings.Calls, new SocialTariff(2, 5));
var paidUnansweredId = Guid.NewGuid();
Check(await callerCallHub.StartWithTariff(paidUnansweredId, previewInvitee, 5, 2),
    "paid call can ring");
await callerCallHub.End(paidUnansweredId);
Check(await wallet.GetBalanceAsync(previewOwner) == 2, "unanswered calls are not charged");
As(friendsController, previewInvitee);
var paidMissed = (FriendMissedCall[])((OkObjectResult)(await friendsController.GetMissedCalls()).Result!).Value!;
foreach (var missed in paidMissed) await friendsController.DismissMissedCall(missed.Id);
var paidCallId = Guid.NewGuid();
await callerCallHub.StartWithTariff(paidCallId, previewInvitee, 5, 2);
await recipientCallHub.Accept(paidCallId);
Check(await wallet.GetBalanceAsync(previewOwner) == 0, "answered calls charge only the caller");
await callerCallHub.End(paidCallId);
var noFundsCallId = Guid.NewGuid();
await callerCallHub.StartWithTariff(noFundsCallId, previewInvitee, 5, 2);
try
{
    await recipientCallHub.Accept(noFundsCallId);
    throw new Exception("paid call accepted without funds");
}
catch (HubException)
{
    Check(await wallet.GetBalanceAsync(previewOwner) == 0 && hub.Proxy.Events.Contains("callPaymentFailed"),
        "insufficient funds prevent acceptance and notify the caller");
}
await recipientCallHub.End(noFundsCallId);
var waivedCallId = Guid.NewGuid();
await callerCallHub.StartWithTariff(waivedCallId, previewInvitee, 5, 2);
As(socialController, admin);
await socialController.Set(SocialFeatureSettings.Gold, new(false), default);
await recipientCallHub.Accept(waivedCallId);
Check(await wallet.GetBalanceAsync(previewOwner) == 0,
    "a call answered after gold is disabled does not charge the caller");
await callerCallHub.End(waivedCallId);
await socialController.Set(SocialFeatureSettings.Gold, new(true), default);
await socialFeatures.SetTariffAsync(SocialFeatureSettings.Calls, new SocialTariff(0, null));
var unansweredId = Guid.NewGuid();
Check(await callerCallHub.Start(unansweredId, previewInvitee), "online private call rings");
await callerCallHub.End(unansweredId);
missedCalls = (FriendMissedCall[])((OkObjectResult)(await friendsController.GetMissedCalls()).Result!).Value!;
Check(missedCalls.Length == 1 && missedCalls[0].FromAccountId == previewOwner, "caller cancellation records a missed call");
await friendsController.DismissMissedCall(missedCalls[0].Id);
var declinedId = Guid.NewGuid();
await callerCallHub.Start(declinedId, previewInvitee);
await recipientCallHub.End(declinedId);
Check(((FriendMissedCall[])((OkObjectResult)(await friendsController.GetMissedCalls()).Result!).Value!).Length == 0,
    "explicitly declined calls do not create missed call notifications");
var answeredId = Guid.NewGuid();
await callerCallHub.Start(answeredId, previewInvitee);
await recipientCallHub.Accept(answeredId);
await callerCallHub.End(answeredId);
Check(((FriendMissedCall[])((OkObjectResult)(await friendsController.GetMissedCalls()).Result!).Value!).Length == 0,
    "answered calls do not create missed call notifications");
var recipientHistory = (FriendCallHistory[])((OkObjectResult)(await friendsController.GetCallHistory()).Result!).Value!;
Check(recipientHistory.Any(item => item.Id == answeredId && item.FriendId == previewOwner && item.FriendName == "Owner") &&
      recipientHistory.All(item => item.Id != declinedId) &&
      recipientHistory.Select(item => item.CreatedAt).SequenceEqual(recipientHistory.Select(item => item.CreatedAt).OrderDescending()),
    "call history contains accepted calls in newest-first order but excludes declined calls");
As(friendsController, previewOwner);
var callerHistory = (FriendCallHistory[])((OkObjectResult)(await friendsController.GetCallHistory()).Result!).Value!;
Check(callerHistory.Any(item => item.Id == answeredId && item.FriendId == previewInvitee && item.FriendName == "Friend"),
    "caller and recipient each receive their own call history");
As(friendsController, previewOutsider);
Check(((FriendCallHistory[])((OkObjectResult)(await friendsController.GetCallHistory()).Result!).Value!).Length == 0,
    "call history is isolated per account");
As(friendsController, previewInvitee);
var historyRetryId = Guid.NewGuid();
await callerCallHub.Start(historyRetryId, previewInvitee);
handler.FailNextPatch = true;
await recipientCallHub.Accept(historyRetryId);
Check(missedRegistry.PendingHistory().Any(item => item.CallId == historyRetryId) &&
      hub.Proxy.Events.Contains("callHistoryFailed") &&
      missedRegistry.SignalTarget(historyRetryId, previewOwner, "missed-caller") == "missed-recipient",
    "a history write failure leaves the call active and queues a retry");
using (var retryServices = new ServiceCollection().AddSingleton(database).BuildServiceProvider())
{
    var historyLifecycle = new PrivateCallLifecycleService(missedRegistry, settingsCallHub,
        retryServices.GetRequiredService<IServiceScopeFactory>(), socialFeatures, NullLogger<PrivateCallLifecycleService>.Instance);
    await historyLifecycle.StartAsync(CancellationToken.None);
    for (var attempt = 0; attempt < 30 && missedRegistry.PendingHistory().Length > 0; attempt++)
        await Task.Delay(100);
    await historyLifecycle.StopAsync(CancellationToken.None);
}
Check(missedRegistry.PendingHistory().Length == 0 &&
      ((FriendCallHistory[])((OkObjectResult)(await friendsController.GetCallHistory()).Result!).Value!)
          .Any(item => item.Id == historyRetryId),
    "the lifecycle retries and persists a failed call history write");
await callerCallHub.End(historyRetryId);
var disconnectedId = Guid.NewGuid();
await callerCallHub.Start(disconnectedId, previewInvitee);
await callerCallHub.OnDisconnectedAsync(null);
missedCalls = (FriendMissedCall[])((OkObjectResult)(await friendsController.GetMissedCalls()).Result!).Value!;
Check(missedCalls.Length == 1 && missedCalls[0].FromAccountId == previewOwner,
    "caller disconnect before an answer records a missed call");
await friendsController.DismissMissedCall(missedCalls[0].Id);
try { privateCalls.Start(Guid.NewGuid(), recipientAccount, callerAccount, "recipient"); throw new Exception("busy call accepted"); }
catch (InvalidOperationException) { }
privateCalls.Accept(callId, recipientAccount, "recipient");
Check(privateCalls.SignalTarget(callId, callerAccount, "caller") == "recipient" &&
      privateCalls.SignalTarget(callId, recipientAccount, "recipient") == "caller",
    "accepted private call signals only its selected connections");
try { privateCalls.SignalTarget(callId, recipientAccount, "recipient-other-tab"); throw new Exception("other tab signaled"); }
catch (InvalidOperationException) { }
Check(privateCalls.Disconnect(recipientAccount, "recipient-other-tab") is null &&
      privateCalls.Disconnect(recipientAccount, "recipient")?.Id == callId,
    "only the active call connection disconnect ends the call");
try { privateCalls.SignalTarget(callId, callerAccount, "caller"); throw new Exception("ended call signaled"); }
catch (InvalidOperationException) { }
var groupRegistry = new PrivateCallRegistry();
var groupAccounts = Enumerable.Range(0, 5).Select(_ => Guid.NewGuid()).ToArray();
for (var index = 0; index < groupAccounts.Length; index++) groupRegistry.Connect(groupAccounts[index], $"group-{index}");
var groupCallId = Guid.NewGuid();
groupRegistry.Start(groupCallId, groupAccounts[0], groupAccounts[1], "group-0", "First");
groupRegistry.Accept(groupCallId, groupAccounts[1], "group-1", "Second");
var thirdInvite = groupRegistry.Invite(groupCallId, groupAccounts[0], "group-0", groupAccounts[2])!;
var joinedGroup = groupRegistry.AcceptInvitation(thirdInvite.Id, groupAccounts[2], "group-2", "Third", null);
Check(joinedGroup.Participants?.Count == 3 && groupRegistry.SignalTarget(groupCallId, groupAccounts[2], "group-2", groupAccounts[1], false) == "group-1",
    "group calls admit invited participants and route signals only to members");
try { groupRegistry.SignalTarget(groupCallId, groupAccounts[2], "group-2", groupAccounts[4], false); throw new Exception("non-member signal accepted"); }
catch (InvalidOperationException) { }
try { groupRegistry.SignalTarget(groupCallId, groupAccounts[2], "group-2", groupAccounts[1], true); throw new Exception("unpaid video accepted"); }
catch (InvalidOperationException) { }
var fourthInvite = groupRegistry.Invite(groupCallId, groupAccounts[1], "group-1", groupAccounts[3])!;
groupRegistry.AcceptInvitation(fourthInvite.Id, groupAccounts[3], "group-3", "Fourth", null);
try { groupRegistry.Invite(groupCallId, groupAccounts[0], "group-0", groupAccounts[4]); throw new Exception("fifth participant invited"); }
catch (InvalidOperationException) { }
Check(!groupRegistry.End(groupCallId, groupAccounts[2], "group-2").Closed,
    "leaving a group call keeps the remaining participants connected");
try { groupRegistry.SignalTarget(groupCallId, groupAccounts[2], "group-2", groupAccounts[1], false); throw new Exception("departed participant signaled"); }
catch (InvalidOperationException) { }
var reInvite = groupRegistry.Invite(groupCallId, groupAccounts[1], "group-1", groupAccounts[2])!;
var rejoined = groupRegistry.AcceptInvitation(reInvite.Id, groupAccounts[2], "group-2", "Third", null);
Check(rejoined.Participants!.Single(item => item.AccountId == groupAccounts[2]).ParticipationId !=
      joinedGroup.Participants!.Single(item => item.AccountId == groupAccounts[2]).ParticipationId,
    "reinviting creates a new participation for separate camera billing");
groupRegistry.End(groupCallId, groupAccounts[0], "group-0");
groupRegistry.End(groupCallId, groupAccounts[1], "group-1");
Check(groupRegistry.End(groupCallId, groupAccounts[2], "group-2").Closed,
    "a call closes as soon as fewer than two participants remain");
var groupHubRegistry = new PrivateCallRegistry();
var groupPayer = Guid.NewGuid();
var groupSecond = Guid.NewGuid();
var groupThird = Guid.NewGuid();
await database.PatchRootAsync(new Dictionary<string, object?>
{
    [$"friendships/{groupPayer:N}/{groupSecond:N}"] = true,
    [$"friendships/{groupSecond:N}/{groupPayer:N}"] = true,
    [$"friendships/{groupPayer:N}/{groupThird:N}"] = true,
    [$"friendships/{groupThird:N}/{groupPayer:N}"] = true,
    [$"accounts/{groupPayer:N}"] = new FirebaseAccountRecord(groupPayer, "", "", "Payer", "", 0),
    [$"accounts/{groupSecond:N}"] = new FirebaseAccountRecord(groupSecond, "", "", "Second", "", 0),
    [$"accounts/{groupThird:N}"] = new FirebaseAccountRecord(groupThird, "", "", "Third", "", 0),
    [$"wallets/{groupPayer:N}"] = new FirebaseWalletRecord { Balance = 10 },
    [$"wallets/{groupThird:N}"] = new FirebaseWalletRecord { Balance = 2 }
});
PrivateCallHub MakeGroupHub(Guid id, string connectionId) => new(groupHubRegistry, database, socialFeatures, wallet, NullLogger<PrivateCallHub>.Instance, callTestPresence, moderation)
{
    Context = new TestContext(connectionId, new ClaimsPrincipal(new ClaimsIdentity([
        new Claim(ClaimTypes.NameIdentifier, id.ToString()), new Claim(ClaimTypes.Name, connectionId)
    ], "test"))),
    Clients = new TestCallerClients(hub.Proxy),
    Groups = hub.Groups
};
var payerHub = MakeGroupHub(groupPayer, "payer");
var secondHub = MakeGroupHub(groupSecond, "second");
var thirdHub = MakeGroupHub(groupThird, "third");
Check(await socialFeatures.GetOperationTariffsAsync() == new OperationTariffs(), "new operation tariffs default to free");
await socialFeatures.SetOperationTariffsAsync(new OperationTariffs(Camera: 1, CallInvitation: 2));
await payerHub.OnConnectedAsync();
await secondHub.OnConnectedAsync();
await thirdHub.OnConnectedAsync();
var paidGroupId = Guid.NewGuid();
var occupiedRoom = callTestPresence.GetOrCreate(Guid.NewGuid(), true, false, null, false);
occupiedRoom.Members["payer-room"] = new LiveMember("payer-room", "Payer", false, false, false, groupPayer);
try { await payerHub.Start(paidGroupId, groupSecond); throw new Exception("call started while in a room"); }
catch (HubException) { }
Check(!groupHubRegistry.IsInCall(groupPayer), "a room member cannot start a call");
occupiedRoom.Members.Remove("payer-room");
await payerHub.Start(paidGroupId, groupSecond);
var callRoomHub = new RoomHub(rooms, callTestPresence, usage, wallet, moderation, games, tabooCards, avatars, groupHubRegistry, socialFeatures, activityPayments, okey101Settings, okey101Matchmaking, durationPolicy)
{
    Context = new TestContext("payer-room", new ClaimsPrincipal(new ClaimsIdentity([
        new Claim(ClaimTypes.NameIdentifier, groupPayer.ToString()), new Claim(ClaimTypes.Name, "Payer"),
        new Claim("username_unique", "true")
    ], "test"))),
    Clients = new TestCallerClients(hub.Proxy),
    Groups = hub.Groups
};
await socialFeatures.ChangeGate.WaitAsync();
var blockedRoomJoin = callRoomHub.JoinRoom(created.JoinCode, "Payer");
Check(!blockedRoomJoin.IsCompleted, "room joins serialize with call state changes");
socialFeatures.ChangeGate.Release();
try { await blockedRoomJoin; throw new Exception("room joined during a call"); }
catch (HubException) { }
Check(callTestPresence.ForConnection("payer-room") is null, "an ongoing call prevents joining a room");
occupiedRoom.Members["second-room"] = new LiveMember("second-room", "Second", false, false, false, groupSecond);
try { await secondHub.Accept(paidGroupId); throw new Exception("call answered while in a room"); }
catch (HubException) { }
occupiedRoom.Members.Remove("second-room");
await secondHub.Accept(paidGroupId);
Check(groupHubRegistry.IsInCall(groupSecond), "a caller can answer after leaving the room");
Guid LatestInvitation() => JsonSerializer.SerializeToElement(hub.Proxy.Arguments.Last(item => item.Method == "incomingGroupCall").Args[0])
    .GetProperty("invitationId").GetGuid();
var cancelledInvitation = (await payerHub.Invite(paidGroupId, groupThird, 2))!.Value;
await payerHub.CancelInvitation(cancelledInvitation);
try { await thirdHub.AcceptInvitation(cancelledInvitation); throw new Exception("cancelled invitation accepted"); }
catch (HubException) { }
Check(await wallet.GetBalanceAsync(groupPayer) == 10, "a cancelled invitation is not charged and cannot be accepted");
var waivedInvitation = (await payerHub.Invite(paidGroupId, groupThird, 2))!.Value;
As(socialController, admin);
await socialController.Set(SocialFeatureSettings.Gold, new(false), default);
await thirdHub.AcceptInvitation(waivedInvitation);
Check(await wallet.GetBalanceAsync(groupPayer) == 10,
    "a group invitation accepted after gold is disabled does not charge the inviter");
await thirdHub.End(paidGroupId);
await socialController.Set(SocialFeatureSettings.Gold, new(true), default);
await payerHub.Invite(paidGroupId, groupThird, 2);
var paidInvitation = LatestInvitation();
Check(await wallet.GetBalanceAsync(groupPayer) == 10, "group invitation does not charge before acceptance");
occupiedRoom.Members["third-room"] = new LiveMember("third-room", "Third", false, false, false, groupThird);
try { await thirdHub.AcceptInvitation(paidInvitation); throw new Exception("group call answered while in a room"); }
catch (HubException) { }
Check(await wallet.GetBalanceAsync(groupPayer) == 10, "answering a group call from a room does not charge the inviter");
occupiedRoom.Members.Remove("third-room");
handler.FailNextPatch = true;
await thirdHub.AcceptInvitation(paidInvitation);
Check(await wallet.GetBalanceAsync(groupPayer) == 8 && await wallet.GetBalanceAsync(groupThird) == 2,
    "accepted group invitation charges only its sender two gold");
var videoSignal = JsonSerializer.SerializeToElement(new { description = new { type = "offer", sdp = "v=0\r\nm=video 9 UDP/TLS/RTP/SAVPF 96\r\na=sendonly\r\n" } });
try { await thirdHub.SignalTo(paidGroupId, groupPayer, videoSignal); throw new Exception("unpaid camera signal accepted"); }
catch (HubException) { }
var cameraPaymentId = groupHubRegistry.CameraParticipant(paidGroupId, groupThird, "third").CameraPaymentId;
handler.FailNextPatch = true;
Check(await thirdHub.SetCamera(paidGroupId, true, 1) == 1, "first camera opening charges its user one gold");
await thirdHub.SignalTo(paidGroupId, groupPayer, videoSignal);
await thirdHub.SetCamera(paidGroupId, false);
Check(await thirdHub.SetCamera(paidGroupId, true) == 1, "reopening the camera in the same participation is free");
await thirdHub.End(paidGroupId);
await database.PatchRootAsync(new Dictionary<string, object?>
{
    [$"socialCallPayments/{groupPayer:N}/{paidInvitation:N}/createdAt"] = 1L,
    [$"socialCallPayments/{groupThird:N}/{cameraPaymentId:N}/createdAt"] = 1L
});
using (var groupRecoveryServices = new ServiceCollection()
    .AddSingleton(database)
    .AddSingleton(wallet)
    .AddSingleton(new SocialOperations(database, wallet, hub, socialFeatures))
    .BuildServiceProvider())
{
    var restartLogger = new PaymentRecoveryTestLogger(paidInvitation, cameraPaymentId);
    var restarted = new SocialOperationsLifecycleService(groupRecoveryServices.GetRequiredService<IServiceScopeFactory>(),
        socialFeatures, new PrivateCallRegistry(), restartLogger);
    await restarted.StartAsync(default);
    await restartLogger.Reported.Task.WaitAsync(TimeSpan.FromSeconds(5));
    await restarted.StopAsync(default);
    Check(await database.GetAsync<SocialCallPayment>($"socialCallPayments/{groupPayer:N}/{paidInvitation:N}") is not null &&
          await database.GetAsync<SocialCallPayment>($"socialCallPayments/{groupThird:N}/{cameraPaymentId:N}") is not null &&
          await wallet.GetBalanceAsync(groupPayer) == 8 && await wallet.GetBalanceAsync(groupThird) == 1,
        "restart leaves ambiguous payments pending instead of refunding them");
    var lifecycle = new SocialOperationsLifecycleService(groupRecoveryServices.GetRequiredService<IServiceScopeFactory>(),
        socialFeatures, groupHubRegistry, NullLogger<SocialOperationsLifecycleService>.Instance);
    await lifecycle.StartAsync(default);
    for (var attempt = 0; attempt < 100; attempt++)
    {
        if (await database.GetAsync<SocialCallPayment>($"socialCallPayments/{groupPayer:N}/{paidInvitation:N}") is null &&
            await database.GetAsync<SocialCallPayment>($"socialCallPayments/{groupThird:N}/{cameraPaymentId:N}") is null) break;
        await Task.Delay(20);
    }
    await lifecycle.StopAsync(default);
}
var paidGroupWallet = await database.GetAsync<FirebaseWalletRecord>($"wallets/{groupPayer:N}");
var paidCameraWallet = await database.GetAsync<FirebaseWalletRecord>($"wallets/{groupThird:N}");
Check(paidGroupWallet?.SocialPayments[paidInvitation.ToString("N")].State == "completed" &&
      paidCameraWallet?.SocialPayments[cameraPaymentId.ToString("N")].State == "completed" &&
      paidGroupWallet.Balance == 8 && paidCameraWallet.Balance == 1,
    "payment recovery completes accepted group and camera charges after departure without duplicates");
await payerHub.Invite(paidGroupId, groupThird, 2);
await thirdHub.AcceptInvitation(LatestInvitation());
Check(await wallet.GetBalanceAsync(groupPayer) == 6 && await thirdHub.SetCamera(paidGroupId, true, 1) == 0,
    "reinviting and reopening the camera charges again after rejoining");
await thirdHub.End(paidGroupId);
try { await secondHub.SetCamera(paidGroupId, true, 1); throw new Exception("camera opened without funds"); }
catch (HubException) { }
try { await secondHub.SignalTo(paidGroupId, groupPayer, videoSignal); throw new Exception("unpaid camera signal accepted after payment failure"); }
catch (HubException) { }
Check(await wallet.GetBalanceAsync(groupSecond) == 0, "insufficient funds prevent camera use without charging");
await wallet.DebitAsync(groupPayer, 6, "group-test-empty", "test");
await payerHub.Invite(paidGroupId, groupThird, 2);
var unfundedInvitation = LatestInvitation();
try { await thirdHub.AcceptInvitation(unfundedInvitation); throw new Exception("invitation accepted without inviter funds"); }
catch (HubException) { }
Check(await wallet.GetBalanceAsync(groupPayer) == 0 &&
      groupHubRegistry.Active(paidGroupId, groupPayer, "payer").Participants?.Count == 2,
    "insufficient inviter funds prevent joining and do not debit the inviter");
await thirdHub.DeclineInvitation(unfundedInvitation);
await payerHub.End(paidGroupId);
var afterCallRoom = await callRoomHub.JoinRoom(created.JoinCode, "Payer");
Check(afterCallRoom.RoomId == created.Id, "room entry is restored after leaving the call");
await callRoomHub.OnDisconnectedAsync(null);
var simultaneousRoom = presence.GetOrCreate(Guid.NewGuid(), true, false, null, false);
simultaneousRoom.ActiveGame = "taboo";
var simultaneousHubs = Enumerable.Range(0, 2).Select(index =>
{
    var id = $"simultaneous-{index}";
    simultaneousRoom.Members[id] = new LiveMember(id, id, false, false, false, Guid.NewGuid(), SeatIndex: index);
    presence.Track(id, simultaneousRoom.Id);
    return new RoomHub(rooms, presence, usage, wallet, moderation, games, tabooCards, avatars, privateCalls, socialFeatures, activityPayments, okey101Settings, okey101Matchmaking, durationPolicy)
    {
        Context = new TestContext(id),
        Clients = new TestCallerClients(hub.Proxy)
    };
}).ToArray();
async Task<bool> TrySelectSameTeam(RoomHub playerHub)
{
    try { await playerHub.SelectTabooTeam(0); return true; }
    catch (HubException) { return false; }
}
await simultaneousRoom.ActivityChange.WaitAsync();
var simultaneousTasks = simultaneousHubs.Select(TrySelectSameTeam).ToArray();
simultaneousRoom.ActivityChange.Release();
var simultaneousResults = await Task.WhenAll(simultaneousTasks);
Check(simultaneousResults.Count(result => result) == 1 && simultaneousRoom.TabooSelections.Count == 1,
    "simultaneous selections cannot unbalance teams");
var leavingRoom = presence.GetOrCreate(Guid.NewGuid(), true, false, null, false);
leavingRoom.ActiveGame = "taboo";
foreach (var (member, index) in tabooMembers.Select((member, index) => (member, index)))
{
    leavingRoom.Members[member.ConnectionId] = member;
    leavingRoom.TabooSelections[member.ConnectionId] = index % 2;
}
leavingRoom.TabooGame = new TabooGame(tabooMembers, LiveRoom.Now(), teams: leavingRoom.TabooSelections);
presence.Track(tabooMembers[0].ConnectionId, leavingRoom.Id);
var leavingHub = new RoomHub(rooms, presence, usage, wallet, moderation, games, tabooCards, avatars, privateCalls, socialFeatures, activityPayments, okey101Settings, okey101Matchmaking, durationPolicy)
{
    Context = new TestContext(tabooMembers[0].ConnectionId),
    Clients = new TestCallerClients(hub.Proxy)
};
leavingRoom.Members[tabooMembers[0].ConnectionId] = tabooMembers[0] with { ExpiresAt = LiveRoom.Now() - 1 };
try { await leavingHub.TabooCorrect(); throw new Exception("expired voice player acted"); }
catch (HubException) { }
leavingRoom.Members[tabooMembers[0].ConnectionId] = tabooMembers[0];
await leavingHub.LeaveSeat();
Check(leavingRoom.TabooGame is { Finished: false } remainingGame &&
      !remainingGame.IsPlayer(tabooMembers[0].ConnectionId) &&
      remainingGame.ViewFor(tabooMembers[1].ConnectionId).TransitionEndsAt is not null &&
      !leavingRoom.TabooSelections.ContainsKey(tabooMembers[0].ConnectionId),
    "leaving voice removes the player without resetting the game");
var twoPlayerPrivate = presence.GetOrCreate(Guid.NewGuid(), false, false, admin, true);
twoPlayerPrivate.ActiveGame = "taboo";
twoPlayerPrivate.Members["private-one"] = new LiveMember("private-one", "One", false, false, true, Guid.NewGuid(), IsRoomOwner: true);
twoPlayerPrivate.Members["private-two"] = new LiveMember("private-two", "Two", false, false, false, Guid.NewGuid());
Check(presence.GetVoicePreview(twoPlayerPrivate.Id) is { VoiceCount: 2, ListenerCount: 0 },
    "two-player private voice does not depend on microphone state or expiry");
Check(TabooGame.CanStart(twoPlayerPrivate, TabooGame.EligiblePlayers(twoPlayerPrivate).Length),
    "two-player private rooms can start Taboo");
presence.Track("private-one", twoPlayerPrivate.Id);
presence.Track("private-two", twoPlayerPrivate.Id);
var twoPlayerTabooHub = new RoomHub(rooms, presence, usage, wallet, moderation, games, tabooCards, avatars, privateCalls, socialFeatures, activityPayments, okey101Settings, okey101Matchmaking, durationPolicy)
{
    Context = new TestContext("private-one"),
    Clients = new TestCallerClients(hub.Proxy),
};
var secondTabooHub = new RoomHub(rooms, presence, usage, wallet, moderation, games, tabooCards, avatars, privateCalls, socialFeatures, activityPayments, okey101Settings, okey101Matchmaking, durationPolicy)
{
    Context = new TestContext("private-two"),
    Clients = new TestCallerClients(hub.Proxy),
};
var savedCards = await database.GetAsync<TabooCardCollection>("settings/tabooCards");
await database.UpdateAsync<TabooCardCollection>("settings/tabooCards", collection =>
{
    collection.Cards = new Dictionary<string, TabooCard> { ["only"] = new("Deneme", ["bir", "iki", "üç", "dört", "beş"]) };
    return collection;
});
Check(await tabooCardsController.Delete("only", default) is BadRequestObjectResult,
    "last Taboo card cannot be deleted");
await twoPlayerTabooHub.SelectTabooTeam(0);
try { await secondTabooHub.SelectTabooTeam(0); throw new Exception("unbalanced lobby accepted"); }
catch (HubException) { }
await secondTabooHub.SelectTabooTeam(1);
await twoPlayerTabooHub.StartTaboo();
var activeTaboo = twoPlayerPrivate.TabooGame;
Check(activeTaboo is not null && activeTaboo.ViewFor("private-one").Word == "Deneme",
    "two-player private room starts Taboo with the saved cards");
try { await secondTabooHub.SetTabooPaused(true); throw new Exception("non-moderator paused the timer"); }
catch (HubException) { }
await twoPlayerTabooHub.SetTabooPaused(true);
Check(activeTaboo!.PausedAt is not null, "room owner can pause Taboo");
await twoPlayerTabooHub.SetTabooPaused(false);
Check(activeTaboo.PausedAt is null, "room owner can resume Taboo");
twoPlayerPrivate.Members["private-two"] = twoPlayerPrivate.Members["private-two"] with { CanKick = true };
await secondTabooHub.SetTabooPaused(true);
Check(activeTaboo.PausedAt is not null, "moderator can pause Taboo");
await secondTabooHub.SetTabooPaused(false);
var privateGiverView = activeTaboo!.ViewFor("private-one");
var privateGuesserView = activeTaboo.ViewFor("private-two");
var privateSpectatorView = activeTaboo.ViewFor("spectator");
Check(privateGiverView.Word == "Deneme" && privateGiverView.ForbiddenWords.Length == 0 &&
      privateGuesserView.Word is null && privateGuesserView.ForbiddenWords.Length == 0 && !privateGuesserView.CanBuzz &&
      privateSpectatorView.Word is null && privateSpectatorView.ForbiddenWords.Length == 0 && !privateSpectatorView.CanBuzz,
    "two-player mode shares only the target word with the clue giver");
try { activeTaboo.Buzz("private-two", LiveRoom.Now()); throw new Exception("two-player buzzer succeeded"); }
catch (InvalidOperationException) { }
try { activeTaboo.Correct("private-two", LiveRoom.Now()); throw new Exception("guesser marked a correct answer"); }
catch (InvalidOperationException) { }
Check(activeTaboo.ViewFor("private-one").Scores.SequenceEqual(new[] { 0, 0 }),
    "two-player buzzer and guesser cannot change the score");
await tabooCardsController.Update("only", new("Yeni", ["bir", "iki", "üç", "dört", "beş"]), default);
Check(activeTaboo.ViewFor("private-one").Word == "Deneme" && (await tabooCards.GetAsync()).Single().Word == "Yeni",
    "editing the deck does not change an ongoing game");
var privateNow = LiveRoom.Now();
Check(activeTaboo.Correct("private-one", privateNow) && activeTaboo.EndTurn("private-one", privateNow) &&
      activeTaboo.ViewFor("private-one").Word is null &&
      activeTaboo.ViewFor("private-two").Word is null &&
      activeTaboo.AdvanceIfExpired(privateNow + 5_000) &&
      activeTaboo.ViewFor("private-two") is { Word: "Deneme", IsClueGiver: true, CanBuzz: false, ForbiddenWords.Length: 0 },
    "two-player turns switch the clue giver and hide the word from the new guesser");
activeTaboo.EndGame("private-two");
Check(activeTaboo.ViewFor("private-two").Result == "One kazandı!",
    "two-player results name the player whose clues earned more points");
await database.PatchRootAsync(new Dictionary<string, object?> { ["settings/tabooCards"] = savedCards });

var circleOwner = Guid.NewGuid();
var circleModerator = Guid.NewGuid();
var circleListener = Guid.NewGuid();
var circleOther = Guid.NewGuid();
var circleRecord = await rooms.CreateAsync(new CreateRoomRequest("Taboo circle", "Owner", IsPublic: true, OwnerAccountId: circleOwner));
var circleRoom = presence.GetOrCreate(circleRecord.Id, true, false, circleOwner, false, microphoneSeats: 2);
circleRoom.ActiveGame = "taboo";
var circleNow = LiveRoom.Now();
circleRoom.Members["circle-owner"] = new LiveMember("circle-owner", "Owner", false, false, true, circleOwner, IsRoomOwner: true, SeatIndex: 0, ExpiresAt: circleNow + 100_000);
circleRoom.Members["circle-mod"] = new LiveMember("circle-mod", "Mod", false, false, false, circleModerator, CanKick: true, SeatIndex: 1, ExpiresAt: circleNow + 100_000);
circleRoom.Members["circle-listener"] = new LiveMember("circle-listener", "Listener", false, false, false, circleListener);
circleRoom.Members["circle-other"] = new LiveMember("circle-other", "Other", false, false, false, circleOther);
RoomHub CircleHub(string id)
{
    presence.Track(id, circleRoom.Id);
    return new RoomHub(rooms, presence, usage, wallet, moderation, games, tabooCards, avatars, privateCalls, socialFeatures, activityPayments, okey101Settings, okey101Matchmaking, durationPolicy)
    {
        Context = new TestContext(id),
        Clients = new TestCallerClients(hub.Proxy),
        Groups = hub.Groups,
    };
}
var circleOwnerHub = CircleHub("circle-owner");
var circleModHub = CircleHub("circle-mod");
var circleListenerHub = CircleHub("circle-listener");
var circleOtherHub = CircleHub("circle-other");
await circleOwnerHub.SelectTabooTeam(0);
await circleModHub.SelectTabooTeam(1);
await circleListenerHub.SelectTabooTeam(0);
await circleOtherHub.SelectTabooTeam(1);
Check(circleRoom.Members.Values.All(member => member.SeatIndex is null && member.InTabooVoice && circleRoom.IsInVoice(member, LiveRoom.Now())) &&
      circleRoom.Members["circle-owner"].ExpiresAt == circleNow + 100_000 &&
      (await usage.GetTodayUsageAsync(circleListener)).PublicRoomJoins == 1,
    "Taboo participants leave seats and listeners join independently with their voice allowance");
await circleOwnerHub.StartTaboo();
try { await circleOtherHub.RemoveTabooPlayer("circle-listener"); throw new Exception("ordinary player removed a Taboo player"); }
catch (HubException) { }
try { await circleModHub.RemoveTabooPlayer("circle-owner"); throw new Exception("moderator removed the founder"); }
catch (HubException) { }
await circleModHub.RemoveTabooPlayer("circle-listener");
Check(!circleRoom.TabooSelections.ContainsKey("circle-listener") && circleRoom.Members["circle-listener"].InTabooVoice,
    "a moderator removes a player from the game without ending their voice session");
await circleListenerHub.SelectTabooTeam(0);
Check(circleRoom.TabooSelections.ContainsKey("circle-listener") &&
      (await usage.GetTodayUsageAsync(circleListener)).PublicRoomJoins == 1,
    "a moderator-removed player can rejoin without paying for the same voice session again");
await circleOwnerHub.RemoveTabooPlayer("circle-listener");
try { await circleListenerHub.SelectTabooTeam(0); throw new Exception("founder-blocked player rejoined"); }
catch (HubException) { }
try { await circleModHub.AllowTabooPlayer("circle-listener"); throw new Exception("moderator allowed founder-blocked player"); }
catch (HubException) { }
Check(circleRoom.TabooBlockedAccounts.Contains(circleListener) &&
      (await rooms.GetTabooBlockedAccountsAsync(circleRoom.Id)).Contains(circleListener),
    "founder removal persists the block until the founder allows rejoining");
var restartedPresence = new RoomPresence();
var restartedListener = new RoomHub(rooms, restartedPresence, usage, wallet, moderation, games, tabooCards, avatars, privateCalls, socialFeatures, activityPayments, okey101Settings, okey101Matchmaking, durationPolicy)
{
    Context = new TestContext("restarted-listener", new ClaimsPrincipal(new ClaimsIdentity([
        new Claim(ClaimTypes.NameIdentifier, circleListener.ToString()), new Claim("username_unique", "true")
    ], "test"))),
    Clients = new TestCallerClients(hub.Proxy),
    Groups = hub.Groups,
};
var restartedSnapshot = await restartedListener.JoinRoom(circleRecord.JoinCode, "Listener");
restartedPresence.ForRoom(circleRoom.Id)!.ActiveGame = "taboo";
try { await restartedListener.SelectTabooTeam(0); throw new Exception("persistently blocked player joined after restart"); }
catch (HubException) { }
Check(restartedSnapshot.TabooBlockedAccounts!.Contains(circleListener), "a new room session reloads the founder's Taboo block");
await circleOwnerHub.AllowTabooPlayer("circle-listener");
await circleListenerHub.SelectTabooTeam(0);
Check(!circleRoom.TabooBlockedAccounts.Contains(circleListener) &&
      !(await rooms.GetTabooBlockedAccountsAsync(circleRoom.Id)).Contains(circleListener) &&
      circleRoom.TabooSelections.ContainsKey("circle-listener"),
    "founder can allow a blocked player to rejoin");
var circleExpiry = circleRoom.Members["circle-listener"].ExpiresAt;
await circleListenerHub.OnDisconnectedAsync(null);
var savedCircleVoice = presence.TakeReconnectVoice(circleRoom, circleListener, LiveRoom.Now());
Check(savedCircleVoice is { InTabooVoice: true, SeatIndex: null } && savedCircleVoice.Value.ExpiresAt == circleExpiry,
    "reconnecting preserves a seat-independent Taboo voice allowance");
var restoredCircleMembers = circleRoom.RestoreTabooVoiceSeats();
Check(restoredCircleMembers.Length == 3 && circleRoom.Members["circle-owner"].SeatIndex is not null &&
      circleRoom.Members.Values.Count(member => member.SeatIndex is not null) == 2 &&
      circleRoom.Members.Values.All(member => !member.InTabooVoice) &&
      circleRoom.Members.Values.Count(member => member.ExpiresAt is null) == 1,
    "leaving Taboo restores available seats, prioritizes the founder and returns excess players to listening");
var fullCircle = new LiveRoom(Guid.NewGuid(), true, false, circleOwner, false, microphoneSeats: 1) { ActiveGame = "taboo" };
fullCircle.Members["owner"] = new LiveMember("owner", "Owner", true, false, true, circleOwner, IsRoomOwner: true, ExpiresAt: circleNow + 100_000, InTabooVoice: true);
fullCircle.Members["occupant"] = new LiveMember("occupant", "Occupant", true, false, false, circleOther, SeatIndex: 0, ExpiresAt: circleNow + 100_000);
fullCircle.RestoreTabooVoiceSeats();
Check(fullCircle.Members["owner"].SeatIndex == 0 && fullCircle.Members["owner"].ExpiresAt is not null &&
      fullCircle.Members["occupant"] is { SeatIndex: null, ExpiresAt: null, Mic: false },
    "founder keeps their timed voice session even when all seats fill while Taboo is active");
var disconnectedCircle = new LiveRoom(Guid.NewGuid(), true, false, circleOwner, false, microphoneSeats: 1) { ActiveGame = "taboo" };
disconnectedCircle.Members["occupant"] = new LiveMember("occupant", "Occupant", true, false, false, circleOther, SeatIndex: 0, ExpiresAt: circleNow + 100_000);
disconnectedCircle.DisconnectedOwner = new LiveMember("owner", "Owner", false, false, true, circleOwner, IsRoomOwner: true, ExpiresAt: circleNow + 100_000, InTabooVoice: true);
disconnectedCircle.OwnerReconnectUntil = circleNow + 30_000;
disconnectedCircle.DisconnectedVoice[circleOwner] = (circleNow + 100_000, circleNow + 30_000, null, true);
disconnectedCircle.RestoreTabooVoiceSeats();
var restoredFounder = presence.TakeReconnectVoice(disconnectedCircle, circleOwner, circleNow);
Check(restoredFounder is { SeatIndex: 0, InTabooVoice: false } &&
      disconnectedCircle.Members["occupant"] is { SeatIndex: null, Mic: false },
    "leaving Taboo reserves a seat for a temporarily disconnected founder");
var expiringCircle = new LiveRoom(Guid.NewGuid(), true, false, null, false) { ActiveGame = "taboo" };
expiringCircle.Members["expired"] = new LiveMember("expired", "Expired", true, false, false, Guid.NewGuid(), ExpiresAt: circleNow - 1, InTabooVoice: true);
expiringCircle.TabooSelections["expired"] = 0;
presence.ExpireDueMembers(expiringCircle, circleNow);
Check(expiringCircle.Members["expired"] is { InTabooVoice: false, Mic: false, ExpiresAt: null } &&
      !expiringCircle.TabooSelections.ContainsKey("expired"),
    "expiring Taboo voice time removes the player and microphone access");

var paidCircleAccount = Guid.NewGuid();
for (var index = 0; index < 10; index++) await usage.RecordVoiceJoinAsync(paidCircleAccount);
await wallet.CreditAsync(paidCircleAccount, 10, "taboo-voice-funds", "Test bakiyesi");
var oldCircleTariffs = await socialFeatures.GetOperationTariffsAsync();
await socialFeatures.SetOperationTariffsAsync(oldCircleTariffs with { VoiceEntry = 5 });
var paidCircleRoom = presence.GetOrCreate(Guid.NewGuid(), true, false, null, false);
paidCircleRoom.ActiveGame = "taboo";
paidCircleRoom.Members["paid-circle"] = new LiveMember("paid-circle", "Paid", false, false, false, paidCircleAccount);
presence.Track("paid-circle", paidCircleRoom.Id);
var paidCircleHub = new RoomHub(rooms, presence, usage, wallet, moderation, games, tabooCards, avatars, privateCalls, socialFeatures, activityPayments, okey101Settings, okey101Matchmaking, durationPolicy)
{
    Context = new TestContext("paid-circle"),
    Clients = new TestCallerClients(hub.Proxy),
};
try { await paidCircleHub.SelectTabooTeam(0, 4); throw new Exception("stale Taboo voice price accepted"); }
catch (HubException) { }
Check(await wallet.GetBalanceAsync(paidCircleAccount) == 10 && paidCircleRoom.TabooSelections.Count == 0,
    "a stale Taboo voice price does not charge or join the player");
await paidCircleHub.SelectTabooTeam(0, 5);
Check(await wallet.GetBalanceAsync(paidCircleAccount) == 5 &&
      (await usage.GetTodayUsageAsync(paidCircleAccount)).PublicRoomJoins == 11 &&
      paidCircleRoom.Members["paid-circle"].InTabooVoice,
    "Taboo listener entry uses the configured voice tariff after free entries are exhausted");
await socialFeatures.SetOperationTariffsAsync(oldCircleTariffs);

var timeNoticeRoom = presence.GetOrCreate(Guid.NewGuid(), true, false, null, false);
var timeNoticeSender = Guid.NewGuid();
timeNoticeRoom.Members["time-sender"] = new LiveMember("time-sender", "Uzatıcı", false, false, false, timeNoticeSender);
timeNoticeRoom.Members["time-target"] = new LiveMember("time-target", "Hedef", false, false, false, Guid.NewGuid(), SeatIndex: 0, ExpiresAt: LiveRoom.Now() + 30_000);
presence.Track("time-sender", timeNoticeRoom.Id);
var timeNoticeClients = new TestCallerClients(hub.Proxy);
var timeNoticeHub = new RoomHub(rooms, presence, usage, wallet, moderation, games, tabooCards, avatars, privateCalls, socialFeatures, activityPayments, okey101Settings, okey101Matchmaking, durationPolicy)
{
    Context = new TestContext("time-sender"),
    Clients = timeNoticeClients,
};
var beforeTimeExtension = timeNoticeRoom.Members["time-target"].ExpiresAt;
await timeNoticeHub.ExtendMemberTime("time-target", 0);
Check(timeNoticeRoom.Members["time-target"].ExpiresAt == beforeTimeExtension + 500_000 &&
      timeNoticeClients.ClientEvents.Any(item => item.Connection == "time-target" &&
          item.Method == "memberTimeExtended" && item.Args.SequenceEqual(new object?[] { "Uzatıcı" })),
    "extending another member's time tells only the recipient who extended it");
try { await timeNoticeHub.ExtendMemberTime("missing-target", 0); throw new Exception("missing target extended"); }
catch (HubException) { }
Check(timeNoticeClients.ClientEvents.Count(item => item.Method == "memberTimeExtended") == 1,
    "failed time extensions do not send a recipient notification");

var managedOwner = Guid.NewGuid();
var managedModerator = Guid.NewGuid();
var managedGuest = Guid.NewGuid();
var managedRoom = await rooms.CreateAsync(new CreateRoomRequest("Managed", "Owner", IsPublic: true, OwnerAccountId: managedOwner, PublicSeatCount: 10));
Check(!(await rooms.GetPublicRoomsAsync()).Any(room => room.Id == managedRoom.Id) &&
      (await rooms.GetGroupRoomsAsync()).Any(room => room.Id == managedRoom.Id),
    "user-created group rooms appear with private rooms rather than public rooms");
var groupCapacityCards = (RoomSummaryDto[])((OkObjectResult)(await publicRoomsController.Groups()).Result!).Value!;
Check(groupCapacityCards.Single(room => room.Id == managedRoom.Id) is { VoiceCount: 0, VoiceCapacity: 10 },
    "empty group room cards retain their seat capacity");
var groupCapacityLive = presence.GetOrCreate(managedRoom.Id, true, false, managedOwner, false, 10);
groupCapacityLive.Members["group-capacity-one"] = new LiveMember("group-capacity-one", "One", false, false, false, SeatIndex: 0);
groupCapacityLive.Members["group-capacity-two"] = new LiveMember("group-capacity-two", "Two", false, false, false, SeatIndex: 1);
groupCapacityCards = (RoomSummaryDto[])((OkObjectResult)(await publicRoomsController.Groups()).Result!).Value!;
Check(groupCapacityCards.Single(room => room.Id == managedRoom.Id) is { VoiceCount: 2, VoiceCapacity: 10 },
    "group room cards show occupied seats and capacity");
groupCapacityLive.Members.Clear();
RoomHub ManagedHub(string connectionId, Guid? accountId) => new(rooms, presence, usage, wallet, moderation, games, tabooCards, avatars, privateCalls, socialFeatures, activityPayments, okey101Settings, okey101Matchmaking, durationPolicy, cardTimeExtensions: cardExtensions)
{
    Context = new TestContext(connectionId, accountId is { } id
        ? new ClaimsPrincipal(new ClaimsIdentity([new Claim(ClaimTypes.NameIdentifier, id.ToString()), new Claim("username_unique", "true")], "test"))
        : new ClaimsPrincipal()),
    Clients = new TestCallerClients(hub.Proxy),
    Groups = hub.Groups,
};
var colorRoomOwner = Guid.NewGuid();
var colorRoomGuest = Guid.NewGuid();
var colorRoomViewer = Guid.NewGuid();
foreach (var (account, name) in new[] { (colorRoomOwner, "Deniz"), (colorRoomGuest, "Ece"), (colorRoomViewer, "Can") })
    await database.TryCreateAsync($"accounts/{account:N}", new FirebaseAccountRecord(account, "", "", name, "", 0));
var colorRoom = await rooms.CreateAsync(new CreateRoomRequest("Renk masası", "Deniz", colorRoomOwner, IsPublic: true));
var colorRoomCode = colorRoom.JoinCode;
var colorOwnerHub = ManagedHub("color-owner", colorRoomOwner);
var colorGuestHub = ManagedHub("color-guest", colorRoomGuest);
var colorViewerHub = ManagedHub("color-viewer", colorRoomViewer);
await colorOwnerHub.JoinRoom(colorRoomCode, "Deniz");
await colorGuestHub.JoinRoom(colorRoomCode, "Ece");
await colorViewerHub.JoinRoom(colorRoomCode, "Can");
try { await colorGuestHub.SetActiveGame("renk-sirasi"); throw new Exception("spectator opened the card game"); }
catch (HubException) { }
await colorOwnerHub.SetActiveGame("renk-sirasi");
ColorTurnView ColorView(RoomHub sender, string connection) => (ColorTurnView)((TestCallerClients)sender.Clients)
    .ClientEvents.Last(entry => entry.Connection == connection && entry.Method == "colorTurnChanged").Args[0]!;
async Task ColorMove(RoomHub sender, ColorTurnView view, string action) =>
    await sender.PlayColorTurn(new(view.Id, view.Version, action));
await ColorMove(colorOwnerHub, ColorView(colorOwnerHub, "color-owner"), "join");
await ColorMove(colorGuestHub, ColorView(colorOwnerHub, "color-guest"), "join");
await ColorMove(colorOwnerHub, ColorView(colorGuestHub, "color-owner"), "start");
var colorOwnerView = ColorView(colorOwnerHub, "color-owner");
var colorGuestView = ColorView(colorOwnerHub, "color-guest");
Check(colorOwnerView.Players.Length == 2 && colorOwnerView.Hand.Length >= 7 && colorGuestView.Hand.Length >= 7 &&
      !colorOwnerView.Hand.Select(card => card.Id).Intersect(colorGuestView.Hand.Select(card => card.Id)).Any() &&
      ColorView(colorOwnerHub, "color-viewer").Hand.Length == 0 &&
      !((TestCallerClients)colorOwnerHub.Clients).GroupPayloads.Any(entry =>
          entry.Method == "colorTurnChanged" || entry.Args.Any(arg => arg is ColorTurnView)),
    "two public group players receive different private hands without exposing cards to the group or a spectator");
await colorGuestHub.OnDisconnectedAsync(null);
var reconnectedColorGuest = ManagedHub("color-guest-new", colorRoomGuest);
var reconnectedColorSnapshot = await reconnectedColorGuest.JoinRoom(colorRoomCode, "Ece");
Check(reconnectedColorSnapshot.ColorTurn?.Hand.SequenceEqual(colorGuestView.Hand) == true,
    "room reconnect restores only the authenticated player's hand");
await colorOwnerHub.SetActiveGame(null);
var closedColorSnapshot = await colorViewerHub.JoinRoom(colorRoomCode, "Can");
Check(closedColorSnapshot.ActiveGame is null && closedColorSnapshot.ColorTurn is null,
    "closing the activity clears the card table from reconnect snapshots");
await colorOwnerHub.OnDisconnectedAsync(null);
await reconnectedColorGuest.OnDisconnectedAsync(null);
await colorViewerHub.OnDisconnectedAsync(null);

await database.PatchRootAsync(new Dictionary<string, object?>
{
    [$"friendships/{colorRoomOwner:N}/{colorRoomGuest:N}"] = true,
    ["settings/privateGameRoomVisibility/renk-sirasi"] = new PrivateGameRoomVisibility(false, false, false),
});
Check((await games.GetRoomVisibilityAsync())["renk-sirasi"] == new PrivateGameRoomVisibility(true, true, false),
    "legacy settings keep the private group preference and enable newly supported room types");
var colorPair = await rooms.CreateAsync(new CreateRoomRequest("İkili renk masası", "Deniz", colorRoomOwner,
    IsOneToOne: true, InvitedFriendAccountId: colorRoomGuest));
Check(await rooms.AcceptInvitationAsync(colorPair.Id, colorRoomGuest), "the pair player accepts the private room invitation");
var pairColorOwner = ManagedHub("color-pair-owner", colorRoomOwner);
var pairColorGuest = ManagedHub("color-pair-guest", colorRoomGuest);
var pairColorObserver = ManagedHub("color-pair-observer", admin);
await pairColorOwner.JoinRoom(colorPair.JoinCode, "Deniz");
await pairColorGuest.JoinRoom(colorPair.JoinCode, "Ece");
await pairColorObserver.JoinRoom(colorPair.JoinCode, "Yönetici");
As(gamesController, admin);
Check(await gamesController.SetRoomVisibility("renk-sirasi", new(false, true, true), default) is
        OkObjectResult { Value: PrivateGameRoomVisibility { Pair: false, PublicGroup: true, PrivateGroup: true } } &&
      (await games.GetRoomVisibilityAsync())["renk-sirasi"] == new PrivateGameRoomVisibility(false, true, true),
    "admins can hide Renk Sırası in pairs while both group room types remain available");
try { await pairColorGuest.SetActiveGame("renk-sirasi"); throw new Exception("hidden pair game opened"); }
catch (HubException error) { Check(error.Message.Contains("oda türünde"), "the pair game respects room visibility"); }
await gamesController.SetRoomVisibility("renk-sirasi", new(true, false, true), default);
Check(!(await games.GetRoomVisibilityAsync())["renk-sirasi"].PublicGroup,
    "an explicit public group opt-out is retained");
try { await pairColorObserver.SetActiveGame("renk-sirasi"); throw new Exception("observer opened the pair game"); }
catch (HubException) { }
await pairColorGuest.SetActiveGame("renk-sirasi");
var pairLobby = ColorView(pairColorGuest, "color-pair-owner");
try { await ColorMove(pairColorObserver, pairLobby, "join"); throw new Exception("observer took a pair seat"); }
catch (HubException) { }
await ColorMove(pairColorOwner, pairLobby, "join");
try { await ColorMove(pairColorGuest, ColorView(pairColorOwner, "color-pair-guest"), "start"); throw new Exception("pair started with one player"); }
catch (HubException error) { Check(error.Message.Contains("en az 2"), "a pair waits until both players join the table"); }
await ColorMove(pairColorGuest, ColorView(pairColorOwner, "color-pair-guest"), "join");
await ColorMove(pairColorGuest, ColorView(pairColorGuest, "color-pair-guest"), "start");
var ownerPairHand = ColorView(pairColorGuest, "color-pair-owner");
var guestPairHand = ColorView(pairColorGuest, "color-pair-guest");
Check(ownerPairHand is { Capacity: 2, Players.Length: 2, Hand.Length: >= 7 } &&
      guestPairHand.Hand.Length >= 7 &&
      !ownerPairHand.Hand.Intersect(guestPairHand.Hand).Any() &&
      ColorView(pairColorGuest, "color-pair-observer").Hand.Length == 0,
    "the accepted friend opens and starts a free two-seat game without sharing either hand");
await pairColorGuest.OnDisconnectedAsync(null);
var returningPairColorGuest = ManagedHub("color-pair-guest-return", colorRoomGuest);
var returnedPair = await returningPairColorGuest.JoinRoom(colorPair.JoinCode, "Ece");
Check(returnedPair.ColorTurn?.Hand.SequenceEqual(guestPairHand.Hand) == true,
    "returning to the pair room restores the same private hand");
await returningPairColorGuest.SetActiveGame(null);
await pairColorOwner.OnDisconnectedAsync(null);
await returningPairColorGuest.OnDisconnectedAsync(null);
await pairColorObserver.OnDisconnectedAsync(null);

var originalGoldEnabled = await socialFeatures.IsEnabledAsync(SocialFeatureSettings.Gold);
var originalOperationTariffs = await socialFeatures.GetOperationTariffsAsync();
await socialFeatures.SetAsync(SocialFeatureSettings.Gold, true);
var meetingOwnerId = Guid.NewGuid();
var meetingGuestId = Guid.NewGuid();
await wallet.CreditAsync(meetingOwnerId, 20, "meeting-owner-funds", "test");
var meetingLive = presence.GetOrCreate(MeetingPoint.RoomId, true, false, null, false, MeetingPoint.SeatCount);
meetingLive.Members["meeting-owner"] = new LiveMember("meeting-owner", "Owner", false, false, false, meetingOwnerId,
    ExpiresAt: LiveRoom.Now() + LiveRoom.VoiceDurationMilliseconds, SeatIndex: 0);
presence.Track("meeting-owner", meetingLive.Id);
var meetingService = new MeetingPointRoomService(database, wallet);
var meetingOwnerHub = new RoomHub(rooms, presence, usage, wallet, moderation, games, tabooCards, avatars, privateCalls,
    socialFeatures, activityPayments, okey101Settings, okey101Matchmaking, durationPolicy,
    meetingPointService: meetingService)
{
    Context = new TestContext("meeting-owner", new ClaimsPrincipal(new ClaimsIdentity(
        [new Claim(ClaimTypes.NameIdentifier, meetingOwnerId.ToString())], "test"))),
    Clients = new TestCallerClients(hub.Proxy),
    Groups = hub.Groups
};
await meetingService.GetStateAsync(meetingLive);
meetingLive.Members["meeting-guest"] = new LiveMember("meeting-guest", "Guest", false, false, false, meetingGuestId,
    ExpiresAt: LiveRoom.Now() + 3_600_000, SeatIndex: 1);
presence.Track("meeting-guest", meetingLive.Id);
try
{
    await meetingOwnerHub.AnswerMeetingPointOwnership(true, 5);
    throw new Exception("outdated meeting point price was accepted");
}
catch (HubException exception) when (exception.Message.Contains("fiyatı değişti", StringComparison.Ordinal)) { }
Check(await wallet.GetBalanceAsync(meetingOwnerId) == 20,
    "an outdated ownership price is rejected before charging");
var meetingOwnerView = await meetingOwnerHub.AnswerMeetingPointOwnership(true, 20);
Check(meetingOwnerView.Owners["0"] == meetingOwnerId && await wallet.GetBalanceAsync(meetingOwnerId) == 0 &&
      meetingLive.Members["meeting-owner"].ExpiresAt is null &&
      meetingLive.Members["meeting-guest"].ExpiresAt is not null,
    "meeting point ownership costs twenty gold and removes only the owner's seat deadline");
await meetingOwnerHub.SetMedia(true, false);
using (var meetingAudio = JsonDocument.Parse("""{"description":{"sdp":"v=0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\na=sendonly\r\n"}}"""))
    await meetingOwnerHub.Signal("meeting-guest", meetingAudio.RootElement);
Check(meetingLive.Members["meeting-owner"].Mic && await wallet.GetBalanceAsync(meetingOwnerId) == 0 &&
      presence.ExpireDueMembers(meetingLive, LiveRoom.Now() + LiveRoom.VoiceDurationMilliseconds + 1).Count == 0,
    "an untimed meeting point owner can speak without a second voice charge and remains seated past the old deadline");
await meetingOwnerHub.LeaveSeat();
Check(meetingLive.Members["meeting-owner"].SeatIndex is null &&
      !(await meetingService.GetStateAsync(meetingLive)).Owners.ContainsKey("0"),
    "meeting point ownership ends when the owner leaves the table");
presence.Untrack("meeting-owner");
presence.Untrack("meeting-guest");
meetingLive.Members.Clear();
await socialFeatures.SetOperationTariffsAsync(originalOperationTariffs with { TimeExtension = 9, MemberTimeExtension = 2 });
var contributingFounder = Guid.NewGuid();
var timeContributor = Guid.NewGuid();
var contributingRoom = await rooms.CreateAsync(new CreateRoomRequest("Card room extension", "Founder",
    OwnerAccountId: contributingFounder, IsPublic: true), RoomCardKind.Unlimited);
await database.TryCreateAsync($"wallets/{timeContributor:N}", new FirebaseWalletRecord { Balance = 5 });
var founderHub = ManagedHub("card-contributor-founder", contributingFounder);
var contributorHub = ManagedHub("card-time-contributor", timeContributor);
await founderHub.JoinRoom(contributingRoom.JoinCode, "Founder");
await contributorHub.JoinRoom(contributingRoom.JoinCode, "Contributor");
var contributionLive = presence.ForRoom(contributingRoom.Id)!;
var originalRoomExpiry = contributionLive.CardRoomExpiresAt!.Value;
try
{
    await cardExtensions.ExtendForMemberAsync(contributingRoom.Id, timeContributor, Guid.NewGuid(), Guid.NewGuid(), 2);
    throw new Exception("card room extension accepted a non-founder target");
}
catch (InvalidOperationException)
{
    Check(await wallet.GetBalanceAsync(timeContributor) == 5,
        "a member cannot extend a different account's time as the card room deadline");
}
var rejectedContribution = Guid.NewGuid();
try
{
    await contributorHub.ExtendMemberTime("card-contributor-founder", 1, rejectedContribution);
    throw new Exception("card room extension accepted a stale price");
}
catch (HubException)
{
    Check(await wallet.GetBalanceAsync(timeContributor) == 5,
        "a stale member extension price does not debit a card room contributor");
}
var contributionId = Guid.NewGuid();
var contributionResult = await contributorHub.ExtendMemberTime("card-contributor-founder", 2, contributionId);
var retriedContribution = await contributorHub.ExtendMemberTime("card-contributor-founder", 2, contributionId);
Check(contributionResult.GetType().GetProperty("expiresAt")?.GetValue(contributionResult) is long contributionExpiry &&
      contributionExpiry == originalRoomExpiry + 500_000 &&
      retriedContribution.GetType().GetProperty("expiresAt")?.GetValue(retriedContribution) is long retriedExpiry &&
      retriedExpiry == contributionExpiry &&
      contributionLive.Members["card-contributor-founder"].ExpiresAt == contributionExpiry &&
      (await database.GetAsync<FirebaseRoomRecord>($"rooms/{contributingRoom.Id:N}"))?.CardRoomExpiresAt == contributionExpiry &&
      await wallet.GetBalanceAsync(timeContributor) == 3 &&
      (await wallet.GetTodayUsageAsync(timeContributor))?.TimeExtensions == 0,
    "members can extend a card room founder's deadline with the member tariff and an idempotent charge");
var unrelatedContributor = Guid.NewGuid();
await database.TryCreateAsync($"wallets/{unrelatedContributor:N}", new FirebaseWalletRecord { Balance = 5 });
try
{
    await cardExtensions.ExtendForMemberAsync(contributingRoom.Id, unrelatedContributor, contributingFounder, contributionId, 2);
    throw new Exception("another payer reused a completed card room extension id");
}
catch (GoldTransactionConflictException)
{
    Check(await wallet.GetBalanceAsync(unrelatedContributor) == 5,
        "card room extension operation ids cannot be replayed by another payer");
}
await socialFeatures.SetOperationTariffsAsync(originalOperationTariffs);
await socialFeatures.SetAsync(SocialFeatureSettings.Gold, originalGoldEnabled);
var sharedAdminRoom = await rooms.GetAdminControlRoomAsync(admin);
var unauthorizedControlRoomHub = ManagedHub("unauthorized-control-room", other);
try
{
    await unauthorizedControlRoomHub.JoinRoom(sharedAdminRoom.JoinCode, "Member");
    throw new Exception("non-admin joined the admin control room");
}
catch (HubException) { }
var sharedAdminRoomHub = ManagedHub("shared-admin-room", admin);
var sharedAdminRoomSnapshot = await sharedAdminRoomHub.JoinRoom(sharedAdminRoom.JoinCode, "Admin");
var sharedAdminLiveRoom = presence.ForConnection("shared-admin-room");
Check(sharedAdminRoomSnapshot.RoomId == sharedAdminRoom.Id && sharedAdminRoomSnapshot.IsAdminControlRoom &&
      sharedAdminLiveRoom is { IsAdminControlRoom: true, IsGroupRoom: true } &&
      sharedAdminLiveRoom.Members["shared-admin-room"].CanKick,
    "authorized administrators join the persistent shared room with normal group moderation features");
await sharedAdminRoomHub.LeaveRoom();
Check(sharedAdminLiveRoom is { IsClosed: false } &&
      (await rooms.GetAdminControlRoomAsync(admin)).Id == sharedAdminRoom.Id,
    "the shared admin room remains available when its last member leaves");
var publicRoomControlAdmin = Guid.NewGuid();
await SetAdminFixtureAsync(database, publicRoomControlAdmin, "public-rooms");
var delegatedControlHub = ManagedHub("delegated-control-room", publicRoomControlAdmin);
var delegatedControlSnapshot = await delegatedControlHub.JoinRoom(sharedAdminRoom.JoinCode, "Admin");
Check(delegatedControlSnapshot.RoomId == sharedAdminRoom.Id && delegatedControlSnapshot.IsAdminControlRoom &&
      presence.ForConnection("delegated-control-room")?.IsAdminControlRoom == true,
    "delegated admins with public-room permission can join the shared room");
var monitoringHub = ManagedHub("delegated-monitor", publicRoomControlAdmin);
var usageBeforeMonitoring = await usage.GetTodayUsageAsync(publicRoomControlAdmin);
var monitorSnapshot = await monitoringHub.JoinRoom(openMicRoom.JoinCode, "Admin", forceVisibleAdmin: true);
Check(!monitorSnapshot.IsAdminControlRoom &&
      presence.ForConnection("delegated-control-room")?.Id == sharedAdminRoom.Id &&
      presence.ForConnection("delegated-monitor")?.Id == openMicRoom.Id &&
      monitorSnapshot.Members.Single(member => member.ConnectionId == "delegated-monitor") is
          { IsAdminMonitor: true, IsHiddenFromListeners: false, ExpiresAt: null } &&
      (await usage.GetTodayUsageAsync(publicRoomControlAdmin)).PublicRoomJoins == usageBeforeMonitoring.PublicRoomJoins,
    "visible monitoring preserves the control room and does not charge or start voice time");
var reconnectedControlHub = ManagedHub("delegated-control-reconnected", publicRoomControlAdmin);
await reconnectedControlHub.JoinRoom(sharedAdminRoom.JoinCode, "Admin");
Check(presence.ForConnection("delegated-control-reconnected")?.Id == sharedAdminRoom.Id &&
      presence.ForConnection("delegated-monitor")?.Id == openMicRoom.Id,
    "rejoining the control room keeps the separate monitoring connection");
await monitoringHub.LeaveRoom();
Check(presence.ForConnection("delegated-control-reconnected")?.Id == sharedAdminRoom.Id,
    "stopping monitoring leaves the control room connected");
await reconnectedControlHub.LeaveRoom();
var primaryControlHub = ManagedHub("primary-control-room", admin);
var primaryMonitorHub = ManagedHub("primary-monitor", admin);
await primaryControlHub.JoinRoom(sharedAdminRoom.JoinCode, "Admin");
await primaryMonitorHub.JoinRoom(openMicRoom.JoinCode, "Admin", forceVisibleAdmin: true);
var primaryControlReconnect = ManagedHub("primary-control-reconnected", admin);
await primaryControlReconnect.JoinRoom(sharedAdminRoom.JoinCode, "Admin");
Check(presence.ForConnection("primary-monitor")?.Members["primary-monitor"].IsHiddenFromListeners == false,
    "reconnecting a primary admin's control room does not hide the visible monitor");
await primaryMonitorHub.LeaveRoom();
await primaryControlReconnect.LeaveRoom();
try
{
    await ManagedHub("unauthorized-monitor", other).JoinRoom(openMicRoom.JoinCode, "Member", forceVisibleAdmin: true);
    throw new Exception("non-admin started monitoring");
}
catch (HubException) { }
try
{
    await ManagedHub("invalid-monitor", publicRoomControlAdmin).JoinRoom(sharedAdminRoom.JoinCode, "Admin", forceVisibleAdmin: true);
    throw new Exception("admin control room was accepted as a monitoring target");
}
catch (HubException) { }
try
{
    await ManagedHub("private-monitor", admin).JoinRoom(privatePreviewRoom.JoinCode, "Admin", forceVisibleAdmin: true);
    throw new Exception("private room was accepted as a monitoring target");
}
catch (HubException) { }
var transitioningControl = ManagedHub("transitioning-control", publicRoomControlAdmin);
var transitioningMonitor = ManagedHub("transitioning-monitor", publicRoomControlAdmin);
var transitioningRoom = ManagedHub("transitioning-room", publicRoomControlAdmin);
await transitioningControl.JoinRoom(sharedAdminRoom.JoinCode, "Admin");
await transitioningMonitor.JoinRoom(openMicRoom.JoinCode, "Admin", forceVisibleAdmin: true);
await transitioningRoom.JoinRoom(created.JoinCode, "Admin");
Check(presence.ForConnection("transitioning-control") is null &&
      presence.ForConnection("transitioning-monitor") is null &&
      presence.ForConnection("transitioning-room")?.Id == created.Id,
    "normal room transitions still replace both control and monitor sessions");
await transitioningRoom.LeaveRoom();
var playlistQueueOwner = Guid.NewGuid();
var playlistQueueRoom = await rooms.CreateAsync(new CreateRoomRequest("Playlist test", "Owner", playlistQueueOwner, IsPublic: true));
Check(await rooms.SetYouTubeEnabledAsync(playlistQueueRoom.Id, playlistQueueOwner, true), "playlist test room enables YouTube");
var playlistQueueLive = presence.GetOrCreate(playlistQueueRoom.Id, true, true, playlistQueueOwner, false);
playlistQueueLive.Members["playlist-owner"] = new LiveMember("playlist-owner", "Owner", false, false, true, playlistQueueOwner, IsRoomOwner: true);
presence.Track("playlist-owner", playlistQueueRoom.Id);
var playlistHub = ManagedHub("playlist-owner", playlistQueueOwner);
var playlistId = Guid.NewGuid();
var playlistTrackId = Guid.NewGuid();
var playlistRace = await Task.WhenAll(
    playlistHub.AddPlaylistTrack("https://example.com/song", playlistId, playlistTrackId),
    playlistHub.AddPlaylistTrack("https://example.com/song", playlistId, playlistTrackId));
var otherPlaylistTrack = await playlistHub.AddPlaylistTrack("https://example.com/song", Guid.NewGuid(), Guid.NewGuid());
Check(playlistRace[0].Id == playlistRace[1].Id && otherPlaylistTrack.Id != playlistRace[0].Id &&
      (await rooms.GetQueueAsync(playlistQueueRoom.Id)).Count == 2,
    "repeated or concurrent playlist plays reuse tracks while different playlists remain separate");
await playlistHub.PlayItem(playlistRace[1].Id);
Check(playlistQueueLive.Playback.ItemId == playlistRace[0].Id, "replaying a playlist starts its existing first track");
presence.Untrack("playlist-owner");
playlistQueueLive.Members.Clear();
var cinemaOwner = Guid.NewGuid();
var cinemaRoomRecord = await rooms.CreateAsync(new CreateRoomRequest(
    "Cinema test", "Owner", OwnerAccountId: cinemaOwner, IsPublic: true, PublicSeatCount: 2));
Check(await rooms.SetYouTubeEnabledAsync(cinemaRoomRecord.Id, cinemaOwner, true), "cinema test room enables YouTube");
var cinemaRoom = presence.GetOrCreate(cinemaRoomRecord.Id, true, true, cinemaOwner, false, 2);
for (var index = 0; index < 21; index++)
{
    var id = $"cinema-{index}";
    var account = index == 0 ? cinemaOwner : Guid.NewGuid();
    cinemaRoom.Members[id] = new LiveMember(id, id, false, false, index == 0, account, IsRoomOwner: index == 0,
        SeatIndex: index == 0 ? 0 : null, CanUseCamera: index < 2);
    presence.Track(id, cinemaRoom.Id);
}
var cinemaOwnerHub = ManagedHub("cinema-0", cinemaOwner);
var cinemaGuestHub = ManagedHub("cinema-1", cinemaRoom.Members["cinema-1"].AccountId);
var cinemaListenerHub = ManagedHub("cinema-2", cinemaRoom.Members["cinema-2"].AccountId);
var cinemaUnseatedHub = ManagedHub("cinema-3", cinemaRoom.Members["cinema-3"].AccountId);
await socialFeatures.SetAsync(SocialFeatureSettings.RoomKaraokeMode, false);
try { await cinemaOwnerHub.SetKaraokeMode(true); throw new Exception("disabled karaoke mode was enabled"); }
catch (HubException exception) when (exception.Message.Contains("yönetici tarafından kapatıldı")) { }
await socialFeatures.SetAsync(SocialFeatureSettings.RoomKaraokeMode, true);
await socialFeatures.SetAsync(SocialFeatureSettings.RoomCinemaMode, false);
try { await cinemaOwnerHub.SetCinemaMode(true); throw new Exception("disabled cinema mode was enabled"); }
catch (HubException exception) when (exception.Message.Contains("yönetici tarafından kapatıldı")) { }
await socialFeatures.SetAsync(SocialFeatureSettings.RoomCinemaMode, true);
var permissionTrack = Guid.NewGuid();
cinemaRoom.Playback = new PlaybackState(permissionTrack, false, 60, LiveRoom.Now());
await cinemaOwnerHub.UpdatePlayback(new(permissionTrack, true, 60));
foreach (var target in new[] { 30d, 90d })
{
    try { await cinemaGuestHub.UpdatePlayback(new(permissionTrack, true, target)); throw new Exception("ordinary member sought playback"); }
    catch (HubException exception) when (exception.Message.Contains("kurucu ve moderatörler")) { }
}
try { await cinemaGuestHub.UpdatePlayback(new(permissionTrack, false, cinemaRoom.CurrentPosition())); throw new Exception("ordinary member paused public playback"); }
catch (HubException exception) when (exception.Message.Contains("yalnızca kurucu veya moderatör durdurabilir")) { }
Check(cinemaRoom.Playback is { Playing: true, Position: 60 },
    "ordinary room members cannot pause public playback or change its position");
cinemaRoom.Members["cinema-1"] = cinemaRoom.Members["cinema-1"] with { CanInvite = true };
await cinemaGuestHub.UpdatePlayback(new(permissionTrack, false, 25));
Check(!cinemaRoom.Playback.Playing && cinemaRoom.Playback.Position == 25,
    "an invite moderator can pause public playback and seek");
cinemaRoom.Members["cinema-1"] = cinemaRoom.Members["cinema-1"] with { CanInvite = false, CanKick = false };
try { await cinemaGuestHub.UpdatePlayback(new(permissionTrack, true, 25)); throw new Exception("ordinary member resumed public playback"); }
catch (HubException exception) when (exception.Message.Contains("yalnızca kurucu veya moderatör durdurabilir")) { }
cinemaRoom.Members["cinema-1"] = cinemaRoom.Members["cinema-1"] with { CanKick = true };
await cinemaGuestHub.UpdatePlayback(new(permissionTrack, true, 80));
cinemaRoom.Members["cinema-1"] = cinemaRoom.Members["cinema-1"] with { CanKick = false };
await cinemaOwnerHub.UpdatePlayback(new(permissionTrack, false, 15));
Check(cinemaRoom.Playback is { Playing: false, Position: 15 },
    "founder can pause public playback and seek in either direction");
try { await cinemaGuestHub.UpdatePlayback(new(permissionTrack, false, 90)); throw new Exception("revoked moderator sought playback"); }
catch (HubException exception) when (exception.Message.Contains("kurucu ve moderatörler")) { }
try { await cinemaGuestHub.SetCinemaMode(true); throw new Exception("guest changed cinema mode"); }
catch (HubException) { }
try { await cinemaGuestHub.SetKaraokeMode(true); throw new Exception("guest changed karaoke mode"); }
catch (HubException) { }
cinemaRoom.Members["cinema-1"] = cinemaRoom.Members["cinema-1"] with { CanInvite = true };
try { await cinemaGuestHub.SetCinemaMode(true); throw new Exception("invite-only moderator changed cinema mode"); }
catch (HubException) { }
try { await cinemaGuestHub.SetKaraokeMode(true); throw new Exception("invite-only moderator changed karaoke mode"); }
catch (HubException) { }
cinemaRoom.Members["cinema-1"] = cinemaRoom.Members["cinema-1"] with { CanInvite = false };
cinemaRoom.CinemaSeatCount = 0;
try { await cinemaOwnerHub.SetKaraokeMode(true); throw new Exception("karaoke entered without enough cinema seats"); }
catch (HubException) { }
Check(!cinemaRoom.KaraokeMode && !cinemaRoom.CinemaMode && cinemaRoom.Members["cinema-0"].SeatIndex == 0,
    "a failed karaoke seat transfer leaves the prior mode and seats intact");
cinemaRoom.CinemaSeatCount = 20;
await cinemaOwnerHub.SetKaraokeMode(true);
Check(cinemaRoom.CinemaMode && cinemaRoom.CinemaSeats["cinema-0"] == 0 &&
      cinemaRoom.Members["cinema-0"].SeatIndex is null,
    "entering karaoke transfers speakers to cinema seats");
cinemaRoom.Members["cinema-1"] = cinemaRoom.Members["cinema-1"] with { CanKick = true };
await cinemaGuestHub.SetCinemaMode(true);
await cinemaGuestHub.SetKaraokeMode(true);
await cinemaGuestHub.SetKaraokeSinger("cinema-1");
Check(cinemaRoom.KaraokeMode && cinemaRoom.KaraokeSingerConnectionId == "cinema-1",
    "kick-authorized moderators can manage cinema and karaoke");
await cinemaGuestHub.SetKaraokeSinger(null);
cinemaRoom.Members["cinema-1"] = cinemaRoom.Members["cinema-1"] with { CanKick = false };
try { await cinemaOwnerHub.SetKaraokeSinger("missing"); throw new Exception("missing singer accepted"); }
catch (HubException) { }
await cinemaOwnerHub.SetKaraokeSinger("cinema-1");
cinemaRoom.Members["cinema-1"] = cinemaRoom.Members["cinema-1"] with { CanInvite = true };
try { await cinemaGuestHub.SetKaraokeSinger("cinema-1"); throw new Exception("invite-only moderator changed karaoke singer"); }
catch (HubException) { }
cinemaRoom.Members["cinema-1"] = cinemaRoom.Members["cinema-1"] with { CanInvite = false };
var karaokeEvents = ((TestCallerClients)cinemaOwnerHub.Clients).GroupPayloads;
Check(karaokeEvents.Last(entry => entry.Method == "karaokeChanged").Args is [true, "cinema-1"],
    "karaoke broadcasts its mode and singer as two positional arguments");
await cinemaOwnerHub.SetMicrophoneLocked(true);
try { await cinemaGuestHub.SetMedia(true, false); throw new Exception("karaoke bypassed microphone lock"); }
catch (HubException) { }
await cinemaOwnerHub.SetMicrophoneLocked(false);
try { await cinemaGuestHub.SetMedia(true, false); throw new Exception("karaoke allowed an unseated microphone"); }
catch (HubException) { }
await cinemaGuestHub.SelectCinemaSeat(7);
await cinemaGuestHub.SetMedia(true, false);
using (var karaokeAudio = JsonDocument.Parse("""{"description":{"sdp":"v=0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\na=sendonly\r\n"}}"""))
    await cinemaGuestHub.Signal("cinema-0", karaokeAudio.RootElement);
Check(cinemaRoom.KaraokeMode && cinemaRoom.KaraokeSingerConnectionId == "cinema-1" &&
      cinemaRoom.Members["cinema-1"] is { Mic: true, SeatIndex: null, ExpiresAt: not null },
    "karaoke permits cinema-seat participants to speak and selects one existing singer");
var karaokeTempAccount = Guid.NewGuid();
cinemaRoom.Members["karaoke-departing"] = new LiveMember("karaoke-departing", "Singer", false, false, false, karaokeTempAccount);
presence.Track("karaoke-departing", cinemaRoom.Id);
await cinemaOwnerHub.SetKaraokeSinger("karaoke-departing");
await ManagedHub("karaoke-departing", karaokeTempAccount).OnDisconnectedAsync(null);
Check(cinemaRoom.KaraokeMode && cinemaRoom.KaraokeSingerConnectionId is null,
    "disconnecting the selected singer clears the selection");
foreach (var disableKaraoke in new[] { false, true })
{
    var raceOwner = Guid.NewGuid();
    var raceSinger = Guid.NewGuid();
    var raceRoom = presence.GetOrCreate(Guid.NewGuid(), false, true, raceOwner, true);
    raceRoom.CinemaMode = true;
    raceRoom.KaraokeMode = true;
    raceRoom.KaraokeSingerConnectionId = "race-departing";
    raceRoom.Members["race-owner"] = new LiveMember("race-owner", "Owner", false, false, true, raceOwner, IsRoomOwner: true);
    raceRoom.Members["race-departing"] = new LiveMember("race-departing", "Singer", false, false, false, raceSinger);
    raceRoom.Members["race-next"] = new LiveMember("race-next", "Next", false, false, false, Guid.NewGuid());
    presence.Track("race-owner", raceRoom.Id);
    presence.Track("race-departing", raceRoom.Id);
    var raceProxy = new BlockingKaraokeProxy();
    var raceOwnerHub = ManagedHub("race-owner", raceOwner);
    raceOwnerHub.Clients = new TestCallerClients(raceProxy);
    var raceDepartingHub = ManagedHub("race-departing", raceSinger);
    raceDepartingHub.Clients = new TestCallerClients(raceProxy);
    var disconnect = raceDepartingHub.OnDisconnectedAsync(null);
    await raceProxy.Entered.Task.WaitAsync(TimeSpan.FromSeconds(10));
    var competingChange = disableKaraoke
        ? raceOwnerHub.SetKaraokeMode(false)
        : raceOwnerHub.SetKaraokeSinger("race-next");
    Check(!competingChange.IsCompleted && raceRoom.KaraokeSingerConnectionId is null,
        "singer changes and karaoke shutdown wait for the departing singer's broadcast");
    raceProxy.Release.TrySetResult();
    await Task.WhenAll(disconnect, competingChange).WaitAsync(TimeSpan.FromSeconds(10));
    var changes = raceProxy.Events.Where(entry => entry.Method == "karaokeChanged").ToArray();
    Check(changes.Length == 2 && changes[0].Args is [true, null] &&
          (disableKaraoke ? changes[1].Args is [false, null] && !raceRoom.KaraokeMode :
              changes[1].Args is [true, "race-next"] && raceRoom.KaraokeSingerConnectionId == "race-next"),
        "a departure cannot overwrite a later singer selection or karaoke shutdown");
    presence.Untrack("race-owner");
    raceRoom.Members.Clear();
}
var inactiveSingerAccount = Guid.NewGuid();
var inactiveSingerRoom = presence.GetOrCreate(Guid.NewGuid(), false, true, Guid.NewGuid(), true);
inactiveSingerRoom.KaraokeSingerConnectionId = "inactive-singer";
inactiveSingerRoom.Members["inactive-singer"] = new LiveMember(
    "inactive-singer", "Singer", false, false, false, inactiveSingerAccount);
presence.Track("inactive-singer", inactiveSingerRoom.Id);
var inactiveSingerHub = ManagedHub("inactive-singer", inactiveSingerAccount);
await inactiveSingerHub.OnDisconnectedAsync(null);
Check(inactiveSingerRoom.KaraokeSingerConnectionId is null &&
      !((TestCallerClients)inactiveSingerHub.Clients).GroupEvents.Any(entry => entry.Method == "karaokeChanged"),
    "clearing an inactive karaoke singer never re-enables karaoke on clients");
foreach (var disableKaraoke in new[] { false, true })
{
    var isolatedDatabase = new FirebaseRealtimeDatabase(new HttpClient(new FakeFirebase()),
        GoogleCredential.FromAccessToken("test"), config);
    var raceOwner = Guid.NewGuid();
    var raceSinger = Guid.NewGuid();
    var raceNext = Guid.NewGuid();
    await isolatedDatabase.PatchRootAsync(new Dictionary<string, object?>
    {
        [MeetingPoint.AccessPath(raceOwner)] = true,
        [MeetingPoint.AccessPath(raceNext)] = true
    });
    var racePresence = new RoomPresence();
    var raceRoom = racePresence.GetOrCreate(MeetingPoint.RoomId, true, true, raceOwner, false);
    raceRoom.CinemaMode = true;
    raceRoom.KaraokeMode = true;
    raceRoom.KaraokeSingerConnectionId = "meeting-race-singer";
    raceRoom.Members["meeting-race-owner"] = new LiveMember("meeting-race-owner", "Owner", false, false, true, raceOwner, IsRoomOwner: true);
    raceRoom.Members["meeting-race-singer"] = new LiveMember("meeting-race-singer", "Singer", false, false, false, raceSinger);
    raceRoom.Members["meeting-race-next"] = new LiveMember("meeting-race-next", "Next", false, false, false, raceNext);
    racePresence.Track("meeting-race-owner", raceRoom.Id);
    racePresence.Track("meeting-race-singer", raceRoom.Id);
    var raceProxy = new BlockingKaraokeProxy();
    var raceContext = new ProxyRoomHubContext(raceProxy);
    var raceController = new AdminMeetingPointController(isolatedDatabase, moderation, racePresence, raceContext);
    As(raceController, admin);
    var raceOwnerHub = new RoomHub(rooms, racePresence, usage, wallet, moderation, games, tabooCards, avatars,
        privateCalls, socialFeatures, activityPayments, okey101Settings, okey101Matchmaking, durationPolicy)
    {
        Context = new TestContext("meeting-race-owner"),
        Clients = new TestCallerClients(raceProxy),
        Groups = raceContext.Groups
    };
    var removal = raceController.SetAllUsersAccess(new(false), default);
    await raceProxy.Entered.Task.WaitAsync(TimeSpan.FromSeconds(10));
    var competingChange = disableKaraoke
        ? raceOwnerHub.SetKaraokeMode(false)
        : raceOwnerHub.SetKaraokeSinger("meeting-race-next");
    Check(!competingChange.IsCompleted, "meeting point removal serializes the singer broadcast with mode and singer changes");
    raceProxy.Release.TrySetResult();
    await Task.WhenAll(removal, competingChange).WaitAsync(TimeSpan.FromSeconds(10));
    var changes = raceProxy.Events.Where(entry => entry.Method == "karaokeChanged").ToArray();
    Check(changes.Length == 2 && changes[0].Args is [true, null] &&
          (disableKaraoke ? changes[1].Args is [false, null] && !raceRoom.KaraokeMode :
              changes[1].Args is [true, "meeting-race-next"] && raceRoom.KaraokeSingerConnectionId == "meeting-race-next"),
        "meeting point removal cannot publish a stale karaoke state");
}
await cinemaOwnerHub.SetCinemaMode(true);
Check(!cinemaRoom.KaraokeMode && cinemaRoom.KaraokeSingerConnectionId is null &&
      cinemaRoom.CinemaSeats["cinema-1"] == 7 && cinemaRoom.Members["cinema-1"].Mic,
    "entering cinema clears karaoke without moving or muting occupants");
await cinemaOwnerHub.SetKaraokeMode(true);
Check(cinemaRoom.KaraokeMode && cinemaRoom.CinemaSeats["cinema-1"] == 7 && cinemaRoom.Members["cinema-1"].Mic,
    "entering karaoke from cinema preserves occupants and their microphones");
await cinemaOwnerHub.SetKaraokeMode(false);
Check(!cinemaRoom.KaraokeMode && !cinemaRoom.CinemaMode && cinemaRoom.CinemaSeats.Count == 0 &&
      cinemaRoom.Members["cinema-1"] is { Mic: true, SeatIndex: not null },
    "leaving karaoke returns cinema occupants to voice seats");
await cinemaOwnerHub.SetCinemaMode(true);
Check(cinemaRoom.CinemaSeats["cinema-0"] == 0 && cinemaRoom.Members["cinema-0"].SeatIndex is null &&
      cinemaRoom.MicrophoneSeats == 2,
    "entering cinema mode moves the speaker to a cinema seat while retaining voice-seat capacity");
var pairCinemaOwner = Guid.NewGuid();
var pairCinemaGuest = Guid.NewGuid();
var pairCinemaRoom = presence.GetOrCreate(Guid.NewGuid(), false, true, pairCinemaOwner, true, 2, false);
pairCinemaRoom.Members["pair-cinema-owner"] = new LiveMember("pair-cinema-owner", "Pair owner", false, false, true,
    pairCinemaOwner, IsRoomOwner: true);
pairCinemaRoom.Members["pair-cinema-guest"] = new LiveMember("pair-cinema-guest", "Pair guest", false, false, false,
    pairCinemaGuest, CanKick: true);
pairCinemaRoom.Members["pair-cinema-admin"] = new LiveMember("pair-cinema-admin", "Admin", false, false, false,
    Guid.NewGuid(), IsHiddenFromListeners: true);
presence.Track("pair-cinema-owner", pairCinemaRoom.Id);
presence.Track("pair-cinema-guest", pairCinemaRoom.Id);
var pairCinemaHub = new RoomHub(rooms, presence, usage, wallet, moderation, games, tabooCards, avatars, privateCalls,
    socialFeatures, activityPayments, okey101Settings, okey101Matchmaking, durationPolicy, database: database)
{
    Context = new TestContext("pair-cinema-owner"),
    Clients = new TestCallerClients(hub.Proxy),
};
await pairCinemaHub.SetCinemaMode(true);
Check(pairCinemaRoom.CinemaSeats.Count == 2 &&
      pairCinemaRoom.CinemaSeats.Keys.ToHashSet(StringComparer.Ordinal).SetEquals(["pair-cinema-owner", "pair-cinema-guest"]) &&
      pairCinemaRoom.CinemaSeats.Values.Distinct().Count() == 2 &&
      pairCinemaRoom.Members.Values.All(member => member.SeatIndex is null),
    "entering one-to-one cinema mode seats both participants without exposing a hidden admin or changing voice state");
Check(!presence.IsGameFlagAvailable(pairCinemaRoom.Id, "cinema"),
    "two-person rooms never expose cinema flags");
presence.Track("pair-cinema-admin", pairCinemaRoom.Id);
var pairCinemaAdminHub = ManagedHub("pair-cinema-admin", pairCinemaRoom.Members["pair-cinema-admin"].AccountId);
try { await pairCinemaAdminHub.SelectCinemaSeat(0); throw new Exception("observer selected a pair cinema seat"); }
catch (HubException exception) when (exception.Message.Contains("oda katılımcılarına ayrılmıştır")) { }

var joiningCinemaOwner = Guid.NewGuid();
var joiningCinemaFriend = Guid.NewGuid();
await database.PatchRootAsync(new Dictionary<string, object?>
{
    [$"accounts/{joiningCinemaOwner:N}"] = new FirebaseAccountRecord(joiningCinemaOwner, "", "", "Cinema owner", "", 0),
    [$"accounts/{joiningCinemaFriend:N}"] = new FirebaseAccountRecord(joiningCinemaFriend, "", "", "Cinema friend", "", 0),
    [$"friendships/{joiningCinemaOwner:N}/{joiningCinemaFriend:N}"] = true,
    [$"friendships/{joiningCinemaFriend:N}/{joiningCinemaOwner:N}"] = true
});
var joiningCinemaRecord = await rooms.CreateAsync(new CreateRoomRequest("Pair cinema joins", "Owner",
    joiningCinemaOwner, IsOneToOne: true, InvitedFriendAccountId: joiningCinemaFriend));
Check(await rooms.AcceptInvitationAsync(joiningCinemaRecord.Id, joiningCinemaFriend) &&
      await rooms.SetYouTubeEnabledAsync(joiningCinemaRecord.Id, joiningCinemaOwner, true),
    "pair cinema room accepts its invitation and enables YouTube");
var joiningCinemaOwnerHub = PrivateLeaveHub("joining-cinema-owner", joiningCinemaOwner);
var joiningCinemaFriendHub = PrivateLeaveHub("joining-cinema-friend", joiningCinemaFriend);
await joiningCinemaOwnerHub.JoinRoom(joiningCinemaRecord.JoinCode, "Owner");
await joiningCinemaOwnerHub.SetKaraokeMode(true);
await joiningCinemaOwnerHub.SetKaraokeSinger("joining-cinema-owner");
var blockedJoinGroup = new BlockingRoomGroupManager(joiningCinemaFriendHub.Groups, $"room:{joiningCinemaRecord.Id}");
joiningCinemaFriendHub.Groups = blockedJoinGroup;
var joiningKaraoke = joiningCinemaFriendHub.JoinRoom(joiningCinemaRecord.JoinCode, "Friend");
await blockedJoinGroup.Entered.Task.WaitAsync(TimeSpan.FromSeconds(10));
var racingSingerChange = joiningCinemaOwnerHub.SetKaraokeSinger(null);
Check(!racingSingerChange.IsCompleted, "singer changes wait for a joining member's group registration and snapshot");
blockedJoinGroup.Release.TrySetResult();
var joiningKaraokeSnapshot = await joiningKaraoke;
await racingSingerChange;
joiningCinemaFriendHub.Groups = blockedJoinGroup.Inner;
Check(joiningKaraokeSnapshot.KaraokeMode && joiningKaraokeSnapshot.KaraokeSingerConnectionId == "joining-cinema-owner",
    "joining receives the current karaoke mode and singer in the snapshot");
await joiningCinemaOwnerHub.SetCinemaMode(true);
await joiningCinemaFriendHub.LeaveRoom();
var joiningCinemaSnapshot = await joiningCinemaFriendHub.JoinRoom(joiningCinemaRecord.JoinCode, "Friend");
Check(joiningCinemaSnapshot.CinemaSeats is { Count: 2 } &&
      joiningCinemaSnapshot.CinemaSeats.ContainsKey("joining-cinema-owner") &&
      joiningCinemaSnapshot.CinemaSeats.ContainsKey("joining-cinema-friend") &&
      ((TestCallerClients)joiningCinemaFriendHub.Clients).GroupEvents
          .Contains(($"room:{joiningCinemaRecord.Id}", "cinemaSeatsChanged")),
    "joining an active pair cinema seats the participant and broadcasts the updated seats");
await joiningCinemaFriendHub.LeaveRoom();
var rejoiningCinemaHub = PrivateLeaveHub("rejoining-cinema-friend", joiningCinemaFriend);
var rejoiningCinemaSnapshot = await rejoiningCinemaHub.JoinRoom(joiningCinemaRecord.JoinCode, "Friend");
Check(rejoiningCinemaSnapshot.CinemaSeats is { Count: 2 } &&
      rejoiningCinemaSnapshot.CinemaSeats.ContainsKey("rejoining-cinema-friend") &&
      !rejoiningCinemaSnapshot.CinemaSeats.ContainsKey("joining-cinema-friend"),
    "rejoining an active pair cinema restores the participant to an available seat");
var replacingCinemaHub = PrivateLeaveHub("replacing-cinema-friend", joiningCinemaFriend);
var replacingCinemaSnapshot = await replacingCinemaHub.JoinRoom(joiningCinemaRecord.JoinCode, "Friend");
Check(replacingCinemaSnapshot.CinemaSeats is { Count: 2 } &&
      replacingCinemaSnapshot.CinemaSeats.ContainsKey("replacing-cinema-friend") &&
      !replacingCinemaSnapshot.CinemaSeats.ContainsKey("rejoining-cinema-friend"),
    "replacing a pair connection moves its cinema seat to the new connection");
await replacingCinemaHub.SetCinemaMode(false);
Check(presence.ForRoom(joiningCinemaRecord.Id) is { CinemaMode: false, CinemaSeats.Count: 0 },
    "either pair manager can return to song mode and clear cinema seats");
await replacingCinemaHub.LeaveRoom();
await joiningCinemaOwnerHub.LeaveRoom();
foreach (var cardKind in new[] { RoomCardKind.Daily, RoomCardKind.Unlimited })
{
    var cinemaCardOwner = Guid.NewGuid();
    var cardRoom = presence.GetOrCreate(Guid.NewGuid(), true, true,
        cardKind == RoomCardKind.Daily ? null : cinemaCardOwner, false, 3, true);
    cardRoom.CardKind = cardKind;
    cardRoom.Members["card-cinema-owner"] = new LiveMember("card-cinema-owner", "Card owner", false, false, true,
        cinemaCardOwner, IsRoomOwner: true, SeatIndex: 0);
    var cardGuest = Guid.NewGuid();
    cardRoom.Members["card-cinema-guest"] = new LiveMember("card-cinema-guest", "Card guest", false, false, true,
        cardGuest, SeatIndex: 1, ExpiresAt: LiveRoom.Now() + 300_000);
    presence.Track("card-cinema-owner", cardRoom.Id);
    presence.Track("card-cinema-guest", cardRoom.Id);
    var cardHub = new RoomHub(rooms, presence, usage, wallet, moderation, games, tabooCards, avatars, privateCalls,
        socialFeatures, activityPayments, okey101Settings, okey101Matchmaking, durationPolicy, database: database)
    {
        Context = new TestContext("card-cinema-owner"),
        Clients = new TestCallerClients(hub.Proxy),
    };
    await cardHub.SetCinemaMode(true);
    Check(cardRoom.CinemaSeats.Count == 2 && cardRoom.MicrophoneSeats == 3 &&
          cardRoom.Members.Values.All(member => member.SeatIndex is null),
        $"{cardKind} card cinema seating moves every speaker and disables voice seats");
    try { await cardHub.TakeSeat(2); throw new Exception($"{cardKind} card allowed voice seating during cinema"); }
    catch (HubException) { }
    await cardHub.SetCinemaMode(false);
    Check(cardRoom.CinemaSeats.Count == 0 && cardRoom.MicrophoneSeats == 3 &&
          cardRoom.Members.Values.Count(member => member.SeatIndex is not null) == 2,
        $"{cardKind} card song mode restores voice seats and their previous capacity");
    presence.Untrack("card-cinema-owner");
    presence.Untrack("card-cinema-guest");
}
await cinemaGuestHub.SelectCinemaSeat(7);
Check(cinemaRoom.CinemaSeats["cinema-1"] == 7 && cinemaRoom.Members["cinema-1"] is { SeatIndex: null, ExpiresAt: not null } &&
      cinemaRoom.IsInVoice(cinemaRoom.Members["cinema-1"], LiveRoom.Now()),
    "cinema seating starts a timed voice session without occupying a microphone seat");
await cinemaListenerHub.SelectCinemaSeat(9);
await cinemaGuestHub.SetMedia(false, true);
using (var cinemaVideo = JsonDocument.Parse("""{"description":{"sdp":"v=0\r\nm=video 9 UDP/TLS/RTP/SAVPF 96\r\na=sendonly\r\n"}}"""))
    await cinemaGuestHub.Signal("cinema-0", cinemaVideo.RootElement);
Check(cinemaRoom.Members["cinema-1"].Cam, "a cinema-seat listener can open and signal a camera in a public room");
try { await cinemaUnseatedHub.SetMedia(false, true); throw new Exception("unseated listener opened a camera"); }
catch (HubException) { }
await cinemaGuestHub.SetMedia(false, false);
await cinemaGuestHub.SetMedia(true, false);
await cinemaOwnerHub.SetMedia(true, false);
Check(cinemaRoom.Members["cinema-1"] is { Mic: true, SeatIndex: null, ExpiresAt: not null } &&
      cinemaRoom.IsInVoice(cinemaRoom.Members["cinema-1"], LiveRoom.Now()),
    "cinema-seat microphone access starts a timed voice session without occupying a microphone seat");
try { await cinemaOwnerHub.SelectCinemaSeat(7); throw new Exception("occupied cinema seat selected"); }
catch (HubException) { }
try { await cinemaGuestHub.ShuffleCinemaSeats(); throw new Exception("guest shuffled cinema seats"); }
catch (HubException) { }
await cinemaOwnerHub.ShuffleCinemaSeats();
Check(cinemaRoom.CinemaSeats.Count == 3 &&
      cinemaRoom.CinemaSeats.Keys.ToHashSet(StringComparer.Ordinal).SetEquals(new[] { "cinema-0", "cinema-1", "cinema-2" }) &&
      cinemaRoom.CinemaSeats.Values.Distinct().Count() == 3 &&
      cinemaRoom.CinemaSeats.Values.All(seat => seat is >= 0 and < 20) &&
      cinemaRoom.CinemaSeats["cinema-2"] == 9 &&
      cinemaRoom.Members["cinema-0"].SeatIndex is null,
    "founder shuffles only speakers and preserves listeners' manually selected seats");
Check(cinemaRoom.CinemaSeatCount == 20, "cinema mode starts with twenty seats");
try { await cinemaGuestHub.RemoveCinemaSeat(19); throw new Exception("guest closed a cinema seat"); }
catch (HubException) { }
try { await cinemaOwnerHub.RemoveCinemaSeat(cinemaRoom.CinemaSeats["cinema-0"]); throw new Exception("founder seat was closed"); }
catch (HubException) { }
var emptyCinemaSeat = Enumerable.Range(0, cinemaRoom.CinemaSeatCount).Last(seat => !cinemaRoom.CinemaSeats.ContainsValue(seat));
await cinemaOwnerHub.RemoveCinemaSeat(emptyCinemaSeat);
Check(cinemaRoom.CinemaSeatCount == 19, "room owner can close an empty cinema seat");
await cinemaOwnerHub.AddCinemaSeat();
Check(cinemaRoom.CinemaSeatCount == 20, "room owner can reopen a cinema seat");
cinemaRoom.Members["cinema-3"] = cinemaRoom.Members["cinema-3"] with { CanInvite = true };
emptyCinemaSeat = Enumerable.Range(0, cinemaRoom.CinemaSeatCount).Last(seat => !cinemaRoom.CinemaSeats.ContainsValue(seat));
await cinemaUnseatedHub.RemoveCinemaSeat(emptyCinemaSeat);
Check(cinemaRoom.CinemaSeatCount == 19, "moderator can close a cinema seat");
await cinemaUnseatedHub.AddCinemaSeat();
Check(cinemaRoom.CinemaSeatCount == 20, "moderator can reopen a cinema seat");
try { await cinemaGuestHub.SetMicrophoneLocked(true); throw new Exception("guest changed microphone lock"); }
catch (HubException) { }
await cinemaOwnerHub.SetMicrophoneLocked(true);
Check(cinemaRoom.MicrophoneLocked && cinemaRoom.Members["cinema-0"].Mic && !cinemaRoom.Members["cinema-1"].Mic,
    "microphone lock leaves the founder's microphone active and closes other microphones");
try { await cinemaGuestHub.SetMedia(true, false); throw new Exception("microphone lock allowed a microphone"); }
catch (HubException) { }
var cinemaGuestAccount = cinemaRoom.Members["cinema-1"].AccountId!.Value;
await cinemaOwnerHub.SetMicrophonePermission(cinemaGuestAccount, true);
await cinemaGuestHub.SetMedia(true, false);
Check(cinemaRoom.Members["cinema-1"] is { Mic: true, CanUseMicrophone: true },
    "the founder can grant an individual microphone exception while the lock is active");
using (var allowedLockedAudio = JsonDocument.Parse("""{"description":{"sdp":"v=0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\na=sendonly\r\n"}}"""))
    await cinemaGuestHub.Signal("cinema-0", allowedLockedAudio.RootElement);
await cinemaOwnerHub.SetMicrophoneLocked(false);
await cinemaGuestHub.SetMedia(false, false);
await cinemaOwnerHub.SetMicrophoneLocked(true);
Check(!cinemaRoom.Members["cinema-1"].Mic && !cinemaRoom.Members["cinema-1"].CanUseMicrophone,
    "relocking closes granted microphones and clears individual exceptions");
try { await cinemaGuestHub.SetMedia(true, false); throw new Exception("relocking retained a microphone exception"); }
catch (HubException) { }
await cinemaOwnerHub.SetMicrophonePermission(cinemaGuestAccount, true);
await cinemaGuestHub.SetMedia(true, false);
await cinemaGuestHub.SetMedia(false, false);
await cinemaGuestHub.SetMedia(false, true);
using (var lockedCinemaVideo = JsonDocument.Parse("""{"description":{"sdp":"v=0\r\nm=video 9 UDP/TLS/RTP/SAVPF 96\r\na=sendonly\r\n"}}"""))
    await cinemaGuestHub.Signal("cinema-0", lockedCinemaVideo.RootElement);
await cinemaGuestHub.SetMedia(false, false);
await cinemaOwnerHub.SetMicrophoneLocked(false);
Check(!cinemaRoom.MicrophoneLocked && !cinemaRoom.Members["cinema-1"].Mic,
    "unlocking microphones permits later use without automatically reopening them");
await cinemaGuestHub.SetMedia(true, true);
await cinemaOwnerHub.SetMedia(false, true);
try { await cinemaGuestHub.SetCameraLocked(true); throw new Exception("guest changed camera lock"); }
catch (HubException) { }
await cinemaOwnerHub.SetCameraLocked(true);
Check(cinemaRoom.CameraLocked && cinemaRoom.Members["cinema-0"].Cam &&
      !cinemaRoom.Members["cinema-1"].Cam && cinemaRoom.Members["cinema-1"].Mic,
    "camera lock leaves the founder's camera active while closing other cameras without changing microphones");
await cinemaOwnerHub.SetMedia(false, true);
using (var allowedFounderVideo = JsonDocument.Parse("""{"description":{"sdp":"v=0\r\nm=video 9 UDP/TLS/RTP/SAVPF 96\r\na=sendonly\r\n"}}"""))
    await cinemaOwnerHub.Signal("cinema-1", allowedFounderVideo.RootElement);
try { await cinemaGuestHub.SetMedia(false, true); throw new Exception("cinema camera lock allowed a camera"); }
catch (HubException) { }
using (var blockedCinemaVideo = JsonDocument.Parse("""{"description":{"sdp":"v=0\r\nm=video 9 UDP/TLS/RTP/SAVPF 96\r\na=sendonly\r\n"}}"""))
{
    try { await cinemaGuestHub.Signal("cinema-0", blockedCinemaVideo.RootElement); throw new Exception("camera lock allowed video signaling"); }
    catch (HubException) { }
}
await cinemaOwnerHub.SetCameraLocked(false);
Check(!cinemaRoom.CameraLocked && !cinemaRoom.Members["cinema-1"].Cam && cinemaRoom.Members["cinema-1"].Mic,
    "unlocking cameras permits later use without reopening them or muting microphones");
await cinemaGuestHub.SetMedia(true, true);
await cinemaGuestHub.SetMedia(false, false);
var cinemaGuestBeforeListener = cinemaRoom.CinemaSeats["cinema-1"] < cinemaRoom.CinemaSeats["cinema-2"];
await cinemaOwnerHub.SetYouTubeEnabled(false);
Check(!cinemaRoom.CanUseYouTube && !cinemaRoom.CinemaMode && cinemaRoom.CinemaSeats.Count == 0 && cinemaRoom.MicrophoneSeats == 3 &&
      cinemaRoom.Members["cinema-0"].SeatIndex == 0 && cinemaRoom.Members["cinema-1"].SeatIndex == (cinemaGuestBeforeListener ? 1 : 2) &&
      cinemaRoom.Members["cinema-2"].SeatIndex == (cinemaGuestBeforeListener ? 2 : 1),
    "disabling YouTube exits cinema mode, moves cinema occupants into voice seats, and sizes capacity to occupied seats");
await cinemaGuestHub.SetMedia(true, false);
Check(cinemaRoom.Members["cinema-1"].Mic, "a cinema occupant can speak after moving to a voice seat");
await cinemaGuestHub.SetMedia(false, false);
try { await cinemaUnseatedHub.SetMedia(true, false); throw new Exception("unseated listener opened a microphone outside cinema mode"); }
catch (HubException) { }
try { await cinemaUnseatedHub.SetMedia(false, true); throw new Exception("unseated listener opened a camera outside cinema mode"); }
catch (HubException) { }
await cinemaOwnerHub.SetYouTubeEnabled(true);
await cinemaOwnerHub.SetKaraokeMode(true);
await cinemaOwnerHub.SetKaraokeSinger("cinema-3");
await cinemaUnseatedHub.SelectCinemaSeat(19);
await cinemaUnseatedHub.SetMedia(true, false);
await cinemaOwnerHub.SetYouTubeEnabled(false);
Check(!cinemaRoom.KaraokeMode && cinemaRoom.KaraokeSingerConnectionId is null &&
      cinemaRoom.Members["cinema-3"] is { Mic: true, SeatIndex: not null },
    "disabling YouTube clears karaoke and returns cinema occupants to voice seats");
try { await cinemaOwnerHub.SetKaraokeMode(true); throw new Exception("karaoke allowed with YouTube off"); }
catch (HubException) { }
await cinemaOwnerHub.SetYouTubeEnabled(true);
await cinemaOwnerHub.SetKaraokeMode(true);
await cinemaOwnerHub.SetKaraokeSinger("cinema-3");
await cinemaUnseatedHub.SetMedia(true, false);
await cinemaOwnerHub.SetActiveGame("backgammon");
Check(!cinemaRoom.KaraokeMode && cinemaRoom.KaraokeSingerConnectionId is null &&
      !cinemaRoom.CanUseYouTube && cinemaRoom.Members["cinema-3"].SeatIndex is not null,
    "replacing YouTube with a game clears karaoke and restores voice seats");
await cinemaOwnerHub.SetYouTubeEnabled(true);
await cinemaOwnerHub.SetCinemaMode(true);
await cinemaOwnerHub.SetActiveGame("backgammon");
Check(!cinemaRoom.CinemaMode && cinemaRoom.CinemaSeats.Count == 0 &&
      cinemaRoom.Members["cinema-0"].SeatIndex is not null,
    "replacing cinema with a game returns occupants to voice seats");
cinemaRoom.CanUseYouTube = false;
try { await cinemaOwnerHub.ShuffleCinemaSeats(); throw new Exception("cinema shuffle allowed with YouTube off"); }
catch (HubException) { }
for (var index = 0; index < 21; index++) presence.Untrack($"cinema-{index}");
cinemaRoom.Members.Clear();
cinemaRoom.CinemaSeats.Clear();
var privateMediaOwner = Guid.NewGuid();
var privateMediaGuest = Guid.NewGuid();
var privateMediaRoom = presence.GetOrCreate(Guid.NewGuid(), false, false, privateMediaOwner, true);
privateMediaRoom.Members["media-owner"] = new LiveMember("media-owner", "Owner", false, false, true, privateMediaOwner,
    IsRoomOwner: true, CanUseCamera: true);
privateMediaRoom.Members["media-guest"] = new LiveMember("media-guest", "Guest", false, false, false, privateMediaGuest,
    CanUseCamera: true);
presence.Track("media-owner", privateMediaRoom.Id);
presence.Track("media-guest", privateMediaRoom.Id);
var privateMediaOwnerHub = ManagedHub("media-owner", privateMediaOwner);
var privateMediaGuestHub = ManagedHub("media-guest", privateMediaGuest);
await privateMediaGuestHub.SetMedia(true, true);
await privateMediaOwnerHub.SetMicrophoneLocked(true);
Check(privateMediaRoom.MicrophoneLocked && !privateMediaRoom.Members["media-guest"].Mic &&
      privateMediaRoom.Members["media-guest"].Cam,
    "microphone lock is available outside YouTube and cinema mode");
try { await privateMediaGuestHub.SetMedia(true, false); throw new Exception("room microphone lock allowed a microphone"); }
catch (HubException) { }
using (var blockedRoomAudio = JsonDocument.Parse("""{"description":{"sdp":"v=0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\na=sendonly\r\n"}}"""))
{
    try { await privateMediaGuestHub.Signal("media-owner", blockedRoomAudio.RootElement); throw new Exception("room microphone lock allowed audio signaling"); }
    catch (HubException) { }
}
await privateMediaOwnerHub.SetMicrophoneLocked(false);
await privateMediaGuestHub.SetMedia(false, true);
await privateMediaOwnerHub.SetCameraLocked(true);
Check(privateMediaRoom.CameraLocked && !privateMediaRoom.Members["media-guest"].Cam,
    "camera lock is available outside YouTube and cinema mode");
try { await privateMediaGuestHub.SetMedia(false, true); throw new Exception("room camera lock allowed a camera"); }
catch (HubException) { }
using (var blockedRoomVideo = JsonDocument.Parse("""{"description":{"sdp":"v=0\r\nm=video 9 UDP/TLS/RTP/SAVPF 96\r\na=sendonly\r\n"}}"""))
{
    try { await privateMediaGuestHub.Signal("media-owner", blockedRoomVideo.RootElement); throw new Exception("room camera lock allowed video signaling"); }
    catch (HubException) { }
}
await privateMediaOwnerHub.SetCameraLocked(false);
Check(!privateMediaRoom.Members["media-guest"].Cam,
    "unlocking a room camera lock does not automatically reopen cameras");
presence.Untrack("media-owner");
presence.Untrack("media-guest");
privateMediaRoom.Members.Clear();
var expiringCinemaRoom = presence.GetOrCreate(Guid.NewGuid(), true, true, null, false);
expiringCinemaRoom.CinemaMode = true;
var expiringCinemaAccount = Guid.NewGuid();
expiringCinemaRoom.Members["expired-cinema-member"] = new LiveMember(
    "expired-cinema-member", "Expired", true, false, false, expiringCinemaAccount, ExpiresAt: LiveRoom.Now() - 1);
expiringCinemaRoom.CinemaSeats["expired-cinema-member"] = 2;
presence.Track("expired-cinema-member", expiringCinemaRoom.Id);
var expiredCinemaHub = ManagedHub("expired-cinema-member", expiringCinemaAccount);
var expiredCinemaMembers = presence.ExpireDueMembers(expiringCinemaRoom, LiveRoom.Now());
Check(expiredCinemaMembers.Count == 1 && !expiringCinemaRoom.CinemaSeats.ContainsKey("expired-cinema-member") &&
      expiringCinemaRoom.Members["expired-cinema-member"] is { Mic: false, ExpiresAt: null, SeatIndex: null },
    "expired cinema voice time removes the member from the cinema seat and returns them to listening");
await expiredCinemaHub.SelectCinemaSeat(2);
Check(expiringCinemaRoom.CinemaSeats["expired-cinema-member"] == 2,
    "a listener can click an empty cinema seat to return after their voice time expires");
presence.Untrack("expired-cinema-member");
expiringCinemaRoom.Members.Clear();
expiringCinemaRoom.CinemaSeats.Clear();
var seatRace = presence.GetOrCreate(Guid.NewGuid(), true, false, null, false, 2);
var raceAccountA = Guid.NewGuid();
var raceAccountB = Guid.NewGuid();
seatRace.Members["seat-race-occupied"] = new LiveMember("seat-race-occupied", "Occupied", false, false, false, SeatIndex: 0);
seatRace.Members["seat-race-a"] = new LiveMember("seat-race-a", "A", false, false, false, raceAccountA);
seatRace.Members["seat-race-b"] = new LiveMember("seat-race-b", "B", false, false, false, raceAccountB);
presence.Track("seat-race-a", seatRace.Id);
presence.Track("seat-race-b", seatRace.Id);
async Task<bool> TryTakeLastSeat(RoomHub client)
{
    try { await client.TakeSeat(1); return true; }
    catch (HubException exception) when (exception.Message == "Boş koltuk bulunmuyor.") { return false; }
}
var seatRaceResults = await Task.WhenAll(TryTakeLastSeat(ManagedHub("seat-race-a", raceAccountA)),
    TryTakeLastSeat(ManagedHub("seat-race-b", raceAccountB)));
Check(seatRaceResults.Count(result => result) == 1 &&
      seatRace.Members.Values.Count(member => member.SeatIndex == 1) == 1 &&
      (await usage.GetTodayUsageAsync(raceAccountA)).PublicRoomJoins +
      (await usage.GetTodayUsageAsync(raceAccountB)).PublicRoomJoins == 1,
    "simultaneous requests for the last seat assign and charge only one participant");
presence.Untrack("seat-race-a");
presence.Untrack("seat-race-b");
seatRace.Members.Clear();
var gapRoom = presence.GetOrCreate(Guid.NewGuid(), true, false, null, false, 10);
var gapAccount = Guid.NewGuid();
gapRoom.Members["gap-first"] = new LiveMember("gap-first", "First", false, false, false, SeatIndex: 0);
gapRoom.Members["gap-last"] = new LiveMember("gap-last", "Last", false, false, false, SeatIndex: 9);
gapRoom.Members["gap-new"] = new LiveMember("gap-new", "New", false, false, false, gapAccount);
presence.Track("gap-new", gapRoom.Id);
await ManagedHub("gap-new", gapAccount).TakeSeat(8);
Check(gapRoom.Members["gap-new"].SeatIndex == 1 && gapRoom.Members["gap-last"].SeatIndex == 9,
    "the first gap is filled without moving existing participants");
presence.Untrack("gap-new");
gapRoom.Members.Clear();
try { await ManagedHub("managed-anonymous", null).JoinRoom(managedRoom.JoinCode, "Anonymous"); throw new Exception("anonymous joined owned room"); }
catch (HubException) { Console.WriteLine("PASS owned public rooms require membership"); }
Check(await rooms.JoinAsync(managedRoom.JoinCode, new JoinRoomRequest("Anonymous")) is null,
    "REST join also requires a profile for owned public rooms");

var controlOwner = Guid.NewGuid();
var controlModerator = Guid.NewGuid();
var controlOtherModerator = Guid.NewGuid();
var controlMember = Guid.NewGuid();
var controlRoom = await rooms.CreateAsync(new CreateRoomRequest("Controls", "Owner", IsPublic: true, OwnerAccountId: controlOwner));
var controlOwnerHub = ManagedHub("control-owner", controlOwner);
var controlModHub = ManagedHub("control-moderator", controlModerator);
var controlOtherModHub = ManagedHub("control-other-moderator", controlOtherModerator);
var controlMemberHub = ManagedHub("control-member", controlMember);
await controlOwnerHub.JoinRoom(controlRoom.JoinCode, "Owner");
await controlModHub.JoinRoom(controlRoom.JoinCode, "Moderator");
await controlOtherModHub.JoinRoom(controlRoom.JoinCode, "Other moderator");
await controlMemberHub.JoinRoom(controlRoom.JoinCode, "Member");
CreationAs(controlOwner);
Check(await creationController.SetPermissions(controlRoom.Id, new(controlModerator, true, true)) is NoContentResult &&
      await creationController.SetPermissions(controlRoom.Id, new(controlOtherModerator, true, true)) is NoContentResult,
    "founder grants moderation to present participants and updates live roles");
var controlLive = presence.ForRoom(controlRoom.Id)!;
Check(await socialFeatures.GetRoomPollSettingsAsync() == new RoomPollSettings(), "poll defaults are enabled for thirty seconds");
controlLive.OwnerAccountId = null;
try { await controlOwnerHub.CreateRoomPoll("Question", ["Yes", "No"]); throw new Exception("ownerless room created poll"); }
catch (HubException) { }
controlLive.OwnerAccountId = controlOwner;
try { await controlMemberHub.CreateRoomPoll("Question", ["Yes", "No"]); throw new Exception("member created poll"); }
catch (HubException) { }
try { await controlOwnerHub.CreateRoomPoll("Question", ["Same", "same"]); throw new Exception("duplicate options accepted"); }
catch (HubException) { }
await controlModHub.CreateRoomPoll("Question", ["Yes", "No"]);
var activePoll = controlOwnerHub.GetRoomPoll().Poll!;
Check(activePoll.Counts.SequenceEqual([0, 0]), "moderators can create a poll with empty counts");
try { await controlOwnerHub.CreateRoomPoll("Another", ["Yes", "No"]); throw new Exception("second active poll accepted"); }
catch (HubException) { }
await controlMemberHub.VoteRoomPoll(activePoll.Id, 0);
await controlMemberHub.VoteRoomPoll(activePoll.Id, 1);
await controlOwnerHub.VoteRoomPoll(activePoll.Id, 0);
var memberPoll = controlMemberHub.GetRoomPoll();
Check(memberPoll.MyVote == 1 && memberPoll.Poll!.Counts.SequenceEqual([1, 1]) &&
      controlModHub.GetRoomPoll().MyVote is null, "one vote per account is replaceable and personal choice is private");
var pollMessage = hub.Proxy.Arguments.Last(item => item.Method == "roomPollChanged").Args.Single();
Check(pollMessage is RoomPollView && !JsonSerializer.Serialize(pollMessage).Contains(controlMember.ToString()),
    "broadcast poll contains totals but no voter identities");
try { await controlMemberHub.VoteRoomPoll(activePoll.Id, 2); throw new Exception("invalid option accepted"); }
catch (HubException) { }
As(socialController, other);
Check(await socialController.SetRoomPoll(new(false, 30), default) is ForbidResult, "non-admin cannot disable polls");
As(socialController, admin);
Check(await socialController.SetRoomPoll(new(false, 30), default) is OkObjectResult &&
      controlOwnerHub.GetRoomPoll().Poll is null, "disabling polls closes and removes the active poll immediately");
try { await controlMemberHub.VoteRoomPoll(activePoll.Id, 0); throw new Exception("disabled poll accepted vote"); }
catch (HubException) { }
Check(await socialController.SetRoomPoll(new(true, 4), default) is BadRequestObjectResult, "invalid poll duration rejected");
Check(await socialController.SetRoomPoll(new(true, 30), default) is OkObjectResult, "polls can be re-enabled");
async Task<bool> TryCreatePoll(RoomHub participant)
{
    try { await participant.CreateRoomPoll("Next", ["One", "Two"]); return true; }
    catch (HubException) { return false; }
}
Check((await Task.WhenAll(TryCreatePoll(controlOwnerHub), TryCreatePoll(controlModHub))).Count(created => created) == 1,
    "concurrent creators cannot start two polls");
lock (controlLive.Sync) controlLive.Poll!.Close(LiveRoom.Now());
try { await controlOwnerHub.CreateRoomPoll("Too early", ["One", "Two"]); throw new Exception("poll replaced during close grace period"); }
catch (HubException) { }
try { await controlMemberHub.VoteRoomPoll(controlLive.Poll!.Id, 0); throw new Exception("expired poll accepted vote"); }
catch (HubException) { }
try { await controlMemberHub.CloseRoomPoll(controlLive.Poll!.Id); throw new Exception("ordinary member closed poll"); }
catch (HubException) { }
var endedPollId = controlLive.Poll!.Id;
await controlModHub.CloseRoomPoll(endedPollId);
Check(controlOwnerHub.GetRoomPoll().Poll is null &&
      hub.Proxy.Arguments.Last(item => item.Method == "roomPollChanged").Args.Single() is null,
    "moderators can close an ended poll and all room members receive its removal");
await controlOwnerHub.CreateRoomPoll("Auto close", ["One", "Two"]);
lock (controlLive.Sync) controlLive.Poll!.Close(LiveRoom.Now() - 15_001);
var pollLifecycle = new RoomLifecycleService(presence, adminRoomServices.GetRequiredService<IServiceScopeFactory>(),
    hub, NullLogger<RoomLifecycleService>.Instance, durationPolicy, okey101Matchmaking);
await pollLifecycle.ProcessExpiredPollsAsync(default);
Check(controlOwnerHub.GetRoomPoll().Poll is null &&
      hub.Proxy.Arguments.Last(item => item.Method == "roomPollChanged").Args.Single() is null,
    "polls not manually closed are removed fifteen seconds after ending");
async Task<ScreenShareState?> TryStartScreen(RoomHub participant)
{
    try { return await participant.StartScreenShare(); }
    catch (HubException) { return null; }
}
try { await controlMemberHub.StartScreenShare(); throw new Exception("member started screen sharing"); }
catch (HubException) { }
Check(controlLive.ScreenShare is null, "ordinary members cannot start screen sharing");
var simultaneousScreens = await Task.WhenAll(TryStartScreen(controlModHub), TryStartScreen(controlOwnerHub));
Check(simultaneousScreens.Count(share => share is not null) == 1,
    "simultaneous screen share attempts admit only one presenter");
await controlOwnerHub.StopScreenShare(simultaneousScreens.Single(share => share is not null)!.ShareId);
var screenShare = await controlModHub.StartScreenShare();
Check(controlLive.ScreenShare == screenShare && screenShare.ConnectionId == "control-moderator",
    "a moderator can start a private-room screen share");
try { await controlOwnerHub.StartScreenShare(); throw new Exception("second screen share accepted"); }
catch (HubException) { }
try { await controlOtherModHub.StopScreenShare(Guid.NewGuid()); throw new Exception("stale screen share stopped"); }
catch (HubException) { }
var screenViewerId = Guid.NewGuid();
var screenViewerHub = ManagedHub("control-screen-viewer", screenViewerId);
var screenViewerSnapshot = await screenViewerHub.JoinRoom(controlRoom.JoinCode, "Viewer");
Check(screenViewerSnapshot.ScreenShare == screenShare, "a late participant sees the active screen share");
using (var ready = JsonDocument.Parse("""{"ready":true}"""))
{
    await screenViewerHub.ScreenSignal("control-moderator", screenShare.ShareId, ready.RootElement);
    Check(((TestCallerClients)screenViewerHub.Clients).ClientEvents.Any(item =>
        item.Connection == "control-moderator" && item.Method == "screenSignal"),
        "screen signaling is routed to the active presenter");
    try { await screenViewerHub.ScreenSignal("control-owner", screenShare.ShareId, ready.RootElement); throw new Exception("unrelated screen signaling accepted"); }
    catch (HubException) { }
}
using (var sending = JsonDocument.Parse("""{"description":{"sdp":"v=0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\na=sendonly\r\n"}}"""))
{
    try { await screenViewerHub.ScreenSignal("control-moderator", screenShare.ShareId, sending.RootElement); throw new Exception("viewer sent media through screen share"); }
    catch (HubException) { }
    await controlModHub.ScreenSignal("control-screen-viewer", screenShare.ShareId, sending.RootElement);
}
try { await screenViewerHub.StopScreenShare(screenShare.ShareId); throw new Exception("viewer stopped screen share"); }
catch (HubException) { }
await controlOtherModHub.StopScreenShare(screenShare.ShareId);
Check(controlLive.ScreenShare is null, "moderator can stop a screen share");
screenShare = await controlModHub.StartScreenShare();
var screenEventsBeforeRevocation = hub.Proxy.Events.Count(name => name == "screenShareChanged");
Check(await creationController.SetPermissions(controlRoom.Id, new(controlModerator, false, false)) is NoContentResult &&
      controlLive.ScreenShare is null &&
      hub.Proxy.Events.Count(name => name == "screenShareChanged") == screenEventsBeforeRevocation + 1,
    "revoking a presenter's moderator permissions ends and broadcasts the screen share");
try { await controlModHub.StartScreenShare(); throw new Exception("former moderator started screen sharing"); }
catch (HubException) { }
Check(await creationController.SetPermissions(controlRoom.Id, new(controlModerator, true, true)) is NoContentResult,
    "moderator permissions can be restored after screen sharing ends");
var departingPresenterId = Guid.NewGuid();
var departingPresenterHub = ManagedHub("control-screen-presenter", departingPresenterId);
await departingPresenterHub.JoinRoom(controlRoom.JoinCode, "Presenter");
Check(await creationController.SetPermissions(controlRoom.Id, new(departingPresenterId, true, true)) is NoContentResult,
    "a screen presenter can be granted moderator permissions");
screenShare = await departingPresenterHub.StartScreenShare();
await departingPresenterHub.OnDisconnectedAsync(null);
Check(controlLive.ScreenShare is null && ((TestCallerClients)departingPresenterHub.Clients).GroupEvents
    .Any(item => item.Group == $"room:{controlRoom.Id}" && item.Method == "screenShareChanged"),
    "a presenter's disconnect ends and broadcasts the screen share");
var publicScreenHub = ManagedHub("public-screen", Guid.NewGuid());
await publicScreenHub.JoinRoom(created.JoinCode, "Public");
try { await publicScreenHub.StartScreenShare(); throw new Exception("screen sharing in a public room accepted"); }
catch (HubException) { }
await publicScreenHub.LeaveRoom();
try { await controlMemberHub.SetMemberMuted("control-moderator", true); throw new Exception("member muted moderator"); }
catch (HubException) { }
try { await controlModHub.SetMemberMuted("control-owner", true); throw new Exception("moderator muted founder"); }
catch (HubException) { }
try { await controlModHub.SetMemberMuted("control-other-moderator", true); throw new Exception("moderator muted moderator"); }
catch (HubException) { }
await controlOwnerHub.SetMemberMuted("control-other-moderator", true);
Check(controlLive.Members["control-other-moderator"].IsMuted, "founder can mute a moderator");
await controlOwnerHub.SetMemberMuted("control-other-moderator", false);
await controlMemberHub.TakeSeat(1);
await controlMemberHub.SetMedia(true, false);
await controlModHub.SetMemberMuted("control-member", true);
Check(controlLive.Members["control-member"] is { IsMuted: true, Mic: false } &&
      (await rooms.GetAsync(controlRoom.Id, controlMember))!.IsMuted,
    "moderator mutes a regular member and persists the mute");
try { await controlMemberHub.SetMedia(true, false); throw new Exception("muted microphone opened"); }
catch (HubException) { }
using (var sendingAudio = JsonDocument.Parse("""{"description":{"sdp":"v=0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\na=sendonly\r\n"}}"""))
{
    try { await controlMemberHub.Signal("control-owner", sendingAudio.RootElement); throw new Exception("muted audio signaling accepted"); }
    catch (HubException) { }
}
await controlMemberHub.LeaveRoom();
var mutedRejoin = await controlMemberHub.JoinRoom(controlRoom.JoinCode, "Member");
Check(mutedRejoin.Members.Single(member => member.ConnectionId == "control-member").IsMuted,
    "mute survives leaving and rejoining");
await controlModHub.SetMemberMuted("control-member", false);
Check(controlLive.Members["control-member"] is { IsMuted: false, Mic: false },
    "unmuting does not turn the microphone back on");
await controlMemberHub.TakeSeat(1);
await controlMemberHub.SetMedia(true, false);
Check(controlLive.Members["control-member"].Mic, "unmuted member can turn on their microphone");

try { await controlMemberHub.SetRoomLocked(true); throw new Exception("member locked room"); }
catch (HubException) { }
await controlModHub.SetRoomLocked(true);
Check((await new RoomService(database, Array.Empty<IMediaProvider>()).GetAsync(controlRoom.Id, controlOwner))!.IsLocked &&
      (await rooms.GetGroupRoomsAsync(controlOwner)).Single(room => room.Id == controlRoom.Id).IsLocked,
    "moderator locks room persistently and the lobby reports it");
var lockedRoomPrimaryAdmin = ManagedHub("control-primary-admin", admin);
var lockedRoomAdminSnapshot = await lockedRoomPrimaryAdmin.JoinRoom(controlRoom.JoinCode, "Admin");
CreationAs(admin);
Check(lockedRoomAdminSnapshot.IsLocked &&
      (await creationController.Join(controlRoom.JoinCode, new JoinRoomRequest("Admin"))).Result is OkObjectResult,
    "primary admin can enter a locked public group room through SignalR and REST");
await lockedRoomPrimaryAdmin.LeaveRoom();
var lockedReplacement = ManagedHub("control-owner-locked-replacement", controlOwner);
try { await lockedReplacement.JoinRoom(controlRoom.JoinCode, "Owner"); throw new Exception("founder entered locked room"); }
catch (HubException) { }
Check(presence.ForConnection("control-owner") == controlLive,
    "locked entry does not remove an existing session");
await controlMemberHub.OnDisconnectedAsync(null);
try { await controlMemberHub.JoinRoom(controlRoom.JoinCode, "Member"); throw new Exception("disconnected member entered locked room"); }
catch (HubException) { }
CreationAs(controlOwner);
Check((await creationController.Join(controlRoom.JoinCode, new JoinRoomRequest("Owner"))).Result is ConflictObjectResult,
    "REST join rejects locked rooms for the founder");
CreationAs(controlModerator);
Check(await creationController.Unlock(controlRoom.Id) is ForbidResult, "only founder can unlock from outside");
CreationAs(controlOwner);
Check(await creationController.Unlock(controlRoom.Id) is NoContentResult && !controlLive.IsLocked,
    "founder can unlock from outside and update the live room");
await controlMemberHub.JoinRoom(controlRoom.JoinCode, "Member");
var replacementModHub = ManagedHub("control-moderator-replacement", controlModerator);
await replacementModHub.JoinRoom(controlRoom.JoinCode, "Moderator");
Check(controlLive.Members["control-moderator-replacement"].CanKick,
    "replacing a connection in the same room preserves moderation");
await replacementModHub.OnDisconnectedAsync(null);
Check(!(await rooms.GetAsync(controlRoom.Id, controlModerator))!.CanKick,
    "disconnecting removes moderation");
await replacementModHub.JoinRoom(controlRoom.JoinCode, "Moderator");
Check(!controlLive.Members["control-moderator-replacement"].CanKick,
    "rejoining does not restore moderation");
Check(await creationController.SetPermissions(controlRoom.Id, new(controlModerator, true, true)) is NoContentResult,
    "founder can grant moderation again");
await replacementModHub.LeaveRoom();
Check(!(await rooms.GetAsync(controlRoom.Id, controlModerator))!.CanKick,
    "leaving removes moderation");
await replacementModHub.JoinRoom(controlRoom.JoinCode, "Moderator");
await creationController.SetPermissions(controlRoom.Id, new(controlModerator, true, true));
await controlOwnerHub.KickMember("control-moderator-replacement");
var controlRecord = await database.GetAsync<FirebaseRoomRecord>($"rooms/{controlRoom.Id:N}");
Check(controlRecord!.Permissions.All(permission => permission.AccountId != controlModerator),
    "kicking removes moderation");
await controlOwnerHub.LeaveRoom();

var managedGuestHub = ManagedHub("managed-guest", managedGuest);
await managedGuestHub.JoinRoom(managedRoom.JoinCode, "Guest");
await managedGuestHub.TakeSeat(0);
Check(groupCapacityLive.Members["managed-guest"].SeatIndex == 1,
    "automatic seating skips the founder's reserved first seat");
await managedGuestHub.LeaveSeat();
var managedOwnerHub = ManagedHub("managed-owner", managedOwner);
var managedSnapshot = await managedOwnerHub.JoinRoom(managedRoom.JoinCode, "Owner");
Check(managedSnapshot.Members.Single(member => member.ConnectionId == "managed-owner").SeatIndex == 0 &&
      (await usage.GetTodayUsageAsync(managedOwner)).PublicRoomJoins == 1,
    "founder automatically takes the first seat using a voice allowance");
groupCapacityCards = (RoomSummaryDto[])((OkObjectResult)(await publicRoomsController.Groups()).Result!).Value!;
Check(groupCapacityCards.Single(room => room.Id == managedRoom.Id).OwnerExpiresAt ==
      managedSnapshot.Members.Single(member => member.ConnectionId == "managed-owner").ExpiresAt,
    "group room cards expose the live founder expiry for ordering");
var oldManagedOwnerHub = managedOwnerHub;
managedOwnerHub = ManagedHub("managed-owner-replacement", managedOwner);
var replacementSnapshot = await managedOwnerHub.JoinRoom(managedRoom.JoinCode, "Owner");
Check(replacementSnapshot.Members.Count(member => member.AccountId == managedOwner) == 1 &&
      replacementSnapshot.Members.Single(member => member.AccountId == managedOwner).SeatIndex == 0 &&
      presence.ForConnection("managed-owner") is null &&
      (await usage.GetTodayUsageAsync(managedOwner)).PublicRoomJoins == 1 &&
      hub.Proxy.Events.Contains("roomSessionReplaced"),
    "a replacement connection keeps the founder seat without duplicating or charging again");
await oldManagedOwnerHub.OnDisconnectedAsync(null);
Check(presence.ForConnection("managed-owner-replacement") is not null,
    "disconnecting the replaced connection does not remove its replacement");
await managedOwnerHub.OnDisconnectedAsync(null);
var reconnectDeadline = presence.ForRoom(managedRoom.Id)!.OwnerReconnectUntil!.Value - LiveRoom.Now();
Check(reconnectDeadline is > 28_000 and <= 30_000, "founder disconnect starts a 30-second reconnect deadline");
await managedGuestHub.TakeSeat(9);
Check(groupCapacityLive.Members["managed-guest"].SeatIndex == 1,
    "automatic seating skips the disconnected founder's reserved seat");
await managedGuestHub.LeaveSeat();
managedOwnerHub = ManagedHub("managed-owner-rejoined", managedOwner);
var managedRejoin = await managedOwnerHub.JoinRoom(managedRoom.JoinCode, "Owner");
Check(managedRejoin.Members.Single(member => member.ConnectionId == "managed-owner-rejoined").SeatIndex == 0 &&
      (await usage.GetTodayUsageAsync(managedOwner)).PublicRoomJoins == 1,
    "founder reconnects to the same seat without another voice charge");
var switchingAccount = Guid.NewGuid();
var switchingFirst = ManagedHub("switch-first", switchingAccount);
var switchingSecond = ManagedHub("switch-second", switchingAccount);
await switchingFirst.JoinRoom(created.JoinCode, "Switch");
try { await switchingSecond.JoinRoom("invalid-room-code", "Switch"); throw new Exception("invalid room joined"); }
catch (HubException) { }
Check(presence.ForConnection("switch-first")?.Id == created.Id,
    "an invalid destination does not remove the existing session");
await switchingSecond.JoinRoom(openMicRoom.JoinCode, "Switch");
Check(presence.ForConnection("switch-first") is null &&
      presence.ForConnection("switch-second")?.Id == openMicRoom.Id &&
      !presence.ForRoom(created.Id)!.Members.Values.Any(member => member.AccountId == switchingAccount),
    "joining another room removes the account from its previous room");
await switchingFirst.OnDisconnectedAsync(null);
await switchingSecond.LeaveRoom();
var simultaneousAccount = Guid.NewGuid();
var simultaneousFirst = ManagedHub("simultaneous-first", simultaneousAccount);
var simultaneousSecond = ManagedHub("simultaneous-second", simultaneousAccount);
await Task.WhenAll(simultaneousFirst.JoinRoom(created.JoinCode, "Concurrent"), simultaneousSecond.JoinRoom(openMicRoom.JoinCode, "Concurrent"));
Check(presence.Rooms.Sum(room => room.Members.Values.Count(member => member.AccountId == simultaneousAccount)) == 1,
    "simultaneous joins leave only one room session per account");
if (presence.ForConnection("simultaneous-first") is not null) await simultaneousFirst.LeaveRoom();
if (presence.ForConnection("simultaneous-second") is not null) await simultaneousSecond.LeaveRoom();
var movingOwner = Guid.NewGuid();
var movingOwnedRoom = await rooms.CreateAsync(new CreateRoomRequest("Moving owner", "Owner", IsPublic: true, OwnerAccountId: movingOwner));
var movingOwnerOld = ManagedHub("moving-owner-old", movingOwner);
var movingOwnerNew = ManagedHub("moving-owner-new", movingOwner);
var movingGuest = ManagedHub("moving-owner-guest", Guid.NewGuid());
await movingOwnerOld.JoinRoom(movingOwnedRoom.JoinCode, "Owner");
await movingGuest.JoinRoom(movingOwnedRoom.JoinCode, "Guest");
await movingOwnerNew.JoinRoom(created.JoinCode, "Owner");
Check(presence.ForConnection("moving-owner-old") is null &&
      presence.ForConnection("moving-owner-guest") is null &&
      presence.ForConnection("moving-owner-new")?.Id == created.Id &&
      await rooms.GetByCodeAsync(movingOwnedRoom.JoinCode, movingOwner) is null &&
      ((TestCallerClients)movingOwnerNew.Clients).GroupEvents.Contains(($"room:{movingOwnedRoom.Id}", "roomClosed")),
    "joining another room closes the founder's previous group room");
await movingOwnerNew.LeaveRoom();
var managedModeratorHub = ManagedHub("managed-moderator", managedModerator);
await managedModeratorHub.JoinRoom(managedRoom.JoinCode, "Moderator");
Check(await rooms.SetPermissionsAsync(managedRoom.Id, managedOwner, managedModerator, false, true),
    "founder can assign a public room moderator after joining");
Check(await rooms.RenameAsync(managedRoom.Id, managedOwner, "Renamed room") &&
      (await rooms.GetAsync(managedRoom.Id, managedOwner))?.Name == "Renamed room",
    "founder can rename a room");
Check(await rooms.RenameAsync(managedRoom.Id, managedModerator, "Moderator room") &&
      (await rooms.GetAsync(managedRoom.Id, managedOwner))?.Name == "Moderator room" &&
      !await rooms.RenameAsync(managedRoom.Id, managedGuest, "Guest room"),
    "moderator can rename a room but an ordinary member cannot");
try { await rooms.RenameAsync(managedRoom.Id, managedOwner, " "); throw new Exception("empty room name accepted"); }
catch (ArgumentException) { Console.WriteLine("PASS empty room names are rejected"); }
await managedGuestHub.TakeSeat(2);
await managedGuestHub.SetMedia(true, false);
await managedModeratorHub.TakeSeat(4);
Check(groupCapacityLive.Members["managed-guest"].SeatIndex == 1 &&
      groupCapacityLive.Members["managed-moderator"].SeatIndex == 2,
    "group room seats fill in order regardless of the requested seat");
try { await managedGuestHub.AddSeat(); throw new Exception("guest changed seat count"); }
catch (HubException) { Console.WriteLine("PASS ordinary participants cannot change the seat count"); }
await managedModeratorHub.AddSeat();
await managedModeratorHub.RemoveSeat(1);
var managedLive = presence.ForConnection("managed-owner-rejoined")!;
Check(managedLive.MicrophoneSeats == 10 && managedLive.Members["managed-guest"] is { SeatIndex: null, Mic: false, ExpiresAt: null } &&
      managedLive.Members["managed-moderator"].SeatIndex == 1 &&
      (await rooms.GetAsync(managedRoom.Id, managedOwner))!.MicrophoneSeats == 10,
    "moderator can add seats and deleting an occupied seat moves its occupant to the audience");
await managedGuestHub.TakeSeat(1);
await managedOwnerHub.MoveToListener("managed-guest");
Check(managedLive.Members["managed-guest"].SeatIndex is null, "founder can move a speaker to the audience");
var managedController = new RoomsController(rooms, presence, hub, socialFeatures, moderation, creationPayments, database, okey101Matchmaking);
As(managedController, managedModerator);
Check(await managedController.Rename(managedRoom.Id, new("Live room")) is OkObjectResult &&
      hub.Proxy.Events.Contains("roomNameChanged"),
    "room rename notifies connected participants");
As(managedController, managedOwner);
try { await managedGuestHub.SetMedia(false, true); throw new Exception("camera opened without permission"); }
catch (HubException) { Console.WriteLine("PASS camera requires founder permission"); }
using (var sendingVideo = JsonDocument.Parse("""{"description":{"sdp":"v=0\r\nm=video 9 UDP/TLS/RTP/SAVPF 96\r\na=sendonly\r\n"}}"""))
{
    try { await managedGuestHub.Signal("managed-owner-rejoined", sendingVideo.RootElement); throw new Exception("camera signaling bypassed permission"); }
    catch (HubException) { Console.WriteLine("PASS video signaling requires founder permission"); }
}
Check(await managedController.SetCameraPermission(managedRoom.Id, new(managedGuest, true)) is NoContentResult,
    "founder can grant camera permission");
await managedGuestHub.SetMedia(false, true);
Check(managedLive.Members["managed-guest"].Cam, "camera opens after founder permission");
Check(await managedController.SetCameraPermission(managedRoom.Id, new(managedGuest, false)) is NoContentResult &&
      !managedLive.Members["managed-guest"].Cam && !managedLive.Members["managed-guest"].CanUseCamera,
    "revoking camera permission immediately updates the participant");
await managedModeratorHub.KickMember("managed-guest");
Check(await rooms.GetAsync(managedRoom.Id, managedGuest) is null &&
      await rooms.GetByCodeAsync(managedRoom.JoinCode, managedGuest) is null &&
      (await rooms.GetBlockedAccountsAsync(managedRoom.Id, managedOwner)).Any(account => account.AccountId == managedGuest),
    "moderator can block a listener from that room and the founder can list the block");
Check(await rooms.GetByCodeAsync(created.JoinCode, managedGuest) is not null,
    "a room block does not prevent joining another public room");
Check(!await rooms.UnblockAccountAsync(managedRoom.Id, managedModerator, managedGuest) &&
      await rooms.UnblockAccountAsync(managedRoom.Id, managedOwner, managedGuest) &&
      await rooms.GetByCodeAsync(managedRoom.JoinCode, managedGuest) is not null,
    "only the founder can remove a room block");
await managedGuestHub.JoinRoom(managedRoom.JoinCode, "Guest");
await managedGuestHub.TakeSeat(1);
await managedModeratorHub.KickMember("managed-guest");
Check(await rooms.GetByCodeAsync(managedRoom.JoinCode, managedGuest) is null && !managedLive.Members.ContainsKey("managed-guest"),
    "moderator can also block an active speaker");
while (managedLive.MicrophoneSeats > 1) await managedOwnerHub.RemoveSeat(1);
Check(managedLive.MicrophoneSeats == 1 && managedLive.Members["managed-owner-rejoined"].SeatIndex == 0,
    "founder can remove all other seats and remain alone");
try { await managedOwnerHub.RemoveSeat(0); throw new Exception("founder seat was removed"); }
catch (HubException) { Console.WriteLine("PASS founder seat cannot be removed"); }
await managedOwnerHub.LeaveSeat();
Check(managedLive.IsClosed && await rooms.GetByCodeAsync(managedRoom.JoinCode, managedOwner) is null,
    "the room closes when the founder leaves their seat");
var graceOwner = Guid.NewGuid();
var graceRoom = presence.GetOrCreate(Guid.NewGuid(), true, false, graceOwner, false);
graceRoom.DisconnectedOwner = new LiveMember("grace-owner", "Owner", false, false, true, graceOwner, IsRoomOwner: true, SeatIndex: 0);
graceRoom.OwnerReconnectUntil = 30_000;
presence.ExpireDueMembers(graceRoom, 29_999);
Check(!graceRoom.IsClosed, "founder has the full 30-second reconnect window");
presence.ExpireDueMembers(graceRoom, 30_000);
Check(graceRoom.IsClosed, "room closes when the 30-second reconnect window expires");
var dailyGraceOwner = Guid.NewGuid();
var dailyGraceSecond = Guid.NewGuid();
var dailyGraceThird = Guid.NewGuid();
var dailyGraceRoom = await rooms.CreateAsync(new CreateRoomRequest("Daily grace", "Owner",
    OwnerAccountId: dailyGraceOwner, IsPublic: true), RoomCardKind.Daily);
var dailyOwnerHub = ManagedHub("daily-grace-owner", dailyGraceOwner);
var dailySecondHub = ManagedHub("daily-grace-second", dailyGraceSecond);
await dailyOwnerHub.JoinRoom(dailyGraceRoom.JoinCode, "Owner");
Check((await database.GetAsync<FirebaseRoomRecord>($"rooms/{dailyGraceRoom.Id:N}"))?.DailyOwnerPresent == true,
    "a connected daily room founder is recorded for restart recovery");
await dailySecondHub.JoinRoom(dailyGraceRoom.JoinCode, "Second");
await dailySecondHub.TakeSeat(1);
await dailyOwnerHub.LeaveRoom();
var dailyLive = presence.ForRoom(dailyGraceRoom.Id)!;
Check(dailyLive.OwnerAccountId == dailyGraceOwner && dailyLive.Members["daily-grace-second"].SeatIndex == 1 &&
      dailyLive.OwnerReconnectUntil is { } graceDeadline && graceDeadline > LiveRoom.Now() &&
      (await database.GetAsync<FirebaseRoomRecord>($"rooms/{dailyGraceRoom.Id:N}"))?.DailyOwnerReturnUntil == graceDeadline,
    "leaving a daily room reserves the founder seat and persists the 30-second return window");
Check(hub.Proxy.Arguments.Last(item => item.Method == "dailyOwnerReturnChanged").Args[0] is long sentDeadline &&
      sentDeadline == dailyLive.OwnerReconnectUntil,
    "daily founder departure broadcasts the return deadline");
var graceVisitor = ManagedHub("daily-grace-observer", Guid.NewGuid());
var graceSnapshot = await graceVisitor.JoinRoom(dailyGraceRoom.JoinCode, "Observer");
Check(graceSnapshot.DailyOwnerReturnUntil == dailyLive.OwnerReconnectUntil,
    "joining during daily founder absence includes the return deadline");
await graceVisitor.LeaveRoom();
var returningDailyHub = ManagedHub("daily-grace-return", dailyGraceOwner);
var dailyReturn = await returningDailyHub.JoinRoom(dailyGraceRoom.JoinCode, "Owner");
Check(dailyReturn.Members.Single(member => member.ConnectionId == "daily-grace-return") is { IsRoomOwner: true, SeatIndex: 0 } &&
      dailyLive.OwnerReconnectUntil is null &&
      (await database.GetAsync<FirebaseRoomRecord>($"rooms/{dailyGraceRoom.Id:N}"))?.DailyOwnerReturnUntil is null,
    "a returning daily room founder retains the seat and cancels the grace period");
Check(dailyReturn.DailyOwnerReturnUntil is null &&
      hub.Proxy.Arguments.Last(item => item.Method == "dailyOwnerReturnChanged").Args[0] is null,
    "founder return clears the snapshot deadline and broadcasts cancellation");
await returningDailyHub.OnDisconnectedAsync(null);
await database.UpdateAsync<FirebaseRoomRecord>($"rooms/{dailyGraceRoom.Id:N}", room =>
{
    room.DailyOwnerReturnUntil = LiveRoom.Now() - 1;
    return room;
});
dailyLive.OwnerReconnectUntil = LiveRoom.Now() - 1;
await RoomHub.TransferExpiredDailyOwnerAsync(dailyLive, rooms, hub.Clients, LiveRoom.Now());
Check(dailyLive.Members["daily-grace-second"] is { IsRoomOwner: true, SeatIndex: 0 },
    "an absent daily room founder is succeeded by the second seat after the grace period");
Check(hub.Proxy.Arguments.Last(item => item.Method == "dailyOwnerReturnChanged").Args[0] is null,
    "daily founder transfer broadcasts cancellation");
await dailySecondHub.LeaveRoom();
await database.UpdateAsync<FirebaseRoomRecord>($"rooms/{dailyGraceRoom.Id:N}", room =>
{
    room.DailyOwnerReturnUntil = LiveRoom.Now() - 1;
    return room;
});
dailyLive.OwnerReconnectUntil = LiveRoom.Now() - 1;
await RoomHub.TransferExpiredDailyOwnerAsync(dailyLive, rooms, hub.Clients, LiveRoom.Now());
var dailyThirdHub = ManagedHub("daily-grace-third", dailyGraceThird);
await dailyThirdHub.JoinRoom(dailyGraceRoom.JoinCode, "Third");
await dailyThirdHub.TakeSeat(0);
Check(dailyLive.OwnerAccountId == dailyGraceThird &&
      dailyLive.Members["daily-grace-third"] is { IsRoomOwner: true, SeatIndex: 0 },
    "when a daily room becomes empty its next speaker becomes founder");
var neverJoinedDailyOwner = Guid.NewGuid();
var lateDailyVisitor = Guid.NewGuid();
var neverJoinedDailyRoom = await rooms.CreateAsync(new CreateRoomRequest("Never joined daily owner", "Owner",
    OwnerAccountId: neverJoinedDailyOwner, IsPublic: true), RoomCardKind.Daily);
await database.UpdateAsync<FirebaseRoomRecord>($"rooms/{neverJoinedDailyRoom.Id:N}", record =>
{
    record.CreatedAt = DateTime.UtcNow.AddMinutes(-2);
    return record;
});
var lateDailyVisitorHub = ManagedHub("late-daily-visitor", lateDailyVisitor);
await lateDailyVisitorHub.JoinRoom(neverJoinedDailyRoom.JoinCode, "Visitor");
await lateDailyVisitorHub.TakeSeat(1);
var lateDailyRoom = presence.ForRoom(neverJoinedDailyRoom.Id)!;
Check(lateDailyRoom.Members["late-daily-visitor"] is { IsRoomOwner: true, SeatIndex: 0 } &&
      lateDailyRoom.OwnerAccountId == lateDailyVisitor &&
      (await rooms.GetAsync(neverJoinedDailyRoom.Id))?.OwnerAccountId == lateDailyVisitor,
    "a visitor to an old daily card with an owner who never joined claims ownership and the first seat");
var lateOccupiedOwner = Guid.NewGuid();
var lateOccupiedVisitor = Guid.NewGuid();
var lateOccupiedRoom = await rooms.CreateAsync(new CreateRoomRequest("Occupied daily owner", "Owner",
    OwnerAccountId: lateOccupiedOwner, IsPublic: true), RoomCardKind.Daily);
var lateOccupiedCreatedAt = DateTime.UtcNow.AddMinutes(-2);
await database.UpdateAsync<FirebaseRoomRecord>($"rooms/{lateOccupiedRoom.Id:N}", record =>
{
    record.CreatedAt = lateOccupiedCreatedAt;
    return record;
});
var lateOccupiedLive = presence.GetOrCreate(lateOccupiedRoom.Id, true, false,
    lateOccupiedOwner, false, lateOccupiedRoom.MicrophoneSeats, true);
lateOccupiedLive.CardKind = RoomCardKind.Daily;
lateOccupiedLive.CardRoomExpiresAt = lateOccupiedRoom.CardRoomExpiresAt;
lateOccupiedLive.Members["late-occupied-visitor"] = new LiveMember(
    "late-occupied-visitor", "Visitor", false, false, false, lateOccupiedVisitor,
    ExpiresAt: lateOccupiedRoom.CardRoomExpiresAt, SeatIndex: 1);
Check(await RoomHub.StartInitialDailyOwnerReturnAsync(lateOccupiedLive, lateOccupiedOwner,
          lateOccupiedCreatedAt, rooms, LiveRoom.Now()) &&
      await RoomHub.TransferExpiredDailyOwnerAsync(lateOccupiedLive, rooms, hub.Clients, LiveRoom.Now()) &&
      lateOccupiedLive.OwnerAccountId == lateOccupiedVisitor &&
      lateOccupiedLive.Members["late-occupied-visitor"] is { IsRoomOwner: true, SeatIndex: 0 },
    "a visitor already waiting in the second seat becomes founder and moves to the first after the initial grace period");
var orphanedDailyOwner = Guid.NewGuid();
var replacementDailyOwner = Guid.NewGuid();
await database.PatchRootAsync(new Dictionary<string, object?>
{
    [$"accounts/{orphanedDailyOwner:N}"] = new FirebaseAccountRecord(orphanedDailyOwner, "", "", "Former", "", 0),
    [$"accounts/{replacementDailyOwner:N}"] = new FirebaseAccountRecord(replacementDailyOwner, "", "", "Kahra", "", 0)
});
var orphanedDailyRoom = await rooms.CreateAsync(new CreateRoomRequest("Former room name", "Former",
    orphanedDailyOwner, IsPublic: true), RoomCardKind.Daily);
var orphanedDailyLive = presence.GetOrCreate(orphanedDailyRoom.Id, true, false,
    orphanedDailyOwner, false, orphanedDailyRoom.MicrophoneSeats, true);
orphanedDailyLive.CardKind = RoomCardKind.Daily;
orphanedDailyLive.CardRoomExpiresAt = orphanedDailyRoom.CardRoomExpiresAt;
var orphanedDeadline = LiveRoom.Now() - 1;
await rooms.BeginDailyOwnerReturnAsync(orphanedDailyRoom.Id, orphanedDailyOwner, orphanedDeadline);
orphanedDailyLive.DisconnectedOwner = new LiveMember(
    "former", "Former", false, false, true, orphanedDailyOwner, IsRoomOwner: true, SeatIndex: 0);
orphanedDailyLive.OwnerReconnectUntil = orphanedDeadline;
Check(await RoomHub.TransferExpiredDailyOwnerAsync(orphanedDailyLive, rooms, hub.Clients, orphanedDeadline) &&
      orphanedDailyLive.OwnerAccountId is null &&
      orphanedDailyLive.Name == "Sahipsiz Oda" &&
      await database.GetAsync<FirebaseRoomRecord>($"rooms/{orphanedDailyRoom.Id:N}") is
          { OwnerAccountId: null, Name: "Sahipsiz Oda" },
    "a daily room without an eligible successor becomes ownerless and is named Sahipsiz Oda");
var replacementFounderHub = ManagedHub("replacement-founder", replacementDailyOwner);
await replacementFounderHub.JoinRoom(orphanedDailyRoom.JoinCode, "Kahra");
await replacementFounderHub.TakeSeat(1);
Check(orphanedDailyLive.OwnerAccountId == replacementDailyOwner &&
      orphanedDailyLive.Name == "Kahra Odası" &&
      await database.GetAsync<FirebaseRoomRecord>($"rooms/{orphanedDailyRoom.Id:N}") is
          { OwnerAccountId: var replacementOwner, Name: "Kahra Odası" } &&
      replacementOwner == replacementDailyOwner &&
      hub.Proxy.Arguments.Any(item => item.Method == "roomNameChanged" && Equals(item.Args[0], "Kahra Odası")),
    "the new daily room founder becomes owner and renames the room to their name");
Check(await rooms.SetYouTubeEnabledAsync(orphanedDailyRoom.Id, replacementDailyOwner, true),
    "daily replacement race room enables YouTube");
orphanedDailyLive.CanUseYouTube = true;
orphanedDailyLive.RoomYouTubeEnabled = true;
await replacementFounderHub.SetKaraokeMode(true);
await replacementFounderHub.SetKaraokeSinger("replacement-founder");
var dailyRaceModerator = Guid.NewGuid();
orphanedDailyLive.Members["daily-race-moderator"] = new LiveMember(
    "daily-race-moderator", "Moderator", false, false, false, dailyRaceModerator, CanKick: true);
presence.Track("daily-race-moderator", orphanedDailyLive.Id);
var dailyRaceProxy = new BlockingKaraokeProxy();
var replacementConnection = ManagedHub("replacement-founder-new", replacementDailyOwner);
replacementConnection.Clients = new TestCallerClients(dailyRaceProxy);
var dailyModeratorHub = ManagedHub("daily-race-moderator", dailyRaceModerator);
dailyModeratorHub.Clients = new TestCallerClients(dailyRaceProxy);
var replacingFounder = replacementConnection.JoinRoom(orphanedDailyRoom.JoinCode, "Kahra");
await dailyRaceProxy.Entered.Task.WaitAsync(TimeSpan.FromSeconds(10));
var dailySingerChange = dailyModeratorHub.SetKaraokeSinger("daily-race-moderator");
Check(!dailySingerChange.IsCompleted, "daily owner replacement keeps singer updates behind the departure broadcast");
dailyRaceProxy.Release.TrySetResult();
await Task.WhenAll(replacingFounder, dailySingerChange).WaitAsync(TimeSpan.FromSeconds(10));
Check(orphanedDailyLive.OwnerAccountId == replacementDailyOwner &&
      orphanedDailyLive.Members.ContainsKey("replacement-founder-new") &&
      orphanedDailyLive.KaraokeSingerConnectionId == "daily-race-moderator",
    "daily owner replacement preserves ownership and the later karaoke singer without deadlock");
presence.Untrack("daily-race-moderator");
orphanedDailyLive.Members.Remove("daily-race-moderator");
orphanedDailyLive.KaraokeSingerConnectionId = null;
var switchingDailyOwner = Guid.NewGuid();
await database.TryCreateAsync($"accounts/{switchingDailyOwner:N}",
    new FirebaseAccountRecord(switchingDailyOwner, "", "", "Switching founder", "", 0));
var switchingDailyRoom = await rooms.CreateAsync(new CreateRoomRequest("Old daily name", "Switching founder",
    switchingDailyOwner, IsPublic: true), RoomCardKind.Daily);
var switchingPrivateRoom = await rooms.CreateAsync(new CreateRoomRequest("New private room", "Switching founder",
    switchingDailyOwner));
var switchingHub = ManagedHub("switching-daily-founder", switchingDailyOwner);
await switchingHub.JoinRoom(switchingDailyRoom.JoinCode, "Switching founder");
await switchingHub.JoinRoom(switchingPrivateRoom.JoinCode, "Switching founder");
Check(await database.GetAsync<FirebaseRoomRecord>($"rooms/{switchingDailyRoom.Id:N}") is
          { OwnerAccountId: null, DailyOwnerReturnUntil: null, Name: "Sahipsiz Oda" } &&
      presence.ForRoom(switchingDailyRoom.Id)?.OwnerAccountId is null &&
      await database.GetAsync<FirebaseRoomRecord>($"rooms/{switchingPrivateRoom.Id:N}") is
          { IsClosed: false, OwnerAccountId: var activePrivateOwner } &&
      activePrivateOwner == switchingDailyOwner,
    "switching rooms releases the first founder's daily room before another founder arrives");
var restartOwner = Guid.NewGuid();
var restartRoom = await rooms.CreateAsync(new CreateRoomRequest("Daily restart", "Owner",
    OwnerAccountId: restartOwner, IsPublic: true), RoomCardKind.Daily);
await ManagedHub("restart-owner", restartOwner).JoinRoom(restartRoom.JoinCode, "Owner");
var restartLive = presence.ForRoom(restartRoom.Id)!;
lock (restartLive.Sync) restartLive.Members.Clear();
await ManagedHub("restart-visitor", Guid.NewGuid()).JoinRoom(restartRoom.JoinCode, "Visitor");
var restartedRecord = await database.GetAsync<FirebaseRoomRecord>($"rooms/{restartRoom.Id:N}");
Check(restartedRecord is { DailyOwnerPresent: false, DailyOwnerReturnUntil: not null } &&
      restartedRecord.DailyOwnerReturnUntil > LiveRoom.Now() &&
      restartLive.OwnerAccountId == restartOwner,
    "a missing previously connected founder gets a return window after live state is lost");
await ManagedHub("restart-owner-return", restartOwner).JoinRoom(restartRoom.JoinCode, "Owner");
Check((await database.GetAsync<FirebaseRoomRecord>($"rooms/{restartRoom.Id:N}")) is
      { DailyOwnerPresent: true, DailyOwnerReturnUntil: null } && restartLive.OwnerAccountId == restartOwner,
    "the founder can reclaim ownership after live state is lost");
var failedDisconnectOwner = Guid.NewGuid();
var failedDisconnectRoom = await rooms.CreateAsync(new CreateRoomRequest("Daily disconnect failure", "Owner",
    OwnerAccountId: failedDisconnectOwner, IsPublic: true), RoomCardKind.Daily);
var failedDisconnectHub = ManagedHub("failed-disconnect-owner", failedDisconnectOwner);
await failedDisconnectHub.JoinRoom(failedDisconnectRoom.JoinCode, "Owner");
handler.FailNextPutPath = $"rooms/{failedDisconnectRoom.Id:N}";
await failedDisconnectHub.OnDisconnectedAsync(null);
var failedDisconnectLive = presence.ForRoom(failedDisconnectRoom.Id)!;
var originalDeadline = failedDisconnectLive.OwnerReconnectUntil;
Check(!failedDisconnectLive.Members.ContainsKey("failed-disconnect-owner") && originalDeadline > LiveRoom.Now() &&
      (await database.GetAsync<FirebaseRoomRecord>($"rooms/{failedDisconnectRoom.Id:N}"))?.DailyOwnerPresent == true,
    "a storage failure on disconnect removes the stale connection and leaves recoverable ownership");
await ManagedHub("failed-disconnect-visitor", Guid.NewGuid()).JoinRoom(failedDisconnectRoom.JoinCode, "Visitor");
Check((await database.GetAsync<FirebaseRoomRecord>($"rooms/{failedDisconnectRoom.Id:N}"))?.DailyOwnerReturnUntil == originalDeadline,
    "disconnect recovery persists the original 30-second deadline");
var lateOwner = Guid.NewGuid();
var lateRoom = await rooms.CreateAsync(new CreateRoomRequest("Late", "Owner", IsPublic: true, OwnerAccountId: lateOwner));
var lateHub = ManagedHub("late-owner", lateOwner);
await lateHub.JoinRoom(lateRoom.JoinCode, "Owner");
await lateHub.OnDisconnectedAsync(null);
var lateLive = presence.ForRoom(lateRoom.Id)!;
lateLive.OwnerReconnectUntil = LiveRoom.Now() - 1;
try { await ManagedHub("late-rejoin", lateOwner).JoinRoom(lateRoom.JoinCode, "Owner"); throw new Exception("late founder rejoined"); }
catch (HubException) { Check(lateLive.IsClosed, "late reconnect closes the room even before the lifecycle timer runs"); }
var limitOwner = Guid.NewGuid();
async Task<RoomDto?> CreateLimitedRoom()
{
    try { return await rooms.CreateAsync(new CreateRoomRequest("Limited", "Owner", IsPublic: true, OwnerAccountId: limitOwner)); }
    catch (PublicRoomLimitException) { return null; }
}
var simultaneousRooms = await Task.WhenAll(CreateLimitedRoom(), CreateLimitedRoom());
Check(simultaneousRooms.Count(room => room is not null) == 1, "simultaneous creation allows only one public room per founder");
var firstLimitedRoom = simultaneousRooms.Single(room => room is not null)!;
Check(await rooms.CloseOwnedPublicRoomAsync(limitOwner, firstLimitedRoom.Id) && await CreateLimitedRoom() is not null,
    "closing a public room allows its founder to create another");
var reopenedOwner = Guid.NewGuid();
var adminClosedRoom = await rooms.CreateAsync(new CreateRoomRequest("Admin closed", "Owner", IsPublic: true, OwnerAccountId: reopenedOwner));
await rooms.SetAdminPublicRoomClosedAsync(adminClosedRoom.Id, false, true);
await rooms.CreateAsync(new CreateRoomRequest("Replacement", "Owner", IsPublic: true, OwnerAccountId: reopenedOwner));
try { await rooms.SetAdminPublicRoomClosedAsync(adminClosedRoom.Id, true, false); throw new Exception("admin reopened a second public room"); }
catch (PublicRoomLimitException) { Console.WriteLine("PASS admin cannot reopen a second public room for the same founder"); }
var limitedFounder = Guid.NewGuid();
await socialFeatures.SetOperationTariffsAsync(new OperationTariffs(VoiceEntry: 1, TimeExtension: 1));
await database.TryCreateAsync($"wallets/{admin:N}", new FirebaseWalletRecord { Balance = 5 });
for (var index = 0; index < 11; index++) await usage.RecordVoiceJoinAsync(admin);
for (var index = 0; index < 6; index++) await usage.RecordTimeExtensionAsync(admin);
Check(await wallet.GetBalanceAsync(admin) == 5, "admin voice entries and extensions remain free beyond daily limits");
for (var index = 0; index < 10; index++) await usage.RecordVoiceJoinAsync(limitedFounder);
var limitedFounderRoom = await rooms.CreateAsync(new CreateRoomRequest("No gold", "Owner", IsPublic: true, OwnerAccountId: limitedFounder));
var limitedFounderSnapshot = await ManagedHub("limited-founder", limitedFounder).JoinRoom(limitedFounderRoom.JoinCode, "Owner");
Check(limitedFounderSnapshot.VoiceEntryError is not null &&
      limitedFounderSnapshot.Members.Single().SeatIndex is null,
    "founder remains a listener and sees an error when automatic seating cannot be paid");

var joiningAccount = Guid.NewGuid();
var joiningUser = new ClaimsPrincipal(new ClaimsIdentity([
    new Claim(ClaimTypes.NameIdentifier, joiningAccount.ToString()),
    new Claim(ClaimTypes.Name, "Joining"),
    new Claim("username_unique", "true")
], "test"));
var joiningHub = new RoomHub(rooms, presence, usage, wallet, moderation, games, tabooCards, avatars, privateCalls, socialFeatures, activityPayments, okey101Settings, okey101Matchmaking, durationPolicy)
{
    Context = new TestContext("joining", joiningUser),
    Clients = new TestCallerClients(hub.Proxy),
    Groups = hub.Groups,
};
var joinedOpen = await joiningHub.JoinRoom(openMicRoom.JoinCode, "Joining");
Check(joinedOpen.Members.Single().ExpiresAt is not null && (await usage.GetTodayUsageAsync(joiningAccount)).PublicRoomJoins == 1,
    "entering a seatless room starts voice time and consumes one allowance");
await joiningHub.OnDisconnectedAsync(null);
var rejoiningHub = new RoomHub(rooms, presence, usage, wallet, moderation, games, tabooCards, avatars, privateCalls, socialFeatures, activityPayments, okey101Settings, okey101Matchmaking, durationPolicy)
{
    Context = new TestContext("rejoining", joiningUser),
    Clients = new TestCallerClients(hub.Proxy),
    Groups = hub.Groups,
};
var rejoinedOpen = await rejoiningHub.JoinRoom(openMicRoom.JoinCode, "Joining");
Check(rejoinedOpen.Members.Single().ExpiresAt == joinedOpen.Members.Single().ExpiresAt &&
      (await usage.GetTodayUsageAsync(joiningAccount)).PublicRoomJoins == 1,
    "reconnecting restores the active voice timer without another charge");
var limitedAccount = Guid.NewGuid();
for (var index = 0; index < 10; index++) await usage.RecordVoiceJoinAsync(limitedAccount);
var limitedHub = new RoomHub(rooms, presence, usage, wallet, moderation, games, tabooCards, avatars, privateCalls, socialFeatures, activityPayments, okey101Settings, okey101Matchmaking, durationPolicy)
{
    Context = new TestContext("limited", new ClaimsPrincipal(new ClaimsIdentity([
        new Claim(ClaimTypes.NameIdentifier, limitedAccount.ToString()), new Claim("username_unique", "true")
    ], "test"))),
    Clients = new TestCallerClients(hub.Proxy),
    Groups = hub.Groups,
};
var limitedSnapshot = await limitedHub.JoinRoom(openMicRoom.JoinCode, "Limited");
Check(limitedSnapshot.VoiceEntryError is not null &&
      limitedSnapshot.Members.Single(member => member.ConnectionId == "limited").ExpiresAt is null,
    "a user without remaining voice allowance can still join as a listener");
var anonymousHub = new RoomHub(rooms, presence, usage, wallet, moderation, games, tabooCards, avatars, privateCalls, socialFeatures, activityPayments, okey101Settings, okey101Matchmaking, durationPolicy)
{
    Context = new TestContext("anonymous"),
    Clients = new TestCallerClients(hub.Proxy),
    Groups = hub.Groups,
};
try { await anonymousHub.JoinRoom(openMicRoom.JoinCode, "Anonymous"); throw new Exception("anonymous joined an admin room"); }
catch (HubException exception) when (exception.Message.Contains("üye ol")) { Console.WriteLine("PASS admin rooms also require membership"); }
var guestIdentityHub = new RoomHub(rooms, presence, usage, wallet, moderation, games, tabooCards, avatars, privateCalls, socialFeatures, activityPayments, okey101Settings, okey101Matchmaking, durationPolicy)
{
    Context = new TestContext("legacy-guest", new ClaimsPrincipal(new ClaimsIdentity([
        new Claim(ClaimTypes.NameIdentifier, Guid.NewGuid().ToString()),
        new Claim("username_unique", "true"), new Claim("is_guest", "true")
    ], "test"))),
    Clients = new TestCallerClients(hub.Proxy),
    Groups = hub.Groups,
};
try { await guestIdentityHub.JoinRoom(openMicRoom.JoinCode, "Guest"); throw new Exception("guest joined an admin room"); }
catch (HubException exception) when (exception.Message.Contains("üye ol")) { Console.WriteLine("PASS legacy guest identity cannot join"); }
var guestJoinController = new RoomsController(rooms, presence, hub, socialFeatures, moderation, creationPayments, database, okey101Matchmaking)
{
    ControllerContext = new ControllerContext { HttpContext = new DefaultHttpContext() }
};
Check((await guestJoinController.Join(openMicRoom.JoinCode, new JoinRoomRequest("Anonymous"))).Result is UnauthorizedObjectResult,
    "REST room entry also requires membership");
var listenerAccount = Guid.NewGuid();
var listenerHub = new RoomHub(rooms, presence, usage, wallet, moderation, games, tabooCards, avatars, privateCalls, socialFeatures, activityPayments, okey101Settings, okey101Matchmaking, durationPolicy)
{
    Context = new TestContext("listener", new ClaimsPrincipal(new ClaimsIdentity([
        new Claim(ClaimTypes.NameIdentifier, listenerAccount.ToString()), new Claim("username_unique", "true")
    ], "test"))),
    Clients = new TestCallerClients(hub.Proxy),
    Groups = hub.Groups,
};
var listenerSnapshot = await listenerHub.JoinRoom(created.JoinCode, "Listener");
Check(listenerSnapshot.Members.Single().ExpiresAt is null && (await usage.GetTodayUsageAsync(listenerAccount)).PublicRoomJoins == 0,
    "joining a seated room as a listener does not use a voice allowance");
await listenerHub.TakeSeat(0);
var seatedExpiry = presence.ForConnection("listener")!.Members["listener"].ExpiresAt;
await listenerHub.OnDisconnectedAsync(null);
var seatRejoinHub = new RoomHub(rooms, presence, usage, wallet, moderation, games, tabooCards, avatars, privateCalls, socialFeatures, activityPayments, okey101Settings, okey101Matchmaking, durationPolicy)
{
    Context = new TestContext("listener-rejoin", new ClaimsPrincipal(new ClaimsIdentity([
        new Claim(ClaimTypes.NameIdentifier, listenerAccount.ToString()), new Claim("username_unique", "true")
    ], "test"))),
    Clients = new TestCallerClients(hub.Proxy),
    Groups = hub.Groups,
};
var seatRejoin = await seatRejoinHub.JoinRoom(created.JoinCode, "Listener");
var restoredSeat = seatRejoin.Members.Single(member => member.ConnectionId == "listener-rejoin");
Check(restoredSeat.SeatIndex == 0 && restoredSeat.ExpiresAt == seatedExpiry &&
      (await usage.GetTodayUsageAsync(listenerAccount)).PublicRoomJoins == 1,
    "reconnecting restores a free voice seat without another charge");
await seatRejoinHub.LeaveSeat();
var publicLive = presence.GetOrCreate(created.Id, true, false, null, false, 3);
publicLive.Members.Add("visitor", new LiveMember("visitor", "Visitor", false, false, true, other));
presence.Track("visitor", created.Id);
publicLive.Members.Add("visitor2", new LiveMember("visitor2", "Second", false, false, false, Guid.NewGuid()));
presence.Track("visitor2", created.Id);
publicLive.Members.Add("visitor3", new LiveMember("visitor3", "Third", false, false, false, Guid.NewGuid()));
presence.Track("visitor3", created.Id);
RoomHub PublicHub(string id) => new(rooms, presence, usage, wallet, moderation, games, tabooCards, avatars, privateCalls, socialFeatures, activityPayments, okey101Settings, okey101Matchmaking, durationPolicy)
{
    Context = new TestContext(id),
    Clients = new TestCallerClients(hub.Proxy),
};
var firstSpeaker = PublicHub("visitor");
var secondSpeaker = PublicHub("visitor2");
var thirdSpeaker = PublicHub("visitor3");
Check(await roomsController.SetMicrophoneMode(created.Id, new(false), default) is NoContentResult &&
      !(await database.GetAsync<FirebaseRoomRecord>($"rooms/{created.Id:N}"))!.SeatsRequired,
    "admin can enable open microphones and persist the setting");
await firstSpeaker.SetMedia(true, false);
Check(publicLive.Members["visitor"].Mic && publicLive.Members["visitor"].SeatIndex is null,
    "open microphone mode permits speaking without a seat");
using (var sending = JsonDocument.Parse("""{"description":{"sdp":"v=0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\na=sendrecv\r\n"}}"""))
    await firstSpeaker.Signal("visitor2", sending.RootElement);
Check(await roomsController.SetMicrophoneMode(created.Id, new(true), default) is NoContentResult &&
      !publicLive.Members["visitor"].Mic && publicLive.SeatsRequired,
    "enabling seats mutes participants without seats");
try { await firstSpeaker.SetMedia(true, false); throw new Exception("listener opened a microphone after mode change"); }
catch (HubException) { Console.WriteLine("PASS seat mode enforces microphone restriction after mode change"); }
try { await firstSpeaker.SetMedia(true, false); throw new Exception("listener opened a microphone"); }
catch (HubException) { Console.WriteLine("PASS listener cannot enable a microphone"); }
await firstSpeaker.TakeSeat(2);
Check(publicLive.Members["visitor"].ExpiresAt is not null &&
      (await usage.GetTodayUsageAsync(other)).PublicRoomJoins == 2,
    "each new voice entry consumes a daily allowance and starts a timer");
await firstSpeaker.SetMedia(true, false);
Check(publicLive.Members["visitor"].Mic && publicLive.Members["visitor"].SeatIndex == 0,
    "requesting a later seat assigns the first seat and allows microphone use");
await secondSpeaker.TakeSeat(2);
await thirdSpeaker.TakeSeat(2);
Check(publicLive.Members["visitor2"].SeatIndex == 1 && publicLive.Members["visitor3"].SeatIndex == 2,
    "public room seats fill in order even when the same later seat is requested");
var listenerUsageBeforeFullSeat = (await usage.GetTodayUsageAsync(listenerAccount)).PublicRoomJoins;
try { await seatRejoinHub.TakeSeat(2); throw new Exception("full room accepted a new speaker"); }
catch (HubException) { Console.WriteLine("PASS full room rejects additional seating"); }
Check((await usage.GetTodayUsageAsync(listenerAccount)).PublicRoomJoins == listenerUsageBeforeFullSeat,
    "a full room does not charge or use a voice allowance");
Check(await roomsController.SetSeats(created.Id, new(2), default) is ConflictObjectResult &&
      publicLive.MicrophoneSeats == 3, "cannot reduce seats below occupancy");
await thirdSpeaker.LeaveSeat();
Check(await roomsController.SetSeats(created.Id, new(2), default) is NoContentResult &&
      publicLive.MicrophoneSeats == 2 && publicLive.Members["visitor"].SeatIndex == 0 &&
      publicLive.Members["visitor2"].SeatIndex == 1 &&
      (await database.GetAsync<FirebaseRoomRecord>($"rooms/{created.Id:N}"))!.MicrophoneSeats == 2,
    "seat reduction preserves seated participants and persists");
using (var sending = JsonDocument.Parse("""{"description":{"sdp":"v=0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\na=sendrecv\r\n"}}"""))
{
    try { await thirdSpeaker.Signal("visitor", sending.RootElement); throw new Exception("listener sent audio SDP"); }
    catch (HubException) { Console.WriteLine("PASS listener cannot signal outgoing audio"); }
}
using (var receiving = JsonDocument.Parse("""{"description":{"sdp":"v=0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\na=recvonly\r\n"}}"""))
    await thirdSpeaker.Signal("visitor", receiving.RootElement);
await firstSpeaker.LeaveSeat();
Check(!publicLive.Members["visitor"].Mic && publicLive.Members["visitor"].SeatIndex is null &&
      publicLive.Members["visitor"].ExpiresAt is null,
    "leaving a seat disables its microphone");
await firstSpeaker.TakeSeat(1);
Check(publicLive.Members["visitor"].SeatIndex == 1 &&
      publicLive.Members["visitor2"].SeatIndex == 0,
    "a freed public seat is compacted before a new speaker takes the remaining seat");
await firstSpeaker.SetMedia(true, false);
var due = publicLive.Members["visitor"].ExpiresAt!.Value;
var expiredVoice = presence.ExpireDueMembers(publicLive, due);
Check(expiredVoice.Any(member => member.ConnectionId == "visitor") &&
      publicLive.Members["visitor"].SeatIndex is null && !publicLive.Members["visitor"].Mic &&
      publicLive.Members["visitor"].ExpiresAt is null && presence.ForConnection("visitor") == publicLive,
    "expired voice frees the seat and keeps the member in the room");
var compactExpiry = new LiveRoom(Guid.NewGuid(), true, false, null, false);
compactExpiry.Members["expired"] = new LiveMember("expired", "Expired", true, false, false, ExpiresAt: 100, SeatIndex: 0);
compactExpiry.Members["remaining"] = new LiveMember("remaining", "Remaining", true, false, false, ExpiresAt: 200, SeatIndex: 1);
var movedAfterExpiry = new List<LiveMember>();
var actualExpired = presence.ExpireDueMembers(compactExpiry, 100, movedAfterExpiry);
Check(actualExpired.Select(member => member.ConnectionId).SequenceEqual(["expired"]) &&
      movedAfterExpiry.Single() is { ConnectionId: "remaining", SeatIndex: 0, Mic: true },
    "seat compaction does not classify moved speakers as expired");
await firstSpeaker.TakeSeat(1);
Check((await usage.GetTodayUsageAsync(other)).PublicRoomJoins == 4 && publicLive.Members["visitor"].ExpiresAt > due - 1000,
    "returning to voice after expiry uses another allowance");
var privateRoom = presence.GetOrCreate(Guid.NewGuid(), false, false, null, false);
var privateAccount = Guid.NewGuid();
privateRoom.Members["private"] = new LiveMember("private", "Private", false, false, true, privateAccount);
presence.Track("private", privateRoom.Id);
var privateHub = PublicHub("private");
await privateHub.SetMedia(true, false);
Check(privateRoom.Members["private"].ExpiresAt is not null &&
      (await usage.GetTodayUsageAsync(privateAccount)).PublicRoomJoins == 1,
    "multi-person private voice uses the same timed allowance");
await privateHub.ExtendMyTime();
Check((await usage.GetTodayUsageAsync(privateAccount)).TimeExtensions == 1,
    "multi-person private voice supports time extensions");
var paidAccount = Guid.NewGuid();
await database.PatchRootAsync(new Dictionary<string, object?>
{
    [$"wallets/{paidAccount:N}"] = new FirebaseWalletRecord { Balance = 2 }
});
var paidRoom = presence.GetOrCreate(Guid.NewGuid(), true, false, null, false, 2);
paidRoom.Members["paid"] = new LiveMember("paid", "Paid", false, false, false, paidAccount);
presence.Track("paid", paidRoom.Id);
var paidHub = PublicHub("paid");
for (var index = 0; index < 10; index++)
{
    await paidHub.TakeSeat(0);
    if (index == 0)
    {
        for (var extension = 0; extension < 5; extension++) await paidHub.ExtendMyTime();
        Check(await wallet.GetBalanceAsync(paidAccount) == 2, "first five time extensions are free");
        try { await paidHub.ExtendMyTime(); throw new Exception("unconfirmed extension succeeded"); }
        catch (HubException) { Check(await wallet.GetBalanceAsync(paidAccount) == 2, "paid extension requires price confirmation"); }
        await paidHub.ExtendMyTime(1);
        Check(await wallet.GetBalanceAsync(paidAccount) == 1, "sixth time extension costs one gold");
    }
    await paidHub.LeaveSeat();
}
Check(await wallet.GetBalanceAsync(paidAccount) == 1, "first ten voice entries are free");
try { await paidHub.TakeSeat(0, 2); throw new Exception("incorrect voice price accepted"); }
catch (HubException) { Check(await wallet.GetBalanceAsync(paidAccount) == 1, "changed voice price does not debit"); }
await paidHub.TakeSeat(0, 1);
Check(await wallet.GetBalanceAsync(paidAccount) == 0, "eleventh voice entry costs one gold");
var paidExpiry = paidRoom.Members["paid"].ExpiresAt;
try { await paidHub.ExtendMyTime(1); throw new Exception("extension succeeded without gold"); }
catch (HubException)
{
    Check(paidRoom.Members["paid"].ExpiresAt == paidExpiry &&
          (await usage.GetTodayUsageAsync(paidAccount)).TimeExtensions == 6,
        "insufficient gold prevents a paid extension without changing the timer");
}
await paidHub.LeaveSeat();
try { await paidHub.TakeSeat(0, 1); throw new Exception("voice entry succeeded without gold"); }
catch (HubException)
{
    Check(paidRoom.Members["paid"].SeatIndex is null &&
          (await usage.GetTodayUsageAsync(paidAccount)).PublicRoomJoins == 11,
        "insufficient gold prevents another paid voice entry");
}
handler.FailNextPutPath = $"rooms/{created.Id:N}";
try
{
    await roomsController.SetClosed(created.Id, new(true), default);
    throw new Exception("failed database write was not surfaced");
}
catch (HttpRequestException)
{
    Check(!publicLive.IsClosed && presence.ForConnection("visitor") == publicLive &&
          publicLive.Members.ContainsKey("visitor"), "failed closure preserves active room");
}
await publicLive.ActivityChange.WaitAsync();
var closing = roomsController.SetClosed(created.Id, new(true), default);
await Task.Delay(50);
Check(!closing.IsCompleted, "closure waits for a join or activity to finish");
publicLive.ActivityChange.Release();
Check(await closing is NoContentResult && publicLive.IsClosed && presence.ForConnection("visitor") is null &&
      hub.Proxy.Events.Contains("roomClosed") && hub.GroupsRemoved.Contains("visitor"), "closing disconnects and notifies occupants");
Check(await rooms.GetByCodeAsync(created.JoinCode) is null &&
      !(await rooms.GetPublicRoomsAsync()).Any(room => room.Id == created.Id), "closed room cannot be entered or listed");
var list = (AdminPublicRoom[])((OkObjectResult)await roomsController.List(default)).Value!;
Check(list.Any(room => room.Id == created.Id && room.IsClosed), "admin can see closed room");
Check(await roomsController.SetClosed(created.Id, new(false), default) is NoContentResult && !publicLive.IsClosed &&
      await rooms.GetByCodeAsync(created.JoinCode) is not null, "admin can reopen room with the same code");
publicLive.Members["visitor"] = new LiveMember("visitor", "Visitor", false, false, false);
presence.Track("visitor", created.Id);
hub.GroupsRemoved.Clear();
hub.Proxy.FailNextSend = true;
try
{
    await roomsController.SetClosed(created.Id, new(true), default);
    throw new Exception("failed closure notification was not surfaced");
}
catch (IOException)
{
    Check(publicLive.IsClosed && presence.ForConnection("visitor") is null && hub.GroupsRemoved.Contains("visitor"),
        "notification failure still removes room group members");
}
Check(await roomsController.SetClosed(created.Id, new(false), default) is NoContentResult, "room reopens after notification failure");
var seed = (await rooms.GetPublicRoomsAsync()).First(room => room.JoinCode == "PUB001");
await roomsController.SetClosed(seed.Id, new(true), default);
Check(!(await rooms.GetPublicRoomsAsync()).Any(room => room.Id == seed.Id), "closed built-in room is hidden from the lobby");
await roomsController.SetClosed(seed.Id, new(false), default);
Check((await rooms.GetPublicRoomsAsync()).Any(room => room.Id == seed.Id), "built-in room can be reopened");
As(roomsController, other);
Check(await roomsController.SetClosed(created.Id, new(true), default) is ForbidResult &&
      await rooms.GetByCodeAsync(created.JoinCode) is not null, "non-admin cannot close a public room");

var secondFriend = Guid.NewGuid();
var oneWayFriend = Guid.NewGuid();
var olderMessage = new DirectMessageDto(Guid.NewGuid(), other, admin, "Other", "Older", 10);
var sentMessage = new DirectMessageDto(Guid.NewGuid(), admin, other, "Me", "Latest", 30);
var laterMessage = new DirectMessageDto(Guid.NewGuid(), other, admin, "Other", "Later", 40);
string ConversationPath(Guid first, Guid second) =>
    first.CompareTo(second) < 0 ? $"directMessages/{first:N}_{second:N}" : $"directMessages/{second:N}_{first:N}";
await database.PatchRootAsync(new Dictionary<string, object?>
{
    [$"friendships/{admin:N}/{other:N}"] = true,
    [$"friendships/{other:N}/{admin:N}"] = true,
    [$"friendships/{admin:N}/{secondFriend:N}"] = true,
    [$"friendships/{secondFriend:N}/{admin:N}"] = true,
    [$"friendships/{admin:N}/{oneWayFriend:N}"] = true,
    [ConversationPath(admin, other)] = new FirebaseDirectConversationRecord
    {
        Messages = [
            olderMessage,
            sentMessage
        ]
    },
    [ConversationPath(admin, secondFriend)] = new FirebaseDirectConversationRecord
    {
        Messages = [new DirectMessageDto(Guid.NewGuid(), secondFriend, admin, "Friend", "Hello", 20)]
    },
    [ConversationPath(admin, oneWayFriend)] = new FirebaseDirectConversationRecord
    {
        Messages = [new DirectMessageDto(Guid.NewGuid(), oneWayFriend, admin, "Former friend", "Private", 40)]
    }
});
var messagesController = new MessagesController(database, hub, socialFeatures,
    new SocialOperations(database, wallet, hub, socialFeatures), moderation);
As(messagesController, admin);
Check(await messagesController.React(other, olderMessage.Id, new("😮")) is OkObjectResult &&
      await messagesController.React(other, olderMessage.Id, new("invalid")) is BadRequestObjectResult &&
      await messagesController.React(oneWayFriend, olderMessage.Id, new("😮")) is ForbidResult,
    "direct reactions validate emoji and friendship");
As(messagesController, other);
Check(await messagesController.React(admin, olderMessage.Id, new("🥲")) is OkObjectResult,
    "both participants can react to a direct message");
As(messagesController, admin);
var directReactions = ((DirectMessagesPage)((OkObjectResult)(await messagesController.Get(other)).Result!).Value!)
    .Messages.Single(message => message.Id == olderMessage.Id).Reactions!;
Check(directReactions[admin.ToString("N")] == "😮" && directReactions[other.ToString("N")] == "🥲",
    "direct reactions persist for both participants");
await socialFeatures.SetAsync(SocialFeatureSettings.Messages, false);
Check((await messagesController.Send(other, new("blocked"))).Result is ConflictObjectResult &&
      (await messagesController.Get(other)).Result is OkObjectResult &&
      (await messagesController.List()).Result is OkObjectResult,
    "disabled messages cannot be sent but history remains readable");
await socialFeatures.SetAsync(SocialFeatureSettings.Messages, true);
var summaries = (DirectConversationSummary[])((OkObjectResult)(await messagesController.List()).Result!).Value!;
Check(summaries.Length == 2 && summaries[0].FriendId == other && summaries[0].LastMessage.Text == "Latest" &&
      summaries[0].LastMessage.FromAccountId == admin && summaries[1].FriendId == secondFriend &&
      summaries.All(summary => summary.HasUnread),
    "conversation summaries contain latest messages in order and exclude non-friends");

await database.UpdateAsync<FirebaseDirectConversationRecord>(ConversationPath(admin, other), conversation =>
{
    conversation.Messages.Add(laterMessage);
    return conversation;
});
var readEventsBefore = hub.Proxy.Events.Count(name => name == "directMessagesRead");
var firstRead = (DirectMessagesRead)((OkObjectResult)(await messagesController.MarkRead(other, new(olderMessage.Id))).Result!).Value!;
Check(firstRead.Receipts.Length == 1 && firstRead.Receipts[0].MessageId == olderMessage.Id &&
      hub.Proxy.Events.Count(name => name == "directMessagesRead") == readEventsBefore + 2,
    "reading through a message sends receipts to both accounts");
var history = ((DirectMessagesPage)((OkObjectResult)(await messagesController.Get(other)).Result!).Value!).Messages;
Check(history.Single(message => message.Id == olderMessage.Id).SeenAt == firstRead.Receipts[0].SeenAt &&
      history.Single(message => message.Id == laterMessage.Id).SeenAt is null &&
      history.Single(message => message.Id == sentMessage.Id).SeenAt is null,
    "reading an earlier incoming message leaves later and outgoing messages unchanged");
summaries = (DirectConversationSummary[])((OkObjectResult)(await messagesController.List()).Result!).Value!;
Check(summaries.Length == 2 && summaries.All(summary => summary.HasUnread),
    "a later message and another sender remain unread");
var repeatedRead = (DirectMessagesRead)((OkObjectResult)(await messagesController.MarkRead(other, new(olderMessage.Id))).Result!).Value!;
Check(repeatedRead.Receipts.Single().SeenAt == firstRead.Receipts.Single().SeenAt,
    "repeated reading preserves the original seen time");
Check((await messagesController.MarkRead(other, new(sentMessage.Id))).Result is NotFoundObjectResult &&
      (await messagesController.MarkRead(oneWayFriend, new(Guid.NewGuid()))).Result is ForbidResult,
    "users cannot mark outgoing or non-friend messages as read");
await messagesController.MarkRead(other, new(laterMessage.Id));
summaries = (DirectConversationSummary[])((OkObjectResult)(await messagesController.List()).Result!).Value!;
Check(!summaries.Single(summary => summary.FriendId == other).HasUnread &&
      summaries.Single(summary => summary.FriendId == secondFriend).HasUnread,
    "reading one conversation does not clear another sender");
await database.UpdateAsync<FirebaseDirectConversationRecord>(ConversationPath(admin, other), conversation =>
{
    for (var index = 0; index < 22; index++)
        conversation.Messages.Add(new DirectMessageDto(Guid.NewGuid(), index % 2 == 0 ? other : admin,
            index % 2 == 0 ? admin : other, index % 2 == 0 ? "Other" : "Me", $"Page {index}", 50 + index));
    return conversation;
});
var latestPage = (DirectMessagesPage)((OkObjectResult)(await messagesController.Get(other)).Result!).Value!;
var previousPage = (DirectMessagesPage)((OkObjectResult)(await messagesController.Get(other, latestPage.Messages[0].Id)).Result!).Value!;
var oldestPage = (DirectMessagesPage)((OkObjectResult)(await messagesController.Get(other, previousPage.Messages[0].Id)).Result!).Value!;
Check(latestPage.Messages.Count == 10 && latestPage.Messages[0].Text == "Page 12" && latestPage.HasMore &&
      previousPage.Messages.Count == 10 && previousPage.Messages[0].Text == "Page 2" && previousPage.HasMore &&
      oldestPage.Messages.Count == 5 && oldestPage.Messages[0].Text == "Older" && !oldestPage.HasMore,
    "direct-message history returns the latest ten messages and stable ten-message older pages");
Check((await messagesController.Get(other, Guid.NewGuid())).Result is NotFoundObjectResult,
    "an unknown history cursor is rejected");
var deletableMessage = latestPage.Messages.Last();
Check(await messagesController.Delete(other, deletableMessage.Id) is NoContentResult,
    "a sender can soft-delete their own direct message");
var storedDeletedMessage = (await database.GetAsync<FirebaseDirectConversationRecord>(ConversationPath(admin, other)))!
    .Messages.Single(message => message.Id == deletableMessage.Id);
As(messagesController, other);
var deletedMessageForUser = ((DirectMessagesPage)((OkObjectResult)(await messagesController.Get(admin)).Result!).Value!)
    .Messages.Single(message => message.Id == deletableMessage.Id);
As(messagesController, admin);
var deletedMessageForAdmin = ((DirectMessagesPage)((OkObjectResult)(await messagesController.Get(other)).Result!).Value!)
    .Messages.Single(message => message.Id == deletableMessage.Id);
Check(storedDeletedMessage is { IsDeleted: true, Text: "Page 21" } &&
      deletedMessageForUser is { IsDeleted: true, Text: "" } &&
      deletedMessageForAdmin is { IsDeleted: true, Text: "Page 21" },
    "deleted direct messages remain visible to admins while other users receive a tombstone");

var avatarController = new AvatarVisibilityController(avatars, moderation, hub, socialFeatures, roomThemes);
As(avatarController, other);
Check(await avatarController.Remove("mushroom", default) is ForbidResult,
    "non-admin cannot remove avatars");
Check(await avatarController.AddGroup(new("Unauthorized", null), default) is ForbidResult &&
      await avatarController.SetGroupOrder(new(["general"]), default) is ForbidResult &&
      await avatarController.SetOptions("bee", new("general", 1), default) is ForbidResult,
    "non-admin cannot change avatar groups or prices");
As(avatarController, admin);
Check((await avatars.GetGroupsAsync()).GetValueOrDefault("general") == "Genel" &&
      !(await avatars.GetGroupsAsync()).ContainsKey("togetherly-crew") &&
      (await avatars.GetOptionsAsync())["night-explorer"].ThemeId == "night-lounge" &&
      (await avatars.GetOptionsAsync())["night-explorer-woman"].ThemeId == "night-lounge" &&
      await avatars.GetPriceAsync("aurora-fox") == 0,
    "the initial catalog has free avatars and both night explorer packages without the removed Togetherly Crew group");
var addedAvatarGroup = (OkObjectResult)await avatarController.AddGroup(new("Koleksiyon", null), default);
var avatarGroupId = JsonSerializer.SerializeToElement(addedAvatarGroup.Value).GetProperty("id").GetString()!;
Check(await avatarController.RenameGroup(avatarGroupId, new("Özel Koleksiyon", null), default) is OkObjectResult &&
      (await avatars.GetGroupsAsync())[avatarGroupId] == "Özel Koleksiyon" &&
      await avatarController.AddGroup(new("Özel Koleksiyon", null), default) is ConflictObjectResult &&
      await avatarController.AddGroup(new(" ", null), default) is BadRequestObjectResult,
    "avatar groups can be created and renamed but duplicate or empty names are rejected");
async Task<string[]> AvatarCatalogGroupIds() => JsonSerializer.SerializeToElement(((OkObjectResult)await avatarController.GetCatalog(default)).Value)
    .GetProperty("groups").EnumerateArray().Select(group => group.GetProperty("id").GetString()!).ToArray();
Check((await AvatarCatalogGroupIds()).SequenceEqual(["general", avatarGroupId]),
    "avatar groups retain the original default ordering before customization");
Check(await avatarController.SetGroupOrder(new([avatarGroupId, avatarGroupId]), default) is BadRequestObjectResult &&
      await avatarController.SetGroupOrder(new(["general"]), default) is BadRequestObjectResult &&
      await avatarController.SetGroupOrder(new(["general", "missing"]), default) is BadRequestObjectResult &&
      await avatarController.SetGroupOrder(new(null), default) is BadRequestObjectResult,
    "avatar group ordering rejects duplicate, incomplete, unknown and missing groups");
Check(await avatarController.SetGroupOrder(new([avatarGroupId, "general"]), default) is NoContentResult &&
      (await AvatarCatalogGroupIds()).SequenceEqual([avatarGroupId, "general"]) &&
      hub.Proxy.Events.Contains("avatarSettingsChanged"),
    "avatar group ordering persists in the public catalog and notifies connected clients");
var nextAvatarGroup = (OkObjectResult)await avatarController.AddGroup(new("Yeni Koleksiyon", true), default);
var nextAvatarGroupId = JsonSerializer.SerializeToElement(nextAvatarGroup.Value).GetProperty("id").GetString()!;
Check((await AvatarCatalogGroupIds()).SequenceEqual([avatarGroupId, "general", nextAvatarGroupId]) &&
      await avatarController.SetGroupOrder(new([avatarGroupId, "general"]), default) is BadRequestObjectResult,
    "new groups follow the saved order and stale reorder requests cannot omit them");
Check(await avatarController.SetOptions("bee", new("missing", 3), default) is BadRequestObjectResult &&
      await avatarController.SetOptions("bee", new("general", -1), default) is BadRequestObjectResult &&
      await avatarController.SetOptions("bee", new("general", 1000001), default) is BadRequestObjectResult &&
      await avatarController.SetOptions("bee", new("general", 3, "missing"), default) is BadRequestObjectResult &&
      await avatarController.SetOptions("unknown", new("general", 3), default) is BadRequestObjectResult,
    "avatar settings reject unknown groups, themes, avatars and invalid prices");
var packageOwner = Guid.NewGuid();
await database.TryCreateAsync($"accounts/{packageOwner:N}", new FirebaseAccountRecord(
    packageOwner, "", "", "Package owner", "", 0, AvatarId: "night-explorer"));
As(themeController, admin);
await themeController.SetOptions("night-lounge", new(20, 1), default);
var packageRoom = await rooms.CreateAsync(new CreateRoomRequest("Package", "Package owner", packageOwner));
Check(packageRoom.ThemeId == "night-lounge" &&
      (await rooms.GetAsync(packageRoom.Id, packageOwner))!.ThemeId == "night-lounge" &&
      await themePayments.QuoteAsync(packageRoom.Id, "theme-night-lounge", false) == 0,
    "a selected package avatar applies its theme to the persisted room without a separate charge");
await database.UpdateAsync<FirebaseAccountRecord>($"accounts/{packageOwner:N}", account => account with { AvatarId = "night-explorer-woman" });
var publicPackageRoom = await rooms.CreateAsync(new CreateRoomRequest("Public package", "Package owner", packageOwner, IsPublic: true));
Check(publicPackageRoom.ThemeId == "night-lounge", "both package avatars apply their theme to user-owned public rooms");
Check(await avatarController.SetOptions("night-explorer-woman", new("general", 5, "aurora"), default) is OkObjectResult,
    "an admin can change an avatar's package theme");
var changedPackageRoom = await rooms.CreateAsync(new CreateRoomRequest("Changed package", "Package owner", packageOwner));
Check(changedPackageRoom.ThemeId == "aurora", "new rooms use the admin's updated package mapping");
Check(await avatarController.SetOptions("night-explorer-woman", new("general", 5), default) is OkObjectResult,
    "an admin can remove an avatar's package theme");
var noPackageRoom = await rooms.CreateAsync(new CreateRoomRequest("No package", "Package owner", packageOwner));
Check(noPackageRoom.ThemeId is null, "an explicitly removed mapping does not restore the default");
await avatarController.SetOptions("night-explorer-woman", new("general", 0, "night-lounge"), default);
await database.PatchRootAsync(new Dictionary<string, object?> { ["settings/roomThemes/removed/night-lounge"] = true });
var removedPackageRoom = await rooms.CreateAsync(new CreateRoomRequest("Removed theme", "Package owner", packageOwner));
Check(removedPackageRoom.ThemeId is null, "removed themes are not applied to new rooms");
await database.PatchRootAsync(new Dictionary<string, object?> { ["settings/roomThemes/removed/night-lounge"] = null });
await themeController.SetOptions("night-lounge", new(0, 15), default);
var validPng = Convert.FromBase64String("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lWQAAAAASUVORK5CYII=");
var maxDimensionPng = validPng.ToArray();
System.Buffers.Binary.BinaryPrimitives.WriteUInt32BigEndian(maxDimensionPng.AsSpan(16, 4), 2048);
System.Buffers.Binary.BinaryPrimitives.WriteUInt32BigEndian(maxDimensionPng.AsSpan(20, 4), 2048);
var oversizedDimensionPng = maxDimensionPng.ToArray();
System.Buffers.Binary.BinaryPrimitives.WriteUInt32BigEndian(oversizedDimensionPng.AsSpan(16, 4), 2049);
Check(AvatarImageValidator.TryGetContentType(validPng, out var avatarContentType) && avatarContentType == "image/png" &&
      AvatarImageValidator.TryGetContentType(maxDimensionPng, out _) &&
      !AvatarImageValidator.TryGetContentType(oversizedDimensionPng, out _) &&
      !AvatarImageValidator.TryGetContentType(Encoding.UTF8.GetBytes("<svg/>"), out _),
    "avatar uploads accept raster images up to 2048 pixels and reject oversized images and SVG");
var avatarUploadFile = new FormFile(new MemoryStream(validPng), 0, validPng.Length, "image", "avatar.png")
{
    Headers = new HeaderDictionary(),
    ContentType = "image/png",
};
As(avatarController, other);
Check(await avatarController.Add("Yüklenen", avatarUploadFile, default) is ForbidResult,
    "non-admin cannot upload avatars");
As(avatarController, admin);
var avatarUploadResult = (CreatedAtActionResult)await avatarController.Add("Yüklenen", avatarUploadFile, default);
var uploadedAvatarId = (string)avatarUploadResult.RouteValues!["avatarId"]!;
Check(await avatars.IsSelectableAsync(uploadedAvatarId), "uploaded avatar is selectable");
As(avatarController, other);
Check(await avatarController.Rename(uploadedAvatarId, new("Yeni isim"), default) is ForbidResult,
    "non-admin cannot rename uploaded avatars");
As(avatarController, admin);
Check(await avatarController.Rename(uploadedAvatarId, new(" x "), default) is BadRequestObjectResult &&
      await avatarController.Rename("upload-00000000000000000000000000000000", new("Yeni isim"), default) is NotFoundObjectResult,
    "avatar renaming validates name length and rejects unknown uploaded avatars");
Check(await avatarController.Rename(uploadedAvatarId, new("  Yeni isim  "), default) is OkObjectResult
      { Value: { } renamedAvatar } &&
      (string?)renamedAvatar.GetType().GetProperty("Name")?.GetValue(renamedAvatar) == "Yeni isim" &&
      (await avatars.GetCustomAvatarAsync(uploadedAvatarId))?.Name == "Yeni isim",
    "admins can rename uploaded avatars and the new name is persisted");
Check(await avatars.GetPriceAsync(uploadedAvatarId) == 0 &&
      await avatarController.SetOptions(uploadedAvatarId, new(avatarGroupId, 7), default) is OkObjectResult &&
      await avatars.GetPriceAsync(uploadedAvatarId) == 7 &&
      (await avatars.GetOptionsAsync())[uploadedAvatarId].GroupId == avatarGroupId,
    "uploaded avatars start free and support individual prices and groups");
var uploadedAvatarImage = (FileContentResult)await avatarController.GetCustomAvatarImage(uploadedAvatarId, default);
Check(uploadedAvatarImage.ContentType == "image/png" && uploadedAvatarImage.FileContents.SequenceEqual(validPng),
    "uploaded avatar image can be served");
var uploadedAvatarAccount = Guid.NewGuid();
await database.TryCreateAsync($"accounts/{uploadedAvatarAccount:N}", new FirebaseAccountRecord(
    uploadedAvatarAccount, "", "", "Uploaded", "", 0, AvatarId: uploadedAvatarId));
var uploadedAvatarHub = ManagedHub("uploaded-avatar-test", uploadedAvatarAccount);
uploadedAvatarHub.Context = new TestContext("uploaded-avatar-test", new ClaimsPrincipal(new ClaimsIdentity([
    new Claim(ClaimTypes.NameIdentifier, uploadedAvatarAccount.ToString()), new Claim("username_unique", "true"),
    new Claim("avatar_id", uploadedAvatarId)
], "test")));
var uploadedSnapshot = await uploadedAvatarHub.JoinRoom(created.JoinCode, "Uploaded");
Check(uploadedSnapshot.Members.Single(member => member.ConnectionId == "uploaded-avatar-test").AvatarId == uploadedAvatarId,
    "uploaded avatars remain visible when entering a room");
await uploadedAvatarHub.LeaveRoom();
await avatarController.SetOptions(uploadedAvatarId, new("general", 0), default);
var freeUploadedSnapshot = await uploadedAvatarHub.JoinRoom(created.JoinCode, "Uploaded");
Check(freeUploadedSnapshot.Members.Single(member => member.ConnectionId == "uploaded-avatar-test").AvatarId == uploadedAvatarId,
    "free uploaded avatars remain visible when reentering a room");
await uploadedAvatarHub.LeaveRoom();
Check(await avatarController.Remove(uploadedAvatarId, default) is OkObjectResult &&
      !await avatars.IsSelectableAsync(uploadedAvatarId) &&
      (await database.GetAsync<FirebaseAccountRecord>($"accounts/{uploadedAvatarAccount:N}"))?.AvatarId == "default-profile",
    "removing an uploaded avatar deletes it and resets users");
Check(await avatarController.Remove("default-profile", default) is BadRequestObjectResult &&
      await avatarController.Remove("unknown", default) is BadRequestObjectResult,
    "system default and unknown avatars cannot be removed");
var authPolicy = (EnableRateLimitingAttribute)Attribute.GetCustomAttribute(typeof(AuthController), typeof(EnableRateLimitingAttribute))!;
Check(authPolicy.PolicyName == "account-auth" &&
      new[] { nameof(AuthController.Me), nameof(AuthController.GetUpdateNotesSeen), nameof(AuthController.MarkUpdateNotesSeen),
          nameof(AuthController.OwnedAvatars), nameof(AuthController.PurchaseAvatar), nameof(AuthController.ChangeAvatar) }
          .All(name => Attribute.GetCustomAttribute(typeof(AuthController).GetMethod(name)!, typeof(EnableRateLimitingAttribute))
              is EnableRateLimitingAttribute { PolicyName: "account-profile" }) &&
      Attribute.GetCustomAttribute(typeof(AuthController).GetMethod(nameof(AuthController.Login))!, typeof(EnableRateLimitingAttribute)) is null &&
      Attribute.GetCustomAttribute(typeof(AuthController).GetMethod(nameof(AuthController.Recover))!, typeof(EnableRateLimitingAttribute)) is null,
    "routine profile and avatar requests use a separate limiter while login and recovery remain protected");
var affectedAvatarAccount = Guid.NewGuid();
var unaffectedAvatarAccount = Guid.NewGuid();
await database.TryCreateAsync($"accounts/{affectedAvatarAccount:N}", new FirebaseAccountRecord(
    affectedAvatarAccount, "", "", "Affected", "", 0, AvatarId: "mushroom"));
await database.TryCreateAsync($"accounts/{unaffectedAvatarAccount:N}", new FirebaseAccountRecord(
    unaffectedAvatarAccount, "", "", "Unaffected", "", 0, AvatarId: "bee"));
handler.FailNextPutPath = $"accounts/{affectedAvatarAccount:N}";
try { await avatarController.Remove("mushroom", default); throw new Exception("avatar migration failure was hidden"); }
catch (HttpRequestException) { }
Check(!await avatars.IsSelectableAsync("mushroom") && hub.Proxy.Events.Contains("avatarRemoved"),
    "removed avatars are blocked and announced even if account migration fails");
Check(await avatarController.Remove("mushroom", default) is OkObjectResult &&
      (await database.GetAsync<FirebaseAccountRecord>($"accounts/{affectedAvatarAccount:N}"))?.AvatarId == "default-profile" &&
      (await database.GetAsync<FirebaseAccountRecord>($"accounts/{unaffectedAvatarAccount:N}"))?.AvatarId == "bee",
    "retry resets affected accounts while preserving other selections");
try { await publicPlayerHub.SetAvatar("mushroom"); throw new Exception("removed avatar was selectable in room"); }
catch (HubException) { Console.WriteLine("PASS removed avatars cannot be selected in a room"); }
var authDailyLoginNotifications = new AdminDailyLoginNotifications(database, moderation, testPushQueue,
    NullLogger<AdminDailyLoginNotifications>.Instance);
var disabledIpBans = new IpBanService(database, config, hub, new TestPrivateCallHubContext(), NullLogger<IpBanService>.Instance);
var deviceBans = new DeviceBanService(database, config, hub, new TestPrivateCallHubContext(), NullLogger<DeviceBanService>.Instance);
var testDevice = new string('a', 64);
var authController = new AuthController(database, new PasswordHasher<Account>(), new UsernameRegistry(database), wallet,
    avatars, socialFeatures, moderation, authDailyLoginNotifications, deviceBans)
{ ControllerContext = new ControllerContext { HttpContext = new DefaultHttpContext() } };
authController.HttpContext.Request.Headers["X-Device-Id"] = testDevice;
Check(authController.CreateGuestSession() is ObjectResult { StatusCode: 410 },
    "guest profile creation is disabled");
Check((await authController.Register(new RegisterRequest(
    "underage-confirmation@example.invalid", "long-test-password", "TestUser321"))).Result is BadRequestObjectResult,
    "registration requires explicit 18+ confirmation");
Check((await authController.Register(new RegisterRequest(
    null, "long-test-password", "NoEmailUser123", true, "different-password"))).Result is BadRequestObjectResult,
    "registration rejects a mismatched password confirmation");
var emailFreeRequest = JsonSerializer.Deserialize<RegisterRequest>(
    """{"password":"long-test-password","displayName":"NoEmailUser123","isAdultConfirmed":true,"confirmPassword":"long-test-password"}""",
    new JsonSerializerOptions(JsonSerializerDefaults.Web))!;
var emailFreeResponse = (AuthResponse)((OkObjectResult)(await authController.Register(emailFreeRequest)).Result!).Value!;
Check((await authDailyLoginNotifications.GetCurrentAsync(admin, default)).Notifications
        .Count(notification => notification.AccountId == emailFreeResponse.Account.Id) == 1,
    "successful registration records the member's first login notification for the current noon-to-noon period");
Check(emailFreeResponse.Account.Email == "" &&
      (await authController.Login(new LoginRequest("noemailuser123", "long-test-password"))).Result is OkObjectResult,
    "members can register without email and sign in with a case-insensitive username");
var verifiedLogin = (AuthResponse)((OkObjectResult)(await authController.Login(
    new LoginRequest("noemailuser123", "long-test-password"))).Result!).Value!;
var verifiedSession = await database.GetAsync<FirebaseSessionRecord>($"sessions/{SessionTokens.Hash(verifiedLogin.Token)}");
Check(verifiedSession?.DeviceHash == SessionTokens.Hash(testDevice),
    "successful login stores the installation identifier hash in the session");
Check((await authDailyLoginNotifications.GetCurrentAsync(admin, default)).Notifications
        .Count(notification => notification.AccountId == emailFreeResponse.Account.Id) == 1,
    "a repeated login in the same notification period does not create another member badge");
var sessionClock = new TestClock { Now = new DateTimeOffset(2001, 1, 2, 8, 59, 0, TimeSpan.Zero) };
var sessionNotifications = new AdminDailyLoginNotifications(database, moderation, testPushQueue,
    NullLogger<AdminDailyLoginNotifications>.Instance, sessionClock);
var sessionAuthController = new AuthController(database, new PasswordHasher<Account>(), new UsernameRegistry(database),
    wallet, avatars, socialFeatures, moderation, sessionNotifications, deviceBans);
As(sessionAuthController, emailFreeResponse.Account.Id);
await sessionAuthController.Me();
await sessionAuthController.Me();
Check((await sessionNotifications.GetCurrentAsync(admin, default)).Notifications
        .Count(notification => notification.AccountId == emailFreeResponse.Account.Id) == 1,
    "an existing session records only one first-login notification before noon");
sessionClock.Now = sessionClock.Now.AddMinutes(1);
await sessionAuthController.Me();
Check((await sessionNotifications.GetCurrentAsync(admin, default)).Notifications
        .Count(notification => notification.AccountId == emailFreeResponse.Account.Id) == 1 &&
      (await sessionNotifications.GetUnseenNewMembersAsync(default)).Notifications
        .Any(notification => notification.AccountId == emailFreeResponse.Account.Id),
    "an existing session records a new first login after noon without clearing new-member notifications");
Check((await authController.Register(emailFreeRequest)).Result is ConflictObjectResult,
    "email-free registration rejects duplicate usernames");
var registeredResponse = (AuthResponse)((OkObjectResult)(await authController.Register(
    new RegisterRequest("registration-test@example.invalid", "long-test-password", "TestUser123", true, "long-test-password"))).Result!).Value!;
var deviceLastLogin = (await deviceBans.LastDeviceAsync(emailFreeResponse.Account.Id, default))!;
await deviceBans.CreateAsync(admin, emailFreeResponse.Account.Id, SessionTokens.Hash(new string('b', 64)),
    deviceLastLogin.SessionId, "device test", default);
Check((await authController.Login(new LoginRequest("registration-test@example.invalid", "wrong-password"))).Result is UnauthorizedObjectResult &&
      !await deviceBans.AccountBlockedAsync(registeredResponse.Account.Id, default),
    "incorrect credentials from a banned device cannot ban another account");
Check((await authController.Login(new LoginRequest("registration-test@example.invalid", "long-test-password"))).Result is ObjectResult { StatusCode: 403 } &&
      await deviceBans.AccountBlockedAsync(registeredResponse.Account.Id, default),
    "valid credentials from a banned device ban the other account");
await deviceBans.RemoveAccountAsync(registeredResponse.Account.Id, default);
Check(await deviceBans.DeviceBlockedAsync(SessionTokens.Hash(testDevice), default),
    "unbanning an account affected by a device leaves that device banned");
await deviceBans.RemoveAccountAsync(emailFreeResponse.Account.Id, default);
Check(!await deviceBans.DeviceBlockedAsync(SessionTokens.Hash(testDevice), default),
    "unbanning the original target also unbans the device");
Check((await authController.Register(new RegisterRequest(
    "invalid-referral@example.invalid", "long-test-password", "InvalidReferral1", true, "long-test-password", "NOTACODE"))).Result is BadRequestObjectResult,
    "registration rejects unknown referral codes");
var referredResponse = (AuthResponse)((OkObjectResult)(await authController.Register(new RegisterRequest(
    "referred-test@example.invalid", "long-test-password", "ReferredUser123", true, "long-test-password",
    registeredResponse.Account.FriendCode))).Result!).Value!;
var referralWallet = await database.GetAsync<FirebaseWalletRecord>($"wallets/{registeredResponse.Account.Id:N}");
Check(referralWallet?.Balance == 125 &&
      referralWallet.Transactions.ContainsKey($"referral:{referredResponse.Account.Id:N}") &&
      (await database.GetAsync<FirebaseAccountRecord>($"accounts/{referredResponse.Account.Id:N}"))?.ReferredByAccountId == registeredResponse.Account.Id,
    "a valid referral awards 25 gold once and records the referrer on the new account");
await authController.Login(new LoginRequest("referred-test@example.invalid", "long-test-password"));
Check((await database.GetAsync<FirebaseWalletRecord>($"wallets/{registeredResponse.Account.Id:N}"))?.Balance == 125,
    "logging in again does not duplicate a referral reward");
As(paymentsController, registeredResponse.Account.Id);
var referralWalletOverview = (WalletOverview)((OkObjectResult)(await paymentsController.GetWallet(default)).Result!).Value!;
Check(referralWalletOverview.ReferralCode == registeredResponse.Account.FriendCode &&
      referralWalletOverview.ReferralCount == 1 && referralWalletOverview.ReferralReward == 25,
    "wallet overview returns the member referral code, earned referrals and reward amount");
Check((await authController.Register(new RegisterRequest(
    "invalid-username@example.invalid", "long-test-password", "Invalid User", true, "long-test-password"))).Result is BadRequestObjectResult,
    "registration rejects usernames with spaces");
Check(!registeredResponse.Account.IsGuest &&
      (await authController.Login(new LoginRequest("registration-test@example.invalid", "long-test-password"))).Result is OkObjectResult,
    "username, email and password registration and login remain available");
var updateNotesVersion = "2026-12-20-pair-rooms";
As(authController, registeredResponse.Account.Id);
var initialUpdateNotes = (UpdateNotesStatusDto)((OkObjectResult)(await authController.GetUpdateNotesSeen(updateNotesVersion, default)).Result!).Value!;
Check(!initialUpdateNotes.Seen, "update notes have not been seen on a new account");
var markedUpdateNotes = (UpdateNotesStatusDto)((OkObjectResult)(await authController.MarkUpdateNotesSeen(
    new UpdateNotesSeenRequest(updateNotesVersion), default)).Result!).Value!;
Check(markedUpdateNotes.Seen &&
      ((UpdateNotesStatusDto)((OkObjectResult)(await authController.GetUpdateNotesSeen(updateNotesVersion, default)).Result!).Value!).Seen,
    "update-note dismissal persists to the user's account");
await authController.MarkUpdateNotesSeen(new UpdateNotesSeenRequest("older-version"), default);
Check(((UpdateNotesStatusDto)((OkObjectResult)(await authController.GetUpdateNotesSeen(updateNotesVersion, default)).Result!).Value!).Seen &&
      ((UpdateNotesStatusDto)((OkObjectResult)(await authController.GetUpdateNotesSeen("older-version", default)).Result!).Value!).Seen &&
      !((UpdateNotesStatusDto)((OkObjectResult)(await authController.GetUpdateNotesSeen("future-version", default)).Result!).Value!).Seen,
    "update-note versions are tracked independently without overwriting one another");
var secondUpdateNotesAccount = Guid.NewGuid();
await database.TryCreateAsync($"accounts/{secondUpdateNotesAccount:N}",
    new FirebaseAccountRecord(secondUpdateNotesAccount, "", "", "Second account", "", 0));
As(authController, secondUpdateNotesAccount);
Check(!((UpdateNotesStatusDto)((OkObjectResult)(await authController.GetUpdateNotesSeen(updateNotesVersion, default)).Result!).Value!).Seen,
    "update-note dismissal is isolated between user accounts");
Check((await authController.MarkUpdateNotesSeen(new UpdateNotesSeenRequest("bad.version"), default)).Result is BadRequestObjectResult &&
      (await authController.GetUpdateNotesSeen(" ", default)).Result is BadRequestObjectResult,
    "invalid update-note versions are rejected");
{
    var delegatedId = registeredResponse.Account.Id;
    var roleController = new ModerationController(database, rooms, moderation, presence, wallet, new UsernameRegistry(database), hub);
    var invisiblePresence = new RoomPresence();
    var invisibleHub = new TestHubContext();
    var invisibleController = new ModerationController(database, rooms, moderation, invisiblePresence, wallet,
        new UsernameRegistry(database), invisibleHub);
    var invisibleRoomId = Guid.NewGuid();
    await database.TryCreateAsync($"rooms/{invisibleRoomId:N}", new FirebaseRoomRecord
    {
        Id = invisibleRoomId, Name = "Invisible admin test", JoinCode = $"T{invisibleRoomId:N}"[..8], IsPublic = true
    });
    var invisibleRoom = invisiblePresence.GetOrCreate(invisibleRoomId, true, false, null, false);
    invisibleRoom.Members["invisible-admin"] = new LiveMember("invisible-admin", "Admin", false, false, false, admin);
    As(invisibleController, admin);
    Check((await invisibleController.SetInvisibleMode(new(true), default)).Result is OkObjectResult &&
          await moderation.IsInvisibleModeEnabledAsync(admin) &&
          invisibleRoom.Members["invisible-admin"].IsHiddenFromListeners &&
          invisibleHub.GroupEvents.Contains(($"room:{invisibleRoom.Id}", "memberUpdated")) &&
          ((ModerationAccessDto)((OkObjectResult)(await invisibleController.Me(default)).Result!).Value!).IsInvisible,
        "admin invisible mode persists and updates active room members");
    Check((await invisibleController.SetInvisibleMode(new(false), default)).Result is OkObjectResult &&
          !await moderation.IsInvisibleModeEnabledAsync(admin) &&
          !invisibleRoom.Members["invisible-admin"].IsHiddenFromListeners,
        "turning off admin invisible mode restores visibility in active rooms");
    Check((await invisibleController.SetInvisibleMode(new(true), default)).Result is OkObjectResult &&
          invisibleRoom.AdminBackgroundEnabled == false &&
          (await database.GetAsync<FirebaseRoomRecord>($"rooms/{invisibleRoomId:N}"))?.AdminBackgroundEnabled == false,
        "hiding the final visible primary admin restores the persisted room background");
    As(roleController, other);
    Check((await roleController.SetInvisibleMode(new(true), default)).Result is ForbidResult &&
          await roleController.SetAdministrator(new("registration-test@example.invalid", ["avatars"]), default) is ForbidResult &&
          await roleController.Administrators(default) is ForbidResult,
        "non-admins cannot change invisible mode or manage administrators");
    As(roleController, admin);
    Check(await roleController.SetAdministrator(new("registration-test@example.invalid", ["administrators"]), default) is ObjectResult { StatusCode: 410 },
        "legacy administrator assignment is disabled");
    await SetAdminFixtureAsync(database, delegatedId, "avatars");
    Check(await moderation.IsAdministratorAsync(delegatedId) && !moderation.IsAdmin(delegatedId) &&
          await moderation.CanAccessAdminMenuAsync(delegatedId, "avatars") &&
          !await moderation.CanAccessAdminMenuAsync(delegatedId, "gold") &&
          !await moderation.CanBanAsync(delegatedId),
        "admin role grants only the selected menu without granting root or ban rights");
    As(roleController, delegatedId);
    var delegatedAccess = (ModerationAccessDto)((OkObjectResult)(await roleController.Me(default)).Result!).Value!;
    Check(delegatedAccess.IsAdmin && !delegatedAccess.IsPrimaryAdmin && delegatedAccess.Menus.SequenceEqual(["avatars"]) &&
          await roleController.SetAdministrator(new("registration-test@example.invalid", ["gold"]), default) is ForbidResult &&
          await roleController.RemoveAdministrator(delegatedId, default) is ForbidResult &&
          (await roleController.Reports(default)).Result is ForbidResult,
        "delegated admins cannot elevate themselves or read unassigned sections");
    Check((await roleController.SetInvisibleMode(new(true), default)).Result is OkObjectResult &&
          ((ModerationAccessDto)((OkObjectResult)(await roleController.Me(default)).Result!).Value!).IsInvisible &&
          (await roleController.SetInvisibleMode(new(false), default)).Result is OkObjectResult,
        "delegated administrators can control their own invisible mode");
    As(avatarController, delegatedId);
    Check(await avatarController.Add("Test avatar", null, default) is BadRequestObjectResult,
        "assigned avatar menu reaches normal request validation");
    As(authController, delegatedId);
    foreach (var avatarId in new[] { "admin-gold", "admin-crimson", "admin-sovereign", "bee" })
        Check((await authController.ChangeAvatar(new(avatarId), default)).Result is OkObjectResult,
            "delegated administrators can select admin and regular portraits");
    await avatars.SaveOptionsAsync("aurora-fox", new("general", 13));
    var delegatedBalance = await wallet.GetBalanceAsync(delegatedId);
    Check((await authController.ChangeAvatar(new("aurora-fox"), default)).Result is OkObjectResult &&
          await wallet.GetBalanceAsync(delegatedId) == delegatedBalance &&
          (await database.GetAsync<FirebaseAccountRecord>($"accounts/{delegatedId:N}")) is
              { AvatarId: "aurora-fox", TemporaryAvatar: true } &&
          !(await wallet.GetAvatarWalletAsync(delegatedId)).OwnedAvatars.ContainsKey("aurora-fox"),
        "delegated administrators can select paid avatars without paying or gaining permanent ownership");
    await database.DeleteAsync("settings/avatarOptions/aurora-fox");
    Check(await moderation.CanSelectAvatarAsync(admin, "admin-sovereign") &&
          await moderation.CanSelectAvatarAsync(admin, "admin-gold") &&
          await moderation.CanSelectAvatarAsync(admin, "admin-crimson") &&
          await moderation.CanSelectAvatarAsync(admin, "bee") &&
          await moderation.CanSelectAvatarAsync(delegatedId, "upload-0123456789abcdef0123456789abcdef"),
        "primary and delegated administrators can select regular, admin-only, and uploaded avatars");
    As(roleController, admin);
    await SetAdminFixtureAsync(database, delegatedId, "members", "ban");
    Check(!await moderation.CanAccessAdminMenuAsync(delegatedId, "avatars") &&
          await moderation.CanAccessAdminMenuAsync(delegatedId, "members") &&
          await moderation.MaximumBanMinutesAsync(delegatedId) == 1440,
        "permission edits revoke old menus and enable new menus immediately");
    As(avatarController, delegatedId);
    Check(await avatarController.Add("Test avatar", null, default) is ForbidResult,
        "revoked menu is rejected on the next request");
    Check(await roleController.RemoveAdministrator(admin, default) is ObjectResult { StatusCode: 410 } &&
          await moderation.IsAdministratorAsync(admin),
        "configured root administrators cannot be removed");
    var customRolesController = new AdminCustomRolesController(database, moderation);
    As(customRolesController, admin);
    Check(await customRolesController.SetAccountRoles(delegatedId, new([]), default) is NoContentResult &&
          !await moderation.IsAdministratorAsync(delegatedId) &&
          !await moderation.CanAccessAdminMenuAsync(delegatedId, "members") &&
          (await moderation.GetProtectedAdminAccountsAsync()).Contains(delegatedId),
        "removing admin status immediately revokes access and preserves activity privacy");
    Check((await authController.ChangeAvatar(new("admin-gold"), default)).Result is ObjectResult { StatusCode: 403 },
        "non-admin cannot reselect an owned admin portrait");
    await authController.ChangeAvatar(new("bee"), default);
    As(avatarController, admin);
}
await CheckPublicAccountModeration();
async Task CheckPublicAccountModeration()
{
    foreach (var hours in new[] { 1, 3, 6, 12 })
    {
        var before = DateTimeOffset.UtcNow.AddHours(hours).ToUnixTimeMilliseconds();
        var expiry = ModerationService.PublicBanExpiry(hours, null);
        Check(expiry >= before && expiry <= DateTimeOffset.UtcNow.AddHours(hours).ToUnixTimeMilliseconds(),
            "public account bans support each hourly option");
    }
    Check(ModerationService.PublicBanExpiry(null, 10000) > DateTimeOffset.UtcNow.AddDays(9999).ToUnixTimeMilliseconds(),
        "public account bans have no short policy limit on custom days");
    foreach (var duration in new (int? Hours, int? Days)[] { (null, null), (1, 1), (2, null), (null, 0), (null, -1), (null, int.MaxValue) })
    {
        try { ModerationService.PublicBanExpiry(duration.Hours, duration.Days); throw new Exception("Invalid ban duration accepted"); }
        catch (ArgumentException) { }
    }
    As(roomsController, admin);
    var room = (AdminPublicRoom)((OkObjectResult)await roomsController.Create(new("Account ban test", 4))).Value!;
    var testPresence = new RoomPresence();
    var live = testPresence.GetOrCreate(room.Id, true, false, null, false, 4);
    var target = Guid.NewGuid();
    var unaffected = Guid.NewGuid();
    var privateLive = testPresence.GetOrCreate(Guid.NewGuid(), false, false, target, true);
    foreach (var (connection, account) in new[] { ("ban-admin", admin), ("ban-target", target), ("ban-other", unaffected) })
    {
        live.Members[connection] = new LiveMember(connection, connection, false, false, false, account);
        testPresence.Track(connection, live.Id);
    }
    live.Members["ban-other-admin"] = new LiveMember("ban-other-admin", "Another admin", false, false, false, admin);
    testPresence.Track("ban-other-admin", live.Id);
    privateLive.Members["ban-private"] = new LiveMember("ban-private", "Private", false, false, false, target);
    testPresence.Track("ban-private", privateLive.Id);
    RoomHub TestBanHub(string connection, Guid account) => new(rooms, testPresence, usage, wallet, moderation, games,
        tabooCards, avatars, privateCalls, socialFeatures, activityPayments, okey101Settings, okey101Matchmaking, durationPolicy)
    {
        Context = new TestContext(connection, new ClaimsPrincipal(new ClaimsIdentity([
            new Claim(ClaimTypes.NameIdentifier, account.ToString()), new Claim("username_unique", "true")], "test"))),
        Clients = new TestCallerClients(hub.Proxy),
        Groups = hub.Groups,
    };
    try { await TestBanHub("ban-other", unaffected).BanPublicMember("ban-target", 1, null, "Test reason"); throw new Exception("Non-admin ban accepted"); }
    catch (HubException) { }
    try { await TestBanHub("ban-admin", admin).BanPublicMember("ban-admin", 1, null, "Test reason"); throw new Exception("Self ban accepted"); }
    catch (HubException) { }
    var expiryAt = await TestBanHub("ban-admin", admin).BanPublicMember("ban-target", null, 30, "Test reason");
    Check(await moderation.IsBannedAsync(target) && !await moderation.IsBannedAsync(unaffected) &&
          !live.Members.ContainsKey("ban-target") && testPresence.ForConnection("ban-target") is null &&
          live.Members.ContainsKey("ban-other") && privateLive.Members.ContainsKey("ban-private") &&
          testPresence.ForConnection("ban-private") == privateLive,
        "account bans forcibly remove only the selected account's public membership, preserving private rooms and others");
    Check((await moderation.BanPublicAccountAsync(target, admin, "Shorter reason",
        DateTimeOffset.UtcNow.AddHours(1).ToUnixTimeMilliseconds())).ExpiresAt == expiryAt,
        "shorter account bans cannot reduce an existing longer ban");
    try { await TestBanHub("ban-rejoin", target).JoinRoom(room.JoinCode, "Target"); throw new Exception("Banned account rejoined public room"); }
    catch (HubException) { }
    await TestBanHub("ban-admin", admin).KickMember("ban-other");
    Check(!live.Members.ContainsKey("ban-other") && !await moderation.IsBannedAsync(unaffected),
        "public administrator kick removes a member without creating a ban");
    try { await TestBanHub("ban-admin", admin).KickMember("ban-other-admin"); throw new Exception("Admin target was kicked"); }
    catch (HubException) { }
    Check(live.Members.ContainsKey("ban-other-admin"), "administrator accounts cannot be kicked from a room");

    var roleAdmin = Guid.NewGuid();
    var roleTarget = Guid.NewGuid();
    await SetAdminFixtureAsync(database, roleAdmin);
    Check(await moderation.IsAdministratorAsync(roleAdmin) &&
          !await moderation.CanAccessAdminMenuAsync(roleAdmin, "public-rooms") &&
          !await moderation.CanAccessAdminMenuAsync(roleAdmin, "ban"),
        "admin role fixture has no public room or ban menu");
    var publicAdminController = new AdminPublicRoomsController(rooms, database, moderation, testPresence, hub, games);
    As(publicAdminController, roleAdmin);
    Check(await publicAdminController.SetSeats(room.Id, new(5), default) is NoContentResult &&
          live.MicrophoneSeats == 5 &&
          (await database.GetAsync<FirebaseRoomRecord>($"rooms/{room.Id:N}"))!.MicrophoneSeats == 5,
        "admin role can update public room seats without a menu permission");
    var groupId = Guid.NewGuid();
    await database.TryCreateAsync($"rooms/{groupId:N}", new FirebaseRoomRecord
    {
        Id = groupId, Name = "Group", JoinCode = $"T{groupId:N}"[..8], IsPublic = true, OwnerAccountId = target
    });
    Check(await publicAdminController.SetSeats(groupId, new(5), default) is NotFoundResult,
        "admin role seat changes do not extend to user-owned group rooms");
    As(publicAdminController, unaffected);
    Check(await publicAdminController.SetSeats(room.Id, new(6), default) is ForbidResult,
        "ordinary members cannot update public room seats");

    live.Members["role-admin"] = new LiveMember("role-admin", "Role admin", false, false, false, roleAdmin);
    live.Members["role-target"] = new LiveMember("role-target", "Target", false, false, false, roleTarget);
    testPresence.Track("role-admin", live.Id);
    testPresence.Track("role-target", live.Id);
    try { await TestBanHub("role-admin", roleAdmin).BanPublicMember("role-target", 1, null, "Test reason"); throw new Exception("Admin without ban menu banned a user"); }
    catch (HubException) { }
    await TestBanHub("role-admin", roleAdmin).KickMember("role-target");
    Check(!live.Members.ContainsKey("role-target") && !await moderation.IsBannedAsync(roleTarget),
        "admin role can remove a public room member without creating a ban");
    try { await TestBanHub("role-admin", roleAdmin).KickMember("ban-other-admin"); throw new Exception("Admin target was kicked"); }
    catch (HubException) { }
    var groupLive = testPresence.GetOrCreate(groupId, true, false, target, false);
    groupLive.Members["role-group-admin"] = new LiveMember("role-group-admin", "Role admin", false, false, false, roleAdmin);
    groupLive.Members["role-group-target"] = new LiveMember("role-group-target", "Target", false, false, false, roleTarget);
    testPresence.Track("role-group-admin", groupId);
    testPresence.Track("role-group-target", groupId);
    try { await TestBanHub("role-group-admin", roleAdmin).KickMember("role-group-target"); throw new Exception("Admin role kicked a group member"); }
    catch (HubException) { }
    Check(groupLive.Members.ContainsKey("role-group-target"), "admin role does not grant group room kick rights");
    await database.TryCreateAsync($"rooms/{privateLive.Id:N}", new FirebaseRoomRecord
    {
        Id = privateLive.Id, Name = "Private", JoinCode = $"T{privateLive.Id:N}"[..8], IsPublic = false, OwnerAccountId = target
    });
    privateLive.Members["role-private-admin"] = new LiveMember("role-private-admin", "Role admin", false, false, false, roleAdmin);
    privateLive.Members["role-private-target"] = new LiveMember("role-private-target", "Target", false, false, false, roleTarget);
    testPresence.Track("role-private-admin", privateLive.Id);
    testPresence.Track("role-private-target", privateLive.Id);
    try { await TestBanHub("role-private-admin", roleAdmin).KickMember("role-private-target"); throw new Exception("Admin role kicked a private room member"); }
    catch (HubException) { }
    Check(privateLive.Members.ContainsKey("role-private-target"), "admin role does not grant private room kick rights");
    await database.DeleteAsync($"customRoles/accounts/{roleAdmin:N}");
    As(publicAdminController, roleAdmin);
    Check(await publicAdminController.SetSeats(room.Id, new(6), default) is ForbidResult,
        "removing the admin role revokes public room seat management");
    try { await TestBanHub("role-admin", roleAdmin).KickMember("ban-target"); throw new Exception("Former admin kicked a public member"); }
    catch (HubException) { }
    await database.DeleteAsync($"moderation/bans/{target:N}");
    Check(!await moderation.IsBannedAsync(target), "existing account-ban removal lifts the new public ban");
}
var legacyGuestId = Guid.NewGuid();
var legacyGuestToken = new string('g', 64);
var legacyGuestPassword = new PasswordHasher<Account>().HashPassword(new Account(), "long-test-password");
await database.PatchRootAsync(new Dictionary<string, object?>
{
    [$"accounts/{legacyGuestId:N}"] = new FirebaseAccountRecord(legacyGuestId, "legacy@example.invalid", "LEGACY@EXAMPLE.INVALID", "LegacyTestGuest", legacyGuestPassword, 0, IsGuest: true),
    [$"sessions/{SessionTokens.Hash(legacyGuestToken)}"] = new FirebaseSessionRecord(legacyGuestId, DateTimeOffset.UtcNow.AddDays(1).ToUnixTimeMilliseconds()),
    [$"emailLookup/{SessionTokens.Hash("LEGACY@EXAMPLE.INVALID")}"] = legacyGuestId.ToString("N")
});
var authenticationServices = new ServiceCollection();
authenticationServices.AddLogging();
authenticationServices.AddSingleton(database);
authenticationServices.AddSingleton(new UsernameRegistry(database));
authenticationServices.AddSingleton(disabledIpBans);
authenticationServices.AddSingleton(deviceBans);
authenticationServices.AddAuthentication("Session").AddScheme<AuthenticationSchemeOptions, SessionAuthenticationHandler>("Session", _ => { });
using (var authenticationProvider = authenticationServices.BuildServiceProvider())
{
    async Task<AuthenticateResult> AuthenticateToken(string token)
    {
        using var scope = authenticationProvider.CreateScope();
        var context = new DefaultHttpContext { RequestServices = scope.ServiceProvider };
        context.Request.Headers.Authorization = $"Bearer {token}";
        context.Request.Headers["X-Device-Id"] = testDevice;
        return await context.AuthenticateAsync("Session");
    }
    Check(!(await AuthenticateToken(legacyGuestToken)).Succeeded, "legacy guest session is rejected");
    Check((await AuthenticateToken(registeredResponse.Token)).Succeeded, "member session remains valid");
    using (var differentScope = authenticationProvider.CreateScope())
    {
        var differentContext = new DefaultHttpContext { RequestServices = differentScope.ServiceProvider };
        differentContext.Request.Headers.Authorization = $"Bearer {registeredResponse.Token}";
        differentContext.Request.Headers["X-Device-Id"] = new string('b', 64);
        Check(!(await differentContext.AuthenticateAsync("Session")).Succeeded,
            "a session token cannot be used with a different installation identifier");
    }
    Check((await database.GetAsync<FirebaseAccountRecord>($"accounts/{legacyGuestId:N}"))?.IsGuest == true,
        "legacy guest data remains stored");
    Check((await authController.Login(new LoginRequest("legacy@example.invalid", "long-test-password"))).Result is UnauthorizedObjectResult,
        "legacy guest login is rejected");
    var legacyMemberId = Guid.NewGuid();
    var legacyMemberToken = Convert.ToBase64String(RandomNumberGenerator.GetBytes(32));
    var legacyMemberName = $"AuthPath{legacyMemberId:N}"[..15];
    await database.PatchRootAsync(new Dictionary<string, object?>
    {
        [$"accounts/{legacyMemberId:N}"] = new FirebaseAccountRecord(legacyMemberId, "", "", legacyMemberName, "", 0),
        [$"sessions/{SessionTokens.Hash(legacyMemberToken)}"] = new FirebaseSessionRecord(
            legacyMemberId, DateTimeOffset.UtcNow.AddDays(1).ToUnixTimeMilliseconds(), DeviceHash: SessionTokens.Hash(testDevice))
    });
    var readsBeforeAuthentication = handler.AccountsRootReads;
    var legacyAuthentication = await AuthenticateToken(legacyMemberToken);
    Check(legacyAuthentication.Succeeded &&
          legacyAuthentication.Principal?.FindFirst("username_unique")?.Value == "False" &&
          handler.AccountsRootReads == readsBeforeAuthentication,
        "authenticating a legacy username checks its registry entry without loading every account");
    var usernameRegistry = authenticationProvider.GetRequiredService<UsernameRegistry>();
    readsBeforeAuthentication = handler.AccountsRootReads;
    Check(await usernameRegistry.TryClaimAsync(legacyMemberName, legacyMemberId),
        "explicit legacy username migration claims an available name without scanning accounts");
    Check(handler.AccountsRootReads == readsBeforeAuthentication,
        "claiming a legacy username never reads the full account tree");
    readsBeforeAuthentication = handler.AccountsRootReads;
    legacyAuthentication = await AuthenticateToken(legacyMemberToken);
    Check(legacyAuthentication.Succeeded &&
          legacyAuthentication.Principal?.FindFirst("username_unique")?.Value == "True" &&
          handler.AccountsRootReads == readsBeforeAuthentication,
        "subsequent requests use the account's indexed username claim");
    var duplicateUsernameId = Guid.NewGuid();
    Check(!await usernameRegistry.TryClaimAsync(legacyMemberName, duplicateUsernameId) &&
          handler.AccountsRootReads == readsBeforeAuthentication,
        "legacy duplicate usernames cannot take an existing claim and do not scan accounts");
}
await database.PatchRootAsync(new Dictionary<string, object?>
{
    [$"moderation/ipAccountBans/{registeredResponse.Account.Id:N}"] =
        new IpAccountBanRecord(registeredResponse.Account.Id, "8.8.8.8", "test ban", 1, true)
});
using (var authenticationProvider = authenticationServices.BuildServiceProvider())
{
    using var scope = authenticationProvider.CreateScope();
    var context = new DefaultHttpContext { RequestServices = scope.ServiceProvider };
    context.Request.Headers.Authorization = $"Bearer {registeredResponse.Token}";
    context.Request.Headers["X-Device-Id"] = testDevice;
    Check((await context.AuthenticateAsync("Session")).Succeeded,
        "a legacy IP account ban no longer blocks the session");
}
await database.DeleteAsync($"moderation/ipAccountBans/{registeredResponse.Account.Id:N}");
As(authController, affectedAvatarAccount);
Check((await authController.ChangeAvatar(new("mushroom"), default)).Result is BadRequestObjectResult &&
      (await authController.ChangeAvatar(new("default-profile"), default)).Result is BadRequestObjectResult,
    "removed and system default avatars cannot be chosen through the account API");
Check((await authController.ChangeAvatar(new("bee"), default)).Result is OkObjectResult &&
      (await database.GetAsync<FirebaseAccountRecord>($"accounts/{affectedAvatarAccount:N}"))?.AvatarId == "bee",
    "an affected user can choose another available avatar");
var avatarBuyer = Guid.NewGuid();
Check((await authController.ChangeAvatar(new("aurora-fox"), default)).Result is OkObjectResult &&
      (await authController.ChangeAvatar(new("bee"), default)).Result is OkObjectResult,
    "previously featured avatars can be selected for free before pricing is configured");
As(avatarController, admin);
await avatarController.SetOptions("aurora-fox", new(avatarGroupId, 13), default);
await avatarController.SetOptions("moon-cat", new("general", 7), default);
await avatarController.SetOptions("panda-star", new("general", 10), default);
await avatarController.SetOptions("cloud-dragon", new("general", 10), default);
Check((await wallet.GetAvatarWalletAsync(affectedAvatarAccount)).OwnedAvatars.ContainsKey("aurora-fox"),
    "a free avatar acquired before a price increase remains owned");
await database.TryCreateAsync($"accounts/{avatarBuyer:N}", new FirebaseAccountRecord(avatarBuyer, "", "", "Buyer", "", 0));
await database.TryCreateAsync($"wallets/{avatarBuyer:N}", new FirebaseWalletRecord { Balance = 20 });
As(authController, avatarBuyer);
Check(await authController.PurchaseAvatar("bee", default, 0) is BadRequestObjectResult &&
      (await authController.ChangeAvatar(new("bee"), default)).Result is OkObjectResult &&
      await wallet.GetBalanceAsync(avatarBuyer) == 20,
    "free avatars are selected without purchase or wallet charges");
Check((await authController.ChangeAvatar(new("aurora-fox"), default)).Result is BadRequestObjectResult,
    "unowned paid avatar cannot be selected");
Check(await authController.PurchaseAvatar("aurora-fox", default, 10) is ConflictObjectResult &&
      await authController.PurchaseAvatar("aurora-fox", default) is ConflictObjectResult &&
      await wallet.GetBalanceAsync(avatarBuyer) == 20 &&
      !(await wallet.GetAvatarWalletAsync(avatarBuyer)).OwnedAvatars.ContainsKey("aurora-fox"),
    "a missing or stale confirmed price cannot charge the wallet or grant ownership");
Check(await authController.PurchaseAvatar("aurora-fox", default, 13) is OkObjectResult &&
      await authController.PurchaseAvatar("aurora-fox", default, 13) is OkObjectResult &&
      await wallet.GetBalanceAsync(avatarBuyer) == 7,
    "paid avatar purchase is idempotent and charges the configured 13 gold");
Check((await authController.ChangeAvatar(new("aurora-fox"), default)).Result is OkObjectResult &&
      (await authController.ChangeAvatar(new("bee"), default)).Result is OkObjectResult,
    "owned paid and free avatars can be selected");
Check(await authController.PurchaseAvatar("moon-cat", default, 7) is OkObjectResult &&
      await authController.PurchaseAvatar("panda-star", default, 10) is BadRequestObjectResult &&
      await wallet.GetBalanceAsync(avatarBuyer) == 0,
    "insufficient funds cannot purchase an avatar");
As(socialController, admin);
await socialController.Set(SocialFeatureSettings.Gold, new(false), default);
var nowFreeAvatarAccount = Guid.NewGuid();
await database.TryCreateAsync($"accounts/{nowFreeAvatarAccount:N}",
    new FirebaseAccountRecord(nowFreeAvatarAccount, "", "", "Now free", "", 0, AvatarId: "neon-robot", TemporaryAvatar: true));
Check((await authController.ChangeAvatar(new("panda-star"), default)).Result is OkObjectResult &&
      (await database.GetAsync<FirebaseAccountRecord>($"accounts/{avatarBuyer:N}")) is { AvatarId: "panda-star", TemporaryAvatar: true } &&
      !(await wallet.GetAvatarWalletAsync(avatarBuyer)).OwnedAvatars.ContainsKey("panda-star") &&
      await wallet.GetBalanceAsync(avatarBuyer) == 0,
    "an unowned paid avatar can be selected temporarily without charging or granting ownership");
var temporaryAvatarHub = ManagedHub("temporary-avatar-buyer", avatarBuyer);
await temporaryAvatarHub.JoinRoom(created.JoinCode, "Buyer");
await temporaryAvatarHub.SetAvatar("panda-star");
try { await temporaryAvatarHub.SendGift("missing", "flower", 25, 1); throw new Exception("gift allowed while gold is disabled"); }
catch (HubException exception) when (exception.Message.Contains("Altın özelliği kapalı")) { }
var temporaryGuest = Guid.NewGuid();
await database.TryCreateAsync($"accounts/{temporaryGuest:N}",
    new FirebaseAccountRecord(temporaryGuest, "", "", "Temporary guest", "", 0, IsGuest: true));
As(authController, temporaryGuest);
Check((await authController.ChangeAvatar(new("panda-star"), default)).Result is OkObjectResult &&
      !(await wallet.GetAvatarWalletAsync(temporaryGuest)).OwnedAvatars.ContainsKey("panda-star"),
    "guests can use unowned paid avatars temporarily while gold is disabled");
settingsCalls.Connect(avatarBuyer, "temporary-call-buyer");
settingsCalls.Connect(temporaryGuest, "temporary-call-guest");
var temporaryCallId = Guid.NewGuid();
settingsCalls.Start(temporaryCallId, avatarBuyer, temporaryGuest, "temporary-call-buyer", avatarId: "panda-star");
settingsCalls.Accept(temporaryCallId, temporaryGuest, "temporary-call-guest", avatarId: "panda-star");
await socialController.Set(SocialFeatureSettings.Gold, new(true), default);
Check((await database.GetAsync<FirebaseAccountRecord>($"accounts/{nowFreeAvatarAccount:N}")) is { AvatarId: "neon-robot", TemporaryAvatar: false },
    "reenabling gold does not reset temporary avatars that are now free");
As(authController, avatarBuyer);
Check((await database.GetAsync<FirebaseAccountRecord>($"accounts/{avatarBuyer:N}")) is { AvatarId: "default-profile", TemporaryAvatar: false } &&
      (await database.GetAsync<FirebaseAccountRecord>($"accounts/{temporaryGuest:N}")) is { AvatarId: "default-profile", TemporaryAvatar: false } &&
      presence.ForConnection("temporary-avatar-buyer")!.Members["temporary-avatar-buyer"].AvatarId == "default-profile" &&
      settingsCalls.Active(temporaryCallId, avatarBuyer, "temporary-call-buyer").Participants!.All(member => member.AvatarId == "default-profile") &&
      !(await wallet.GetAvatarWalletAsync(avatarBuyer)).OwnedAvatars.ContainsKey("panda-star") &&
      (await authController.ChangeAvatar(new("panda-star"), default)).Result is BadRequestObjectResult,
    "reenabling gold resets temporary avatars in accounts and rooms and requires purchase");
await temporaryAvatarHub.LeaveRoom();
var staleAvatarHub = ManagedHub("stale-avatar", avatarBuyer);
staleAvatarHub.Context = new TestContext("stale-avatar", new ClaimsPrincipal(new ClaimsIdentity([
    new Claim(ClaimTypes.NameIdentifier, avatarBuyer.ToString()), new Claim("username_unique", "true"),
    new Claim("avatar_id", "panda-star")
], "test")));
var staleAvatarSnapshot = await staleAvatarHub.JoinRoom(created.JoinCode, "Buyer");
Check(staleAvatarSnapshot.Members.Single(member => member.ConnectionId == "stale-avatar").AvatarId == "default-profile",
    "a stale connection claim cannot restore a temporary avatar after gold is enabled");
await staleAvatarHub.LeaveRoom();
Check((await authController.ChangeAvatar(new("aurora-fox"), default)).Result is OkObjectResult,
    "previously purchased avatars remain available after gold is reenabled");
await authController.ChangeAvatar(new("bee"), default);
var buyerWallet = await wallet.GetAvatarWalletAsync(avatarBuyer);
Check(buyerWallet.OwnedAvatars.ContainsKey("bee") &&
      buyerWallet.OwnedAvatars["moon-cat"] > buyerWallet.OwnedAvatars["aurora-fox"],
    "avatar ownership preserves acquisition order");
var legacyAvatarAccount = Guid.NewGuid();
await database.TryCreateAsync($"accounts/{legacyAvatarAccount:N}",
    new FirebaseAccountRecord(legacyAvatarAccount, "", "", "Legacy", "", 123, AvatarId: "cloud-dragon"));
As(authController, legacyAvatarAccount);
Check((await authController.ChangeAvatar(new("bee"), default)).Result is OkObjectResult &&
      (await wallet.GetAvatarWalletAsync(legacyAvatarAccount)).OwnedAvatars.ContainsKey("cloud-dragon"),
    "previously selected paid avatar remains owned when changing avatars");
var avatarGuest = Guid.NewGuid();
await database.TryCreateAsync($"accounts/{avatarGuest:N}",
    new FirebaseAccountRecord(avatarGuest, "", "", "Guest", "", 0, IsGuest: true));
As(authController, avatarGuest);
Check(await authController.PurchaseAvatar("aurora-fox", default, 13) is BadRequestObjectResult,
    "guests cannot purchase paid avatars");
Check((await authController.ChangeAvatar(new("bee"), default)).Result is OkObjectResult &&
      (await wallet.GetAvatarWalletAsync(avatarGuest)).OwnedAvatars.ContainsKey("bee") &&
      await database.GetAsync<FirebaseWalletRecord>($"wallets/{avatarGuest:N}") is null,
    "guest avatar ownership does not create a gold wallet");

var socialPayer = Guid.NewGuid();
var socialTarget = Guid.NewGuid();
var socialOperation = Guid.NewGuid();
await database.TryCreateAsync($"wallets/{socialPayer:N}", new FirebaseWalletRecord { Balance = 3 });
await wallet.ReserveSocialPaymentAsync(socialPayer, socialOperation, SocialFeatureSettings.Pokes, socialTarget, 2);
await wallet.ReserveSocialPaymentAsync(socialPayer, socialOperation, SocialFeatureSettings.Pokes, socialTarget, 2);
Check(await wallet.GetBalanceAsync(socialPayer) == 1, "retrying a social payment does not charge twice");
try
{
    await wallet.ReserveSocialPaymentAsync(socialPayer, socialOperation, SocialFeatureSettings.Pokes, Guid.NewGuid(), 2);
    throw new Exception("payment id reused for a different recipient");
}
catch (GoldTransactionConflictException) { Console.WriteLine("PASS social payment ids are bound to their recipient"); }
await wallet.SettleSocialPaymentAsync(socialPayer, socialOperation, true);
await wallet.SettleSocialPaymentAsync(socialPayer, socialOperation, true);
Check(await wallet.GetBalanceAsync(socialPayer) == 3, "retrying a social refund does not credit twice");
try
{
    await wallet.SettleSocialPaymentAsync(socialPayer, socialOperation, false);
    throw new Exception("refunded payment completed");
}
catch (GoldTransactionConflictException) { Console.WriteLine("PASS refunded social payment cannot be completed"); }
try
{
    await wallet.ReserveSocialPaymentAsync(socialPayer, Guid.NewGuid(), SocialFeatureSettings.Pokes, socialTarget, 4);
    throw new Exception("social payment succeeded without enough gold");
}
catch (GoldWalletInsufficientFundsException)
{
    Check(await wallet.GetBalanceAsync(socialPayer) == 3, "insufficient funds do not change the balance");
}
Check((await socialFeatures.GetTariffsAsync()).Values.All(tariff => tariff.Price == 0 && tariff.DurationMinutes is null),
    "social tariffs default to free and unlimited");
await socialFeatures.SetTariffAsync(SocialFeatureSettings.Messages, new SocialTariff(2, 180));
Check(await socialFeatures.GetTariffAsync(SocialFeatureSettings.Messages) == new SocialTariff(2, 180),
    "message price and duration persist together");
var messagePayer = Guid.NewGuid();
var messageFriend = Guid.NewGuid();
await database.PatchRootAsync(new Dictionary<string, object?>
{
    [$"accounts/{messagePayer:N}"] = new FirebaseAccountRecord(messagePayer, "", "", "Payer", "", 0),
    [$"accounts/{messageFriend:N}"] = new FirebaseAccountRecord(messageFriend, "", "", "Friend", "", 0),
    [$"friendships/{messagePayer:N}/{messageFriend:N}"] = true,
    [$"friendships/{messageFriend:N}/{messagePayer:N}"] = true,
    [$"wallets/{messagePayer:N}"] = new FirebaseWalletRecord { Balance = 3 }
});
var firstPaidMessage = Guid.NewGuid();
As(messagesController, messagePayer);
Check((await messagesController.Send(messageFriend, new("Merhaba", firstPaidMessage, 2, 180))).Result is ConflictObjectResult &&
      await wallet.GetBalanceAsync(messagePayer) == 3,
    "paid messaging requires confirmation");
Check((await messagesController.Send(messageFriend, new("Merhaba", firstPaidMessage, 2, 180, true))).Result is OkObjectResult &&
      (await messagesController.Send(messageFriend, new("Merhaba", firstPaidMessage, 2, 180, true))).Result is OkObjectResult &&
      await wallet.GetBalanceAsync(messagePayer) == 1,
    "a paid conversation starts on the first message and retry does not charge again");
As(messagesController, messageFriend);
Check((await messagesController.Send(messagePayer, new("Selam"))).Result is OkObjectResult &&
      await wallet.GetBalanceAsync(messageFriend) == 0,
    "both friends can send messages under the same paid access");
await socialFeatures.SetTariffAsync(SocialFeatureSettings.Messages, new SocialTariff(4, 5));
Check(((MessageAccess)((OkObjectResult)await messagesController.Access(messagePayer)).Value!).Active &&
      (await messagesController.Send(messagePayer, new("Mevcut hak"))).Result is OkObjectResult &&
      await wallet.GetBalanceAsync(messageFriend) == 0,
    "changing the tariff preserves already purchased messaging access");
await socialFeatures.SetTariffAsync(SocialFeatureSettings.Messages, new SocialTariff(2, 180));
await database.UpdateAsync<FirebaseDirectConversationRecord>(ConversationPath(messagePayer, messageFriend), conversation =>
{
    conversation.SocialAccessExpiresAt = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() - 1;
    return conversation;
});
Check((await messagesController.Send(messagePayer, new("Sonra", Guid.NewGuid(), 2, 180, true))).Result is ObjectResult { StatusCode: 402 } &&
      await wallet.GetBalanceAsync(messageFriend) == 0,
    "expired access requires a new payment and blocks insufficient funds");
As(messagesController, messagePayer);
await wallet.CreditAsync(messagePayer, 2, "social-test-credit", "Test");
var retryMessageId = Guid.NewGuid();
handler.FailNextPutPath = $"wallets/{messagePayer:N}";
try
{
    await messagesController.Send(messageFriend, new("Tekrar", retryMessageId, 2, 180, true));
    throw new Exception("failed message payment was hidden");
}
catch (HttpRequestException) { }
Check((await messagesController.Send(messageFriend, new("Tekrar", retryMessageId, 2, 180, true))).Result is OkObjectResult &&
      await wallet.GetBalanceAsync(messagePayer) == 1,
    "pending message payment recovers after a wallet write failure without charging twice");
await database.UpdateAsync<FirebaseDirectConversationRecord>(ConversationPath(messagePayer, messageFriend), conversation =>
{
    conversation.SocialAccessExpiresAt = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() - 1;
    return conversation;
});
await wallet.CreditAsync(messagePayer, 2, "social-test-credit-2", "Test");
var finalizationMessageId = Guid.NewGuid();
handler.FailPutPathOnAttempt = ConversationPath(messagePayer, messageFriend);
handler.FailPutCountdown = 2;
try
{
    await messagesController.Send(messageFriend, new("Kurtar", finalizationMessageId, 2, 180, true));
    throw new Exception("failed message finalization was hidden");
}
catch (HttpRequestException) { }
Check(await wallet.GetBalanceAsync(messagePayer) == 1 &&
      (await messagesController.Send(messageFriend, new("Kurtar", finalizationMessageId, 2, 180, true))).Result is OkObjectResult &&
      await wallet.GetBalanceAsync(messagePayer) == 1,
    "message finalization resumes after charging without a duplicate debit");
await database.UpdateAsync<FirebaseDirectConversationRecord>(ConversationPath(messagePayer, messageFriend), conversation =>
{
    conversation.SocialAccessExpiresAt = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() - 1;
    return conversation;
});
await wallet.CreditAsync(messagePayer, 2, "social-test-credit-3", "Test");
var queuedMessageId = Guid.NewGuid();
handler.FailNextPutPath = ConversationPath(messagePayer, messageFriend);
try
{
    await messagesController.Send(messageFriend, new("Eski tarife", queuedMessageId, 2, 180, true));
    throw new Exception("failed message reservation was hidden");
}
catch (HttpRequestException) { }
await socialFeatures.SetTariffAsync(SocialFeatureSettings.Messages, new SocialTariff(4, 5));
Check((await messagesController.Send(messageFriend, new("Eski tarife", queuedMessageId, 2, 180, true))).Result is OkObjectResult &&
      await wallet.GetBalanceAsync(messagePayer) == 1 &&
      (await messagesController.Send(messageFriend, new("Eski tarife", queuedMessageId, 2, 180, true))).Result is OkObjectResult &&
      await wallet.GetBalanceAsync(messagePayer) == 1,
    "queued message resumes at its original tariff after a reservation failure and tariff change");
await socialFeatures.SetTariffAsync(SocialFeatureSettings.Messages, new SocialTariff(2, 180));
var expiredFriend = Guid.NewGuid();
await database.PatchRootAsync(new Dictionary<string, object?>
{
    [$"friendships/{messagePayer:N}/{expiredFriend:N}"] = true,
    [$"friendships/{expiredFriend:N}/{messagePayer:N}"] = true
});
var expiredOperation = new SocialOperation(Guid.NewGuid(), messagePayer, expiredFriend, SocialFeatureSettings.Messages,
    2, "Payer", "", DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(), "No consent", 180, false);
try
{
    await new SocialOperations(database, wallet, hub, socialFeatures).ExecuteAsync(expiredOperation);
    throw new Exception("expired access started a paid session without confirmation");
}
catch (MessageTermsChangedException)
{
    Check(await wallet.GetBalanceAsync(messagePayer) == 1 &&
          await database.GetAsync<SocialOperation>($"socialOperations/{messagePayer:N}/{expiredOperation.Id:N}") is null,
        "expiry during send cannot start a paid session without confirmation");
}

var requestSender = Guid.NewGuid();
var requestTarget = Guid.NewGuid();
await database.PatchRootAsync(new Dictionary<string, object?>
{
    [$"accounts/{requestSender:N}"] = new FirebaseAccountRecord(requestSender, "", "", "Sender", "", 0, AvatarId: "hero-star"),
    [$"accounts/{requestTarget:N}"] = new FirebaseAccountRecord(requestTarget, "", "", "Target", "", 0, FriendCode: "ABCD1234"),
    ["friendCodes/ABCD1234"] = requestTarget.ToString("N"),
    [$"wallets/{requestSender:N}"] = new FirebaseWalletRecord { Balance = 2 }
});
await socialFeatures.SetTariffAsync(SocialFeatureSettings.FriendRequests, new SocialTariff(1, null));
As(friendsController, requestSender);
((ClaimsIdentity)friendsController.User.Identity!).AddClaim(new Claim("username_unique", "true"));
var usernameRequest = JsonSerializer.Deserialize<AddFriendRequest>("""{"username":"Target"}""", new JsonSerializerOptions(JsonSerializerDefaults.Web))!;
Check(await friendsController.Add(usernameRequest) is BadRequestObjectResult,
    "friend requests cannot target a username");
var requestRoom = Guid.NewGuid();
var requestLive = presence.GetOrCreate(requestRoom, true, false, null, false);
requestLive.Members["request-sender"] = new LiveMember("request-sender", "Sender", false, false, false, requestSender);
Check(await friendsController.Add(new AddFriendRequest(requestRoom, requestTarget)) is ForbidResult,
    "friend requests require both users to be in the same room");
requestLive.Members["request-target"] = new LiveMember("request-target", "Target", false, false, false, requestTarget);
var requestOperation = Guid.NewGuid();
var paidRequest = new AddFriendRequest(requestRoom, requestTarget, requestOperation, 1);
Check(await friendsController.Add(paidRequest) is AcceptedResult &&
      await friendsController.Add(paidRequest) is AcceptedResult &&
      await wallet.GetBalanceAsync(requestSender) == 1 &&
      await database.GetAsync<FirebaseFriendRequestRecord>($"friendRequests/{requestTarget:N}/{requestSender:N}") is not null,
    "paid friend request is delivered and retries are charged once");

As(friendsController, requestTarget);
var incomingWithAvatar = (FriendsOverviewDto)((OkObjectResult)(await friendsController.Get()).Result!).Value!;
Check(incomingWithAvatar.IncomingRequests.Single().AvatarId == "hero-star",
    "incoming friend requests expose the sender's current avatar");
await database.PatchRootAsync(new Dictionary<string, object?>
{
    [$"accounts/{requestSender:N}"] = new FirebaseAccountRecord(requestSender, "", "", "Sender", "", 0, AvatarId: "cat")
});
incomingWithAvatar = (FriendsOverviewDto)((OkObjectResult)(await friendsController.Get()).Result!).Value!;
Check(incomingWithAvatar.IncomingRequests.Single().AvatarId == "cat",
    "changing the sender avatar updates an existing incoming request");
Check(await friendsController.BlockRequester(Guid.NewGuid()) is NotFoundObjectResult,
    "an account cannot block someone through a nonexistent incoming request");
Check(await friendsController.BlockRequester(requestSender) is NoContentResult &&
      await database.GetAsync<bool>($"friendRequestBlocks/{requestTarget:N}/{requestSender:N}") &&
      await database.GetAsync<FirebaseFriendRequestRecord>($"friendRequests/{requestTarget:N}/{requestSender:N}") is null &&
      await database.GetAsync<FirebaseFriendRequestRecord>($"sentFriendRequests/{requestSender:N}/{requestTarget:N}") is null,
    "blocking a requester persists the block and removes the request from both accounts");
var blockedList = (FriendRequestBlockDto[])((OkObjectResult)(await friendsController.GetRequestBlocks()).Result!).Value!;
Check(blockedList.Single().AccountId == requestSender && blockedList.Single().AvatarId == "cat",
    "the blocker can list blocked requesters with their current avatars");
As(friendsController, requestSender);
((ClaimsIdentity)friendsController.User.Identity!).AddClaim(new Claim("username_unique", "true"));
Check(await friendsController.Add(new AddFriendRequest(requestRoom, requestTarget, Guid.NewGuid(), 1)) is ForbidResult &&
      await friendsController.Add(paidRequest) is ForbidResult && await wallet.GetBalanceAsync(requestSender) == 1,
    "a blocked requester cannot send or retry a request and is not charged");
Check(await friendsController.UnblockRequester(requestSender) is NotFoundObjectResult &&
      ((FriendRequestBlockDto[])((OkObjectResult)(await friendsController.GetRequestBlocks()).Result!).Value!).Length == 0,
    "a requester cannot view or remove another account's blocks");
var queuedBlockedRequest = new SocialOperation(Guid.NewGuid(), requestSender, requestTarget,
    SocialFeatureSettings.FriendRequests, 1, "Sender", "Target", DateTimeOffset.UtcNow.ToUnixTimeMilliseconds());
await wallet.ReserveSocialPaymentAsync(requestSender, queuedBlockedRequest.Id, SocialFeatureSettings.FriendRequests, requestTarget, 1);
await database.PatchRootAsync(new Dictionary<string, object?>
{
    [$"socialOperations/{requestSender:N}/{queuedBlockedRequest.Id:N}"] = queuedBlockedRequest
});
try
{
    await new SocialOperations(database, wallet, hub, socialFeatures).ProcessAsync(queuedBlockedRequest);
    throw new Exception("blocked pending friend request was delivered");
}
catch (InvalidOperationException)
{
    Check(await wallet.GetBalanceAsync(requestSender) == 1 &&
          await database.GetAsync<SocialOperation>($"socialOperations/{requestSender:N}/{queuedBlockedRequest.Id:N}") is null &&
          await database.GetAsync<FirebaseFriendRequestRecord>($"friendRequests/{requestTarget:N}/{requestSender:N}") is null,
        "blocked queued requests are cancelled and their reserved payment is refunded");
}
var allowanceDay = GoldWalletService.TurkeyDay();
var queuedBlockedAllowance = new SocialOperation(Guid.NewGuid(), requestSender, requestTarget,
    SocialFeatureSettings.FriendRequests, 0, "Sender", "Target", DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(),
    FriendAllowanceDay: allowanceDay, FriendAllowanceLimit: 1);
await wallet.ReserveFriendRequestAllowanceAsync(requestSender, queuedBlockedAllowance.Id, requestTarget, allowanceDay, 1);
await database.PatchRootAsync(new Dictionary<string, object?>
{
    [$"socialOperations/{requestSender:N}/{queuedBlockedAllowance.Id:N}"] = queuedBlockedAllowance
});
try
{
    await new SocialOperations(database, wallet, hub, socialFeatures).ProcessAsync(queuedBlockedAllowance);
    throw new Exception("blocked pending allowance request was delivered");
}
catch (InvalidOperationException)
{
    Check((await wallet.GetTodayUsageAsync(requestSender))?.FriendRequests == 0 &&
          await database.GetAsync<SocialOperation>($"socialOperations/{requestSender:N}/{queuedBlockedAllowance.Id:N}") is null &&
          await database.GetAsync<FirebaseFriendRequestRecord>($"friendRequests/{requestTarget:N}/{requestSender:N}") is null,
        "blocked queued requests refund the reserved daily allowance");
}
As(friendsController, requestTarget);
Check(await friendsController.UnblockRequester(requestSender) is NoContentResult &&
      await friendsController.UnblockRequester(requestSender) is NotFoundObjectResult,
    "only the blocker can remove an existing request block");
As(friendsController, requestSender);
((ClaimsIdentity)friendsController.User.Identity!).AddClaim(new Claim("username_unique", "true"));
Check(await friendsController.Add(new AddFriendRequest(requestRoom, requestTarget, Guid.NewGuid(), 1)) is AcceptedResult,
    "a requester can send a new request after being unblocked");

var concurrentA = Guid.NewGuid();
var concurrentB = Guid.NewGuid();
await database.PatchRootAsync(new Dictionary<string, object?>
{
    [$"accounts/{concurrentA:N}"] = new FirebaseAccountRecord(concurrentA, "", "", "A", "", 0),
    [$"accounts/{concurrentB:N}"] = new FirebaseAccountRecord(concurrentB, "", "", "B", "", 0),
    [$"friendships/{concurrentA:N}/{concurrentB:N}"] = true,
    [$"friendships/{concurrentB:N}/{concurrentA:N}"] = true,
    [$"wallets/{concurrentA:N}"] = new FirebaseWalletRecord { Balance = 10 },
    [$"wallets/{concurrentB:N}"] = new FirebaseWalletRecord { Balance = 10 }
});
var concurrentControllerA = new MessagesController(database, hub, socialFeatures,
    new SocialOperations(database, wallet, hub, socialFeatures), moderation);
var concurrentControllerB = new MessagesController(database, hub, socialFeatures,
    new SocialOperations(database, wallet, hub, socialFeatures), moderation);
As(concurrentControllerA, concurrentA);
As(concurrentControllerB, concurrentB);
await socialFeatures.ChangeGate.WaitAsync();
var concurrentSendA = concurrentControllerA.Send(concurrentB, new("A", Guid.NewGuid(), 2, 180, true));
var concurrentSendB = concurrentControllerB.Send(concurrentA, new("B", Guid.NewGuid(), 2, 180, true));
Check(!concurrentSendA.IsCompleted && !concurrentSendB.IsCompleted,
    "simultaneous conversation starts wait for the social transaction gate");
socialFeatures.ChangeGate.Release();
var concurrentResults = await Task.WhenAll(concurrentSendA, concurrentSendB);
Check(concurrentResults.All(result => result.Result is OkObjectResult) &&
      await wallet.GetBalanceAsync(concurrentA) + await wallet.GetBalanceAsync(concurrentB) == 18,
    "simultaneous first messages create one shared paid access");

var recoveryAccount = Guid.NewGuid();
var recoveryTarget = Guid.NewGuid();
var refundCall = Guid.NewGuid();
var completedCall = Guid.NewGuid();
await database.TryCreateAsync($"wallets/{recoveryAccount:N}", new FirebaseWalletRecord { Balance = 10 });
await wallet.ReserveSocialPaymentAsync(recoveryAccount, refundCall, SocialFeatureSettings.Calls, recoveryTarget, 1);
await wallet.ReserveSocialPaymentAsync(recoveryAccount, completedCall, SocialFeatureSettings.Calls, recoveryTarget, 2);
await database.PatchRootAsync(new Dictionary<string, object?>
{
    [$"socialCallPayments/{recoveryAccount:N}/{refundCall:N}"] = new SocialCallPayment(refundCall, recoveryAccount, recoveryTarget, 1, 1, false),
    [$"socialCallPayments/{recoveryAccount:N}/{completedCall:N}"] = new SocialCallPayment(completedCall, recoveryAccount, recoveryTarget, 2, 1, true)
});
using (var services = new ServiceCollection()
    .AddSingleton(database)
    .AddSingleton(wallet)
    .AddSingleton(new SocialOperations(database, wallet, hub, socialFeatures))
    .BuildServiceProvider())
{
    var lifecycle = new SocialOperationsLifecycleService(services.GetRequiredService<IServiceScopeFactory>(),
        socialFeatures, privateCalls, NullLogger<SocialOperationsLifecycleService>.Instance);
    await lifecycle.StartAsync(default);
    for (var attempt = 0; attempt < 100; attempt++)
    {
        if (await database.GetAsync<SocialCallPayment>($"socialCallPayments/{recoveryAccount:N}/{refundCall:N}") is null &&
            await database.GetAsync<SocialCallPayment>($"socialCallPayments/{recoveryAccount:N}/{completedCall:N}") is null) break;
        await Task.Delay(20);
    }
    await lifecycle.StopAsync(default);
}
var recoveryWallet = await database.GetAsync<FirebaseWalletRecord>($"wallets/{recoveryAccount:N}");
Check(recoveryWallet?.Balance == 8 &&
      recoveryWallet.SocialPayments[refundCall.ToString("N")].State == "refunded" &&
      recoveryWallet.SocialPayments[completedCall.ToString("N")].State == "completed",
    "recovery refunds unanswered calls and completes answered call payments");

sealed class TestYouTubeClients : IHttpClientFactory
{
    public HttpClient CreateClient(string name) => new(new TestYouTubeHandler());
}

sealed class TestYouTubeHandler : HttpMessageHandler
{
    protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
    {
        var id = Microsoft.AspNetCore.WebUtilities.QueryHelpers.ParseQuery(request.RequestUri!.Query)["id"].ToString();
        if (id == "error000001") return Task.FromResult(new HttpResponseMessage(HttpStatusCode.ServiceUnavailable));
        var duration = id switch { "longlonglng" => "PT7M1S", "unknown0001" => "", _ => "PT7M" };
        var live = id == "livestream1" ? "live" : "none";
        var json = JsonSerializer.Serialize(new
        {
            items = new[] { new { snippet = new { liveBroadcastContent = live }, contentDetails = new { duration } } }
        });
        return Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK) { Content = new StringContent(json, Encoding.UTF8, "application/json") });
    }
}

sealed class PaymentRecoveryTestLogger(Guid first, Guid second) : ILogger<SocialOperationsLifecycleService>
{
    private readonly HashSet<Guid> _reported = [];
    public TaskCompletionSource Reported { get; } = new(TaskCreationOptions.RunContinuationsAsynchronously);
    public IDisposable? BeginScope<TState>(TState state) where TState : notnull => null;
    public bool IsEnabled(LogLevel logLevel) => true;
    public void Log<TState>(LogLevel logLevel, EventId eventId, TState state, Exception? exception,
        Func<TState, Exception?, string> formatter)
    {
        var message = formatter(state, exception);
        if (!message.Contains("needs manual reconciliation")) return;
        lock (_reported)
        {
            if (message.Contains(first.ToString())) _reported.Add(first);
            if (message.Contains(second.ToString())) _reported.Add(second);
            if (_reported.Count == 2) Reported.TrySetResult();
        }
    }
}

sealed class TestClock : TimeProvider
{
    public DateTimeOffset Now { get; set; }
    public override DateTimeOffset GetUtcNow() => Now;
}

sealed class PagedFirebase<T>(
    Dictionary<string, T> rows,
    Dictionary<string, FirebaseAccountRecord>? accounts = null) : HttpMessageHandler
{
    protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
    {
        var path = Uri.UnescapeDataString(request.RequestUri!.AbsolutePath.Trim('/'));
        if (path.EndsWith(".json", StringComparison.Ordinal)) path = path[..^5];
        if (path == "accounts" && accounts is not null)
            return Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK)
            {
                Content = new StringContent(JsonSerializer.Serialize(accounts,
                    new JsonSerializerOptions(JsonSerializerDefaults.Web)), Encoding.UTF8, "application/json")
            });
        var query = Microsoft.AspNetCore.WebUtilities.QueryHelpers.ParseQuery(request.RequestUri!.Query);
        var limit = int.Parse(query["limitToLast"].ToString(), CultureInfo.InvariantCulture);
        var endAt = query.TryGetValue("endAt", out var value) ? JsonSerializer.Deserialize<string>(value.ToString()) : null;
        var selected = rows.Where(row => endAt is null || string.CompareOrdinal(row.Key, endAt) <= 0)
            .OrderBy(row => row.Key, StringComparer.Ordinal).TakeLast(limit).ToDictionary(row => row.Key, row => row.Value);
        return Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK)
        {
            Content = new StringContent(JsonSerializer.Serialize(selected, new JsonSerializerOptions(JsonSerializerDefaults.Web)), Encoding.UTF8, "application/json")
        });
    }
}

sealed class FakeFirebase : HttpMessageHandler
{
    private readonly JsonObject _root = [];
    private readonly object _sync = new();
    public string? FailNextPutPath { get; set; }
    public bool FailNextPatch { get; set; }
    public int FailPatchCountdown { get; set; }
    public string? FailPutPathOnAttempt { get; set; }
    public int FailPutCountdown { get; set; }
    public bool NormalizeMeetingPointState { get; set; }
    public int AccountsRootReads { get; private set; }

    protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
    {
        var path = Uri.UnescapeDataString(request.RequestUri!.AbsolutePath.Trim('/'));
        if (path.EndsWith(".json")) path = path[..^5];
        if (request.Method == HttpMethod.Get)
        {
            lock (_sync)
            {
                if (path == "accounts") AccountsRootReads++;
                var json = Read(path)?.ToJsonString() ?? "null";
                var response = Json(json);
                response.Headers.TryAddWithoutValidation("ETag", ETag(json));
                return response;
            }
        }
        var body = request.Content is null ? null : JsonNode.Parse(await request.Content.ReadAsStringAsync(cancellationToken));
        lock (_sync)
        {
            if (request.Method == HttpMethod.Put)
            {
                if (path == FailPutPathOnAttempt && --FailPutCountdown == 0)
                {
                    FailPutPathOnAttempt = null;
                    return new HttpResponseMessage(HttpStatusCode.InternalServerError) { Content = new StringContent("test failure") };
                }
                if (path == FailNextPutPath)
                {
                    FailNextPutPath = null;
                    return new HttpResponseMessage(HttpStatusCode.InternalServerError) { Content = new StringContent("test failure") };
                }
                if (request.Headers.TryGetValues("If-Match", out var matches) &&
                    matches.Single() != ETag(Read(path)?.ToJsonString() ?? "null"))
                    return new HttpResponseMessage(HttpStatusCode.PreconditionFailed);
                Write(path, NormalizeMeetingPointState && path == MeetingPoint.StatePath
                    ? NormalizeFirebase(body) : body);
            }
            else if (request.Method == HttpMethod.Patch)
            {
                if (FailPatchCountdown > 0 && --FailPatchCountdown == 0)
                    return new HttpResponseMessage(HttpStatusCode.InternalServerError) { Content = new StringContent("test failure") };
                if (FailNextPatch)
                {
                    FailNextPatch = false;
                    return new HttpResponseMessage(HttpStatusCode.InternalServerError) { Content = new StringContent("test failure") };
                }
                foreach (var item in body!.AsObject()) Write(item.Key, item.Value?.DeepClone());
            }
            else if (request.Method == HttpMethod.Delete) Write(path, null);
            else throw new InvalidOperationException($"Unexpected request: {request.Method}");
            return Json("{}");
        }
    }

    private static string ETag(string json) =>
        $"\"{Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(Encoding.UTF8.GetBytes(json)))}\"";

    private static JsonNode? NormalizeFirebase(JsonNode? value)
    {
        if (value is JsonObject obj)
        {
            var normalized = new JsonObject();
            foreach (var item in obj)
                if (NormalizeFirebase(item.Value) is { } child) normalized[item.Key] = child;
            if (normalized.Count == 0) return null;
            var indices = normalized.Select(item => int.TryParse(item.Key, out var index) &&
                index >= 0 && index.ToString() == item.Key ? index : -1).ToArray();
            if (indices.All(index => index >= 0) && indices.Max() < 2 * indices.Length)
            {
                var array = new JsonArray();
                for (var index = 0; index <= indices.Max(); index++)
                    array.Add(normalized[index.ToString()]?.DeepClone());
                return array;
            }
            return normalized;
        }
        if (value is JsonArray arrayValue)
        {
            var array = new JsonArray();
            foreach (var item in arrayValue) array.Add(NormalizeFirebase(item));
            return array.Any(item => item is not null) ? array : null;
        }
        return value?.DeepClone();
    }

    private JsonNode? Read(string path)
    {
        JsonNode? node = _root;
        foreach (var part in path.Split('/', StringSplitOptions.RemoveEmptyEntries))
            node = node is JsonObject obj && obj.TryGetPropertyValue(part, out var value) ? value : null;
        return node;
    }

    private void Write(string path, JsonNode? value)
    {
        var parts = path.Split('/', StringSplitOptions.RemoveEmptyEntries);
        var node = _root;
        foreach (var part in parts[..^1])
        {
            if (node[part] is not JsonObject) node[part] = new JsonObject();
            node = node[part]!.AsObject();
        }
        if (value is null) node.Remove(parts[^1]);
        else node[parts[^1]] = value;
    }

    private static HttpResponseMessage Json(string content) => new(HttpStatusCode.OK)
    {
        Content = new StringContent(content, Encoding.UTF8, "application/json"),
    };
}

sealed class TestProxy : IClientProxy
{
    public List<string> Events { get; } = [];
    public List<(string Method, object?[] Args)> Arguments { get; } = [];
    public bool FailNextSend { get; set; }
    public Task SendCoreAsync(string method, object?[] args, CancellationToken cancellationToken = default)
    {
        if (FailNextSend)
        {
            FailNextSend = false;
            throw new IOException("Simulated notification failure");
        }
        Events.Add(method);
        Arguments.Add((method, args));
        return Task.CompletedTask;
    }
}
sealed class TestHubContext : IHubContext<RoomHub>, IGroupManager
{
    public TestProxy Proxy { get; } = new();
    public List<string> GroupsRemoved { get; } = [];
    public List<(string Connection, string Group)> GroupsAdded { get; } = [];
    public List<(string Group, string Method)> GroupEvents { get; } = [];
    public IHubClients Clients => new TestClients(Proxy, GroupEvents);
    public IGroupManager Groups => this;
    public Task AddToGroupAsync(string connectionId, string groupName, CancellationToken cancellationToken = default)
    {
        GroupsAdded.Add((connectionId, groupName));
        return Task.CompletedTask;
    }
    public Task RemoveFromGroupAsync(string connectionId, string groupName, CancellationToken cancellationToken = default)
    {
        GroupsRemoved.Add(connectionId);
        return Task.CompletedTask;
    }
}
sealed class TestApplicationLifetime : Microsoft.Extensions.Hosting.IHostApplicationLifetime
{
    public CancellationToken ApplicationStarted => CancellationToken.None;
    public CancellationToken ApplicationStopping => CancellationToken.None;
    public CancellationToken ApplicationStopped => CancellationToken.None;
    public void StopApplication() { }
}
sealed class BlockingRoomGroupManager(IGroupManager inner, string roomGroup) : IGroupManager
{
    public IGroupManager Inner => inner;
    public TaskCompletionSource Entered { get; } = new(TaskCreationOptions.RunContinuationsAsynchronously);
    public TaskCompletionSource Release { get; } = new(TaskCreationOptions.RunContinuationsAsynchronously);
    public async Task AddToGroupAsync(string connectionId, string groupName, CancellationToken cancellationToken = default)
    {
        if (groupName == roomGroup)
        {
            Entered.TrySetResult();
            await Release.Task.WaitAsync(cancellationToken);
        }
        await inner.AddToGroupAsync(connectionId, groupName, cancellationToken);
    }
    public Task RemoveFromGroupAsync(string connectionId, string groupName, CancellationToken cancellationToken = default) =>
        inner.RemoveFromGroupAsync(connectionId, groupName, cancellationToken);
}
sealed class BlockingKaraokeProxy : IClientProxy
{
    private int _block = 1;
    public TaskCompletionSource Entered { get; } = new(TaskCreationOptions.RunContinuationsAsynchronously);
    public TaskCompletionSource Release { get; } = new(TaskCreationOptions.RunContinuationsAsynchronously);
    public List<(string Method, object?[] Args)> Events { get; } = [];
    public async Task SendCoreAsync(string method, object?[] args, CancellationToken cancellationToken = default)
    {
        if (method == "karaokeChanged" && args is [true, null] && Interlocked.Exchange(ref _block, 0) == 1)
        {
            Entered.TrySetResult();
            await Release.Task.WaitAsync(cancellationToken);
        }
        Events.Add((method, args));
    }
}
sealed class ProxyRoomHubContext(IClientProxy proxy) : IHubContext<RoomHub>
{
    public IHubClients Clients => new TestClients(proxy);
    public IGroupManager Groups { get; } = new TestHubContext();
}
sealed class TestPrivateCallHubContext : IHubContext<PrivateCallHub>
{
    public TestProxy Proxy { get; } = new();
    public IHubClients Clients => new TestClients(Proxy);
    public IGroupManager Groups { get; } = new TestHubContext();
}
sealed class TestClients(IClientProxy proxy, List<(string Group, string Method)>? groupEvents = null) : IHubClients
{
    public IClientProxy All => proxy;
    public IClientProxy AllExcept(IReadOnlyList<string> excludedConnectionIds) => proxy;
    public IClientProxy Client(string connectionId) => proxy;
    public IClientProxy Clients(IReadOnlyList<string> connectionIds) => proxy;
    public IClientProxy Group(string groupName) => groupEvents is null ? proxy : new TestGroupProxy(proxy, groupName, groupEvents);
    public IClientProxy GroupExcept(string groupName, IReadOnlyList<string> excludedConnectionIds) => proxy;
    public IClientProxy Groups(IReadOnlyList<string> groupNames) => proxy;
    public IClientProxy User(string userId) => proxy;
    public IClientProxy Users(IReadOnlyList<string> userIds) => proxy;
}
sealed class TestCallerClients(IClientProxy proxy) : IHubCallerClients
{
    public List<(string Group, string Method)> GroupEvents { get; } = [];
    public List<(string Group, string Method, object?[] Args)> GroupPayloads { get; } = [];
    public List<(string Group, string Method)> OtherGroupEvents { get; } = [];
    public List<(string Connection, string Method, object?[] Args)> ClientEvents { get; } = [];
    public IClientProxy All => proxy;
    public IClientProxy Caller => proxy;
    public IClientProxy Others => proxy;
    public IClientProxy AllExcept(IReadOnlyList<string> excludedConnectionIds) => proxy;
    public IClientProxy Client(string connectionId) => new TestClientProxy(proxy, connectionId, ClientEvents);
    public IClientProxy Clients(IReadOnlyList<string> connectionIds) => proxy;
    public IClientProxy Group(string groupName) => new TestGroupProxy(proxy, groupName, GroupEvents, GroupPayloads);
    public IClientProxy GroupExcept(string groupName, IReadOnlyList<string> excludedConnectionIds) => proxy;
    public IClientProxy Groups(IReadOnlyList<string> groupNames) => proxy;
    public IClientProxy OthersInGroup(string groupName) => new TestGroupProxy(proxy, groupName, OtherGroupEvents);
    public IClientProxy User(string userId) => proxy;
    public IClientProxy Users(IReadOnlyList<string> userIds) => proxy;
}
sealed class TestClientProxy(IClientProxy inner, string connectionId, List<(string Connection, string Method, object?[] Args)> events) : IClientProxy
{
    public Task SendCoreAsync(string method, object?[] args, CancellationToken cancellationToken = default)
    {
        events.Add((connectionId, method, args));
        return inner.SendCoreAsync(method, args, cancellationToken);
    }
}
sealed class TestGroupProxy(IClientProxy inner, string groupName, List<(string Group, string Method)> events,
    List<(string Group, string Method, object?[] Args)>? payloads = null) : IClientProxy
{
    public Task SendCoreAsync(string method, object?[] args, CancellationToken cancellationToken = default)
    {
        events.Add((groupName, method));
        payloads?.Add((groupName, method, args));
        return inner.SendCoreAsync(method, args, cancellationToken);
    }
}
sealed class TestContext(string id, ClaimsPrincipal? user = null) : HubCallerContext
{
    public override string ConnectionId => id;
    public override string? UserIdentifier => null;
    public override ClaimsPrincipal? User => user;
    public override IDictionary<object, object?> Items { get; } = new Dictionary<object, object?>();
    public override IFeatureCollection Features { get; } = new FeatureCollection();
    public override CancellationToken ConnectionAborted => CancellationToken.None;
    public override void Abort() { }
}
