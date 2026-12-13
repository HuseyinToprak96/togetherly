using WatchTogether.Infrastructure.Persistence;
using WatchTogether.Api.Hubs;

namespace WatchTogether.Api.Realtime;

public sealed class SocialOperationsLifecycleService(
    IServiceScopeFactory scopes,
    SocialFeatureSettings features,
    PrivateCallRegistry calls,
    ILogger<SocialOperationsLifecycleService> logger) : BackgroundService
{
    private readonly HashSet<Guid> _ambiguousPayments = [];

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
                        if (!current.Accepted && current.CallId is Guid callId && current.Kind is not null &&
                            calls.HasCompletedPayment(callId, current.TargetId, current.Id, current.Kind))
                        {
                            await database.PatchRootAsync(new Dictionary<string, object?> { [$"{path}/accepted"] = true }, stoppingToken);
                            current = current with { Accepted = true };
                        }
                        if (!current.Accepted && current.Kind is not null && calls.PaymentPredatesRegistry(current.CreatedAt))
                        {
                            if (_ambiguousPayments.Add(current.Id))
                                logger.LogError("Call payment {PaymentId} predates this server instance and needs manual reconciliation.", current.Id);
                            continue;
                        }
                        if (current.Accepted && current.CallId is Guid completedCallId && current.Kind is not null)
                            calls.AcknowledgePayment(completedCallId, current.TargetId, current.Id, current.Kind);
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
                        _ambiguousPayments.Remove(current.Id);
                    }
                    catch (Exception exception) when (exception is not OperationCanceledException || !stoppingToken.IsCancellationRequested)
                    {
                        logger.LogError(exception, "Could not reconcile call payment {CallId}.", payment.Id);
                    }
                    finally { features.ChangeGate.Release(); }
                }
                var roomPayments = await database.GetAsync<Dictionary<string, Dictionary<string, RoomCreationOperation>>>(
                    "roomCreationPayments", stoppingToken);
                foreach (var payment in roomPayments?.Values.SelectMany(group => group.Values) ?? [])
                {
                    if (payment.CreatedAt > DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() - 10_000) continue;
                    await features.ChangeGate.WaitAsync(stoppingToken);
                    try
                    {
                        var current = await database.GetAsync<RoomCreationOperation>(
                            $"roomCreationPayments/{payment.AccountId:N}/{payment.Id:N}", stoppingToken);
                        if (current is not null)
                            await scope.ServiceProvider.GetRequiredService<RoomCreationPayments>().ProcessAsync(current);
                    }
                    catch (Exception exception) when (exception is not OperationCanceledException || !stoppingToken.IsCancellationRequested)
                    {
                        logger.LogError(exception, "Could not reconcile room creation payment {OperationId}.", payment.Id);
                    }
                    finally { features.ChangeGate.Release(); }
                }
                var activityPayments = await database.GetAsync<Dictionary<string, Dictionary<string, RoomActivityPayment>>>(
                    "roomActivityPayments", stoppingToken);
                foreach (var payment in activityPayments?.Values.SelectMany(group => group.Values) ?? [])
                {
                    if (payment.CreatedAt > DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() - 10_000) continue;
                    var themeGate = RoomActivityPayments.IsTheme(payment.Activity)
                        ? scope.ServiceProvider.GetRequiredService<RoomThemeService>().ChangeGate : null;
                    await features.ChangeGate.WaitAsync(stoppingToken);
                    var themeGateAcquired = false;
                    try
                    {
                        if (themeGate is not null)
                        {
                            await themeGate.WaitAsync(stoppingToken);
                            themeGateAcquired = true;
                        }
                        var current = await database.GetAsync<RoomActivityPayment>(
                            $"roomActivityPayments/{payment.RoomId:N}/{payment.Activity}", stoppingToken);
                        if (current is not null)
                            await scope.ServiceProvider.GetRequiredService<RoomActivityPayments>().ProcessAsync(current);
                    }
                    catch (Exception exception) when (exception is not OperationCanceledException || !stoppingToken.IsCancellationRequested)
                    {
                        logger.LogError(exception, "Could not reconcile room activity payment for {RoomId}.", payment.RoomId);
                    }
                    finally
                    {
                        if (themeGateAcquired) themeGate!.Release();
                        features.ChangeGate.Release();
                    }
                }
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested) { break; }
            catch (Exception exception) { logger.LogError(exception, "Could not load pending social operations."); }
            await Task.Delay(TimeSpan.FromSeconds(10), stoppingToken);
        }
    }
}
