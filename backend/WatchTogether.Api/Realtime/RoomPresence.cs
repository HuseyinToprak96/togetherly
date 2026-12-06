using System.Collections.Concurrent;
using WatchTogether.Application.Contracts;

namespace WatchTogether.Api.Realtime;

public sealed record LiveMember(
    string ConnectionId,
    string DisplayName,
    bool Mic,
    bool Cam,
    bool IsHost,
    Guid? AccountId = null,
    bool CanInvite = false,
    bool CanKick = false,
    bool IsRoomOwner = false,
    string? FriendCode = null);
public sealed record PlaybackState(Guid? ItemId, bool Playing, double Position, long UpdatedAt);
public sealed record ChatMessage(string Id, string ConnectionId, string DisplayName, string Text, long SentAt, bool System = false);

public sealed class LiveRoom(Guid id, bool isPublic, bool canUseYouTube)
{
    public Guid Id { get; } = id;
    public bool IsPublic { get; } = isPublic;
    public bool CanUseYouTube { get; } = canUseYouTube;
    public object Sync { get; } = new();
    public Dictionary<string, LiveMember> Members { get; } = new();
    public List<ChatMessage> Chat { get; } = new();
    public PlaybackState Playback { get; set; } = new(null, false, 0, Now());
    public QueueItemDto? CurrentItem { get; set; }

    public static long Now() => DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();

    public double CurrentPosition()
    {
        var p = Playback;
        return p.Playing ? p.Position + (Now() - p.UpdatedAt) / 1000d : p.Position;
    }

    public void AddChat(ChatMessage message)
    {
        Chat.Add(message);
        if (Chat.Count > 100) Chat.RemoveRange(0, Chat.Count - 100);
    }
}

/// <summary>In-memory live state (who is online, playback position, recent chat). Queue lives in the database.</summary>
public sealed class RoomPresence
{
    private readonly ConcurrentDictionary<Guid, LiveRoom> _rooms = new();
    private readonly ConcurrentDictionary<string, Guid> _connections = new();

    public LiveRoom GetOrCreate(Guid roomId, bool isPublic, bool canUseYouTube) =>
        _rooms.GetOrAdd(roomId, id => new LiveRoom(id, isPublic, canUseYouTube));

    public LiveRoom? ForConnection(string connectionId) =>
        _connections.TryGetValue(connectionId, out var roomId) && _rooms.TryGetValue(roomId, out var room) ? room : null;

    public void Track(string connectionId, Guid roomId) => _connections[connectionId] = roomId;

    public LiveRoom? Untrack(string connectionId) =>
        _connections.TryRemove(connectionId, out var roomId) && _rooms.TryGetValue(roomId, out var room) ? room : null;

    public int GetMemberCount(Guid roomId)
    {
        if (!_rooms.TryGetValue(roomId, out var room)) return 0;
        lock (room.Sync) return room.Members.Count;
    }

    public bool AreAccountsInRoom(Guid roomId, Guid firstAccountId, Guid secondAccountId)
    {
        if (!_rooms.TryGetValue(roomId, out var room)) return false;
        lock (room.Sync)
        {
            return room.Members.Values.Any(member => member.AccountId == firstAccountId) &&
                room.Members.Values.Any(member => member.AccountId == secondAccountId);
        }
    }

    public IReadOnlyList<string> ConnectionsForAccount(Guid accountId, bool publicOnly)
    {
        var connections = new List<string>();
        foreach (var room in _rooms.Values)
        {
            if (publicOnly && !room.IsPublic) continue;
            lock (room.Sync)
            {
                connections.AddRange(room.Members.Values
                    .Where(member => member.AccountId == accountId)
                    .Select(member => member.ConnectionId));
            }
        }
        return connections;
    }
}
