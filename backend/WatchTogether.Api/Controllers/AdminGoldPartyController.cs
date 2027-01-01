using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.SignalR;
using WatchTogether.Api.Hubs;
using WatchTogether.Api.Moderation;
using WatchTogether.Api.Realtime;
using WatchTogether.Application.Contracts;
using WatchTogether.Domain.Entities;
using WatchTogether.Infrastructure.Persistence;

namespace WatchTogether.Api.Controllers;

[ApiController]
[Authorize]
[Route("api/admin/gold-party")]
public sealed class AdminGoldPartyController(
    FirebaseRealtimeDatabase database,
    ModerationService moderation,
    RoomPresence presence,
    IHubContext<RoomHub> hub) : ControllerBase
{
    [HttpGet("public-access")]
    public async Task<IActionResult> GetPublicAccess(CancellationToken cancellationToken)
    {
        if (!await IsAuthorized(cancellationToken)) return Forbid();
        Response.Headers.CacheControl = "no-store";
        return Ok(new GoldPartyPublicAccess(await database.GetAsync<bool>(
            GoldParty.PublicAccessPath, cancellationToken)));
    }

    [HttpPut("public-access")]
    public async Task<IActionResult> SetPublicAccess(GoldPartyPublicAccess request, CancellationToken cancellationToken)
    {
        if (!await IsAuthorized(cancellationToken)) return Forbid();
        await presence.AdminRoomChange.WaitAsync(cancellationToken);
        try
        {
            await database.PatchRootAsync(new Dictionary<string, object?>
            {
                [GoldParty.PublicAccessPath] = request.Enabled
            }, cancellationToken);
            if (!request.Enabled) await RemoveUnauthorizedMembers(cancellationToken);
            return Ok(request);
        }
        finally { presence.AdminRoomChange.Release(); }
    }

    private async Task RemoveUnauthorizedMembers(CancellationToken cancellationToken)
    {
        var live = presence.ForRoom(GoldParty.RoomId);
        if (live is null) return;
        await live.ActivityChange.WaitAsync(cancellationToken);
        try
        {
            (string ConnectionId, Guid? AccountId)[] candidates;
            lock (live.Sync)
                candidates = live.Members.Values.Select(member => (member.ConnectionId, member.AccountId)).ToArray();
            var removed = new List<string>();
            foreach (var member in candidates)
            {
                var allowed = member.AccountId is { } accountId &&
                    (moderation.IsAdmin(accountId) ||
                     await moderation.CanAccessAdminRoomMenuAsync(accountId, "public-rooms", cancellationToken) ||
                     await moderation.CanAccessAdminRoomMenuAsync(accountId, "game-rooms", cancellationToken) ||
                     await database.GetAsync<bool>(GameRoomAccess.AccessPath(accountId), cancellationToken));
                if (!allowed && presence.Untrack(member.ConnectionId) is not null)
                {
                    lock (live.Sync) live.Members.Remove(member.ConnectionId);
                    removed.Add(member.ConnectionId);
                }
            }
            foreach (var connectionId in removed)
            {
                await hub.Groups.RemoveFromGroupAsync(connectionId, $"room:{live.Id}", cancellationToken);
                await hub.Clients.Client(connectionId).SendAsync("removedFromRoom", cancellationToken);
                await hub.Clients.Group($"room:{live.Id}").SendAsync("memberLeft", connectionId, cancellationToken);
            }
        }
        finally { live.ActivityChange.Release(); }
    }

    private async Task<bool> IsAuthorized(CancellationToken cancellationToken) =>
        Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var accountId) &&
        await moderation.CanAccessAdminRoomMenuAsync(accountId, "public-rooms", cancellationToken);
}

public sealed record GoldPartyPublicAccess(bool Enabled);
