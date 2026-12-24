using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.SignalR;
using WatchTogether.Api.Hubs;
using WatchTogether.Api.Moderation;
using WatchTogether.Api.Realtime;
using WatchTogether.Application.Contracts;

namespace WatchTogether.Api.Controllers;

public sealed record PostOkey101FlagRequest(Guid RoomId, int? ExpectedPrice = null, string Game = "okey101");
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
    public async Task<ActionResult<IReadOnlyList<Okey101Flag>>> GetFlags()
    {
        var result = new List<Okey101Flag>();
        var removed = false;
        foreach (var flag in matchmaking.GetFlags())
        {
            if (presence.RemoveUnavailableOkey101Flag(flag, matchmaking))
            {
                removed = true;
                continue;
            }
            if (matchmaking.GetFlag(flag.Id) is not null)
            {
                var (title, author) = flag.Game == "cinema" ? presence.GetCinemaFlagVideo(flag.RoomId) : (null, null);
                result.Add(flag with { Players = presence.GetGameFlagPlayers(flag.RoomId), VideoTitle = title, VideoAuthor = author });
            }
        }
        if (removed) await roomHub.Clients.All.SendAsync("okey101FlagsChanged");
        return Ok(result);
    }

    [HttpGet("pair-queue")]
    public ActionResult<Okey101PairQueueStats> GetPairQueueStats() =>
        Ok(matchmaking.GetPairQueueStats());

    [Authorize]
    [HttpPost("flags")]
    public async Task<IActionResult> PostFlag(PostOkey101FlagRequest request, CancellationToken cancellationToken)
    {
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var accountId))
            return Unauthorized();
        if (request.Game != "cinema" && request.Game != "okey101" && !PrivateTeamGame.IsKnown(request.Game))
            return BadRequest(new { detail = "Bu oyun için eşleşme bayrağı kullanılamıyor." });
        var room = await rooms.GetAsync(request.RoomId, accountId);
        if (room is null || room.IsOneToOne)
            return Forbid();
        var live = presence.ForRoom(room.Id);
        if (live is null) return Conflict(new { detail = "Oda açık değil." });
        var isManager = room.OwnerAccountId == accountId || await rooms.CanKickAsync(room.Id, accountId);
        await live.ActivityChange.WaitAsync(cancellationToken);
        Okey101Flag? flag;
        try
        {
            await matchmaking.FlagChange.WaitAsync(cancellationToken);
            try
            {
                if (!(request.Game == "cinema" ? live.IsGroupRoom && !live.IsOneToOne : live.IsPrivateGroupRoom) ||
                    live.IsAdminControlRoom || !isManager) return Forbid();
                if (!presence.IsGameFlagAvailable(room.Id, request.Game))
                    return Conflict(new { detail = "Oda kapalı, dolu veya bu oyun odada açık değil." });
                if (matchmaking.HasFlag(request.RoomId))
                    return Conflict(new { detail = "Bu oda için bayrak zaten açık." });
                var tariffs = await features.GetEffectiveOperationTariffsAsync(cancellationToken);
                var price = request.Game == "cinema" || moderation.IsAdmin(accountId) ? 0 : tariffs.Okey101Flag;
                if (request.ExpectedPrice != price)
                    return Conflict(new { detail = "Bayrak ücreti değişti; güncel ücreti onaylayıp tekrar dene." });
                if (price > 0)
                    await wallet.DebitAsync(accountId, price,
                        $"team-game-flag:{room.Id:N}:{request.Game}:{accountId:N}",
                        $"{request.Game} eşleşme bayrağı");
                flag = matchmaking.PostFlag(room.Id, room.Name, room.JoinCode, accountId,
                    User.FindFirstValue(ClaimTypes.Name) ?? "Bir oda", request.Game);
            }
            finally { matchmaking.FlagChange.Release(); }
        }
        finally { live.ActivityChange.Release(); }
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
        var isManager = await rooms.CanKickAsync(flag.RoomId, accountId);
        var live = presence.ForRoom(flag.RoomId);
        if (live is null || !(flag.Game == "cinema" ? live.IsGroupRoom && !live.IsOneToOne : live.IsPrivateGroupRoom) ||
            live.IsAdminControlRoom || !isManager)
            return Forbid();
        await matchmaking.FlagChange.WaitAsync(HttpContext.RequestAborted);
        try
        {
            if (matchmaking.GetFlag(flagId) is null ||
                !matchmaking.CancelFlag(flag.RoomId, accountId, isRoomManager: isManager)) return NotFound();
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
        if (presence.RemoveUnavailableOkey101Flag(flag, matchmaking))
        {
            await roomHub.Clients.All.SendAsync("okey101FlagsChanged");
            return Conflict(new { detail = "Oda kapandı veya doldu; bayrak artık kullanılamıyor." });
        }
        if (await rooms.GetByCodeAsync(flag.JoinCode, accountId) is not { } room)
            return Conflict(new { detail = "Bu bayrak artık kullanılabilir değil." });
        if (presence.RemoveUnavailableOkey101Flag(flag, matchmaking))
        {
            await roomHub.Clients.All.SendAsync("okey101FlagsChanged");
            return Conflict(new { detail = "Oda kapandı veya doldu; bayrak artık kullanılamıyor." });
        }
        if (matchmaking.GetFlag(flagId) is null)
            return Conflict(new { detail = "Oda kapandı veya doldu; bayrak artık kullanılamıyor." });
        if (flag.Game != "cinema")
            presence.TrackTaskFlagJoin(room.Id, accountId, flag.Game, flag.ExpiresAt);
        return Ok(new Okey101FlagJoinResponse(flag.Id, room.Id, room.Name, room.JoinCode));
    }
}
