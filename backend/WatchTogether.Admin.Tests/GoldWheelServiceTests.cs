using Google.Apis.Auth.OAuth2;
using Microsoft.AspNetCore.SignalR;
using Microsoft.Extensions.Configuration;
using WatchTogether.Api.Hubs;
using WatchTogether.Api.Realtime;
using WatchTogether.Domain.Entities;
using WatchTogether.Infrastructure.Persistence;

internal static class GoldWheelServiceTests
{
    public static async Task Run(IConfiguration configuration)
    {
        await ColorLimitMigration(configuration);
        await InsufficientBalanceIsReportedByHub(configuration);
        var handler = new FakeFirebase();
        var database = new FirebaseRealtimeDatabase(new HttpClient(handler), GoogleCredential.FromAccessToken("test"), configuration);
        var wallet = new GoldWalletService(database, new SocialFeatureSettings(database));
        var clock = new TestClock { Now = new DateTimeOffset(2026, 1, 1, 8, 59, 0, TimeSpan.Zero) };
        var hub = new TestHubContext();
        var service = new GoldWheelService(database, wallet, hub, clock);
        await database.TryCreateAsync("goldWheel/settings", new GoldWheelSettings(MaximumColors: 3));
        Equal(4, (await service.GetSettingsAsync()).MaximumColors);
        await service.SetSettingsAsync(new GoldWheelSettings(MaximumColors: 3));
        Equal(3, (await service.GetSettingsAsync()).MaximumColors);
        await service.SetSettingsAsync(new GoldWheelSettings());
        var account = Guid.NewGuid();
        await database.TryCreateAsync($"wallets/{account:N}", new FirebaseWalletRecord { Balance = 1000 });
        await database.TryCreateAsync($"accounts/{account:N}",
            new FirebaseAccountRecord(account, "", "", "Deniz", "", 0, AvatarId: "fox"));
        var start = await service.GetAsync(account);
        await database.UpdateAsync<GoldWheelDocument>("goldWheel/current", state =>
        {
            state.Settings = new GoldWheelSettings(MaximumColors: 3);
            return state;
        });
        Equal(4, (await service.GetAsync(account)).Settings.MaximumColors);
        if (start.TargetRotation is not null)
            throw new Exception("The next spin must not be published during betting.");
        var operation = Guid.NewGuid();
        handler.FailPutPathOnAttempt = "goldWheel/current";
        handler.FailPutCountdown = 2;
        try
        {
            await service.BetAsync(account, "Deniz", start.RoundId, operation, "red", 100);
            throw new Exception("A failed bet confirmation must surface the error.");
        }
        catch (HttpRequestException) { }
        Equal(900, await wallet.GetBalanceAsync(account));
        service = new GoldWheelService(database, wallet, hub, clock);
        var recovered = await service.GetAsync(account);
        Equal(100, recovered.Bets["red"]);
        await service.BetAsync(account, "Deniz", start.RoundId, operation, "red", 100);
        Equal(900, await wallet.GetBalanceAsync(account));
        var other = Guid.NewGuid();
        await database.TryCreateAsync($"wallets/{other:N}", new FirebaseWalletRecord { Balance = 500 });
        await database.TryCreateAsync($"accounts/{other:N}",
            new FirebaseAccountRecord(other, "", "", "Ada", "", 0, AvatarId: "owl"));
        await service.BetAsync(other, "Ada", start.RoundId, Guid.NewGuid(), "blue", 50);
        await service.BetAsync(other, "Ada", start.RoundId, Guid.NewGuid(), "blue", 100);
        await database.UpdateAsync<GoldWheelDocument>("goldWheel/current", state =>
        {
            var rejected = new GoldWheelBet(Guid.NewGuid(), Guid.NewGuid(), "red", 500);
            state.Bets["rejected-test"] = new GoldWheelStoredBet(rejected, "Reddedilen", "rejected");
            return state;
        });
        var participants = (await service.GetAsync(account)).Participants;
        Equal(2, participants.Length);
        Equal(other, participants[0].AccountId);
        Equal(150, participants[0].Amount);
        Equal(account, participants[1].AccountId);
        Equal(100, participants[1].Amount);
        var avatars = await service.GetParticipantAvatarsAsync(account);
        Equal("owl", avatars.Single(item => item.AccountId == other).AvatarId!);
        Equal("fox", avatars.Single(item => item.AccountId == account).AvatarId!);

        clock.Now = clock.Now.AddSeconds(30);
        var revealed = await service.GetAsync(account);
        Equal(1, revealed.Multipliers.Count);
        if (revealed.TargetRotation is null || revealed.BaseRotation != 0)
            throw new Exception("The next spin must be scheduled before it starts.");
        await database.UpdateAsync<GoldWheelDocument>("goldWheel/current", state =>
        {
            state.ColorOrder = ["red", "orange", "yellow", "green", "blue", "purple"];
            state.WinningColor = "red";
            state.RecentResults = ["blue", "green"];
            return state;
        });
        clock.Now = clock.Now.AddSeconds(20);
        handler.FailNextPutPath = $"wallets/{account:N}";
        try
        {
            await service.GetAsync(account);
            throw new Exception("A failed payout must surface the error.");
        }
        catch (HttpRequestException) { }
        var pending = await database.GetAsync<GoldWheelDocument>("goldWheel/current")
            ?? throw new Exception("Wheel state is missing.");
        var credit = pending.PendingCredits.Single();
        await wallet.CreditAsync(credit.Value.AccountId, credit.Value.Amount, credit.Key, credit.Value.Description);
        service = new GoldWheelService(database, wallet, hub, clock);
        hub.Proxy.FailNextSend = true;
        try
        {
            await service.AdvanceAsync();
            throw new Exception("A failed balance notification must be retried.");
        }
        catch (IOException) { }
        await service.AdvanceAsync();
        var result = await service.GetAsync(account);
        Equal(1200, await wallet.GetBalanceAsync(account));
        if (!hub.GroupEvents.Contains((RoomHub.AccountGroup(account), "walletBalanceChanged")) ||
            !hub.Proxy.Arguments.Any(item => item.Method == "walletBalanceChanged" && (int)item.Args[0]! == 1200))
            throw new Exception("The winner must receive their updated balance without another bet.");
        Equal(300, result.Winners.Single().Amount);
        Equal(300, result.Leaderboard.Single().Winnings);
        Equal("fox", (await service.GetLeaderboardAvatarsAsync(account)).Single().AvatarId!);
        await database.UpdateAsync<FirebaseAccountRecord>($"accounts/{account:N}", current => current with { AvatarId = "owl" });
        Equal("owl", (await service.GetLeaderboardAvatarsAsync(account)).Single().AvatarId!);
        Equal("red,blue,green", string.Join(",", result.RecentResults));
        Equal("red", result.RecentResultDetails[0].Color);
        Equal(3, result.RecentResultDetails[0].Multiplier!.Value);
        if (result.RecentResultDetails[1].Multiplier is not null)
            throw new Exception("Legacy results must not invent multipliers.");
        var lateJoiner = await service.GetAsync(Guid.NewGuid());
        Equal(3, lateJoiner.RecentResultDetails[0].Multiplier!.Value);
        Equal("blue", lateJoiner.RecentResultDetails[1].Color);
        await service.GetAsync(account);
        Equal(1200, await wallet.GetBalanceAsync(account));

        clock.Now = clock.Now.AddSeconds(15);
        var next = await service.GetAsync(account);
        Equal(0, next.Participants.Length);
        Equal(1230, await wallet.GetBalanceAsync(account));
        Equal(0, next.Leaderboard.Length);
        await service.GetAsync(account);
        Equal(1230, await wallet.GetBalanceAsync(account));
        var settings = new GoldWheelSettings(2, 4, 8, 200, 1);
        await service.SetSettingsAsync(settings);
        Equal(settings, await service.GetSettingsAsync());
        Equal(new GoldWheelSettings(), (await service.GetAsync(account)).Settings);
        clock.Now = clock.Now.AddSeconds(58);
        var changed = await service.GetAsync(account);
        Equal(settings, changed.Settings);
        Equal("betting", changed.Phase);
        await service.BetAsync(account, "Deniz", changed.RoundId, Guid.NewGuid(), "red", 1);
        try
        {
            await service.BetAsync(account, "Deniz", changed.RoundId, Guid.NewGuid(), "blue", 1);
            throw new Exception("The round's configured color limit was not enforced.");
        }
        catch (InvalidOperationException exception) when (exception.Message.Contains("1 renge")) { }
        clock.Now = clock.Now.AddSeconds(2);
        Equal("revealing", (await service.GetAsync(account)).Phase);
        Console.WriteLine("PASS gold wheel payment recovery and daily bonus");
    }

