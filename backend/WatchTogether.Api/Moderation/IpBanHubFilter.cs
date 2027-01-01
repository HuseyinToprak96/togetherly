using Microsoft.AspNetCore.SignalR;

namespace WatchTogether.Api.Moderation;

public sealed class IpBanHubFilter(IpBanService bans) : IHubFilter
{
    public async Task OnConnectedAsync(HubLifetimeContext context, Func<HubLifetimeContext, Task> next)
    {
        var hub = context.Hub.GetType().Name;
        if (!await bans.RegisterAsync(context.Context, hub, context.Context.ConnectionAborted))
            throw new HubException("Bağlantı doğrulanamadı veya erişimin engellendi.");
        try { await next(context); }
        catch
        {
            await bans.UnregisterAsync(context.Context, hub);
            throw;
        }
    }

    public async Task OnDisconnectedAsync(HubLifetimeContext context, Exception? exception,
        Func<HubLifetimeContext, Exception?, Task> next)
    {
        try { await next(context, exception); }
        finally { await bans.UnregisterAsync(context.Context, context.Hub.GetType().Name); }
    }
}
