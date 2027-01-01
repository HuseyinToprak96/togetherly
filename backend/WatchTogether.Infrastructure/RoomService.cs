using System.Text.Json;
using Microsoft.Extensions.Configuration;
using WatchTogether.Application.Contracts;
using WatchTogether.Application.Providers;
using WatchTogether.Domain.Entities;
using WatchTogether.Infrastructure.Persistence;
using WatchTogether.Infrastructure.Providers;

namespace WatchTogether.Infrastructure;

public sealed class RoomService(FirebaseRealtimeDatabase db, IEnumerable<IMediaProvider> providers, IConfiguration? configuration = null) : IRoomService
{
    public async Task<RoomArrivalNotification> RecordRoomArrivalAsync(Guid accountId, RoomArrivalNotification notification)
    {
        var path = $"roomArrivalNotifications/{accountId:N}";
        for (var attempt = 0; attempt < 3; attempt++)
        {
            var arrivalsTask = db.GetAsync<Dictionary<string, RoomArrivalNotification>>(path);
            var seenTask = db.GetAsync<Dictionary<string, string>>($"notificationSeen/{accountId:N}");
            await Task.WhenAll(arrivalsTask, seenTask);
            var arrivals = await arrivalsTask ?? [];
            var seenIds = (await seenTask)?.Values.ToHashSet(StringComparer.Ordinal) ?? [];
            var unread = arrivals.Values
                .Where(arrival => arrival.RoomId == notification.RoomId && !seenIds.Contains($"arrival:{arrival.Id}"))
                .OrderByDescending(arrival => arrival.CreatedAt)
                .ToArray();

            if (unread.Length > 0)
            {
                var latest = notification with { Id = unread[0].Id };
                try
                {
                    await db.UpdateAsync<RoomArrivalNotification>(
                        $"{path}/{unread[0].Id:N}", _ => latest);
                }
                catch (KeyNotFoundException)
                {
                    continue;
                }

                await Task.WhenAll(unread.Skip(1).Select(arrival =>
                    db.DeleteAsync($"{path}/{arrival.Id:N}")));
                return latest;
            }

            if (await db.TryCreateAsync($"{path}/{notification.Id:N}", notification))
                return notification;
        }

        throw new InvalidOperationException("Odaya katılım bildirimi kaydedilemedi.");
    }

    private const string YouTubePublicRoomCode = "PUB003";
    private static readonly Guid AdminControlRoomId = Guid.Parse("c0000000-0000-0000-0000-000000000099");
    private const string AdminControlRoomCode = "ADMIN001";
    private static readonly SemaphoreSlim PublicRoomCreation = new(1, 1);

    private static readonly (Guid Id, string Code, string Name, string Category)[] PublicRoomDefinitions =
    [
        (Guid.Parse("c0000000-0000-0000-0000-000000000001"), "PUB001", "Derdini Anlat", "Dertleşme"),
        (Guid.Parse("c0000000-0000-0000-0000-000000000002"), "PUB002", "İlişkiler", "İlişkiler"),
        (Guid.Parse("c0000000-0000-0000-0000-000000000003"), YouTubePublicRoomCode, "Şarkı Dinle", "Müzik"),
        (Guid.Parse("c0000000-0000-0000-0000-000000000004"), "PUB004", "Şarkı Söyle", "Müzik"),
        (Guid.Parse("c0000000-0000-0000-0000-000000000005"), "PUB005", "Bi Kahve", "Sohbet"),
        (Guid.Parse("c0000000-0000-0000-0000-000000000006"), "PUB006", "Bi Mola", "Sohbet"),
        (GoldParty.RoomId, GoldParty.JoinCode, "Altın Partisi", "Oyun"),
        (MeetingPoint.RoomId, MeetingPoint.JoinCode, "Buluşma Noktası", "Sohbet")
    ];

    public async Task<RoomDto?> GetAsync(Guid id, Guid? accountId = null)
    {
        var room = await db.GetAsync<FirebaseRoomRecord>(RoomPath(id));
        return room is null || room.IsAdminControlRoom || room.IsClosed || CardRoomExpired(room) || PairRoomExpired(room) ||
            !CanAccess(room, accountId) ||
            room.Id == GoldParty.RoomId && !await HasGoldPartyAccessAsync(accountId) ||
            room.Id == MeetingPoint.RoomId && !await HasMeetingPointAccessAsync(accountId)
            ? null : ToDto(room, accountId);
    }

    public Task<RoomDto?> GetByCodeAsync(string code, Guid? accountId = null) =>
        GetByCodeCoreAsync(code, accountId, allowPrimaryAdminAccess: false);

    public Task<RoomDto?> GetByCodeForPrimaryAdminAsync(string code, Guid adminAccountId) =>
        GetByCodeCoreAsync(code, adminAccountId, allowPrimaryAdminAccess: true);

    public async Task<RoomDto?> GetByCodeForAdminControlRoomAsync(string code, Guid adminAccountId)
    {
        var normalized = NormalizeCode(code);
        var roomId = await db.GetAsync<string>($"joinCodes/{normalized}");
        if (!Guid.TryParseExact(roomId, "N", out var id)) return null;
        var room = await db.GetAsync<FirebaseRoomRecord>(RoomPath(id));
        return room is null || !room.IsAdminControlRoom || room.IsClosed ? null : ToDto(room, adminAccountId);
    }

    public async Task<RoomDto> GetAdminControlRoomAsync(Guid adminAccountId) =>
        ToDto(await EnsureAdminControlRoomAsync(), adminAccountId);

    private async Task<RoomDto?> GetByCodeCoreAsync(string code, Guid? accountId, bool allowPrimaryAdminAccess)
    {
        var normalized = NormalizeCode(code);
        var roomId = await db.GetAsync<string>($"joinCodes/{normalized}");
        if (!Guid.TryParseExact(roomId, "N", out var id))
            return null;

        var room = await db.GetAsync<FirebaseRoomRecord>(RoomPath(id));
        if (room is null || room.IsAdminControlRoom || CardRoomExpired(room) || PairRoomExpired(room) ||
            room.IsClosed ||
            accountId is { } memberId && !allowPrimaryAdminAccess && room.KickedAccountIds.Contains(memberId) ||
            room.IsOneToOne && !allowPrimaryAdminAccess && !CanAccess(room, accountId) ||
            room.Id == GoldParty.RoomId && !await HasGoldPartyAccessAsync(accountId) ||
            room.Id == MeetingPoint.RoomId && !await HasMeetingPointAccessAsync(accountId))
            return null;
        return ToDto(room, accountId);
    }

    private async Task<bool> HasMeetingPointAccessAsync(Guid? accountId) =>
        accountId is { } id &&
        (await db.GetAsync<bool>(MeetingPoint.AllUsersAccessPath) ||
         await db.GetAsync<bool>(MeetingPoint.AccessPath(id)));

    private async Task<bool> HasGoldPartyAccessAsync(Guid? accountId)
    {
        if (await db.GetAsync<bool>(GoldParty.PublicAccessPath)) return true;
        if (accountId is not { } id || id == Guid.Empty) return false;
        var primaryAdmins = configuration?.GetSection("Moderation:AdminAccountIds").GetChildren()
            ?? Enumerable.Empty<IConfigurationSection>();
        return primaryAdmins.Any(section => Guid.TryParse(section.Value, out var admin) && admin == id) ||
            (await new RoleAuthorizationStore(db).GetAdminMenusAsync(id))
                ?.Any(menu => menu is "public-rooms" or "game-rooms") == true ||
            await db.GetAsync<bool>(GameRoomAccess.AccessPath(id));
    }

    public async Task<Guid?> GetOtherPrivateParticipantAsync(Guid roomId, Guid accountId)
    {
        var room = await db.GetAsync<FirebaseRoomRecord>(RoomPath(roomId));
        if (room is null || !room.IsOneToOne || !CanAccess(room, accountId))
            return null;

        if (room.OwnerAccountId != accountId)
            return room.OwnerAccountId;

        return room.InvitedAccountIds
            .Where(id => id != accountId && room.AcceptedAccountIds.Contains(id) && !room.KickedAccountIds.Contains(id))
            .Select(id => (Guid?)id)
            .FirstOrDefault();
    }

