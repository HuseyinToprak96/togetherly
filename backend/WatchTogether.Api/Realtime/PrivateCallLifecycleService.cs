using Microsoft.AspNetCore.SignalR;
using WatchTogether.Api.Hubs;
using WatchTogether.Infrastructure.Persistence;

namespace WatchTogether.Api.Realtime;

public sealed class PrivateCallLifecycleService(
    PrivateCallRegistry calls,
    IHubContext<PrivateCallHub> hub,
    IServiceScopeFactory scopes,
    SocialFeatureSettings features,
    ILogger<PrivateCallLifecycleService> logger) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        while (!stoppingToken.IsCancellationRequested)
        {
            foreach (var history in calls.PendingHistory())
            {
                try
                {
                    using var scope = scopes.CreateScope();
                    var database = scope.ServiceProvider.GetRequiredService<FirebaseRealtimeDatabase>();
                    await database.PatchRootAsync(history.Updates(), stoppingToken);
                    calls.AcknowledgeHistory(history.CallId);
                }
                catch (Exception exception) when (exception is HttpRequestException or InvalidOperationException ||
                    exception is OperationCanceledException && !stoppingToken.IsCancellationRequested)
                {
                    logger.LogError(exception, "Could not retry call history {CallId}.", history.CallId);
                }
            }
            await features.ChangeGate.WaitAsync(stoppingToken);
            PrivateCall[] expired;
            try { expired = calls.ExpireDue(DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()); }
            finally { features.ChangeGate.Release(); }
            foreach (var call in expired)
            {
                try
                {
                    await Task.WhenAll(PrivateCallHub.CallRecipients(call)
                        .Select(id => hub.Clients.Group(PrivateCallHub.AccountGroup(id)).SendAsync("callExpired", call.Id, stoppingToken)));
                    calls.AcknowledgeExpiry(call.Id);
                }
                catch (Exception exception) when (exception is not OperationCanceledException || !stoppingToken.IsCancellationRequested)
                {
                    logger.LogError(exception, "Could not notify participants about expired call {CallId}.", call.Id);
                }
            }
            await Task.Delay(TimeSpan.FromSeconds(1), stoppingToken);
        }
    }
}
