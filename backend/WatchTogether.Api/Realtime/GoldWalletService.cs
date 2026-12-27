using System.Globalization;
using System.Text.Json;
using WatchTogether.Domain.Entities;
using WatchTogether.Infrastructure.Persistence;

namespace WatchTogether.Api.Realtime;

public sealed record GoldPackage(string Id, int Gold, decimal Price);
public sealed record WalletOverview(
    int Balance,
    IReadOnlyList<GoldPackage> Packages,
    string ReferralCode = "",
    int ReferralCount = 0,
    int ReferralReward = 25);
public sealed record GoldGiftTransferResult(int SenderBalance, int RecipientBalance, int Amount, int Fee, int RecipientAmount);
public sealed class GoldTransactionConflictException(string message) : Exception(message) { }
public sealed class GoldWalletInsufficientFundsException(string message) : Exception(message) { }
public sealed class FriendRequestAllowanceChangedException(string message) : Exception(message) { }
public sealed class GoldGiftTransferException(string message, Exception? innerException = null) : Exception(message, innerException) { }

public sealed class GoldWalletService(FirebaseRealtimeDatabase database, SocialFeatureSettings features)
{
    private const string MatchPaymentBatchPending = "pending";
    private const string MatchPaymentBatchCommitted = "committed";
    private const string MatchPaymentBatchRefunding = "refunding";
    private const string MatchPaymentBatchRefunded = "refunded";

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
        await database.GetAsync<int>($"{WalletPath(accountId)}/balance");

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

    public async Task<int> DebitAsync(Guid accountId, int amount, string transactionId, string description,
        string? giftRecipientName = null, Guid? giftRecipientAccountId = null)
    {
        if (amount <= 0) throw new ArgumentOutOfRangeException(nameof(amount));
        await EnsureWalletAsync(accountId);
        var wallet = await database.UpdateAsync<FirebaseWalletRecord>(WalletPath(accountId), current =>
        {
            current.GiftRecipientAccounts ??= new();
            if (current.Transactions.TryGetValue(transactionId, out var existing))
            {
                EnsureSameTransaction(existing, "debit", -amount);
                Guid? existingRecipientAccountId = current.GiftRecipientAccounts.TryGetValue(transactionId, out var recipientAccountId)
                    ? recipientAccountId
                    : null;
                if (existingRecipientAccountId != giftRecipientAccountId)
                    throw new GoldTransactionConflictException("Hediye işlem kimliği başka bir alıcı için kullanılmış.");
                return current;
            }

            if (current.Balance < amount)
                throw new GoldWalletInsufficientFundsException($"Bu işlem için {amount} altın gerekli; bakiyen yetersiz.");

            current.Balance = checked(current.Balance - amount);
            current.Transactions[transactionId] = NewTransaction("debit", -amount, description) with
            {
                GiftRecipientName = giftRecipientName
            };
            if (giftRecipientAccountId is { } recipientId)
            {
                current.GiftRecipientAccounts ??= new();
                current.GiftRecipientAccounts[transactionId] = recipientId;
            }
            return current;
        });
        return wallet.Balance;
    }

    public async Task<bool> ConsumeDailyPairMatchRightAsync(Guid accountId, string period, Guid operationId)
    {
        if (operationId == Guid.Empty || !DateOnly.TryParseExact(period, "yyyyMMdd",
                CultureInfo.InvariantCulture, DateTimeStyles.None, out var periodDate))
            throw new ArgumentException("Eşleşme hakkı işlemi geçersiz.");
        await EnsureWalletAsync(accountId);
        var operation = operationId.ToString("N");
        var consumed = false;
        await database.UpdateAsync<FirebaseWalletRecord>(WalletPath(accountId), current =>
        {
            current.DailyTasks ??= new();
            if (!current.DailyTasks.TryGetValue(period, out var progress))
                current.DailyTasks[period] = progress = DailyTaskService.NewProgress(periodDate);
            progress.PairMatchUses ??= new();
            if (progress.PairMatchUses.TryGetValue(operation, out var state))
            {
                consumed = state == 1;
                return current;
            }
            if (progress.PairMatchRights > 0)
            {
                progress.PairMatchRights--;
                progress.PairMatchUses[operation] = 1;
                consumed = true;
            }
            return current;
        });
        return consumed;
    }

    public async Task RefundDailyPairMatchRightAsync(Guid accountId, string period, Guid operationId)
    {
        var operation = operationId.ToString("N");
        await database.UpdateAsync<FirebaseWalletRecord>(WalletPath(accountId), current =>
        {
            current.DailyTasks ??= new();
            if (!current.DailyTasks.TryGetValue(period, out var progress) ||
                progress.PairMatchUses is null ||
                !progress.PairMatchUses.TryGetValue(operation, out var state))
                throw new GoldTransactionConflictException("Eşleşme hakkı kullanımı bulunamadı.");
            if (state != 1) return current;
            progress.PairMatchRights = checked(progress.PairMatchRights + 1);
            progress.PairMatchUses[operation] = 2;
            return current;
        });
    }

