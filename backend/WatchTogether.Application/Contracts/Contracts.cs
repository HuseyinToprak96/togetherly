namespace WatchTogether.Application.Contracts;

public enum RoomCardKind { Daily, Unlimited }

public record CreateRoomRequest(
    string? Name,
    string HostName,
    Guid? OwnerAccountId = null,
    bool IsPublic = false,
    bool IsOneToOne = false,
    Guid? InvitedFriendAccountId = null,
    int? PublicSeatCount = null,
    bool? PublicSeatsRequired = null,
    string? ActiveGame = null,
    bool PublicYouTubeEnabled = false,
    Guid? OperationId = null,
    int? ExpectedPrice = null,
    string? PublicCategory = null,
    string? RoomIcon = null,
    string? RoomCardDay = null,
    string? PairDurationOption = null,
    int? PairDurationHours = null);
public record JoinRoomRequest(string DisplayName);
public record AddQueueItemRequest(string Url, string? Title, string? Provider, string AddedBy);
public record RoomDto(
    Guid Id,
    string Name,
    string JoinCode,
    IEnumerable<RoomMemberDto> Members,
    IEnumerable<QueueItemDto> Queue,
    bool IsPublic = false,
    string? Category = null,
    Guid? OwnerAccountId = null,
    bool CanInvite = false,
    bool CanKick = false,
    bool CanUseYouTube = true,
    bool IsOneToOne = false,
    int MicrophoneSeats = 10,
    bool SeatsRequired = true,
    string? ActiveGame = null,
    bool CanUseCamera = false,
    bool IsLocked = false,
    bool IsMuted = false,
    string? ThemeId = null,
    bool IsPairVisible = false,
    bool AdminBackgroundEnabled = false,
    bool IsAdminControlRoom = false,
    RoomCardKind? CardKind = null,
    long? CardRoomExpiresAt = null,
    long? DailyOwnerReturnUntil = null,
    bool DailyOwnerPresent = false,
    string[]? TestGameIds = null,
    DateTime? CreatedAt = null,
    long? PairRoomExpiresAt = null);
public record RoomSummaryDto(
    Guid Id,
    string Name,
    string JoinCode,
    DateTime CreatedAt,
    bool IsPublic = false,
    string? Category = null,
    int MemberCount = 0,
    bool IsOneToOne = false,
    bool IsOwner = false,
    int VoiceCount = 0,
    int ListenerCount = 0,
    IReadOnlyList<RoomVoiceMemberDto>? VoiceMembers = null,
    string? OwnerDisplayName = null,
    string? OwnerAvatarId = null,
    IReadOnlyList<RoomCardMemberDto>? Participants = null,
    bool IsLocked = false,
    string? Activity = null,
    int? VoiceCapacity = null,
    long? OwnerExpiresAt = null,
    string? ThemeId = null,
    string? CurrentTrackTitle = null,
    string? RoomIcon = null,
    bool IsPairVisible = false,
    bool CanEnter = true,
    bool AdminBackgroundEnabled = false,
    RoomCardKind? CardKind = null,
    long? CardRoomExpiresAt = null,
    int CameraCount = 0,
    long? PairRoomExpiresAt = null,
    bool IsFeaturedPublicRoom = false);
public record RoomVoiceMemberDto(string DisplayName, string? AvatarId);
public record RoomCardMemberDto(string DisplayName, string? AvatarId, bool IsOwner, bool IsInRoom = false);
public record RoomVoicePreviewDto(int VoiceCount, int ListenerCount, IReadOnlyList<RoomVoiceMemberDto> VoiceMembers,
    string? Activity = null, long? OwnerExpiresAt = null, string? CurrentTrackTitle = null, int CameraCount = 0);
public record RoomMemberDto(Guid Id, string DisplayName);
public record QueueItemDto(Guid Id, string Url, string Title, string? Author, string? ThumbnailUrl, string Provider, int Position, string AddedBy, bool Played, Guid? AddedByAccountId = null, Guid? PlaylistId = null, Guid? PlaylistTrackId = null);
public record PlaylistTrackDto(Guid Id, string Url, string Title, string? Author, string Provider, string AddedBy, long AddedAt);
public record PlaylistDto(Guid Id, string Name, bool IsRoomPlaylist, string CreatedBy, IReadOnlyList<PlaylistTrackDto> Tracks, long CreatedAt, long UpdatedAt);
public record CreatePlaylistRequest(string Name);
public record AddPlaylistTrackRequest(string Url, string? Title, string? Author, string? Provider);
public record RegisterRequest(
    string? Email,
    string Password,
    string DisplayName,
    bool IsAdultConfirmed = false,
    string? ConfirmPassword = null,
    string? ReferralCode = null);
