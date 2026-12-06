namespace WatchTogether.Domain.Entities;

public enum MediaProvider { YouTube, Spotify, Netflix, DisneyPlus, Max, SoundCloud, Twitch, CustomUrl, Vimeo, PrimeVideo }

public class Room
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public string Name { get; set; } = "";
    public string JoinCode { get; set; } = "";
    public bool IsPublic { get; set; }
    public string? Category { get; set; }
    public Guid? OwnerAccountId { get; set; }
    public Account? OwnerAccount { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    public ICollection<RoomMember> Members { get; set; } = new List<RoomMember>();
    public ICollection<QueueItem> Queue { get; set; } = new List<QueueItem>();
}

public class Account
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public string Email { get; set; } = "";
    public string NormalizedEmail { get; set; } = "";
    public string DisplayName { get; set; } = "";
    public string FriendCode { get; set; } = "";
    public string PasswordHash { get; set; } = "";
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    public ICollection<AccountSession> Sessions { get; set; } = new List<AccountSession>();
    public ICollection<Room> Rooms { get; set; } = new List<Room>();
}

public class AccountSession
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid AccountId { get; set; }
    public Account Account { get; set; } = null!;
    public string TokenHash { get; set; } = "";
    public DateTime ExpiresAt { get; set; }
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