    public async Task ReserveMatchPaymentAsync(Guid accountId, Guid operationId, int price, int approvedMaximum)
    {
        if (operationId == Guid.Empty || price < 0 || approvedMaximum < 0)
            throw new ArgumentException("Eşleşme ödeme bilgileri geçersiz.");
        await EnsureMatchPaymentBatchParticipantAsync(operationId, accountId);
        await EnsureWalletAsync(accountId);
        var key = operationId.ToString("N");
        await database.UpdateAsync<FirebaseWalletRecord>(WalletPath(accountId), current =>
        {
            current.MatchPayments ??= new();
            if (current.MatchPayments.TryGetValue(key, out var existing))
            {
                if (existing.Price != price || existing.ApprovedMaximum != approvedMaximum || existing.Refunded)
                    throw new GoldTransactionConflictException("Eşleşme ödeme bilgileri değişti.");
                return current;
            }
            var period = DailyTaskRules.PeriodKey(DateTimeOffset.UtcNow);
            var progress = current.DailyTasks?.GetValueOrDefault(period);
            var useRight = price > 0 && progress is { PairMatchRights: > 0 };
            var amount = useRight ? 0 : price;
            if (amount > approvedMaximum)
                throw new GoldTransactionConflictException("Eşleşme ücreti değişti veya ücretsiz hakkın bitti; yeniden onayla.");
            if (current.Balance < amount)
                throw new GoldWalletInsufficientFundsException($"Bu eşleşme için {amount} altın gerekli; bakiyen yetersiz.");
            if (useRight) progress!.PairMatchRights--;
            current.Balance -= amount;
            current.MatchPayments[key] = new(price, approvedMaximum, amount, useRight ? period : null, false,
                DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(), false, false);
            if (amount > 0)
                current.Transactions[$"match:{key}"] = NewTransaction("debit", -amount, "101 Okey eşleşme ücreti");
            return current;
        });
        var batch = await database.GetAsync<FirebaseMatchPaymentBatch>(MatchPaymentBatchPath(operationId));
        if (batch is not null && batch.Status != MatchPaymentBatchPending)
        {
            await RefundMatchPaymentAsync(accountId, operationId);
            throw new GoldTransactionConflictException("Eşleşme ödemeleri iade ediliyor veya tamamlandı.");
        }
    }

    public async Task BeginMatchPaymentBatchAsync(Guid operationId, IEnumerable<Guid> accountIds)
    {
        var participants = accountIds.Distinct().Order().ToArray();
        if (operationId == Guid.Empty || participants.Length == 0 || participants.Any(id => id == Guid.Empty))
            throw new ArgumentException("Eşleşme ödeme grubu geçersiz.");
        foreach (var accountId in participants)
            await EnsureWalletAsync(accountId);
        var path = MatchPaymentBatchPath(operationId);
        var batch = new FirebaseMatchPaymentBatch(
            participants, DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(), MatchPaymentBatchPending);
        if (await database.TryCreateAsync(path, batch)) return;
        await database.UpdateAsync<FirebaseMatchPaymentBatch>(path, current =>
        {
            if (current.Status != MatchPaymentBatchPending ||
                !current.AccountIds.ToHashSet().SetEquals(participants))
                throw new GoldTransactionConflictException("Eşleşme ödeme grubu başka bir işlem için kullanılmış.");
            return current;
        });
    }

    public async Task CommitMatchPaymentBatchAsync(Guid operationId)
    {
        var path = MatchPaymentBatchPath(operationId);
        var current = await database.GetAsync<FirebaseMatchPaymentBatch>(path)
            ?? throw new GoldTransactionConflictException("Eşleşme ödeme grubu bulunamadı.");
        if (current.Status == MatchPaymentBatchCommitted) return;
        if (current.Status != MatchPaymentBatchPending)
            throw new GoldTransactionConflictException("Eşleşme ödemeleri iade ediliyor veya tamamlandı.");
        foreach (var accountId in current.AccountIds)
        {
            var wallet = await database.GetAsync<FirebaseWalletRecord>(WalletPath(accountId));
            if (wallet?.MatchPayments.TryGetValue(operationId.ToString("N"), out var payment) != true ||
                payment is null || !payment.Captured || payment.Refunded)
                throw new GoldTransactionConflictException("Eşleşme ödemeleri tamamlanmadı.");
        }
        await database.UpdateAsync<FirebaseMatchPaymentBatch>(path, current =>
        {
            if (current.Status == MatchPaymentBatchCommitted) return current;
            if (current.Status != MatchPaymentBatchPending)
                throw new GoldTransactionConflictException("Eşleşme ödemeleri iade ediliyor veya tamamlandı.");
            return current with { Status = MatchPaymentBatchCommitted };
        });
    }

