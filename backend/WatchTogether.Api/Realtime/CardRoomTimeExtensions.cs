using WatchTogether.Api.Moderation;
using WatchTogether.Application.Contracts;
using WatchTogether.Infrastructure.Persistence;

namespace WatchTogether.Api.Realtime;

public sealed class CardRoomTimeExtensions(
    FirebaseRealtimeDatabase database,
    GoldWalletService wallet,
    SocialFeatureSettings features,
    ModerationService moderation,
    ILogger<CardRoomTimeExtensions> logger)
{
    private const long ExtensionMilliseconds = 500_000;
    private static string RoomPath(Guid roomId) => $"rooms/{roomId:N}";

    public async Task<FirebaseCardTimeExtensionResult> ExtendAsync(
        Guid roomId, Guid accountId, Guid operationId, int? expectedPrice)
    {
        if (operationId == Guid.Empty) throw new ArgumentException("Süre uzatma işlem kimliği geçersiz.");
        var price = moderation.IsAdmin(accountId) ? 0 : (await features.GetEffectiveOperationTariffsAsync()).TimeExtension;
        return await ClaimAndResumeAsync(roomId, accountId, accountId, operationId, price, expectedPrice,
            useDailyAllowance: true);
    }

    public async Task<FirebaseCardTimeExtensionResult> ExtendForMemberAsync(
        Guid roomId, Guid payerAccountId, Guid ownerAccountId, Guid operationId, int? expectedPrice)
    {
        if (operationId == Guid.Empty) throw new ArgumentException("Süre uzatma işlem kimliği geçersiz.");
        if (payerAccountId == ownerAccountId)
            throw new InvalidOperationException("Kurucu kendi süresini kendi süre uzatma hakkıyla uzatmalı.");
        var price = moderation.IsAdmin(payerAccountId) ? 0 :
            (await features.GetEffectiveOperationTariffsAsync()).MemberTimeExtension;
        return await ClaimAndResumeAsync(roomId, payerAccountId, ownerAccountId, operationId, price, expectedPrice,
            useDailyAllowance: false);
    }

    private async Task<FirebaseCardTimeExtensionResult> ClaimAndResumeAsync(
        Guid roomId, Guid payerAccountId, Guid ownerAccountId, Guid operationId, int price, int? expectedPrice,
        bool useDailyAllowance)
    {
        var proposed = new FirebaseCardTimeExtensionOperation(
            operationId, payerAccountId, ownerAccountId, price, expectedPrice, GoldWalletService.TurkeyDay(),
            UseDailyAllowance: useDailyAllowance, TaskPeriod: DailyTaskRules.PeriodKey(DateTimeOffset.UtcNow));
        var key = operationId.ToString("N");
        var claimed = await database.UpdateAsync<FirebaseRoomRecord>(RoomPath(roomId), room =>
        {
            if (room.CardTimeExtensions.TryGetValue(key, out var result))
            {
                if (result.PayerAccountId != payerAccountId ||
                    result.OwnerAccountId != Guid.Empty && result.OwnerAccountId != ownerAccountId)
                    throw new GoldTransactionConflictException("Süre uzatma işlem kimliği başka bir hesaba ait.");
                return room;
            }
            if (room.PendingCardTimeExtension is { } pending)
            {
                if (pending.Id != operationId || pending.PayerAccountId != payerAccountId ||
                    pending.OwnerAccountId != ownerAccountId || pending.ExpectedPrice != expectedPrice ||
                    pending.UseDailyAllowance != useDailyAllowance)
                    throw new GoldTransactionConflictException("Oda için başka bir süre uzatma işlemi sürüyor.");
                return room;
            }
            if (room.IsClosed || room.CardKind != RoomCardKind.Unlimited ||
                room.OwnerAccountId != ownerAccountId || room.CardRoomExpiresAt is not { } expiry ||
                expiry <= DateTimeOffset.UtcNow.ToUnixTimeMilliseconds())
                throw new InvalidOperationException("Bu odanın süresi uzatılamıyor.");
            room.PendingCardTimeExtension = proposed;
            return room;
        });
        if (claimed.CardTimeExtensions.TryGetValue(key, out var completed))
        {
            if (completed.PayerAccountId != payerAccountId ||
                completed.OwnerAccountId != Guid.Empty && completed.OwnerAccountId != ownerAccountId)
                throw new GoldTransactionConflictException("Süre uzatma işlem kimliği başka bir hesaba ait.");
            return completed;
        }
        return await ResumeAsync(roomId, claimed.PendingCardTimeExtension!)
            ?? throw new InvalidOperationException("Süre uzatma işlemi bulunamadı.");
    }

    public async Task<FirebaseCardTimeExtensionResult?> ResumeAsync(
        Guid roomId, FirebaseCardTimeExtensionOperation operation)
    {
        var key = operation.Id.ToString("N");
        if (operation.Id == Guid.Empty) throw new ArgumentException("Süre uzatma işlem kimliği geçersiz.");
        FirebaseCardTimeExtensionPayment payment;
        try { payment = await wallet.ReserveCardTimeExtensionAsync(roomId, operation); }
        catch (RoomUsageLimitException)
        {
            await database.UpdateAsync<FirebaseRoomRecord>(RoomPath(roomId), room =>
            {
                if (room.PendingCardTimeExtension?.Id == operation.Id)
                    room.PendingCardTimeExtension = null;
                return room;
            });
            throw;
        }

        var updated = await database.UpdateAsync<FirebaseRoomRecord>(RoomPath(roomId), room =>
        {
            if (room.CardTimeExtensions.TryGetValue(key, out var existing))
            {
                if (existing.OwnerAccountId != Guid.Empty && existing.OwnerAccountId != operation.OwnerAccountId)
                    throw new GoldTransactionConflictException("Süre uzatma işlemi başka bir kurucuya ait.");
                return room;
            }
            if (room.PendingCardTimeExtension?.Id != operation.Id)
                throw new GoldTransactionConflictException("Bekleyen süre uzatma işlemi değişti.");
            if (room.IsClosed || room.PendingCardTimeExtension.Refunding)
            {
                room.PendingCardTimeExtension = operation with { Refunding = true };
                return room;
            }
            var expiry = room.CardRoomExpiresAt
                ?? throw new InvalidOperationException("Kartlı odanın süresi bulunamadı.");
            room.CardRoomExpiresAt = checked(Math.Max(expiry, DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()) + ExtensionMilliseconds);
            room.CardTimeExtensions[key] = new(operation.PayerAccountId, room.CardRoomExpiresAt.Value,
                payment.UsageCount, false, operation.OwnerAccountId);
            room.PendingCardTimeExtension = null;
            return room;
        });
        if (updated.CardTimeExtensions.TryGetValue(key, out var result)) return result;

        await wallet.RefundCardTimeExtensionAsync(operation.PayerAccountId, operation.Id, roomId);
        updated = await database.UpdateAsync<FirebaseRoomRecord>(RoomPath(roomId), room =>
        {
            if (room.CardTimeExtensions.ContainsKey(key)) return room;
            if (room.PendingCardTimeExtension?.Id != operation.Id || !room.PendingCardTimeExtension.Refunding)
                throw new GoldTransactionConflictException("İade edilecek süre uzatma işlemi değişti.");
            room.CardTimeExtensions[key] = new(operation.PayerAccountId, room.CardRoomExpiresAt ?? 0,
                payment.UsageCount, true, operation.OwnerAccountId);
            room.PendingCardTimeExtension = null;
            return room;
        });
        logger.LogInformation("Card room {RoomId} extension {OperationId} was refunded.", roomId, operation.Id);
        return updated.CardTimeExtensions[key];
    }
}
