using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using WatchTogether.Api.Moderation;
using WatchTogether.Api.Realtime;
using WatchTogether.Infrastructure.Persistence;

namespace WatchTogether.Api.Controllers;

[ApiController]
[Authorize]
public sealed class DailyGamesController(
    DailyGameService games,
    FirebaseRealtimeDatabase database,
    ModerationService moderation) : ControllerBase
{
    [AllowAnonymous]
    [HttpGet("api/daily-games")]
    public async Task<IActionResult> Get([FromQuery] int zipLeaderLimit = 5, [FromQuery] int sudokuLeaderLimit = 5,
        CancellationToken cancellationToken = default)
    {
        Guid? accountId = null;
        if (Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var signedInId))
        {
            var account = await database.GetAsync<FirebaseAccountRecord>($"accounts/{signedInId:N}", cancellationToken);
            if (account is { IsGuest: false, IsBot: false }) accountId = signedInId;
        }
        var canReplay = accountId is { } memberId &&
            await moderation.IsAdministratorAsync(memberId, cancellationToken);
        Response.Headers.CacheControl = "no-store";
        return Ok(await games.GetOverviewAsync(accountId, DateTimeOffset.UtcNow, cancellationToken, canReplay,
            zipLeaderLimit, sudokuLeaderLimit));
    }

    [HttpPost("api/daily-games/{game}/start")]
    public async Task<IActionResult> Start(string game, CancellationToken cancellationToken)
    {
        var (accountId, account, failure) = await MemberAccountAsync(cancellationToken);
        if (failure is not null) return failure;
        try
        {
            var attempt = await games.StartAsync(accountId, account!.DisplayName, game, DateTimeOffset.UtcNow, cancellationToken);
            Response.Headers.CacheControl = "no-store";
            return Ok(new { startedAt = attempt.StartedAt, completed = attempt.CompletedAt is not null,
                elapsedMilliseconds = attempt.ElapsedMilliseconds });
        }
        catch (ArgumentException exception)
        {
            return BadRequest(new { detail = exception.Message });
        }
    }

    [HttpPost("api/daily-games/{game}/complete")]
    public async Task<IActionResult> Complete(string game, DailyGameCompletion completion,
        CancellationToken cancellationToken)
    {
        var (accountId, _, failure) = await MemberAccountAsync(cancellationToken);
        if (failure is not null) return failure;
        try
        {
            var attempt = await games.CompleteAsync(accountId, game, completion, DateTimeOffset.UtcNow, cancellationToken);
            Response.Headers.CacheControl = "no-store";
            return Ok(new { elapsedMilliseconds = attempt.ElapsedMilliseconds });
        }
        catch (DailyGameInvalidSolutionException exception)
        {
            return BadRequest(new { detail = exception.Message });
        }
        catch (ArgumentException exception)
        {
            return BadRequest(new { detail = exception.Message });
        }
        catch (InvalidOperationException exception)
        {
            return Conflict(new { detail = exception.Message });
        }
    }

    private async Task<(Guid AccountId, FirebaseAccountRecord? Account, IActionResult? Failure)> MemberAccountAsync(
        CancellationToken cancellationToken)
    {
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var accountId))
            return (Guid.Empty, null, Unauthorized());
        var account = await database.GetAsync<FirebaseAccountRecord>($"accounts/{accountId:N}", cancellationToken);
        if (account is not { IsGuest: false, IsBot: false })
            return (accountId, account, Forbid());
        return (accountId, account, null);
    }
}
