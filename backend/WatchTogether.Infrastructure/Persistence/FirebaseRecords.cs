using WatchTogether.Application.Contracts;
using System.Text.Json.Serialization;

namespace WatchTogether.Infrastructure.Persistence;

public sealed record FirebaseAccountRecord(
    Guid Id,
    string Email,
    string NormalizedEmail,
    string DisplayName,
    string PasswordHash,
    long CreatedAt,
    string FriendCode = "",
    bool IsGuest = false,
    string? SessionVersion = null,
    string? RecoveryCodeHash = null,
    long RecoveryCodeExpiresAt = 0,
    string? AvatarId = null,
    string? About = null,
    bool TemporaryAvatar = false,
    bool IsBot = false,
    Dictionary<string, bool>? SeenUpdateNotesVersions = null,
    Guid? ReferredByAccountId = null,
    long UsernameChangeAvailableAt = 0,
    bool UsernameWasInappropriate = false,
    string? GoogleSubject = null);

public sealed record FirebaseSessionRecord(Guid AccountId, long ExpiresAt, string? SessionVersion = null,
    string? DeviceHash = null);
public sealed record FirebaseFriendRequestRecord(Guid FromAccountId, string FromDisplayName, long CreatedAt);
public sealed record FirebaseRoomInviteRecord(
    Guid RoomId,
    string RoomName,
    string JoinCode,
    string InvitedBy,
    long CreatedAt,
    bool RequiresAcceptance = false);
public sealed record FirebaseRoomPermission(Guid AccountId, bool CanInvite, bool CanKick);
public sealed record FirebasePairRoomExtension(
    Guid Id, Guid AccountId, Guid RoomId, int Hours, int Price, long CreatedAt, int ExpectedPrice = -1);
public sealed record FirebasePairRoomExtensionResult(
    Guid AccountId, int Hours, int Price, long ExpiresAt, int ExpectedPrice = -1);
public sealed record FirebaseModerationReportRecord(
    Guid Id,
    Guid ReporterAccountId,
    string ReporterDisplayName,
    Guid TargetAccountId,
    string TargetDisplayName,
    Guid? RoomId,
    string Reason,
    long CreatedAt,
    string Status,
    Guid? ReviewedBy = null,
    long? ReviewedAt = null,
    bool ReporterWithdrawn = false,
    long? CommunityRestrictedAt = null,
    long? CommunityRestrictedUntil = null,
    int RoomMemberCountAtRestriction = 0,
    int RoomReportCountAtRestriction = 0);
public sealed record FirebaseModerationBanRecord(
    Guid Id,
    Guid AccountId,
    Guid CreatedBy,
    string Reason,
    long CreatedAt,
    long ExpiresAt);
public sealed record FirebaseBanModeratorRecord(Guid AccountId, Guid GrantedBy, long CreatedAt);

