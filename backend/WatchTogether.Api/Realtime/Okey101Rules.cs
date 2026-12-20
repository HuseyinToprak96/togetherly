namespace WatchTogether.Api.Realtime;

public enum Okey101Color { Red, Blue, Black, Yellow }

// Tile data must be resolved from the server's hand, not accepted from a client.
public sealed record Okey101Tile(int Id, Okey101Color Color, int Number, bool IsJoker = false, bool IsFalseJoker = false);

public sealed record Okey101Placement(Okey101Tile Tile, Okey101Color Color, int Number);

public static class Okey101Rules
{
    public const int MinimumOpeningPoints = 101;
    public const int MinimumOpeningPairs = 5;

    public static bool IsValidMeld(IReadOnlyList<Okey101Placement> placements)
    {
        if (placements.Count < 3 || !HasValidPlacements(placements)) return false;

        var sameNumber = placements.Select(p => p.Number).Distinct().Count() == 1;
        if (sameNumber && placements.Count <= 4 && placements.Select(p => p.Color).Distinct().Count() == placements.Count)
            return true;

        if (placements.Count > 13 || placements.Select(p => p.Color).Distinct().Count() != 1)
            return false;

        var numbers = placements.Select(p => p.Number).Order().ToArray();
        return numbers.Distinct().Count() == numbers.Length && numbers[^1] - numbers[0] == numbers.Length - 1;
    }

    public static bool IsValidSeriesOpening(IReadOnlyList<IReadOnlyList<Okey101Placement>> melds, int minimumPoints = MinimumOpeningPoints)
    {
        if (melds.Count == 0 || melds.Any(meld => !IsValidMeld(meld))) return false;
        var placements = melds.SelectMany(meld => meld).ToArray();
        return HasDistinctTiles(placements) && placements.Sum(p => p.Number) >= minimumPoints;
    }

    public static bool IsValidPairOpening(IReadOnlyList<IReadOnlyList<Okey101Placement>> pairs, int minimumPairs = MinimumOpeningPairs)
    {
        if (pairs.Count < minimumPairs) return false;
        if (pairs.Any(pair => !IsValidPair(pair))) return false;
        return HasDistinctTiles(pairs.SelectMany(pair => pair));
    }

    public static bool IsValidPair(IReadOnlyList<Okey101Placement> pair) =>
        pair.Count == 2 && HasValidPlacements(pair) &&
        pair[0].Color == pair[1].Color && pair[0].Number == pair[1].Number;

    private static bool HasValidPlacements(IReadOnlyList<Okey101Placement> placements) =>
        HasDistinctTiles(placements) && placements.All(p =>
            Enum.IsDefined(p.Tile.Color) && p.Tile.Number is >= 1 and <= 13 &&
            Enum.IsDefined(p.Color) && p.Number is >= 1 and <= 13 &&
            (p.Tile.IsJoker || p.Tile.Color == p.Color && p.Tile.Number == p.Number));

    private static bool HasDistinctTiles(IEnumerable<Okey101Placement> placements)
    {
        var ids = new HashSet<int>();
        return placements.All(p => ids.Add(p.Tile.Id));
    }
}
