using System.Globalization;
using Microsoft.Extensions.Logging;
using WatchTogether.Api.Moderation;
using WatchTogether.Infrastructure.Persistence;

namespace WatchTogether.Api.Realtime;

public sealed record AdminDailyLoginNotification(Guid AccountId, string DisplayName, long Timestamp);
public sealed record AdminDailyLoginNotificationPage(string Window, int UnreadCount, AdminDailyLoginNotification[] Notifications);
public sealed record AdminNewMemberNotificationPage(int UnreadCount, AdminDailyLoginNotification[] Notifications);

public sealed class AdminDailyLoginNotifications(
    FirebaseRealtimeDatabase database,
    ModerationService moderation,
    WebPushQueue push,
    ILogger<AdminDailyLoginNotifications> logger,
    TimeProvider? clock = null)
{
    private static readonly TimeSpan TurkeyOffset = TimeSpan.FromHours(3);
    private DateTimeOffset UtcNow => (clock ?? TimeProvider.System).GetUtcNow();

    public async Task RecordFirstLoginAsync(Guid accountId, string displayName, CancellationToken cancellationToken)
    {
        try
        {
            await RecordFirstLoginCoreAsync(accountId, displayName, cancellationToken);
        }
        catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested)
        {
            throw;
        }
        catch (Exception exception)
        {
            logger.LogError(exception, "Could not record the first-login notification for account {AccountId}.", accountId);
        }
    }

    public async Task RecordNewMemberAsync(Guid accountId, string displayName, CancellationToken cancellationToken)
    {
        try
        {
            var notification = new AdminDailyLoginNotification(accountId, displayName, UtcNow.ToUnixTimeMilliseconds());
            if (!await database.TryCreateAsync($"adminNewMemberNotifications/{accountId:N}",
                    notification, cancellationToken)) return;
            var adminId = await FindPrimaryAdminIdAsync(cancellationToken);
            if (adminId is null)
            {
                logger.LogWarning("A new-member alert was recorded, but no configured Asıl Admin account named Admin was found.");
                return;
            }
            if (adminId != accountId)
                push.Enqueue(adminId.Value, new WebPushNotification("Yeni üye",
                    $"{displayName} Togetherly'ye katıldı.",
                    $"new-member:{accountId:N}", "/admin?section=members"));
        }
        catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested)
        {
            throw;
        }
        catch (Exception exception)
        {
            logger.LogError(exception, "Could not record the new-member notification for account {AccountId}.", accountId);
        }
    }

    public async Task<AdminNewMemberNotificationPage> GetUnseenNewMembersAsync(CancellationToken cancellationToken)
    {
        var notifications = await database.GetAsync<Dictionary<string, AdminDailyLoginNotification>>(
            "adminNewMemberNotifications", cancellationToken);
        var entries = notifications?.Values.OrderByDescending(item => item.Timestamp).ToArray() ?? [];
        return new AdminNewMemberNotificationPage(entries.Length, entries);
    }

    public async Task MarkNewMembersSeenAsync(IEnumerable<Guid> accountIds, CancellationToken cancellationToken)
    {
        foreach (var accountId in accountIds.Distinct())
            await database.DeleteAsync($"adminNewMemberNotifications/{accountId:N}", cancellationToken);
    }

    private async Task RecordFirstLoginCoreAsync(Guid accountId, string displayName, CancellationToken cancellationToken)
    {
        var now = UtcNow;
        var window = WindowKey(now);
        var notification = new AdminDailyLoginNotification(accountId, displayName, now.ToUnixTimeMilliseconds());
        if (!await database.TryCreateAsync($"adminDailyLoginNotifications/{window}/{accountId:N}",
                notification, cancellationToken))
            return;

        var adminId = await FindPrimaryAdminIdAsync(cancellationToken);
        if (adminId is null)
        {
            logger.LogWarning("A daily first-login alert was recorded, but no configured Asıl Admin account named Admin was found.");
            return;
        }
        if (adminId == accountId) return;
        push.Enqueue(adminId.Value, new WebPushNotification("Günün ilk girişi",
            $"{displayName} bugün ilk kez giriş yaptı.",
            $"daily-first-login:{window}:{accountId:N}", "/admin?section=members"));
    }

    public async Task<bool> IsPrimaryAdminAsync(Guid accountId, CancellationToken cancellationToken)
    {
        var account = await database.GetAsync<FirebaseAccountRecord>($"accounts/{accountId:N}", cancellationToken);
        return account is { IsGuest: false, IsBot: false } &&
            string.Equals(account.DisplayName, "Admin", StringComparison.OrdinalIgnoreCase) &&
            moderation.IsAdmin(accountId);
    }

    public async Task<AdminDailyLoginNotificationPage> GetCurrentAsync(Guid adminId, CancellationToken cancellationToken)
    {
        var window = GetCurrentWindow();
        var notificationsTask = database.GetAsync<Dictionary<string, AdminDailyLoginNotification>>(
            $"adminDailyLoginNotifications/{window}", cancellationToken);
        var seenTask = database.GetAsync<long?>($"adminDailyLoginNotificationsSeen/{adminId:N}/{window}", cancellationToken);
        await Task.WhenAll(notificationsTask, seenTask);
        var notifications = notificationsTask.Result?.Values
            .OrderByDescending(item => item.Timestamp).ToArray() ?? [];
        var seenAt = seenTask.Result ?? 0;
        return new AdminDailyLoginNotificationPage(window, notifications.Count(item => item.Timestamp > seenAt), notifications);
    }

    public Task MarkCurrentSeenAsync(Guid adminId, CancellationToken cancellationToken)
    {
        var window = GetCurrentWindow();
        return database.PatchRootAsync(new Dictionary<string, object?>
        {
            [$"adminDailyLoginNotificationsSeen/{adminId:N}/{window}"] = UtcNow.ToUnixTimeMilliseconds()
        }, cancellationToken);
    }

    private string GetCurrentWindow()
    {
        return WindowKey(UtcNow);
    }

    public static string WindowKey(DateTimeOffset utcNow)
    {
        var localNow = utcNow.ToOffset(TurkeyOffset);
        var start = localNow.TimeOfDay >= TimeSpan.FromHours(12)
            ? localNow.Date.AddHours(12)
            : localNow.Date.AddDays(-1).AddHours(12);
        return start.ToString("yyyyMMddHH", CultureInfo.InvariantCulture);
    }

    private async Task<Guid?> FindPrimaryAdminIdAsync(CancellationToken cancellationToken)
    {
        var accounts = await database.GetAsync<Dictionary<string, FirebaseAccountRecord>>("accounts", cancellationToken);
        return accounts?.Values
            .Where(account => !account.IsGuest && !account.IsBot &&
                string.Equals(account.DisplayName, "Admin", StringComparison.OrdinalIgnoreCase) &&
                moderation.IsAdmin(account.Id))
            .Select(account => (Guid?)account.Id)
            .FirstOrDefault();
    }
}
