using WatchTogether.Infrastructure.Persistence;

namespace WatchTogether.Api.Moderation;

public sealed class ModerationService(FirebaseRealtimeDatabase db, IConfiguration configuration)
{
    private readonly HashSet<Guid> _adminAccountIds = ParseAdminAccountIds(
        configuration.GetSection("Moderation:AdminAccountIds").Get<string[]>() ?? []);

    public bool IsAdmin(Guid accountId) => accountId != Guid.Empty && _adminAccountIds.Contains(accountId);

    public async Task<bool> IsModeratorAsync(Guid accountId, CancellationToken cancellationToken = default) =>
        await db.GetAsync<FirebaseBanModeratorRecord>($"moderation/moderators/{accountId:N}", cancellationToken) is not null;

    public async Task<bool> CanBanAsync(Guid accountId, CancellationToken cancellationToken = default) =>
        IsAdmin(accountId) || await IsModeratorAsync(accountId, cancellationToken);

    public async Task<int> MaximumBanMinutesAsync(Guid accountId, CancellationToken cancellationToken = default)
    {
        if (IsAdmin(accountId)) return 24 * 60;
        return await IsModeratorAsync(accountId, cancellationToken) ? 60 : 0;
    }

    public async Task<bool> IsBannedAsync(Guid accountId, CancellationToken cancellationToken = default)
    {
        var ban = await db.GetAsync<FirebaseModerationBanRecord>($"moderation/bans/{accountId:N}", cancellationToken);
        return ban is not null && ban.ExpiresAt > DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
    }

    public static string NormalizeEmail(string email) => email.Trim().ToUpperInvariant();

    private static HashSet<Guid> ParseAdminAccountIds(IEnumerable<string> values)
    {
        var accountIds = new HashSet<Guid>();
        foreach (var value in values)
        {
            if (!Guid.TryParse(value, out var accountId) || accountId == Guid.Empty)
                throw new InvalidOperationException("Moderation:AdminAccountIds must contain valid account IDs.");
            accountIds.Add(accountId);
        }
        return accountIds;
    }
}
