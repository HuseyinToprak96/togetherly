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
        CancellationToken cancellationToken = default, [FromQuery] int zipBoardVersion = 1)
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
        var overview = await games.GetOverviewAsync(accountId, DateTimeOffset.UtcNow, cancellationToken, canReplay,
            zipLeaderLimit, sudokuLeaderLimit);
        if (zipBoardVersion < 2 && overview.Games.Any(game => game.Type == "zip" && game.ZipCheckpoints?.Length > 25))
            return Conflict(new { detail = "Günlük oyunu açmak için uygulamayı güncelle veya sayfayı yenile." });
        return Ok(overview);
    }

    [HttpGet("api/daily-games/status")]
    public async Task<IActionResult> Status(CancellationToken cancellationToken)
    {
        var (accountId, _, failure) = await MemberAccountAsync(cancellationToken);
        if (failure is not null) return failure;
        var period = DailyGameService.PeriodKey(DateTimeOffset.UtcNow);
        var resetRevision = await games.GetResetRevisionAsync(period, cancellationToken);
        var wallet = await database.GetAsync<FirebaseWalletRecord>($"wallets/{accountId:N}", cancellationToken);
        Response.Headers.CacheControl = "no-store";
        return Ok(new
        {
            isNew = wallet is null || wallet.DailyGamesSeenPeriod != period ||
                wallet.DailyGamesSeenRevision != resetRevision
        });
    }

    [HttpPost("api/daily-games/seen")]
    public async Task<IActionResult> Seen(DailyGamesSeenRequest request, CancellationToken cancellationToken)
    {
        var (accountId, _, failure) = await MemberAccountAsync(cancellationToken);
        if (failure is not null) return failure;
        if (request.Period is not { } period || period != DailyGameService.PeriodKey(DateTimeOffset.UtcNow))
            return Conflict(new { detail = "Günlük oyunlar yenilendi; listeyi yeniden yükle." });
        var resetRevision = await games.GetResetRevisionAsync(period, cancellationToken);
        if (request.ResetRevision is { } requestedRevision && requestedRevision != resetRevision)
            return Conflict(new { detail = "Günlük oyun sonuçları sıfırlandı; listeyi yeniden yükle." });
        var path = $"wallets/{accountId:N}";
        await database.TryCreateAsync(path, new FirebaseWalletRecord(), cancellationToken);
        try
        {
            await database.UpdateAsync<FirebaseWalletRecord>(path, wallet =>
            {
                if (period != DailyGameService.PeriodKey(DateTimeOffset.UtcNow))
                    throw new DailyGamesPeriodChangedException();
                wallet.DailyGamesSeenPeriod = period;
                wallet.DailyGamesSeenRevision = resetRevision;
                return wallet;
            }, cancellationToken);
        }
        catch (DailyGamesPeriodChangedException)
        {
            return Conflict(new { detail = "Günlük oyunlar yenilendi; listeyi yeniden yükle." });
        }
        return NoContent();
    }

    [HttpPost("api/daily-games/reset")]
    public async Task<IActionResult> Reset(CancellationToken cancellationToken)
    {
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var accountId) ||
            !await moderation.IsAdministratorAsync(accountId, cancellationToken))
            return Forbid();
        var reset = await games.ResetCurrentPeriodAsync(DateTimeOffset.UtcNow, cancellationToken);
        Response.Headers.CacheControl = "no-store";
        return Ok(new { period = reset.Period, resetRevision = reset.ResetRevision });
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

    [HttpPost("api/daily-games/{game}/hint")]
    public async Task<IActionResult> Hint(string game, DailyGameHintRequest request, CancellationToken cancellationToken)
    {
        var (accountId, _, failure) = await MemberAccountAsync(cancellationToken);
        if (failure is not null) return failure;
        if (request.Practice && !await moderation.IsAdministratorAsync(accountId, cancellationToken)) return Forbid();
        try
        {
            var hint = await games.UseHintAsync(accountId, game, request.StartedAt, request.SudokuCell, request.ZipPath,
                request.Practice, DateTimeOffset.UtcNow, cancellationToken);
            Response.Headers.CacheControl = "no-store";
            return Ok(hint);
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

public sealed record DailyGamesSeenRequest(string? Period, int? ResetRevision = null);
public sealed record DailyGameHintRequest(long StartedAt, int? SudokuCell = null, int[]? ZipPath = null, bool Practice = false);
internal sealed class DailyGamesPeriodChangedException : Exception;