    public async Task RefundMatchPaymentBatchAsync(Guid operationId, IEnumerable<Guid>? fallbackAccountIds = null)
    {
        var path = MatchPaymentBatchPath(operationId);
        var batch = await database.GetAsync<FirebaseMatchPaymentBatch>(path);
        if (batch is null)
        {
            foreach (var accountId in fallbackAccountIds?.Distinct() ?? [])
            {
                await RequestMatchPaymentRefundAsync(accountId, operationId);
                await RefundMatchPaymentAsync(accountId, operationId);
            }
            return;
        }

        batch = await database.UpdateAsync<FirebaseMatchPaymentBatch>(path, current =>
        {
            if (current.Status is MatchPaymentBatchRefunding or MatchPaymentBatchRefunded) return current;
            if (current.Status != MatchPaymentBatchPending)
                throw new GoldTransactionConflictException("Onaylanmış eşleşme ödemesi iade edilemez.");
            return current with { Status = MatchPaymentBatchRefunding };
        });
        if (batch.Status == MatchPaymentBatchRefunded) return;
        foreach (var accountId in batch.AccountIds)
        {
            await RequestMatchPaymentRefundAsync(accountId, operationId);
            await RefundMatchPaymentAsync(accountId, operationId);
        }
        await database.UpdateAsync<FirebaseMatchPaymentBatch>(path, current =>
            current.Status == MatchPaymentBatchRefunding
                ? current with { Status = MatchPaymentBatchRefunded }
                : current.Status == MatchPaymentBatchRefunded
                    ? current
                    : throw new GoldTransactionConflictException("Eşleşme iade durumu değişti."));
    }

    public async Task RefundMatchPaymentAsync(Guid accountId, Guid operationId,
        CancellationToken cancellationToken = default)
    {
        var batch = await database.GetAsync<FirebaseMatchPaymentBatch>(
            MatchPaymentBatchPath(operationId), cancellationToken);
        if (batch is not null && batch.Status != MatchPaymentBatchRefunding)
            throw new GoldTransactionConflictException("Eşleşme ödeme grubu iade durumunda değil.");
        var key = operationId.ToString("N");
        await database.UpdateAsync<FirebaseWalletRecord>(WalletPath(accountId), current =>
        {
            if (current.MatchPayments?.TryGetValue(key, out var payment) != true || payment is null || payment.Refunded) return current;
            if (payment.TaskPeriod is { } period)
            {
                if (current.DailyTasks?.TryGetValue(period, out var progress) != true || progress is null)
                    throw new InvalidOperationException("İade edilecek eşleşme hakkı bulunamadı.");
                progress.PairMatchRights = checked(progress.PairMatchRights + 1);
            }
            if (payment.Amount > 0)
            {
                current.Balance = checked(current.Balance + payment.Amount);
                current.Transactions[$"match-refund:{key}"] = NewTransaction("credit", payment.Amount, "İptal edilen 101 Okey eşleşmesi iadesi");
            }
            current.MatchPayments[key] = payment with { Refunded = true };
            return current;
        }, cancellationToken);
    }

    public async Task RequestMatchPaymentRefundAsync(Guid accountId, Guid operationId)
    {
        var batch = await database.GetAsync<FirebaseMatchPaymentBatch>(MatchPaymentBatchPath(operationId));
        if (batch is not null && batch.Status != MatchPaymentBatchRefunding)
            throw new GoldTransactionConflictException("Eşleşme ödeme grubu iade durumunda değil.");
        var key = operationId.ToString("N");
        await database.UpdateAsync<FirebaseWalletRecord>(WalletPath(accountId), current =>
        {
            if (current.MatchPayments?.TryGetValue(key, out var payment) != true ||
                payment is null || payment.Refunded)
                return current;
            current.MatchPayments[key] = payment with { RefundRequested = true };
            return current;
        });
    }

    public async Task CaptureMatchPaymentAsync(Guid accountId, Guid operationId)
    {
        var batch = await database.GetAsync<FirebaseMatchPaymentBatch>(MatchPaymentBatchPath(operationId));
        if (batch is not null && batch.Status != MatchPaymentBatchPending)
            throw new GoldTransactionConflictException("Eşleşme ödemeleri iade ediliyor veya tamamlandı.");
        var key = operationId.ToString("N");
        await database.UpdateAsync<FirebaseWalletRecord>(WalletPath(accountId), current =>
        {
            if (current.MatchPayments?.TryGetValue(key, out var payment) != true ||
                payment is null)
                throw new GoldTransactionConflictException("Eşleşme ödeme kaydı bulunamadı.");
            if (payment.Refunded || payment.RefundRequested)
                throw new GoldTransactionConflictException("Eşleşme ücreti iade edildi veya iade bekliyor.");
            if (!payment.Captured)
                current.MatchPayments[key] = payment with { Captured = true };
            return current;
        });
    }

    public async Task<string?> RecoverPendingMatchPaymentsAsync(string? before, long cutoffMilliseconds,
        CancellationToken cancellationToken = default)
    {
        var page = await database.GetLastByKeyAsync<FirebaseWalletRecord>("wallets", 51, before, cancellationToken);
        var rows = page.Where(item => before is null || string.CompareOrdinal(item.Key, before) < 0)
            .OrderByDescending(item => item.Key, StringComparer.Ordinal).Take(50).ToArray();
        foreach (var (key, wallet) in rows)
        {
            if (!Guid.TryParseExact(key, "N", out var accountId)) continue;
            foreach (var payment in wallet.MatchPayments
                .Where(item => !item.Value.Refunded &&
                    (item.Value.RefundRequested ||
                     item.Value.ReservedAt > 0 && item.Value.ReservedAt <= cutoffMilliseconds))
                .ToArray())
            {
                if (Guid.TryParseExact(payment.Key, "N", out var operationId))
                {
                    var batch = await database.GetAsync<FirebaseMatchPaymentBatch>(MatchPaymentBatchPath(operationId),
                        cancellationToken);
                    if (batch is null)
                    {
                        if (payment.Value.RefundRequested || !payment.Value.Captured)
                            await RefundMatchPaymentAsync(accountId, operationId, cancellationToken);
                    }
                    else if (batch.Status == MatchPaymentBatchPending &&
                        (payment.Value.RefundRequested || batch.CreatedAt <= cutoffMilliseconds) ||
                        batch.Status == MatchPaymentBatchRefunding)
                    {
                        await RefundMatchPaymentBatchAsync(operationId);
                    }
                }
            }
        }
        return rows.Length == 50 ? rows[^1].Key : null;
    }