public record ChangeUsernameRequest(string DisplayName);
public record ChangeAvatarRequest(string? AvatarId);
public record ChangeAboutRequest(string? About);
public record LoginRequest(string Email, string Password);
public record GoogleLoginRequest(string Credential);
public record GoogleLinkRequest(string Credential);
public record GoogleRegisterRequest(
    string Credential,
    string DisplayName,
    bool IsAdultConfirmed,
    string? ReferralCode = null);
public record GoogleAuthConfigDto(string ClientId);
public record RecoverAccountRequest(string Code, string Password);
public record UpdateNotesSeenRequest(string Version);
public record UpdateNotesStatusDto(bool Seen);
public record AccountDto(
    Guid Id,
    string Email,
    string DisplayName,
    string FriendCode = "",
    bool IsGuest = false,
    bool UsernameUnique = true,
    int GoldBalance = 0,
    string? AvatarId = null,
    string? About = null);
public record AuthResponse(string Token, AccountDto Account);
public record FriendDto(Guid Id, string DisplayName, string FriendCode, string? AvatarId = null, bool IsOnline = false, bool CanPoke = true);
public record FriendMissedCall(Guid Id, Guid FromAccountId, string FromDisplayName, long CreatedAt);
public record FriendCallHistory(Guid Id, Guid FriendId, string FriendName, long CreatedAt);
public record RoomArrivalNotification(Guid Id, Guid RoomId, string RoomName, string JoinCode, string ParticipantName, long CreatedAt);
public record FriendRoomOpenedNotification(Guid RoomId, Guid OwnerAccountId, string OwnerDisplayName, string RoomName, string JoinCode, long CreatedAt);
public record FriendRequestDto(Guid AccountId, string DisplayName, DateTime CreatedAt, string? AvatarId = null);
public record FriendRequestBlockDto(Guid AccountId, string DisplayName, string? AvatarId);
public record FriendsOverviewDto(IEnumerable<FriendDto> Friends, IEnumerable<FriendRequestDto> IncomingRequests, IEnumerable<FriendRequestDto> OutgoingRequests);
public record AddFriendRequest(Guid? RoomId = null, Guid? TargetAccountId = null, Guid? OperationId = null, int? ExpectedPrice = null, Guid? GroupId = null);
public record RoomInviteDto(
    Guid RoomId,
    string RoomName,
    string JoinCode,
    string InvitedBy,
    DateTime CreatedAt,
    bool RequiresAcceptance = false,
    RoomVoicePreviewDto? VoicePreview = null);
public record DirectMessageDto(
    Guid Id, Guid FromAccountId, Guid ToAccountId, string FromDisplayName, string Text, long CreatedAt, long? SeenAt = null,
    Guid? ReplyToMessageId = null, string? ReplyToDisplayName = null, string? ReplyToText = null, bool IsDeleted = false,
    Dictionary<string, string>? Reactions = null, string? Type = null);
public record SendDirectMessageRequest(string Text, Guid? OperationId = null, int? ExpectedPrice = null,
    int? ExpectedDurationMinutes = null, bool ConfirmStart = false, Guid? ReplyToMessageId = null);
public record InviteFriendRequest(Guid AccountId);
public record SetRoomPermissionsRequest(Guid AccountId, bool CanInvite, bool CanKick);
public record RoomBlockedAccountDto(Guid AccountId, string DisplayName, string? AvatarId);
public record SetRoomCameraPermissionRequest(Guid AccountId, bool Allowed);
public record RenameRoomRequest(string? Name);
public record SetPairVisibilityRequest(bool Visible);
public sealed class PublicRoomLimitException() : Exception("Aynı anda yalnızca bir herkese açık oda oluşturabilirsin.") { }

