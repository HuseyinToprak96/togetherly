using WatchTogether.Application.Contracts;
using WatchTogether.Infrastructure.Persistence;

namespace WatchTogether.Api.Realtime;

public sealed record RoomCreationOperation(Guid Id, Guid AccountId, int Price, CreateRoomRequest Request, long CreatedAt);
public sealed record RoomCreationResult(RoomCreationOperation Operation, RoomDto Room);

public sealed class RoomCreationPayments(FirebaseRealtimeDatabase database, GoldWalletService wallet, IRoomService rooms, RoomCardService cards)
{
    private static string PendingPath(Guid accountId, Guid id) => $"roomCreationPayments/{accountId:N}/{id:N}";
    private static string ResultPath(Guid accountId, Guid id) => $"roomCreationResults/{accountId:N}/{id:N}";
    private static string FailurePath(Guid accountId, Guid id) => $"roomCreationFailures/{accountId:N}/{id:N}";
    private static string DebitId(Guid id) => $"room-creation:{id:N}";
    private static string RefundId(Guid id) => $"refund:{DebitId(id)}";

    public async Task<RoomDto> ExecuteAsync(RoomCreationOperation proposed)
    {
        var result = await database.GetAsync<RoomCreationResult>(ResultPath(proposed.AccountId, proposed.Id));
        if (result is not null)
        {
            EnsureSame(result.Operation, proposed);
            return result.Room;
        }
        if (await database.GetAsync<bool>(FailurePath(proposed.AccountId, proposed.Id)))
            throw new GoldTransactionConflictException("Bu oda oluşturma işlemi iptal edildi; yeni bir işlem başlat.");

        var claimPath = $"roomCreationClaims/{proposed.Id:N}";
        await database.TryCreateAsync(claimPath, proposed.AccountId.ToString("N"));
        if (await database.GetAsync<string>(claimPath) != proposed.AccountId.ToString("N"))
            throw new GoldTransactionConflictException("Oda işlem kimliği başka bir hesaba ait.");
        var path = PendingPath(proposed.AccountId, proposed.Id);
        await database.TryCreateAsync(path, proposed);
        var operation = await database.GetAsync<RoomCreationOperation>(path)
            ?? throw new InvalidOperationException("Oda oluşturma ödeme kaydı bulunamadı.");
        EnsureSame(operation, proposed);
        return await ProcessAsync(operation);
    }

    public async Task<RoomCreationOperation?> FindAsync(Guid accountId, Guid id)
    {
        var result = await database.GetAsync<RoomCreationResult>(ResultPath(accountId, id));
        return result?.Operation ?? await database.GetAsync<RoomCreationOperation>(PendingPath(accountId, id));
    }

    public async Task<RoomDto> ProcessAsync(RoomCreationOperation operation)
    {
        var path = PendingPath(operation.AccountId, operation.Id);
        var previous = await database.GetAsync<RoomCreationResult>(ResultPath(operation.AccountId, operation.Id));
        if (previous is not null)
        {
            EnsureSame(previous.Operation, operation);
            await database.DeleteAsync(path);
            return previous.Room;
        }
        if (await database.GetAsync<bool>(FailurePath(operation.AccountId, operation.Id)))
        {
            if (operation.Request.RoomCardDay is { } failedDay)
                await cards.ReleaseAsync(operation.AccountId, failedDay, operation.Id);
            await database.DeleteAsync(path);
            throw new GoldTransactionConflictException("Bu oda oluşturma işlemi iptal edildi.");
        }
        var accountWallet = await database.GetAsync<FirebaseWalletRecord>($"wallets/{operation.AccountId:N}");
        if (accountWallet?.Transactions.ContainsKey(RefundId(operation.Id)) == true)
        {
            await MarkFailed(operation);
            throw new GoldTransactionConflictException("Bu oda oluşturma işlemi iade edildi.");
        }
        RoomCardKind? cardKind = null;
        try
        {
            if (operation.Request.RoomCardDay is { } day)
            {
                var card = await cards.ReserveAsync(operation.AccountId, day, operation.Id);
                cardKind = card.ExpiresAt is null ? RoomCardKind.Unlimited : RoomCardKind.Daily;
            }
            else
                await wallet.DebitAsync(operation.AccountId, operation.Price, DebitId(operation.Id), "Oda oluşturma");
        }
        catch (GoldWalletInsufficientFundsException)
        {
            await MarkFailed(operation);
            throw;
        }
        catch (GoldTransactionConflictException)
        {
            await MarkFailed(operation);
            throw;
        }
        RoomDto room;
        try { room = await rooms.CreateAsync(operation.Request, cardKind); }
        catch (Exception exception) when (exception is ArgumentException or UnauthorizedAccessException or PublicRoomLimitException)
        {
            if (operation.Request.RoomCardDay is { } day)
            {
                await database.PatchRootAsync(new Dictionary<string, object?>
                {
                    [FailurePath(operation.AccountId, operation.Id)] = true
                });
                await cards.ReleaseAsync(operation.AccountId, day, operation.Id);
                await database.DeleteAsync(path);
            }
            else
            {
                await wallet.CreditAsync(operation.AccountId, operation.Price, RefundId(operation.Id), "Oluşturulamayan oda için iade");
                await MarkFailed(operation);
            }
            throw;
        }
        await database.PatchRootAsync(new Dictionary<string, object?>
        {
            [ResultPath(operation.AccountId, operation.Id)] = new RoomCreationResult(operation, room),
            [path] = null
        });
        return room;
    }

    private Task MarkFailed(RoomCreationOperation operation) => database.PatchRootAsync(new Dictionary<string, object?>
    {
        [FailurePath(operation.AccountId, operation.Id)] = true,
        [PendingPath(operation.AccountId, operation.Id)] = null
    });

    private static void EnsureSame(RoomCreationOperation saved, RoomCreationOperation proposed)
    {
        if (saved.Id != proposed.Id || saved.AccountId != proposed.AccountId || saved.Price != proposed.Price ||
            saved.Request != proposed.Request)
            throw new GoldTransactionConflictException("Oda işlem kimliği farklı bir işlem için kullanılmış.");
    }
}