    public async Task<RoomDto> CreateAsync(CreateRoomRequest request, RoomCardKind? cardKind = null)
    {
        if (cardKind is not null && (!request.IsPublic || request.IsOneToOne || request.OwnerAccountId is null))
            throw new ArgumentException("Kart süresi yalnızca kullanıcıların herkese açık grup odaları için uygulanabilir.");
        if (request.OperationId is Guid operationId)
        {
            if (operationId == Guid.Empty) throw new ArgumentException("Oda işlem kimliği geçersiz.");
            var existingRoom = await db.GetAsync<FirebaseRoomRecord>(RoomPath(operationId));
            if (existingRoom is not null)
            {
                if (existingRoom.OwnerAccountId != request.OwnerAccountId)
                    throw new UnauthorizedAccessException("Oda işlem kimliği başka bir hesaba ait.");
                return ToDto(existingRoom, request.OwnerAccountId);
            }
        }
        if (!request.IsPublic || request.OwnerAccountId is not { } ownerId)
            return await CreateCoreAsync(request, cardKind);

        await PublicRoomCreation.WaitAsync();
        try
        {
            var existing = await db.GetAsync<Dictionary<string, FirebaseRoomRecord>>("rooms");
            if (request.OperationId is Guid id && existing?.Values.FirstOrDefault(room => room.Id == id && room.OwnerAccountId == ownerId) is { } created)
                return ToDto(created, ownerId);
            if (existing?.Values.Any(room => room.IsPublic && !room.IsClosed && room.OwnerAccountId == ownerId) == true)
                throw new PublicRoomLimitException();
            return await CreateCoreAsync(request, cardKind);
        }
        finally { PublicRoomCreation.Release(); }
    }

    public async Task<bool> RenameAsync(Guid roomId, Guid accountId, string name)
    {
        var normalizedName = name.Trim();
        if (normalizedName.Length is < 1 or > 60)
            throw new ArgumentException("Oda adı 1 ile 60 karakter arasında olmalı.", nameof(name));
        var renamed = false;
        try
        {
            await db.UpdateAsync<FirebaseRoomRecord>(RoomPath(roomId), room =>
            {
                renamed = !room.IsClosed && (room.OwnerAccountId == accountId || room.IsAcceptedPairParticipant(accountId) ||
                    !room.IsOneToOne && room.Permissions.Any(permission => permission.AccountId == accountId && permission.CanKick));
                if (renamed) room.Name = normalizedName;
                return room;
            });
        }
        catch (KeyNotFoundException) { return false; }
        return renamed;
    }

    private async Task<RoomDto> CreateCoreAsync(CreateRoomRequest request, RoomCardKind? cardKind)
    {
        if (request.PublicCategory is not null && (!request.IsPublic || request.OwnerAccountId is not null))
            throw new ArgumentException("Kategori yalnızca yönetici public odalarında ayarlanabilir.");
        if (request.PublicSeatCount is { } seatCount && (!request.IsPublic || seatCount is < 1 or > 20))
            throw new ArgumentException("Koltuk sayısı 1 ile 20 arasında olmalı.");
        if (request.IsPublic && request.IsOneToOne)
            throw new ArgumentException("Herkese açık oda tek kişilik özel oda olarak oluşturulamaz.");
        if ((request.ActiveGame is not null || request.PublicYouTubeEnabled) && !request.IsPublic)
            throw new ArgumentException("Oda etkinliği yalnızca public odalarda ayarlanabilir.");
        if (request.ActiveGame is not null && request.PublicYouTubeEnabled)
            throw new ArgumentException("Bir public odada yalnızca bir etkinlik kullanılabilir.");
        if (request.ActiveGame is not null &&
            (request.ActiveGame is not ("backgammon" or "memory-match" or "taboo" or "pisti") || request.PublicSeatsRequired == false))
            throw new ArgumentException("Public oyun odaları koltuk modu gerektirir.");
        if (request.ActiveGame == "taboo" &&
            (request.PublicSeatCount is null || request.PublicSeatCount.Value < 4))
            throw new ArgumentException("Tabu odası en az dört koltuk gerektirir.");
        if (request.IsOneToOne &&
            (request.OwnerAccountId is null ||
             request.InvitedFriendAccountId is null ||
             request.InvitedFriendAccountId == request.OwnerAccountId))
            throw new ArgumentException("Tek kişilik özel oda için arkadaş seçmelisin.");
        if (request.IsOneToOne && (request.PairDurationOption is not null || request.PairDurationHours is not null) &&
            (request.PairDurationOption is not ("short" or "long") || request.PairDurationHours is < 1 or > 720))
            throw new ArgumentException("İkili oda için geçerli bir süre seçmelisin.");
        if (!request.IsOneToOne && (request.PairDurationOption is not null || request.PairDurationHours is not null))
            throw new ArgumentException("Oda süresi yalnızca ikili odalar için seçilebilir.");
        if (!request.IsOneToOne && request.InvitedFriendAccountId is not null)
            throw new ArgumentException("Arkadaş yalnızca tek kişilik özel odaya eklenebilir.");
        if (request.RoomIcon is not null &&
            (!request.IsOneToOne || request.RoomIcon is not ("friends" or "couple" or "family" or "gaming")))
            throw new ArgumentException("Geçersiz oda ikonu.");

        FirebaseAccountRecord? inviter = null;
        if (request.InvitedFriendAccountId is { } friendId)
        {
            if (await db.GetAsync<bool>($"friendships/{request.OwnerAccountId:N}/{friendId:N}") != true)
                throw new UnauthorizedAccessException("Seçilen kişi arkadaş listende değil.");
            inviter = await db.GetAsync<FirebaseAccountRecord>($"accounts/{request.OwnerAccountId:N}");
            if (inviter is null) throw new UnauthorizedAccessException("Oda kurucusu bulunamadı.");
        }

        if (!request.IsPublic && request.OwnerAccountId is { } ownerAccountId && inviter is null)
            inviter = await db.GetAsync<FirebaseAccountRecord>($"accounts/{ownerAccountId:N}")
                ?? throw new UnauthorizedAccessException("Oda kurucusu bulunamadı.");
        if (request.IsPublic && request.OwnerAccountId is { } publicOwnerId)
            inviter = await db.GetAsync<FirebaseAccountRecord>($"accounts/{publicOwnerId:N}");
        string? themeId = null;
        if (inviter?.AvatarId is { } avatarId)
        {
            var options = await db.GetAsync<AvatarPresentationOptions>($"settings/avatarOptions/{avatarId}")
                ?? AvatarPresentationOptions.DefaultFor(avatarId);
            if (options.ThemeId is { } selectedTheme &&
                await db.GetAsync<bool?>($"settings/roomThemes/removed/{selectedTheme}") != true &&
                (!selectedTheme.StartsWith("upload-", StringComparison.Ordinal) ||
                 await db.GetAsync<JsonElement?>($"settings/roomThemes/uploads/{selectedTheme}") is not null))
                themeId = selectedTheme;
        }
        var host = Clean(!request.IsPublic ? inviter?.DisplayName ?? request.HostName : request.HostName, 30, "Misafir");
        var room = new FirebaseRoomRecord
        {
            Id = request.OperationId ?? Guid.NewGuid(),
            Name = Clean(request.Name, 60, request.IsPublic ? $"{host} odası" : $"{host} Odası"),
            OwnerAccountId = request.OwnerAccountId,
            IsPublic = request.IsPublic,
            CardKind = cardKind,
            PairRoomExpiresAt = request.IsOneToOne && request.PairDurationHours is { } durationHours
                ? DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() + durationHours * 3_600_000L : null,
            CardRoomExpiresAt = cardKind is null ? null : DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() +
                (cardKind == RoomCardKind.Daily ? 86_400_000L : 2_000_000L),
            Category = request.PublicCategory,
            IsOneToOne = request.IsOneToOne,
            RoomIcon = request.RoomIcon,
            MicrophoneSeats = request.PublicSeatCount ?? (request.IsPublic ? 4 : 10),
            SeatsRequired = request.PublicSeatsRequired ?? true,
            ActiveGame = request.ActiveGame,
            YouTubeEnabled = request.PublicYouTubeEnabled,
            ThemeId = themeId,
            PrivateAccessOnly = !request.IsPublic,
            InvitedAccountIds = request.InvitedFriendAccountId is { } invitedId ? [invitedId] : [],
            MemberAccountIds = request.OwnerAccountId is { } accountId ? [accountId] : [],
            Members = [new RoomMemberDto(Guid.NewGuid(), host)]
        };
        if (themeId is not null) room.PurchasedActivities[$"theme-{themeId}"] = true;

        while (true)
        {
            room.JoinCode = Random.Shared.Next(100000, 999999).ToString();
            if (!await db.TryCreateAsync($"joinCodes/{room.JoinCode}", room.Id.ToString("N"))) continue;

            var updates = new Dictionary<string, object?>
            {
                [$"rooms/{room.Id:N}"] = room
            };
            if (room.OwnerAccountId is { } ownerId)
                updates[$"ownerRooms/{ownerId:N}/{room.Id:N}"] = true;
            if (request.InvitedFriendAccountId is { } friendAccountId && inviter is not null)
            {
                updates[$"roomInvites/{friendAccountId:N}/{room.Id:N}"] = new FirebaseRoomInviteRecord(
                    room.Id, room.Name, room.JoinCode, inviter.DisplayName,
                    DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(),
                    RequiresAcceptance: request.IsOneToOne);
            }

            try
            {
                await db.PatchRootAsync(updates);
                return ToDto(room, room.OwnerAccountId);
            }
            catch
            {
                var saved = await db.GetAsync<FirebaseRoomRecord>(RoomPath(room.Id));
                if (saved is not null && saved.OwnerAccountId == room.OwnerAccountId)
                    return ToDto(saved, saved.OwnerAccountId);
                await db.DeleteIfEqualAsync($"joinCodes/{room.JoinCode}", room.Id.ToString("N"));
                throw;
            }
        }
    }