    public async Task<FirebaseSocialPaymentRecord> ReserveSocialPaymentAsync(
        Guid accountId, Guid operationId, string feature, Guid targetId, int amount)
    {
        if (operationId == Guid.Empty || targetId == Guid.Empty || amount <= 0 ||
            !SocialFeatureSettings.IsKnown(feature) ||
            feature is SocialFeatureSettings.RoomLock or SocialFeatureSettings.ScreenShare)
            throw new ArgumentException("Sosyal ödeme bilgileri geçersiz.");
        await EnsureWalletAsync(accountId);
        var key = operationId.ToString("N");
        var wallet = await database.UpdateAsync<FirebaseWalletRecord>(WalletPath(accountId), current =>
        {
            if (current.SocialPayments.TryGetValue(key, out var existing))
            {
                if (existing.Feature != feature || existing.TargetId != targetId || existing.Amount != amount)
                    throw new GoldTransactionConflictException("Bu işlem kimliği başka bir ödeme için kullanılmış.");
                if (existing.State == "refunded")
                    throw new GoldTransactionConflictException("İade edilen işlem yeniden kullanılamaz.");
                return current;
            }
            if (current.Balance < amount)
                throw new GoldWalletInsufficientFundsException($"Bu işlem için {amount} altın gerekli; bakiyen yetersiz.");
            var now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
            current.Balance = checked(current.Balance - amount);
            current.SocialPayments[key] = new(feature, targetId, amount, "reserved", now);
            current.Transactions[$"social:{key}"] = new("debit", -amount, $"Sosyal işlem: {feature}", now);
            return current;
        });
        return wallet.SocialPayments[key];
    }

    public async Task<FirebaseSocialPaymentRecord> SettleSocialPaymentAsync(Guid accountId, Guid operationId, bool refund)
    {
        var key = operationId.ToString("N");
        var wallet = await database.UpdateAsync<FirebaseWalletRecord>(WalletPath(accountId), current =>
        {
            if (!current.SocialPayments.TryGetValue(key, out var payment))
                throw new KeyNotFoundException("Sosyal ödeme bulunamadı.");
            var targetState = refund ? "refunded" : "completed";
            if (payment.State == targetState) return current;
            if (payment.State != "reserved")
                throw new GoldTransactionConflictException("Sosyal ödeme daha önce sonuçlandırılmış.");
            if (refund)
            {
                current.Balance = checked(current.Balance + payment.Amount);
                current.Transactions[$"social-refund:{key}"] =
                    NewTransaction("credit", payment.Amount, "Tamamlanmayan sosyal işlem iadesi");
            }
            current.SocialPayments[key] = payment with { State = targetState };
            return current;
        });
        return wallet.SocialPayments[key];
    }

    public async Task<FirebaseWalletRecord> GetAvatarWalletAsync(Guid accountId)
    {
        var account = await database.GetAsync<FirebaseAccountRecord>($"accounts/{accountId:N}")
            ?? throw new KeyNotFoundException("Hesap bulunamadı.");
        var path = account.IsGuest ? $"guestAvatarWallets/{accountId:N}" : WalletPath(accountId);
        await database.TryCreateAsync(path, new FirebaseWalletRecord());
        var existing = await database.GetAsync<FirebaseWalletRecord>(path)
            ?? throw new KeyNotFoundException("Cüzdan bulunamadı.");
        if (account.TemporaryAvatar ||
            (!AvatarCatalog.IsSelectable(account.AvatarId) && !AvatarVisibilityService.IsUploadedAvatarId(account.AvatarId)) ||
            existing.OwnedAvatars.ContainsKey(account.AvatarId!))
            return existing;

        return await database.UpdateAsync<FirebaseWalletRecord>(path, current =>
        {
            current.OwnedAvatars.TryAdd(account.AvatarId!, account.CreatedAt);
            return current;
        });
    }

