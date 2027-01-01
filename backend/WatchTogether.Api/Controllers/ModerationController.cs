using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.AspNetCore.SignalR;
using WatchTogether.Api.Authentication;
using WatchTogether.Api.Hubs;
using WatchTogether.Api.Moderation;
using WatchTogether.Api.Realtime;
using WatchTogether.Application.Contracts;
using WatchTogether.Domain.Entities;
using WatchTogether.Infrastructure.Persistence;

namespace WatchTogether.Api.Controllers;

[ApiController]
[Authorize]
[Route("api/moderation")]
public sealed class ModerationController(
    FirebaseRealtimeDatabase db,
    IRoomService rooms,
    ModerationService moderation,
    RoomPresence presence,
    GoldWalletService wallet,
    UsernameRegistry usernames,
    IHubContext<RoomHub> hub) : ControllerBase
{
    [HttpGet("me")]
    public async Task<ActionResult<ModerationAccessDto>> Me(CancellationToken cancellationToken)
    {
        if (!TryGetAccount(out var accountId)) return Unauthorized();
        var isPrimaryAdmin = moderation.IsAdmin(accountId);
        var delegated = isPrimaryAdmin ? null : await moderation.GetDelegatedAdminAsync(accountId, cancellationToken);
        var isAdmin = isPrimaryAdmin || delegated is not null;
        var menus = isPrimaryAdmin ? AdminPermissions.Menus.Order().ToArray() :
            await moderation.GetAccountMenusAsync(accountId, cancellationToken);
        var maximumBanMinutes = await moderation.MaximumBanMinutesAsync(accountId, cancellationToken);
        var isInvisible = isAdmin && await moderation.IsInvisibleModeEnabledAsync(accountId, cancellationToken);
        var goldEnabled = await db.GetAsync<bool?>("settings/socialFeatures/gold", cancellationToken) ?? true;
        var canViewGameRooms = goldEnabled && (isPrimaryAdmin ||
            delegated?.Menus?.Contains("game-rooms", StringComparer.Ordinal) == true ||
            await db.GetAsync<bool>(GameRoomAccess.AccessPath(accountId), cancellationToken) ||
            await moderation.CanAccessAdminRoomMenuAsync(accountId, "public-rooms", cancellationToken));
        Response.Headers.CacheControl = "no-store";
        return Ok(new ModerationAccessDto(isAdmin, maximumBanMinutes > 0, maximumBanMinutes,
            isPrimaryAdmin, menus, isInvisible,
            canViewGameRooms));
    }

    [HttpGet("username-changes")]
    public async Task<IActionResult> UsernameChanges(CancellationToken cancellationToken)
    {
        if (!await HasMenuAsync("members", cancellationToken)) return Forbid();
        var changes = await db.GetAsync<Dictionary<string, Dictionary<string, UsernameChangeRequestRecord>>>(
            "usernameChanges", cancellationToken) ?? [];
        var pending = changes
            .SelectMany(account => account.Value.Values)
            .Where(change => change.Status == "pending")
            .OrderByDescending(change => change.CreatedAt)
            .Select(change => new UsernameChangeDto(change.Id, change.AccountId,
                change.PreviousName, change.NewName, change.CreatedAt))
            .ToArray();
        Response.Headers.CacheControl = "no-store";
        return Ok(pending);
    }

    [HttpPut("username-changes/{accountId:guid}/{changeId:guid}/approve")]
    public async Task<IActionResult> ApproveUsernameChange(Guid accountId, Guid changeId, CancellationToken cancellationToken)
    {
        if (!await HasMenuAsync("members", cancellationToken)) return Forbid();
        if (!TryGetAccount(out var reviewerId)) return Unauthorized();
        var path = $"usernameChanges/{accountId:N}/{changeId:N}";
        var change = await db.GetAsync<UsernameChangeRequestRecord>(path, cancellationToken);
        if (change is null || change.Status != "pending") return NotFound();
        var account = await db.GetAsync<FirebaseAccountRecord>($"accounts/{accountId:N}", cancellationToken);
        if (account is null || !UsernameRegistry.AreEquivalent(account.DisplayName, change.NewName))
            return Conflict(new { detail = "Bu kullanıcı adı değişikliği artık geçerli değil." });
        await db.UpdateAsync<UsernameChangeRequestRecord>(path, current =>
            current with { Status = "approved", ReviewedBy = reviewerId,
                ReviewedAt = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() }, cancellationToken);
        return NoContent();
    }

    [HttpPut("username-changes/{accountId:guid}/{changeId:guid}/inappropriate")]
    public async Task<IActionResult> MarkUsernameChangeInappropriate(Guid accountId, Guid changeId, CancellationToken cancellationToken)
    {
        if (!await HasMenuAsync("members", cancellationToken)) return Forbid();
        if (!TryGetAccount(out var reviewerId)) return Unauthorized();
        var path = $"usernameChanges/{accountId:N}/{changeId:N}";
        var change = await db.GetAsync<UsernameChangeRequestRecord>(path, cancellationToken);
        if (change is null || change.Status != "pending") return NotFound();

        var account = await db.GetAsync<FirebaseAccountRecord>($"accounts/{accountId:N}", cancellationToken);
        if (account is not null && UsernameRegistry.AreEquivalent(account.DisplayName, change.NewName))
        {
            await usernames.ReleaseAsync(change.NewName, accountId, cancellationToken);
            string temporaryName;
            do
            {
                temporaryName = $"Uygunsuz{RandomNumberGenerator.GetInt32(10000, 100000)}";
            } while (!await usernames.TryClaimAsync(temporaryName, accountId, cancellationToken));

            var policy = await db.GetAsync<UsernameChangePolicy>("settings/usernameChangePolicy", cancellationToken) ?? new();
            var now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
            await db.UpdateAsync<FirebaseAccountRecord>($"accounts/{accountId:N}", current =>
                current with
                {
                    DisplayName = temporaryName,
                    UsernameChangeAvailableAt = now + checked((long)policy.CooldownHours * 3600 * 1000),
                    UsernameWasInappropriate = policy.CooldownHours > 0
                }, cancellationToken);
        }
        await db.UpdateAsync<UsernameChangeRequestRecord>(path, current =>
            current with { Status = "inappropriate", ReviewedBy = reviewerId,
                ReviewedAt = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() }, cancellationToken);
        return NoContent();
    }

    [HttpPut("invisible-mode")]
    public async Task<ActionResult<SetAdminInvisibleModeResponse>> SetInvisibleMode(
        SetAdminInvisibleModeRequest request, CancellationToken cancellationToken)
    {
        if (!TryGetAccount(out var accountId)) return Unauthorized();
        if (!await moderation.IsAdministratorAsync(accountId, cancellationToken)) return Forbid();
        if (request.Invisible is not bool enabled)
            return BadRequest(new { detail = "Görünmezlik ayarı geçersiz." });

        await moderation.SetInvisibleModeAsync(accountId, enabled, cancellationToken);
        foreach (var live in presence.Rooms)
        {
            await live.ActivityChange.WaitAsync(cancellationToken);
            try
            {
                LiveMember[] updated;
                bool? adminBackgroundState = null;
                lock (live.Sync)
                {
                    updated = live.Members.Values
                        .Where(member => member.AccountId == accountId &&
                            member.IsHiddenFromListeners != enabled)
                        .Select(member => member with { IsHiddenFromListeners = enabled })
                        .ToArray();
                    foreach (var member in updated)
                        live.Members[member.ConnectionId] = member;

                    if (moderation.IsAdmin(accountId))
                    {
                        var visiblePrimaryAdmin = live.Members.Values.Any(member =>
                            member.AccountId is { } memberAccountId &&
                            moderation.IsAdmin(memberAccountId) &&
                            !member.IsHiddenFromListeners);
                        if (visiblePrimaryAdmin != live.AdminBackgroundEnabled)
                            adminBackgroundState = visiblePrimaryAdmin;
                    }
                }
                foreach (var member in updated)
                    await hub.Clients.Group($"room:{live.Id}")
                        .SendAsync("memberUpdated", member, cancellationToken);

                if (adminBackgroundState is { } backgroundEnabled)
                {
                    var backgroundUpdated = backgroundEnabled
                        ? await rooms.EnableAdminRoomBackgroundAsync(live.Id)
                        : await rooms.DisableAdminRoomBackgroundAsync(live.Id);
                    if (!backgroundUpdated)
                        return StatusCode(StatusCodes.Status500InternalServerError,
                            new { detail = "Oda arka planı güncellenemedi." });

                    lock (live.Sync) live.AdminBackgroundEnabled = backgroundEnabled;
                    await hub.Clients.Group($"room:{live.Id}")
                        .SendAsync("roomAdminBackgroundChanged", backgroundEnabled, cancellationToken);
                }
            }
            finally { live.ActivityChange.Release(); }
        }

        await hub.Clients.Group(RoomHub.AccountGroup(accountId))
            .SendAsync("adminInvisibleModeChanged", enabled, cancellationToken);
        Response.Headers.CacheControl = "no-store";
        return Ok(new SetAdminInvisibleModeResponse(enabled));
    }

    [HttpGet("admins")]
    public async Task<IActionResult> Administrators(CancellationToken cancellationToken)
    {
        if (!IsAdmin()) return Forbid();
        var assignments = await db.GetAsync<Dictionary<string, CustomRoleAssignment>>("customRoles/accounts", cancellationToken);
        var administrators = (assignments ?? [])
            .Where(item => item.Value?.RoleIds?.Contains(RoleAuthorizationStore.AdminRoleId) == true &&
                Guid.TryParseExact(item.Key, "N", out var id) && !moderation.IsAdmin(id))
            .Select(item => Guid.ParseExact(item.Key, "N")).ToArray();
        var accounts = await Task.WhenAll(administrators.Select(record =>
            db.GetAsync<FirebaseAccountRecord>($"accounts/{record:N}", cancellationToken)));
        var permissions = await Task.WhenAll(administrators.Select(id => moderation.GetDelegatedAdminAsync(id, cancellationToken)));
        Response.Headers.CacheControl = "no-store";
        return Ok(administrators.Select((record, index) => new
        {
            accountId = record, menus = permissions[index]?.Menus ?? [], createdAt = 0,
            displayName = accounts[index]?.DisplayName ?? "Hesap bulunamadı",
            email = accounts[index]?.Email ?? ""
        }).ToArray());
    }

    [HttpPut("admins")]
    public async Task<IActionResult> SetAdministrator(SetAdministratorRequest request, CancellationToken cancellationToken)
    {
        if (!TryGetAccount(out var actorId)) return Unauthorized();
        if (!moderation.IsAdmin(actorId)) return Forbid();
        await Task.CompletedTask;
        return StatusCode(StatusCodes.Status410Gone, new { detail = "Admin atamaları ve menü yetkileri artık rollerden yönetilir." });
    }

    [HttpDelete("admins/{accountId:guid}")]
    public async Task<IActionResult> RemoveAdministrator(Guid accountId, CancellationToken cancellationToken)
    {
        if (!IsAdmin()) return Forbid();
        await Task.CompletedTask;
        return StatusCode(StatusCodes.Status410Gone, new { detail = "Admin atamaları artık rollerden yönetilir." });
    }

    [HttpPost("reports")]
    [EnableRateLimiting("moderation-reports")]
    public async Task<IActionResult> Report(CreateUserReportRequest request, CancellationToken cancellationToken)
    {
        if (!TryGetAccount(out var reporterId)) return Unauthorized();
        if (request.TargetAccountId == reporterId)
            return BadRequest(new { detail = "Kendini raporlayamazsın." });

        var reason = CleanReason(request.Reason);
        if (reason is null)
            return BadRequest(new { detail = "Rapor nedeni 5-500 karakter arasında olmalı." });
        if (!presence.AreAccountsInRoom(request.RoomId, reporterId, request.TargetAccountId))
            return BadRequest(new { detail = "Bu kişiyi yalnızca aynı odadayken raporlayabilirsin." });

        var target = await db.GetAsync<FirebaseAccountRecord>($"accounts/{request.TargetAccountId:N}", cancellationToken);
        if (target is null) return NotFound(new { detail = "Hesap bulunamadı." });
        if (await moderation.IsAdministratorAsync(target.Id, cancellationToken))
            return BadRequest(new { detail = "Yönetici hesapları raporlanamaz." });
        var room = await db.GetAsync<FirebaseRoomRecord>($"rooms/{request.RoomId:N}", cancellationToken);
        var ownerReportedGroupMember = room is { IsPublic: true, IsOneToOne: false } &&
            room.OwnerAccountId == reporterId && room.OwnerAccountId != target.Id;
        var existingReports = await db.GetAsync<Dictionary<string, FirebaseModerationReportRecord>>(
            "moderation/reports", cancellationToken);
        if (ownerReportedGroupMember)
        {
            await db.PatchRootAsync(new Dictionary<string, object?>
            {
                [$"rooms/{request.RoomId:N}/ownerReportedAccounts/{target.Id:N}"] = true
            }, cancellationToken);
            foreach (var member in presence.ApplyOwnerReport(request.RoomId, target.Id, true))
                await hub.Clients.Group($"room:{request.RoomId:N}").SendAsync("memberUpdated", member, cancellationToken);
        }
        if (existingReports?.Values.Any(existing => existing.ReporterAccountId == reporterId &&
            existing.TargetAccountId == target.Id && existing.RoomId is not null &&
            !existing.ReporterWithdrawn && existing.Status != "withdrawn") == true)
            return Conflict(new { detail = "Bu kişiyi zaten raporladın. Raporunu kaldırmadan yeniden gönderemezsin." });
        var report = new FirebaseModerationReportRecord(
            Guid.NewGuid(), reporterId, CurrentDisplayName(), target.Id, target.DisplayName,
            request.RoomId, reason, DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(), "open");
        await db.PatchRootAsync(new Dictionary<string, object?>
        {
            [$"moderation/reports/{report.Id:N}"] = report
        }, cancellationToken);
        var roomStats = presence.GetPublicRoomReportStats(request.RoomId);
        if (roomStats.ActiveAccountIds.Length > 0)
        {
            var reportsAfterSubmit = await db.GetAsync<Dictionary<string, FirebaseModerationReportRecord>>(
                "moderation/reports", cancellationToken);
            var activeIds = roomStats.ActiveAccountIds.ToHashSet();
            var reporterIds = (reportsAfterSubmit?.Values.AsEnumerable() ?? Enumerable.Empty<FirebaseModerationReportRecord>())
                .Where(existing => existing.RoomId == request.RoomId &&
                    existing.TargetAccountId == target.Id &&
                    !existing.ReporterWithdrawn &&
                    existing.Status != "withdrawn")
                .Select(existing => existing.ReporterAccountId)
                .Where(activeIds.Contains)
                .Distinct()
                .Count();
            var otherMemberCount = activeIds.Count(id => id != target.Id);
            var threshold = Math.Max(5, (int)Math.Ceiling(otherMemberCount * 0.60d));
            if (reporterIds >= threshold)
            {
                var now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
                var until = now + 30 * 60 * 1000L;
                var restrictionUpdates = (reportsAfterSubmit ?? [])
                    .Where(entry => entry.Value.RoomId == request.RoomId &&
                        entry.Value.TargetAccountId == target.Id &&
                        !entry.Value.ReporterWithdrawn &&
                        entry.Value.Status != "withdrawn")
                    .ToDictionary(entry => $"moderation/reports/{entry.Key}",
                        entry => (object?)(entry.Value with
                        {
                            CommunityRestrictedAt = entry.Value.CommunityRestrictedAt ?? now,
                            CommunityRestrictedUntil = entry.Value.CommunityRestrictedUntil is { } existingUntil && existingUntil > until
                                ? existingUntil
                                : until,
                            RoomMemberCountAtRestriction = otherMemberCount,
                            RoomReportCountAtRestriction = reporterIds
                        }));
                if (restrictionUpdates.Count > 0)
                    await db.PatchRootAsync(restrictionUpdates, cancellationToken);
                var restrictedMembers = presence.ApplyCommunityRestriction(request.RoomId, target.Id, until);
                foreach (var member in restrictedMembers)
                    await hub.Clients.Group($"room:{request.RoomId:N}").SendAsync("memberUpdated", member, cancellationToken);
            }
        }
        return Accepted(new { detail = "Rapor yönetim ekibine gönderildi." });
    }

    [HttpGet("reports/mine")]
    public async Task<ActionResult<IReadOnlyList<ReportedAccountDto>>> MyReports(CancellationToken cancellationToken)
    {
        if (!TryGetAccount(out var reporterId)) return Unauthorized();
        var reports = await db.GetAsync<Dictionary<string, FirebaseModerationReportRecord>>(
            "moderation/reports", cancellationToken);
        var targets = (reports?.Values.AsEnumerable() ?? Enumerable.Empty<FirebaseModerationReportRecord>())
            .Where(report => report.ReporterAccountId == reporterId && report.RoomId is not null &&
                !report.ReporterWithdrawn && report.Status != "withdrawn")
            .Select(report => report.TargetAccountId)
            .Distinct()
            .ToArray();
        var accounts = await Task.WhenAll(targets.Select(accountId =>
            db.GetAsync<FirebaseAccountRecord>($"accounts/{accountId:N}", cancellationToken)));
        var reportedAccounts = new List<ReportedAccountDto>();
        for (var index = 0; index < targets.Length; index++)
            if (accounts[index] is { } account)
                reportedAccounts.Add(new ReportedAccountDto(targets[index], account.DisplayName));
        Response.Headers.CacheControl = "no-store";
        return Ok(reportedAccounts);
    }

    [HttpDelete("reports/mine/{targetAccountId:guid}")]
    public async Task<IActionResult> WithdrawReport(Guid targetAccountId, CancellationToken cancellationToken)
    {
        if (!TryGetAccount(out var reporterId)) return Unauthorized();
        var reports = await db.GetAsync<Dictionary<string, FirebaseModerationReportRecord>>(
            "moderation/reports", cancellationToken);
        var matches = (reports ?? [])
            .Where(entry => entry.Value.ReporterAccountId == reporterId &&
                entry.Value.TargetAccountId == targetAccountId &&
                entry.Value.RoomId is not null && !entry.Value.ReporterWithdrawn && entry.Value.Status != "withdrawn")
            .Select(entry => entry.Key);
        foreach (var key in matches)
            await db.UpdateAsync<FirebaseModerationReportRecord>($"moderation/reports/{key}", current =>
                current with { ReporterWithdrawn = true,
                    Status = current.Status == "open" ? "withdrawn" : current.Status }, cancellationToken);
        return NoContent();
    }

    [HttpDelete("reports/rooms/{roomId:guid}/members/{targetAccountId:guid}")]
    public async Task<IActionResult> WithdrawOwnerRoomReport(
        Guid roomId, Guid targetAccountId, CancellationToken cancellationToken)
    {
        if (!TryGetAccount(out var reporterId)) return Unauthorized();
        var room = await db.GetAsync<FirebaseRoomRecord>($"rooms/{roomId:N}", cancellationToken);
        if (room is not { IsPublic: true, IsOneToOne: false } || room.OwnerAccountId != reporterId)
            return Forbid();

        await db.DeleteAsync($"rooms/{roomId:N}/ownerReportedAccounts/{targetAccountId:N}", cancellationToken);
        var reports = await db.GetAsync<Dictionary<string, FirebaseModerationReportRecord>>(
            "moderation/reports", cancellationToken);
        foreach (var entry in (reports ?? []).Where(entry =>
                     entry.Value.ReporterAccountId == reporterId &&
                     entry.Value.TargetAccountId == targetAccountId &&
                     entry.Value.RoomId == roomId && !entry.Value.ReporterWithdrawn &&
                     entry.Value.Status != "withdrawn"))
        {
            await db.UpdateAsync<FirebaseModerationReportRecord>($"moderation/reports/{entry.Key}", current =>
                current with
                {
                    ReporterWithdrawn = true,
                    Status = current.Status == "open" ? "withdrawn" : current.Status
                }, cancellationToken);
        }

        var permission = room.Permissions.FirstOrDefault(item => item.AccountId == targetAccountId);
        var canUseCamera = room.CameraAllowedAccountIds.Contains(targetAccountId);
        foreach (var member in presence.ApplyOwnerReport(roomId, targetAccountId, false,
                     permission?.CanInvite ?? false, permission?.CanKick ?? false, canUseCamera))
            await hub.Clients.Group($"room:{roomId:N}").SendAsync("memberUpdated", member, cancellationToken);

        return NoContent();
    }

    [HttpPost("admin/reports")]
    public async Task<IActionResult> CreateAdminReport(CreateAdminReportRequest request, CancellationToken cancellationToken)
    {
        if (!TryGetAccount(out var reporterId)) return Unauthorized();
        if (!await moderation.CanAccessAdminMenuAsync(reporterId, "new-report", cancellationToken)) return Forbid();
        var reason = CleanReason(request.Reason);
        if (reason is null)
            return BadRequest(new { detail = "Rapor nedeni 5-500 karakter arasında olmalı." });
        var target = await FindAccountByEmailAsync(request.TargetEmail, cancellationToken);
        if (target is null) return NotFound(new { detail = "Bu e-posta ile kayıtlı hesap bulunamadı." });
        if (target.Id == reporterId) return BadRequest(new { detail = "Kendin hakkında rapor oluşturamazsın." });

        var report = new FirebaseModerationReportRecord(
            Guid.NewGuid(), reporterId, CurrentDisplayName(), target.Id, target.DisplayName,
            null, reason, DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(), "open");
        await db.PatchRootAsync(new Dictionary<string, object?>
        {
            [$"moderation/reports/{report.Id:N}"] = report
        }, cancellationToken);
        return Accepted(new { detail = "Rapor oluşturuldu." });
    }

    [HttpGet("reports")]
    public async Task<ActionResult<IReadOnlyList<ModerationReportDto>>> Reports(CancellationToken cancellationToken)
    {
        if (!await HasMenuAsync("reports", cancellationToken)) return Forbid();
        var reports = await db.GetAsync<Dictionary<string, FirebaseModerationReportRecord>>("moderation/reports", cancellationToken);
        return Ok((reports?.Values.AsEnumerable() ?? Enumerable.Empty<FirebaseModerationReportRecord>())
            .OrderBy(report => report.Status == "open" ? 0 : 1)
            .ThenByDescending(report => report.CreatedAt)
            .Select(ToDto)
            .ToArray());
    }

    [HttpPatch("reports/{reportId:guid}")]
    public async Task<IActionResult> ReviewReport(Guid reportId, CancellationToken cancellationToken)
    {
        if (!TryGetAccount(out var adminId)) return Unauthorized();
        if (!await moderation.CanAccessAdminMenuAsync(adminId, "reports", cancellationToken)) return Forbid();
        var path = $"moderation/reports/{reportId:N}";
        if (await db.GetAsync<FirebaseModerationReportRecord>(path, cancellationToken) is null)
            return NotFound(new { detail = "Rapor bulunamadı." });

        await db.UpdateAsync<FirebaseModerationReportRecord>(path, current =>
            current with { Status = "reviewed", ReporterWithdrawn = current.ReporterWithdrawn || current.Status == "withdrawn",
                ReviewedBy = adminId, ReviewedAt = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() }, cancellationToken);
        return NoContent();
    }

    [HttpGet("bans")]
    public async Task<ActionResult<IReadOnlyList<ModerationBanDto>>> Bans(CancellationToken cancellationToken)
    {
        if (!await HasMenuAsync("bans", cancellationToken)) return Forbid();
        var bans = await db.GetAsync<Dictionary<string, FirebaseModerationBanRecord>>("moderation/bans", cancellationToken);
        var activeBans = (bans?.Values.AsEnumerable() ?? Enumerable.Empty<FirebaseModerationBanRecord>())
            .Where(ban => ban.ExpiresAt > DateTimeOffset.UtcNow.ToUnixTimeMilliseconds())
            .ToArray();
        var accounts = await Task.WhenAll(activeBans.Select(ban =>
            db.GetAsync<FirebaseAccountRecord>($"accounts/{ban.AccountId:N}", cancellationToken)));
        return Ok(activeBans.Select((ban, index) => new ModerationBanDto(
            ban.AccountId, accounts[index]?.DisplayName ?? "Hesap bulunamadı",
            ban.Reason, ban.CreatedAt, ban.ExpiresAt)).ToArray());
    }

    [HttpPost("admin/gold")]
    public async Task<IActionResult> GrantGold(GrantGoldRequest request, CancellationToken cancellationToken)
    {
        if (!TryGetAccount(out var adminId)) return Unauthorized();
        if (!await moderation.CanAccessAdminMenuAsync(adminId, "gold", cancellationToken)) return Forbid();
        if (request.Amount <= 0 || request.OperationId == Guid.Empty)
            return BadRequest(new { detail = "Pozitif bir altın miktarı ve geçerli işlem kimliği gerekli." });

        FirebaseAccountRecord? target;
        if (!string.IsNullOrWhiteSpace(request.TargetUsername))
        {
            if (request.TargetAccountId is not null || !string.IsNullOrWhiteSpace(request.TargetEmail))
                return BadRequest(new { detail = "Yalnızca bir hesap tanımlayıcısı gir." });
            var lookup = await usernames.FindByDisplayNameAsync(request.TargetUsername, cancellationToken);
            if (lookup.IsAmbiguous)
                return Conflict(new { detail = "Bu kullanıcı adı birden fazla hesapta kayıtlı. E-posta veya hesap ID'si kullan." });
            target = lookup.Account;
        }

        else
        {
            target = await FindAccountAsync(request.TargetAccountId, request.TargetEmail, cancellationToken);
        }
        if (target is null) return NotFound(new { detail = "Hesap bulunamadı." });
        try
        {
            var balance = await wallet.CreditAsync(
                target.Id, request.Amount, $"admin-grant:{adminId:N}:{request.OperationId:N}",
                $"Yönetici {adminId:N} tarafından altın tanımlama");
            return Ok(new { detail = $"{target.DisplayName} hesabına altın tanımlandı.", balance });
        }
        catch (OverflowException)
        {
            return BadRequest(new { detail = "Bu miktar hesap bakiyesinin sınırını aşıyor." });
        }
        catch (GoldTransactionConflictException exception)
        {
            return Conflict(new { detail = exception.Message });
        }
    }

    [HttpPost("admin/recovery-code")]
    [EnableRateLimiting("account-auth")]
    public async Task<IActionResult> CreateRecoveryCode(CreateRecoveryCodeRequest request, CancellationToken cancellationToken)
    {
        if (!TryGetAccount(out var adminId)) return Unauthorized();
        if (!await moderation.CanAccessAdminMenuAsync(adminId, "recovery", cancellationToken)) return Forbid();
        if (!UsernameRegistry.IsValid(request.Username))
            return BadRequest(new { detail = "Geçerli bir kullanıcı adı gir." });
        var lookup = await usernames.FindByDisplayNameAsync(request.Username, cancellationToken);
        if (lookup.IsAmbiguous)
            return Conflict(new { detail = "Bu kullanıcı adı birden fazla hesapta kayıtlı; kurtarma kodu oluşturulamadı." });
        var target = lookup.Account;
        if (target is null) return NotFound(new { detail = "Hesap bulunamadı." });
        if (target.IsGuest) return BadRequest(new { detail = "Misafir hesaplarında şifre bulunmaz." });
        if (!moderation.IsAdmin(adminId) && await moderation.IsAdministratorAsync(target.Id, cancellationToken))
            return Forbid();

        var code = $"{target.Id:N}.{Convert.ToHexString(RandomNumberGenerator.GetBytes(32))}";
        var expiresAt = DateTimeOffset.UtcNow.AddMinutes(15).ToUnixTimeMilliseconds();
        await db.UpdateAsync<FirebaseAccountRecord>($"accounts/{target.Id:N}", current => current with
        {
            RecoveryCodeHash = SessionTokens.Hash(code),
            RecoveryCodeExpiresAt = expiresAt
        }, cancellationToken);
        Response.Headers.CacheControl = "no-store";
        return Ok(new { code, expiresAt, displayName = target.DisplayName });
    }

    [HttpPost("bans")]
    public async Task<IActionResult> Ban(CreateBanRequest request, CancellationToken cancellationToken)
    {
        if (!TryGetAccount(out var actorId)) return Unauthorized();
        var maximumMinutes = await moderation.MaximumBanMinutesAsync(actorId, cancellationToken);
        if (maximumMinutes == 0) return Forbid();
        if (request.DurationMinutes < 1 || request.DurationMinutes > maximumMinutes)
            return BadRequest(new { detail = $"Ban süresi 1-{maximumMinutes} dakika arasında olmalı." });
        var reason = CleanReason(request.Reason);
        if (reason is null)
            return BadRequest(new { detail = "Ban nedeni 5-500 karakter arasında olmalı." });

        var target = await FindAccountAsync(request.TargetAccountId, request.TargetEmail, cancellationToken);
        if (target is null) return NotFound(new { detail = "Bu e-posta ile kayıtlı hesap bulunamadı." });
        if (target.Id == actorId || await moderation.IsAdministratorAsync(target.Id, cancellationToken))
            return BadRequest(new { detail = "Kendini veya başka bir admin hesabını banlayamazsın." });

        var now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        var path = $"moderation/bans/{target.Id:N}";
        var ban = new FirebaseModerationBanRecord(
            Guid.NewGuid(), target.Id, actorId, reason, now,
            DateTimeOffset.UtcNow.AddMinutes(request.DurationMinutes).ToUnixTimeMilliseconds());
        var existingBan = await db.GetAsync<FirebaseModerationBanRecord>(path, cancellationToken);
        if (existingBan is null)
        {
            if (!await db.TryCreateAsync(path, ban, cancellationToken))
                return Conflict(new { detail = "Bu hesabın zaten aktif bir banı var." });
        }
        else
        {
            var savedBan = await db.UpdateAsync<FirebaseModerationBanRecord>(path,
                current => current.ExpiresAt > now ? current : ban, cancellationToken);
            if (savedBan != ban)
                return Conflict(new { detail = "Bu hesabın zaten aktif bir banı var." });
        }

        var connections = presence.ConnectionsForAccount(target.Id, publicOnly: true);
        await Task.WhenAll(connections.Select(connectionId =>
            hub.Clients.Client(connectionId).SendAsync("removedFromRoom", cancellationToken)));
        return Ok(new { detail = "Ban uygulandı.", expiresAt = ban.ExpiresAt });
    }

    [HttpDelete("bans/{accountId:guid}")]
    public async Task<IActionResult> Unban(Guid accountId, CancellationToken cancellationToken)
    {
        if (!await HasMenuAsync("bans", cancellationToken)) return Forbid();
        await db.DeleteAsync($"moderation/bans/{accountId:N}", cancellationToken);
        return NoContent();
    }

    [HttpGet("moderators")]
    public async Task<ActionResult<IReadOnlyList<BanModeratorDto>>> Moderators(CancellationToken cancellationToken)
    {
        if (!await HasMenuAsync("moderators", cancellationToken)) return Forbid();
        var moderators = await db.GetAsync<Dictionary<string, FirebaseBanModeratorRecord>>("moderation/moderators", cancellationToken);
        var activeModerators = moderators?.Values.ToArray() ?? Array.Empty<FirebaseBanModeratorRecord>();
        var accounts = await Task.WhenAll(activeModerators.Select(moderator =>
            db.GetAsync<FirebaseAccountRecord>($"accounts/{moderator.AccountId:N}", cancellationToken)));
        return Ok(activeModerators.Select((moderator, index) => new BanModeratorDto(
            moderator.AccountId,
            accounts[index]?.DisplayName ?? "Hesap bulunamadı",
            accounts[index]?.Email ?? "",
            moderator.CreatedAt)).ToArray());
    }

    [HttpPut("moderators")]
    public async Task<IActionResult> SetModerator(SetBanModeratorRequest request, CancellationToken cancellationToken)
    {
        if (!TryGetAccount(out var adminId)) return Unauthorized();
        if (!await moderation.CanAccessAdminMenuAsync(adminId, "moderators", cancellationToken)) return Forbid();
        var account = await FindAccountByEmailAsync(request.Email, cancellationToken);
        if (account is null) return NotFound(new { detail = "Bu e-posta ile kayıtlı hesap bulunamadı." });
        if (await moderation.IsAdministratorAsync(account.Id, cancellationToken))
            return BadRequest(new { detail = "Admin hesabına delege ban yetkisi atanamaz." });

        var path = $"moderation/moderators/{account.Id:N}";
        if (request.Enabled)
        {
            await db.PatchRootAsync(new Dictionary<string, object?>
            {
                [path] = new FirebaseBanModeratorRecord(account.Id, adminId, DateTimeOffset.UtcNow.ToUnixTimeMilliseconds())
            }, cancellationToken);
        }
        else
        {
            await db.DeleteAsync(path, cancellationToken);
        }
        return NoContent();
    }

    private bool IsAdmin() =>
        Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var accountId) &&
        moderation.IsAdmin(accountId);

    private async Task<bool> HasMenuAsync(string menu, CancellationToken cancellationToken) =>
        TryGetAccount(out var accountId) && await moderation.CanAccessAdminMenuAsync(accountId, menu, cancellationToken);

    private bool TryGetAccount(out Guid accountId) =>
        Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out accountId);

    private string CurrentDisplayName() => User.FindFirstValue(ClaimTypes.Name) ?? "Üye";

    private async Task<FirebaseAccountRecord?> FindAccountAsync(Guid? accountId, string? email, CancellationToken cancellationToken)
    {
        if (accountId is { } id)
            return await db.GetAsync<FirebaseAccountRecord>($"accounts/{id:N}", cancellationToken);
        var normalizedEmail = ModerationService.NormalizeEmail(email ?? "");
        var accountIdValue = await db.GetAsync<string>($"emailLookup/{HashEmail(normalizedEmail)}", cancellationToken);
        return Guid.TryParseExact(accountIdValue, "N", out var resolvedId)
            ? await db.GetAsync<FirebaseAccountRecord>($"accounts/{resolvedId:N}", cancellationToken)
            : null;
    }

    private Task<FirebaseAccountRecord?> FindAccountByEmailAsync(string? email, CancellationToken cancellationToken) =>
        FindAccountAsync(null, email, cancellationToken);

    private static ModerationReportDto ToDto(FirebaseModerationReportRecord report) =>
        new(report.Id, report.ReporterDisplayName, report.TargetAccountId, report.TargetDisplayName,
            report.RoomId, report.Reason, report.CreatedAt, report.Status);

    private static string? CleanReason(string? reason)
    {
        var clean = reason?.Trim();
        return clean is { Length: >= 5 and <= 500 } ? clean : null;
    }

    private static string HashEmail(string email) =>
        Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(email)));
}