    public async Task<RoomDto?> JoinAsync(string code, JoinRoomRequest request, Guid? accountId = null)
    {
        var room = await GetByCodeAsync(code, accountId);
        if (room is null) return null;

        var joined = false;
        try
        {
            var updated = await db.UpdateAsync<FirebaseRoomRecord>(RoomPath(room.Id), current =>
            {
                joined = !current.IsClosed && !current.IsLocked && !PairRoomExpired(current) &&
                    (!current.IsPublic || current.OwnerAccountId is null || accountId is not null) &&
                    (accountId is not { } blockedId || !current.KickedAccountIds.Contains(blockedId)) &&
                    (!current.IsOneToOne ||
                    accountId is { } joiningAccount &&
                    (joiningAccount == current.OwnerAccountId || current.InvitedAccountIds.Contains(joiningAccount)) &&
                    (current.MemberAccountIds.Count < 2 || current.MemberAccountIds.Contains(joiningAccount)));
                if (!joined) return current;
                current.Members.Add(new RoomMemberDto(Guid.NewGuid(), Clean(request.DisplayName, 30, "Misafir")));
                if (accountId is { } id && !current.MemberAccountIds.Contains(id))
                    current.MemberAccountIds.Add(id);
                return current;
            });
            if (!joined) return null;
            if (accountId is { } joinedAccountId)
                await db.DeleteAsync($"roomInvites/{joinedAccountId:N}/{room.Id:N}");
            return ToDto(updated, accountId);
        }
        catch (KeyNotFoundException)
        {
            return null;
        }
    }

    public async Task<IReadOnlyList<RoomSummaryDto>> GetPublicRoomsAsync()
    {
        var rooms = new List<RoomSummaryDto>(PublicRoomDefinitions.Length);
        var roomIds = new HashSet<Guid>();
        foreach (var definition in PublicRoomDefinitions)
        {
            var room = await EnsurePublicRoomAsync(definition);
            if (!room.IsClosed) rooms.Add(ToSummary(room));
            roomIds.Add(room.Id);
        }
        var allRooms = await db.GetAsync<Dictionary<string, FirebaseRoomRecord>>("rooms");
        var dynamicRooms = allRooms?.Values.AsEnumerable() ?? Enumerable.Empty<FirebaseRoomRecord>();
        rooms.AddRange(dynamicRooms
            .Where(room => !room.IsAdminControlRoom && room.IsPublic && room.OwnerAccountId is null && room.CardKind is null && !room.IsClosed && roomIds.Add(room.Id))
            .Select(ToSummary)
            .OrderByDescending(room => room.CreatedAt));
        return rooms;
    }

    public async Task<IReadOnlyList<RoomSummaryDto>> GetGroupRoomsAsync(Guid? accountId = null)
    {
        var records = await db.GetAsync<Dictionary<string, FirebaseRoomRecord>>("rooms");
        var rooms = (records?.Values.AsEnumerable() ?? []).Where(room =>
            !room.IsAdminControlRoom && room.IsPublic && (room.OwnerAccountId is not null || room.CardKind == RoomCardKind.Daily) &&
            !room.IsClosed && !CardRoomExpired(room)).ToArray();
        var owners = await Task.WhenAll(rooms.Where(room => room.OwnerAccountId is not null).Select(room => room.OwnerAccountId!.Value).Distinct().Select(async id =>
            (Id: id, Account: await db.GetAsync<FirebaseAccountRecord>($"accounts/{id:N}"))));
        var accounts = owners.ToDictionary(owner => owner.Id, owner => owner.Account);
        return rooms.Select(room =>
        {
            var owner = room.OwnerAccountId is { } ownerId ? accounts.GetValueOrDefault(ownerId) : null;
            return ToSummary(room) with
            {
                IsOwner = accountId is not null && room.OwnerAccountId == accountId,
                OwnerDisplayName = owner?.DisplayName ?? (room.OwnerAccountId is null ? null : room.Members.FirstOrDefault()?.DisplayName),
                OwnerAvatarId = owner?.AvatarId
            };
        }).OrderByDescending(room => room.CreatedAt).ToArray();
    }

    public async Task<IReadOnlyList<RoomSummaryDto>> GetVisiblePairRoomsAsync()
    {
        var records = await db.GetAsync<Dictionary<string, FirebaseRoomRecord>>("rooms");
        return (records?.Values.AsEnumerable() ?? [])
            .Where(room => !room.IsClosed && !PairRoomExpired(room) && !room.IsPublic && room.IsOneToOne && room.IsPairVisible)
            .Select(room => ToSummary(room) with { JoinCode = "", CanEnter = false })
            .OrderByDescending(room => room.CreatedAt)
            .ToArray();
    }

