using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using WatchTogether.Api.Realtime;
using WatchTogether.Application.Contracts;
using WatchTogether.Infrastructure.Persistence;

namespace WatchTogether.Api.Controllers;

[ApiController]
[Authorize]
[Route("api/playlists")]
public sealed class PlaylistsController(
    FirebaseRealtimeDatabase database,
    IRoomService rooms) : ControllerBase
{
    private const int MaximumTracks = 500;

    [HttpGet("mine")]
    public async Task<ActionResult<IReadOnlyList<PlaylistDto>>> GetMine()
    {
        if (!TryGetAccountId(out var accountId)) return Unauthorized();
        var records = await database.GetAsync<Dictionary<string, FirebasePlaylistRecord>>(UserPath(accountId));
        return Ok(ToDtos(records, false));
    }

    [HttpPost("mine")]
    public async Task<ActionResult<PlaylistDto>> CreateMine(CreatePlaylistRequest request)
    {
        if (!TryGetAccountId(out var accountId)) return Unauthorized();
        return await CreateAsync(UserPath(accountId), request, false);
    }

    [HttpDelete("mine/{playlistId:guid}")]
    public async Task<IActionResult> DeleteMine(Guid playlistId)
    {
        if (!TryGetAccountId(out var accountId)) return Unauthorized();
        return await DeleteAsync(UserPlaylistPath(accountId, playlistId));
    }

    [HttpPost("mine/{playlistId:guid}/tracks")]
    public async Task<ActionResult<PlaylistDto>> AddTrackToMine(Guid playlistId, AddPlaylistTrackRequest request)
    {
        if (!TryGetAccountId(out var accountId)) return Unauthorized();
        return await AddTrackAsync(UserPlaylistPath(accountId, playlistId), request, false);
    }

    [HttpDelete("mine/{playlistId:guid}/tracks/{trackId:guid}")]
    public async Task<ActionResult<PlaylistDto>> RemoveTrackFromMine(Guid playlistId, Guid trackId)
    {
        if (!TryGetAccountId(out var accountId)) return Unauthorized();
        return await RemoveTrackAsync(UserPlaylistPath(accountId, playlistId), trackId, false);
    }

    [HttpGet("rooms/{roomId:guid}")]
    public async Task<ActionResult<IReadOnlyList<PlaylistDto>>> GetRoom(Guid roomId)
    {
        if (!TryGetAccountId(out var accountId)) return Unauthorized();
        if (!await CanAccessRoomPlaylistAsync(roomId, accountId)) return NotFound();
        var records = await database.GetAsync<Dictionary<string, FirebasePlaylistRecord>>(RoomPath(roomId));
        return Ok(ToDtos(records, true));
    }

    [HttpPost("rooms/{roomId:guid}")]
    public async Task<ActionResult<PlaylistDto>> CreateRoom(Guid roomId, CreatePlaylistRequest request)
    {
        if (!TryGetAccountId(out var accountId)) return Unauthorized();
        if (!await CanAccessRoomPlaylistAsync(roomId, accountId)) return NotFound();
        return await CreateAsync(RoomPath(roomId), request, true);
    }

    [HttpDelete("rooms/{roomId:guid}/{playlistId:guid}")]
    public async Task<IActionResult> DeleteRoom(Guid roomId, Guid playlistId)
    {
        if (!TryGetAccountId(out var accountId)) return Unauthorized();
        if (!await CanAccessRoomPlaylistAsync(roomId, accountId)) return NotFound();
        return await DeleteAsync(RoomPlaylistPath(roomId, playlistId));
    }

    [HttpPost("rooms/{roomId:guid}/{playlistId:guid}/tracks")]
    public async Task<ActionResult<PlaylistDto>> AddTrackToRoom(Guid roomId, Guid playlistId, AddPlaylistTrackRequest request)
    {
        if (!TryGetAccountId(out var accountId)) return Unauthorized();
        if (!await CanAccessRoomPlaylistAsync(roomId, accountId)) return NotFound();
        return await AddTrackAsync(RoomPlaylistPath(roomId, playlistId), request, true);
    }

    [HttpDelete("rooms/{roomId:guid}/{playlistId:guid}/tracks/{trackId:guid}")]
    public async Task<ActionResult<PlaylistDto>> RemoveTrackFromRoom(Guid roomId, Guid playlistId, Guid trackId)
    {
        if (!TryGetAccountId(out var accountId)) return Unauthorized();
        if (!await CanAccessRoomPlaylistAsync(roomId, accountId)) return NotFound();
        return await RemoveTrackAsync(RoomPlaylistPath(roomId, playlistId), trackId, true);
    }

    private async Task<ActionResult<PlaylistDto>> CreateAsync(string parentPath, CreatePlaylistRequest request, bool isRoomPlaylist)
    {
        var name = request.Name?.Trim();
        if (string.IsNullOrWhiteSpace(name) || name.Length > 60)
            return BadRequest(new { detail = "Playlist adı 1-60 karakter arasında olmalı." });
        var now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        var playlist = new FirebasePlaylistRecord
        {
            Id = Guid.NewGuid(),
            Name = name,
            CreatedBy = User.FindFirstValue(ClaimTypes.Name) ?? "Üye",
            CreatedAt = now,
            UpdatedAt = now
        };
        if (!await database.TryCreateAsync($"{parentPath}/{playlist.Id:N}", playlist))
            return Conflict(new { detail = "Playlist oluşturulamadı. Tekrar dene." });
        return Ok(ToDto(playlist, isRoomPlaylist));
    }

    private async Task<IActionResult> DeleteAsync(string path)
    {
        if (await database.GetAsync<FirebasePlaylistRecord>(path) is null) return NotFound();
        await database.DeleteAsync(path);
        return NoContent();
    }

    private async Task<ActionResult<PlaylistDto>> AddTrackAsync(
        string path,
        AddPlaylistTrackRequest request,
        bool isRoomPlaylist)
    {
        if (!Uri.TryCreate(request.Url?.Trim(), UriKind.Absolute, out var uri) || uri.Scheme != Uri.UriSchemeHttps)
            return BadRequest(new { detail = "Playlist'e HTTPS bağlantısı eklemelisin." });
        var title = request.Title?.Trim();
        if (string.IsNullOrWhiteSpace(title))
            return BadRequest(new { detail = "Şarkı adı boş olamaz." });

        var track = new PlaylistTrackDto(
            Guid.NewGuid(),
            uri.ToString(),
            title[..Math.Min(title.Length, 200)],
            Clean(request.Author, 100),
            Clean(request.Provider, 40) ?? "Bilinmeyen",
            User.FindFirstValue(ClaimTypes.Name) ?? "Üye",
            DateTimeOffset.UtcNow.ToUnixTimeMilliseconds());

        var full = false;
        FirebasePlaylistRecord updated;
        try
        {
            updated = await database.UpdateAsync<FirebasePlaylistRecord>(path, playlist =>
            {
                if (playlist.Tracks.Count >= MaximumTracks)
                {
                    full = true;
                    return playlist;
                }
                playlist.Tracks.Add(track);
                playlist.UpdatedAt = track.AddedAt;
                return playlist;
            });
        }
        catch (KeyNotFoundException) { return NotFound(); }

        if (full) return Conflict(new { detail = "Bir playlist'te en fazla 500 şarkı olabilir." });
        return Ok(ToDto(updated, isRoomPlaylist));
    }

    private async Task<ActionResult<PlaylistDto>> RemoveTrackAsync(string path, Guid trackId, bool isRoomPlaylist)
    {
        var removed = false;
        FirebasePlaylistRecord updated;
        try
        {
            updated = await database.UpdateAsync<FirebasePlaylistRecord>(path, playlist =>
            {
                removed = playlist.Tracks.RemoveAll(track => track.Id == trackId) > 0;
                if (removed) playlist.UpdatedAt = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
                return playlist;
            });
        }
        catch (KeyNotFoundException) { return NotFound(); }
        return removed ? Ok(ToDto(updated, isRoomPlaylist)) : NotFound();
    }

    private static IReadOnlyList<PlaylistDto> ToDtos(Dictionary<string, FirebasePlaylistRecord>? records, bool isRoomPlaylist) =>
        (records?.Values.AsEnumerable() ?? Enumerable.Empty<FirebasePlaylistRecord>())
            .OrderByDescending(playlist => playlist.UpdatedAt)
            .Select(playlist => ToDto(playlist, isRoomPlaylist))
            .ToArray();

    private static PlaylistDto ToDto(FirebasePlaylistRecord playlist, bool isRoomPlaylist) =>
        new(playlist.Id, playlist.Name, isRoomPlaylist, playlist.CreatedBy, playlist.Tracks, playlist.CreatedAt, playlist.UpdatedAt);

    private static string? Clean(string? value, int maximumLength)
    {
        var cleaned = value?.Trim();
        return string.IsNullOrWhiteSpace(cleaned) ? null : cleaned[..Math.Min(cleaned.Length, maximumLength)];
    }

    private bool TryGetAccountId(out Guid accountId) =>
        Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out accountId);

    private async Task<bool> CanAccessRoomPlaylistAsync(Guid roomId, Guid accountId) =>
        await rooms.GetAsync(roomId, accountId) is { IsPublic: false, IsOneToOne: true };

    private static string UserPath(Guid accountId) => $"userPlaylists/{accountId:N}";
    private static string UserPlaylistPath(Guid accountId, Guid playlistId) => $"{UserPath(accountId)}/{playlistId:N}";
    private static string RoomPath(Guid roomId) => $"roomPlaylists/{roomId:N}";
    private static string RoomPlaylistPath(Guid roomId, Guid playlistId) => $"{RoomPath(roomId)}/{playlistId:N}";
}
