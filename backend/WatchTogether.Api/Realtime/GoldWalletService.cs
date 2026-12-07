using System.Globalization;
using WatchTogether.Infrastructure.Persistence;

namespace WatchTogether.Api.Realtime;

public sealed record GoldPackage(string Id, int Gold, decimal Price);
public sealed record WalletOverview(int Balance, IReadOnlyList<GoldPackage> Packages);
public sealed class GoldTransactionConflictException(string message) : Exception(message) { }
public sealed class GoldWalletInsufficientFundsException(string message) : Exception(message) { }

public sealed class GoldWalletService(FirebaseRealtimeDatabase database)
{
    public static IReadOnlyList<GoldPackage> Packages { get; } =
    [
        new("gold-100", 100, 200m),
        new("gold-300", 300, 500m),
        new("gold-500", 500, 800m),
        new("gold-1000", 1000, 1500m),
        new("gold-2000", 2000, 3000m)
    ];

    public static FirebaseWalletRecord CreateWelcomeWallet()
    {
        var now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        var wallet = new FirebaseWalletRecord { Balance = 100 };
        wallet.Transactions.Add("welcome", new("welcome", 100, "Üyelik başlangıç hediyesi", now));
        return wallet;
    }

    public async Task EnsureWalletAsync(Guid accountId)
    {
        await database.TryCreateAsync(WalletPath(accountId), new FirebaseWalletRecord());
    }

    public async Task<int> GetBalanceAsync(Guid accountId) =>
        (await database.GetAsync<FirebaseWalletRecord>(WalletPath(accountId)))?.Balance ?? 0;

    public async Task<int> CreditAsync(Guid accountId, int amount, string transactionId, string description)
    {
        if (amount <= 0) throw new ArgumentOutOfRangeException(nameof(amount));
        await EnsureWalletAsync(accountId);
        var wallet = await database.UpdateAsync<FirebaseWalletRecord>(WalletPath(accountId), current =>
        {
            if (current.Transactions.TryGetValue(transactionId, out var existing))
            {
                EnsureSameTransaction(existing, "credit", amount);
                return current;
            }

            current.Balance = checked(current.Balance + amount);
            current.Transactions[transactionId] = NewTransaction("credit", amount, description);
            return current;
        });
        return wallet.Balance;
    }

    public async Task<int> DebitAsync(Guid accountId, int amount, string transactionId, string description)
    {
        if (amount <= 0) throw new ArgumentOutOfRangeException(nameof(amount));
        await EnsureWalletAsync(accountId);
        var wallet = await database.UpdateAsync<FirebaseWalletRecord>(WalletPath(accountId), current =>
        {
            if (current.Transactions.TryGetValue(transactionId, out var existing))
            {
                EnsureSameTransaction(existing, "debit", -amount);
                return current;
            }

            if (current.Balance < amount)
                throw new GoldWalletInsufficientFundsException($"Bu işlem için {amount} altın gerekli; bakiyen yetersiz.");

            current.Balance = checked(current.Balance - amount);
            current.Transactions[transactionId] = NewTransaction("debit", -amount, description);
            return current;
        });
        return wallet.Balance;
    }

    public async Task<FirebaseDailyRoomUsageRecord?> GetTodayUsageAsync(Guid accountId)
    {
        var wallet = await database.GetAsync<FirebaseWalletRecord>(WalletPath(accountId));
        return wallet?.DailyUsage.GetValueOrDefault(TurkeyDay());
    }

    public async Task<FirebaseDailyRoomUsageRecord?> RecordDailyUsageAsync(Guid accountId, int freeLimit, bool extendTime)
    {
        var path = WalletPath(accountId);
        var existingWallet = await database.GetAsync<FirebaseWalletRecord>(path);
        if (existingWallet is null)
        {
            var account = await database.GetAsync<FirebaseAccountRecord>($"accounts/{accountId:N}");
            if (account is null || account.IsGuest) return null;
            await EnsureWalletAsync(accountId);
        }

        var day = TurkeyDay();
        var legacyUsage = await database.GetAsync<FirebaseDailyRoomUsageRecord>($"dailyRoomUsage/{accountId:N}/{day}") ?? new();
        var transactionId = $"{(extendTime ? "time-extension" : "public-join")}:{Guid.NewGuid():N}";
        var wallet = await database.UpdateAsync<FirebaseWalletRecord>(path, current =>
        {
            if (!current.DailyUsage.TryGetValue(day, out var usage))
            {
                usage = new FirebaseDailyRoomUsageRecord
                {
                    PublicRoomJoins = legacyUsage.PublicRoomJoins,
                    TimeExtensions = legacyUsage.TimeExtensions
                };
                current.DailyUsage[day] = usage;
            }

            var count = extendTime ? usage.TimeExtensions : usage.PublicRoomJoins;
            if (count >= freeLimit)
            {
                if (current.Transactions.TryGetValue(transactionId, out var prior))
                {
                    EnsureSameTransaction(prior, "debit", -1);
                    return current;
                }

                if (current.Balance < 1)
                {
                    var detail = extendTime
                        ? "Bugünkü ücretsiz süre uzatma hakkın bitti. Devam etmek için 1 altın gerekli; bakiyen yetersiz."
                        : "Bugünkü ücretsiz oda katılım hakkın bitti. Devam etmek için 1 altın gerekli; bakiyen yetersiz.";
                    throw new RoomUsageLimitException(detail);
                }

                current.Balance--;
                current.Transactions[transactionId] = NewTransaction(
                    "debit", -1, extendTime ? "Günlük sınır sonrası süre uzatma" : "Günlük sınır sonrası oda katılımı");
            }

            if (extendTime) usage.TimeExtensions++;
            else usage.PublicRoomJoins++;
            return current;
        });
        return wallet.DailyUsage[day];
    }

    private static FirebaseWalletTransactionRecord NewTransaction(string type, int amount, string description) =>
        new(type, amount, description, DateTimeOffset.UtcNow.ToUnixTimeMilliseconds());

    private static void EnsureSameTransaction(FirebaseWalletTransactionRecord existing, string type, int amount)
    {
        if (existing.Type != type || existing.Amount != amount)
            throw new GoldTransactionConflictException("Altın işlemi kimliği daha önce farklı bir işlemde kullanılmış.");
    }

    private static string WalletPath(Guid accountId) => $"wallets/{accountId:N}";

    private static string TurkeyDay()
    {
        var zone = TimeZoneInfo.FindSystemTimeZoneById(
            OperatingSystem.IsWindows() ? "Turkey Standard Time" : "Europe/Istanbul");
        return TimeZoneInfo.ConvertTime(DateTimeOffset.UtcNow, zone).ToString("yyyyMMdd", CultureInfo.InvariantCulture);
    }
}
