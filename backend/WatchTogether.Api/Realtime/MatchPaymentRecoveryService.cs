namespace WatchTogether.Api.Realtime;

public sealed class MatchPaymentRecoveryService(
    IServiceScopeFactory scopes,
    ILogger<MatchPaymentRecoveryService> logger) : BackgroundService
{
    private string? _cursor;
    private long _nextScan;

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        while (!stoppingToken.IsCancellationRequested)
        {
            var now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
            if (now >= _nextScan)
            {
                try
                {
                    using var scope = scopes.CreateScope();
                    var wallet = scope.ServiceProvider.GetRequiredService<GoldWalletService>();
                    _cursor = await wallet.RecoverPendingMatchPaymentsAsync(
                        _cursor,
                        now - 30_000,
                        stoppingToken);
                    _nextScan = now + (_cursor is null ? 60_000 : 1_000);
                }
                catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested) { return; }
                catch (Exception exception)
                {
                    logger.LogError(exception, "Bekleyen 101 Okey ödeme kayıtları kurtarılamadı; yeniden denenecek.");
                    _nextScan = now + 10_000;
                }
            }
            await Task.Delay(TimeSpan.FromSeconds(1), stoppingToken);
        }
    }
}