    public async Task<IReadOnlyList<RoomSummaryDto>> GetOwnedRoomsAsync(Guid accountId)
    {
        var roomIdsTask = db.GetAsync<Dictionary<string, bool>>($"ownerRooms/{accountId:N}");
        var migrationTask = db.GetAsync<bool>($"accountRoomIndexMigrations/{accountId:N}");
        var allRoomsTask = db.GetAsync<Dictionary<string, FirebaseRoomRecord>>("rooms");
        await Task.WhenAll(roomIdsTask, migrationTask, allRoomsTask);
        var roomIds = await roomIdsTask ?? new Dictionary<string, bool>();
        var indexMigrationComplete = await migrationTask;
        var allRooms = await allRoomsTask;

        if (!indexMigrationComplete)
        {
            var acceptedRooms = (allRooms?.Values.AsEnumerable() ?? Enumerable.Empty<FirebaseRoomRecord>())
                .Where(room =>
                    room.IsOneToOne &&
                    !room.IsClosed && !PairRoomExpired(room) &&
                    room.OwnerAccountId != accountId &&
                    room.InvitedAccountIds.Contains(accountId) &&
                    !room.KickedAccountIds.Contains(accountId) &&
                    (room.AcceptedAccountIds.Contains(accountId) || room.MemberAccountIds.Contains(accountId)))
                .ToArray();

            var updates = new Dictionary<string, object?>
            {
                [$"accountRoomIndexMigrations/{accountId:N}"] = true
            };
            foreach (var room in acceptedRooms)
            {
                if (!room.AcceptedAccountIds.Contains(accountId))
                {
                    await db.UpdateAsync<FirebaseRoomRecord>(RoomPath(room.Id), current =>
                    {
                        if (!current.IsClosed &&
                            current.OwnerAccountId != accountId &&
                            current.InvitedAccountIds.Contains(accountId) &&
                            current.MemberAccountIds.Contains(accountId) &&
                            !current.KickedAccountIds.Contains(accountId) &&
                            !current.AcceptedAccountIds.Contains(accountId))
                            current.AcceptedAccountIds.Add(accountId);
                        return current;
                    });
                }

                updates[$"ownerRooms/{accountId:N}/{room.Id:N}"] = true;
                roomIds[room.Id.ToString("N")] = true;
            }
            await db.PatchRootAsync(updates);
        }

        foreach (var room in allRooms?.Values ?? Enumerable.Empty<FirebaseRoomRecord>())
            if (room.CardKind == RoomCardKind.Daily && room.OwnerAccountId == accountId &&
                !room.IsClosed && !CardRoomExpired(room))
                roomIds[room.Id.ToString("N")] = true;

        if (roomIds.Count == 0) return [];

        var ids = roomIds.Where(x => x.Value && Guid.TryParseExact(x.Key, "N", out _))
            .Select(x => Guid.ParseExact(x.Key, "N"))
            .ToArray();
        var records = await Task.WhenAll(ids.Select(id => db.GetAsync<FirebaseRoomRecord>(RoomPath(id))));
        var accessibleRooms = records.OfType<FirebaseRoomRecord>()
            .Where(room =>
                !room.IsClosed && !CardRoomExpired(room) && !PairRoomExpired(room) &&
                (room.OwnerAccountId == accountId ||
                 room.IsOneToOne &&
                 room.InvitedAccountIds.Contains(accountId) &&
                 room.AcceptedAccountIds.Contains(accountId) &&
                 !room.KickedAccountIds.Contains(accountId)))
            .ToList();
        foreach (var room in accessibleRooms.Where(room => !room.IsPublic && room.OwnerAccountId == accountId && !room.PrivateAccessOnly))
        {
            await db.UpdateAsync<FirebaseRoomRecord>(RoomPath(room.Id), current =>
            {
                if (current.OwnerAccountId == accountId && !current.IsPublic)
                {
                    current.PrivateAccessOnly = true;
                    if (!current.MemberAccountIds.Contains(accountId))
                        current.MemberAccountIds.Add(accountId);
                }
                return current;
            });
        }
        var owners = await Task.WhenAll(accessibleRooms.Where(room => !room.IsPublic && room.OwnerAccountId is not null)
            .Select(room => room.OwnerAccountId!.Value).Distinct().Select(async ownerId =>
                (Id: ownerId, Account: await db.GetAsync<FirebaseAccountRecord>($"accounts/{ownerId:N}"))));
        var ownerAccounts = owners.ToDictionary(owner => owner.Id, owner => owner.Account);
        return accessibleRooms
            .Select(room =>
            {
                var owner = room.OwnerAccountId is Guid id ? ownerAccounts.GetValueOrDefault(id) : null;
                return ToSummary(room) with
                {
                    IsOwner = room.OwnerAccountId == accountId,
                    OwnerDisplayName = owner?.DisplayName ?? room.Members.FirstOrDefault()?.DisplayName,
                    OwnerAvatarId = owner?.AvatarId
                };
            })
            .OrderByDescending(room => room.CreatedAt)
            .ToArray();
    }

    public async Task<IReadOnlyList<RoomInviteDto>> GetInvitationsAsync(Guid accountId)
    {
        var invites = await db.GetAsync<Dictionary<string, FirebaseRoomInviteRecord>>($"roomInvites/{accountId:N}");
        if (invites is null) return [];

        var results = new List<RoomInviteDto>();
        foreach (var (roomKey, invite) in invites)
        {
            if (!Guid.TryParseExact(roomKey, "N", out var roomId) ||
                await db.GetAsync<FirebaseRoomRecord>(RoomPath(roomId)) is not { } room)
            {
                await db.DeleteAsync($"roomInvites/{accountId:N}/{roomKey}");
                continue;
            }

            var requiresAcceptance = room.IsOneToOne &&
                room.InvitedAccountIds.Contains(accountId) &&
                !room.AcceptedAccountIds.Contains(accountId) &&
                !room.KickedAccountIds.Contains(accountId);
            if (!CanAccess(room, accountId) && !requiresAcceptance)
            {
                await db.DeleteAsync($"roomInvites/{accountId:N}/{roomKey}");
                continue;
            }

            results.Add(new RoomInviteDto(
                room.Id,
                room.Name,
                room.JoinCode,
                invite.InvitedBy,
                DateTimeOffset.FromUnixTimeMilliseconds(invite.CreatedAt).UtcDateTime,
                requiresAcceptance));
        }
        return results.OrderByDescending(invite => invite.CreatedAt).ToArray();
    }

    public async Task<bool> InviteFriendAsync(Guid roomId, Guid inviterAccountId, Guid friendAccountId)
    {
        if (inviterAccountId == friendAccountId ||
            await db.GetAsync<bool>($"friendships/{inviterAccountId:N}/{friendAccountId:N}") != true)
            return false;

        var allowed = false;
        FirebaseRoomRecord? updated = null;
        try
        {
            updated = await db.UpdateAsync<FirebaseRoomRecord>(RoomPath(roomId), room =>
            {
                allowed = (!room.IsPublic || room.OwnerAccountId is not null) && !room.IsOneToOne && !room.IsClosed &&
                    (room.OwnerAccountId == inviterAccountId ||
                     room.Permissions.Any(permission => permission.AccountId == inviterAccountId && permission.CanInvite));
                if (!allowed) return room;
                if (room.IsPublic && room.KickedAccountIds.Contains(friendAccountId)) { allowed = false; return room; }
                if (!room.InvitedAccountIds.Contains(friendAccountId))
                    room.InvitedAccountIds.Add(friendAccountId);
                room.KickedAccountIds.Remove(friendAccountId);
                room.DailyRoomKickActors.Remove(friendAccountId.ToString("N"));
                return room;
            });
        }
        catch (KeyNotFoundException)
        {
            return false;
        }

        if (!allowed || updated is null) return false;
        var inviter = await db.GetAsync<FirebaseAccountRecord>($"accounts/{inviterAccountId:N}");
        await db.PatchRootAsync(new Dictionary<string, object?>
        {
            [$"roomInvites/{friendAccountId:N}/{roomId:N}"] = new FirebaseRoomInviteRecord(
                roomId, updated.Name, updated.JoinCode, inviter?.DisplayName ?? "Bir arkadaşın",
                DateTimeOffset.UtcNow.ToUnixTimeMilliseconds())
        });
        return true;
    }

    public async Task<bool> AcceptInvitationAsync(Guid roomId, Guid accountId)
    {
        var accepted = false;
        try
        {
            await db.UpdateAsync<FirebaseRoomRecord>(RoomPath(roomId), room =>
            {
                if (!room.IsClosed &&
                    room.IsOneToOne &&
                    room.OwnerAccountId != accountId &&
                    room.InvitedAccountIds.Contains(accountId))
                {
                    if (!room.AcceptedAccountIds.Contains(accountId))
                        room.AcceptedAccountIds.Add(accountId);
                    accepted = true;
                }
                return room;
            });
        }
        catch (KeyNotFoundException)
        {
            return false;
        }

        if (accepted)
        {
            await db.PatchRootAsync(new Dictionary<string, object?>
            {
                [$"roomInvites/{accountId:N}/{roomId:N}"] = null,
                [$"ownerRooms/{accountId:N}/{roomId:N}"] = true
            });
        }
        return accepted;
    }

    public async Task<bool> DeclineInvitationAsync(Guid roomId, Guid accountId)
    {
        var declined = false;
        try
        {
            await db.UpdateAsync<FirebaseRoomRecord>(RoomPath(roomId), room =>
            {
                if (!room.IsClosed &&
                    room.IsOneToOne &&
                    room.OwnerAccountId != accountId &&
                    room.InvitedAccountIds.Contains(accountId) &&
                    !room.AcceptedAccountIds.Contains(accountId))
                {
                    room.InvitedAccountIds.Remove(accountId);
                    room.MemberAccountIds.Remove(accountId);
                    declined = true;
                }
                return room;
            });
        }
        catch (KeyNotFoundException)
        {
            return false;
        }

        if (declined) await db.DeleteAsync($"roomInvites/{accountId:N}/{roomId:N}");
        return declined;
    }

    public async Task<bool> SetPermissionsAsync(Guid roomId, Guid ownerAccountId, Guid memberAccountId, bool canInvite, bool canKick)
    {
        if (ownerAccountId == memberAccountId) return false;
        var updated = false;
        try
        {
            await db.UpdateAsync<FirebaseRoomRecord>(RoomPath(roomId), room =>
            {
                updated = false;
                if (room.IsClosed || room.IsOneToOne || room.OwnerAccountId != ownerAccountId || !room.MemberAccountIds.Contains(memberAccountId))
                    return room;

                room.Permissions.RemoveAll(permission => permission.AccountId == memberAccountId);
                if (canInvite || canKick)
                    room.Permissions.Add(new FirebaseRoomPermission(memberAccountId, canInvite, canKick));
                updated = true;
                return room;
            });
        }
        catch (KeyNotFoundException)
        {
            return false;
        }
        return updated;
    }

