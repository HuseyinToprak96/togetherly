using WatchTogether.Infrastructure.Persistence;

namespace WatchTogether.Api.Realtime;

public sealed record RoomActivityPayment(Guid RoomId, string Activity, Guid AccountId, int Price, long CreatedAt);
public sealed class RoomActivityUnavailableException(string message) : InvalidOperationException(message);

public sealed class RoomActivityPayments(FirebaseRealtimeDatabase database, GoldWalletService wallet, SocialFeatureSettings features, RoomThemeService themes)
{
    private static string Path(Guid roomId, string activity) => $"roomActivityPayments/{roomId:N}/{activity}";
    private static string DebitId(RoomActivityPayment payment) => $"room-activity:{payment.RoomId:N}:{payment.Activity}";
    private static string RefundId(RoomActivityPayment payment) => $"refund:{DebitId(payment)}";

    public static bool IsTheme(string activity) => activity.StartsWith("theme-", StringComparison.Ordinal);
    public static bool IsKnown(string activity) =>
        activity is "youtube" or "element-parkour" or "backgammon" or "memory-match" or "taboo" or "okey101" ||
        PrivateTeamGame.IsKnown(activity) ||
        IsTheme(activity) && activity.Length <= 80 && activity.All(c => char.IsAsciiLetterOrDigit(c) || c == '-');

    private static bool IsRoomActivity(string activity) => activity == "okey101" || activity.StartsWith("theme-", StringComparison.Ordinal);
    private static bool CanPurchaseInRoom(FirebaseRoomRecord room, string activity) =>
        IsTheme(activity) ? room.OwnerAccountId is not null :
        PrivateTeamGame.IsKnown(activity) ? room.OwnerAccountId is not null && !room.IsPublic && !room.IsOneToOne :
        activity == "okey101" ? room.OwnerAccountId is not null :
        room.IsOneToOne;

    private static int Price(OperationTariffs tariffs, string activity) => activity switch
    {
        "youtube" => tariffs.PrivateYouTube,
        "element-parkour" => tariffs.PrivateElementParkour,
        "backgammon" => tariffs.PrivateBackgammon,
        "memory-match" => tariffs.PrivateMemoryMatch,
        "taboo" => tariffs.PrivateTaboo,
        "okey101" => tariffs.PrivateOkey101,
        "batak" => tariffs.PrivateBatak,
        "pisti" => tariffs.PrivatePisti,
        "draw-guess" => tariffs.PrivateDrawGuess,
        "team-quiz" => tariffs.PrivateTeamQuiz,
        "team-ludo" => tariffs.PrivateTeamLudo,
        "word-chain" => tariffs.PrivateWordChain,
        _ => throw new ArgumentException("Bilinmeyen oda etkinliği.")
    };

    public async Task<int> QuoteAsync(Guid roomId, string activity, bool isAdmin)
    {
        if (!IsKnown(activity)) throw new ArgumentException("Bilinmeyen oda etkinliği.");
        var pending = await database.GetAsync<RoomActivityPayment>(Path(roomId, activity));
        if (pending is not null) await ProcessAsync(pending);
        var room = await database.GetAsync<FirebaseRoomRecord>($"rooms/{roomId:N}");
        if (room is null || room.IsClosed || !CanPurchaseInRoom(room, activity))
            throw new InvalidOperationException("Oda bulunamadı.");
        if (room.PurchasedActivities.GetValueOrDefault(activity) || isAdmin) return 0;
        if (IsTheme(activity))
        {
            var theme = (await themes.GetAsync()).Themes.FirstOrDefault(item => item.Id == activity[6..])
                ?? throw new InvalidOperationException("Bu tema artık seçilemiyor.");
            return await features.IsEnabledAsync(SocialFeatureSettings.Gold) ? theme.Price : 0;
        }
        return Price(await features.GetEffectiveOperationTariffsAsync(), activity);
    }

    public async Task<bool> PurchaseAsync(Guid roomId, string activity, Guid accountId, bool isAdmin, int expectedPrice)
    {
        var price = await QuoteAsync(roomId, activity, isAdmin);
        if (price > 0 && price != expectedPrice)
            throw new InvalidOperationException("Etkinlik ücreti değişti; güncel ücreti onaylayıp tekrar dene.");
        if (price == 0) return false;
        var payment = new RoomActivityPayment(roomId, activity, accountId, price, DateTimeOffset.UtcNow.ToUnixTimeMilliseconds());
        var path = Path(roomId, activity);
        await database.TryCreateAsync(path, payment);
        var saved = await database.GetAsync<RoomActivityPayment>(path)
            ?? throw new InvalidOperationException("Etkinlik ödeme kaydı bulunamadı.");
        await ProcessAsync(saved);
        return true;
    }

    public async Task ProcessAsync(RoomActivityPayment payment)
    {
        if (!IsKnown(payment.Activity) || payment.Price <= 0)
            throw new InvalidOperationException("Etkinlik ödeme kaydı geçersiz.");
        var path = Path(payment.RoomId, payment.Activity);
        var accountWallet = await database.GetAsync<FirebaseWalletRecord>($"wallets/{payment.AccountId:N}");
        if (accountWallet?.Transactions.ContainsKey(RefundId(payment)) == true)
        {
            await database.DeleteAsync(path);
            return;
        }
        try { await wallet.DebitAsync(payment.AccountId, payment.Price, DebitId(payment), $"Oda etkinliği: {payment.Activity}"); }
        catch (GoldWalletInsufficientFundsException)
        {
            await database.DeleteAsync(path);
            throw;
        }
        try
        {
            if (IsTheme(payment.Activity) && !(await themes.GetAsync()).Themes.Any(theme => theme.Id == payment.Activity[6..]))
                throw new RoomActivityUnavailableException("Tema artık kullanılamıyor.");
            await database.UpdateAsync<FirebaseRoomRecord>($"rooms/{payment.RoomId:N}", room =>
            {
                if (room.IsClosed || !CanPurchaseInRoom(room, payment.Activity))
                    throw new RoomActivityUnavailableException("Oda artık kullanılamıyor.");
                room.PurchasedActivities[payment.Activity] = true;
                return room;
            });
        }
        catch (Exception exception) when (exception is KeyNotFoundException or RoomActivityUnavailableException)
        {
            await wallet.CreditAsync(payment.AccountId, payment.Price, RefundId(payment), "Kullanılamayan oda etkinliği iadesi");
            await database.DeleteAsync(path);
            throw;
        }
        await database.DeleteAsync(path);
    }
}