    private static async Task InsufficientBalanceIsReportedByHub(IConfiguration configuration)
    {
        var database = new FirebaseRealtimeDatabase(new HttpClient(new FakeFirebase()), GoogleCredential.FromAccessToken("test"), configuration);
        var wallet = new GoldWalletService(database, new SocialFeatureSettings(database));
        var clock = new TestClock { Now = new DateTimeOffset(2026, 1, 1, 8, 0, 0, TimeSpan.Zero) };
        var clients = new TestHubContext();
        var service = new GoldWheelService(database, wallet, clients, clock);
        var account = Guid.NewGuid();
        var presence = new RoomPresence();
        var room = presence.GetOrCreate(GoldParty.RoomId, true, false, null, false);
        room.Members.Add("wheel-player", new LiveMember("wheel-player", "Deniz", false, false, false, account));
        presence.Track("wheel-player", GoldParty.RoomId);
        var hub = new RoomHub(null!, presence, null!, wallet, null!, null!, null!, null!, null!, null!, null!, null!, null!, null!, goldWheel: service)
        {
            Context = new TestContext("wheel-player"),
            Clients = new TestCallerClients(clients.Proxy)
        };
        var round = await service.GetAsync(account);
        var rejectedOperation = Guid.NewGuid();
        for (var attempt = 0; attempt < 2; attempt++)
        {
            try
            {
                await hub.PlaceGoldWheelBet(round.RoundId, rejectedOperation, "red", 10);
                throw new Exception("Insufficient balance did not reject the bet.");
            }
            catch (HubException exception) when (exception.Message == "Bakiye yetersiz.") { }
        }
        await database.PatchRootAsync(new Dictionary<string, object?>
        {
            [$"wallets/{account:N}"] = new FirebaseWalletRecord { Balance = 20 }
        });
        var placed = await hub.PlaceGoldWheelBet(round.RoundId, Guid.NewGuid(), "red", 10);
        Equal(10, placed.Bets["red"]);
        Equal(10, await wallet.GetBalanceAsync(account));
    }