    public async Task<FirebaseWalletRecord> AddAvatarAsync(Guid accountId, string avatarId, bool purchase, int price = 0)
    {
        if (purchase && (price is < 1 or > 1000000))
            throw new ArgumentOutOfRangeException(nameof(price));
        var account = await database.GetAsync<FirebaseAccountRecord>($"accounts/{accountId:N}")
            ?? throw new KeyNotFoundException("Hesap bulunamadı.");
        var path = account.IsGuest ? $"guestAvatarWallets/{accountId:N}" : WalletPath(accountId);
        if (account.IsGuest && purchase)
            throw new InvalidOperationException("Avatar satın almak için üye olmalısın.");
        await database.TryCreateAsync(path, new FirebaseWalletRecord());
        return await database.UpdateAsync<FirebaseWalletRecord>(path, current =>
        {
            if (current.OwnedAvatars.ContainsKey(avatarId)) return current;
            var acquiredAt = Math.Max(DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(),
                current.OwnedAvatars.Values.DefaultIfEmpty(0).Max() + 1);
            if (purchase)
            {
                if (current.Balance < price)
                    throw new GoldWalletInsufficientFundsException($"Bu avatar için {price} altın gerekli; bakiyen yetersiz.");
                current.Balance -= price;
                current.Transactions[$"avatar:{avatarId}"] = new("debit", -price, $"Avatar: {avatarId}", acquiredAt);
            }
            current.OwnedAvatars[avatarId] = acquiredAt;
            return current;
        });
    }

    public async Task<GoldGiftTransferResult> SendGiftAsync(Guid senderId, Guid recipientId, int amount, int fee,
        string recipientName, Guid? operationId = null)
    {
        if (senderId == recipientId)
            throw new InvalidOperationException("Kendine hediye gönderemezsin.");
        if (operationId == Guid.Empty)
            throw new InvalidOperationException("Hediye işlem kimliği geçersiz.");
        if (amount is < 1 or > 1000000 || fee < 0 || fee >= amount)
            throw new InvalidOperationException("Hediye tutarı veya kesintisi geçersiz.");
        var recipientAmount = amount - fee;
        var giftId = operationId?.ToString("N") ?? Guid.NewGuid().ToString("N");
        var senderTransactionId = $"gift-send:{giftId}";
        var senderScope = senderId.ToString("N");
        var recipientTransactionId = $"gift-receive:{giftId}:{senderScope}";
        int senderBalance;
        try
        {
            senderBalance = await DebitAsync(
                senderId,
                amount,
                senderTransactionId,
                $"Hediye gönderimi ({recipientAmount} altın alıcıya, {fee} altın kesinti)",
                recipientName,
                recipientId);
        }
        catch (Exception exception) when (IsWalletPersistenceFailure(exception))
        {
            try
            {
                senderBalance = await DebitAsync(
                    senderId,
                    amount,
                    senderTransactionId,
                    $"Hediye gönderimi ({recipientAmount} altın alıcıya, {fee} altın kesinti)",
                    recipientName,
                    recipientId);
            }
            catch (Exception retryException) when (IsWalletPersistenceFailure(retryException))
            {
                throw new GoldGiftTransferException(
                    $"Hediye gönderiminin durumu doğrulanamadı. İşlem numarası: {giftId}.",
                    new AggregateException(exception, retryException));
            }
        }

        try
        {
            var recipientBalance = await CreditAsync(
                recipientId,
                recipientAmount,
                recipientTransactionId,
                "Oda hediyesi");
            return new GoldGiftTransferResult(senderBalance, recipientBalance, amount, fee, recipientAmount);
        }
        catch (Exception exception) when (IsWalletPersistenceFailure(exception))
        {
            try
            {
                var recipientBalance = await CreditAsync(
                    recipientId,
                    recipientAmount,
                    recipientTransactionId,
                    "Oda hediyesi");
                return new GoldGiftTransferResult(senderBalance, recipientBalance, amount, fee, recipientAmount);
            }
            catch (Exception retryException) when (IsWalletPersistenceFailure(retryException))
            {
                FirebaseWalletRecord? recipientWallet;
                try
                {
                    recipientWallet = await database.GetAsync<FirebaseWalletRecord>(WalletPath(recipientId));
                }
                catch (Exception verificationException) when (IsWalletPersistenceFailure(verificationException))
                {
                    throw new GoldGiftTransferException(
                        $"Hediye işleminin durumu doğrulanamadı. İşlem numarası: {giftId}.",
                        new AggregateException(exception, retryException, verificationException));
                }

                if (recipientWallet?.Transactions.ContainsKey(recipientTransactionId) == true)
                    return new GoldGiftTransferResult(senderBalance, recipientWallet.Balance, amount, fee, recipientAmount);

                var refundTransactionId = $"gift-refund:{giftId}:{senderScope}";
                try
                {
                    await CreditAsync(
                        senderId,
                        amount,
                        refundTransactionId,
                        "Hediye gönderimi başarısız olduğu için altın iadesi");
                }
                catch (Exception refundException) when (IsWalletPersistenceFailure(refundException))
                {
                    try
                    {
                        await CreditAsync(
                            senderId,
                            amount,
                            refundTransactionId,
                            "Hediye gönderimi başarısız olduğu için altın iadesi");
                    }
                    catch (Exception retryRefundException) when (IsWalletPersistenceFailure(retryRefundException))
                    {
                        throw new GoldGiftTransferException(
                            $"Hediye işleminin durumu doğrulanamadı. İşlem numarası: {giftId}.",
                            new AggregateException(exception, retryException, refundException, retryRefundException));
                    }
                }

                throw new GoldGiftTransferException("Hediye gönderilemedi; harcanan altın iade edildi.", exception);
            }
        }
    }

    public async Task<FirebaseDailyRoomUsageRecord?> GetTodayUsageAsync(Guid accountId)
    {
        var wallet = await database.GetAsync<FirebaseWalletRecord>(WalletPath(accountId));
        return wallet?.DailyUsage.GetValueOrDefault(TurkeyDay());
    }

