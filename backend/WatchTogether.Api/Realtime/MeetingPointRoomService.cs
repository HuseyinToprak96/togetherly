using WatchTogether.Application.Contracts;
using WatchTogether.Infrastructure.Persistence;

namespace WatchTogether.Api.Realtime;

public sealed class MeetingPointRoomService(FirebaseRealtimeDatabase database, GoldWalletService wallet)
{
    private static readonly IReadOnlyDictionary<string, (string Name, int Price)> Coffees =
        new Dictionary<string, (string, int)>(StringComparer.Ordinal)
        {
            ["turkish"] = ("Türk kahvesi", 5),
            ["americano"] = ("Americano", 8),
            ["latte"] = ("Latte", 10),
            ["mocha"] = ("Mocha", 12)
        };
    private const long CoffeeDurationMilliseconds = 5 * 60 * 1000L;

    public async Task<MeetingPointView> GetStateAsync(LiveRoom room, CancellationToken cancellationToken = default)
    {
        if (room.Id != MeetingPoint.RoomId) throw new InvalidOperationException("Bu oda Buluşma Noktası değil.");
        var now = LiveRoom.Now();
        var members = CurrentSeatedMembers(room);
        await EnsureRecordAsync(cancellationToken);
        var record = await database.UpdateAsync<FirebaseMeetingPointRecord>(MeetingPoint.StatePath, current =>
        {
            for (var table = 0; table < 4; table++)
            {
                var key = TableKey(table);
                var seated = members.Where(member => MeetingPoint.TableForSeat(member.SeatIndex) == table).ToArray();
                foreach (var member in seated)
                    current.SeatedAt.TryAdd(SeatKey(table, member.AccountId!.Value), now);
                foreach (var seatKey in current.SeatedAt.Keys.Where(value => value.StartsWith($"{key}:", StringComparison.Ordinal) &&
                             seated.All(member => SeatKey(table, member.AccountId!.Value) != value)).ToArray())
                    current.SeatedAt.Remove(seatKey);

                if (seated.Length == 0)
                {
                    current.Owners.Remove(key);
                    current.Offers.Remove(key);
                    current.Declined.Remove(key);
                    continue;
                }
                if (current.Owners.TryGetValue(key, out var owner) &&
                    !seated.Any(member => member.AccountId == owner))
                    current.Owners.Remove(key);
                if (current.Offers.TryGetValue(key, out var offer) &&
                    (offer.ExpiresAt <= now || !seated.Any(member => member.AccountId == offer.AccountId)))
                {
                    AddDeclined(current, table, offer.AccountId);
                    current.Offers.Remove(key);
                }
                if (!current.Owners.ContainsKey(key) && !current.Offers.ContainsKey(key))
                {
                    var declined = current.Declined.GetValueOrDefault(key) ?? [];
                    var next = seated.Where(member => !declined.Contains(member.AccountId!.Value))
                        .OrderBy(member => current.SeatedAt[SeatKey(table, member.AccountId!.Value)])
                        .ThenBy(member => member.AccountId)
                        .FirstOrDefault();
                    if (next?.AccountId is { } nextId)
                        current.Offers[key] = new FirebaseMeetingPointOfferRecord(nextId, Guid.NewGuid(), now + MeetingPoint.OfferDurationMilliseconds);
                }
            }
            foreach (var coffeeKey in current.Coffees.Where(pair => pair.Value.ExpiresAt <= now)
                         .Select(pair => pair.Key).ToArray())
                current.Coffees.Remove(coffeeKey);
            return current;
        }, cancellationToken);
        return ToView(record, now);
    }

    public async Task<MeetingPointView> AnswerOwnershipAsync(LiveRoom room, Guid accountId, bool accept,
        CancellationToken cancellationToken = default)
    {
        var view = await GetStateAsync(room, cancellationToken);
        var table = CurrentSeatedMembers(room).Where(member => member.AccountId == accountId)
            .Select(member => MeetingPoint.TableForSeat(member.SeatIndex)).FirstOrDefault(value => value is not null);
        if (table is null || !view.Offers.TryGetValue(TableKey(table.Value), out var offer) ||
            offer.AccountId != accountId || offer.ExpiresAt <= LiveRoom.Now())
            throw new InvalidOperationException("Bu masa için geçerli sahiplik teklifin yok.");
        if (accept)
        {
            await wallet.DebitAsync(accountId, MeetingPoint.OwnerPrice,
                $"meeting-point-owner:{offer.OperationId:N}", "Buluşma Noktası masa sahipliği");
        }
        await database.UpdateAsync<FirebaseMeetingPointRecord>(MeetingPoint.StatePath, current =>
        {
            var key = TableKey(table.Value);
            if (current.Owners.TryGetValue(key, out var currentOwner) && currentOwner == accountId && accept)
                return current;
            if (!current.Offers.TryGetValue(key, out var currentOffer) ||
                currentOffer.AccountId != accountId || currentOffer.OperationId != offer.OperationId)
                throw new InvalidOperationException("Masa sahipliği teklifi değişti; durumu yenile.");
            current.Offers.Remove(key);
            if (accept) current.Owners[key] = accountId;
            else AddDeclined(current, table.Value, accountId);
            return current;
        }, cancellationToken);
        return await GetStateAsync(room, cancellationToken);
    }

