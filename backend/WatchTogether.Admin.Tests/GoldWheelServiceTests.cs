using Google.Apis.Auth.OAuth2;
using Microsoft.Extensions.Configuration;
using WatchTogether.Api.Realtime;
using WatchTogether.Infrastructure.Persistence;

internal static class GoldWheelServiceTests
{
    public static async Task Run(IConfiguration configuration)
    {
        var handler = new FakeFirebase();
        var database = new FirebaseRealtimeDatabase(new HttpClient(handler), GoogleCredential.FromAccessToken("test"), configuration);
        var wallet = new GoldWalletService(database, new SocialFeatureSettings(database));
        var clock = new TestClock { Now = new DateTimeOffset(2026, 1, 1, 8, 59, 0, TimeSpan.Zero) };
        var service = new GoldWheelService(database, wallet, clock);
        var account = Guid.NewGuid();
        await database.TryCreateAsync($"wallets/{account:N}", new FirebaseWalletRecord { Balance = 1000 });
        var start = await service.GetAsync(account);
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
        service = new GoldWheelService(database, wallet, clock);
        var recovered = await service.GetAsync(account);
        Equal(100, recovered.Bets["red"]);
        await service.BetAsync(account, "Deniz", start.RoundId, operation, "red", 100);
        Equal(900, await wallet.GetBalanceAsync(account));

        clock.Now = clock.Now.AddSeconds(30);
        var revealed = await service.GetAsync(account);
        Equal(1, revealed.Multipliers.Count);
        if (revealed.TargetRotation is null || revealed.BaseRotation != 0)
            throw new Exception("The next spin must be scheduled before it starts.");
        await database.UpdateAsync<GoldWheelDocument>("goldWheel/current", state =>
        {
            state.ColorOrder = ["red", "orange", "yellow", "green", "blue", "purple"];
            state.WinningColor = "red";
            return state;
        });
        clock.Now = clock.Now.AddSeconds(25);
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
        service = new GoldWheelService(database, wallet, clock);
        var result = await service.GetAsync(account);
        Equal(1200, await wallet.GetBalanceAsync(account));
        Equal(300, result.Winners.Single().Amount);
        Equal(300, result.Leaderboard.Single().Winnings);
        Equal("red", result.RecentResults.Single());
        var lateJoiner = await service.GetAsync(Guid.NewGuid());
        Equal("red", lateJoiner.RecentResults.Single());
        await service.GetAsync(account);
        Equal(1200, await wallet.GetBalanceAsync(account));

        clock.Now = clock.Now.AddSeconds(5);
        var next = await service.GetAsync(account);
        Equal(1230, await wallet.GetBalanceAsync(account));
        Equal(0, next.Leaderboard.Length);
        await service.GetAsync(account);
        Equal(1230, await wallet.GetBalanceAsync(account));
        var settings = new GoldWheelSettings(2, 4, 6, 8, 200, 1);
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

    private static void Equal<T>(T expected, T actual) where T : notnull
    {
        if (!EqualityComparer<T>.Default.Equals(expected, actual))
            throw new Exception($"Expected {expected}; got {actual}.");
    }
}
