using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.SignalR;
using Microsoft.AspNetCore.RateLimiting;
using WatchTogether.Api.Hubs;
using WatchTogether.Application.Contracts;
using WatchTogether.Infrastructure.Persistence;

namespace WatchTogether.Api.Controllers;

[ApiController]
[Authorize]
[Route("api/friends")]
public sealed class FriendsController(
    FirebaseRealtimeDatabase db,
    UsernameRegistry usernames,
    IHubContext<RoomHub> hub) : ControllerBase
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
                friends.Add(new FriendDto(account.Id, account.DisplayName, account.FriendCode, account.AvatarId));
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
        if (!bool.TryParse(User.FindFirstValue("username_unique"), out var usernameUnique) || !usernameUnique)
            return Conflict(new { detail = "Arkadaş eklemeden önce benzersiz bir kullanıcı adı seç." });
        FirebaseAccountRecord? target = null;
        var username = request.Username?.Trim() ?? "";
        if (username.Length > 0)
        {
            var lookup = await usernames.FindByDisplayNameAsync(username);
            if (lookup.IsAmbiguous && string.IsNullOrWhiteSpace(request.FriendCode))
                return Conflict(new { detail = "Bu kullanıcı adı birden fazla eski hesapta kayıtlı. Arkadaş kodunu kullan." });
            target = lookup.Account;
        }

        if (target is null)
        {
            var code = new string((request.FriendCode ?? request.Username ?? "")
                .Where(char.IsAsciiLetterOrDigit).Select(char.ToUpperInvariant).ToArray());
            if (code.Length != 8)
                return target is null && username.Length > 0
                    ? NotFound(new { detail = "Bu kullanıcı adı bulunamadı." })
                    : BadRequest(new { detail = "Kullanıcı adı veya 8 karakterlik arkadaş kodu gir." });

            var targetValue = await db.GetAsync<string>($"friendCodes/{code}");
            if (!Guid.TryParseExact(targetValue, "N", out var targetId))
                return NotFound(new { detail = "Bu kullanıcı adı veya arkadaş kodu bulunamadı." });
            target = await db.GetAsync<FirebaseAccountRecord>($"accounts/{targetId:N}");
        }
        if (target is null)
            return NotFound(new { detail = "Hesap bulunamadı." });

        var targetIdResolved = target.Id;
        if (targetIdResolved == accountId)
            return BadRequest(new { detail = "Kendi arkadaş kodunu ekleyemezsin." });

        if (await db.GetAsync<bool>($"friendships/{accountId:N}/{targetIdResolved:N}") == true)
            return Conflict(new { detail = "Bu kişi zaten arkadaş listende." });

        if (await db.GetAsync<FirebaseFriendRequestRecord>($"friendRequests/{accountId:N}/{targetIdResolved:N}") is not null)
        {
            await AcceptRequestAsync(accountId, targetIdResolved);
            await NotifyFriendshipUpdatedAsync(accountId, targetIdResolved);
            return Ok(new { accepted = true });
        }

        if (await db.GetAsync<FirebaseFriendRequestRecord>($"sentFriendRequests/{accountId:N}/{targetIdResolved:N}") is not null)
            return Conflict(new { detail = "Bu kişiye zaten arkadaşlık isteği gönderdin." });

        var sender = await db.GetAsync<FirebaseAccountRecord>($"accounts/{accountId:N}");
        if (sender is null)
            return NotFound(new { detail = "Hesap bulunamadı." });

        var createdAt = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        var record = new FirebaseFriendRequestRecord(accountId, sender.DisplayName, createdAt);
        await db.PatchRootAsync(new Dictionary<string, object?>
        {
            [$"friendRequests/{targetIdResolved:N}/{accountId:N}"] = record,
            [$"sentFriendRequests/{accountId:N}/{targetIdResolved:N}"] = new FirebaseFriendRequestRecord(targetIdResolved, target.DisplayName, createdAt)
        });
        await hub.Clients.Group(RoomHub.AccountGroup(targetIdResolved)).SendAsync("friendRequestReceived", accountId);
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
        await NotifyFriendshipUpdatedAsync(accountId, requesterId);
        return NoContent();
    }

    [HttpGet("pokes")]
    public async Task<ActionResult<IReadOnlyList<FriendPoke>>> GetPokes()
    {
        if (!TryGetAccountId(out var accountId)) return Unauthorized();
        var pokes = await db.GetAsync<Dictionary<string, FriendPoke>>($"friendPokes/{accountId:N}");
        return Ok((pokes?.Values.AsEnumerable() ?? Enumerable.Empty<FriendPoke>())
            .OrderByDescending(poke => poke.CreatedAt).ToArray());
    }

    [HttpGet("missed-calls")]
    public async Task<ActionResult<IReadOnlyList<FriendMissedCall>>> GetMissedCalls()
    {
        if (!TryGetAccountId(out var accountId)) return Unauthorized();
        var calls = await db.GetAsync<Dictionary<string, FriendMissedCall>>($"missedCalls/{accountId:N}");
        return Ok((calls?.Values.AsEnumerable() ?? Enumerable.Empty<FriendMissedCall>())
            .OrderByDescending(call => call.CreatedAt).ToArray());
    }

    [HttpDelete("missed-calls/{callId:guid}")]
    public async Task<IActionResult> DismissMissedCall(Guid callId)
    {
        if (!TryGetAccountId(out var accountId)) return Unauthorized();
        await db.DeleteAsync($"missedCalls/{accountId:N}/{callId:N}");
        return NoContent();
    }

    [HttpPost("{friendId:guid}/poke")]
    [EnableRateLimiting("friend-pokes")]
    public async Task<IActionResult> Poke(Guid friendId)
    {
        if (!TryGetAccountId(out var accountId)) return Unauthorized();
        if (friendId == accountId ||
            !await db.GetAsync<bool>($"friendships/{accountId:N}/{friendId:N}") ||
            !await db.GetAsync<bool>($"friendships/{friendId:N}/{accountId:N}"))
            return Forbid();
        var sender = await db.GetAsync<FirebaseAccountRecord>($"accounts/{accountId:N}");
        if (sender is null) return Unauthorized();
        var poke = new FriendPoke(Guid.NewGuid(), accountId, sender.DisplayName, DateTimeOffset.UtcNow.ToUnixTimeMilliseconds());
        await db.PatchRootAsync(new Dictionary<string, object?> { [$"friendPokes/{friendId:N}/{poke.Id:N}"] = poke });
        await hub.Clients.Group(RoomHub.AccountGroup(friendId)).SendAsync("friendPokeReceived");
        return NoContent();
    }

    [HttpDelete("pokes/{pokeId:guid}")]
    public async Task<IActionResult> DismissPoke(Guid pokeId)
    {
        if (!TryGetAccountId(out var accountId)) return Unauthorized();
        await db.DeleteAsync($"friendPokes/{accountId:N}/{pokeId:N}");
        return NoContent();
    }

    [HttpDelete("{friendId:guid}")]
    public async Task<IActionResult> Remove(Guid friendId)
    {
        if (!TryGetAccountId(out var accountId)) return Unauthorized();
        if (friendId == accountId) return BadRequest(new { detail = "İşlem geçersiz." });
        if (await db.GetAsync<bool>($"friendships/{accountId:N}/{friendId:N}") != true)
            return NotFound(new { detail = "Bu kişi arkadaş listende değil." });

        var updates = new Dictionary<string, object?>
        {
            [$"friendships/{accountId:N}/{friendId:N}"] = null,
            [$"friendships/{friendId:N}/{accountId:N}"] = null,
            [$"friendRequests/{accountId:N}/{friendId:N}"] = null,
            [$"friendRequests/{friendId:N}/{accountId:N}"] = null,
            [$"sentFriendRequests/{accountId:N}/{friendId:N}"] = null,
            [$"sentFriendRequests/{friendId:N}/{accountId:N}"] = null
        };
        var deletedRoomIds = await AddOneToOneRoomDeletionsAsync(updates, accountId, friendId);
        await db.PatchRootAsync(updates);
        await Task.WhenAll(
            hub.Clients.Group(RoomHub.AccountGroup(accountId)).SendAsync("friendshipUpdated"),
            hub.Clients.Group(RoomHub.AccountGroup(friendId)).SendAsync("friendshipUpdated"),
            Task.WhenAll(deletedRoomIds.Select(roomId =>
                hub.Clients.Group($"room:{roomId}").SendAsync("roomDeleted"))));
        return NoContent();
    }

    public sealed record FriendPoke(Guid Id, Guid FromAccountId, string FromDisplayName, long CreatedAt);

    private async Task<List<Guid>> AddOneToOneRoomDeletionsAsync(
        Dictionary<string, object?> updates,
        Guid firstAccountId,
        Guid secondAccountId)
    {
        var firstRoomsTask = db.GetAsync<Dictionary<string, bool>>($"ownerRooms/{firstAccountId:N}");
        var secondRoomsTask = db.GetAsync<Dictionary<string, bool>>($"ownerRooms/{secondAccountId:N}");
        await Task.WhenAll(firstRoomsTask, secondRoomsTask);

        var firstRoomIds = (await firstRoomsTask)?.Keys.AsEnumerable() ?? Enumerable.Empty<string>();
        var secondRoomIds = (await secondRoomsTask)?.Keys.AsEnumerable() ?? Enumerable.Empty<string>();
        var roomIds = firstRoomIds
            .Concat(secondRoomIds)
            .Where(key => Guid.TryParseExact(key, "N", out _))
            .Select(key => Guid.ParseExact(key, "N"))
            .Distinct()
            .ToArray();
        var rooms = await Task.WhenAll(roomIds.Select(roomId =>
            db.GetAsync<FirebaseRoomRecord>($"rooms/{roomId:N}")));
        var deletedRoomIds = new List<Guid>();

        foreach (var room in rooms.OfType<FirebaseRoomRecord>())
        {
            var belongsToPair = room.IsOneToOne &&
                ((room.OwnerAccountId == firstAccountId && room.InvitedAccountIds.Contains(secondAccountId)) ||
                 (room.OwnerAccountId == secondAccountId && room.InvitedAccountIds.Contains(firstAccountId)));
            if (!belongsToPair) continue;

            deletedRoomIds.Add(room.Id);
            updates[$"rooms/{room.Id:N}"] = null;
            updates[$"joinCodes/{room.JoinCode}"] = null;
            updates[$"ownerRooms/{firstAccountId:N}/{room.Id:N}"] = null;
            updates[$"ownerRooms/{secondAccountId:N}/{room.Id:N}"] = null;
            updates[$"roomInvites/{firstAccountId:N}/{room.Id:N}"] = null;
            updates[$"roomInvites/{secondAccountId:N}/{room.Id:N}"] = null;
        }

        return deletedRoomIds;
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

    private async Task NotifyFriendshipUpdatedAsync(Guid firstAccountId, Guid secondAccountId)
    {
        await Task.WhenAll(
            hub.Clients.Group(RoomHub.AccountGroup(firstAccountId)).SendAsync("friendshipUpdated"),
            hub.Clients.Group(RoomHub.AccountGroup(secondAccountId)).SendAsync("friendshipUpdated"));
    }

    private bool TryGetAccountId(out Guid accountId) =>
        Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out accountId);
}
