using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using WatchTogether.Api.Moderation;
using WatchTogether.Api.Realtime;

namespace WatchTogether.Api.Controllers;

[ApiController]
[Authorize]
[Route("api/admin/taboo-cards")]
public sealed class AdminTabooCardsController(TabooCardService cards, ModerationService moderation) : ControllerBase
{
    private async Task<bool> IsAdmin(CancellationToken cancellationToken) =>
        Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var accountId) &&
        await moderation.CanAccessAdminMenuAsync(accountId, "games", cancellationToken);

    [HttpGet]
    public async Task<IActionResult> Get(CancellationToken cancellationToken)
    {
        if (!await IsAdmin(cancellationToken)) return Forbid();
        Response.Headers.CacheControl = "no-store";
        return Ok(await cards.GetAsync(cancellationToken));
    }

    [HttpPost]
    public async Task<IActionResult> Create(TabooCardRequest request, CancellationToken cancellationToken) =>
        await Save(null, request, cancellationToken);

    [HttpPut("{id}")]
    public async Task<IActionResult> Update(string id, TabooCardRequest request, CancellationToken cancellationToken) =>
        await Save(id, request, cancellationToken);

    private async Task<IActionResult> Save(string? id, TabooCardRequest request, CancellationToken cancellationToken)
    {
        if (!await IsAdmin(cancellationToken)) return Forbid();
        try { await cards.SaveAsync(id, request.Word, request.ForbiddenWords, cancellationToken); }
        catch (ArgumentException exception) { return BadRequest(new { detail = exception.Message }); }
        catch (KeyNotFoundException exception) { return NotFound(new { detail = exception.Message }); }
        return NoContent();
    }

    [HttpDelete("{id}")]
    public async Task<IActionResult> Delete(string id, CancellationToken cancellationToken)
    {
        if (!await IsAdmin(cancellationToken)) return Forbid();
        try { await cards.DeleteAsync(id, cancellationToken); }
        catch (ArgumentException exception) { return BadRequest(new { detail = exception.Message }); }
        catch (KeyNotFoundException exception) { return NotFound(new { detail = exception.Message }); }
        return NoContent();
    }
}

public sealed record TabooCardRequest(string? Word, string[]? ForbiddenWords);
