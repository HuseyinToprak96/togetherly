namespace WatchTogether.Api.Realtime;

public sealed record GoldWheelBet(Guid OperationId, Guid AccountId, string Color, int Amount);
public sealed record GoldWheelWinner(Guid AccountId, int Amount);

public sealed record GoldWheelSettings(
    int BettingSeconds = 30,
    int RevealSeconds = 10,
    int SpinSeconds = 15,
    int ResultSeconds = 3,
    int MaximumBet = 1000,
    int MaximumColors = 3)
{
    public void Validate()
    {
        if (BettingSeconds is < 1 or > 600 || RevealSeconds is < 1 or > 600 ||
            SpinSeconds is < 1 or > 600 || ResultSeconds is < 1 or > 600 ||
            MaximumBet is < 1 or > 1_000_000 || MaximumColors is < 1 or > 6)
            throw new ArgumentOutOfRangeException(nameof(GoldWheelSettings), "Çark ayarları geçerli aralıkta olmalı.");
    }
}

public static class GoldWheelRules
{
    public const long BettingMilliseconds = 30_000;
    public const long RevealMilliseconds = 10_000;
    public const long SpinMilliseconds = 15_000;
    public const long ResultMilliseconds = 3_000;
    public const int MaximumBet = 1_000;

    private static readonly string[] Colors = ["red", "orange", "yellow", "green", "blue", "purple"];
    private static readonly int[] Multipliers = [3, 5, 6, 7, 8, 10];
    private static readonly int[] Chips = [1, 5, 10, 50, 100];

    public static string Phase(long startedAt, long now, GoldWheelSettings? settings = null)
    {
        settings ??= new();
        var elapsed = checked(now - startedAt);
        if (elapsed < 0) throw new ArgumentOutOfRangeException(nameof(now));
        var betting = settings.BettingSeconds * 1000L;
        var reveal = settings.RevealSeconds * 1000L;
        var spin = settings.SpinSeconds * 1000L;
        if (elapsed < betting) return "betting";
        if (elapsed < betting + reveal) return "revealing";
        if (elapsed < betting + reveal + spin) return "spinning";
        if (elapsed < betting + reveal + spin + settings.ResultSeconds * 1000L) return "result";
        return "finished";
    }

    public static void ValidateBet(long startedAt, long now, Guid accountId, Guid operationId, string color,
        int amount, IReadOnlyCollection<GoldWheelBet> bets, GoldWheelSettings? settings = null)
    {
        settings ??= new();
        if (Phase(startedAt, now, settings) != "betting")
            throw new InvalidOperationException("Bu tur için bahis süresi bitti.");
        if (accountId == Guid.Empty || operationId == Guid.Empty ||
            !Colors.Contains(color, StringComparer.Ordinal) || !Chips.Contains(amount))
            throw new ArgumentException("Bahis bilgileri geçersiz.");
        var existing = bets.FirstOrDefault(bet => bet.OperationId == operationId && bet.AccountId == accountId);
        if (existing is not null)
        {
            if (existing.Color != color || existing.Amount != amount)
                throw new InvalidOperationException("Bahis işlem kimliği başka bir bahis için kullanılmış.");
            return;
        }
        var accountBets = bets.Where(bet => bet.AccountId == accountId).ToArray();
        if (accountBets.Sum(bet => (long)bet.Amount) + amount > settings.MaximumBet)
            throw new InvalidOperationException($"Bir turda en fazla {settings.MaximumBet} altın bırakılabilir.");
        if (accountBets.Select(bet => bet.Color).Distinct(StringComparer.Ordinal).Count() >= settings.MaximumColors &&
            accountBets.All(bet => bet.Color != color))
            throw new InvalidOperationException($"Bir turda en fazla {settings.MaximumColors} renge altın bırakılabilir.");
    }

    public static Dictionary<string, int> VisibleMultipliers(long startedAt, long now, IReadOnlyList<string> colorOrder,
        GoldWheelSettings? settings = null)
    {
        settings ??= new();
        ValidateOrder(colorOrder);
        var phase = Phase(startedAt, now, settings);
        var count = phase switch
        {
            "betting" => 0,
            "revealing" => Math.Min(Multipliers.Length,
                (int)((now - startedAt - settings.BettingSeconds * 1000L) * Multipliers.Length / (settings.RevealSeconds * 1000L)) + 1),
            _ => Multipliers.Length
        };
        var visible = new Dictionary<string, int>(StringComparer.Ordinal);
        for (var index = 0; index < count; index++) visible.Add(colorOrder[index], Multipliers[index]);
        return visible;
    }

    public static GoldWheelWinner[] CalculateWinners(IReadOnlyCollection<GoldWheelBet> bets,
        IReadOnlyList<string> colorOrder, string winningColor)
    {
        ValidateOrder(colorOrder);
        var index = -1;
        for (var i = 0; i < colorOrder.Count; i++)
            if (colorOrder[i] == winningColor) { index = i; break; }
        if (index < 0) throw new ArgumentException("Kazanan renk geçersiz.", nameof(winningColor));
        return bets.Where(bet => bet.Color == winningColor)
            .GroupBy(bet => bet.AccountId)
            .Select(group => new GoldWheelWinner(group.Key, checked(group.Sum(bet => bet.Amount) * Multipliers[index])))
            .OrderByDescending(winner => winner.Amount)
            .ThenBy(winner => winner.AccountId)
            .ToArray();
    }

    public static int DailyBonus(int winnings, int rank)
    {
        if (winnings < 0) throw new ArgumentOutOfRangeException(nameof(winnings));
        var percentage = rank switch { 1 => 10, 2 => 5, 3 => 3, _ => 0 };
        return checked((int)((long)winnings * percentage / 100));
    }

    public static long TargetRotation(long rotation, string winningColor)
    {
        var index = Array.IndexOf(Colors, winningColor);
        if (index < 0) throw new ArgumentException("Kazanan renk geçersiz.", nameof(winningColor));
        var target = (330 - 60 * index + 360) % 360;
        var current = (rotation % 360 + 360) % 360;
        return checked(rotation + 1080 + (target - current + 360) % 360);
    }

    private static void ValidateOrder(IReadOnlyList<string> colorOrder)
    {
        if (colorOrder.Count != Colors.Length ||
            colorOrder.Distinct(StringComparer.Ordinal).Count() != Colors.Length ||
            colorOrder.Any(color => !Colors.Contains(color, StringComparer.Ordinal)))
            throw new ArgumentException("Çark çarpanları geçersiz.", nameof(colorOrder));
    }
}
