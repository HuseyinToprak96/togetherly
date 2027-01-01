using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.SignalR;
using WatchTogether.Api.Hubs;
using WatchTogether.Api.Moderation;
using WatchTogether.Api.Realtime;
using WatchTogether.Application.Contracts;
using WatchTogether.Domain.Entities;
using WatchTogether.Infrastructure.Persistence;

namespace WatchTogether.Api.Controllers;

[ApiController]
[Authorize]
[Route("api/admin/public-rooms")]
public sealed class AdminPublicRoomsController(
    IRoomService rooms,
    FirebaseRealtimeDatabase database,
    ModerationService moderation,
    RoomPresence presence,
    IHubContext<RoomHub> hub,
    GameVisibilityService games,
    ILogger<AdminPublicRoomsController>? logger = null) : ControllerBase
{
    [HttpGet]
    public async Task<IActionResult> List(CancellationToken cancellationToken)
    {
        if (!await IsAdmin(cancellationToken)) return Forbid();
        await rooms.GetPublicRoomsAsync();
        var records = await database.GetAsync<Dictionary<string, FirebaseRoomRecord>>("rooms", cancellationToken);
        var featuredRoomId = await FeaturedPublicRoom.GetAsync(database, cancellationToken);
        Response.Headers.CacheControl = "no-store";
        return Ok((records?.Values.AsEnumerable() ?? []).Where(room => !room.IsAdminControlRoom && room.IsPublic && (!room.IsClosed || room.ClosedByAdmin))
            .OrderBy(room => room.Name)
            .Select(room => ProjectRoom(room, room.Id == featuredRoomId))
            .ToArray());
    }

    [HttpGet("private-rooms")]
    public async Task<IActionResult> ListPrivateRooms(CancellationToken cancellationToken)
    {
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var accountId) ||
            !moderation.IsAdmin(accountId))
            return Forbid();

        var records = await database.GetAsync<Dictionary<string, FirebaseRoomRecord>>("rooms", cancellationToken);
        Response.Headers.CacheControl = "no-store";
        return Ok((records?.Values.AsEnumerable() ?? [])
            .Where(record => !record.IsAdminControlRoom && !record.IsPublic && record.OwnerAccountId is not null && !record.IsClosed)
            .Where(record => presence.ForRoom(record.Id) is { IsClosed: false })
            .OrderBy(record => record.Name)
            .Select(room => ProjectRoom(room))
            .ToArray());
    }

    [HttpGet("control-room")]
    public async Task<IActionResult> ControlRoom(CancellationToken cancellationToken)
    {
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var accountId) ||
            !await moderation.CanAccessAdminMenuAsync(accountId, "public-rooms", cancellationToken))
            return Forbid();
        var room = await rooms.GetAdminControlRoomAsync(accountId);
        Response.Headers.CacheControl = "no-store";
        return Ok(new AdminPublicRoom(room.Id, room.Name, room.JoinCode, false,
            presence.GetMemberCount(room.Id), room.MicrophoneSeats, presence.GetOccupiedSeatCount(room.Id),
            room.SeatsRequired, room.ActiveGame, room.CanUseYouTube, false, "Yönetim", true));
    }

    [HttpGet("report-alerts")]
    public async Task<IActionResult> ReportAlerts(CancellationToken cancellationToken)
    {
        if (!await IsAdmin(cancellationToken) ||
            !Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var accountId) ||
            !await moderation.CanAccessAdminMenuAsync(accountId, "reports", cancellationToken))
            return Forbid();
        var records = await database.GetAsync<Dictionary<string, FirebaseModerationReportRecord>>(
            "moderation/reports", cancellationToken);
        var reports = (records?.Values.AsEnumerable() ?? []).ToArray();
        var alerts = new List<PublicRoomReportSummary>();
        foreach (var room in presence.Rooms)
        {
            LiveMember[] participants;
            lock (room.Sync)
            {
                if (room.IsAdminControlRoom || !room.IsPublic || room.IsClosed) continue;
                participants = room.Members.Values.Where(member => member.AccountId is not null && !member.IsHiddenFromListeners)
                    .GroupBy(member => member.AccountId!.Value).Select(group => group.First()).ToArray();
            }
            var participantIds = participants.Select(member => member.AccountId!.Value).ToHashSet();
            var targets = reports.Where(report => report.RoomId == room.Id && report.Status == "open" &&
                    participantIds.Contains(report.ReporterAccountId) && participantIds.Contains(report.TargetAccountId))
                .GroupBy(report => report.TargetAccountId)
                .Select(group => new PublicRoomReportedMember(
                    group.Key,
                    participants.First(member => member.AccountId == group.Key).DisplayName,
                    group.Select(report => report.ReporterAccountId).Distinct().Count()))
                .OrderByDescending(target => target.ReporterCount)
                .ToArray();
            alerts.Add(new PublicRoomReportSummary(room.Id, participantIds.Count, targets));
        }
        Response.Headers.CacheControl = "no-store";
        return Ok(alerts);
    }

    [HttpPost]
    public async Task<IActionResult> Create(CreateAdminPublicRoomRequest request, CancellationToken cancellationToken = default)
    {
        if (!await IsAdmin(cancellationToken)) return Forbid();
        var name = request.Name?.Trim();
        if (string.IsNullOrWhiteSpace(name) || name.Length > 60)
            return BadRequest(new { detail = "Oda adı 1 ile 60 karakter arasında olmalı." });
        if (!IsCategoryValid(request.Category))
            return BadRequest(new { detail = "Geçerli bir oda kategorisi seç." });
        if (request.SeatCount is null or < 1 or > 20)
            return BadRequest(new { detail = "Koltuk sayısı 1 ile 20 arasında olmalı." });
        if (request.Activity is not ("chat" or "game" or "youtube"))
            return BadRequest(new { detail = "Oda etkinliği sohbet, oyun veya YouTube olmalı." });
        if (request.Activity == "game" &&
            (request.Game is not ("backgammon" or "memory-match" or "taboo" or "pisti" or "okey101") || request.SeatsRequired != true))
            return BadRequest(new { detail = "Oyun odası için görünür bir oyun ve koltuk modu seçilmeli." });
        if (request.Activity == "game" && request.Game == "taboo" && request.SeatCount.Value < TabooGame.MinimumPlayers)
            return BadRequest(new { detail = "Tabu odası en az dört koltuk gerektirir." });
        if (request.Activity != "game" && request.Game is not null)
            return BadRequest(new { detail = "Oyun yalnızca oyun odalarında seçilebilir." });
        if (request.Activity == "game" && !(await games.GetAsync(cancellationToken)).GetValueOrDefault(request.Game!))
            return BadRequest(new { detail = "Seçilen oyun şu anda kullanılamıyor." });

        var activeGame = request.Activity == "game" ? request.Game : null;
        var canUseYouTube = request.Activity == "youtube";
        var room = await rooms.CreateAsync(new CreateRoomRequest(name, "Yönetim", IsPublic: true,
            PublicSeatCount: request.SeatCount, PublicSeatsRequired: request.SeatsRequired,
            ActiveGame: activeGame, PublicYouTubeEnabled: canUseYouTube, PublicCategory: request.Category));
        return Ok(new AdminPublicRoom(room.Id, room.Name, room.JoinCode, false, 0,
            room.MicrophoneSeats, 0, room.SeatsRequired, room.ActiveGame, room.CanUseYouTube, Category: room.Category));
    }

    [HttpPut("{roomId:guid}/active-game")]
    public async Task<IActionResult> SetActiveGame(Guid roomId, SetAdminPublicRoomActiveGameRequest request, CancellationToken cancellationToken)
    {
        if (!await IsAdmin(cancellationToken)) return Forbid();
        if (roomId == MeetingPoint.RoomId) return Conflict(new { detail = "Buluşma Noktası'nın özel oda ayarları değiştirilemez." });
        var isPrimaryAdmin = Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var accountId) &&
            moderation.IsAdmin(accountId);
        var knownGames = new HashSet<string>(StringComparer.Ordinal)
        {
            "element-parkour", "backgammon", "memory-match", "okey101", "taboo",
            "batak", "pisti", "draw-guess", "team-quiz", "team-ludo", "word-chain"
        };
        if (request.ActiveGame is not null && !knownGames.Contains(request.ActiveGame))
            return BadRequest(new { detail = "Geçerli bir oyun veya kapatma seçimi belirtilmeli." });

        await presence.AdminRoomChange.WaitAsync(cancellationToken);
        LiveRoom? lockedRoom = null;
        try
        {
            var record = await database.GetAsync<FirebaseRoomRecord>($"rooms/{roomId:N}", cancellationToken);
            if (record is null || record.IsAdminControlRoom ||
                !(record.IsPublic || record.IsOneToOne || record.OwnerAccountId is not null) ||
                (record.IsClosed && !record.ClosedByAdmin))
                return NotFound();
            if (!record.IsPublic && !isPrimaryAdmin) return Forbid();
            if (LiveRoom.IsListenerOnlyRoom(roomId))
                return Conflict(new { detail = "Bu odada yalnızca dinleyiciler bulunabilir." });
            var live = presence.ForRoom(roomId);
            if (!record.IsPublic && (record.IsClosed || live is null || live.IsClosed))
                return NotFound();
            if (!record.IsClosed && live is null)
            {
                var room = await rooms.GetAsync(roomId);
                if (room is null) return Conflict(new { detail = "Oda durumu değişti; tekrar dene." });
                live = presence.GetOrCreate(roomId, record.IsPublic, room.CanUseYouTube, room.OwnerAccountId, record.IsOneToOne,
                    room.MicrophoneSeats, room.SeatsRequired);
            }
            if (live is not null)
            {
                await live.ActivityChange.WaitAsync(cancellationToken);
                lockedRoom = live;
            }

            await database.UpdateAsync<FirebaseRoomRecord>($"rooms/{roomId:N}", current =>
            {
                if (!(current.IsPublic || current.IsOneToOne || current.OwnerAccountId is not null) || current.IsAdminControlRoom ||
                    current.IsClosed != record.IsClosed || (current.IsClosed && !current.ClosedByAdmin))
                    throw new InvalidOperationException("Oda durumu değişti; tekrar dene.");
                current.ActiveGame = request.ActiveGame;
                if (request.ActiveGame is not null)
                    current.YouTubeEnabled = false;
                return current;
            }, cancellationToken);

            if (live is not null)
            {
                LiveMember[] restoredMembers;
                LiveMember[] cinemaReturned = [];
                bool karaokeEnded = false;
                bool cinemaEnded = false;
                bool seatCountChanged = false;
                RoomActivity activity;
                lock (live.Sync)
                {
                    if (live.IsClosed != record.IsClosed)
                        throw new InvalidOperationException("Oda durumu değişti; tekrar dene.");
                    var previousActiveGame = live.ActiveGame;
                    restoredMembers = previousActiveGame == "taboo" && request.ActiveGame != "taboo"
                        ? live.RestoreTabooVoiceSeats()
                        : [];
                    if (request.ActiveGame is not null)
                    {
                        karaokeEnded = live.KaraokeMode;
                        cinemaEnded = live.CinemaMode;
                        (cinemaReturned, seatCountChanged) = live.RestoreCinemaSeats();
                        live.KaraokeMode = false;
                        live.KaraokeSingerConnectionId = null;
                        if (live.CanUseYouTube)
                            live.Playback = new PlaybackState(live.Playback.ItemId, false, live.CurrentPosition(), LiveRoom.Now());
                        live.CanUseYouTube = false;
                        live.RoomYouTubeEnabled = false;
                        live.CinemaMode = false;
                        live.CinemaSeats.Clear();
                    }
                    if (live.ActiveGame != request.ActiveGame)
                    {
                        live.Backgammon = null;
                        live.MemoryMatch = null;
                        live.RoomPairGame = null;
                        live.Okey101 = null;
                        live.TabooGame = null;
                        live.TeamGame = null;
                        live.ColorTurn = null;
                        live.TabooSelections.Clear();
                        live.PublicGameParticipants.Clear();
                    }
                    live.ActiveGame = request.ActiveGame;
                    activity = new RoomActivity(live.CanUseYouTube, live.ActiveGame, live.Playback,
                        live.Backgammon?.Snapshot(), live.MemoryMatch?.Snapshot());
                }
                if (!record.IsClosed)
                    await database.DeleteAsync($"roomGameCheckpoints/{roomId:N}", cancellationToken);
                if (seatCountChanged && live.OwnerAccountId is { } ownerId && !record.IsClosed)
                {
                    try
                    {
                        if (!await rooms.SetSeatCountAsync(live.Id, ownerId, live.MicrophoneSeats))
                            logger?.LogWarning("Could not persist restored voice seat count for room {RoomId}.", live.Id);
                    }
                    catch (Exception exception) when (exception is not OperationCanceledException)
                    {
                        logger?.LogWarning(exception, "Could not persist restored voice seat count for room {RoomId}.", live.Id);
                    }
                }
                foreach (var member in cinemaReturned)
                    await hub.Clients.Group($"room:{roomId}").SendAsync("memberUpdated", member, cancellationToken);
                if (seatCountChanged)
                    await hub.Clients.Group($"room:{roomId}").SendAsync("seatCountChanged", live.MicrophoneSeats, cancellationToken);
                if (karaokeEnded)
                    await hub.Clients.Group($"room:{roomId}").SendAsync("karaokeChanged", false, (string?)null, cancellationToken);
                if (cinemaEnded)
                {
                    await hub.Clients.Group($"room:{roomId}").SendAsync("cinemaSeatsChanged", new Dictionary<string, int>(), cancellationToken);
                    await hub.Clients.Group($"room:{roomId}").SendAsync("cinemaModeChanged", false, cancellationToken);
                }
                foreach (var member in restoredMembers)
                    await hub.Clients.Group($"room:{roomId}").SendAsync("memberUpdated", member, cancellationToken);
                await hub.Clients.Group($"room:{roomId}").SendAsync("roomActivityChanged", activity, cancellationToken);
            }
            return NoContent();
        }
        finally
        {
            lockedRoom?.ActivityChange.Release();
            presence.AdminRoomChange.Release();
        }
    }

    [HttpPut("{roomId:guid}/test-games")]
    public async Task<IActionResult> SetTestGames(
        Guid roomId, SetAdminPrivateRoomTestGamesRequest request, CancellationToken cancellationToken)
    {
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var accountId) ||
            !moderation.IsAdmin(accountId))
            return Forbid();
        var gameIds = request.GameIds;
        if (gameIds is null || gameIds.Distinct(StringComparer.Ordinal).Count() != gameIds.Length ||
            gameIds.Any(game => game is null || !GameVisibilityService.IsKnown(game)))
            return BadRequest(new { detail = "Yalnızca listelenen oyunlar eklenebilir." });

        await presence.AdminRoomChange.WaitAsync(cancellationToken);
        LiveRoom? live = null;
        try
        {
            var record = await database.GetAsync<FirebaseRoomRecord>($"rooms/{roomId:N}", cancellationToken);
            if (record is null || record.IsAdminControlRoom || record.IsPublic || record.OwnerAccountId is null ||
                record.IsClosed)
                return NotFound();
            if (gameIds.Any(game => !record.IsOneToOne && game == "element-parkour"))
                return BadRequest(new { detail = "İkili Element Parkuru yalnızca ikili odalara eklenebilir." });
            live = presence.ForRoom(roomId);
            if (live is null || live.IsClosed) return NotFound();

            await live.ActivityChange.WaitAsync(cancellationToken);
            try
            {
                lock (live.Sync)
                    if (live.IsClosed) return NotFound();
                await database.UpdateAsync<FirebaseRoomRecord>($"rooms/{roomId:N}", current =>
                {
                    if (current.IsAdminControlRoom || current.IsPublic || current.OwnerAccountId is null || current.IsClosed)
                        throw new InvalidOperationException("Oda durumu değişti; tekrar dene.");
                    current.TestGameIds = gameIds.ToList();
                    return current;
                }, cancellationToken);

                lock (live.Sync)
                {
                    live.TestGameIds.Clear();
                    live.TestGameIds.UnionWith(gameIds);
                }
                await hub.Clients.Group($"room:{roomId}").SendAsync(
                    "roomTestGamesChanged", gameIds, cancellationToken);
                return NoContent();
            }
            finally { live.ActivityChange.Release(); }
        }
        finally { presence.AdminRoomChange.Release(); }
    }

    [HttpPut("{roomId:guid}/details")]
    public async Task<IActionResult> SetDetails(Guid roomId, SetAdminPublicRoomDetailsRequest request, CancellationToken cancellationToken)
    {
        if (!await IsAdmin(cancellationToken)) return Forbid();
        if (roomId == MeetingPoint.RoomId) return Conflict(new { detail = "Buluşma Noktası'nın adı ve kategorisi sabittir." });
        var name = request.Name?.Trim();
        if (string.IsNullOrWhiteSpace(name) || name.Length > 60)
            return BadRequest(new { detail = "Oda adı 1 ile 60 karakter arasında olmalı." });

        await presence.AdminRoomChange.WaitAsync(cancellationToken);
        try
        {
            var record = await database.GetAsync<FirebaseRoomRecord>($"rooms/{roomId:N}", cancellationToken);
            if (record is null || !record.IsPublic || record.OwnerAccountId is not null || (record.IsClosed && !record.ClosedByAdmin)) return NotFound();
            if (!IsCategoryValid(request.Category) && request.Category != record.Category)
                return BadRequest(new { detail = "Geçerli bir oda kategorisi seç." });
            await database.UpdateAsync<FirebaseRoomRecord>($"rooms/{roomId:N}", current =>
            {
                if (!current.IsPublic || current.OwnerAccountId is not null || current.IsClosed != record.IsClosed || (current.IsClosed && !current.ClosedByAdmin))
                    throw new InvalidOperationException("Oda durumu değişti; tekrar dene.");
                current.Name = name;
                current.Category = request.Category;
                return current;
            }, cancellationToken);
            if (name != record.Name)
                await hub.Clients.Group($"room:{roomId}").SendAsync("roomNameChanged", name, cancellationToken);
            return NoContent();
        }
        finally { presence.AdminRoomChange.Release(); }
    }

    [HttpPut("{roomId:guid}/featured")]
    public async Task<IActionResult> SetFeatured(Guid roomId, SetAdminPublicRoomFeaturedRoomRequest request,
        CancellationToken cancellationToken)
    {
        if (!await IsAdmin(cancellationToken)) return Forbid();
        if (request.Featured is null) return BadRequest(new { detail = "Öne çıkarma seçimi belirtilmeli." });

        await presence.AdminRoomChange.WaitAsync(cancellationToken);
        try
        {
            if (request.Featured.Value)
            {
                var record = await database.GetAsync<FirebaseRoomRecord>($"rooms/{roomId:N}", cancellationToken);
                if (record is null || !record.IsPublic || record.IsClosed || record.OwnerAccountId is not null ||
                    record.Id == MeetingPoint.RoomId || record.Id == GoldParty.RoomId ||
                    record.Category == "Oyun" || record.ActiveGame is not null)
                    return BadRequest(new { detail = "Yalnızca açık platform odaları öne çıkarılabilir." });

                await FeaturedPublicRoom.SetAsync(database, roomId, cancellationToken);
                return NoContent();
            }

            var currentFeaturedRoomId = await FeaturedPublicRoom.GetAsync(database, cancellationToken);
            if (currentFeaturedRoomId == roomId)
                await FeaturedPublicRoom.SetAsync(database, null, cancellationToken);
            return NoContent();
        }
        finally { presence.AdminRoomChange.Release(); }
    }

    [HttpPut("{roomId:guid}/microphone-mode")]
    public async Task<IActionResult> SetMicrophoneMode(Guid roomId, SetMicrophoneModeRequest request, CancellationToken cancellationToken)
    {
        if (!await IsAdmin(cancellationToken)) return Forbid();
        if (roomId == MeetingPoint.RoomId) return Conflict(new { detail = "Buluşma Noktası'nda masa bazlı ses koltukları zorunludur." });
        if (request.SeatsRequired is null) return BadRequest(new { detail = "Ses modu belirtilmeli." });
        await presence.AdminRoomChange.WaitAsync(cancellationToken);
        LiveRoom? lockedRoom = null;
        try
        {
            var record = await database.GetAsync<FirebaseRoomRecord>($"rooms/{roomId:N}", cancellationToken);
            if (record is null || !record.IsPublic || record.OwnerAccountId is not null || (record.IsClosed && !record.ClosedByAdmin)) return NotFound();
            if (LiveRoom.IsListenerOnlyRoom(roomId))
                return Conflict(new { detail = "Bu odada yalnızca dinleyiciler bulunabilir." });
            if (record.ActiveGame is not null && record.ActiveGame != "okey101" && !request.SeatsRequired.Value)
                return Conflict(new { detail = "Oyun odalarında koltuk modu açık kalmalı." });
            var live = presence.ForRoom(roomId);
            if (!record.IsClosed && live is null)
            {
                var room = await rooms.GetAsync(roomId);
                if (room is null) return Conflict(new { detail = "Oda durumu değişti; tekrar dene." });
                live = presence.GetOrCreate(roomId, true, room.CanUseYouTube, room.OwnerAccountId, false, room.MicrophoneSeats, room.SeatsRequired);
            }
            if (live is not null)
            {
                await live.ActivityChange.WaitAsync(cancellationToken);
                lockedRoom = live;
                lock (live.Sync)
                    if (live.IsClosed != record.IsClosed) return Conflict(new { detail = "Oda durumu değişti; tekrar dene." });
            }
            await database.UpdateAsync<FirebaseRoomRecord>($"rooms/{roomId:N}", current =>
            {
                if (!current.IsPublic || current.IsClosed != record.IsClosed || (current.IsClosed && !current.ClosedByAdmin))
                    throw new InvalidOperationException("Oda durumu değişti; tekrar dene.");
                current.SeatsRequired = request.SeatsRequired.Value;
                return current;
            }, cancellationToken);
            if (live is not null)
            {
                LiveMember[] members;
                lock (live.Sync)
                {
                    if (live.SeatsRequired != request.SeatsRequired.Value)
                    {
                        live.SeatsRequired = request.SeatsRequired.Value;
                        foreach (var member in live.Members.Values.ToArray())
                            live.Members[member.ConnectionId] = member with {
                                SeatIndex = null,
                                Mic = live.SeatsRequired ? false : member.Mic,
                                ExpiresAt = live.SeatsRequired ? null : member.ExpiresAt
                            };
                    }
                    members = live.Members.Values.ToArray();
                }
                await hub.Clients.Group($"room:{roomId}").SendAsync("microphoneModeChanged", live.SeatsRequired, members);
            }
            return NoContent();
        }
        finally
        {
            lockedRoom?.ActivityChange.Release();
            presence.AdminRoomChange.Release();
        }
    }

    [HttpPut("{roomId:guid}/seats")]
    public async Task<IActionResult> SetSeats(Guid roomId, SetAdminPublicRoomSeatsRequest request, CancellationToken cancellationToken)
    {
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var accountId) ||
            (!await moderation.IsAdministratorAsync(accountId, cancellationToken) && !await IsAdmin(cancellationToken)))
            return Forbid();
        if (roomId == MeetingPoint.RoomId) return Conflict(new { detail = "Buluşma Noktası'nda masa koltukları sabittir." });
        if (request.SeatCount is null or < 1 or > 20)
            return BadRequest(new { detail = "Koltuk sayısı 1 ile 20 arasında olmalı." });
        await presence.AdminRoomChange.WaitAsync(cancellationToken);
        LiveRoom? lockedRoom = null;
        try
        {
            var record = await database.GetAsync<FirebaseRoomRecord>($"rooms/{roomId:N}", cancellationToken);
            if (record is null || !record.IsPublic || record.OwnerAccountId is not null || (record.IsClosed && !record.ClosedByAdmin)) return NotFound();
            if (LiveRoom.IsListenerOnlyRoom(roomId))
                return Conflict(new { detail = "Bu odada koltuk bulunmuyor." });
            var live = presence.ForRoom(roomId);
            if (!record.IsClosed && live is null)
            {
                var room = await rooms.GetAsync(roomId);
                if (room is null) return Conflict(new { detail = "Oda durumu değişti; tekrar dene." });
                live = presence.GetOrCreate(roomId, true, room.CanUseYouTube, room.OwnerAccountId, false, room.MicrophoneSeats, room.SeatsRequired);
            }
            if (live is not null)
            {
                await live.ActivityChange.WaitAsync(cancellationToken);
                lockedRoom = live;
                lock (live.Sync)
                {
                    if (live.IsClosed != record.IsClosed)
                        return Conflict(new { detail = "Oda durumu değişti; tekrar dene." });
                    if (live.Members.Values.Count(member => member.SeatIndex is not null) > request.SeatCount.Value)
                        return Conflict(new { detail = "Koltuk sayısı oturan kişi sayısının altına indirilemez." });
                }
            }
            await database.UpdateAsync<FirebaseRoomRecord>($"rooms/{roomId:N}", current =>
            {
                if (!current.IsPublic || current.IsClosed != record.IsClosed || (current.IsClosed && !current.ClosedByAdmin))
                    throw new InvalidOperationException("Oda durumu değişti; tekrar dene.");
                current.MicrophoneSeats = request.SeatCount.Value;
                return current;
            });
            if (live is not null)
            {
                LiveMember[] moved;
                lock (live.Sync)
                {
                    live.MicrophoneSeats = request.SeatCount.Value;
                    var occupied = live.Members.Values.Where(member => member.SeatIndex is not null)
                        .OrderBy(member => member.SeatIndex).ToArray();
                    var changed = new List<LiveMember>();
                    for (var index = 0; occupied.Any(member => member.SeatIndex >= request.SeatCount.Value) && index < occupied.Length; index++)
                    {
                        if (occupied[index].SeatIndex == index) continue;
                        var updated = occupied[index] with { SeatIndex = index };
                        live.Members[updated.ConnectionId] = updated;
                        changed.Add(updated);
                    }
                    moved = changed.ToArray();
                }
                foreach (var member in moved)
                    await hub.Clients.Group($"room:{roomId}").SendAsync("memberUpdated", member);
                await hub.Clients.Group($"room:{roomId}").SendAsync("seatCountChanged", request.SeatCount.Value);
            }
            return NoContent();
        }
        finally
        {
            lockedRoom?.ActivityChange.Release();
            presence.AdminRoomChange.Release();
        }
    }

    [HttpPut("{roomId:guid}/closed")]
    public async Task<IActionResult> SetClosed(Guid roomId, SetAdminPublicRoomClosedRequest request, CancellationToken cancellationToken)
    {
        if (!await IsAdmin(cancellationToken)) return Forbid();
        if (request.Closed is null) return BadRequest(new { detail = "Oda durumu belirtilmeli." });
        await presence.AdminRoomChange.WaitAsync(cancellationToken);
        LiveRoom? lockedRoom = null;
        try
        {
            var record = await database.GetAsync<FirebaseRoomRecord>($"rooms/{roomId:N}", cancellationToken);
            if (record is null || !record.IsPublic || record.OwnerAccountId is not null) return NotFound();
            if (record.IsClosed && !record.ClosedByAdmin)
                return Conflict(new { detail = "Bu oda kurucusu tarafından kapatılmış." });
            if (request.Closed.Value == record.IsClosed) return NoContent();

            var live = presence.ForRoom(roomId);
            if (request.Closed.Value)
            {
                var room = await rooms.GetAsync(roomId, Guid.Parse(User.FindFirstValue(ClaimTypes.NameIdentifier)!));
                if (room is null) return Conflict(new { detail = "Oda artık açık değil." });
                live ??= presence.GetOrCreate(roomId, true, room.CanUseYouTube, room.OwnerAccountId, false, room.MicrophoneSeats, room.SeatsRequired);
            }
            if (live is not null)
            {
                await live.ActivityChange.WaitAsync(cancellationToken);
                lockedRoom = live;
            }
            if (request.Closed.Value && live is not null)
            {
                if (!presence.BeginAdminClose(live))
                    return Conflict(new { detail = "Oda zaten kapatılıyor; tekrar dene." });
            }

            try
            {
                await rooms.SetAdminPublicRoomClosedAsync(roomId, record.IsClosed, request.Closed.Value);
            }
            catch (PublicRoomLimitException exception)
            {
                return Conflict(new { detail = exception.Message });
            }
            catch
            {
                if (request.Closed.Value && live is not null) presence.ReopenAfterAdminClose(live);
                throw;
            }

            if (request.Closed.Value && live is not null)
            {
                var connections = presence.FinishAdminClose(live);
                var group = $"room:{roomId}";
                try
                {
                    await hub.Clients.Group(group).SendAsync("roomClosed");
                }
                finally
                {
                    await Task.WhenAll(connections.Select(connection => hub.Groups.RemoveFromGroupAsync(connection, group)));
                }
            }
            else if (live is not null)
            {
                presence.ReopenAfterAdminClose(live);
            }
            return NoContent();
        }
        finally
        {
            lockedRoom?.ActivityChange.Release();
            presence.AdminRoomChange.Release();
        }
    }

    private async Task<bool> IsAdmin(CancellationToken cancellationToken) =>
        Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var accountId) &&
        await moderation.CanAccessAdminMenuAsync(accountId, "public-rooms", cancellationToken);

    private AdminPublicRoom ProjectRoom(FirebaseRoomRecord record, bool isFeaturedPublicRoom = false)
    {
        var live = presence.ForRoom(record.Id);
        var participants = Array.Empty<AdminPublicRoomParticipant>();
        if (live is not null)
        {
            lock (live.Sync)
            {
                if (!live.IsClosed)
                {
                    var now = LiveRoom.Now();
                    participants = live.Members.Values.Where(member => !member.IsHiddenFromListeners)
                        .Select(member => new AdminPublicRoomParticipant(member.DisplayName, member.AvatarId,
                            member.Mic, member.Cam, member.SeatIndex, live.IsInVoice(member, now)))
                        .ToArray();
                }
            }
        }

        var isClosed = record.IsClosed || live?.IsClosed == true;
        var preview = presence.GetVoicePreview(record.Id);
        return new AdminPublicRoom(record.Id, record.Name, record.JoinCode, isClosed,
            isClosed ? 0 : participants.Length, record.IsOneToOne ? 2 : record.MicrophoneSeats,
            isClosed ? 0 : record.IsOneToOne ? participants.Length : participants.Count(member => member.SeatIndex is not null),
            record.SeatsRequired, live?.ActiveGame ?? record.ActiveGame,
            live?.CanUseYouTube == true || record.YouTubeEnabled || LiveRoom.IsListenerOnlyRoom(record.Id),
            LiveRoom.IsListenerOnlyRoom(record.Id), record.Category,
            CanManage: record.OwnerAccountId is null && record.Id != MeetingPoint.RoomId,
            OwnerAccountId: record.OwnerAccountId, Participants: participants,
            VoiceCount: isClosed ? 0 : preview.VoiceCount,
            VoiceCapacity: record.SeatsRequired && !LiveRoom.IsListenerOnlyRoom(record.Id) ? record.MicrophoneSeats : null,
            ListenerCount: isClosed ? 0 : preview.ListenerCount,
            CameraCount: isClosed ? 0 : preview.CameraCount,
            VoiceMembers: isClosed ? [] : preview.VoiceMembers.ToArray(),
            Activity: isClosed ? null : preview.Activity,
            CurrentTrackTitle: isClosed ? null : preview.CurrentTrackTitle,
            IsPublic: record.IsPublic, IsOneToOne: record.IsOneToOne,
            TestGameIds: record.TestGameIds.ToArray(),
            IsMeetingPoint: record.Id == MeetingPoint.RoomId,
            IsFeaturedPublicRoom: isFeaturedPublicRoom);
    }

    private static bool IsCategoryValid(string? category) =>
        category is null or "Dertleşme" or "İlişkiler" or "Müzik" or "Dinleme" or "Sohbet";
}

