using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using WatchTogether.Api.Realtime;

namespace WatchTogether.Api.Controllers;

[ApiController]
[Authorize]
[Route("api/pair-games")]
public sealed class PairGameStatsController(GameAnalyticsService gameAnalytics) : ControllerBase
{
    [HttpGet("{game}/players/{playerId:guid}/stats")]
    public async Task<IActionResult> GetPlayerStats(string game, Guid playerId, CancellationToken cancellationToken)
    {
        if (game is not ("backgammon" or "memory-match") || playerId == Guid.Empty)
            return BadRequest(new { detail = "Oyun veya oyuncu geçersiz." });

        var stats = await gameAnalytics.GetPairGameStatsAsync(game, playerId, cancellationToken);
        Response.Headers.CacheControl = "no-store";
        return Ok(stats);
    }
}
