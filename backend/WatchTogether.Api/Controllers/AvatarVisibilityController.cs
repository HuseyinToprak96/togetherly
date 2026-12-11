using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.SignalR;
using WatchTogether.Api.Hubs;
using WatchTogether.Api.Moderation;
using WatchTogether.Api.Realtime;
using WatchTogether.Domain.Entities;

namespace WatchTogether.Api.Controllers;

[ApiController]
public sealed class AvatarVisibilityController(
    AvatarVisibilityService avatars,
    ModerationService moderation,
    IHubContext<RoomHub> hub) : ControllerBase
{
    private const int MaximumUploadBytes = 256 * 1024;
    private const int MaximumRequestBytes = MaximumUploadBytes + 64 * 1024;

    [HttpGet("api/avatars/removed")]
    public async Task<IActionResult> Get(CancellationToken cancellationToken)
    {
        Response.Headers.CacheControl = "no-store";
        return Ok(await avatars.GetRemovedAsync(cancellationToken));
    }

    [HttpGet("api/avatars/catalog")]
    public async Task<IActionResult> GetCatalog(CancellationToken cancellationToken)
    {
        Response.Headers.CacheControl = "no-store";
        var customAvatars = await avatars.GetCustomAvatarsAsync(cancellationToken);
        return Ok(new
        {
            removed = await avatars.GetRemovedAsync(cancellationToken),
            customAvatars = customAvatars.Values
        });
    }

    [HttpGet("api/avatars/custom/{avatarId}/image")]
    public async Task<IActionResult> GetCustomAvatarImage(string avatarId, CancellationToken cancellationToken)
    {
        var metadata = await avatars.GetCustomAvatarAsync(avatarId, cancellationToken);
        if (metadata is null) return NotFound();
        var image = await avatars.GetCustomAvatarImageAsync(avatarId, cancellationToken);
        if (image is null) return NotFound();

        Response.Headers.CacheControl = "public, max-age=300";
        return File(Convert.FromBase64String(image), metadata.ContentType);
    }

    [Authorize]
    [HttpPost("api/admin/avatars")]
    [Consumes("multipart/form-data")]
    [RequestSizeLimit(MaximumRequestBytes)]
    [RequestFormLimits(MultipartBodyLengthLimit = MaximumRequestBytes)]
    public async Task<IActionResult> Add(
        [FromForm] string name,
        [FromForm] IFormFile? image,
        CancellationToken cancellationToken)
    {
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var accountId) ||
            !moderation.IsAdmin(accountId)) return Forbid();

        name = name.Trim();
        if (name.Length is < 2 or > 30)
            return BadRequest(new { detail = "Avatar adı 2-30 karakter olmalı." });
        if (image is null || image.Length == 0 || image.Length > MaximumUploadBytes)
            return BadRequest(new { detail = "PNG, JPEG veya WebP biçiminde geçerli bir görsel seç." });

        await using var stream = new MemoryStream((int)image.Length);
        await image.CopyToAsync(stream, cancellationToken);
        var bytes = stream.ToArray();
        if (!AvatarImageValidator.TryGetContentType(bytes, out var contentType))
            return BadRequest(new { detail = "Dosya geçerli bir PNG, JPEG veya WebP görseli olmalı ve en fazla 1024×1024 piksel olmalı." });

        CustomAvatarMetadata metadata;
        try
        {
            metadata = await avatars.AddCustomAvatarAsync(
                name,
                contentType,
                Convert.ToBase64String(bytes),
                cancellationToken);
        }
        catch (AvatarVisibilityService.CustomAvatarLimitException e)
        {
            return BadRequest(new { detail = e.Message });
        }

        Response.Headers.CacheControl = "no-store";
        return CreatedAtAction(nameof(GetCustomAvatarImage), new { avatarId = metadata.Id }, new { metadata.Id, metadata.Name });
    }

    [Authorize]
    [HttpDelete("api/admin/avatars/{avatarId}")]
    public async Task<IActionResult> Remove(string avatarId, CancellationToken cancellationToken)
    {
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var accountId) ||
            !moderation.IsAdmin(accountId)) return Forbid();

        if (AvatarCatalog.IsSelectable(avatarId))
        {
            await avatars.RemoveAsync(avatarId, cancellationToken);
            await avatars.ResetAccountsAsync(avatarId, cancellationToken);
        }
        else if (!await avatars.RemoveCustomAvatarAsync(avatarId, cancellationToken))
        {
            return BadRequest(new { detail = "Varsayılan veya bilinmeyen avatar kaldırılamaz." });
        }

        await hub.Clients.All.SendAsync("avatarRemoved", avatarId, cancellationToken);
        Response.Headers.CacheControl = "no-store";
        return Ok(await avatars.GetRemovedAsync(cancellationToken));
    }
}
