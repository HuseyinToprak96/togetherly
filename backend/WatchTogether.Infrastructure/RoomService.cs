using WatchTogether.Application.Contracts;
using WatchTogether.Application.Providers;
using WatchTogether.Domain.Entities;
using WatchTogether.Infrastructure.Persistence;
using WatchTogether.Infrastructure.Providers;

namespace WatchTogether.Infrastructure;

public sealed class RoomService(FirebaseRealtimeDatabase db, IEnumerable<IMediaProvider> providers) : IRoomService
{
    public async Task<RoomDto?> GetAsync(Guid id)
    {
        var room = await db.GetAsync<FirebaseRoomRecord>(RoomPath(id));
        return room is null ? null : ToDto(room);
    }

    public async Task<RoomDto?> GetByCodeAsync(string code)
    {
        var normalized = NormalizeCode(code);
        var roomId = await db.GetAsync<string>($"joinCodes/{normalized}");
        return Guid.TryParseExact(roomId, "N", out var id) ? await GetAsync(id) : null;
    }

    public async Task<RoomDto> CreateAsync(CreateRoomRequest request)
    {
        var host = Clean(request.HostName, 30, "Misafir");
        var room = new FirebaseRoomRecord
        {
            Id = Guid.NewGuid(),
            Name = Clean(request.Name, 60, $"{host} odası"),
            OwnerAccountId = request.OwnerAccountId,
            Members = [new RoomMemberDto(Guid.NewGuid(), host)]
        };

        while (true)
        {
            room.JoinCode = Random.Shared.Next(100000, 999999).ToString();
            if (!await db.TryCreateAsync($"joinCodes/{room.JoinCode}", room.Id.ToString("N"))) continue;

            var updates = new Dictionary<string, object?>
            {
                [$"rooms/{room.Id:N}"] = room
            };
            if (room.OwnerAccountId is { } ownerId)
                updates[$"ownerRooms/{ownerId:N}/{room.Id:N}"] = true;

            try
            {
                await db.PatchRootAsync(updates);
                return ToDto(room);
            }
            catch
            {
                await db.DeleteIfEqualAsync($"joinCodes/{room.JoinCode}", room.Id.ToString("N"));
                throw;
            }
        }
    }

    public async Task<RoomDto?> JoinAsync(string code, JoinRoomRequest request)
    {
        var room = await GetByCodeAsync(code);
        if (room is null) return null;

        try
        {
            var updated = await db.UpdateAsync<FirebaseRoomRecord>(RoomPath(room.Id), current =>
            {
                current.Members.Add(new RoomMemberDto(Guid.NewGuid(), Clean(request.DisplayName, 30, "Misafir")));
                return current;
            });
            return ToDto(updated);
        }
        catch (KeyNotFoundException)
        {
            return null;
        }
    }

    public async Task<IReadOnlyList<RoomSummaryDto>> GetOwnedRoomsAsync(Guid accountId)
    {
        var roomIds = await db.GetAsync<Dictionary<string, bool>>($"ownerRooms/{accountId:N}");
        if (roomIds is null || roomIds.Count == 0) return [];

        var ids = roomIds.Where(x => x.Value && Guid.TryParseExact(x.Key, "N", out _))
            .Select(x => Guid.ParseExact(x.Key, "N"))
            .ToArray();
        var records = await Task.WhenAll(ids.Select(id => db.GetAsync<FirebaseRoomRecord>(RoomPath(id))));
        return records.OfType<FirebaseRoomRecord>()
            .Select(room => new RoomSummaryDto(room.Id, room.Name, room.JoinCode, room.CreatedAt))
            .OrderByDescending(room => room.CreatedAt)
            .ToArray();
    }

