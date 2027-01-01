using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.SignalR;
using WatchTogether.Api.Hubs;
using WatchTogether.Api.Moderation;
using WatchTogether.Api.Realtime;
using WatchTogether.Application.Contracts;
using WatchTogether.Infrastructure.Persistence;

namespace WatchTogether.Api.Controllers;

[ApiController]
[Authorize]
[Route("api/admin/meeting-point")]
public sealed class AdminMeetingPointController(
    FirebaseRealtimeDatabase database,
    ModerationService moderation,
    RoomPresence presence,
    IHubContext<RoomHub> hub) : ControllerBase
{
    [HttpGet("members")]
    public async Task<IActionResult> Members([FromQuery] string? search, CancellationToken cancellationToken)
    {
        if (!await IsAuthorized(cancellationToken)) return Forbid();
        var query = (search ?? "").Trim();
        if (query.Length is > 0 and < 2) return BadRequest(new { detail = "Arama için en az 2 karakter yaz." });
        if (query.Length > 100) return BadRequest(new { detail = "Arama en fazla 100 karakter olabilir." });
        var accounts = await database.GetAsync<Dictionary<string, FirebaseAccountRecord>>("accounts", cancellationToken);
        var grants = await database.GetAsync<Dictionary<string, bool>>("meetingPoint/access", cancellationToken) ?? [];
        var members = (accounts?.Values.AsEnumerable() ?? Enumerable.Empty<FirebaseAccountRecord>())
            .Where(account => !account.IsGuest && !account.IsBot &&
                (query.Length == 0 ? grants.GetValueOrDefault(account.Id.ToString("N")) :
                 account.DisplayName.Contains(query, StringComparison.OrdinalIgnoreCase) ||
                 account.Email.Contains(query, StringComparison.OrdinalIgnoreCase) ||
                 account.Id.ToString().Contains(query, StringComparison.OrdinalIgnoreCase)))
            .OrderBy(account => account.DisplayName)
            .Take(50)
            .Select(account => new { id = account.Id, displayName = account.DisplayName, email = account.Email,
                allowed = grants.GetValueOrDefault(account.Id.ToString("N")) })
            .ToArray();
        Response.Headers.CacheControl = "no-store";
        return Ok(members);
    }

    [HttpGet("access")]
    public async Task<IActionResult> GetAllUsersAccess(CancellationToken cancellationToken)
    {
        if (!await IsAuthorized(cancellationToken)) return Forbid();
        Response.Headers.CacheControl = "no-store";
        return Ok(new MeetingPointAllUsersAccess(await database.GetAsync<bool>(
            MeetingPoint.AllUsersAccessPath, cancellationToken)));
    }

    [HttpPut("access")]
    public async Task<IActionResult> SetAllUsersAccess(MeetingPointAllUsersAccess request,
        CancellationToken cancellationToken)
    {
        if (!await IsAuthorized(cancellationToken)) return Forbid();
        await database.PatchRootAsync(new Dictionary<string, object?>
        {
            [MeetingPoint.AllUsersAccessPath] = request.Enabled
        }, cancellationToken);
        if (!request.Enabled) await RemoveUnlistedActiveConnections(cancellationToken);
        return Ok(request);
    }

    [HttpPut("members/{accountId:guid}")]
    public async Task<IActionResult> SetAccess(Guid accountId, MeetingPointAccessRequest request,
        CancellationToken cancellationToken)
    {
        if (!await IsAuthorized(cancellationToken)) return Forbid();
        var account = await database.GetAsync<FirebaseAccountRecord>($"accounts/{accountId:N}", cancellationToken);
        if (account is null || account.IsGuest || account.IsBot)
            return NotFound(new { detail = "Üye hesabı bulunamadı." });

        await database.PatchRootAsync(new Dictionary<string, object?>
        {
            [MeetingPoint.AccessPath(accountId)] = request.Allowed ? true : null
        }, cancellationToken);
        if (!request.Allowed &&
            !await database.GetAsync<bool>(MeetingPoint.AllUsersAccessPath, cancellationToken))
            await RemoveActiveConnections(accountId, cancellationToken);
        return NoContent();
    }

    private async Task RemoveUnlistedActiveConnections(CancellationToken cancellationToken)
    {
        var live = presence.ForRoom(MeetingPoint.RoomId);
        if (live is null) return;
        var grants = await database.GetAsync<Dictionary<string, bool>>("meetingPoint/access", cancellationToken) ?? [];
        Guid[] accounts;
        lock (live.Sync)
            accounts = live.Members.Values.Where(member => member.AccountId is { } id &&
                !grants.GetValueOrDefault(id.ToString("N")))
                .Select(member => member.AccountId!.Value).Distinct().ToArray();
        foreach (var accountId in accounts)
            await RemoveActiveConnections(accountId, cancellationToken);
    }

    private async Task RemoveActiveConnections(Guid accountId, CancellationToken cancellationToken)
    {
        var live = presence.ForRoom(MeetingPoint.RoomId);
        if (live is null) return;
        await live.ActivityChange.WaitAsync(cancellationToken);
        try
        {
            LiveMember[] removed;
            LiveMember? newHost = null;
            bool karaokeSingerLeft = false;
            lock (live.Sync)
            {
                removed = live.Members.Values.Where(member => member.AccountId == accountId).ToArray();
                foreach (var member in removed)
                {
                    presence.QueueTaskRoomTime(live, member, LiveRoom.Now());
                    live.Members.Remove(member.ConnectionId);
                    if (live.KaraokeSingerConnectionId == member.ConnectionId)
                    {
                        live.KaraokeSingerConnectionId = null;
                        karaokeSingerLeft = live.KaraokeMode;
                    }
                    presence.Untrack(member.ConnectionId);
                }
                if (removed.Any(member => member.IsHost) && live.Members.Values.FirstOrDefault() is { } first)
                {
                    newHost = first with { IsHost = true };
                    live.Members[first.ConnectionId] = newHost;
                }
            }
            if (karaokeSingerLeft)
                await hub.Clients.Group($"room:{live.Id}").SendAsync("karaokeChanged", true, (string?)null, cancellationToken);
            foreach (var member in removed)
            {
                await hub.Groups.RemoveFromGroupAsync(member.ConnectionId, $"room:{live.Id}", cancellationToken);
                await hub.Clients.Client(member.ConnectionId).SendAsync("removedFromRoom", cancellationToken);
                await hub.Clients.Group($"room:{live.Id}").SendAsync("memberLeft", member.ConnectionId, cancellationToken);
            }
            if (newHost is not null)
                await hub.Clients.Group($"room:{live.Id}").SendAsync("memberUpdated", newHost, cancellationToken);
        }
        finally { live.ActivityChange.Release(); }
    }

    private async Task<bool> IsAuthorized(CancellationToken cancellationToken) =>
        Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var accountId) &&
        await moderation.CanAccessAdminRoomMenuAsync(accountId, "public-rooms", cancellationToken);
}

public sealed record MeetingPointAccessRequest(bool Allowed);
public sealed record MeetingPointAllUsersAccess(bool Enabled);
