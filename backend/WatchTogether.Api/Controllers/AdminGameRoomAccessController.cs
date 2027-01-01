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
[Route("api/admin/game-rooms")]
public sealed class AdminGameRoomAccessController(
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
        var grants = await database.GetAsync<Dictionary<string, bool>>("gameRooms/access", cancellationToken) ?? [];
        var members = (accounts?.Values.AsEnumerable() ?? Enumerable.Empty<FirebaseAccountRecord>())
            .Where(account => !account.IsGuest && !account.IsBot &&
                (query.Length == 0 ? grants.GetValueOrDefault(account.Id.ToString("N")) :
                 account.DisplayName.Contains(query, StringComparison.OrdinalIgnoreCase) ||
                 account.Email.Contains(query, StringComparison.OrdinalIgnoreCase) ||
                 account.Id.ToString().Contains(query, StringComparison.OrdinalIgnoreCase)))
            .OrderBy(account => account.DisplayName)
            .Take(50)
            .Select(account => new GameRoomAccessMember(account.Id, account.DisplayName, account.Email,
                grants.GetValueOrDefault(account.Id.ToString("N"))))
            .ToArray();
        Response.Headers.CacheControl = "no-store";
        return Ok(members);
    }

    [HttpPut("members/{accountId:guid}")]
    public async Task<IActionResult> SetAccess(Guid accountId, GameRoomAccessRequest request,
        CancellationToken cancellationToken)
    {
        if (!await IsAuthorized(cancellationToken)) return Forbid();
        var account = await database.GetAsync<FirebaseAccountRecord>($"accounts/{accountId:N}", cancellationToken);
        if (account is null || account.IsGuest || account.IsBot)
            return NotFound(new { detail = "Üye hesabı bulunamadı." });
        await presence.AdminRoomChange.WaitAsync(cancellationToken);
        try
        {
            await database.PatchRootAsync(new Dictionary<string, object?>
            {
                [GameRoomAccess.AccessPath(accountId)] = request.Allowed ? true : null
            }, cancellationToken);
            if (!request.Allowed &&
                !await database.GetAsync<bool>(GoldParty.PublicAccessPath, cancellationToken) &&
                !await moderation.CanAccessAdminRoomMenuAsync(accountId, "public-rooms", cancellationToken) &&
                !await moderation.CanAccessAdminRoomMenuAsync(accountId, "game-rooms", cancellationToken))
                await RemoveActiveConnections(accountId, cancellationToken);
        }
        finally { presence.AdminRoomChange.Release(); }
        return NoContent();
    }

    private async Task RemoveActiveConnections(Guid accountId, CancellationToken cancellationToken)
    {
        var live = presence.ForRoom(GoldParty.RoomId);
        if (live is null) return;
        await live.ActivityChange.WaitAsync(cancellationToken);
        try
        {
            string[] removed;
            lock (live.Sync)
            {
                removed = live.Members.Values.Where(member => member.AccountId == accountId)
                    .Select(member => member.ConnectionId).ToArray();
                foreach (var connectionId in removed)
                {
                    live.Members.Remove(connectionId);
                    presence.Untrack(connectionId);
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

public sealed record GameRoomAccessMember(Guid Id, string DisplayName, string Email, bool Allowed);
public sealed record GameRoomAccessRequest(bool Allowed);
