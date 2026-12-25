using System.Security.Claims;
using Microsoft.AspNetCore.SignalR;
using WatchTogether.Api.Hubs;

namespace WatchTogether.Api.Realtime;

public sealed class ActivityAuditHubFilter(ActivityAuditService audit, RoomPresence presence) : IHubFilter
{
    private static readonly HashSet<string> TransportMethods =
        ["Signal", "SignalTo", "ScreenSignal", "SendGamePlayer", "SetChatTyping"];

    public async Task OnDisconnectedAsync(
        HubLifetimeContext context,
        Exception? exception,
        Func<HubLifetimeContext, Exception?, Task> next)
    {
        var user = context.Context.User;
        var room = presence.ForConnection(context.Context.ConnectionId);
        try
        {
            await next(context, exception);
        }
        finally
        {
            if (room is not null)
            {
                var accountId = Guid.TryParse(user?.FindFirstValue(ClaimTypes.NameIdentifier), out var id)
                    ? id : (Guid?)null;
                await audit.RecordAsync(accountId, user?.FindFirstValue(ClaimTypes.Name), room.Id, room.Name,
                    "hub", "RoomHub.Disconnected", exception is null ? "success" : "error");
            }
        }
    }

    public async ValueTask<object?> InvokeMethodAsync(HubInvocationContext context, Func<HubInvocationContext, ValueTask<object?>> next)
    {
        if (TransportMethods.Contains(context.HubMethodName)) return await next(context);
        var user = context.Context.User;
        var accountId = Guid.TryParse(user?.FindFirstValue(ClaimTypes.NameIdentifier), out var id) ? id : (Guid?)null;
        var before = presence.ForConnection(context.Context.ConnectionId);
        object? result = null;
        var outcome = "error";
        try
        {
            result = await next(context);
            outcome = result is false ? "error" : "success";
            if (outcome == "success" && context.Hub is RoomHub roomHub)
                await roomHub.RecordFinishedGameAnalyticsAsync();
            return result;
        }
        finally
        {
            var live = presence.ForConnection(context.Context.ConnectionId) ?? before;
            var roomId = result is RoomSnapshot snapshot ? snapshot.RoomId : live?.Id;
            var roomName = result is RoomSnapshot joined ? joined.Name : live?.Name;
            await audit.RecordAsync(accountId, user?.FindFirstValue(ClaimTypes.Name), roomId, roomName,
                "hub", DescribeAction(context), outcome);
        }
    }

    private static string DescribeAction(HubInvocationContext context)
    {
        var method = context.HubMethodName;
        var action = $"{context.Hub.GetType().Name}.{method}";
        var first = context.HubMethodArguments.FirstOrDefault();
        if (method is "SetActiveGame" or "SetActiveGameWithPrice" && first is string game &&
            game is "okey101" or "taboo" or "backgammon" or "memory-match" or "element-parkour")
            return $"{action} ({game})";
        if (method is "TakeSeat" or "SelectCinemaSeat" && first is int seat && seat is >= 0 and < 100)
            return $"{action} (koltuk {seat + 1})";
        if (method is "SetOkey101PairConsent" or "SetRoomLocked" or "SetYouTubeEnabled" or "SetYouTubeEnabledWithPrice" &&
            first is bool enabled)
            return $"{action} ({(enabled ? "açık" : "kapalı")})";
        return action;
    }
}