    public async Task GrantBulkRightsAsync(Guid accountId, Guid operationId, FirebaseBulkRightsReceipt grant)
    {
        if (accountId == Guid.Empty || operationId == Guid.Empty ||
            !DateOnly.TryParseExact(grant.Day, "yyyyMMdd", CultureInfo.InvariantCulture, DateTimeStyles.None, out _) ||
            grant.VoiceJoins < 0 || grant.TimeExtensions < 0 || grant.FriendRequests < 0 || grant.Gold < 0)
            throw new ArgumentException("Toplu hak bilgileri geçersiz.");
        await EnsureWalletAsync(accountId);
        var limits = await features.GetDailyRoomUsageLimitsAsync();
        var friendLimit = await features.GetDailyFriendRequestLimitAsync();
        var legacy = await database.GetAsync<FirebaseDailyRoomUsageRecord>($"dailyRoomUsage/{accountId:N}/{grant.Day}") ?? new();
        await database.UpdateAsync<FirebaseWalletRecord>(WalletPath(accountId), current =>
        {
            var key = operationId.ToString("N");
            if (current.BulkRightsReceipts.TryGetValue(key, out var existing))
            {
                if (existing != grant) throw new GoldTransactionConflictException("Toplu işlem kimliği başka haklar için kullanılmış.");
                return current;
            }
            if (!current.DailyUsage.TryGetValue(grant.Day, out var usage))
                current.DailyUsage[grant.Day] = usage = CopyUsage(legacy);
            // Earlier paid uses must not consume newly granted free uses.
            if (grant.VoiceJoins > 0)
                usage.ExtraVoiceJoins = checked(Math.Max(usage.ExtraVoiceJoins, usage.PublicRoomJoins - limits.VoiceJoins) + grant.VoiceJoins);
            if (grant.TimeExtensions > 0)
                usage.ExtraTimeExtensions = checked(Math.Max(usage.ExtraTimeExtensions, usage.TimeExtensions - limits.TimeExtensions) + grant.TimeExtensions);
            if (grant.FriendRequests > 0)
                usage.ExtraFriendRequests = checked(Math.Max(usage.ExtraFriendRequests, usage.FriendRequests - friendLimit) + grant.FriendRequests);
            if (grant.Gold > 0)
            {
                if (current.Transactions.ContainsKey($"bulk-grant:{key}"))
                    throw new GoldTransactionConflictException("Toplu altın işlem kimliği başka bir işlem için kullanılmış.");
                current.Balance = checked(current.Balance + grant.Gold);
                current.Transactions[$"bulk-grant:{key}"] = NewTransaction("credit", grant.Gold, "Toplu yönetici tanımlaması");
            }
            current.BulkRightsReceipts[key] = grant;
            return current;
        });
    }

    public async Task ReserveFriendRequestAllowanceAsync(Guid accountId, Guid operationId, Guid targetId, string day, int limit,
        string? requestedTaskPeriod = null)
    {
        await EnsureWalletAsync(accountId);
        var key = operationId.ToString("N");
        var taskPeriod = DailyTaskRules.PeriodKey(DateTimeOffset.UtcNow);
        var legacy = await database.GetAsync<FirebaseDailyRoomUsageRecord>($"dailyRoomUsage/{accountId:N}/{day}") ?? new();
        await database.UpdateAsync<FirebaseWalletRecord>(WalletPath(accountId), current =>
        {
            if (current.FriendRequestAllowances.TryGetValue(key, out var existing))
            {
                if (existing.TargetId != targetId || existing.Day != day || existing.Refunded)
                    throw new GoldTransactionConflictException("Arkadaşlık işlemi başka bir işlem için kullanılmış.");
                return current;
            }
            if (!current.DailyUsage.TryGetValue(day, out var usage))
                current.DailyUsage[day] = usage = CopyUsage(legacy);
            var task = current.DailyTasks.GetValueOrDefault(taskPeriod);
            var useTask = requestedTaskPeriod == taskPeriod &&
                taskPeriod == DailyTaskRules.PeriodKey(DateTimeOffset.UtcNow) && day == TurkeyDay() &&
                task is { FriendRequests: > 0 };
            if (!useTask && (long)usage.FriendRequests >= (long)limit + usage.ExtraFriendRequests)
                throw new FriendRequestAllowanceChangedException("Ücretsiz arkadaşlık hakkın değişti; güncel ücreti kontrol et.");
            if (useTask) task!.FriendRequests--;
            else usage.FriendRequests++;
            current.FriendRequestAllowances[key] = new(targetId, day, false, useTask ? taskPeriod : null);
            return current;
        });
    }

    public async Task RefundFriendRequestAllowanceAsync(Guid accountId, Guid operationId)
    {
        var key = operationId.ToString("N");
        await database.UpdateAsync<FirebaseWalletRecord>(WalletPath(accountId), current =>
        {
            if (!current.FriendRequestAllowances.TryGetValue(key, out var allowance) || allowance.Refunded)
                return current;
            if (allowance.TaskPeriod is { } period)
            {
                if (!current.DailyTasks.TryGetValue(period, out var task))
                    throw new InvalidOperationException("İade edilecek görev hakkı bulunamadı.");
                task.FriendRequests = checked(task.FriendRequests + 1);
            }
            else
            {
                if (!current.DailyUsage.TryGetValue(allowance.Day, out var usage) || usage.FriendRequests <= 0)
                    throw new InvalidOperationException("İade edilecek arkadaşlık hakkı bulunamadı.");
                usage.FriendRequests--;
            }
            current.FriendRequestAllowances[key] = allowance with { Refunded = true };
            return current;
        });
    }

