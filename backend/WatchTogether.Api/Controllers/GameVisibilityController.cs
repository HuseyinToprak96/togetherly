using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.SignalR;
using WatchTogether.Api.Hubs;
using WatchTogether.Api.Moderation;
using WatchTogether.Api.Realtime;

namespace WatchTogether.Api.Controllers;

[ApiController]
public sealed class GameVisibilityController(
    GameVisibilityService games,
    SocialFeatureSettings features,
    ModerationService moderation,
    IHubContext<RoomHub> hub) : ControllerBase
{
    [HttpGet("api/games/visibility")]
    public async Task<IActionResult> Get(CancellationToken cancellationToken)
    {
        Response.Headers.CacheControl = "no-store";
        return Ok(await games.GetAsync(cancellationToken));
    }

    [HttpGet("api/games/room-visibility")]
    public async Task<IActionResult> GetRoomVisibility(CancellationToken cancellationToken)
    {
        Response.Headers.CacheControl = "no-store";
        return Ok(await games.GetRoomVisibilityAsync(cancellationToken));
    }

    [Authorize]
    [HttpPut("api/admin/games/{game}/room-visibility")]
    public async Task<IActionResult> SetRoomVisibility(
        string game, PrivateGameRoomVisibilityRequest request, CancellationToken cancellationToken)
    {
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var accountId) ||
            !await CanManageGamesAsync(accountId, cancellationToken)) return Forbid();
        if (!GameVisibilityService.IsPrivateGame(game) ||
            request.Pair is null || request.PublicGroup is null || request.PrivateGroup is null)
            return BadRequest(new { detail = "Geçerli oyun ve oda türü seçimleri belirtilmeli." });
        var visibility = new PrivateGameRoomVisibility(request.Pair.Value, request.PublicGroup.Value, request.PrivateGroup.Value);
        await features.ChangeGate.WaitAsync(cancellationToken);
        try
        {
            visibility = await games.SetRoomVisibilityAsync(game, visibility, cancellationToken);
            await hub.Clients.All.SendAsync("gameVisibilityChanged", cancellationToken);
            return Ok(visibility);
        }
        finally { features.ChangeGate.Release(); }
    }

    [Authorize]
    [HttpGet("api/admin/games/tariffs")]
    public async Task<IActionResult> GetTariffs(CancellationToken cancellationToken)
    {
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var accountId) ||
            !await CanManageGamesAsync(accountId, cancellationToken)) return Forbid();
        Response.Headers.CacheControl = "no-store";
        return Ok(await features.GetPrivateTeamGameTariffsAsync(cancellationToken));
    }

    [Authorize]
    [HttpPut("api/admin/games/tariffs")]
    public async Task<IActionResult> SetTariffs(PrivateTeamGameTariffsRequest request, CancellationToken cancellationToken)
    {
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var accountId) ||
            !await CanManageGamesAsync(accountId, cancellationToken)) return Forbid();
        if (request.Batak is null || request.Pisti is null || request.DrawGuess is null ||
            request.TeamQuiz is null || request.TeamLudo is null || request.WordChain is null)
            return BadRequest(new { detail = "Tüm takım oyunu ücretleri belirtilmeli." });
        var tariffs = new PrivateTeamGameTariffs(request.Batak.Value, request.Pisti.Value, request.DrawGuess.Value,
            request.TeamQuiz.Value, request.TeamLudo.Value, request.WordChain.Value);
        if (new[] { tariffs.Batak, tariffs.Pisti, tariffs.DrawGuess, tariffs.TeamQuiz, tariffs.TeamLudo, tariffs.WordChain }
                .Any(price => price is < 0 or > 1000000))
            return BadRequest(new { detail = "Ücretler 0 ile 1000000 arasında olmalı." });

        await features.ChangeGate.WaitAsync(cancellationToken);
        try
        {
            await features.SetPrivateTeamGameTariffsAsync(tariffs, cancellationToken);
            await hub.Clients.All.SendAsync("socialFeaturesChanged", cancellationToken);
            return Ok(tariffs);
        }
        finally { features.ChangeGate.Release(); }
    }

    [Authorize]
    [HttpPut("api/admin/games/{game}/visibility")]
    public async Task<IActionResult> Set(string game, GameVisibilityRequest request, CancellationToken cancellationToken)
    {
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var accountId) ||
            !await CanManageGamesAsync(accountId, cancellationToken)) return Forbid();
        if (!GameVisibilityService.IsKnown(game) || request.Visible is null)
            return BadRequest(new { detail = "Geçersiz oyun veya görünürlük değeri." });

        cancellationToken.ThrowIfCancellationRequested();
        await games.SetAsync(game, request.Visible.Value);
        await hub.Clients.All.SendAsync("gameVisibilityChanged");
        Response.Headers.CacheControl = "no-store";
        return Ok(await games.GetAsync(cancellationToken));
    }

    private async Task<bool> CanManageGamesAsync(Guid accountId, CancellationToken cancellationToken) =>
        await moderation.CanAccessAdminMenuAsync(accountId, "games", cancellationToken) ||
        await moderation.CanAccessAdminMenuAsync(accountId, "buttons", cancellationToken);
}

public sealed record GameVisibilityRequest(bool? Visible);
public sealed record PrivateGameRoomVisibilityRequest(bool? Pair, bool? PublicGroup, bool? PrivateGroup);
public sealed record PrivateTeamGameTariffsRequest(
    int? Batak,
    int? Pisti,
    int? DrawGuess,
    int? TeamQuiz,
    int? TeamLudo,
    int? WordChain);
