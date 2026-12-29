using WatchTogether.Api.Realtime;

internal static class GoldWheelRulesTests
{
    public static void Run()
    {
        const long start = 1_000_000;
        string[] colors = ["red", "blue", "green", "purple", "yellow", "orange"];
        var player = Guid.NewGuid();
        var other = Guid.NewGuid();
        var operation = Guid.NewGuid();
        var bets = new List<GoldWheelBet> { new(operation, player, "red", 100), new(Guid.NewGuid(), other, "red", 50) };

        Equal("betting", GoldWheelRules.Phase(start, start + 29_999));
        Equal("revealing", GoldWheelRules.Phase(start, start + 30_000));
        Equal("spinning", GoldWheelRules.Phase(start, start + 40_000));
        Equal("result", GoldWheelRules.Phase(start, start + 55_000));
        Equal("finished", GoldWheelRules.Phase(start, start + 58_000));
        var custom = new GoldWheelSettings(2, 4, 6, 8, 200, 1);
        Equal("revealing", GoldWheelRules.Phase(start, start + 2_000, custom));
        Equal("spinning", GoldWheelRules.Phase(start, start + 6_000, custom));
        Equal("result", GoldWheelRules.Phase(start, start + 12_000, custom));
        Equal("finished", GoldWheelRules.Phase(start, start + 20_000, custom));
        Equal(2, GoldWheelRules.VisibleMultipliers(start, start + 2_667, colors, custom).Count);
        Throws<InvalidOperationException>(() => GoldWheelRules.ValidateBet(start, start, player, Guid.NewGuid(), "blue", 1, bets, custom));
        var atCustomLimit = new[] { new GoldWheelBet(Guid.NewGuid(), player, "red", 100), new GoldWheelBet(Guid.NewGuid(), player, "red", 100) };
        Throws<InvalidOperationException>(() => GoldWheelRules.ValidateBet(start, start, player, Guid.NewGuid(), "red", 1, atCustomLimit, custom));
        Throws<ArgumentOutOfRangeException>(() => new GoldWheelSettings(MaximumColors: 7).Validate());
        Equal(0, GoldWheelRules.VisibleMultipliers(start, start + 29_999, colors).Count);
        var first = GoldWheelRules.VisibleMultipliers(start, start + 30_000, colors);
        Equal(1, first.Count);
        Equal(3, first["red"]);
        Equal(2, GoldWheelRules.VisibleMultipliers(start, start + 31_667, colors).Count);
        Equal(6, GoldWheelRules.VisibleMultipliers(start, start + 39_999, colors).Count);

        GoldWheelRules.ValidateBet(start, start + 29_999, player, operation, "red", 100, bets);
        Throws<InvalidOperationException>(() => GoldWheelRules.ValidateBet(start, start + 30_000, player, Guid.NewGuid(), "red", 1, bets));
        Throws<InvalidOperationException>(() => GoldWheelRules.ValidateBet(start, start, player, operation, "blue", 100, bets));
        Throws<ArgumentException>(() => GoldWheelRules.ValidateBet(start, start, player, Guid.NewGuid(), "red", 20, bets));
        var threeColors = new List<GoldWheelBet>(bets)
        {
            new(Guid.NewGuid(), player, "blue", 100),
            new(Guid.NewGuid(), player, "green", 100)
        };
        Throws<InvalidOperationException>(() => GoldWheelRules.ValidateBet(start, start, player, Guid.NewGuid(), "purple", 1, threeColors));
        var limit = Enumerable.Range(0, 10).Select(_ => new GoldWheelBet(Guid.NewGuid(), player, "red", 100)).ToArray();
        Throws<InvalidOperationException>(() => GoldWheelRules.ValidateBet(start, start, player, Guid.NewGuid(), "red", 1, limit));
        var winners = GoldWheelRules.CalculateWinners(bets, colors, "red");
        Equal(2, winners.Length);
        Equal(300, winners.Single(winner => winner.AccountId == player).Amount);
        Equal(150, winners.Single(winner => winner.AccountId == other).Amount);
        Equal(100, GoldWheelRules.DailyBonus(1000, 1));
        Equal(50, GoldWheelRules.DailyBonus(1000, 2));
        Equal(30, GoldWheelRules.DailyBonus(1000, 3));
        Equal(0, GoldWheelRules.DailyBonus(1000, 4));
        string[] wheelColors = ["red", "orange", "yellow", "green", "blue", "purple"];
        foreach (var previous in new long[] { 0, 1530 })
            for (var index = 0; index < wheelColors.Length; index++)
            {
                var target = GoldWheelRules.TargetRotation(previous, wheelColors[index]);
                Equal(270L, ((index * 60L - 60 + target) % 360 + 360) % 360);
                if (target - previous < 1080) throw new Exception("Wheel must turn at least three times.");
            }
        Throws<ArgumentException>(() => GoldWheelRules.VisibleMultipliers(start, start, ["red", "red", "green", "purple", "yellow", "orange"]));
        Console.WriteLine("PASS gold wheel rules");
    }

    private static void Equal<T>(T expected, T actual) where T : notnull
    {
        if (!EqualityComparer<T>.Default.Equals(expected, actual))
            throw new Exception($"Expected {expected}; got {actual}.");
    }

    private static void Throws<T>(Action action) where T : Exception
    {
        try { action(); }
        catch (T) { return; }
        throw new Exception($"Expected {typeof(T).Name}.");
    }
}