    public async Task<bool> SetYouTubeEnabledAsync(Guid roomId, Guid accountId, bool enabled)
    {
        var updated = false;
        try
        {
            await db.UpdateAsync<FirebaseRoomRecord>(RoomPath(roomId), room =>
            {
                updated = false;
                var canManage = room.IsAdminControlRoom || room.OwnerAccountId == accountId || room.IsAcceptedPairParticipant(accountId) ||
                    !room.IsOneToOne && room.Permissions.Any(permission => permission.AccountId == accountId && permission.CanKick);
                if (room.IsPublic && room.OwnerAccountId is null || !canManage || room.IsClosed) return room;
                room.YouTubeEnabled = enabled;
                updated = true;
                return room;
            });
        }
        catch (KeyNotFoundException)
        {
            return false;
        }
        return updated;
    }

    public async Task<bool> CanKickAsync(Guid roomId, Guid accountId)
    {
        var room = await db.GetAsync<FirebaseRoomRecord>(RoomPath(roomId));
        return room is not null && !room.IsClosed && (room.OwnerAccountId == accountId || room.IsAcceptedPairParticipant(accountId) ||
            !room.IsOneToOne && room.Permissions.Any(permission => permission.AccountId == accountId && permission.CanKick));
    }

    public async Task<bool> KickAccountAsync(Guid roomId, Guid actorAccountId, Guid targetAccountId)
    {
        if (targetAccountId == actorAccountId) return false;
        var changed = false;
        FirebaseRoomRecord? updatedRoom = null;
        try
        {
            updatedRoom = await db.UpdateAsync<FirebaseRoomRecord>(RoomPath(roomId), room =>
            {
                changed = false;
                var canKick = room.OwnerAccountId == actorAccountId ||
                    room.Permissions.Any(permission => permission.AccountId == actorAccountId && permission.CanKick);
                if (!canKick || room.OwnerAccountId == targetAccountId) return room;
                room.MemberAccountIds.Remove(targetAccountId);
                room.InvitedAccountIds.Remove(targetAccountId);
                room.CameraAllowedAccountIds.Remove(targetAccountId);
                if (!room.KickedAccountIds.Contains(targetAccountId))
                {
                    room.KickedAccountIds.Add(targetAccountId);
                    if (room.CardKind == RoomCardKind.Daily)
                        room.DailyRoomKickActors[targetAccountId.ToString("N")] = actorAccountId;
                }
                room.Permissions.RemoveAll(permission => permission.AccountId == targetAccountId);
                changed = true;
                return room;
            });
        }
        catch (KeyNotFoundException)
        {
            return false;
        }

        if (changed)
        {
            var updates = new Dictionary<string, object?>
            {
                [$"roomInvites/{targetAccountId:N}/{roomId:N}"] = null
            };
            if (updatedRoom?.IsOneToOne == true)
                updates[$"ownerRooms/{targetAccountId:N}/{roomId:N}"] = null;
            await db.PatchRootAsync(updates);
        }
        return changed;
    }

    public async Task<IReadOnlyList<RoomBlockedAccountDto>> GetBlockedAccountsAsync(Guid roomId, Guid ownerAccountId)
    {
        var room = await db.GetAsync<FirebaseRoomRecord>(RoomPath(roomId));
        if (room is null || room.IsClosed || room.OwnerAccountId != ownerAccountId)
            throw new UnauthorizedAccessException("Engellenen kişileri yalnızca oda kurucusu görebilir.");
        var accounts = await Task.WhenAll(room.KickedAccountIds.Select(async id =>
        {
            var account = await db.GetAsync<FirebaseAccountRecord>($"accounts/{id:N}");
            return new RoomBlockedAccountDto(id, account?.DisplayName ?? "Silinmiş hesap", account?.AvatarId);
        }));
        return accounts;
    }

    public async Task<bool> UnblockAccountAsync(Guid roomId, Guid ownerAccountId, Guid targetAccountId)
    {
        var changed = false;
        try
        {
            await db.UpdateAsync<FirebaseRoomRecord>(RoomPath(roomId), room =>
            {
                changed = !room.IsClosed && room.OwnerAccountId == ownerAccountId &&
                    room.KickedAccountIds.Remove(targetAccountId);
                if (changed) room.DailyRoomKickActors.Remove(targetAccountId.ToString("N"));
                return room;
            });
        }
        catch (KeyNotFoundException) { return false; }
        return changed;
    }

    public async Task<IReadOnlyList<Guid>> GetTabooBlockedAccountsAsync(Guid roomId)
    {
        var room = await db.GetAsync<FirebaseRoomRecord>(RoomPath(roomId))
            ?? throw new KeyNotFoundException("Oda bulunamadı.");
        if (room.IsClosed) throw new InvalidOperationException("Oda kapatıldı.");
        return room.TabooBlockedAccountIds;
    }

    public async Task<bool> SetTabooBlockedAsync(Guid roomId, Guid ownerAccountId, Guid targetAccountId, bool blocked)
    {
        var changed = false;
        try
        {
            await db.UpdateAsync<FirebaseRoomRecord>(RoomPath(roomId), room =>
            {
                changed = false;
                if (room.IsClosed || room.OwnerAccountId != ownerAccountId && !room.IsAcceptedPairParticipant(ownerAccountId) ||
                    targetAccountId == room.OwnerAccountId)
                    return room;
                if (blocked && !room.TabooBlockedAccountIds.Contains(targetAccountId))
                    room.TabooBlockedAccountIds.Add(targetAccountId);
                else if (!blocked)
                    room.TabooBlockedAccountIds.Remove(targetAccountId);
                changed = true;
                return room;
            });
        }
        catch (KeyNotFoundException) { return false; }
        return changed;
    }

    public async Task<bool> SetPrivateRoomLockAsync(Guid roomId, Guid actorAccountId, bool locked)
    {
        var changed = false;
        try
        {
            await db.UpdateAsync<FirebaseRoomRecord>(RoomPath(roomId), room =>
            {
                changed = false;
                var moderator = room.IsAdminControlRoom || room.IsAcceptedPairParticipant(actorAccountId) || !room.IsOneToOne && room.Permissions.Any(permission => permission.AccountId == actorAccountId &&
                    (permission.CanInvite || permission.CanKick));
                if (room.IsClosed || room.OwnerAccountId is null ||
                    room.OwnerAccountId != actorAccountId && !moderator) return room;
                room.IsLocked = locked;
                changed = true;
                return room;
            });
        }
        catch (KeyNotFoundException) { return false; }
        return changed;
    }

    public async Task<bool> SetPairVisibilityAsync(Guid roomId, Guid ownerAccountId, bool visible)
    {
        var changed = false;
        try
        {
            await db.UpdateAsync<FirebaseRoomRecord>(RoomPath(roomId), room =>
            {
                changed = !room.IsClosed && !room.IsPublic && room.IsOneToOne && room.OwnerAccountId == ownerAccountId;
                if (changed) room.IsPairVisible = visible;
                return room;
            });
        }
        catch (KeyNotFoundException) { return false; }
        return changed;
    }

    public async Task<bool> SetPrivateRoomMuteAsync(Guid roomId, Guid actorAccountId, Guid targetAccountId, bool muted)
    {
        var changed = false;
        try
        {
            await db.UpdateAsync<FirebaseRoomRecord>(RoomPath(roomId), room =>
            {
                changed = false;
                var actorIsOwner = room.OwnerAccountId == actorAccountId;
                var actorIsModerator = room.IsAdminControlRoom || room.Permissions.Any(permission => permission.AccountId == actorAccountId &&
                    (permission.CanInvite || permission.CanKick));
                var targetIsModerator = room.Permissions.Any(permission => permission.AccountId == targetAccountId &&
                    (permission.CanInvite || permission.CanKick));
                if (room.IsClosed || room.IsOneToOne || room.OwnerAccountId is null || actorAccountId == targetAccountId ||
                    room.OwnerAccountId == targetAccountId || !room.MemberAccountIds.Contains(targetAccountId) ||
                    !actorIsOwner && (!actorIsModerator || targetIsModerator)) return room;
                if (muted && !room.MutedAccountIds.Contains(targetAccountId)) room.MutedAccountIds.Add(targetAccountId);
                else if (!muted) room.MutedAccountIds.Remove(targetAccountId);
                changed = true;
                return room;
            });
        }
        catch (KeyNotFoundException) { return false; }
        return changed;
    }

