using Microsoft.EntityFrameworkCore;
using WatchTogether.Application.Contracts;
using WatchTogether.Application.Providers;
using WatchTogether.Domain.Entities;
using WatchTogether.Infrastructure.Persistence;
using WatchTogether.Infrastructure.Providers;

namespace WatchTogether.Infrastructure;

public sealed class RoomService(WatchTogetherDbContext db, IEnumerable<IMediaProvider> providers) : IRoomService
{
    private IQueryable<Room> RoomsWithDetails => db.Rooms.Include(x => x.Members).Include(x => x.Queue).ThenInclude(x => x.MediaItem);

    public async Task<RoomDto?> GetAsync(Guid id) =>
        await RoomsWithDetails.AsNoTracking().FirstOrDefaultAsync(x => x.Id == id) is { } room ? ToDto(room) : null;

    public async Task<RoomDto?> GetByCodeAsync(string code)
    {
        var normalized = NormalizeCode(code);
        return await RoomsWithDetails.AsNoTracking().FirstOrDefaultAsync(x => x.JoinCode == normalized) is { } room ? ToDto(room) : null;
    }

    public async Task<RoomDto> CreateAsync(CreateRoomRequest request)
    {
        var host = Clean(request.HostName, 30, "Misafir");
        var room = new Room { Name = Clean(request.Name, 60, $"{host} odası"), JoinCode = await CreateUniqueCodeAsync() };
        room.Members.Add(new RoomMember { DisplayName = host });
        db.Rooms.Add(room);
        await db.SaveChangesAsync();
        return ToDto(room);
    }

    public async Task<RoomDto?> JoinAsync(string code, JoinRoomRequest request)
    {
        var normalized = NormalizeCode(code);
        var room = await RoomsWithDetails.FirstOrDefaultAsync(x => x.JoinCode == normalized);
        if (room is null) return null;
        room.Members.Add(new RoomMember { RoomId = room.Id, DisplayName = Clean(request.DisplayName, 30, "Misafir") });
        await db.SaveChangesAsync();
        return ToDto(room);
    }

    public async Task<IReadOnlyList<QueueItemDto>> GetQueueAsync(Guid roomId) =>
        (await db.QueueItems.Include(x => x.MediaItem).AsNoTracking().Where(x => x.RoomId == roomId).ToListAsync())
            .OrderBy(x => x.Position).Select(ToDto).ToList();

    public async Task<QueueItemDto?> AddQueueAsync(Guid roomId, AddQueueItemRequest request)
    {
        if (!Uri.TryCreate(request.Url?.Trim(), UriKind.Absolute, out var uri) || (uri.Scheme != Uri.UriSchemeHttp && uri.Scheme != Uri.UriSchemeHttps)) return null;
        var url = uri.ToString();
        if (!await db.Rooms.AnyAsync(x => x.Id == roomId)) return null;

        var provider = providers.FirstOrDefault(x => request.Provider is not null && x.Provider.ToString().Equals(request.Provider, StringComparison.OrdinalIgnoreCase))
            ?? providers.FirstOrDefault(x => x.CanHandle(url));
        var meta = provider is null
            ? new MediaMetadata(MediaProvider.CustomUrl, url, PatternMediaProvider.FallbackTitle(MediaProvider.CustomUrl, url), null, null)
            : await provider.GetMetadataAsync(url);
        var title = string.IsNullOrWhiteSpace(request.Title) ? meta.Title : request.Title.Trim();

        var media = new MediaItem { Provider = meta.Provider, Url = meta.Url, Title = Truncate(title, 200), Author = meta.Author, ThumbnailUrl = meta.ThumbnailUrl, Duration = meta.Duration };
        var maxPosition = await db.QueueItems.Where(x => x.RoomId == roomId).Select(x => (int?)x.Position).MaxAsync() ?? -1;
        var item = new QueueItem { RoomId = roomId, MediaItem = media, Position = maxPosition + 1, AddedBy = Clean(request.AddedBy, 30, "Misafir") };
        db.QueueItems.Add(item);
        await db.SaveChangesAsync();
        return ToDto(item);
    }

    public async Task<bool> RemoveQueueAsync(Guid roomId, Guid itemId)
    {
        var item = await db.QueueItems.FirstOrDefaultAsync(x => x.RoomId == roomId && x.Id == itemId);
        if (item is null) return false;
        db.QueueItems.Remove(item);
        await db.SaveChangesAsync();
        return true;
    }

    public async Task MarkPlayedAsync(Guid roomId, Guid itemId)
    {
        var item = await db.QueueItems.FirstOrDefaultAsync(x => x.RoomId == roomId && x.Id == itemId);
        if (item is null || item.Played) return;
        item.Played = true;
        await db.SaveChangesAsync();
    }

    private async Task<string> CreateUniqueCodeAsync()
    {
        while (true)
        {
            var code = Random.Shared.Next(100000, 999999).ToString();
            if (!await db.Rooms.AnyAsync(x => x.JoinCode == code)) return code;
        }
    }

    private static string NormalizeCode(string code) => new(code.Where(char.IsLetterOrDigit).Select(char.ToUpperInvariant).ToArray());
    private static string Clean(string? value, int max, string fallback) => string.IsNullOrWhiteSpace(value) ? fallback : Truncate(value.Trim(), max);
    private static string Truncate(string value, int max) => value.Length <= max ? value : value[..max];

    private static QueueItemDto ToDto(QueueItem q) =>
        new(q.Id, q.MediaItem.Url, q.MediaItem.Title, q.MediaItem.Author, q.MediaItem.ThumbnailUrl, q.MediaItem.Provider.ToString(), q.Position, q.AddedBy, q.Played);

    private static RoomDto ToDto(Room x) =>
        new(x.Id, x.Name, x.JoinCode, x.Members.Select(m => new RoomMemberDto(m.Id, m.DisplayName)), x.Queue.OrderBy(q => q.Position).Select(ToDto));
}
