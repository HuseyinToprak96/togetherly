namespace WatchTogether.Application.Contracts;

public static class MeetingPoint
{
    public static readonly Guid RoomId = Guid.Parse("c0000000-0000-0000-0000-000000000007");
    public const string JoinCode = "MEET001";
    public const int SeatCount = 10;
    public const int OwnerPrice = 5;
    public const long OfferDurationMilliseconds = 30_000;

    public static int? TableForSeat(int? seat) => seat switch
    {
        >= 0 and <= 1 => 0,
        >= 2 and <= 3 => 1,
        >= 4 and <= 5 => 2,
        >= 6 and <= 9 => 3,
        _ => null
    };

    public static bool SameTable(int? first, int? second) =>
        TableForSeat(first) is { } table && TableForSeat(second) == table;

    public static string AccessPath(Guid accountId) => $"meetingPoint/access/{accountId:N}";
    public static string StatePath => $"meetingPoint/state";
}

public sealed record MeetingPointOfferView(int Table, Guid AccountId, long ExpiresAt, Guid OperationId);
public sealed record MeetingPointCoffeeView(Guid AccountId, string CoffeeId, long ExpiresAt);
public sealed record MeetingPointView(
    IReadOnlyDictionary<string, Guid> Owners,
    IReadOnlyDictionary<string, MeetingPointOfferView> Offers,
    IReadOnlyList<MeetingPointCoffeeView> Coffees,
    long ServerTime);

public sealed class FirebaseMeetingPointRecord
{
    public Dictionary<string, Guid> Owners { get; set; } = new();
    public Dictionary<string, FirebaseMeetingPointOfferRecord> Offers { get; set; } = new();
    public Dictionary<string, List<Guid>> Declined { get; set; } = new();
    public Dictionary<string, long> SeatedAt { get; set; } = new();
    public Dictionary<string, FirebaseMeetingPointCoffeeRecord> Coffees { get; set; } = new();
    public Dictionary<string, FirebaseMeetingPointOrderRecord> Orders { get; set; } = new();
}

public sealed record FirebaseMeetingPointOfferRecord(Guid AccountId, Guid OperationId, long ExpiresAt);
public sealed record FirebaseMeetingPointCoffeeRecord(string CoffeeId, long ExpiresAt, Guid OperationId);
public sealed record FirebaseMeetingPointOrderRecord(
    Guid PayerAccountId, Guid RecipientAccountId, string CoffeeId, int Price,
    long CreatedAt, long ExpiresAt);
