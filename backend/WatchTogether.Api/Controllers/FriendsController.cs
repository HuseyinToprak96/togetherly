using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.ModelBinding;
using Microsoft.AspNetCore.SignalR;
using Microsoft.AspNetCore.RateLimiting;
using WatchTogether.Api.Hubs;
using WatchTogether.Api.Moderation;
using WatchTogether.Api.Realtime;
using WatchTogether.Application.Contracts;
using WatchTogether.Infrastructure.Persistence;

namespace WatchTogether.Api.Controllers;

[ApiController]
[Authorize]
[Route("api/friends")]
public sealed class FriendsController(
    FirebaseRealtimeDatabase db,
    RoomPresence presence,
    IHubContext<RoomHub> hub,
    SocialFeatureSettings features,
    SocialOperations operations,
    PrivateCallRegistry calls,
    ModerationService moderation,
    WebPushQueue? push = null) : ControllerBase
{
    [HttpGet("{targetId:guid}/tariffs")]
    public async Task<IActionResult> GetTargetTariffs(Guid targetId, [FromQuery] Guid? roomId, [FromQuery] Guid? groupId = null)
    {
        if (!TryGetAccountId(out var accountId)) return Unauthorized();
        if (targetId == accountId) return BadRequest(new { detail = "İşlem geçersiz." });
        var inRoom = roomId is { } id && presence.AreAccountsInRoom(id, accountId, targetId);
        if (!inRoom && !await AreGroupMembersAsync(groupId, accountId, targetId) &&
            (!await db.GetAsync<bool>($"friendships/{accountId:N}/{targetId:N}") ||
                        !await db.GetAsync<bool>($"friendships/{targetId:N}/{accountId:N}")))
            return Forbid();
        var target = await db.GetAsync<FirebaseAccountRecord>($"accounts/{targetId:N}");
        if (target is null) return NotFound(new { detail = "Hesap bulunamadı." });
        var requests = await features.GetEffectiveTariffAsync(SocialFeatureSettings.FriendRequests);
        if (requests.Price > 0 && await HasFriendRequestAllowanceAsync(accountId))
            requests = requests with { Price = 0 };
        var pokes = await features.GetEffectiveTariffAsync(SocialFeatureSettings.Pokes);
        var callsTariff = await features.GetEffectiveTariffAsync(SocialFeatureSettings.Calls);
        var invitation = (await features.GetEffectiveOperationTariffsAsync()).CallInvitation;
        if (target.IsBot)
        {
            requests = requests with { Price = 0 };
            pokes = pokes with { Price = 0 };
        }
        if (target.IsBot || moderation.IsAdmin(accountId))
        {
            callsTariff = callsTariff with { Price = 0 };
            invitation = 0;
        }
        Response.Headers.CacheControl = "no-store";
        return Ok(new TargetSocialTariffs(requests, pokes, callsTariff, invitation));
    }

    [HttpGet]
    public async Task<ActionResult<FriendsOverviewDto>> Get()
    {
        if (!TryGetAccountId(out var accountId)) return Unauthorized();

        var friendsTask = db.GetAsync<Dictionary<string, bool>>($"friendships/{accountId:N}");
        var friendDatesTask = db.GetAsync<Dictionary<string, long>>($"friendshipDates/{accountId:N}");
        var incomingTask = db.GetAsync<Dictionary<string, FirebaseFriendRequestRecord>>($"friendRequests/{accountId:N}");
        var outgoingTask = db.GetAsync<Dictionary<string, FirebaseFriendRequestRecord>>($"sentFriendRequests/{accountId:N}");
        await Task.WhenAll(friendsTask, friendDatesTask, incomingTask, outgoingTask);

        var friends = new List<FriendDto>();
        var friendDates = await friendDatesTask;
        foreach (var friendId in (await friendsTask)?.Where(pair => pair.Value).Select(pair => pair.Key) ?? [])
        {
            if (!Guid.TryParseExact(friendId, "N", out var id)) continue;
            var account = await db.GetAsync<FirebaseAccountRecord>($"accounts/{id:N}");
            if (account is not null)
            {
                var lastPoke = await db.GetAsync<FriendPoke>(SocialOperations.PokeStatePath(accountId, id));
                friends.Add(new FriendDto(account.Id, account.DisplayName, account.FriendCode, account.AvatarId,
                    calls.IsOnline(account.Id) || account.IsBot && presence.IsInRoom(account.Id),
                    SocialOperations.CanPoke(lastPoke, accountId, DateTimeOffset.UtcNow.ToUnixTimeMilliseconds())));
            }
        }

        var incoming = await Task.WhenAll(((await incomingTask)?.Values.AsEnumerable() ?? [])
            .Select(async request =>
            {
                var account = await db.GetAsync<FirebaseAccountRecord>($"accounts/{request.FromAccountId:N}");
                return new FriendRequestDto(request.FromAccountId, request.FromDisplayName,
                    DateTimeOffset.FromUnixTimeMilliseconds(request.CreatedAt).UtcDateTime, account?.AvatarId);
            }));
        var outgoing = (await outgoingTask)?.Values
            .Select(request => new FriendRequestDto(request.FromAccountId, request.FromDisplayName, DateTimeOffset.FromUnixTimeMilliseconds(request.CreatedAt).UtcDateTime))
            .OrderByDescending(request => request.CreatedAt)
            .ToArray() ?? [];
        return Ok(new FriendsOverviewDto(friends
            .OrderByDescending(friend => friend.IsOnline)
            .ThenByDescending(friend => friendDates?.GetValueOrDefault(friend.Id.ToString("N")) ?? 0)
            .ThenBy(friend => friend.DisplayName, StringComparer.OrdinalIgnoreCase)
            .ThenBy(friend => friend.Id)
            .ToArray(), incoming.OrderByDescending(request => request.CreatedAt).ToArray(), outgoing));
    }

    [HttpGet("/api/calls/history")]
    public async Task<ActionResult<FriendCallHistory[]>> GetCallHistory([FromQuery] int skip = 0, [FromQuery] int take = 10)
    {
        if (!TryGetAccountId(out var accountId)) return Unauthorized();
        if (skip < 0 || take is < 1 or > 10)
            return BadRequest(new { detail = "Geçersiz arama geçmişi sayfalama değerleri." });
        Response.Headers.CacheControl = "no-store";
        var records = await db.GetAsync<Dictionary<string, FriendCallHistory>>($"callHistory/{accountId:N}");
        return Ok(records?.Values.OrderByDescending(record => record.CreatedAt).Skip(skip).Take(take).ToArray() ?? []);
    }

    [HttpPost("requests")]
    public async Task<IActionResult> Add(AddFriendRequest request)
    {
        await features.ChangeGate.WaitAsync();
        try { return await AddCore(request); }
        finally { features.ChangeGate.Release(); }
    }

    private async Task<IActionResult> AddCore(AddFriendRequest request)
    {
        if (!TryGetAccountId(out var accountId)) return Unauthorized();
        if (!bool.TryParse(User.FindFirstValue("username_unique"), out var usernameUnique) || !usernameUnique)
            return Conflict(new { detail = "Arkadaş eklemeden önce benzersiz bir kullanıcı adı seç." });
        if ((request.RoomId is null || request.RoomId == Guid.Empty) &&
            (request.GroupId is null || request.GroupId == Guid.Empty) ||
            request.TargetAccountId is not Guid targetIdResolved || targetIdResolved == Guid.Empty)
            return BadRequest(new { detail = "Arkadaşlık isteği için odadaki veya gruptaki bir kişiyi seç." });
        if (targetIdResolved == accountId)
            return BadRequest(new { detail = "Kendini arkadaş olarak ekleyemezsin." });
        if (await db.GetAsync<bool>($"friendRequestBlocks/{targetIdResolved:N}/{accountId:N}"))
            return Forbid();

        try
        {
            if (request.OperationId is Guid priorId && request.ExpectedPrice is int priorPrice &&
                await operations.ResumeIfKnownAsync(accountId, priorId, SocialFeatureSettings.FriendRequests, targetIdResolved, priorPrice))
                return Accepted(new { detail = "Arkadaşlık isteği gönderildi." });
        }
        catch (GoldWalletInsufficientFundsException exception) { return StatusCode(402, new { detail = exception.Message }); }
        catch (GoldTransactionConflictException exception) { return Conflict(new { detail = exception.Message }); }
        catch (FriendRequestAllowanceChangedException exception) { return Conflict(new { detail = exception.Message }); }
        if (!await features.IsEnabledAsync(SocialFeatureSettings.FriendRequests))
            return Conflict(new { detail = "Arkadaşlık istekleri yönetici tarafından kapatıldı." });
        var inRoom = request.RoomId is { } roomId && presence.AreAccountsInRoom(roomId, accountId, targetIdResolved);
        if (!inRoom && !await AreGroupMembersAsync(request.GroupId, accountId, targetIdResolved))
            return Forbid();
        var target = await db.GetAsync<FirebaseAccountRecord>($"accounts/{targetIdResolved:N}");
        if (target is null) return NotFound(new { detail = "Hesap bulunamadı." });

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

        var tariff = await features.GetEffectiveTariffAsync(SocialFeatureSettings.FriendRequests);
        var allowanceLimit = await features.GetDailyFriendRequestLimitAsync();
        var useAllowance = !target.IsBot && tariff.Price > 0 && await HasFriendRequestAllowanceAsync(accountId, allowanceLimit);
        if (target.IsBot || useAllowance) tariff = tariff with { Price = 0 };
        if ((request.ExpectedPrice ?? 0) != tariff.Price)
            return Conflict(new { detail = "Arkadaşlık isteği ücreti değişti; güncel ücreti kontrol et." });
        if (target.IsBot)
        {
            await AcceptRequestAsync(accountId, targetIdResolved);
            await NotifyFriendshipUpdatedAsync(accountId, targetIdResolved);
            return Ok(new { accepted = true });
        }
        var createdAt = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        if (tariff.Price > 0 || useAllowance)
        {
            if (request.OperationId is not Guid operationId || operationId == Guid.Empty)
                return BadRequest(new { detail = "Arkadaşlık işlemi için işlem kimliği gerekli." });
            try
            {
                await operations.ExecuteAsync(new SocialOperation(operationId, accountId, targetIdResolved,
                    SocialFeatureSettings.FriendRequests, tariff.Price, sender.DisplayName, target.DisplayName, createdAt,
                    FriendAllowanceDay: useAllowance ? GoldWalletService.TurkeyDay() : null,
                    FriendAllowanceLimit: useAllowance ? allowanceLimit : 0));
                return Accepted(new { detail = "Arkadaşlık isteği gönderildi." });
            }

            catch (GoldWalletInsufficientFundsException exception) { return StatusCode(402, new { detail = exception.Message }); }
            catch (GoldTransactionConflictException exception) { return Conflict(new { detail = exception.Message }); }
            catch (FriendRequestAllowanceChangedException exception) { return Conflict(new { detail = exception.Message }); }
        }
        var record = new FirebaseFriendRequestRecord(accountId, sender.DisplayName, createdAt);
        await db.PatchRootAsync(new Dictionary<string, object?>
        {
            [$"friendRequests/{targetIdResolved:N}/{accountId:N}"] = record,
            [$"sentFriendRequests/{accountId:N}/{targetIdResolved:N}"] = new FirebaseFriendRequestRecord(targetIdResolved, target.DisplayName, createdAt)
        });
        if (await features.IsEnabledAsync(SocialFeatureSettings.NotifyFriendRequests))
        {
            await hub.Clients.Group(RoomHub.AccountGroup(targetIdResolved)).SendAsync("friendRequestReceived", accountId);
            push?.Enqueue(targetIdResolved, new WebPushNotification("MIMO · Arkadaşlık isteği",
                $"{sender.DisplayName} seninle arkadaş olmak istiyor.", $"friend:{accountId:N}:{createdAt}"));
        }
        return Accepted(new { detail = "Arkadaşlık isteği gönderildi." });
    }

    private async Task<bool> HasFriendRequestAllowanceAsync(Guid accountId, int? limit = null)
    {
        var dailyLimit = limit ?? await features.GetDailyFriendRequestLimitAsync();
        var wallet = await db.GetAsync<FirebaseWalletRecord>($"wallets/{accountId:N}");
        var usage = wallet?.DailyUsage.GetValueOrDefault(GoldWalletService.TurkeyDay());
        var task = wallet?.DailyTasks.GetValueOrDefault(DailyTaskRules.PeriodKey(DateTimeOffset.UtcNow));
        return task is { FriendRequests: > 0 } ||
            (long)(usage?.FriendRequests ?? 0) < (long)dailyLimit + (usage?.ExtraFriendRequests ?? 0);
    }

    [HttpPost("requests/{requesterId:guid}/accept")]
    public async Task<IActionResult> Accept(Guid requesterId)
    {
        await features.ChangeGate.WaitAsync();
        try { return await AcceptCore(requesterId); }
        finally { features.ChangeGate.Release(); }
    }

    private async Task<IActionResult> AcceptCore(Guid requesterId)
    {
        if (!TryGetAccountId(out var accountId)) return Unauthorized();
        if (!await features.IsEnabledAsync(SocialFeatureSettings.FriendRequests))
            return Conflict(new { detail = "Arkadaşlık istekleri yönetici tarafından kapatıldı." });
        if (requesterId == accountId) return BadRequest(new { detail = "İstek geçersiz." });
        if (await db.GetAsync<FirebaseFriendRequestRecord>($"friendRequests/{accountId:N}/{requesterId:N}") is null)
            return NotFound(new { detail = "Arkadaşlık isteği bulunamadı." });

        await AcceptRequestAsync(accountId, requesterId);
        await NotifyFriendshipUpdatedAsync(accountId, requesterId);
        return NoContent();
    }

    [HttpPost("requests/{requesterId:guid}/reject")]
    public async Task<IActionResult> Reject(Guid requesterId)
    {
        await features.ChangeGate.WaitAsync();
        try
        {
            if (!TryGetAccountId(out var accountId)) return Unauthorized();
            if (requesterId == accountId) return BadRequest(new { detail = "İstek geçersiz." });
            if (await db.GetAsync<FirebaseFriendRequestRecord>($"friendRequests/{accountId:N}/{requesterId:N}") is null)
                return NotFound(new { detail = "Arkadaşlık isteği bulunamadı." });

            await db.PatchRootAsync(new Dictionary<string, object?>
            {
                [$"friendRequests/{accountId:N}/{requesterId:N}"] = null,
                [$"sentFriendRequests/{requesterId:N}/{accountId:N}"] = null
            });
            await NotifyFriendshipUpdatedAsync(accountId, requesterId);
            return NoContent();
        }
        finally { features.ChangeGate.Release(); }
    }

    [HttpPost("requests/{requesterId:guid}/block")]
    public async Task<IActionResult> BlockRequester(Guid requesterId)
    {
        await features.ChangeGate.WaitAsync();
        try
        {
            if (!TryGetAccountId(out var accountId)) return Unauthorized();
            if (requesterId == accountId) return BadRequest(new { detail = "İstek geçersiz." });
            if (await db.GetAsync<FirebaseFriendRequestRecord>($"friendRequests/{accountId:N}/{requesterId:N}") is null)
                return NotFound(new { detail = "Arkadaşlık isteği bulunamadı." });

            await db.PatchRootAsync(new Dictionary<string, object?>
            {
                [$"friendRequestBlocks/{accountId:N}/{requesterId:N}"] = true,
                [$"friendRequests/{accountId:N}/{requesterId:N}"] = null,
                [$"sentFriendRequests/{requesterId:N}/{accountId:N}"] = null
            });
            await NotifyFriendshipUpdatedAsync(accountId, requesterId);
            return NoContent();
        }
        finally { features.ChangeGate.Release(); }
    }

    [HttpGet("request-blocks")]
    public async Task<ActionResult<IReadOnlyList<FriendRequestBlockDto>>> GetRequestBlocks()
    {
        if (!TryGetAccountId(out var accountId)) return Unauthorized();
        var blocks = await db.GetAsync<Dictionary<string, bool>>($"friendRequestBlocks/{accountId:N}");
        var ids = (blocks ?? []).Where(pair => pair.Value && Guid.TryParseExact(pair.Key, "N", out _))
            .Select(pair => Guid.ParseExact(pair.Key, "N"));
        var results = await Task.WhenAll(ids.Select(async id =>
        {
            var account = await db.GetAsync<FirebaseAccountRecord>($"accounts/{id:N}");
            return new FriendRequestBlockDto(id, account?.DisplayName ?? "Silinmiş hesap", account?.AvatarId);
        }));
        return Ok(results.OrderBy(item => item.DisplayName, StringComparer.OrdinalIgnoreCase).ToArray());
    }

    [HttpDelete("request-blocks/{blockedId:guid}")]
    public async Task<IActionResult> UnblockRequester(Guid blockedId)
    {
        await features.ChangeGate.WaitAsync();
        try
        {
            if (!TryGetAccountId(out var accountId)) return Unauthorized();
            if (!await db.GetAsync<bool>($"friendRequestBlocks/{accountId:N}/{blockedId:N}"))
                return NotFound(new { detail = "Engel bulunamadı." });
            await db.DeleteAsync($"friendRequestBlocks/{accountId:N}/{blockedId:N}");
            return NoContent();
        }
        finally { features.ChangeGate.Release(); }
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
    public async Task<IActionResult> Poke(Guid friendId, [FromBody(EmptyBodyBehavior = EmptyBodyBehavior.Allow)] SocialActionRequest? request = null)
    {
        await features.ChangeGate.WaitAsync();
        try { return await PokeCore(friendId, request); }
        catch (PokeReplyRequiredException exception) { return Conflict(new { detail = exception.Message }); }
        finally { features.ChangeGate.Release(); }
    }

    private async Task<IActionResult> PokeCore(Guid friendId, SocialActionRequest? request)
    {
        if (!TryGetAccountId(out var accountId)) return Unauthorized();
        try
        {
            if (request?.OperationId is Guid priorId && request.ExpectedPrice is int priorPrice &&
                await operations.ResumeIfKnownAsync(accountId, priorId, SocialFeatureSettings.Pokes, friendId, priorPrice))
                return NoContent();
        }
        catch (GoldWalletInsufficientFundsException exception) { return StatusCode(402, new { detail = exception.Message }); }
        catch (GoldTransactionConflictException exception) { return Conflict(new { detail = exception.Message }); }
        if (!await features.IsEnabledAsync(SocialFeatureSettings.Pokes))
            return Conflict(new { detail = "Dürtme yönetici tarafından kapatıldı." });
        if (friendId == accountId ||
            !await db.GetAsync<bool>($"friendships/{accountId:N}/{friendId:N}") ||
            !await db.GetAsync<bool>($"friendships/{friendId:N}/{accountId:N}"))
            return Forbid();
        var sender = await db.GetAsync<FirebaseAccountRecord>($"accounts/{accountId:N}");
        if (sender is null) return Unauthorized();
        var tariff = await features.GetEffectiveTariffAsync(SocialFeatureSettings.Pokes);
        var target = await db.GetAsync<FirebaseAccountRecord>($"accounts/{friendId:N}");
        if (target is null) return NotFound(new { detail = "Hesap bulunamadı." });
        if (target.IsBot) tariff = tariff with { Price = 0 };
        if ((request?.ExpectedPrice ?? 0) != tariff.Price)
            return Conflict(new { detail = "Dürtme ücreti değişti; güncel ücreti kontrol et." });
        if (tariff.Price > 0)
        {
            if (request?.OperationId is not Guid operationId || operationId == Guid.Empty)
                return BadRequest(new { detail = "Ücretli işlem için işlem kimliği gerekli." });
            try
            {
                await operations.ExecuteAsync(new SocialOperation(operationId, accountId, friendId,
                    SocialFeatureSettings.Pokes, tariff.Price, sender.DisplayName, "", DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()));
                return NoContent();
            }
            catch (GoldWalletInsufficientFundsException exception) { return StatusCode(402, new { detail = exception.Message }); }
            catch (GoldTransactionConflictException exception) { return Conflict(new { detail = exception.Message }); }
        }
        await operations.EnsurePokeAllowedAsync(accountId, friendId);
        var poke = new FriendPoke(Guid.NewGuid(), accountId, sender.DisplayName, DateTimeOffset.UtcNow.ToUnixTimeMilliseconds());
        await db.PatchRootAsync(new Dictionary<string, object?>
        {
            [$"friendPokes/{friendId:N}/{poke.Id:N}"] = poke,
            [SocialOperations.PokeStatePath(accountId, friendId)] = poke
        });
        if (await features.IsEnabledAsync(SocialFeatureSettings.NotifyFriendPokes))
        {
            await hub.Clients.Group(RoomHub.AccountGroup(friendId)).SendAsync("friendPokeReceived");
            push?.Enqueue(friendId, new WebPushNotification("MIMO · Dürtme",
                $"{sender.DisplayName} seni dürttü.", $"poke:{poke.Id:N}"));
        }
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
        await features.ChangeGate.WaitAsync();
        try { return await RemoveCore(friendId); }
        finally { features.ChangeGate.Release(); }
    }

    private async Task<IActionResult> RemoveCore(Guid friendId)
    {
        if (!TryGetAccountId(out var accountId)) return Unauthorized();
        if (friendId == accountId) return BadRequest(new { detail = "İşlem geçersiz." });
        if (await db.GetAsync<bool>($"friendships/{accountId:N}/{friendId:N}") != true)
            return NotFound(new { detail = "Bu kişi arkadaş listende değil." });

        var updates = new Dictionary<string, object?>
        {
            [$"friendships/{accountId:N}/{friendId:N}"] = null,
            [$"friendships/{friendId:N}/{accountId:N}"] = null,
            [$"friendshipDates/{accountId:N}/{friendId:N}"] = null,
            [$"friendshipDates/{friendId:N}/{accountId:N}"] = null,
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
        var acceptedAt = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        await db.PatchRootAsync(new Dictionary<string, object?>
        {
            [$"friendships/{accountId:N}/{requesterId:N}"] = true,
            [$"friendships/{requesterId:N}/{accountId:N}"] = true,
            [$"friendshipDates/{accountId:N}/{requesterId:N}"] = acceptedAt,
            [$"friendshipDates/{requesterId:N}/{accountId:N}"] = acceptedAt,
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

    private async Task<bool> AreGroupMembersAsync(Guid? groupId, Guid first, Guid second)
    {
        if (groupId is null || groupId == Guid.Empty) return false;
        var group = await db.GetAsync<FirebaseGroupMessageRecord>($"messageGroups/{groupId:N}");
        return group is not null && group.Members.ContainsKey(first.ToString("N")) &&
            group.Members.ContainsKey(second.ToString("N"));
    }

    private bool TryGetAccountId(out Guid accountId) =>
        Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out accountId);
}

public sealed record FriendPoke(Guid Id, Guid FromAccountId, string FromDisplayName, long CreatedAt);
public sealed record SocialActionRequest(Guid? OperationId, int? ExpectedPrice);
public sealed record TargetSocialTariffs(SocialTariff FriendRequests, SocialTariff Pokes, SocialTariff Calls, int CallInvitation);