public sealed record ModerationAccessDto(
    bool IsAdmin, bool CanBan, int MaximumBanMinutes, bool IsPrimaryAdmin, string[] Menus, bool IsInvisible = false,
    bool CanViewGameRooms = false);
public sealed record SetAdminInvisibleModeRequest(bool? Invisible);
public sealed record SetAdminInvisibleModeResponse(bool IsInvisible);
public sealed record SetAdministratorRequest(string Email, string[]? Menus);
public sealed record ModerationReportDto(
    Guid Id, string ReporterDisplayName, Guid TargetAccountId, string TargetDisplayName,
    Guid? RoomId, string Reason, long CreatedAt, string Status);
public sealed record ReportedAccountDto(Guid AccountId, string DisplayName);
public sealed record UsernameChangeDto(
    Guid Id, Guid AccountId, string PreviousName, string NewName, long CreatedAt);
public sealed record ModerationBanDto(Guid AccountId, string DisplayName, string Reason, long CreatedAt, long ExpiresAt);
public sealed record BanModeratorDto(Guid AccountId, string DisplayName, string Email, long CreatedAt);
public sealed record CreateUserReportRequest(Guid TargetAccountId, Guid RoomId, string Reason);
public sealed record CreateAdminReportRequest(string TargetEmail, string Reason);
public sealed record CreateBanRequest(string? TargetEmail, int DurationMinutes, string Reason, Guid? TargetAccountId = null);
public sealed record SetBanModeratorRequest(string Email, bool Enabled);
public sealed record GrantGoldRequest(Guid? TargetAccountId, string? TargetEmail, int Amount, Guid OperationId, string? TargetUsername = null);
public sealed record CreateRecoveryCodeRequest(string Username);