    public async Task<bool> DeleteOwnedAsync(Guid accountId, Guid roomId)
    {
        var room = await db.GetAsync<FirebaseRoomRecord>(RoomPath(roomId));
        if (room is null || room.OwnerAccountId != accountId) return false;

        var updates = new Dictionary<string, object?>
        {
            [$"rooms/{roomId:N}"] = null,
            [$"joinCodes/{room.JoinCode}"] = null
        };
        updates[$"ownerRooms/{accountId:N}/{roomId:N}"] = null;
        await db.PatchRootAsync(updates);
        return true;
    }

    public async Task<IReadOnlyList<QueueItemDto>> GetQueueAsync(Guid roomId)
    {
        var room = await db.GetAsync<FirebaseRoomRecord>(RoomPath(roomId));
        return room?.Queue.OrderBy(item => item.Position).ToArray() ?? [];
    }

    public async Task<QueueItemDto?> AddQueueAsync(Guid roomId, AddQueueItemRequest request)
    {
        if (!Uri.TryCreate(request.Url?.Trim(), UriKind.Absolute, out var uri) ||
            (uri.Scheme != Uri.UriSchemeHttp && uri.Scheme != Uri.UriSchemeHttps))
            return null;
        if (await db.GetAsync<FirebaseRoomRecord>(RoomPath(roomId)) is null) return null;

        var url = uri.ToString();
        var provider = providers.FirstOrDefault(x => request.Provider is not null &&
                x.Provider.ToString().Equals(request.Provider, StringComparison.OrdinalIgnoreCase))
            ?? providers.FirstOrDefault(x => x.CanHandle(url));
        var metadata = provider is null
            ? new MediaMetadata(MediaProvider.CustomUrl, url, PatternMediaProvider.FallbackTitle(MediaProvider.CustomUrl, url), null, null)
            : await provider.GetMetadataAsync(url);
        var title = string.IsNullOrWhiteSpace(request.Title) ? metadata.Title : request.Title.Trim();
        QueueItemDto? added = null;

        await db.UpdateAsync<FirebaseRoomRecord>(RoomPath(roomId), room =>
        {
            var position = room.Queue.Count == 0 ? 0 : room.Queue.Max(item => item.Position) + 1;
            added = new QueueItemDto(
                Guid.NewGuid(),
                metadata.Url,
                Truncate(title, 200),
                metadata.Author,
                metadata.ThumbnailUrl,
                metadata.Provider.ToString(),
                position,
                Clean(request.AddedBy, 30, "Misafir"),
                false);
            room.Queue.Add(added);
            return room;
        });

        return added;
    }

    public async Task<bool> RemoveQueueAsync(Guid roomId, Guid itemId)
    {
        var removed = false;
        try
        {
            await db.UpdateAsync<FirebaseRoomRecord>(RoomPath(roomId), room =>
            {
                removed = room.Queue.RemoveAll(item => item.Id == itemId) > 0;
                return room;
            });
            return removed;
        }
        catch (KeyNotFoundException)
        {
            return false;
        }
    }

    public async Task MarkPlayedAsync(Guid roomId, Guid itemId)
    {
        if (await db.GetAsync<FirebaseRoomRecord>(RoomPath(roomId)) is null) return;
        await db.UpdateAsync<FirebaseRoomRecord>(RoomPath(roomId), room =>
        {
            var item = room.Queue.FirstOrDefault(x => x.Id == itemId);
            if (item is not null)
            {
                var index = room.Queue.IndexOf(item);
                room.Queue[index] = item with { Played = true };
            }
            return room;
        });
    }

    private static string RoomPath(Guid id) => $"rooms/{id:N}";
    private static string NormalizeCode(string code) => new(code.Where(char.IsLetterOrDigit).Select(char.ToUpperInvariant).ToArray());
    private static string Clean(string? value, int max, string fallback) => string.IsNullOrWhiteSpace(value) ? fallback : Truncate(value.Trim(), max);
    private static string Truncate(string value, int max) => value.Length <= max ? value : value[..max];

    private static RoomDto ToDto(FirebaseRoomRecord room) =>
        new(room.Id, room.Name, room.JoinCode, room.Members, room.Queue.OrderBy(item => item.Position).ToArray());
}
