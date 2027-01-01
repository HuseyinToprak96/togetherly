using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.SignalR;
using WatchTogether.Api.Hubs;
using WatchTogether.Api.Moderation;
using WatchTogether.Api.Realtime;
using WatchTogether.Application.Contracts;
using WatchTogether.Domain.Entities;
using WatchTogether.Infrastructure;
using WatchTogether.Infrastructure.Persistence;

namespace WatchTogether.Api.Controllers;

public sealed record ActivePairGamePlayerDto(string DisplayName, string? AvatarId);
public sealed record ActivePairGameDto(
    string Id,
    string Game,
    ActivePairGamePlayerDto[] Players,
    int[] RoundWins,
    bool Started,
    int? Countdown,
    bool MatchFinished);

[ApiController]
[Route("api/rooms")]
public sealed class RoomsController(
    IRoomService rooms,
    RoomPresence presence,
    IHubContext<RoomHub> hub,
    SocialFeatureSettings features,
    ModerationService moderation,
    RoomCreationPayments creationPayments,
    FirebaseRealtimeDatabase database,
    Okey101MatchmakingService matchmaking,
    WebPushQueue? push = null) : ControllerBase
{
    [Authorize]
    [HttpPost]
    public async Task<ActionResult<RoomDto>> Create(CreateRoomRequest request)
    {
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var ownerId))
            return Unauthorized();
        if (bool.TryParse(User.FindFirstValue("is_guest"), out var isGuest) && isGuest)
            return StatusCode(StatusCodes.Status403Forbidden, new { detail = "Özel oda oluşturmak için üye hesabı gerekli." });
        if (!bool.TryParse(User.FindFirstValue("username_unique"), out var usernameUnique) || !usernameUnique)
            return Conflict(new { detail = "Özel oda oluşturmadan önce benzersiz bir kullanıcı adı seç." });
        await features.ChangeGate.WaitAsync(HttpContext.RequestAborted);
        try
        {
            var normalized = request with { OwnerAccountId = ownerId };
            var roomAdmin = await moderation.IsAdministratorAsync(ownerId, HttpContext.RequestAborted);
            var previous = request.OperationId is { } id && id != Guid.Empty
                ? await creationPayments.FindAsync(ownerId, id) : null;
            if (previous is null)
            {
                var creationFeature = normalized.IsOneToOne ? SocialFeatureSettings.PairRoomCreation :
                    normalized.IsPublic ? SocialFeatureSettings.PublicRoomCreation : null;
                if (creationFeature is not null && !await features.IsEnabledAsync(creationFeature, HttpContext.RequestAborted))
                    return Conflict(new { detail = normalized.IsOneToOne
                        ? "İkili oda oluşturma yönetici tarafından kapatıldı."
                        : "Herkese açık oda oluşturma yönetici tarafından kapatıldı." });
            }
            var now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
            if (previous is null &&
                await RoomCreationCooldown.GetActiveUntilAsync(database, ownerId, now) is { } cooldownUntil)
                return Conflict(new { detail = RoomCreationCooldown.GetMessage(cooldownUntil, now) });
            var tariffs = await features.GetEffectiveOperationTariffsAsync();
            var price = previous?.Price ?? (roomAdmin ? 0 :
                normalized.IsOneToOne ? tariffs.PrivateRoomCreation : tariffs.RoomCreation);
            if (normalized.IsOneToOne)
            {
                if (roomAdmin)
                    normalized = normalized with { PairDurationOption = null, PairDurationHours = null };
                else if (request.PairDurationOption is not ("short" or "long") || request.PairDurationHours is null)
                    return BadRequest(new { detail = "İkili oda için süre seçmelisin." });
                if (!roomAdmin && previous is null)
                {
                    var settings = await features.GetPairRoomDurationSettingsAsync(HttpContext.RequestAborted);
                    var selected = request.PairDurationOption == "short" ? settings.Short : settings.Long;
                    if (selected.Hours != request.PairDurationHours)
                        return Conflict(new { detail = "İkili oda süresi değişti; güncel seçenekleri seçip tekrar dene." });
                    price = moderation.IsAdmin(ownerId) || !await features.IsEnabledAsync(SocialFeatureSettings.Gold)
                        ? 0 : selected.Price;
                }
            }
            else if (request.PairDurationOption is not null || request.PairDurationHours is not null)
                return BadRequest(new { detail = "Süre seçimi yalnızca ikili odalar için kullanılabilir." });
            if (roomAdmin && normalized.IsPublic && !normalized.IsOneToOne && request.RoomCardDay is not null)
                return BadRequest(new { detail = "Admin herkese açık odaları süresizdir; oda kartı kullanılamaz." });
            if (request.RoomCardDay is not null && (!normalized.IsPublic || normalized.IsOneToOne))
                return BadRequest(new { detail = "Oda kartı yalnızca herkese açık kullanıcı odası için kullanılabilir." });
            if (normalized.IsPublic && !normalized.IsOneToOne && !roomAdmin &&
                price == 0 && request.RoomCardDay is null)
                return Conflict(new { detail = "Herkese açık oda oluşturmak için oda kartı gerekli." });
            if (request.ExpectedPrice != price && (request.ExpectedPrice is not null || price > 0))
                return Conflict(new { detail = "Oda oluşturma ücreti değişti; güncel ücreti onaylayıp tekrar dene." });
            RoomDto room;
            if (price > 0 || request.RoomCardDay is not null)
            {
                if (request.OperationId is null || request.OperationId == Guid.Empty)
                    return BadRequest(new { detail = "Ücretli oda için işlem kimliği gerekli." });
                room = await creationPayments.ExecuteAsync(new RoomCreationOperation(request.OperationId.Value, ownerId,
                    price, normalized, DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()));
            }
            else room = await rooms.CreateAsync(normalized with { OperationId = null });
            if (request.IsPublic)
                await NotifyFriendsOfPublicRoomAsync(ownerId, request.HostName, room);
            if (request.InvitedFriendAccountId is { } friendAccountId)
            {
                if (await features.IsEnabledAsync(SocialFeatureSettings.NotifyRoomInvites, HttpContext.RequestAborted))
                {
                    await hub.Clients.Group(RoomHub.AccountGroup(friendAccountId)).SendAsync("roomInvitationReceived", room.Id);
                    push?.Enqueue(friendAccountId, new WebPushNotification("Arkadaşın oda açtı",
                        $"{User.FindFirstValue(ClaimTypes.Name) ?? "Arkadaşın"} “{room.Name}” odasını açtı, hadi katıl.",
                        $"room-invite:{room.Id:N}", "/?notifications=1"));
                }
            }
            return CreatedAtAction(nameof(Get), new { id = room.Id }, room);
        }
        catch (ArgumentException exception)
        {
            return BadRequest(new { detail = exception.Message });
        }
        catch (PublicRoomLimitException exception)
        {
            return Conflict(new { detail = exception.Message });
        }
        catch (UnauthorizedAccessException exception)
        {
            return StatusCode(StatusCodes.Status403Forbidden, new { detail = exception.Message });
        }
        catch (GoldWalletInsufficientFundsException exception) { return Conflict(new { detail = exception.Message }); }
        catch (GoldTransactionConflictException exception) { return Conflict(new { detail = exception.Message }); }
        finally { features.ChangeGate.Release(); }
    }

    [Authorize]
    [HttpPut("{id:guid}/name")]
    public async Task<IActionResult> Rename(Guid id, RenameRoomRequest request)
    {
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var accountId))
            return Unauthorized();
        if (string.IsNullOrWhiteSpace(request.Name))
            return BadRequest(new { detail = "Oda adı boş olamaz." });
        try
        {
            if (!await rooms.RenameAsync(id, accountId, request.Name)) return Forbid();
            var name = request.Name.Trim();
            await hub.Clients.Group($"room:{id}").SendAsync("roomNameChanged", name);
            return Ok(new { name });
        }
        catch (ArgumentException exception)
        {
            return BadRequest(new { detail = exception.Message });
        }
    }

    [Authorize]
    [HttpGet("public")]
    public async Task<ActionResult<IReadOnlyList<RoomSummaryDto>>> Public()
    {
        var publicRooms = await rooms.GetPublicRoomsAsync();
        var allowed = Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var accountId) &&
            (await database.GetAsync<bool>(MeetingPoint.AllUsersAccessPath, HttpContext.RequestAborted) ||
             await database.GetAsync<bool>(MeetingPoint.AccessPath(accountId), HttpContext.RequestAborted));
        var canViewGameRooms = accountId != Guid.Empty &&
            (await moderation.CanAccessAdminRoomMenuAsync(accountId, "game-rooms", HttpContext.RequestAborted) ||
             await database.GetAsync<bool>(GameRoomAccess.AccessPath(accountId), HttpContext.RequestAborted) ||
             await moderation.CanAccessAdminRoomMenuAsync(accountId, "public-rooms", HttpContext.RequestAborted));
        var goldPartyPublic = await database.GetAsync<bool>(GoldParty.PublicAccessPath, HttpContext.RequestAborted);
        var goldEnabled = await features.IsEnabledAsync(SocialFeatureSettings.Gold, HttpContext.RequestAborted);
        var featuredRoomId = await FeaturedPublicRoom.GetAsync(database, HttpContext.RequestAborted);
        Response.Headers.CacheControl = "no-store";
        return Ok(publicRooms.Where(room => (room.Id != MeetingPoint.RoomId || allowed) &&
                (room.Category != "Oyun" || goldEnabled && (canViewGameRooms || room.Id == GoldParty.RoomId && goldPartyPublic)) &&
                (room.Id != GoldParty.RoomId || goldEnabled && (canViewGameRooms || goldPartyPublic)))
            .Select(room => WithVoicePreview(room with { IsFeaturedPublicRoom = room.Id == featuredRoomId })).ToArray());
    }

    [Authorize]
    [HttpGet("mine")]
    public async Task<ActionResult<IReadOnlyList<RoomSummaryDto>>> Mine()
    {
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var accountId))
            return Unauthorized();
        var ownedRooms = await rooms.GetOwnedRoomsAsync(accountId);
        return Ok(await WithRoomPreviewsAsync(ownedRooms, room => !room.IsPublic));
    }

    [Authorize]
    [HttpGet("groups")]
    public async Task<ActionResult<IReadOnlyList<RoomSummaryDto>>> Groups()
    {
        Guid? accountId = Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var id) ? id : null;
        var groupRooms = await rooms.GetGroupRoomsAsync(accountId);
        return Ok(await WithRoomPreviewsAsync(groupRooms, _ => true));
    }

    [Authorize]
    [HttpGet("visible-pairs")]
    public async Task<ActionResult<IReadOnlyList<RoomSummaryDto>>> VisiblePairs()
    {
        var pairRooms = await rooms.GetVisiblePairRoomsAsync();
        return Ok(await WithRoomPreviewsAsync(pairRooms, _ => true));
    }

    [Authorize]
    [HttpGet("active-pair-games")]
    public ActionResult<IReadOnlyList<ActivePairGameDto>> ActivePairGames()
    {
        var matches = matchmaking.GetRoomPairGameTables()
            .Where(match => match.Rooms.Length == 2 && match.Rooms.All(room =>
                presence.ForRoom(room.RoomId) is { IsClosed: false }))
            .Select(match => new ActivePairGameDto(
                match.Id.ToString("N"),
                match.Game,
                match.Players.Select(player => new ActivePairGamePlayerDto(player.DisplayName, player.AvatarId)).ToArray(),
                match.RoundWins,
                match.Started,
                match.Countdown,
                match.MatchFinished))
            .ToArray();
        return Ok(matches);
    }

    [Authorize]
    [HttpPut("{roomId:guid}/pair-visibility")]
    public async Task<IActionResult> SetPairVisibility(Guid roomId, SetPairVisibilityRequest request)
    {
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var accountId)) return Unauthorized();
        var live = presence.ForRoom(roomId);
        if (live is not null) await live.ActivityChange.WaitAsync(HttpContext.RequestAborted);
        try
        {
            if (!await rooms.SetPairVisibilityAsync(roomId, accountId, request.Visible)) return Forbid();
            await hub.Clients.Group($"room:{roomId}").SendAsync("roomVisibilityChanged", request.Visible);
            return NoContent();
        }
        finally { if (live is not null) live.ActivityChange.Release(); }
    }

    private async Task<RoomSummaryDto[]> WithRoomPreviewsAsync(
        IReadOnlyList<RoomSummaryDto> rooms, Func<RoomSummaryDto, bool> includeParticipants)
    {
        var pairRooms = rooms.Where(room => room.IsOneToOne && includeParticipants(room)).ToArray();
        var pairRecords = await Task.WhenAll(pairRooms.Select(async room =>
            (room.Id, Record: await database.GetAsync<FirebaseRoomRecord>($"rooms/{room.Id:N}"))));
        var records = pairRecords.Where(item => item.Record is not null)
            .ToDictionary(item => item.Id, item => item.Record!);
        var accountIds = records.Values.SelectMany(GetPairParticipantIds).Distinct().ToArray();
        var accountRecords = await Task.WhenAll(accountIds.Select(async id =>
            (Id: id, Account: await database.GetAsync<FirebaseAccountRecord>($"accounts/{id:N}"))));
        var accounts = accountRecords.ToDictionary(account => account.Id, account => account.Account);

        return rooms.Select(room =>
        {
            IReadOnlyList<RoomCardMemberDto>? pairParticipants = null;
            if (includeParticipants(room) && records.TryGetValue(room.Id, out var record))
                pairParticipants = GetPairCardParticipants(record, accounts);
            return WithVoicePreview(room, includeParticipants(room), pairParticipants);
        }).ToArray();
    }

    private RoomSummaryDto WithVoicePreview(RoomSummaryDto room, bool includeParticipants = false,
        IReadOnlyList<RoomCardMemberDto>? pairParticipants = null)
    {
        var (preview, participants) = includeParticipants
            ? presence.GetRoomCardPreview(room.Id)
            : (presence.GetVoicePreview(room.Id), null);
        return room with
        {
            MemberCount = preview.VoiceCount + preview.ListenerCount,
            VoiceCount = preview.VoiceCount,
            ListenerCount = preview.ListenerCount,
            CameraCount = preview.CameraCount,
            VoiceMembers = preview.VoiceMembers,
            Activity = preview.Activity,
            CurrentTrackTitle = preview.CurrentTrackTitle,
            OwnerExpiresAt = preview.OwnerExpiresAt,
            Participants = pairParticipants ?? participants,
            OwnerDisplayName = null,
            OwnerAvatarId = null
        };
    }

    private static Guid[] GetPairParticipantIds(FirebaseRoomRecord room) =>
        room.IsOneToOne
            ? (room.OwnerAccountId is { } ownerId ? new[] { ownerId } : [])
                .Concat(room.InvitedAccountIds)
                .Where(id => !room.KickedAccountIds.Contains(id))
                .Distinct()
                .ToArray()
            : [];

    private RoomCardMemberDto[] GetPairCardParticipants(
        FirebaseRoomRecord room, IReadOnlyDictionary<Guid, FirebaseAccountRecord?> accounts) =>
        GetPairParticipantIds(room)
            .Select(id =>
            {
                var account = accounts.GetValueOrDefault(id);
                var displayName = account?.DisplayName ?? room.Members.FirstOrDefault(member => member.Id == id)?.DisplayName;
                var live = presence.ForRoom(room.Id);
                LiveMember? liveMember = null;
                if (live is not null)
                {
                    lock (live.Sync)
                        liveMember = live.Members.Values.FirstOrDefault(member =>
                            member.AccountId == id && !member.IsHiddenFromListeners && !member.IsAdminMonitor);
                }
                return string.IsNullOrWhiteSpace(displayName) ? null :
                    new RoomCardMemberDto(liveMember?.DisplayName ?? displayName,
                        liveMember?.AvatarId ?? account?.AvatarId, room.OwnerAccountId == id,
                        presence.IsInRoom(room.Id, id));
            })
            .OfType<RoomCardMemberDto>()
            .ToArray();

    [Authorize]
    [HttpDelete("{roomId:guid}")]
    public async Task<IActionResult> Delete(Guid roomId)
    {
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var accountId))
            return Unauthorized();
        var live = presence.ForRoom(roomId);
        if (live is not null) await live.ActivityChange.WaitAsync(HttpContext.RequestAborted);
        try
        {
            if (!await rooms.DeleteOwnedAsync(accountId, roomId))
                return NotFound();
            IReadOnlyList<string> connections = [];
            if (live is { IsGroupRoom: true } && presence.BeginAdminClose(live))
                connections = presence.FinishAdminClose(live);
            var removed = false;
            foreach (var flag in matchmaking.GetFlags().Where(flag => flag.RoomId == roomId))
                removed |= matchmaking.RemoveFlag(flag.Id);
            try
            {
                if (removed) await hub.Clients.All.SendAsync("okey101FlagsChanged");
                await hub.Clients.Group($"room:{roomId}").SendAsync("roomDeleted");
            }
            finally
            {
                await Task.WhenAll(connections.Select(connection => hub.Groups.RemoveFromGroupAsync(connection, $"room:{roomId}")));
            }
            return NoContent();
        }
        finally { if (live is not null) live.ActivityChange.Release(); }
    }

    [HttpGet("{id:guid}")]
    public async Task<ActionResult<RoomDto>> Get(Guid id)
    {
        Guid? accountId = Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var idValue) ? idValue : null;
        return await rooms.GetAsync(id, accountId) is { } room ? Ok(room with { Members = [] }) : NotFound();
    }

    [HttpGet("by-code/{code}")]
    public async Task<ActionResult<RoomDto>> GetByCode(string code)
    {
        Guid? accountId = Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var idValue) ? idValue : null;
        if (accountId is { } controlRoomAdmin &&
            await rooms.GetByCodeForAdminControlRoomAsync(code, controlRoomAdmin) is { } controlRoom)
            return await moderation.CanAccessAdminRoomMenuAsync(controlRoomAdmin, "public-rooms")
                ? Ok(controlRoom with { Members = [] })
                : NotFound();
        var room = accountId is { } adminId && moderation.IsAdmin(adminId)
            ? await rooms.GetByCodeForPrimaryAdminAsync(code, adminId)
            : await rooms.GetByCodeAsync(code, accountId);
        return room is not null ? Ok(room with { Members = [] }) : NotFound();
    }

    [Authorize]
    [HttpPost("{code}/join")]
    public async Task<ActionResult<RoomDto>> Join(string code, JoinRoomRequest request)
    {
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var accountId) ||
            bool.TryParse(User.FindFirstValue("is_guest"), out var isGuest) && isGuest)
            return Unauthorized(new { detail = "Odaya katılmak için üye ol veya giriş yap." });
        if (!bool.TryParse(User.FindFirstValue("username_unique"), out var usernameUnique) || !usernameUnique)
            return Conflict(new { detail = "Odaya katılmadan önce benzersiz bir kullanıcı adı seç." });
        var isPrimaryAdmin = moderation.IsAdmin(accountId);
        var controlRoom = await rooms.GetByCodeForAdminControlRoomAsync(code, accountId);
        if (controlRoom is not null)
            return await moderation.CanAccessAdminRoomMenuAsync(accountId, "public-rooms", HttpContext.RequestAborted)
                ? Ok(controlRoom with { Members = [] })
                : NotFound();
        var existing = isPrimaryAdmin
            ? await rooms.GetByCodeForPrimaryAdminAsync(code, accountId)
            : await rooms.GetByCodeAsync(code, accountId);
        if (existing is null) return NotFound();
        if (existing.IsLocked && !isPrimaryAdmin)
            return Conflict(new { detail = "Oda kilitli; yeni katılımcı kabul edilmiyor." });
        if (isPrimaryAdmin) return Ok(existing with { Members = [] });
        return await rooms.JoinAsync(code, request, accountId) is { } room ? Ok(room with { Members = [] }) : NotFound();
    }

    [Authorize]
    [HttpPost("{roomId:guid}/unlock")]
    public async Task<IActionResult> Unlock(Guid roomId)
    {
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var accountId)) return Unauthorized();
        await features.ChangeGate.WaitAsync(HttpContext.RequestAborted);
        LiveRoom? live = null;
        var acquired = false;
        try
        {
            var room = await rooms.GetAsync(roomId, accountId);
            if (room is null || room.OwnerAccountId != accountId && !(room.IsOneToOne && room.CanKick)) return Forbid();
            live = presence.ForRoom(roomId);
            if (live is not null)
            {
                await live.ActivityChange.WaitAsync(HttpContext.RequestAborted);
                acquired = true;
            }
            if (!await rooms.SetPrivateRoomLockAsync(roomId, accountId, false)) return Forbid();
            if (live is not null)
            {
                lock (live.Sync) live.IsLocked = false;
                await hub.Clients.Group($"room:{roomId}").SendAsync("roomLockChanged", false);
            }
            return NoContent();
        }
        finally
        {
            if (acquired) live!.ActivityChange.Release();
            features.ChangeGate.Release();
        }
    }

    [Authorize]
    [HttpGet("invitations")]
    public async Task<ActionResult<IReadOnlyList<RoomInviteDto>>> Invitations()
    {
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var accountId))
            return Unauthorized();
        return Ok((await rooms.GetInvitationsAsync(accountId))
            .Select(invite => invite with
            {
                VoicePreview = invite.RequiresAcceptance ? null : presence.GetVoicePreview(invite.RoomId)
            }).ToArray());
    }

    [Authorize]
    [HttpPost("invitations/{roomId:guid}/accept")]
    public async Task<IActionResult> AcceptInvitation(Guid roomId)
    {
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var accountId))
            return Unauthorized();
        if (!await rooms.AcceptInvitationAsync(roomId, accountId))
            return NotFound(new { detail = "Kabul edilecek oda daveti bulunamadı." });
        var acceptedRoom = await rooms.GetAsync(roomId, accountId);
        if (acceptedRoom?.OwnerAccountId is { } ownerAccountId)
            await hub.Clients.Group(RoomHub.AccountGroup(ownerAccountId))
                .SendAsync("roomInvitationAccepted", roomId, accountId);
        return NoContent();
    }

    [Authorize]
    [HttpPost("invitations/{roomId:guid}/decline")]
    public async Task<IActionResult> DeclineInvitation(Guid roomId)
    {
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var accountId))
            return Unauthorized();
        return await rooms.DeclineInvitationAsync(roomId, accountId)
            ? NoContent()
            : NotFound(new { detail = "Reddedilecek oda daveti bulunamadı." });
    }

    [Authorize]
    [HttpPost("{roomId:guid}/invitations")]
    public async Task<IActionResult> Invite(Guid roomId, InviteFriendRequest request)
    {
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var accountId))
            return Unauthorized();
        if (!await rooms.InviteFriendAsync(roomId, accountId, request.AccountId))
            return Forbid();
        if (await features.IsEnabledAsync(SocialFeatureSettings.NotifyRoomInvites, HttpContext.RequestAborted))
        {
            await hub.Clients.Group(RoomHub.AccountGroup(request.AccountId)).SendAsync("roomInvitationReceived", roomId);
            push?.Enqueue(request.AccountId, new WebPushNotification("Oda daveti",
                $"{User.FindFirstValue(ClaimTypes.Name) ?? "Arkadaşın"} seni odasına davet etti.",
                $"room-invite:{roomId:N}", "/?notifications=1"));
        }
        return NoContent();
    }

    private async Task NotifyFriendsOfPublicRoomAsync(Guid ownerId, string ownerName, RoomDto room)
    {
        if (!await features.IsEnabledAsync(SocialFeatureSettings.NotifyFriendPublicRooms, HttpContext.RequestAborted))
            return;

        var friendships = await database.GetAsync<Dictionary<string, bool>>($"friendships/{ownerId:N}", HttpContext.RequestAborted);
        var friendIds = (friendships ?? [])
            .Where(pair => pair.Value && Guid.TryParseExact(pair.Key, "N", out _))
            .Select(pair => Guid.ParseExact(pair.Key, "N"))
            .Where(id => id != ownerId)
            .ToArray();
        var mutualFriends = await Task.WhenAll(friendIds.Select(async friendId =>
            (FriendId: friendId, IsMutual: await database.GetAsync<bool>($"friendships/{friendId:N}/{ownerId:N}", HttpContext.RequestAborted))));
        var createdAt = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        var notification = new FriendRoomOpenedNotification(room.Id, ownerId,
            User.FindFirstValue(ClaimTypes.Name) ?? ownerName, room.Name, room.JoinCode, createdAt);
        await Task.WhenAll(mutualFriends.Where(friend => friend.IsMutual).Select(async friend =>
        {
            var path = $"friendRoomOpenedNotifications/{friend.FriendId:N}/{room.Id:N}";
            if (!await database.TryCreateAsync(path, notification, HttpContext.RequestAborted)) return;
            await hub.Clients.Group(RoomHub.AccountGroup(friend.FriendId))
                .SendAsync("friendRoomOpened", notification, HttpContext.RequestAborted);
            push?.Enqueue(friend.FriendId, new WebPushNotification("Arkadaşın oda açtı",
                $"{notification.OwnerDisplayName} “{room.Name}” odasını açtı, hadi katıl.",
                $"friend-room:{room.Id:N}", "/?notifications=1"));
        }));
    }

    [Authorize]
    [HttpGet("{roomId:guid}/blocked")]
    public async Task<ActionResult<IReadOnlyList<RoomBlockedAccountDto>>> Blocked(Guid roomId)
    {
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var accountId))
            return Unauthorized();
        try { return Ok(await rooms.GetBlockedAccountsAsync(roomId, accountId)); }
        catch (UnauthorizedAccessException) { return Forbid(); }
    }

    [Authorize]
    [HttpDelete("{roomId:guid}/blocked/{targetId:guid}")]
    public async Task<IActionResult> Unblock(Guid roomId, Guid targetId)
    {
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var accountId))
            return Unauthorized();
        if (!await rooms.UnblockAccountAsync(roomId, accountId, targetId)) return NotFound();
        await hub.Clients.Group($"room:{roomId}").SendAsync("roomSettingChanged", "Odadan çıkarılan bir kişinin engeli kaldırıldı.");
        return NoContent();
    }

    [Authorize]
    [HttpPut("{roomId:guid}/camera-permissions")]
    public async Task<IActionResult> SetCameraPermission(Guid roomId, SetRoomCameraPermissionRequest request)
    {
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var accountId)) return Unauthorized();
        var room = await rooms.GetAsync(roomId, accountId);
        if (room is null || room.OwnerAccountId != accountId) return Forbid();
        var live = presence.GetOrCreate(roomId, room.IsPublic, room.CanUseYouTube, room.OwnerAccountId,
            room.IsOneToOne, room.MicrophoneSeats, room.SeatsRequired);
        await live.ActivityChange.WaitAsync();
        try
        {
            if (!await rooms.SetCameraPermissionAsync(roomId, accountId, request.AccountId, request.Allowed)) return Forbid();
            LiveMember[] updated;
            lock (live.Sync)
            {
                updated = live.Members.Values.Where(member => member.AccountId == request.AccountId)
                    .Select(member => member with { CanUseCamera = request.Allowed, Cam = request.Allowed && member.Cam }).ToArray();
                foreach (var member in updated) live.Members[member.ConnectionId] = member;
            }
            foreach (var member in updated) await hub.Clients.Group($"room:{roomId}").SendAsync("memberUpdated", member);
            return NoContent();
        }
        finally { live.ActivityChange.Release(); }
    }

    [Authorize]
    [HttpPut("{roomId:guid}/permissions")]
    public async Task<IActionResult> SetPermissions(Guid roomId, SetRoomPermissionsRequest request)
    {
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var accountId))
            return Unauthorized();
        var room = await rooms.GetAsync(roomId, accountId);
        if (room is null || room.OwnerAccountId != accountId) return Forbid();
        var live = presence.GetOrCreate(roomId, room.IsPublic, room.CanUseYouTube, room.OwnerAccountId,
            room.IsOneToOne, room.MicrophoneSeats, room.SeatsRequired);
        await live.ActivityChange.WaitAsync();
        try
        {
            lock (live.Sync)
                if (live.IsClosed || (request.CanInvite || request.CanKick) &&
                    !live.Members.Values.Any(member => member.AccountId == request.AccountId))
                    return Conflict(new { detail = "Moderatör yetkisi yalnızca odadaki kişilere verilebilir." });
            if (!await rooms.SetPermissionsAsync(roomId, accountId, request.AccountId, request.CanInvite, request.CanKick))
                return Forbid();
            var screenShareEnded = false;
            lock (live.Sync)
            {
                foreach (var member in live.Members.Values.Where(member => member.AccountId == request.AccountId).ToArray())
                    live.Members[member.ConnectionId] = member with { CanInvite = request.CanInvite, CanKick = request.CanKick };
                if (!request.CanInvite && !request.CanKick && live.ScreenShare is { } share &&
                    live.Members.TryGetValue(share.ConnectionId, out var presenter) &&
                    presenter.AccountId == request.AccountId && !presenter.IsRoomOwner)
                {
                    live.ScreenShare = null;
                    screenShareEnded = true;
                }
            }
            await hub.Clients.Group($"room:{roomId}").SendAsync(
                "permissionsChanged", request.AccountId, request.CanInvite, request.CanKick);
            if (screenShareEnded)
                await hub.Clients.Group($"room:{roomId}").SendAsync("screenShareChanged", (ScreenShareState?)null);
            return NoContent();
        }
        finally { live.ActivityChange.Release(); }
    }

    [HttpGet("{roomId:guid}/queue")]
    public async Task<ActionResult<IEnumerable<QueueItemDto>>> Queue(Guid roomId)
    {
        Guid? accountId = Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var idValue) ? idValue : null;
        return await rooms.GetAsync(roomId, accountId) is { } room ? Ok(room.Queue) : NotFound();
    }

    [HttpPost("{roomId:guid}/queue")]
    public async Task<ActionResult<QueueItemDto>> AddQueue(Guid roomId, AddQueueItemRequest request)
    {
        Guid? accountId = Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var idValue) ? idValue : null;
        var room = await rooms.GetAsync(roomId, accountId);
        if (room is null) return NotFound();
        if (!room.CanUseYouTube) return Forbid();
        if (room.IsPublic && room.OwnerAccountId is null && LiveRoom.IsListenerOnlyRoom(roomId))
            return Conflict(new { detail = "Bu odada sırayı değiştirmek için odaya katılmalısın." });
        return await rooms.AddQueueAsync(roomId, request) is { } item ? Ok(item) : NotFound();
    }

    [HttpDelete("{roomId:guid}/queue/{itemId:guid}")]
    public async Task<IActionResult> RemoveQueue(Guid roomId, Guid itemId)
    {
        Guid? accountId = Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var idValue) ? idValue : null;
        var room = await rooms.GetAsync(roomId, accountId);
        if (room is null) return NotFound();
        if (room.IsPublic && room.OwnerAccountId is null && LiveRoom.IsListenerOnlyRoom(roomId))
            return Conflict(new { detail = "Bu odada sırayı değiştirmek için odaya katılmalısın." });
        return await rooms.RemoveQueueAsync(roomId, itemId) ? NoContent() : NotFound();
    }
}
