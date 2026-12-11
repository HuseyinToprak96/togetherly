using WatchTogether.Infrastructure.Persistence;
using WatchTogether.Api.Hubs;

namespace WatchTogether.Api.Realtime;

public sealed class SocialOperationsLifecycleService(
    IServiceScopeFactory scopes,
    SocialFeatureSettings features,
    ILogger<SocialOperationsLifecycleService> logger) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                using var scope = scopes.CreateScope();
                var database = scope.ServiceProvider.GetRequiredService<FirebaseRealtimeDatabase>();
                var operations = scope.ServiceProvider.GetRequiredService<SocialOperations>();
                var pending = await database.GetAsync<Dictionary<string, Dictionary<string, SocialOperation>>>(
                    "socialOperations", stoppingToken);
                foreach (var operation in (pending?.Values.SelectMany(group => group.Values) ?? []))
                {
                    if (operation.CreatedAt > DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() - 10_000) continue;
                    await features.ChangeGate.WaitAsync(stoppingToken);
                    try
                    {
                        var current = await database.GetAsync<SocialOperation>(
                            $"socialOperations/{operation.AccountId:N}/{operation.Id:N}", stoppingToken);
                        if (current is not null) await operations.ExecuteAsync(current);
                    }
                    catch (Exception exception) when (exception is not OperationCanceledException || !stoppingToken.IsCancellationRequested)
                    {
                        logger.LogError(exception, "Could not finish social operation {OperationId}.", operation.Id);
                    }
                    finally { features.ChangeGate.Release(); }
                }
                var callPayments = await database.GetAsync<Dictionary<string, Dictionary<string, SocialCallPayment>>>(
                    "socialCallPayments", stoppingToken);
                foreach (var payment in (callPayments?.Values.SelectMany(group => group.Values) ?? []))
                {
                    if (payment.CreatedAt > DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() - 10_000) continue;
                    await features.ChangeGate.WaitAsync(stoppingToken);
                    try
                    {
                        var path = $"socialCallPayments/{payment.AccountId:N}/{payment.Id:N}";
                        var current = await database.GetAsync<SocialCallPayment>(path, stoppingToken);
                        if (current is null) continue;
                        var wallet = scope.ServiceProvider.GetRequiredService<GoldWalletService>();
                        var accountWallet = await database.GetAsync<FirebaseWalletRecord>($"wallets/{current.AccountId:N}", stoppingToken);
                        var recorded = accountWallet?.SocialPayments.GetValueOrDefault(current.Id.ToString("N"));
                        if (recorded is not null)
                        {
                            if (recorded.Feature != SocialFeatureSettings.Calls || recorded.TargetId != current.TargetId || recorded.Amount != current.Price)
                                throw new GoldTransactionConflictException("Arama ödeme kaydı uyuşmuyor.");
                            await wallet.SettleSocialPaymentAsync(current.AccountId, current.Id, !current.Accepted);
                        }
                        await database.DeleteAsync(path, stoppingToken);
                    }
                    catch (Exception exception) when (exception is not OperationCanceledException || !stoppingToken.IsCancellationRequested)
                    {
                        logger.LogError(exception, "Could not reconcile call payment {CallId}.", payment.Id);
                    }
                    finally { features.ChangeGate.Release(); }
                }
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested) { break; }
            catch (Exception exception) { logger.LogError(exception, "Could not load pending social operations."); }
            await Task.Delay(TimeSpan.FromSeconds(10), stoppingToken);
        }
    }
}
