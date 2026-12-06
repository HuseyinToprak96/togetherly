using System.Text.Json;
using Microsoft.AspNetCore.SignalR;
using WatchTogether.Api.Realtime;
using WatchTogether.Application.Contracts;

namespace WatchTogether.Api.Hubs;

public sealed record RoomSnapshot(Guid RoomId, string Name, string JoinCode, string You, IEnumerable<LiveMember> Members, IEnumerable<QueueItemDto> Queue, QueueItemDto? CurrentItem, PlaybackState Playback, IEnumerable<ChatMessage> Chat, long ServerTime);
public sealed record PlaybackUpdate(Guid? ItemId, bool Playing, double Position);

public sealed class RoomHub(IRoomService rooms, RoomPresence presence) : Hub
{
    private static string Group(Guid roomId) => $"room:{roomId}";

    public async Task<RoomSnapshot> JoinRoom(string code, string displayName)
    {
        var room = await rooms.GetByCodeAsync(code ?? "") ?? throw new HubException("Oda bulunamadı. Davet kodunu kontrol et.");
        var name = string.IsNullOrWhiteSpace(displayName) ? "Misafir" : displayName.Trim()[..Math.Min(displayName.Trim().Length, 30)];

        var previous = presence.Untrack(Context.ConnectionId);
        if (previous is not null) await LeaveAsync(previous);

        var live = presence.GetOrCreate(room.Id);
        LiveMember member;
        ChatMessage notice;
        lock (live.Sync)
        {
            member = new LiveMember(Context.ConnectionId, name, false, false, live.Members.Count == 0);
            live.Members[Context.ConnectionId] = member;
            notice = SystemMessage($"{name} odaya katıldı");
            live.AddChat(notice);
        }
        presence.Track(Context.ConnectionId, room.Id);
        await Groups.AddToGroupAsync(Context.ConnectionId, Group(room.Id));
        await Clients.OthersInGroup(Group(room.Id)).SendAsync("memberJoined", member);
        await Clients.OthersInGroup(Group(room.Id)).SendAsync("chat", notice);

        lock (live.Sync)
        {
            live.CurrentItem ??= room.Queue.FirstOrDefault(x => x.Id == live.Playback.ItemId);
            return new RoomSnapshot(room.Id, room.Name, room.JoinCode, Context.ConnectionId, live.Members.Values.ToList(), room.Queue, live.CurrentItem, live.Playback, live.Chat.ToList(), LiveRoom.Now());
        }
    }

    public async Task SendChat(string text)
    {
        var (live, me) = Current();
        text = (text ?? "").Trim();
        if (text.Length == 0) return;
        var message = new ChatMessage(Guid.NewGuid().ToString("N"), me.ConnectionId, me.DisplayName, text.Length > 500 ? text[..500] : text, LiveRoom.Now());
        lock (live.Sync) live.AddChat(message);
        await Clients.Group(Group(live.Id)).SendAsync("chat", message);
    }

    public async Task<QueueItemDto> AddToQueue(string url)
    {
        var (live, me) = Current();
        var item = await rooms.AddQueueAsync(live.Id, new AddQueueItemRequest(url, null, null, me.DisplayName))
            ?? throw new HubException("Geçerli bir bağlantı yapıştır (https://... ile başlamalı).");
        await BroadcastQueue(live);

        var startNow = false;
        lock (live.Sync)
        {
            if (live.Playback.ItemId is null)
            {
                live.Playback = new PlaybackState(item.Id, true, 0, LiveRoom.Now());
                live.CurrentItem = item;
                startNow = true;
            }
        }
        if (startNow)
        {
            await BroadcastCurrentItem(live);
            await BroadcastPlayback(live);
        }
        return item;
    }

    public async Task PlayYouTubeNow(string videoId, string title, string? author)
    {
        var (live, me) = Current();
        if (videoId is null || videoId.Length != 11 || !videoId.All(c => char.IsAsciiLetterOrDigit(c) || c is '_' or '-'))
            throw new HubException("YouTube videosu geçersiz.");

        title = string.IsNullOrWhiteSpace(title) ? "YouTube videosu" : title.Trim()[..Math.Min(title.Trim().Length, 200)];
        author = string.IsNullOrWhiteSpace(author) ? null : author.Trim()[..Math.Min(author.Trim().Length, 100)];
        var item = new QueueItemDto(
            Guid.NewGuid(),
            $"https://www.youtube.com/watch?v={videoId}",
            title,
            author,
            $"https://i.ytimg.com/vi/{videoId}/hqdefault.jpg",
            "YouTube",
            -1,
            me.DisplayName,
            false);

        lock (live.Sync)
        {
            live.CurrentItem = item;
            live.Playback = new PlaybackState(item.Id, true, 0, LiveRoom.Now());
        }
        await BroadcastCurrentItem(live);
        await BroadcastPlayback(live);
    }

    public async Task RemoveFromQueue(Guid itemId)
    {
        var (live, _) = Current();
        var wasCurrent = live.Playback.ItemId == itemId;
        if (wasCurrent) await AdvanceAsync(live, itemId, markPlayed: false);
        await rooms.RemoveQueueAsync(live.Id, itemId);
        await BroadcastQueue(live);
    }

