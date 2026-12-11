using Microsoft.AspNetCore.SignalR;
using WatchTogether.Api.Hubs;

namespace WatchTogether.Api.Realtime;

public sealed class PrivateCallLifecycleService(
    PrivateCallRegistry calls,
    IHubContext<PrivateCallHub> hub,
    ILogger<PrivateCallLifecycleService> logger) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        while (!stoppingToken.IsCancellationRequested)
        {
            foreach (var call in calls.ExpireDue(DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()))
            {
                try
                {
                    await Task.WhenAll(
                        hub.Clients.Group(PrivateCallHub.AccountGroup(call.CallerId)).SendAsync("callExpired", call.Id, stoppingToken),
                        hub.Clients.Group(PrivateCallHub.AccountGroup(call.RecipientId)).SendAsync("callExpired", call.Id, stoppingToken));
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