    public async Task RevokeModeratorAsync(Guid roomId, Guid accountId)
    {
        try
        {
            await db.UpdateAsync<FirebaseRoomRecord>(RoomPath(roomId), room =>
            {
                if (room.OwnerAccountId != accountId)
                    room.Permissions.RemoveAll(permission => permission.AccountId == accountId);
                return room;
            });
        }
        catch (KeyNotFoundException) { }
    }

    public async Task<bool> SetSeatCountAsync(Guid roomId, Guid actorAccountId, int count)
    {
        if (count is < 1 or > 20) return false;
        var changed = false;
        try
        {
            await db.UpdateAsync<FirebaseRoomRecord>(RoomPath(roomId), room =>
            {
                changed = !room.IsClosed && room.IsPublic && room.SeatsRequired &&
                    (room.OwnerAccountId == actorAccountId ||
                     room.Permissions.Any(permission => permission.AccountId == actorAccountId && (permission.CanKick || permission.CanInvite)));
                if (changed) room.MicrophoneSeats = count;
                return room;
            });
        }
        catch (KeyNotFoundException) { return false; }
        return changed;
    }

    public async Task<bool> SetCameraPermissionAsync(Guid roomId, Guid ownerAccountId, Guid targetAccountId, bool allowed)
    {
        if (ownerAccountId == targetAccountId) return false;
        var changed = false;
        try
        {
            await db.UpdateAsync<FirebaseRoomRecord>(RoomPath(roomId), room =>
            {
                changed = !room.IsClosed && !room.IsOneToOne && room.OwnerAccountId == ownerAccountId &&
                    room.MemberAccountIds.Contains(targetAccountId) && !room.KickedAccountIds.Contains(targetAccountId);
                if (!changed) return room;
                room.CameraAllowedAccountIds.Remove(targetAccountId);
                if (allowed) room.CameraAllowedAccountIds.Add(targetAccountId);
                return room;
            });
        }
        catch (KeyNotFoundException) { return false; }
        return changed;
    }

    public async Task SetAdminPublicRoomClosedAsync(Guid roomId, bool expectedClosed, bool closed)
    {
        await PublicRoomCreation.WaitAsync();
        try
        {
            if (!closed)
            {
                var room = await db.GetAsync<FirebaseRoomRecord>(RoomPath(roomId))
                    ?? throw new InvalidOperationException("Oda durumu değişti; listeyi yenileyip tekrar dene.");
                if (room.OwnerAccountId is { } ownerId)
                {
                    var allRooms = await db.GetAsync<Dictionary<string, FirebaseRoomRecord>>("rooms");
                    if (allRooms?.Values.Any(other => other.Id != roomId && other.IsPublic && !other.IsClosed && other.OwnerAccountId == ownerId) == true)
                        throw new PublicRoomLimitException();
                }
            }
            await db.UpdateAsync<FirebaseRoomRecord>(RoomPath(roomId), current =>
            {
                if (!current.IsPublic || current.IsClosed != expectedClosed || (current.IsClosed && !current.ClosedByAdmin))
                    throw new InvalidOperationException("Oda durumu değişti; listeyi yenileyip tekrar dene.");
                current.IsClosed = closed;
                current.ClosedByAdmin = closed;
                return current;
            });
        }
        finally { PublicRoomCreation.Release(); }
    }

    public Task<bool> EnableAdminRoomBackgroundAsync(Guid roomId) =>
        SetAdminRoomBackgroundAsync(roomId, true);

    public Task<bool> DisableAdminRoomBackgroundAsync(Guid roomId) =>
        SetAdminRoomBackgroundAsync(roomId, false);

    private async Task<bool> SetAdminRoomBackgroundAsync(Guid roomId, bool enabled)
    {
        try
        {
            var updated = await db.UpdateAsync<FirebaseRoomRecord>(RoomPath(roomId), room =>
            {
                if (enabled && room.IsClosed) throw new InvalidOperationException("Oda kapatıldı.");
                room.AdminBackgroundEnabled = enabled;
                return room;
            });
            return updated.AdminBackgroundEnabled == enabled;
        }
        catch (KeyNotFoundException)
        {
            return false;
        }
    }

    public async Task RegisterMemberAsync(Guid roomId, Guid accountId)
    {
        var roomRecord = await db.UpdateAsync<FirebaseRoomRecord>(RoomPath(roomId), room =>
        {
            if (room.IsClosed || room.IsLocked ||
                room.KickedAccountIds.Contains(accountId) ||
                room.IsOneToOne &&
                accountId != room.OwnerAccountId &&
                !room.InvitedAccountIds.Contains(accountId) ||
                room.IsOneToOne &&
                !room.MemberAccountIds.Contains(accountId) &&
                room.MemberAccountIds.Count >= 2)
                throw new UnauthorizedAccessException("Bu özel odaya katılma iznin yok.");
            if (!room.MemberAccountIds.Contains(accountId))
                room.MemberAccountIds.Add(accountId);
            return room;
        });
        var updates = new Dictionary<string, object?>
        {
            [$"roomInvites/{accountId:N}/{roomId:N}"] = null
        };
        if (roomRecord.IsOneToOne && roomRecord.OwnerAccountId != accountId)
            updates[$"ownerRooms/{accountId:N}/{roomId:N}"] = true;
        await db.PatchRootAsync(updates);
    }

    public async Task<bool> DeleteOwnedAsync(Guid accountId, Guid roomId)
    {
        var room = await db.GetAsync<FirebaseRoomRecord>(RoomPath(roomId));
        if (room is null || room.OwnerAccountId != accountId) return false;
        if (room.CardKind == RoomCardKind.Unlimited)
        {
            room = await db.UpdateAsync<FirebaseRoomRecord>(RoomPath(roomId), current =>
            {
                if (current.OwnerAccountId != accountId)
                    throw new UnauthorizedAccessException("Bu odayı silme yetkin yok.");
                if (current.PendingCardTimeExtension is not null)
                    throw new InvalidOperationException("Süre uzatma işlemi tamamlanana kadar oda silinemez.");
                current.IsClosed = true;
                return current;
            });
        }

        var updates = new Dictionary<string, object?>
        {
            [$"rooms/{roomId:N}"] = null,
            [$"joinCodes/{room.JoinCode}"] = null
        };
        updates[$"ownerRooms/{accountId:N}/{roomId:N}"] = null;
        foreach (var invitedAccountId in room.InvitedAccountIds.Where(id => id != accountId))
            updates[$"ownerRooms/{invitedAccountId:N}/{roomId:N}"] = null;
        await db.PatchRootAsync(updates);
        await RoomCreationCooldown.StartAsync(db, accountId, DateTimeOffset.UtcNow.ToUnixTimeMilliseconds());
        return true;
    }

    public async Task<bool> CloseOwnedPublicRoomAsync(Guid accountId, Guid roomId)
    {
        var room = await db.GetAsync<FirebaseRoomRecord>(RoomPath(roomId));
        if (room is null || room.OwnerAccountId != accountId || !room.IsPublic) return false;

        await db.UpdateAsync<FirebaseRoomRecord>(RoomPath(roomId), current =>
        {
            if (current.OwnerAccountId != accountId || !current.IsPublic)
                throw new UnauthorizedAccessException("Bu herkese açık odayı kapatamazsın.");
            current.IsClosed = true;
            return current;
        });
        await db.PatchRootAsync(new Dictionary<string, object?>
        {
            [$"joinCodes/{room.JoinCode}"] = null,
            [$"ownerRooms/{accountId:N}/{roomId:N}"] = null
        });
        await RoomCreationCooldown.StartAsync(db, accountId, DateTimeOffset.UtcNow.ToUnixTimeMilliseconds());
        return true;
    }

    public async Task<long> BeginDailyOwnerReturnAsync(Guid roomId, Guid ownerAccountId, long until)
    {
        var updated = await db.UpdateAsync<FirebaseRoomRecord>(RoomPath(roomId), room =>
        {
            if (room.IsClosed || room.CardKind != RoomCardKind.Daily ||
                room.OwnerAccountId != ownerAccountId || CardRoomExpired(room))
                throw new InvalidOperationException("Oda kurucusunun geri dönüş süresi başlatılamadı.");
            room.DailyOwnerReturnUntil ??= until;
            room.DailyOwnerPresent = false;
            return room;
        });
        return updated.DailyOwnerReturnUntil!.Value;
    }

