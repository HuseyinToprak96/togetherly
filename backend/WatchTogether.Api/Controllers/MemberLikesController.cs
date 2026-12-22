using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using WatchTogether.Api.Realtime;
using WatchTogether.Infrastructure.Persistence;

namespace WatchTogether.Api.Controllers;

[ApiController]
[Authorize]
[Route("api/member-likes")]
public sealed class MemberLikesController(FirebaseRealtimeDatabase db) : ControllerBase
{
    [HttpGet("me")]
    public async Task<IActionResult> Me(CancellationToken cancellationToken)
    {
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var accountId))
            return Unauthorized();
        var likes = await new MemberLikes(db).GetAsync(accountId, cancellationToken);
        Response.Headers.CacheControl = "no-store";
        return Ok(new MemberLikeCount(likes.Likers.Count));
    }
}

public sealed record MemberLikeCount(int Count);
