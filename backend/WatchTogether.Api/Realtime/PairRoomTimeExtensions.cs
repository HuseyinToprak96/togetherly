using WatchTogether.Api.Moderation;
using WatchTogether.Infrastructure.Persistence;

namespace WatchTogether.Api.Realtime;

public sealed class PairRoomTimeExtensions(
    FirebaseRealtimeDatabase database,
    GoldWalletService wallet,
    SocialFeatureSettings features,
    ModerationService moderation)
{
    private static string RoomPath(Guid roomId) => $"rooms/{roomId:N}";
    private static string DebitId(FirebasePairRoomExtension operation) =>
        $"pair-room-time:{operation.RoomId:N}:{operation.Id:N}";

    public async Task<FirebasePairRoomExtensionResult> ExtendAsync(
        Guid roomId, Guid accountId, Guid operationId, string optionId, int expectedHours, int expectedPrice)
    {
        if (operationId == Guid.Empty) throw new ArgumentException("Süre uzatma işlem kimliği geçersiz.");
        var key = operationId.ToString("N");
        var savedRoom = await database.GetAsync<FirebaseRoomRecord>(RoomPath(roomId))
            ?? throw new InvalidOperationException("Oda bulunamadı.");
        if (savedRoom.PairRoomExtensions.TryGetValue(key, out var result))
        {
            if (result.AccountId != accountId || result.Hours != expectedHours || result.ExpectedPrice != expectedPrice)
                throw new GoldTransactionConflictException("Süre uzatma işlem kimliği başka bir işlem için kullanılmış.");
            return result with { ExpiresAt = savedRoom.PairRoomExpiresAt ?? result.ExpiresAt };
        }
        if (savedRoom.PendingPairRoomExtension is { } savedPending && savedPending.Id == operationId)
        {
            if (savedPending.AccountId != accountId || savedPending.Hours != expectedHours ||
                savedPending.ExpectedPrice != expectedPrice)
                throw new GoldTransactionConflictException("Süre uzatma işlem kimliği başka bir işlem için kullanılmış.");
            return await ResumeAsync(savedPending);
        }
        var settings = await features.GetPairRoomDurationSettingsAsync();
        var option = optionId switch { "short" => settings.Short, "long" => settings.Long, _ => null };
        if (option is null || option.Hours != expectedHours)
            throw new GoldTransactionConflictException("İkili oda süresi değişti; güncel seçeneği seçip tekrar dene.");
        var price = moderation.IsAdmin(accountId) || !await features.IsEnabledAsync(SocialFeatureSettings.Gold)
            ? 0 : option.Price;
        if (expectedPrice != price && !(moderation.IsAdmin(accountId) && expectedPrice == option.Price))
            throw new GoldTransactionConflictException("İkili oda ücreti değişti; güncel ücreti onaylayıp tekrar dene.");

        var operation = new FirebasePairRoomExtension(operationId, accountId, roomId, option.Hours, price,
            DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(), expectedPrice);
        var room = await database.UpdateAsync<FirebaseRoomRecord>(RoomPath(roomId), current =>
        {
            if (current.PairRoomExtensions.TryGetValue(key, out var result))
            {
                EnsureSame(result, operation);
                return current;
            }
            if (current.PendingPairRoomExtension is { } pending)
            {
                if (pending.Id != operation.Id || pending.AccountId != operation.AccountId ||
                    pending.Hours != operation.Hours || pending.Price != operation.Price ||
                    pending.ExpectedPrice != operation.ExpectedPrice)
                    throw new GoldTransactionConflictException("Başka bir süre uzatma işlemi sürüyor.");
                return current;
            }
            if (current.IsClosed || !current.IsAcceptedPairParticipant(accountId) ||
                current.PairRoomExpiresAt is not { } expiry || expiry <= DateTimeOffset.UtcNow.ToUnixTimeMilliseconds())
                throw new InvalidOperationException("Bu odanın süresi uzatılamıyor.");
            current.PendingPairRoomExtension = operation;
            return current;
        });
        if (room.PairRoomExtensions.TryGetValue(key, out var completed)) return completed;
        return await ResumeAsync(room.PendingPairRoomExtension
            ?? throw new InvalidOperationException("Oda süresi uzatma işlemi kaydedilemedi."));
    }

    public async Task<FirebasePairRoomExtensionResult> ResumeAsync(FirebasePairRoomExtension operation)
    {
        var path = RoomPath(operation.RoomId);
        var key = operation.Id.ToString("N");
        var room = await database.GetAsync<FirebaseRoomRecord>(path);
        if (room is null) return await RefundAndThrowAsync(operation);
        if (room.PairRoomExtensions.TryGetValue(key, out var completed))
        {
            EnsureSame(completed, operation);
            return completed with { ExpiresAt = room.PairRoomExpiresAt ?? completed.ExpiresAt };
        }
        if (room.PendingPairRoomExtension != operation)
            throw new GoldTransactionConflictException("Bekleyen süre uzatma işlemi değişti.");

        try
        {
            if (operation.Price > 0)
                await wallet.DebitAsync(operation.AccountId, operation.Price, DebitId(operation), "İkili oda süresi uzatma");
        }
        catch (GoldWalletInsufficientFundsException)
        {
            await ClearPendingAsync(operation);
            throw;
        }
        try
        {
            room = await database.UpdateAsync<FirebaseRoomRecord>(path, current =>
            {
                if (current.PairRoomExtensions.TryGetValue(key, out var existing))
                {
                    EnsureSame(existing, operation);
                    return current;
                }
                if (current.PendingPairRoomExtension is not { } pending || pending.Id != operation.Id ||
                    pending.AccountId != operation.AccountId || pending.Hours != operation.Hours ||
                    pending.Price != operation.Price || pending.ExpectedPrice != operation.ExpectedPrice || current.IsClosed)
                    throw new InvalidOperationException("Oda artık kullanılamadığı için süre uzatılamadı.");
                var expiry = current.PairRoomExpiresAt
                    ?? throw new InvalidOperationException("İkili oda bitiş zamanı bulunamadı.");
                current.PairRoomExpiresAt = checked(Math.Max(expiry, DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()) +
                    operation.Hours * 3_600_000L);
                current.PairRoomExtensions[key] = new(operation.AccountId, operation.Hours, operation.Price,
                    current.PairRoomExpiresAt.Value, operation.ExpectedPrice);
                current.PendingPairRoomExtension = null;
                return current;
            });
        }
        catch (KeyNotFoundException)
        {
            return await RefundAndThrowAsync(operation);
        }
        catch (InvalidOperationException)
        {
            if (await IsRoomClosedAsync(operation.RoomId))
            {
                await RefundAsync(operation);
                await ClearPendingAsync(operation);
                throw;
            }
            throw;
        }
        return room.PairRoomExtensions[key];
    }

    private async Task ClearPendingAsync(FirebasePairRoomExtension operation)
    {
        try
        {
            await database.UpdateAsync<FirebaseRoomRecord>(RoomPath(operation.RoomId), current =>
            {
                if (current.PendingPairRoomExtension is { } pending && pending.Id == operation.Id)
                    current.PendingPairRoomExtension = null;
                return current;
            });
        }
        catch (KeyNotFoundException) { }
    }

    private async Task<bool> IsRoomClosedAsync(Guid roomId) =>
        await database.GetAsync<FirebaseRoomRecord>(RoomPath(roomId)) is not { IsClosed: false };

    private async Task RefundAsync(FirebasePairRoomExtension operation)
    {
        if (operation.Price == 0) return;
        var accountWallet = await database.GetAsync<FirebaseWalletRecord>($"wallets/{operation.AccountId:N}");
        if (accountWallet?.Transactions.ContainsKey(DebitId(operation)) == true)
            await wallet.CreditAsync(operation.AccountId, operation.Price, $"refund:{DebitId(operation)}",
                "İkili oda kapandığı için süre iadesi");
    }

    private async Task<FirebasePairRoomExtensionResult> RefundAndThrowAsync(FirebasePairRoomExtension operation)
    {
        await RefundAsync(operation);
        throw new InvalidOperationException("Oda bulunamadığı için süre uzatılamadı.");
    }

    private static void EnsureSame(FirebasePairRoomExtensionResult result, FirebasePairRoomExtension operation)
    {
        if (result.AccountId != operation.AccountId || result.Hours != operation.Hours ||
            result.Price != operation.Price || result.ExpectedPrice != operation.ExpectedPrice)
            throw new GoldTransactionConflictException("Süre uzatma işlem kimliği başka bir işlem için kullanılmış.");
    }
}