public sealed class FirebaseRoomRecord
{
    public bool IsAdminControlRoom { get; set; }
    public Guid Id { get; set; }
    public string Name { get; set; } = "";
    public string JoinCode { get; set; } = "";
    public Guid? OwnerAccountId { get; set; }
    public bool IsPublic { get; set; }
    public RoomCardKind? CardKind { get; set; }
    public long? CardRoomExpiresAt { get; set; }
    public bool CardExpiryProcessed { get; set; }
    public long? DailyOwnerReturnUntil { get; set; }
    public bool DailyOwnerPresent { get; set; }
    public FirebaseCardTimeExtensionOperation? PendingCardTimeExtension { get; set; }
    public Dictionary<string, FirebaseCardTimeExtensionResult> CardTimeExtensions { get; set; } = new();
    public string? Category { get; set; }
    public bool IsOneToOne { get; set; }
    public long? PairRoomExpiresAt { get; set; }
    public FirebasePairRoomExtension? PendingPairRoomExtension { get; set; }
    public Dictionary<string, FirebasePairRoomExtensionResult> PairRoomExtensions { get; set; } = new();
    public string? RoomIcon { get; set; }
    public bool IsPairVisible { get; set; }
    public bool AdminBackgroundEnabled { get; set; }
    public bool IsClosed { get; set; }
    public bool IsLocked { get; set; }
    public bool ClosedByAdmin { get; set; }
    public int MicrophoneSeats { get; set; } = 10;
    public bool SeatsRequired { get; set; } = true;
    public bool YouTubeEnabled { get; set; }
    public string? ActiveGame { get; set; }
    public List<string> TestGameIds { get; set; } = [];
    public string? ThemeId { get; set; }
    public Dictionary<string, bool> PurchasedActivities { get; set; } = new();
    public bool PrivateAccessOnly { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    public List<Guid> InvitedAccountIds { get; set; } = [];
    public List<Guid> AcceptedAccountIds { get; set; } = [];
    public List<Guid> MemberAccountIds { get; set; } = [];
    public List<Guid> KickedAccountIds { get; set; } = [];
    public Dictionary<string, Guid> DailyRoomKickActors { get; set; } = new();
    public List<Guid> TabooBlockedAccountIds { get; set; } = [];
    public List<Guid> MutedAccountIds { get; set; } = [];
    public List<Guid> CameraAllowedAccountIds { get; set; } = [];
    public List<FirebaseRoomPermission> Permissions { get; set; } = [];
    public List<RoomMemberDto> Members { get; set; } = [];
    public List<QueueItemDto> Queue { get; set; } = [];

    public bool IsAcceptedPairParticipant(Guid accountId) =>
        !IsClosed && !IsPublic && IsOneToOne && OwnerAccountId is not null &&
        !KickedAccountIds.Contains(accountId) &&
        (OwnerAccountId == accountId ||
         InvitedAccountIds.Contains(accountId) && AcceptedAccountIds.Contains(accountId));
}

public sealed class FirebaseRoomChatRecord
{
    public List<FirebaseRoomChatMessageRecord> Messages { get; set; } = [];
}

public sealed record FirebaseRoomChatMessageRecord(
    string Id,
    string ConnectionId,
    string DisplayName,
    string Text,
    long SentAt,
    bool System = false,
    string? AvatarId = null,
    string? ReplyToMessageId = null,
    string? ReplyToDisplayName = null,
    string? ReplyToText = null,
    bool IsDeleted = false,
    Dictionary<string, string>? Reactions = null,
    Guid? AccountId = null);

public sealed class FirebasePlaylistRecord
{
    public Guid Id { get; set; }
    public string Name { get; set; } = "";
    public string CreatedBy { get; set; } = "";
    public List<PlaylistTrackDto> Tracks { get; set; } = [];
    public long CreatedAt { get; set; }
    public long UpdatedAt { get; set; }
}

public sealed class FirebaseDirectConversationRecord
{
    public List<DirectMessageDto> Messages { get; set; } = [];
    public bool SocialAccessActive { get; set; }
    public long? SocialAccessExpiresAt { get; set; }
    public int SocialAccessPrice { get; set; }
    public int? SocialAccessDurationMinutes { get; set; }
    public Guid? PendingSocialOperationId { get; set; }
    public Guid? PendingSocialAccountId { get; set; }
    public Dictionary<string, bool> SocialMessageOperations { get; set; } = new();
    public Dictionary<string, Guid> AutomatedReplies { get; set; } = new();
}

public sealed class FirebaseGroupMessageRecord
{
    public Guid Id { get; set; }
    public Guid OwnerAccountId { get; set; }
    public string Name { get; set; } = "";
    public long CreatedAt { get; set; }
    public Dictionary<string, long> Members { get; set; } = new();
    public List<FirebaseGroupMessageItem> Messages { get; set; } = [];
    public bool SocialAccessActive { get; set; }
    public long? SocialAccessExpiresAt { get; set; }
    public int SocialAccessPrice { get; set; }
    public int? SocialAccessDurationMinutes { get; set; }
    public FirebasePendingGroupMessage? PendingMessage { get; set; }
    public Dictionary<string, bool> MessageOperations { get; set; } = new();
    public Dictionary<string, long> ReadAt { get; set; } = new();
}

public sealed record FirebaseGroupMessageItem(
    Guid Id, Guid FromAccountId, string FromDisplayName, string Text, long CreatedAt,
    Dictionary<string, string>? Reactions = null);
public sealed record FirebasePendingGroupMessage(
    Guid Id, Guid FromAccountId, string FromDisplayName, string Text, long CreatedAt,
    int Price, int? DurationMinutes, bool AllowNewSession);

public sealed class FirebaseDailyRoomUsageRecord
{
    public int PublicRoomJoins { get; set; }
    public int TimeExtensions { get; set; }
    public int FriendRequests { get; set; }
    public int ExtraVoiceJoins { get; set; }
    public int ExtraTimeExtensions { get; set; }
    public int ExtraFriendRequests { get; set; }
}

public sealed record FirebaseCardTimeExtensionOperation(
    Guid Id, Guid PayerAccountId, Guid OwnerAccountId, int Price, int? ExpectedPrice, string Day,
    bool Refunding = false, bool UseDailyAllowance = true, string? TaskPeriod = null);
public sealed record FirebaseCardTimeExtensionResult(
    Guid PayerAccountId, long ExpiresAt, int UsageCount, bool Refunded, Guid OwnerAccountId = default);
public sealed record FirebaseCardTimeExtensionPayment(
    Guid RoomId, string Day, int Amount, int UsageCount, bool Refunded,
    Guid OwnerAccountId = default, bool UseDailyAllowance = true, string? TaskPeriod = null);

public sealed record FirebaseBulkRightsReceipt(string Day, int VoiceJoins, int TimeExtensions, int FriendRequests, int Gold);

public sealed record FirebaseDailyTaskRoomSession(long StartedAt, long EndedAt);
public sealed record FirebaseDailyTaskEvent(string Type, string Id, long OccurredAt, int Amount = 1,
    Guid? PersonId = null, Guid? CallId = null, long? StartedAt = null, Guid? RoomSessionId = null);
public sealed record FirebaseMatchPayment(
    int Price,
    int ApprovedMaximum,
    int Amount,
    string? TaskPeriod,
    bool Refunded,
    long ReservedAt = 0,
    bool Captured = false,
    bool RefundRequested = false);

public sealed record FirebaseMatchPaymentBatch(Guid[] AccountIds, long CreatedAt, string Status);

public sealed class FirebaseDailyTaskProgress
{
    public int Completed { get; set; }
    public int Current { get; set; }
    [JsonConverter(typeof(FirebaseTaskMapConverter<int>))]
    public Dictionary<string, int> TaskCurrents { get; set; } = new();
    [JsonConverter(typeof(FirebaseTaskMapConverter<int>))]
    public Dictionary<string, int> TaskRemaindersMilliseconds { get; set; } = new();
    public Dictionary<string, FirebaseDailyTaskRoomSession> TaskRoomSessions { get; set; } = new();
    [JsonConverter(typeof(FirebaseTaskMapConverter<long>))]
    public Dictionary<string, long> TaskRoomSessionMilliseconds { get; set; } = new();
    [JsonConverter(typeof(FirebaseTaskMapConverter<bool>))]
    public Dictionary<string, bool> TaskCompleted { get; set; } = new();
    [JsonConverter(typeof(FirebaseTaskMapConverter<bool>))]
    public Dictionary<string, bool> TaskRewardClaimed { get; set; } = new();
    public Dictionary<string, bool> TaskCountedEvents { get; set; } = new();
    public Dictionary<string, bool> TaskCountedPeople { get; set; } = new();
    public Dictionary<string, int> TaskCallSeconds { get; set; } = new();
    public int RemainderMilliseconds { get; set; }
    public long ActiveSince { get; set; }
    public Dictionary<string, bool> CountedPeople { get; set; } = new();
    public Dictionary<string, bool> CountedEvents { get; set; } = new();
    public Dictionary<string, int> CallSeconds { get; set; } = new();
    public Dictionary<string, FirebaseDailyTaskRoomSession> RoomSessions { get; set; } = new();
    public long RoomSessionMilliseconds { get; set; }
    public int VoiceJoins { get; set; }
    public int TimeExtensions { get; set; }
    public int FriendRequests { get; set; }
    public int PairMatchRights { get; set; }
    public int Gold { get; set; }
    public Dictionary<string, int> PairMatchUses { get; set; } = new();
}

public sealed class FirebaseWalletRecord
{
    public int Balance { get; set; }
    public Dictionary<string, FirebaseWalletTransactionRecord> Transactions { get; set; } = new();
    public Dictionary<string, FirebaseDailyRoomUsageRecord> DailyUsage { get; set; } = new();
    public Dictionary<string, long> OwnedAvatars { get; set; } = new();
    public Dictionary<string, FirebaseSocialPaymentRecord> SocialPayments { get; set; } = new();
    public Dictionary<string, FirebaseFriendRequestAllowance> FriendRequestAllowances { get; set; } = new();
    public Dictionary<string, FirebaseCardTimeExtensionPayment> CardTimeExtensionPayments { get; set; } = new();
    public Dictionary<string, FirebaseBulkRightsReceipt> BulkRightsReceipts { get; set; } = new();
    public Dictionary<string, FirebaseDailyTaskProgress> DailyTasks { get; set; } = new();
    public Dictionary<string, FirebaseDailyTaskEvent> DailyTaskEvents { get; set; } = new();
    public Dictionary<string, Guid> GiftRecipientAccounts { get; set; } = new();
    public Dictionary<string, FirebaseMatchPayment> MatchPayments { get; set; } = new();
    public string? DailyTasksSeenPeriod { get; set; }
    public string? DailyGamesSeenPeriod { get; set; }
    public int DailyGamesSeenRevision { get; set; }
}

public sealed record FirebaseWalletTransactionRecord(string Type, int Amount, string Description, long CreatedAt)
{
    public string? GiftRecipientName { get; init; }
}
public sealed record FirebaseSocialPaymentRecord(string Feature, Guid TargetId, int Amount, string State, long CreatedAt);
public sealed record FirebaseFriendRequestAllowance(Guid TargetId, string Day, bool Refunded, string? TaskPeriod = null);
