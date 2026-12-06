using WatchTogether.Application.Contracts;

namespace WatchTogether.Infrastructure.Persistence;

public sealed record FirebaseAccountRecord(
    Guid Id,
    string Email,
    string NormalizedEmail,
    string DisplayName,
    string PasswordHash,
    long CreatedAt);

public sealed record FirebaseSessionRecord(Guid AccountId, long ExpiresAt);

public sealed class FirebaseRoomRecord
{
    public Guid Id { get; set; }
    public string Name { get; set; } = "";
    public string JoinCode { get; set; } = "";
    public Guid? OwnerAccountId { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    public List<RoomMemberDto> Members { get; set; } = [];
    public List<QueueItemDto> Queue { get; set; } = [];
}