    public async Task<MeetingPointView> BuyCoffeeAsync(LiveRoom room, Guid payer, Guid recipient,
        string coffeeId, Guid operationId, CancellationToken cancellationToken = default)
    {
        if (!Coffees.TryGetValue(coffeeId, out var coffee))
            throw new InvalidOperationException("Kahve menüsünde bu ürün yok.");
        if (operationId == Guid.Empty) throw new InvalidOperationException("Kahve sipariş kimliği geçersiz.");
        var seated = CurrentSeatedMembers(room);
        var payerTable = seated.Where(member => member.AccountId == payer)
            .Select(member => MeetingPoint.TableForSeat(member.SeatIndex)).FirstOrDefault(value => value is not null);
        var recipientOnTable = payerTable is not null && seated.Any(member =>
            member.AccountId == recipient && MeetingPoint.TableForSeat(member.SeatIndex) == payerTable);
        if (!recipientOnTable) throw new InvalidOperationException("Kahve yalnızca kendi masandaki kişilere alınabilir.");
        var now = LiveRoom.Now();
        var order = new FirebaseMeetingPointOrderRecord(payer, recipient, coffeeId, coffee.Price, now,
            now + CoffeeDurationMilliseconds);
        await EnsureRecordAsync(cancellationToken);
        var registered = await database.UpdateAsync<FirebaseMeetingPointRecord>(MeetingPoint.StatePath, current =>
        {
            var key = operationId.ToString("N");
            if (current.Orders.TryGetValue(key, out var existing))
            {
                if (existing.PayerAccountId != payer || existing.RecipientAccountId != recipient ||
                    existing.CoffeeId != coffeeId || existing.Price != coffee.Price)
                    throw new InvalidOperationException("Bu işlem kimliği başka bir sipariş için kullanılmış.");
                return current;
            }
            current.Orders[key] = order;
            return current;
        }, cancellationToken);
        order = registered.Orders[operationId.ToString("N")];
        await wallet.DebitAsync(payer, coffee.Price, $"meeting-point-coffee:{operationId:N}",
            $"Buluşma Noktası: {coffee.Name}", giftRecipientAccountId: recipient);
        await database.UpdateAsync<FirebaseMeetingPointRecord>(MeetingPoint.StatePath, current =>
        {
            var key = operationId.ToString("N");
            if (!current.Orders.TryGetValue(key, out var existing) || existing != order)
                throw new InvalidOperationException("Kahve siparişi durumu değişti.");
            current.Coffees[recipient.ToString("N")] =
                new FirebaseMeetingPointCoffeeRecord(coffeeId, order.ExpiresAt, operationId);
            return current;
        }, cancellationToken);
        return await GetStateAsync(room, cancellationToken);
    }

    private async Task EnsureRecordAsync(CancellationToken cancellationToken)
    {
        await database.TryCreateAsync(MeetingPoint.StatePath, new FirebaseMeetingPointRecord(), cancellationToken);
    }

    private static LiveMember[] CurrentSeatedMembers(LiveRoom room)
    {
        lock (room.Sync)
            return room.Members.Values.Where(member => member.AccountId is not null && member.SeatIndex is not null).ToArray();
    }

    private static MeetingPointView ToView(FirebaseMeetingPointRecord record, long now) =>
        new(new Dictionary<string, Guid>(record.Owners, StringComparer.Ordinal),
            record.Offers.Where(pair => pair.Value.ExpiresAt > now)
                .ToDictionary(pair => pair.Key,
                    pair => new MeetingPointOfferView(int.Parse(pair.Key), pair.Value.AccountId, pair.Value.ExpiresAt,
                        pair.Value.OperationId),
                    StringComparer.Ordinal),
            record.Coffees.Select(pair => new MeetingPointCoffeeView(
                Guid.ParseExact(pair.Key, "N"), pair.Value.CoffeeId, pair.Value.ExpiresAt)).ToArray(),
            now);

    private static void AddDeclined(FirebaseMeetingPointRecord record, int table, Guid accountId)
    {
        var key = TableKey(table);
        if (!record.Declined.TryGetValue(key, out var declined))
            record.Declined[key] = declined = [];
        if (!declined.Contains(accountId)) declined.Add(accountId);
    }

    private static string TableKey(int table) => table.ToString(System.Globalization.CultureInfo.InvariantCulture);
    private static string SeatKey(int table, Guid accountId) => $"{TableKey(table)}:{accountId:N}";
}
