namespace WatchTogether.Infrastructure.Persistence;

public sealed record FirebaseDelegatedAdminRecord(Guid AccountId, Guid AssignedBy, long CreatedAt, string[] Menus);