    public async Task PlayItem(Guid itemId)
    {
        var (live, _) = Current();
        var queue = await rooms.GetQueueAsync(live.Id);
        var item = queue.FirstOrDefault(x => x.Id == itemId);
        if (item is null) return;
        lock (live.Sync)
        {
            live.CurrentItem = item;
            live.Playback = new PlaybackState(itemId, true, 0, LiveRoom.Now());
        }
        await BroadcastCurrentItem(live);
        await BroadcastPlayback(live);
    }

    public async Task UpdatePlayback(PlaybackUpdate update)
    {
        var (live, _) = Current();
        lock (live.Sync)
        {
            if (update.ItemId != live.Playback.ItemId) return;
            live.Playback = new PlaybackState(update.ItemId, update.Playing, Math.Max(0, update.Position), LiveRoom.Now());
        }
        await Clients.OthersInGroup(Group(live.Id)).SendAsync("playback", live.Playback);
    }

    /// <summary>Moves to the next queue item. Ignored if another member already advanced past <paramref name="currentItemId"/>.</summary>
    public async Task Next(Guid currentItemId)
    {
        var (live, _) = Current();
        if (live.Playback.ItemId != currentItemId) return;
        await AdvanceAsync(live, currentItemId, markPlayed: true);
        await BroadcastQueue(live);
    }

    public async Task StartCountdown()
    {
        var (live, me) = Current();
        var startsAt = LiveRoom.Now() + 3500;
        await Clients.Group(Group(live.Id)).SendAsync("countdown", new { startsAt, by = me.DisplayName });
    }

    public async Task SetMedia(bool mic, bool cam)
    {
        var (live, me) = Current();
        LiveMember updated;
        lock (live.Sync)
        {
            updated = me with { Mic = mic, Cam = cam };
            live.Members[me.ConnectionId] = updated;
        }
        await Clients.Group(Group(live.Id)).SendAsync("memberUpdated", updated);
    }

    /// <summary>Relays WebRTC offers/answers/ICE candidates between two members of the same room.</summary>
    public async Task Signal(string targetConnectionId, JsonElement payload)
    {
        var (live, me) = Current();
        bool sameRoom;
        lock (live.Sync) sameRoom = live.Members.ContainsKey(targetConnectionId);
        if (sameRoom) await Clients.Client(targetConnectionId).SendAsync("signal", me.ConnectionId, payload);
    }

    public override async Task OnDisconnectedAsync(Exception? exception)
    {
        var live = presence.Untrack(Context.ConnectionId);
        if (live is not null) await LeaveAsync(live);
        await base.OnDisconnectedAsync(exception);
    }

    private async Task LeaveAsync(LiveRoom live)
    {
        LiveMember? removed;
        LiveMember? newHost = null;
        ChatMessage? notice = null;
        lock (live.Sync)
        {
            if (!live.Members.Remove(Context.ConnectionId, out removed)) return;
            if (removed.IsHost && live.Members.Count > 0)
            {
                var first = live.Members.Values.First();
                newHost = first with { IsHost = true };
                live.Members[first.ConnectionId] = newHost;
            }
            notice = SystemMessage($"{removed.DisplayName} odadan ayrıldı");
            live.AddChat(notice);
        }
        await Groups.RemoveFromGroupAsync(Context.ConnectionId, Group(live.Id));
        await Clients.Group(Group(live.Id)).SendAsync("memberLeft", removed.ConnectionId);
        await Clients.Group(Group(live.Id)).SendAsync("chat", notice);
        if (newHost is not null) await Clients.Group(Group(live.Id)).SendAsync("memberUpdated", newHost);
    }

    private async Task AdvanceAsync(LiveRoom live, Guid currentItemId, bool markPlayed)
    {
        if (markPlayed) await rooms.MarkPlayedAsync(live.Id, currentItemId);
        var queue = await rooms.GetQueueAsync(live.Id);
        var current = queue.FirstOrDefault(x => x.Id == currentItemId);
        var next = current is null
            ? queue.FirstOrDefault(x => !x.Played)
            : queue.FirstOrDefault(x => x.Position > current.Position);
        lock (live.Sync)
        {
            if (live.Playback.ItemId != currentItemId) return;
            live.CurrentItem = next;
            live.Playback = next is null ? new PlaybackState(null, false, 0, LiveRoom.Now()) : new PlaybackState(next.Id, true, 0, LiveRoom.Now());
        }
        await BroadcastCurrentItem(live);
        await BroadcastPlayback(live);
    }

    private async Task BroadcastQueue(LiveRoom live) =>
        await Clients.Group(Group(live.Id)).SendAsync("queue", await rooms.GetQueueAsync(live.Id));

    private Task BroadcastPlayback(LiveRoom live) => Clients.Group(Group(live.Id)).SendAsync("playback", live.Playback);

    private Task BroadcastCurrentItem(LiveRoom live) => Clients.Group(Group(live.Id)).SendAsync("currentItem", live.CurrentItem);

    private (LiveRoom Room, LiveMember Me) Current()
    {
        var live = presence.ForConnection(Context.ConnectionId) ?? throw new HubException("Önce odaya katılmalısın.");
        lock (live.Sync)
        {
            return live.Members.TryGetValue(Context.ConnectionId, out var me) ? (live, me) : throw new HubException("Önce odaya katılmalısın.");
        }
    }

    private static ChatMessage SystemMessage(string text) => new(Guid.NewGuid().ToString("N"), "", "", text, LiveRoom.Now(), true);
}