    public async Task<FirebaseCardTimeExtensionPayment> ReserveCardTimeExtensionAsync(
        Guid roomId, FirebaseCardTimeExtensionOperation operation)
    {
        await EnsureWalletAsync(operation.PayerAccountId);
        var path = WalletPath(operation.PayerAccountId);
        var legacy = await database.GetAsync<FirebaseDailyRoomUsageRecord>(
            $"dailyRoomUsage/{operation.PayerAccountId:N}/{operation.Day}") ?? new();
        var limits = await features.GetDailyRoomUsageLimitsAsync();
        var key = operation.Id.ToString("N");
        var taskPeriod = DailyTaskRules.PeriodKey(DateTimeOffset.UtcNow);
        var wallet = await database.UpdateAsync<FirebaseWalletRecord>(path, current =>
        {
            if (current.CardTimeExtensionPayments.TryGetValue(key, out var existing))
            {
                if (existing.RoomId != roomId || existing.Day != operation.Day ||
                    existing.OwnerAccountId != Guid.Empty && existing.OwnerAccountId != operation.OwnerAccountId ||
                    existing.UseDailyAllowance != operation.UseDailyAllowance)
                    throw new GoldTransactionConflictException("Süre uzatma işlem kimliği başka bir işlemde kullanılmış.");
                return current;
            }
            if (!current.DailyUsage.TryGetValue(operation.Day, out var usage))
            {
                usage = CopyUsage(legacy);
                current.DailyUsage[operation.Day] = usage;
            }
            var task = current.DailyTasks.GetValueOrDefault(taskPeriod);
            var useTask = operation.TaskPeriod == taskPeriod &&
                taskPeriod == DailyTaskRules.PeriodKey(DateTimeOffset.UtcNow) &&
                operation.UseDailyAllowance && operation.Price > 0 && operation.Day == TurkeyDay() &&
                task is { TimeExtensions: > 0 };
            var amount = useTask ? 0 : !operation.UseDailyAllowance ||
                (long)usage.TimeExtensions >= (long)limits.TimeExtensions + usage.ExtraTimeExtensions ? operation.Price : 0;
            if (amount > 0 && operation.ExpectedPrice != amount)
                throw new RoomUsageLimitException("İşlem ücreti değişti veya onaylanmadı; güncel ücreti onaylayıp tekrar dene.");
            if (current.Balance < amount)
                throw new RoomUsageLimitException($"Bu işlem için {amount} altın gerekli; bakiyen yetersiz.");
            current.Balance = checked(current.Balance - amount);
            if (useTask) task!.TimeExtensions--;
            else if (operation.UseDailyAllowance) usage.TimeExtensions++;
            current.CardTimeExtensionPayments[key] = new(roomId, operation.Day, amount, usage.TimeExtensions, false,
                operation.OwnerAccountId, operation.UseDailyAllowance, useTask ? taskPeriod : null);
            if (amount > 0)
                current.Transactions[$"card-room-extension:{key}"] =
                    NewTransaction("debit", -amount, "Kartlı oda süresi uzatma");
            return current;
        });
        return wallet.CardTimeExtensionPayments[key];
    }

    public async Task RefundCardTimeExtensionAsync(Guid accountId, Guid operationId, Guid roomId)
    {
        var key = operationId.ToString("N");
        await database.UpdateAsync<FirebaseWalletRecord>(WalletPath(accountId), current =>
        {
            if (!current.CardTimeExtensionPayments.TryGetValue(key, out var payment) || payment.RoomId != roomId)
                throw new GoldTransactionConflictException("İade edilecek süre uzatma işlemi bulunamadı.");
            if (payment.Refunded) return current;
            if (payment.TaskPeriod is { } period)
            {
                if (!current.DailyTasks.TryGetValue(period, out var task))
                    throw new InvalidOperationException("İade için görev hakkı bulunamadı.");
                task.TimeExtensions = checked(task.TimeExtensions + 1);
            }
            else if (payment.UseDailyAllowance)
            {
                if (!current.DailyUsage.TryGetValue(payment.Day, out var usage) || usage.TimeExtensions <= 0)
                    throw new InvalidOperationException("İade için günlük süre hakkı bulunamadı.");
                usage.TimeExtensions--;
            }
            current.Balance = checked(current.Balance + payment.Amount);
            if (payment.Amount > 0)
                current.Transactions[$"refund:card-room-extension:{key}"] =
                    NewTransaction("credit", payment.Amount, "İptal edilen oda süresi uzatma iadesi");
            current.CardTimeExtensionPayments[key] = payment with { Refunded = true };
            return current;
        });
    }

