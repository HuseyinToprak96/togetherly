using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using WatchTogether.Application.Contracts;
using WatchTogether.Infrastructure.Persistence;

namespace WatchTogether.Api.Controllers;

[ApiController]
[Authorize]
[Route("api/friends")]
public sealed class FriendsController(FirebaseRealtimeDatabase db) : ControllerBase
{
    [HttpGet]
    public async Task<ActionResult<FriendsOverviewDto>> Get()
    {
        if (!TryGetAccountId(out var accountId)) return Unauthorized();

        var friendsTask = db.GetAsync<Dictionary<string, bool>>($"friendships/{accountId:N}");
        var incomingTask = db.GetAsync<Dictionary<string, FirebaseFriendRequestRecord>>($"friendRequests/{accountId:N}");
        var outgoingTask = db.GetAsync<Dictionary<string, FirebaseFriendRequestRecord>>($"sentFriendRequests/{accountId:N}");
        await Task.WhenAll(friendsTask, incomingTask, outgoingTask);

        var friends = new List<FriendDto>();
        foreach (var friendId in (await friendsTask)?.Where(pair => pair.Value).Select(pair => pair.Key) ?? [])
        {
            if (!Guid.TryParseExact(friendId, "N", out var id)) continue;
            var account = await db.GetAsync<FirebaseAccountRecord>($"accounts/{id:N}");
            if (account is not null)
                friends.Add(new FriendDto(account.Id, account.DisplayName, account.FriendCode));
        }

        var incoming = (await incomingTask)?.Values
            .Select(request => new FriendRequestDto(request.FromAccountId, request.FromDisplayName, DateTimeOffset.FromUnixTimeMilliseconds(request.CreatedAt).UtcDateTime))
            .OrderByDescending(request => request.CreatedAt)
            .ToArray() ?? [];
        var outgoing = (await outgoingTask)?.Values
            .Select(request => new FriendRequestDto(request.FromAccountId, request.FromDisplayName, DateTimeOffset.FromUnixTimeMilliseconds(request.CreatedAt).UtcDateTime))
            .OrderByDescending(request => request.CreatedAt)
            .ToArray() ?? [];
        return Ok(new FriendsOverviewDto(friends, incoming, outgoing));
    }

    [HttpPost("requests")]
    public async Task<IActionResult> Add(AddFriendRequest request)
    {
        if (!TryGetAccountId(out var accountId)) return Unauthorized();
        var code = new string((request.FriendCode ?? "").Where(char.IsAsciiLetterOrDigit).Select(char.ToUpperInvariant).ToArray());
        if (code.Length != 8) return BadRequest(new { detail = "Arkadaş kodu 8 karakter olmalı." });

        var targetValue = await db.GetAsync<string>($"friendCodes/{code}");
        if (!Guid.TryParseExact(targetValue, "N", out var targetId))
            return NotFound(new { detail = "Bu arkadaş kodu bulunamadı." });
        if (targetId == accountId)
            return BadRequest(new { detail = "Kendi arkadaş kodunu ekleyemezsin." });

        if (await db.GetAsync<bool>($"friendships/{accountId:N}/{targetId:N}") == true)
            return Conflict(new { detail = "Bu kişi zaten arkadaş listende." });

        if (await db.GetAsync<FirebaseFriendRequestRecord>($"friendRequests/{accountId:N}/{targetId:N}") is not null)
        {
            await AcceptRequestAsync(accountId, targetId);
            return Ok(new { accepted = true });
        }

        var sender = await db.GetAsync<FirebaseAccountRecord>($"accounts/{accountId:N}");
        var target = await db.GetAsync<FirebaseAccountRecord>($"accounts/{targetId:N}");
        if (sender is null || target is null)
            return NotFound(new { detail = "Hesap bulunamadı." });

        var createdAt = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        var record = new FirebaseFriendRequestRecord(accountId, sender.DisplayName, createdAt);
        await db.PatchRootAsync(new Dictionary<string, object?>
        {
            [$"friendRequests/{targetId:N}/{accountId:N}"] = record,
            [$"sentFriendRequests/{accountId:N}/{targetId:N}"] = new FirebaseFriendRequestRecord(targetId, target.DisplayName, createdAt)
        });
        return Accepted(new { detail = "Arkadaşlık isteği gönderildi." });
    }

    [HttpPost("requests/{requesterId:guid}/accept")]
    public async Task<IActionResult> Accept(Guid requesterId)
    {
        if (!TryGetAccountId(out var accountId)) return Unauthorized();
        if (requesterId == accountId) return BadRequest(new { detail = "İstek geçersiz." });
        if (await db.GetAsync<FirebaseFriendRequestRecord>($"friendRequests/{accountId:N}/{requesterId:N}") is null)
            return NotFound(new { detail = "Arkadaşlık isteği bulunamadı." });

        await AcceptRequestAsync(accountId, requesterId);
        return NoContent();
    }

    [HttpDelete("{friendId:guid}")]
    public async Task<IActionResult> Remove(Guid friendId)
    {
        if (!TryGetAccountId(out var accountId)) return Unauthorized();
        if (friendId == accountId) return BadRequest(new { detail = "İşlem geçersiz." });
        if (await db.GetAsync<bool>($"friendships/{accountId:N}/{friendId:N}") != true)
            return NotFound(new { detail = "Bu kişi arkadaş listende değil." });

        await db.PatchRootAsync(new Dictionary<string, object?>
        {
            [$"friendships/{accountId:N}/{friendId:N}"] = null,
            [$"friendships/{friendId:N}/{accountId:N}"] = null,
            [$"friendRequests/{accountId:N}/{friendId:N}"] = null,
            [$"friendRequests/{friendId:N}/{accountId:N}"] = null,
            [$"sentFriendRequests/{accountId:N}/{friendId:N}"] = null,
            [$"sentFriendRequests/{friendId:N}/{accountId:N}"] = null
        });
        return NoContent();
    }

    private async Task AcceptRequestAsync(Guid accountId, Guid requesterId)
    {
        await db.PatchRootAsync(new Dictionary<string, object?>
        {
            [$"friendships/{accountId:N}/{requesterId:N}"] = true,
            [$"friendships/{requesterId:N}/{accountId:N}"] = true,
            [$"friendRequests/{accountId:N}/{requesterId:N}"] = null,
            [$"friendRequests/{requesterId:N}/{accountId:N}"] = null,
            [$"sentFriendRequests/{accountId:N}/{requesterId:N}"] = null,
            [$"sentFriendRequests/{requesterId:N}/{accountId:N}"] = null
        });
    }

    private bool TryGetAccountId(out Guid accountId) =>
        Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out accountId);
}
