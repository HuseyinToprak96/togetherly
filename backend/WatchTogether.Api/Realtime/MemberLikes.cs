using WatchTogether.Infrastructure.Persistence;

namespace WatchTogether.Api.Realtime;

public sealed class MemberLikeRecord
{
    public long Revision { get; set; }
    public Dictionary<string, bool> Likers { get; set; } = new(StringComparer.Ordinal);
}

public sealed record MemberLikeState(string ConnectionId, int LikeCount, bool IsLiked, long Revision);

public sealed class MemberLikes(FirebaseRealtimeDatabase database)
{
    private static string Path(Guid target) => $"memberLikes/{target:N}";

    public async Task<MemberLikeRecord> GetAsync(Guid target, CancellationToken cancellationToken) =>
        await database.GetAsync<MemberLikeRecord>(Path(target), cancellationToken) ?? new MemberLikeRecord();

    public async Task<MemberLikeRecord> ToggleAsync(Guid liker, Guid target, CancellationToken cancellationToken)
    {
        var likerKey = liker.ToString("N");
        var initial = new MemberLikeRecord { Revision = 1, Likers = new() { [likerKey] = true } };
        if (await database.TryCreateAsync(Path(target), initial, cancellationToken)) return initial;
        return await database.UpdateAsync<MemberLikeRecord>(Path(target), current =>
        {
            if (!current.Likers.Remove(likerKey)) current.Likers[likerKey] = true;
            current.Revision++;
            return current;
        }, cancellationToken);
    }
}