public sealed record CreateAdminPublicRoomRequest(
    string? Name, int? SeatCount, bool? SeatsRequired = null, string? Activity = "chat", string? Game = null, string? Category = null);
public sealed record SetAdminPublicRoomActiveGameRequest(string? ActiveGame);
public sealed record SetAdminPrivateRoomTestGamesRequest(string[]? GameIds);
public sealed record SetAdminPublicRoomDetailsRequest(string? Name, string? Category);
public sealed record SetAdminPublicRoomFeaturedRoomRequest(bool? Featured);
public sealed record SetMicrophoneModeRequest(bool? SeatsRequired);
public sealed record SetAdminPublicRoomClosedRequest(bool? Closed);
public sealed record SetAdminPublicRoomSeatsRequest(int? SeatCount);
public sealed record AdminPublicRoom(
    Guid Id, string Name, string JoinCode, bool IsClosed, int MemberCount, int SeatCount, int OccupiedSeats,
    bool SeatsRequired, string? ActiveGame = null, bool CanUseYouTube = false, bool ListenerOnly = false, string? Category = null,
    bool IsAdminControlRoom = false, bool CanManage = true, Guid? OwnerAccountId = null,
    AdminPublicRoomParticipant[]? Participants = null, int VoiceCount = 0, int? VoiceCapacity = null,
    int ListenerCount = 0, RoomVoiceMemberDto[]? VoiceMembers = null, string? Activity = null,
    string? CurrentTrackTitle = null, int CameraCount = 0, bool IsPublic = true, bool IsOneToOne = false,
    string[]? TestGameIds = null, bool IsMeetingPoint = false, bool IsFeaturedPublicRoom = false);
public sealed record AdminPublicRoomParticipant(
    string DisplayName, string? AvatarId, bool Mic, bool Cam, int? SeatIndex, bool IsInVoice);
public sealed record PublicRoomReportSummary(Guid RoomId, int ParticipantCount, PublicRoomReportedMember[] Targets);
public sealed record PublicRoomReportedMember(Guid AccountId, string DisplayName, int ReporterCount);
