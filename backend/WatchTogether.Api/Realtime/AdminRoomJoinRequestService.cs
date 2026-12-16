using WatchTogether.Api.Moderation;
using WatchTogether.Application.Contracts;
using WatchTogether.Infrastructure.Persistence;

namespace WatchTogether.Api.Realtime;

public sealed record AdminRoomJoinRequestSummary(
    Guid Id,
    Guid RoomId,
    string RoomName,
    string RequesterName,
    long CreatedAt,
    long ExpiresAt);

public sealed record AdminRoomJoinAccess(string JoinCode, long ExpiresAt);

public sealed record AdminRoomJoinRequestDispatch(
    AdminRoomJoinRequestSummary Request,
    Guid[] RecipientAccountIds);

public sealed record AdminRoomJoinRequestRecord(
    Guid Id,
    Guid RoomId,
    string RoomName,
    string JoinCode,
    string RequesterName,
    long CreatedAt,
    long ExpiresAt);

public sealed record AdminRoomJoinGrant(Guid RoomId, long ExpiresAt);

public sealed class AdminRoomJoinRequestService(
    FirebaseRealtimeDatabase database,
    RoomPresence presence,
    ModerationService moderation,
    SocialFeatureSettings features)
{
    private const long RequestLifetimeMilliseconds = 24 * 60 * 60 * 1000L;

    public Task<bool> CanManageAsync(Guid accountId, CancellationToken cancellationToken = default) =>
        moderation.CanAccessAdminMenuAsync(accountId, "buttons", cancellationToken);

    public async Task<AdminRoomJoinRequestDispatch> CreateAsync(
        Guid requesterId,
        string requesterName,
        Guid roomId,
        CancellationToken cancellationToken = default)
    {
        if (!await features.IsEnabledAsync(SocialFeatureSettings.AdminRoomRequests, cancellationToken))
            throw new InvalidOperationException("Yönetici çağrısı şu anda kapalı.");

        var live = presence.ForRoom(roomId);
        if (live is null) throw new KeyNotFoundException("Bu oda artık açık değil.");
        lock (live.Sync)
        {
            if (live.IsClosed) throw new KeyNotFoundException("Bu oda artık açık değil.");
            if (!live.Members.Values.Any(member => member.AccountId == requesterId))
                throw new UnauthorizedAccessException("Yalnızca odadaki üyeler yönetici çağırabilir.");
        }

        var room = await database.GetAsync<FirebaseRoomRecord>($"rooms/{roomId:N}", cancellationToken);
        if (room is null || room.IsClosed) throw new KeyNotFoundException("Bu oda artık açık değil.");

        var now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        var record = new AdminRoomJoinRequestRecord(
            Guid.NewGuid(), roomId, room.Name, room.JoinCode,
            string.IsNullOrWhiteSpace(requesterName) ? "Bir üye" : requesterName.Trim()[..Math.Min(requesterName.Trim().Length, 30)],
            now, now + RequestLifetimeMilliseconds);
        var recipients = await moderation.GetAccountsWithMenuAsync("buttons", cancellationToken);
        if (recipients.Length == 0) throw new InvalidOperationException("Bu çağrıyı alabilecek yönetici bulunamadı.");

        var updates = recipients.ToDictionary(
            accountId => $"adminRoomJoinRequests/{accountId:N}/{record.Id:N}",
            _ => (object?)record);
        await database.PatchRootAsync(updates, cancellationToken);
        return new AdminRoomJoinRequestDispatch(
            new AdminRoomJoinRequestSummary(record.Id, record.RoomId, record.RoomName, record.RequesterName, record.CreatedAt, record.ExpiresAt),
            recipients);
    }

    public async Task<AdminRoomJoinRequestSummary[]> GetRequestsAsync(Guid accountId, CancellationToken cancellationToken = default)
    {
        if (!await CanManageAsync(accountId, cancellationToken) ||
            !await features.IsEnabledAsync(SocialFeatureSettings.AdminRoomRequests, cancellationToken))
            return [];

        var requests = await database.GetAsync<Dictionary<string, AdminRoomJoinRequestRecord>>(
            $"adminRoomJoinRequests/{accountId:N}", cancellationToken);
        var now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        var records = requests is null
            ? Enumerable.Empty<AdminRoomJoinRequestRecord>()
            : requests.Values;
        return records
            .Where(request => request.ExpiresAt > now)
            .OrderByDescending(request => request.CreatedAt)
            .Select(request => new AdminRoomJoinRequestSummary(
                request.Id, request.RoomId, request.RoomName, request.RequesterName, request.CreatedAt, request.ExpiresAt))
            .ToArray();
    }

    public async Task<AdminRoomJoinAccess?> CreateAccessAsync(
        Guid accountId,
        Guid requestId,
        CancellationToken cancellationToken = default)
    {
        if (!await CanManageAsync(accountId, cancellationToken)) return null;
        if (!await features.IsEnabledAsync(SocialFeatureSettings.AdminRoomRequests, cancellationToken)) return null;

        var path = $"adminRoomJoinRequests/{accountId:N}/{requestId:N}";
        var request = await database.GetAsync<AdminRoomJoinRequestRecord>(path, cancellationToken);
        var now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        if (request is null || request.ExpiresAt <= now) return null;

        var room = await database.GetAsync<FirebaseRoomRecord>($"rooms/{request.RoomId:N}", cancellationToken);
        if (room is null || room.IsClosed || room.JoinCode != request.JoinCode) return null;

        await database.PatchRootAsync(new Dictionary<string, object?>
        {
            [$"adminRoomJoinGrants/{accountId:N}/{request.RoomId:N}"] =
                new AdminRoomJoinGrant(request.RoomId, request.ExpiresAt)
        }, cancellationToken);
        return new AdminRoomJoinAccess(room.JoinCode, request.ExpiresAt);
    }

    public async Task<bool> HasValidGrantAsync(
        Guid accountId,
        Guid roomId,
        CancellationToken cancellationToken = default)
    {
        if (!await CanManageAsync(accountId, cancellationToken) ||
            !await features.IsEnabledAsync(SocialFeatureSettings.AdminRoomRequests, cancellationToken))
            return false;
        var grant = await database.GetAsync<AdminRoomJoinGrant>(
            $"adminRoomJoinGrants/{accountId:N}/{roomId:N}", cancellationToken);
        return grant is { RoomId: var grantedRoomId, ExpiresAt: var expiresAt } &&
            grantedRoomId == roomId && expiresAt > DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
    }

    public async Task<bool> DeleteAsync(Guid accountId, Guid requestId, CancellationToken cancellationToken = default)
    {
        if (!await CanManageAsync(accountId, cancellationToken)) return false;
        await database.DeleteAsync($"adminRoomJoinRequests/{accountId:N}/{requestId:N}", cancellationToken);
        return true;
    }
}
