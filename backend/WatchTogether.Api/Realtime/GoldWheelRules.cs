namespace WatchTogether.Api.Realtime;

public sealed record GoldWheelBet(Guid OperationId, Guid AccountId, string Color, int Amount);
public sealed record GoldWheelWinner(Guid AccountId, int Amount);

public sealed record GoldWheelSettings(
    int BettingSeconds = 30,
    int RevealSeconds = 10,
    int ResultSeconds = 3,
    int MaximumBet = 1000,
    int MaximumColors = 4,
    int? ColorLimitVersion = null)
{
    public void Validate()
    {
        if (BettingSeconds is < 1 or > 600 || RevealSeconds is < 1 or > 600 ||
            ResultSeconds is < 1 or > 600 ||
            MaximumBet is < 1 or > 1_000_000 || MaximumColors is < 1 or > GoldWheelRules.MaximumSelectableColors)
            throw new ArgumentOutOfRangeException(nameof(GoldWheelSettings), "Çark ayarları geçerli aralıkta olmalı.");
    }
}

public static class GoldWheelRules
{
    public const long BettingMilliseconds = 30_000;
    public const long RevealMilliseconds = 10_000;
    public const long SpinMilliseconds = 10_000;
    public const long ResultMilliseconds = 3_000;
    public const int MaximumBet = 1_000;
    public const int MaximumSelectableColors = 4;

    private static readonly string[] Colors = ["red", "orange", "yellow", "green", "blue", "purple", "pink", "cyan"];
    private static readonly string[] LegacyColors = ["red", "orange", "yellow", "green", "blue", "purple"];
    private static readonly int[] Multipliers = [3, 5, 6, 7, 8, 9, 10, 15];
    private static readonly int[] LegacyMultipliers = [3, 5, 6, 7, 8, 10];
    private static readonly int[] Chips = [1, 5, 10, 50, 100, 1000];

    public static string Phase(long startedAt, long now, GoldWheelSettings? settings = null)
    {
        settings ??= new();
        var elapsed = checked(now - startedAt);
        if (elapsed < 0) throw new ArgumentOutOfRangeException(nameof(now));
        var betting = settings.BettingSeconds * 1000L;
        var reveal = settings.RevealSeconds * 1000L;
        var spin = SpinMilliseconds;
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
        var multipliers = MultipliersFor(colorOrder.Count);
        var phase = Phase(startedAt, now, settings);
        var count = phase switch
        {
            "betting" => 0,
            "revealing" => Math.Min(multipliers.Length,
                (int)((now - startedAt - settings.BettingSeconds * 1000L) * multipliers.Length / (settings.RevealSeconds * 1000L)) + 1),
            _ => multipliers.Length
        };
        var visible = new Dictionary<string, int>(StringComparer.Ordinal);
        for (var index = 0; index < count; index++) visible.Add(colorOrder[index], multipliers[index]);
        return visible;
    }

    public static GoldWheelWinner[] CalculateWinners(IReadOnlyCollection<GoldWheelBet> bets,
        IReadOnlyList<string> colorOrder, string winningColor)
    {
        ValidateOrder(colorOrder);
        var multipliers = MultipliersFor(colorOrder.Count);
        var index = -1;
        for (var i = 0; i < colorOrder.Count; i++)
            if (colorOrder[i] == winningColor) { index = i; break; }
        if (index < 0) throw new ArgumentException("Kazanan renk geçersiz.", nameof(winningColor));
        return bets.Where(bet => bet.Color == winningColor)
            .GroupBy(bet => bet.AccountId)
            .Select(group => new GoldWheelWinner(group.Key, checked(group.Sum(bet => bet.Amount) * multipliers[index])))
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

    public static long TargetRotation(long rotation, string winningColor, IReadOnlyList<string>? wheelColors = null)
    {
        wheelColors ??= Colors;
        var index = -1;
        for (var i = 0; i < wheelColors.Count; i++)
            if (wheelColors[i] == winningColor) { index = i; break; }
        if (index < 0) throw new ArgumentException("Kazanan renk geçersiz.", nameof(winningColor));
        var target = (338 - 45 * index + 360) % 360;
        var current = (rotation % 360 + 360) % 360;
        return checked(rotation + 2880 + (target - current + 360) % 360);
    }

    private static void ValidateOrder(IReadOnlyList<string> colorOrder)
    {
        if (colorOrder.Count is not (6 or 8) ||
            colorOrder.Distinct(StringComparer.Ordinal).Count() != colorOrder.Count ||
            colorOrder.Any(color => !Colors.Contains(color, StringComparer.Ordinal)) ||
            (colorOrder.Count == 6 && colorOrder.Any(color => !LegacyColors.Contains(color, StringComparer.Ordinal))))
            throw new ArgumentException("Çark çarpanları geçersiz.", nameof(colorOrder));
    }

    private static int[] MultipliersFor(int colorCount) => colorCount switch
    {
        6 => LegacyMultipliers,
        8 => Multipliers,
        _ => throw new ArgumentException("Çark çarpanları geçersiz.", nameof(colorCount))
    };
}