public interface IRoomService
{
    Task<RoomArrivalNotification> RecordRoomArrivalAsync(Guid accountId, RoomArrivalNotification notification);
    Task<RoomDto?> GetAsync(Guid id, Guid? accountId = null);
    Task<RoomDto?> GetByCodeAsync(string code, Guid? accountId = null);
    Task<RoomDto?> GetByCodeForPrimaryAdminAsync(string code, Guid adminAccountId);
    Task<RoomDto?> GetByCodeForAdminControlRoomAsync(string code, Guid adminAccountId);
    Task<RoomDto> GetAdminControlRoomAsync(Guid adminAccountId);
    Task<Guid?> GetOtherPrivateParticipantAsync(Guid roomId, Guid accountId);
    Task<RoomDto> CreateAsync(CreateRoomRequest request, RoomCardKind? cardKind = null);
    Task<long> BeginDailyOwnerReturnAsync(Guid roomId, Guid ownerAccountId, long until);
    Task<bool> CompleteDailyOwnerReturnAsync(Guid roomId, Guid ownerAccountId, long now);
    Task<bool> TransferDailyRoomOwnerAsync(Guid roomId, Guid? previousOwner, Guid? nextOwner, bool bypassGracePeriod = false);
    Task<IReadOnlyList<Guid>> GetExpiredCardRoomIdsAsync(long now);
    Task<bool> CloseExpiredCardRoomAsync(Guid roomId, long now);
    Task<IReadOnlyList<Guid>> GetExpiredPairRoomIdsAsync(long now);
    Task<bool> CloseExpiredPairRoomAsync(Guid roomId, long now);
    Task<bool> RenameAsync(Guid roomId, Guid accountId, string name);
    Task<RoomDto?> JoinAsync(string code, JoinRoomRequest request, Guid? accountId = null);
    Task<IReadOnlyList<RoomSummaryDto>> GetPublicRoomsAsync();
    Task<IReadOnlyList<RoomSummaryDto>> GetGroupRoomsAsync(Guid? accountId = null);
    Task<IReadOnlyList<RoomSummaryDto>> GetVisiblePairRoomsAsync();
    Task<IReadOnlyList<RoomSummaryDto>> GetOwnedRoomsAsync(Guid accountId);
    Task<bool> DeleteOwnedAsync(Guid accountId, Guid roomId);
    Task<bool> CloseOwnedPublicRoomAsync(Guid accountId, Guid roomId);
    Task<bool> CloseRoomAsAdminAsync(Guid roomId);
    Task<IReadOnlyList<RoomInviteDto>> GetInvitationsAsync(Guid accountId);
    Task<bool> InviteFriendAsync(Guid roomId, Guid inviterAccountId, Guid friendAccountId);
    Task<bool> AcceptInvitationAsync(Guid roomId, Guid accountId);
    Task<bool> DeclineInvitationAsync(Guid roomId, Guid accountId);
    Task<bool> SetPermissionsAsync(Guid roomId, Guid ownerAccountId, Guid memberAccountId, bool canInvite, bool canKick);
    Task<bool> SetYouTubeEnabledAsync(Guid roomId, Guid accountId, bool enabled);
    Task<bool> CanKickAsync(Guid roomId, Guid accountId);
    Task<bool> KickAccountAsync(Guid roomId, Guid actorAccountId, Guid targetAccountId);
    Task<IReadOnlyList<RoomBlockedAccountDto>> GetBlockedAccountsAsync(Guid roomId, Guid ownerAccountId);
    Task<bool> UnblockAccountAsync(Guid roomId, Guid ownerAccountId, Guid targetAccountId);
    Task<IReadOnlyList<Guid>> GetTabooBlockedAccountsAsync(Guid roomId);
    Task<bool> SetTabooBlockedAsync(Guid roomId, Guid ownerAccountId, Guid targetAccountId, bool blocked);
    Task<bool> SetPrivateRoomLockAsync(Guid roomId, Guid actorAccountId, bool locked);
    Task<bool> SetPairVisibilityAsync(Guid roomId, Guid ownerAccountId, bool visible);
    Task<bool> EnableAdminRoomBackgroundAsync(Guid roomId);
    Task<bool> DisableAdminRoomBackgroundAsync(Guid roomId);
    Task<bool> SetPrivateRoomMuteAsync(Guid roomId, Guid actorAccountId, Guid targetAccountId, bool muted);
    Task RevokeModeratorAsync(Guid roomId, Guid accountId);
    Task<bool> SetSeatCountAsync(Guid roomId, Guid actorAccountId, int count);
    Task<bool> SetCameraPermissionAsync(Guid roomId, Guid ownerAccountId, Guid targetAccountId, bool allowed);
    Task SetAdminPublicRoomClosedAsync(Guid roomId, bool expectedClosed, bool closed);
    Task RegisterMemberAsync(Guid roomId, Guid accountId);
    Task<IReadOnlyList<QueueItemDto>> GetQueueAsync(Guid roomId);
    Task<QueueItemDto?> AddQueueAsync(Guid roomId, AddQueueItemRequest request, Guid? addedByAccountId = null, Guid? playlistId = null, Guid? playlistTrackId = null);
    Task<bool> RemoveQueueAsync(Guid roomId, Guid itemId);
    Task MarkPlayedAsync(Guid roomId, Guid itemId);
    Task<IReadOnlyList<QueueItemDto>> RemovePlayedQueueItemsAsync(Guid roomId, Guid? currentItemId);
}
