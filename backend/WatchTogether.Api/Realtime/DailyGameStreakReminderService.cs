using WatchTogether.Infrastructure.Persistence;

namespace WatchTogether.Api.Realtime;

public sealed class DailyGameStreakReminderService(
    IServiceScopeFactory scopes,
    WebPushQueue push,
    ILogger<DailyGameStreakReminderService> logger) : BackgroundService
{
    private static readonly TimeZoneInfo Turkey = TimeZoneInfo.FindSystemTimeZoneById(
        OperatingSystem.IsWindows() ? "Turkey Standard Time" : "Europe/Istanbul");

    public static bool IsReminderWindow(DateTimeOffset now) =>
        TimeZoneInfo.ConvertTime(now, Turkey).Hour == 11;

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                var now = DateTimeOffset.UtcNow;
                if (IsReminderWindow(now))
                    await SendRemindersAsync(now, stoppingToken);
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested) { break; }
            catch (Exception exception)
            {
                logger.LogError(exception, "Günlük oyun seri hatırlatmaları gönderilemedi; yeniden denenecek.");
            }
            await Task.Delay(TimeSpan.FromMinutes(1), stoppingToken);
        }
    }

    private async Task SendRemindersAsync(DateTimeOffset now, CancellationToken cancellationToken)
    {
        using var scope = scopes.CreateScope();
        var database = scope.ServiceProvider.GetRequiredService<FirebaseRealtimeDatabase>();
        var games = scope.ServiceProvider.GetRequiredService<DailyGameService>();
        var period = DailyGameService.PeriodKey(now);
        var recipients = await games.GetStreakReminderRecipientsAsync(now, cancellationToken);
        foreach (var accountId in recipients)
        {
            var receiptPath = $"dailyGameStreakReminderReceipts/{period}/{accountId:N}";
            if (!await database.TryCreateAsync(receiptPath, now.ToUnixTimeMilliseconds(), cancellationToken))
                continue;
            if (push.TryEnqueue(accountId, new WebPushNotification(
                    "Serin devam et!",
                    "Serini bozmamak için bugünün günlük oyunlarını tamamlamayı unutma.",
                    $"daily-game-streak-{period}")))
                continue;
            await database.DeleteAsync(receiptPath, cancellationToken);
        }
    }
}
