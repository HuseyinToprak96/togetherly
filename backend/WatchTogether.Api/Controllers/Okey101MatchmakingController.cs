using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.SignalR;
using WatchTogether.Api.Hubs;
using WatchTogether.Api.Moderation;
using WatchTogether.Api.Realtime;
using WatchTogether.Application.Contracts;

namespace WatchTogether.Api.Controllers;

public sealed record PostOkey101FlagRequest(Guid RoomId, int? ExpectedPrice = null);
public sealed record Okey101FlagJoinResponse(Guid FlagId, Guid RoomId, string RoomName, string JoinCode);

[ApiController]
[Route("api/okey101")]
public sealed class Okey101MatchmakingController(
    Okey101MatchmakingService matchmaking,
    IRoomService rooms,
    SocialFeatureSettings features,
    ModerationService moderation,
    GoldWalletService wallet,
    RoomPresence presence,
    IHubContext<RoomHub> roomHub) : ControllerBase
{
    [HttpGet("flags")]
    public ActionResult<IReadOnlyList<Okey101Flag>> GetFlags() =>
        Ok(matchmaking.GetFlags().Select(flag => flag with { Players = presence.GetOkey101FlagPlayers(flag.RoomId) }).ToArray());

    [HttpGet("pair-queue")]
    public ActionResult<Okey101PairQueueStats> GetPairQueueStats() =>
        Ok(matchmaking.GetPairQueueStats());

    [Authorize]
    [HttpPost("flags")]
    public async Task<IActionResult> PostFlag(PostOkey101FlagRequest request, CancellationToken cancellationToken)
    {
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var accountId))
            return Unauthorized();
        var room = await rooms.GetAsync(request.RoomId, accountId);
        if (room is null || room.OwnerAccountId != accountId || room.IsOneToOne)
            return Forbid();
        await matchmaking.FlagChange.WaitAsync(cancellationToken);
        Okey101Flag? flag;
        try
        {
            if (matchmaking.HasFlag(request.RoomId))
                return Conflict(new { detail = "Bu oda için bayrak zaten açık." });
            var tariffs = await features.GetEffectiveOperationTariffsAsync(cancellationToken);
            var price = moderation.IsAdmin(accountId) ? 0 : tariffs.Okey101Flag;
            if (request.ExpectedPrice != price)
                return Conflict(new { detail = "Bayrak ücreti değişti; güncel ücreti onaylayıp tekrar dene." });
            if (price > 0)
                await wallet.DebitAsync(accountId, price,
                    $"okey101-flag:{room.Id:N}:{accountId:N}",
                    "101 Okey eşleşme bayrağı");
            flag = matchmaking.PostFlag(room.Id, room.Name, room.JoinCode, accountId,
                User.FindFirstValue(ClaimTypes.Name) ?? "Bir oda");
        }
        finally { matchmaking.FlagChange.Release(); }
        if (flag is null) return Conflict(new { detail = "Bu oda için bayrak zaten açık." });
        await roomHub.Clients.All.SendAsync("okey101FlagsChanged", cancellationToken);
        return Ok(flag);
    }

    [Authorize]
    [HttpDelete("flags/{flagId:guid}")]
    public async Task<IActionResult> CancelFlag(Guid flagId)
    {
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var accountId))
            return Unauthorized();
        var flag = matchmaking.GetFlag(flagId);
        if (flag is null) return NotFound();
        if (!await rooms.CanKickAsync(flag.RoomId, accountId)) return Forbid();
        await matchmaking.FlagChange.WaitAsync(HttpContext.RequestAborted);
        try
        {
            if (matchmaking.GetFlag(flagId) is null ||
                !matchmaking.CancelFlag(flag.RoomId, accountId, isRoomManager: true)) return NotFound();
        }
        finally { matchmaking.FlagChange.Release(); }
        await roomHub.Clients.All.SendAsync("okey101FlagsChanged");
        return NoContent();
    }

    [Authorize]
    [HttpPost("flags/{flagId:guid}/join")]
    public async Task<IActionResult> JoinFlag(Guid flagId)
    {
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var accountId))
            return Unauthorized();
        var flag = matchmaking.GetFlag(flagId);
        if (flag is null) return NotFound();
        if (await rooms.GetByCodeAsync(flag.JoinCode, accountId) is not { } room)
            return Conflict(new { detail = "Bu bayrak artık kullanılabilir değil." });
        return Ok(new Okey101FlagJoinResponse(flag.Id, room.Id, room.Name, room.JoinCode));
    }
}