    public async Task<FirebaseDailyRoomUsageRecord?> RecordDailyUsageAsync(Guid accountId, int freeLimit, bool extendTime, int price, int? expectedPrice)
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
        var taskPeriod = DailyTaskRules.PeriodKey(DateTimeOffset.UtcNow);
        var legacyUsage = await database.GetAsync<FirebaseDailyRoomUsageRecord>($"dailyRoomUsage/{accountId:N}/{day}") ?? new();
        var transactionId = $"{(extendTime ? "time-extension" : "public-join")}:{Guid.NewGuid():N}";
        var wallet = await database.UpdateAsync<FirebaseWalletRecord>(path, current =>
        {
            if (!current.DailyUsage.TryGetValue(day, out var usage))
            {
                usage = CopyUsage(legacyUsage);
                current.DailyUsage[day] = usage;
            }

            var count = extendTime ? usage.TimeExtensions : usage.PublicRoomJoins;
            var extra = extendTime ? usage.ExtraTimeExtensions : usage.ExtraVoiceJoins;
            var task = current.DailyTasks.GetValueOrDefault(taskPeriod);
            var useTask = taskPeriod == DailyTaskRules.PeriodKey(DateTimeOffset.UtcNow) && price > 0 &&
                (extendTime ? task?.TimeExtensions > 0 : task?.VoiceJoins > 0);
            if (!useTask && (long)count >= (long)freeLimit + extra && price > 0)
            {
                if (expectedPrice != price)
                    throw new RoomUsageLimitException("İşlem ücreti değişti veya onaylanmadı; güncel ücreti onaylayıp tekrar dene.");
                if (current.Transactions.TryGetValue(transactionId, out var prior))
                {
                    EnsureSameTransaction(prior, "debit", -price);
                    return current;
                }

                if (current.Balance < price)
                {
                    var detail = extendTime
                        ? $"Bugünkü ücretsiz süre uzatma hakkın bitti. Devam etmek için {price} altın gerekli; bakiyen yetersiz."
                        : $"Bugünkü ücretsiz sese çıkış hakkın bitti. Devam etmek için {price} altın gerekli; bakiyen yetersiz.";
                    throw new RoomUsageLimitException(detail);
                }

                current.Balance -= price;
                current.Transactions[transactionId] = NewTransaction(
                    "debit", -price, extendTime ? "Günlük sınır sonrası süre uzatma" : "Günlük sınır sonrası sese çıkış");
            }

            if (useTask)
            {
                if (extendTime) task!.TimeExtensions--;
                else task!.VoiceJoins--;
            }
            else if (extendTime) usage.TimeExtensions++;
            else usage.PublicRoomJoins++;
            return current;
        });
        return wallet.DailyUsage[day];
    }

    private static FirebaseWalletTransactionRecord NewTransaction(string type, int amount, string description) =>
        new(type, amount, description, DateTimeOffset.UtcNow.ToUnixTimeMilliseconds());

    private static FirebaseDailyRoomUsageRecord CopyUsage(FirebaseDailyRoomUsageRecord usage) => new()
    {
        PublicRoomJoins = usage.PublicRoomJoins,
        TimeExtensions = usage.TimeExtensions,
        FriendRequests = usage.FriendRequests,
        ExtraVoiceJoins = usage.ExtraVoiceJoins,
        ExtraTimeExtensions = usage.ExtraTimeExtensions,
        ExtraFriendRequests = usage.ExtraFriendRequests
    };

    private static void EnsureSameTransaction(FirebaseWalletTransactionRecord existing, string type, int amount)
    {
        if (existing.Type != type || existing.Amount != amount)
            throw new GoldTransactionConflictException("Altın işlemi kimliği daha önce farklı bir işlemde kullanılmış.");
    }

    private static string WalletPath(Guid accountId) => $"wallets/{accountId:N}";

    private async Task EnsureMatchPaymentBatchParticipantAsync(Guid operationId, Guid accountId)
    {
        var path = MatchPaymentBatchPath(operationId);
        var batch = new FirebaseMatchPaymentBatch(
            [accountId], DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(), MatchPaymentBatchPending);
        if (await database.TryCreateAsync(path, batch)) return;
        await database.UpdateAsync<FirebaseMatchPaymentBatch>(path, current =>
        {
            if (current.Status != MatchPaymentBatchPending)
                throw new GoldTransactionConflictException("Eşleşme ödemeleri iade ediliyor veya tamamlandı.");
            return current.AccountIds.Contains(accountId)
                ? current
                : current with { AccountIds = current.AccountIds.Append(accountId).Order().ToArray() };
        });
    }

    private static string MatchPaymentBatchPath(Guid operationId) =>
        $"matchPaymentBatches/{operationId:N}";

    private static bool IsWalletPersistenceFailure(Exception exception) =>
        exception is HttpRequestException
            or InvalidOperationException
            or KeyNotFoundException
            or JsonException
            or OperationCanceledException
            or OverflowException;

    public static string TurkeyDay(DateTimeOffset? instant = null)
    {
        var zone = TimeZoneInfo.FindSystemTimeZoneById(
            OperatingSystem.IsWindows() ? "Turkey Standard Time" : "Europe/Istanbul");
        return TimeZoneInfo.ConvertTime(instant ?? DateTimeOffset.UtcNow, zone).ToString("yyyyMMdd", CultureInfo.InvariantCulture);
    }
}
