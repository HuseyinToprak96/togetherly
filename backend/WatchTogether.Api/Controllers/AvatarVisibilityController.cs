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
    IHubContext<RoomHub> hub,
    SocialFeatureSettings features,
    RoomThemeService themes) : ControllerBase
{
    private const int MaximumUploadBytes = AvatarImageValidator.MaximumUploadBytes;
    private const int MaximumRequestBytes = MaximumUploadBytes + 64 * 1024;
    public sealed record AvatarGroupRequest(string? Name, bool? Hidden);
    public sealed record AvatarGroupOrderRequest(string[]? Ids);
    public sealed record RenameAvatarRequest(string? Name);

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
        var hiddenGroups = await avatars.GetHiddenGroupsAsync(cancellationToken);
        var groupOrder = await avatars.GetGroupOrderAsync(cancellationToken);
        return Ok(new
        {
            removed = await avatars.GetRemovedAsync(cancellationToken),
            customAvatars = customAvatars.Values,
            groups = (await avatars.GetGroupsAsync(cancellationToken))
                .OrderBy(group => groupOrder.GetValueOrDefault(group.Key, int.MaxValue))
                .ThenBy(group => group.Key == "general" ? 0 : 1).ThenBy(group => group.Value).ThenBy(group => group.Key)
                .Select(group => new { id = group.Key, name = group.Value, hidden = hiddenGroups.GetValueOrDefault(group.Key) }),
            options = await avatars.GetOptionsAsync(cancellationToken)
        });
    }

    [Authorize]
    [HttpPut("api/admin/avatar-groups/order")]
    public async Task<IActionResult> SetGroupOrder(AvatarGroupOrderRequest request, CancellationToken cancellationToken)
    {
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var accountId) ||
            !await moderation.CanAccessAdminMenuAsync(accountId, "avatars", cancellationToken)) return Forbid();
        await features.ChangeGate.WaitAsync(cancellationToken);
        try
        {
            var groups = await avatars.GetGroupsAsync(cancellationToken);
            if (request.Ids is null || request.Ids.Length != groups.Count ||
                request.Ids.Any(id => id is null || !groups.ContainsKey(id)) ||
                request.Ids.Distinct(StringComparer.Ordinal).Count() != groups.Count)
                return BadRequest(new { detail = "Grup listesi değişti. Sayfayı yenileyip tekrar deneyin." });
            await avatars.SaveGroupOrderAsync(request.Ids, cancellationToken);
        }
        finally { features.ChangeGate.Release(); }
        await hub.Clients.All.SendAsync("avatarSettingsChanged", cancellationToken);
        return NoContent();
    }

    [Authorize]
    [HttpPost("api/admin/avatar-groups")]
    public Task<IActionResult> AddGroup(AvatarGroupRequest request, CancellationToken cancellationToken) =>
        SaveGroup(Guid.NewGuid().ToString("N"), request, false, cancellationToken);

    [Authorize]
    [HttpPut("api/admin/avatar-groups/{id}")]
    public Task<IActionResult> RenameGroup(string id, AvatarGroupRequest request, CancellationToken cancellationToken) =>
        SaveGroup(id, request, true, cancellationToken);

    private async Task<IActionResult> SaveGroup(string id, AvatarGroupRequest request, bool existing, CancellationToken cancellationToken)
    {
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var accountId) ||
            !await moderation.CanAccessAdminMenuAsync(accountId, "avatars", cancellationToken)) return Forbid();
        var name = request.Name?.Trim();
        if (name is null || name.Length is < 2 or > 30)
            return BadRequest(new { detail = "Grup adı 2-30 karakter olmalı." });
        var hidden = request.Hidden ?? false;
        await features.ChangeGate.WaitAsync(cancellationToken);
        try
        {
            var groups = await avatars.GetGroupsAsync(cancellationToken);
            if (existing && !groups.ContainsKey(id)) return NotFound(new { detail = "Avatar grubu bulunamadı." });
            if (groups.Any(group => group.Key != id && string.Equals(group.Value, name, StringComparison.OrdinalIgnoreCase)))
                return Conflict(new { detail = "Bu isimde bir avatar grubu zaten var." });
            await avatars.SaveGroupAsync(id, name, cancellationToken);
            await avatars.SaveGroupHiddenAsync(id, hidden, cancellationToken);
        }
        finally { features.ChangeGate.Release(); }
        await hub.Clients.All.SendAsync("avatarSettingsChanged", cancellationToken);
        return Ok(new { id, name, hidden });
    }

    [Authorize]
    [HttpPut("api/admin/avatars/{avatarId}/settings")]
    public async Task<IActionResult> SetOptions(string avatarId, AvatarPresentationOptions request, CancellationToken cancellationToken)
    {
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var accountId) ||
            !await moderation.CanAccessAdminMenuAsync(accountId, "avatars", cancellationToken)) return Forbid();
        if (request.Price is < 0 or > 1000000)
            return BadRequest(new { detail = "Avatar fiyatı 0 ile 1.000.000 altın arasında olmalı." });
        await features.ChangeGate.WaitAsync(cancellationToken);
        try
        {
            if (!await avatars.IsSelectableAsync(avatarId, cancellationToken))
                return BadRequest(new { detail = "Seçilen avatar geçersiz veya kaldırılmış." });
            if (request.GroupId is null || !(await avatars.GetGroupsAsync(cancellationToken)).ContainsKey(request.GroupId))
                return BadRequest(new { detail = "Geçerli bir avatar grubu seç." });
            if (request.ThemeId is not null && !(await themes.GetAsync(cancellationToken)).Themes.Any(theme => theme.Id == request.ThemeId))
                return BadRequest(new { detail = "Geçerli bir oda teması seç." });
            await avatars.SaveOptionsAsync(avatarId, request, cancellationToken);
        }
        finally { features.ChangeGate.Release(); }
        await hub.Clients.All.SendAsync("avatarSettingsChanged", cancellationToken);
        return Ok(request);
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
            !await moderation.CanAccessAdminMenuAsync(accountId, "avatars", cancellationToken)) return Forbid();

        name = name.Trim();
        if (name.Length is < 2 or > 30)
            return BadRequest(new { detail = "Avatar adı 2-30 karakter olmalı." });
        if (image is null || image.Length == 0 || image.Length > MaximumUploadBytes)
            return BadRequest(new { detail = "En fazla 1 MB PNG, JPEG veya WebP biçiminde geçerli bir görsel seç." });

        await using var stream = new MemoryStream((int)image.Length);
        await image.CopyToAsync(stream, cancellationToken);
        var bytes = stream.ToArray();
        if (!AvatarImageValidator.TryGetContentType(bytes, out var contentType))
            return BadRequest(new { detail = "Dosya geçerli bir PNG, JPEG veya WebP görseli olmalı ve en fazla 2048×2048 piksel olmalı." });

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

        await hub.Clients.All.SendAsync("avatarSettingsChanged", cancellationToken);
        Response.Headers.CacheControl = "no-store";
        return CreatedAtAction(nameof(GetCustomAvatarImage), new { avatarId = metadata.Id }, new { metadata.Id, metadata.Name });
    }

    [Authorize]
    [HttpPut("api/admin/avatars/{avatarId}/name")]
    public async Task<IActionResult> Rename(string avatarId, RenameAvatarRequest request, CancellationToken cancellationToken)
    {
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var accountId) ||
            !await moderation.CanAccessAdminMenuAsync(accountId, "avatars", cancellationToken)) return Forbid();

        var name = request.Name?.Trim();
        if (name is null || name.Length is < 2 or > 30)
            return BadRequest(new { detail = "Avatar adı 2-30 karakter olmalı." });

        await features.ChangeGate.WaitAsync(cancellationToken);
        CustomAvatarMetadata? metadata;
        try { metadata = await avatars.RenameCustomAvatarAsync(avatarId, name, cancellationToken); }
        finally { features.ChangeGate.Release(); }
        if (metadata is null) return NotFound(new { detail = "Yüklenen avatar bulunamadı." });

        await hub.Clients.All.SendAsync("avatarSettingsChanged", cancellationToken);
        Response.Headers.CacheControl = "no-store";
        return Ok(new { metadata.Id, metadata.Name });
    }

    [Authorize]
    [HttpDelete("api/admin/avatars/{avatarId}")]
    public async Task<IActionResult> Remove(string avatarId, CancellationToken cancellationToken)
    {
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var accountId) ||
            !await moderation.CanAccessAdminMenuAsync(accountId, "avatars", cancellationToken)) return Forbid();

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
