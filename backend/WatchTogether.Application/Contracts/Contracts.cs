namespace WatchTogether.Application.Contracts;

public record CreateRoomRequest(string? Name, string HostName, Guid? OwnerAccountId = null);
public record JoinRoomRequest(string DisplayName);
public record AddQueueItemRequest(string Url, string? Title, string? Provider, string AddedBy);
public record RoomDto(Guid Id, string Name, string JoinCode, IEnumerable<RoomMemberDto> Members, IEnumerable<QueueItemDto> Queue);
public record RoomSummaryDto(Guid Id, string Name, string JoinCode, DateTime CreatedAt);
public record RoomMemberDto(Guid Id, string DisplayName);
public record QueueItemDto(Guid Id, string Url, string Title, string? Author, string? ThumbnailUrl, string Provider, int Position, string AddedBy, bool Played);
public record RegisterRequest(string Email, string Password, string DisplayName);
public record LoginRequest(string Email, string Password);
public record AccountDto(Guid Id, string Email, string DisplayName);
public record AuthResponse(string Token, AccountDto Account);

public interface IRoomService
{
    Task<RoomDto?> GetAsync(Guid id);
    Task<RoomDto?> GetByCodeAsync(string code);
    Task<RoomDto> CreateAsync(CreateRoomRequest request);
    Task<RoomDto?> JoinAsync(string code, JoinRoomRequest request);
    Task<IReadOnlyList<RoomSummaryDto>> GetOwnedRoomsAsync(Guid accountId);
    Task<bool> DeleteOwnedAsync(Guid accountId, Guid roomId);
    Task<IReadOnlyList<QueueItemDto>> GetQueueAsync(Guid roomId);
    Task<QueueItemDto?> AddQueueAsync(Guid roomId, AddQueueItemRequest request);
    Task<bool> RemoveQueueAsync(Guid roomId, Guid itemId);
    Task MarkPlayedAsync(Guid roomId, Guid itemId);
}
