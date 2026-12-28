using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using WatchTogether.Api.Moderation;
using WatchTogether.Api.Realtime;

namespace WatchTogether.Api.Controllers;

[ApiController]
[Authorize]
[Route("api/admin/daily-games")]
public sealed class AdminDailyGamesController(DailyGameService games, ModerationService moderation) : ControllerBase
{
    [HttpGet]
    public async Task<IActionResult> Get(CancellationToken cancellationToken, [FromQuery] string? period = null)
    {
        if (!await CanManage(cancellationToken)) return Forbid();
        Response.Headers.CacheControl = "no-store";
        var nextPeriod = DailyGameService.NextEditablePeriod(games.UtcNow);
        try
        {
            return Ok(new { review = await games.GetScheduledDraftsAsync(period ?? nextPeriod, cancellationToken), nextPeriod });
        }
        catch (DailyGameDraftConflictException exception) { return Conflict(new { detail = exception.Message }); }
    }

    [HttpGet("hint-rules")]
    public async Task<IActionResult> GetHintRules(CancellationToken cancellationToken)
    {
        if (!await CanManage(cancellationToken)) return Forbid();
        Response.Headers.CacheControl = "no-store";
        return Ok(await games.GetHintRulesAsync(cancellationToken));
    }

    [HttpPut("{game}/hint-rules")]
    public async Task<IActionResult> SetHintRules(string game, DailyGameHintRulesRequest request, CancellationToken cancellationToken)
    {
        if (!await CanManage(cancellationToken)) return Forbid();
        if (request.CooldownSeconds is not int cooldown || request.PenaltySeconds is not int penalty)
            return BadRequest(new { detail = "Bekleme ve süre cezası gerekli." });
        var rules = new DailyGameHintRules(cooldown, penalty);
        try
        {
            await games.SetHintRulesAsync(game, rules, cancellationToken);
            return Ok(rules);
        }
        catch (ArgumentException exception) { return BadRequest(new { detail = exception.Message }); }
    }

    [HttpPut("{game}")]
    public async Task<IActionResult> Update(string game, DailyGameDraftRequest request, CancellationToken cancellationToken)
    {
        if (!await CanManage(cancellationToken)) return Forbid();
        if (request.Period is null || request.Revision is null ||
            (request.Approve ? 1 : 0) + (request.Puzzle is null ? 0 : 1) + (request.Difficulty is null ? 0 : 1) != 1)
            return BadRequest(new { detail = "Bir düzenleme, yeniden üretme veya onay işlemi gerekli." });
        try
        {
            return Ok(await games.UpdateDraftAsync(request.Period, game, request.Revision.Value,
                request.Puzzle, request.Difficulty, request.Approve, cancellationToken));
        }
        catch (ArgumentException exception) { return BadRequest(new { detail = exception.Message }); }
        catch (DailyGameDraftConflictException exception) { return Conflict(new { detail = exception.Message }); }
    }

    private async Task<bool> CanManage(CancellationToken cancellationToken) =>
        Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var id) &&
        await moderation.CanAccessAdminMenuAsync(id, "social", cancellationToken);
}

public sealed record DailyGameDraftRequest(string? Period, int? Revision, DailyGamePuzzleRecord? Puzzle, string? Difficulty, bool Approve);
public sealed record DailyGameHintRulesRequest(int? CooldownSeconds, int? PenaltySeconds);
