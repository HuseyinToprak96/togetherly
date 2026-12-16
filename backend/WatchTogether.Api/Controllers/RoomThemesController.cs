using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.SignalR;
using WatchTogether.Api.Hubs;
using WatchTogether.Api.Moderation;
using WatchTogether.Api.Realtime;
using WatchTogether.Infrastructure.Persistence;

namespace WatchTogether.Api.Controllers;

[ApiController]
public sealed class RoomThemesController(
    RoomThemeService themes,
    FirebaseRealtimeDatabase database,
    ModerationService moderation,
    RoomPresence presence,
    IHubContext<RoomHub> hub,
    SocialFeatureSettings features,
    RoomActivityPayments payments,
    GoldWalletService wallet) : ControllerBase
{
    private const int MaximumUploadBytes = 256 * 1024;
    private const int MaximumRequestBytes = MaximumUploadBytes + 64 * 1024;
    private async Task<bool> IsAdmin(CancellationToken cancellationToken) =>
        Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var id) &&
        await moderation.CanAccessAdminMenuAsync(id, "room-themes", cancellationToken);

    [HttpGet("api/room-themes")]
    public async Task<IActionResult> Get(CancellationToken cancellationToken)
    {
        Response.Headers.CacheControl = "no-store";
        return Ok(await themes.GetAsync(cancellationToken));
    }

    [HttpGet("api/room-themes/{id}/image")]
    public async Task<IActionResult> Image(string id, CancellationToken cancellationToken)
    {
        var result = await themes.GetImageAsync(id, cancellationToken);
        if (result is null) return NotFound();
        Response.Headers.CacheControl = "public, max-age=300";
        return File(Convert.FromBase64String(result.Value.Image), result.Value.Theme.ContentType!);
    }

    [Authorize]
    [HttpPut("api/admin/room-themes/enabled")]
    public async Task<IActionResult> SetEnabled(ThemeEnabledRequest request, CancellationToken cancellationToken)
    {
        if (!await IsAdmin(cancellationToken) &&
            (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var accountId) ||
             !await moderation.CanAccessAdminMenuAsync(accountId, "buttons", cancellationToken))) return Forbid();
        await themes.ChangeGate.WaitAsync(cancellationToken);
        try
        {
            await themes.SetEnabledAsync(request.Enabled, cancellationToken);
            await hub.Clients.All.SendAsync("roomThemeCatalogChanged", cancellationToken);
            return Ok(await themes.GetAsync(cancellationToken));
        }
        finally { themes.ChangeGate.Release(); }
    }

    [Authorize]
    [HttpPost("api/admin/room-themes")]
    [Consumes("multipart/form-data")]
    [RequestSizeLimit(MaximumRequestBytes)]
    [RequestFormLimits(MultipartBodyLengthLimit = MaximumRequestBytes)]
    public async Task<IActionResult> Add([FromForm] string? name, [FromForm] IFormFile? image, CancellationToken cancellationToken)
    {
        if (!await IsAdmin(cancellationToken)) return Forbid();
        name = name?.Trim();
        if (name is null || name.Length is < 2 or > 30)
            return BadRequest(new { detail = "Tema adı 2-30 karakter olmalı." });
        if (image is null || image.Length == 0 || image.Length > MaximumUploadBytes)
            return BadRequest(new { detail = "En fazla 256 KB PNG, JPEG veya WebP görseli seç." });
        await using var stream = new MemoryStream((int)image.Length);
        await image.CopyToAsync(stream, cancellationToken);
        var bytes = stream.ToArray();
        if (!AvatarImageValidator.TryGetContentType(bytes, out var contentType))
            return BadRequest(new { detail = "Görsel PNG, JPEG veya WebP ve en fazla 1024×1024 piksel olmalı." });

        await themes.ChangeGate.WaitAsync(cancellationToken);
        try
        {
            RoomTheme theme;
            try { theme = await themes.AddAsync(name, contentType, bytes, cancellationToken); }
            catch (ArgumentException e) { return BadRequest(new { detail = e.Message }); }
            await hub.Clients.All.SendAsync("roomThemeCatalogChanged", cancellationToken);
            return Ok(theme);
        }
        finally { themes.ChangeGate.Release(); }
    }

    [Authorize]
    [HttpDelete("api/admin/room-themes/{id}")]
    public async Task<IActionResult> Remove(string id, CancellationToken cancellationToken)
    {
        if (!await IsAdmin(cancellationToken)) return Forbid();
        await themes.ChangeGate.WaitAsync(cancellationToken);
        try
        {
            if (!await themes.RemoveAsync(id, cancellationToken)) return NotFound();
            await hub.Clients.All.SendAsync("roomThemeCatalogChanged", cancellationToken);
            return NoContent();
        }
        finally { themes.ChangeGate.Release(); }
    }

    [Authorize]
    [HttpPut("api/admin/room-themes/{id}/settings")]
    public async Task<IActionResult> SetOptions(string id, RoomThemeSettings request, CancellationToken cancellationToken)
    {
        if (!await IsAdmin(cancellationToken)) return Forbid();
        if (request.Price is < 0 or > 1000000 || request.Order is < 0 or > 1000000)
            return BadRequest(new { detail = "Fiyat ve sıra 0 ile 1.000.000 arasında olmalı." });
        await themes.ChangeGate.WaitAsync(cancellationToken);
        try
        {
            if (!(await themes.GetAsync(cancellationToken)).Themes.Any(theme => theme.Id == id)) return NotFound();
            await themes.SetOptionsAsync(id, request, cancellationToken);
            await hub.Clients.All.SendAsync("roomThemeCatalogChanged", cancellationToken);
            return Ok(await themes.GetAsync(cancellationToken));
        }
        finally { themes.ChangeGate.Release(); }
    }

    [Authorize]
    [HttpGet("api/rooms/{roomId:guid}/theme-price/{themeId}")]
    public async Task<IActionResult> Quote(Guid roomId, string themeId, CancellationToken cancellationToken)
    {
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var accountId)) return Forbid();
        await features.ChangeGate.WaitAsync(cancellationToken);
        try
        {
            await themes.ChangeGate.WaitAsync(cancellationToken);
            try
            {
                var room = await database.GetAsync<FirebaseRoomRecord>($"rooms/{roomId:N}", cancellationToken);
                if (room is null || !CanManage(room, accountId)) return Forbid();
                var catalog = await themes.GetAsync(cancellationToken);
                if (!catalog.Enabled) return Conflict(new { detail = "Tema seçimi yönetici tarafından kapatıldı." });
                if (!catalog.Themes.Any(theme => theme.Id == themeId)) return NotFound();
                return Ok(new { price = await payments.QuoteAsync(roomId, $"theme-{themeId}", moderation.IsAdmin(accountId)) });
            }
            finally { themes.ChangeGate.Release(); }
        }
        finally { features.ChangeGate.Release(); }
    }

    [Authorize]
    [HttpPut("api/rooms/{roomId:guid}/theme")]
    public async Task<IActionResult> Select(Guid roomId, ThemeSelectionRequest request, CancellationToken cancellationToken)
    {
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var accountId)) return Forbid();
        await features.ChangeGate.WaitAsync(cancellationToken);
        try
        {
            var live = presence.ForRoom(roomId);
            if (live is not null) await live.ActivityChange.WaitAsync(cancellationToken);
            try
            {
                await themes.ChangeGate.WaitAsync(cancellationToken);
                try
                {
                    var catalog = await themes.GetAsync(cancellationToken);
                    if (!catalog.Enabled) return Conflict(new { detail = "Tema seçimi yönetici tarafından kapatıldı." });
                    if (request.ThemeId is not null && !catalog.Themes.Any(theme => theme.Id == request.ThemeId))
                        return BadRequest(new { detail = "Bu tema artık seçilemiyor." });
                    var existing = await database.GetAsync<FirebaseRoomRecord>($"rooms/{roomId:N}", cancellationToken);
                    if (existing is null || !CanManage(existing, accountId)) return Forbid();
                    if (request.ThemeId is not null)
                    {
                        var activity = $"theme-{request.ThemeId}";
                        var price = await payments.QuoteAsync(roomId, activity, moderation.IsAdmin(accountId));
                        if (request.ExpectedPrice != price)
                            return Conflict(new { detail = "Tema ücreti değişti; güncel ücreti onaylayıp tekrar dene." });
                        try { await payments.PurchaseAsync(roomId, activity, accountId, moderation.IsAdmin(accountId), price); }
                        catch (GoldWalletInsufficientFundsException e) { return StatusCode(402, new { detail = e.Message }); }
                        catch (GoldTransactionConflictException e) { return Conflict(new { detail = e.Message }); }
                        if (price > 0) await hub.Clients.Group(RoomHub.AccountGroup(accountId)).SendAsync("walletBalanceChanged", await wallet.GetBalanceAsync(accountId), cancellationToken);
                    }
                    var updated = false;
                    try
                    {
                        await database.UpdateAsync<FirebaseRoomRecord>($"rooms/{roomId:N}", room =>
                        {
                            updated = false;
                            if (!CanManage(room, accountId)) return room;
                            room.ThemeId = request.ThemeId;
                            updated = true;
                            return room;
                        }, cancellationToken);
                    }
                    catch (KeyNotFoundException) { return NotFound(); }
                    if (!updated) return Forbid();
                    await hub.Clients.Group($"room:{roomId}").SendAsync("roomThemeChanged", request.ThemeId, cancellationToken);
                    return Ok(new { themeId = request.ThemeId });
                }
                finally { themes.ChangeGate.Release(); }
            }
            finally { if (live is not null) live.ActivityChange.Release(); }
        }
        finally { features.ChangeGate.Release(); }
    }

    private static bool CanManage(FirebaseRoomRecord room, Guid accountId) =>
        !room.IsClosed && room.OwnerAccountId is not null && !room.KickedAccountIds.Contains(accountId) &&
        (room.OwnerAccountId == accountId || room.IsAcceptedPairParticipant(accountId) ||
         !room.IsOneToOne && room.Permissions.Any(p => p.AccountId == accountId && (p.CanInvite || p.CanKick)));
}

public sealed record ThemeEnabledRequest(bool Enabled);
public sealed record ThemeSelectionRequest(string? ThemeId, int? ExpectedPrice);