    public async Task<bool> CompleteDailyOwnerReturnAsync(Guid roomId, Guid ownerAccountId, long now)
    {
        var accepted = false;
        try
        {
            await db.UpdateAsync<FirebaseRoomRecord>(RoomPath(roomId), room =>
            {
                accepted = room.CardKind == RoomCardKind.Daily && !room.IsClosed && !CardRoomExpired(room) &&
                    room.OwnerAccountId == ownerAccountId &&
                    (room.DailyOwnerReturnUntil is null || room.DailyOwnerReturnUntil > now);
                if (accepted)
                {
                    room.DailyOwnerReturnUntil = null;
                    room.DailyOwnerPresent = true;
                }
                return room;
            });
        }
        catch (KeyNotFoundException) { return false; }
        return accepted;
    }

    public async Task<bool> TransferDailyRoomOwnerAsync(
        Guid roomId, Guid? previousOwner, Guid? nextOwner, bool bypassGracePeriod = false)
    {
        var accepted = false;
        var nextOwnerProfile = nextOwner is { } accountId
            ? await db.GetAsync<FirebaseAccountRecord>($"accounts/{accountId:N}")
            : null;
        try
        {
            await db.UpdateAsync<FirebaseRoomRecord>(RoomPath(roomId), room =>
            {
                accepted = false;
                if (room.IsClosed || room.CardKind != RoomCardKind.Daily || CardRoomExpired(room) ||
                    room.OwnerAccountId != previousOwner && room.OwnerAccountId != nextOwner ||
                    !bypassGracePeriod && room.OwnerAccountId == previousOwner && previousOwner is not null &&
                    (room.DailyOwnerReturnUntil is not { } until || until > DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()))
                    return room;
                if (room.OwnerAccountId == nextOwner && previousOwner != nextOwner)
                {
                    accepted = true;
                    return room;
                }
                if (previousOwner != nextOwner)
                {
                    room.KickedAccountIds.Clear();
                    room.DailyRoomKickActors.Clear();
                    room.Name = nextOwner is null
                        ? "Sahipsiz Oda"
                        : $"{Clean(nextOwnerProfile?.DisplayName, 30, "Kullanıcı")} Odası";
                }
                room.OwnerAccountId = nextOwner;
                room.DailyOwnerReturnUntil = null;
                room.DailyOwnerPresent = nextOwner is not null;
                accepted = true;
                return room;
            });
        }
        catch (KeyNotFoundException) { return false; }
        return accepted;
    }

    public async Task<IReadOnlyList<Guid>> GetExpiredCardRoomIdsAsync(long now)
    {
        var rooms = await db.GetAsync<Dictionary<string, FirebaseRoomRecord>>("rooms");
        return (rooms?.Values ?? Enumerable.Empty<FirebaseRoomRecord>())
            .Where(room => room.CardKind is not null && room.CardRoomExpiresAt is { } expiry &&
                expiry <= now && !room.CardExpiryProcessed)
            .Select(room => room.Id).ToArray();
    }

    public async Task<bool> CloseExpiredCardRoomAsync(Guid roomId, long now)
    {
        var eligible = false;
        FirebaseRoomRecord updated;
        try
        {
            updated = await db.UpdateAsync<FirebaseRoomRecord>(RoomPath(roomId), room =>
            {
                eligible = room.CardKind is not null && room.CardRoomExpiresAt is { } expiry &&
                    expiry <= now && !room.CardExpiryProcessed && room.PendingCardTimeExtension is null;
                if (eligible) room.IsClosed = true;
                return room;
            });
        }
        catch (KeyNotFoundException) { return false; }
        if (!eligible) return false;
        var updates = new Dictionary<string, object?>
        {
            [$"rooms/{roomId:N}/cardExpiryProcessed"] = true,
            [$"joinCodes/{updated.JoinCode}"] = null
        };
        if (updated.OwnerAccountId is { } owner)
            updates[$"ownerRooms/{owner:N}/{roomId:N}"] = null;
        await db.PatchRootAsync(updates);
        return true;
    }

    public async Task<IReadOnlyList<Guid>> GetExpiredPairRoomIdsAsync(long now)
    {
        var rooms = await db.GetAsync<Dictionary<string, FirebaseRoomRecord>>("rooms");
        return (rooms?.Values ?? Enumerable.Empty<FirebaseRoomRecord>())
            .Where(room => room.IsOneToOne && !room.IsClosed && room.PairRoomExpiresAt is { } expiry && expiry <= now)
            .Select(room => room.Id).ToArray();
    }

    public async Task<bool> CloseExpiredPairRoomAsync(Guid roomId, long now)
    {
        var eligible = false;
        FirebaseRoomRecord closed;
        try
        {
            closed = await db.UpdateAsync<FirebaseRoomRecord>(RoomPath(roomId), room =>
            {
                eligible = room.IsOneToOne && !room.IsClosed && room.PendingPairRoomExtension is null &&
                    room.PairRoomExpiresAt is { } expiry && expiry <= now;
                if (eligible) room.IsClosed = true;
                return room;
            });
        }
        catch (KeyNotFoundException) { return false; }
        if (!eligible) return false;

        var updates = new Dictionary<string, object?>
        {
            [$"rooms/{roomId:N}"] = null,
            [$"joinCodes/{closed.JoinCode}"] = null
        };
        foreach (var accountId in closed.InvitedAccountIds.Append(closed.OwnerAccountId ?? Guid.Empty)
                     .Where(id => id != Guid.Empty).Distinct())
        {
            updates[$"ownerRooms/{accountId:N}/{roomId:N}"] = null;
            updates[$"roomInvites/{accountId:N}/{roomId:N}"] = null;
        }
        await db.PatchRootAsync(updates);
        return true;
    }

    public async Task<bool> CloseRoomAsAdminAsync(Guid roomId)
    {
        var closed = false;
        try
        {
            await db.UpdateAsync<FirebaseRoomRecord>(RoomPath(roomId), current =>
            {
                if (current.IsClosed) return current;
                current.IsClosed = true;
                current.ClosedByAdmin = true;
                closed = true;
                return current;
            });
        }
        catch (KeyNotFoundException) { return false; }
        return closed;
    }

    public async Task<IReadOnlyList<QueueItemDto>> GetQueueAsync(Guid roomId)
    {
        var room = await db.GetAsync<FirebaseRoomRecord>(RoomPath(roomId));
        return room?.Queue.OrderBy(item => item.Position).ToArray() ?? [];
    }

    public async Task<QueueItemDto?> AddQueueAsync(Guid roomId, AddQueueItemRequest request, Guid? addedByAccountId = null, Guid? playlistId = null, Guid? playlistTrackId = null)
    {
        if (!Uri.TryCreate(request.Url?.Trim(), UriKind.Absolute, out var uri) ||
            (uri.Scheme != Uri.UriSchemeHttp && uri.Scheme != Uri.UriSchemeHttps))
            return null;
        var url = uri.ToString();
        var room = await db.GetAsync<FirebaseRoomRecord>(RoomPath(roomId));
        if (room is null || !CanUseYouTube(room)) return null;

        var provider = providers.FirstOrDefault(x => request.Provider is not null &&
                x.Provider.ToString().Equals(request.Provider, StringComparison.OrdinalIgnoreCase))
            ?? providers.FirstOrDefault(x => x.CanHandle(url));
        var metadata = provider is null
            ? new MediaMetadata(MediaProvider.CustomUrl, url, PatternMediaProvider.FallbackTitle(MediaProvider.CustomUrl, url), null, null)
            : await provider.GetMetadataAsync(url);
        var title = string.IsNullOrWhiteSpace(request.Title) ? metadata.Title : request.Title.Trim();
        QueueItemDto? added = null;

        await db.UpdateAsync<FirebaseRoomRecord>(RoomPath(roomId), room =>
        {
            var position = room.Queue.Count == 0 ? 0 : room.Queue.Max(item => item.Position) + 1;
            added = new QueueItemDto(
                Guid.NewGuid(),
                metadata.Url,
                Truncate(title, 200),
                metadata.Author,
                metadata.ThumbnailUrl,
                metadata.Provider.ToString(),
                position,
                Clean(request.AddedBy, 30, "Misafir"),
                false,
                addedByAccountId,
                playlistId,
                playlistTrackId);
            room.Queue.Add(added);
            return room;
        });

        return added;
    }

