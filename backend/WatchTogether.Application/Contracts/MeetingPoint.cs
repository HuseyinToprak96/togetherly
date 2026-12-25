using System.Text.Json;
using System.Text.Json.Serialization;

namespace WatchTogether.Application.Contracts;

public static class MeetingPoint
{
    public static readonly Guid RoomId = Guid.Parse("c0000000-0000-0000-0000-000000000007");
    public const string JoinCode = "MEET001";
    public const int SeatCount = 10;
    public const int OwnerPrice = 20;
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
    public const string AllUsersAccessPath = "meetingPoint/settings/allUsers";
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
    public int SchemaVersion { get; set; } = 1;
    [JsonConverter(typeof(FirebaseNumericKeyDictionaryConverter<Guid>))]
    public Dictionary<string, Guid> Owners { get; set; } = new();
    [JsonConverter(typeof(FirebaseNumericKeyDictionaryConverter<FirebaseMeetingPointOfferRecord>))]
    public Dictionary<string, FirebaseMeetingPointOfferRecord> Offers { get; set; } = new();
    [JsonConverter(typeof(FirebaseNumericKeyDictionaryConverter<List<Guid>>))]
    public Dictionary<string, List<Guid>> Declined { get; set; } = new();
    public Dictionary<string, long> SeatedAt { get; set; } = new();
    public Dictionary<string, FirebaseMeetingPointCoffeeRecord> Coffees { get; set; } = new();
    public Dictionary<string, FirebaseMeetingPointOrderRecord> Orders { get; set; } = new();
}

public sealed class FirebaseNumericKeyDictionaryConverter<T> : JsonConverter<Dictionary<string, T>>
{
    public override Dictionary<string, T> Read(ref Utf8JsonReader reader, Type typeToConvert, JsonSerializerOptions options)
    {
        if (reader.TokenType != JsonTokenType.StartArray)
            return JsonSerializer.Deserialize<Dictionary<string, T>>(ref reader, options)
                ?? throw new JsonException("Masa durumu geçersiz.");

        using var document = JsonDocument.ParseValue(ref reader);
        var result = new Dictionary<string, T>();
        var index = 0;
        foreach (var item in document.RootElement.EnumerateArray())
        {
            if (item.ValueKind != JsonValueKind.Null)
                result[index.ToString(System.Globalization.CultureInfo.InvariantCulture)] =
                    item.Deserialize<T>(options) ?? throw new JsonException("Masa durumu geçersiz.");
            index++;
        }
        return result;
    }

    public override void Write(Utf8JsonWriter writer, Dictionary<string, T> value, JsonSerializerOptions options) =>
        JsonSerializer.Serialize(writer, value, options);
}

public sealed record FirebaseMeetingPointOfferRecord(Guid AccountId, Guid OperationId, long ExpiresAt);
public sealed record FirebaseMeetingPointCoffeeRecord(string CoffeeId, long ExpiresAt, Guid OperationId);
public sealed record FirebaseMeetingPointOrderRecord(
    Guid PayerAccountId, Guid RecipientAccountId, string CoffeeId, int Price,
    long CreatedAt, long ExpiresAt);
