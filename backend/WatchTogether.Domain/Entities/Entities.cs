namespace WatchTogether.Domain.Entities;

public enum MediaProvider { YouTube, Spotify, Netflix, DisneyPlus, Max, SoundCloud, Twitch, CustomUrl, Vimeo, PrimeVideo }

public class Room
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public string Name { get; set; } = "";
    public string JoinCode { get; set; } = "";
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    public ICollection<RoomMember> Members { get; set; } = new List<RoomMember>();
    public ICollection<QueueItem> Queue { get; set; } = new List<QueueItem>();
}

public class RoomMember
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid RoomId { get; set; }
    public Room Room { get; set; } = null!;
    public string DisplayName { get; set; } = "";
    public DateTime JoinedAt { get; set; } = DateTime.UtcNow;
}

public class MediaItem
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public MediaProvider Provider { get; set; }
    public string Url { get; set; } = "";
    public string Title { get; set; } = "";
    public string? Author { get; set; }
    public string? ThumbnailUrl { get; set; }
    public TimeSpan? Duration { get; set; }
}

public class QueueItem
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid RoomId { get; set; }
    public Room Room { get; set; } = null!;
    public Guid MediaItemId { get; set; }
    public MediaItem MediaItem { get; set; } = null!;
    public int Position { get; set; }
    public string AddedBy { get; set; } = "";
    public DateTime AddedAt { get; set; } = DateTime.UtcNow;
    public bool Played { get; set; }
}