    private static async Task ColorLimitMigration(IConfiguration configuration)
    {
        var database = new FirebaseRealtimeDatabase(new HttpClient(new FakeFirebase()), GoogleCredential.FromAccessToken("test"), configuration);
        var wallet = new GoldWalletService(database, new SocialFeatureSettings(database));
        var clock = new TestClock { Now = new DateTimeOffset(2026, 1, 1, 8, 0, 0, TimeSpan.Zero) };
        var service = new GoldWheelService(database, wallet, new TestHubContext(), clock);
        var account = Guid.NewGuid();
        await database.TryCreateAsync($"wallets/{account:N}", new FirebaseWalletRecord { Balance = 1000 });
        await database.TryCreateAsync("goldWheel/settings", new GoldWheelSettings(MaximumColors: 3));
        var round = await service.GetAsync(account);
        Equal(4, round.Settings.MaximumColors);
        foreach (var color in new[] { "red", "orange", "yellow", "green" })
            round = await service.BetAsync(account, "Deniz", round.RoundId, Guid.NewGuid(), color, 1);
        try
        {
            await service.BetAsync(account, "Deniz", round.RoundId, Guid.NewGuid(), "blue", 1);
            throw new Exception("A fifth color must be rejected.");
        }
        catch (InvalidOperationException exception) when (exception.Message.Contains("4 renge")) { }
        await service.SetSettingsAsync(new GoldWheelSettings(MaximumColors: 3));
        Equal(4, (await service.GetAsync(account)).Settings.MaximumColors);
        clock.Now = clock.Now.AddSeconds(54);
        round = await service.GetAsync(account);
        Equal(3, round.Settings.MaximumColors);
        foreach (var color in new[] { "red", "orange", "yellow" })
            round = await service.BetAsync(account, "Deniz", round.RoundId, Guid.NewGuid(), color, 1);
        try
        {
            await service.BetAsync(account, "Deniz", round.RoundId, Guid.NewGuid(), "green", 1);
            throw new Exception("An intentionally configured three-color limit must be retained.");
        }
        catch (InvalidOperationException exception) when (exception.Message.Contains("3 renge")) { }
    }

    private static void Equal<T>(T expected, T actual) where T : notnull
    {
        if (!EqualityComparer<T>.Default.Equals(expected, actual))
            throw new Exception($"Expected {expected}; got {actual}.");
    }
}