    public async Task<bool> RemoveQueueAsync(Guid roomId, Guid itemId)
    {
        var removed = false;
        try
        {
            await db.UpdateAsync<FirebaseRoomRecord>(RoomPath(roomId), room =>
            {
                removed = room.Queue.RemoveAll(item => item.Id == itemId) > 0;
                return room;
            });
            return removed;
        }
        catch (KeyNotFoundException)
        {
            return false;
        }
    }

    public async Task MarkPlayedAsync(Guid roomId, Guid itemId)
    {
        if (await db.GetAsync<FirebaseRoomRecord>(RoomPath(roomId)) is null) return;
        await db.UpdateAsync<FirebaseRoomRecord>(RoomPath(roomId), room =>
        {
            var item = room.Queue.FirstOrDefault(x => x.Id == itemId);
            if (item is not null)
            {
                var index = room.Queue.IndexOf(item);
                room.Queue[index] = item with { Played = true };
            }
            return room;
        });
    }

    public async Task<IReadOnlyList<QueueItemDto>> RemovePlayedQueueItemsAsync(Guid roomId, Guid? currentItemId)
    {
        var room = await db.UpdateAsync<FirebaseRoomRecord>(RoomPath(roomId), current =>
        {
            current.Queue.RemoveAll(item => item.Played && item.Id != currentItemId);
            return current;
        });
        return room.Queue.OrderBy(item => item.Position).ToArray();
    }

    private static string RoomPath(Guid id) => $"rooms/{id:N}";
    private static string NormalizeCode(string code) => new(code.Where(char.IsLetterOrDigit).Select(char.ToUpperInvariant).ToArray());
    private static string Clean(string? value, int max, string fallback) => string.IsNullOrWhiteSpace(value) ? fallback : Truncate(value.Trim(), max);
    private static string Truncate(string value, int max) => value.Length <= max ? value : value[..max];

    private async Task<FirebaseRoomRecord> EnsurePublicRoomAsync((Guid Id, string Code, string Name, string Category) definition)
    {
        var existing = await db.GetAsync<FirebaseRoomRecord>(RoomPath(definition.Id));
        if (existing is not null) return existing;

        var room = new FirebaseRoomRecord
        {
            Id = definition.Id,
            JoinCode = definition.Code,
            Name = definition.Name,
            IsPublic = true,
            Category = definition.Category,
            PrivateAccessOnly = false,
            MicrophoneSeats = definition.Id == GoldParty.RoomId ? 4 : 10,
            SeatsRequired = true
        };
        var roomId = room.Id.ToString("N");
        if (!await db.TryCreateAsync($"joinCodes/{room.JoinCode}", roomId) &&
            await db.GetAsync<string>($"joinCodes/{room.JoinCode}") != roomId)
            throw new InvalidOperationException($"Public room code {room.JoinCode} is already in use.");

        if (await db.TryCreateAsync(RoomPath(room.Id), room)) return room;
        return await db.GetAsync<FirebaseRoomRecord>(RoomPath(room.Id))
            ?? throw new InvalidOperationException($"Could not create public room {room.Name}.");
    }

    private async Task<FirebaseRoomRecord> EnsureAdminControlRoomAsync()
    {
        var existing = await db.GetAsync<FirebaseRoomRecord>(RoomPath(AdminControlRoomId));
        if (existing is not null)
        {
            if (!existing.IsAdminControlRoom)
                throw new InvalidOperationException("The reserved admin control room id is already in use.");
            return existing;
        }

        var room = new FirebaseRoomRecord
        {
            Id = AdminControlRoomId,
            JoinCode = AdminControlRoomCode,
            Name = "Yönetim odası",
            OwnerAccountId = Guid.Empty,
            IsPublic = true,
            SeatsRequired = false,
            IsAdminControlRoom = true,
            PrivateAccessOnly = true
        };
        var roomId = room.Id.ToString("N");
        if (!await db.TryCreateAsync($"joinCodes/{room.JoinCode}", roomId) &&
            await db.GetAsync<string>($"joinCodes/{room.JoinCode}") != roomId)
            throw new InvalidOperationException($"Reserved admin control room code {room.JoinCode} is already in use.");

        if (await db.TryCreateAsync(RoomPath(room.Id), room)) return room;
        var created = await db.GetAsync<FirebaseRoomRecord>(RoomPath(room.Id));
        return created is { IsAdminControlRoom: true }
            ? created
            : throw new InvalidOperationException("Could not create the admin control room.");
    }

    private static bool CanAccess(FirebaseRoomRecord room, Guid? accountId)
    {
        if (room.IsAdminControlRoom) return false;
        if (room.IsClosed || accountId is { } blockedId && room.KickedAccountIds.Contains(blockedId)) return false;
        if (room.IsPublic) return true;
        if (!room.PrivateAccessOnly && room.OwnerAccountId is null) return true;
        return accountId is { } id &&
            !room.KickedAccountIds.Contains(id) &&
            (room.OwnerAccountId == id ||
             (room.IsOneToOne
                 ? room.InvitedAccountIds.Contains(id) && room.AcceptedAccountIds.Contains(id)
                 : room.InvitedAccountIds.Contains(id) || room.MemberAccountIds.Contains(id)));
    }

    private static bool CanUseYouTube(FirebaseRoomRecord room) =>
        room.YouTubeEnabled || room.IsPublic && room.JoinCode == YouTubePublicRoomCode;

    private static RoomSummaryDto ToSummary(FirebaseRoomRecord room) =>
        new(room.Id, room.Name, room.JoinCode, room.CreatedAt, room.IsPublic, room.Category,
            IsOneToOne: room.IsOneToOne, IsLocked: room.IsLocked,
            VoiceCapacity: room.IsOneToOne ? 2 :
                room.IsPublic && room.SeatsRequired && !(room.OwnerAccountId is null && room.JoinCode == YouTubePublicRoomCode)
                    ? room.MicrophoneSeats : null, ThemeId: room.ThemeId, RoomIcon: room.RoomIcon,
            IsPairVisible: room.IsPairVisible, AdminBackgroundEnabled: room.AdminBackgroundEnabled,
            CardKind: room.CardKind, CardRoomExpiresAt: room.CardRoomExpiresAt,
            PairRoomExpiresAt: room.PairRoomExpiresAt);

    private static RoomDto ToDto(FirebaseRoomRecord room, Guid? accountId = null)
    {
        var permissions = accountId is { } id
            ? room.Permissions.FirstOrDefault(permission => permission.AccountId == id)
            : null;
        var isOwner = accountId is { } account && room.OwnerAccountId == account;
        var isPairParticipant = accountId is { } pairAccount && room.IsAcceptedPairParticipant(pairAccount);
        return new RoomDto(
            room.Id, room.Name, room.JoinCode, room.Members, room.Queue.OrderBy(item => item.Position).ToArray(),
            room.IsPublic, room.Category, room.OwnerAccountId,
            !room.IsAdminControlRoom && !room.IsOneToOne && (isOwner || permissions?.CanInvite == true),
            room.IsAdminControlRoom || isOwner || isPairParticipant || !room.IsOneToOne && permissions?.CanKick == true,
            CanUseYouTube(room),
            room.IsOneToOne, room.MicrophoneSeats, room.SeatsRequired, room.ActiveGame,
            room.IsAdminControlRoom || isOwner || isPairParticipant || accountId is { } cameraId && room.CameraAllowedAccountIds.Contains(cameraId),
            room.IsLocked, !isPairParticipant && accountId is { } mutedId && room.MutedAccountIds.Contains(mutedId),
            room.ThemeId, room.IsPairVisible, room.AdminBackgroundEnabled, room.IsAdminControlRoom, room.CardKind, room.CardRoomExpiresAt,
            room.DailyOwnerReturnUntil, room.DailyOwnerPresent, room.TestGameIds.ToArray(), room.CreatedAt,
            room.PairRoomExpiresAt);
    }

    private static bool CardRoomExpired(FirebaseRoomRecord room) =>
        room.CardRoomExpiresAt is { } expiry && expiry <= DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
    private static bool PairRoomExpired(FirebaseRoomRecord room) =>
        room.PairRoomExpiresAt is { } expiry && expiry <= DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
}
