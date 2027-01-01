using System.Security.Claims;
using System.Globalization;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using WatchTogether.Api.Moderation;
using WatchTogether.Api.Realtime;
using WatchTogether.Infrastructure.Persistence;

namespace WatchTogether.Api.Controllers;

[ApiController]
[Authorize]
[Route("api/admin")]
public sealed class AdminAnalyticsController(
    FirebaseRealtimeDatabase db,
    ModerationService moderation,
    RoomPresence presence,
    GameAnalyticsService gameAnalytics,
    ActivityAuditService activityAudit,
    RoomUsageAnalyticsService roomUsageAnalytics,
    AdminDailyLoginNotifications dailyLoginNotifications) : ControllerBase
{
    [HttpGet("members")]
    public async Task<IActionResult> Members([FromQuery] string? search, [FromQuery] int page = 1, CancellationToken cancellationToken = default)
    {
        if (!await HasMenu("members", cancellationToken)) return Forbid();
        if (page < 1 || (search?.Length ?? 0) > 100)
            return BadRequest(new { detail = "Geçersiz arama veya sayfa." });
        var accounts = await db.GetAsync<Dictionary<string, FirebaseAccountRecord>>("accounts", cancellationToken);
        var customRolesTask = db.GetAsync<Dictionary<string, CustomRoleAssignment>>("customRoles/accounts", cancellationToken);
        var roleCatalogTask = db.GetAsync<CustomRoleCatalog>("customRoles/catalog", cancellationToken);
        await Task.WhenAll(customRolesTask, roleCatalogTask);
        var roleCatalog = roleCatalogTask.Result?.Roles ?? [];
        var assignedRoles = customRolesTask.Result ?? [];
        var query = (search ?? "").Trim();
        var matches = (accounts?.Values.AsEnumerable() ?? Enumerable.Empty<FirebaseAccountRecord>())
            .Where(account => !account.IsBot && (query.Length == 0 ||
                (account.DisplayName?.Contains(query, StringComparison.OrdinalIgnoreCase) ?? false) ||
                (account.Email?.Contains(query, StringComparison.OrdinalIgnoreCase) ?? false) ||
                account.Id.ToString().Contains(query, StringComparison.OrdinalIgnoreCase)))
            .OrderByDescending(account => account.CreatedAt)
            .ThenBy(account => account.Id)
            .ToArray();
        const int pageSize = 25;
        var members = matches.Skip((int)Math.Min((long)(page - 1) * pageSize, int.MaxValue))
            .Take(pageSize)
            .Select(account => new AdminMemberDto(
                account.Id, account.DisplayName ?? "", account.Email ?? "", account.IsGuest, account.CreatedAt,
                account.AvatarId,
                assignedRoles.TryGetValue(account.Id.ToString("N"), out var assignment)
                    ? (assignment.RoleIds ?? []).Select(id => roleCatalog.GetValueOrDefault(id.ToString("N")))
                        .OfType<CustomRole>().ToArray()
                    : []))
            .ToArray();
        Response.Headers.CacheControl = "no-store";
        return Ok(new { members, total = matches.Length, page, pageSize });
    }

    [HttpGet("analytics")]
    public async Task<IActionResult> Analytics(CancellationToken cancellationToken)
    {
        if (!await HasMenu("overview", cancellationToken)) return Forbid();
        var accountsTask = db.GetAsync<Dictionary<string, FirebaseAccountRecord>>("accounts", cancellationToken);
        var roomsTask = db.GetAsync<Dictionary<string, FirebaseRoomRecord>>("rooms", cancellationToken);
        var walletsTask = db.GetAsync<Dictionary<string, FirebaseWalletRecord>>("wallets", cancellationToken);
        await Task.WhenAll(accountsTask, roomsTask, walletsTask);

        var accounts = accountsTask.Result?.Values.Where(account => !account.IsBot).ToArray() ?? [];
        var rooms = roomsTask.Result?.Values.Where(room => !room.IsAdminControlRoom && !room.IsClosed).ToArray() ?? [];
        var roomSnapshots = rooms.Select(room => (Room: room, Occupants: presence.GetMemberCount(room.Id))).ToArray();
        var wallets = walletsTask.Result?.Values.ToArray() ?? [];
        var today = DateTimeOffset.UtcNow.Date;
        var daily = Enumerable.Range(0, 30)
            .Select(offset => new AdminDailyMetric(today.AddDays(offset - 29).ToString("yyyy-MM-dd")))
            .ToArray();
        var start = new DateTimeOffset(today.AddDays(-29), TimeSpan.Zero).ToUnixTimeMilliseconds();
        var end = new DateTimeOffset(today.AddDays(1), TimeSpan.Zero).ToUnixTimeMilliseconds();
        var fromDate = DateOnly.FromDateTime(today.AddDays(-29));
        var toDate = DateOnly.FromDateTime(today);
        var roomUsageTask = activityAudit.GetRoomUsageAsync(fromDate, toDate, cancellationToken);
        var occupancyTask = roomUsageAnalytics.GetDailyOccupancyAsync(fromDate, toDate, cancellationToken);
        var puzzlesTask = roomUsageAnalytics.GetDailyPuzzleMetricsAsync(fromDate, toDate, cancellationToken);
        await Task.WhenAll(roomUsageTask, occupancyTask, puzzlesTask);
        var roomUsage = roomUsageTask.Result;
        var occupancy = occupancyTask.Result;
        foreach (var metric in daily)
        {
            if (roomUsage.TryGetValue(metric.Date, out var usage))
            {
                metric.RoomJoins = usage.Joins;
                metric.RoomUsers = usage.UniqueUsers;
            }
            if (occupancy.TryGetValue(metric.Date, out var dailyOccupancy))
            {
                metric.AverageOccupants = dailyOccupancy.AverageOccupants;
                metric.PeakOccupants = dailyOccupancy.PeakOccupants;
                metric.AverageRooms = dailyOccupancy.AverageRooms;
                metric.PeakRooms = dailyOccupancy.PeakRooms;
            }
        }
        foreach (var account in accounts)
        {
            if (account.CreatedAt < start || account.CreatedAt >= end) continue;
            var index = (int)((account.CreatedAt - start) / TimeSpan.FromDays(1).TotalMilliseconds);
            if (account.IsGuest) daily[index].Guests++;
            else daily[index].Members++;
        }

        long purchased = 0, granted = 0, welcome = 0, spent = 0;
        foreach (var wallet in wallets)
        {
            foreach (var entry in wallet.Transactions ?? [])
            {
                var transaction = entry.Value;
                if (entry.Key.StartsWith("purchase:", StringComparison.Ordinal) && transaction.Amount > 0) purchased += transaction.Amount;
                else if (entry.Key.StartsWith("admin-grant:", StringComparison.Ordinal) && transaction.Amount > 0) granted += transaction.Amount;
                else if (entry.Key == "welcome" && transaction.Amount > 0) welcome += transaction.Amount;
                else if (transaction.Type == "debit" && transaction.Amount < 0) spent -= (long)transaction.Amount;
                if (transaction.CreatedAt < start || transaction.CreatedAt >= end) continue;
                var index = (int)((transaction.CreatedAt - start) / TimeSpan.FromDays(1).TotalMilliseconds);
                if (transaction.Amount > 0) daily[index].GoldAdded += transaction.Amount;
                else if (transaction.Type == "debit") daily[index].GoldSpent -= (long)transaction.Amount;
            }
        }
        var topics = roomSnapshots.Where(item => item.Room.IsPublic && item.Room.OwnerAccountId is null)
            .GroupBy(item => string.IsNullOrWhiteSpace(item.Room.Category) ? "Diğer" : item.Room.Category!)
            .Select(group => new AdminTopicMetric(group.Key, group.Count(), group.Sum(item => item.Occupants)))
            .OrderByDescending(topic => topic.Occupants).ThenBy(topic => topic.Name).ToArray();
        Response.Headers.CacheControl = "no-store";
        return Ok(new
        {
            generatedAt = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(),
            registeredMembers = accounts.Count(account => !account.IsGuest),
            guestProfiles = accounts.Count(account => account.IsGuest),
            publicRooms = rooms.Count(room => room.IsPublic && room.OwnerAccountId is null),
            privateRooms = rooms.Count(room => !room.IsPublic || room.OwnerAccountId is not null),
            roomOccupants = roomSnapshots.Sum(item => item.Occupants),
            publicOccupants = roomSnapshots.Where(item => item.Room.IsPublic && item.Room.OwnerAccountId is null).Sum(item => item.Occupants),
            privateOccupants = roomSnapshots.Where(item => !item.Room.IsPublic || item.Room.OwnerAccountId is not null).Sum(item => item.Occupants),
            walletCount = wallets.Length,
            goldBalance = wallets.Sum(wallet => (long)wallet.Balance),
            purchased, granted, welcome, spent, daily, topics,
            dailyPuzzles = puzzlesTask.Result.Values.OrderBy(item => item.Game, StringComparer.Ordinal).ToArray()
        });
    }

    [HttpGet("analytics/daily-activity")]
    public async Task<IActionResult> DailyActivity([FromQuery] string date, CancellationToken cancellationToken)
    {
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var accountId) ||
            !await IsPrimaryAdmin(accountId, cancellationToken)) return Forbid();
        if (!DateOnly.TryParseExact(date, "yyyy-MM-dd", CultureInfo.InvariantCulture,
                DateTimeStyles.None, out var day))
            return BadRequest(new { detail = "Geçerli bir tarih seç." });
        try
        {
            var result = await activityAudit.GetDailyActivityAsync(day, cancellationToken);
            Response.Headers.CacheControl = "no-store";
            return Ok(result);
        }
        catch (ArgumentOutOfRangeException)
        {
            return BadRequest(new { detail = "Tarih son 90 gün içinde olmalı." });
        }
    }

    [HttpGet("members/daily-logins")]
    public async Task<IActionResult> DailyMemberLogins(CancellationToken cancellationToken)
    {
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var accountId) ||
            !await IsPrimaryAdmin(accountId, cancellationToken)) return Forbid();
        Response.Headers.CacheControl = "no-store";
        return Ok(await dailyLoginNotifications.GetCurrentAsync(accountId, cancellationToken));
    }

    [HttpPost("members/daily-logins/seen")]
    public async Task<IActionResult> MarkDailyMemberLoginsSeen(CancellationToken cancellationToken)
    {
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var accountId) ||
            !await IsPrimaryAdmin(accountId, cancellationToken)) return Forbid();
        await dailyLoginNotifications.MarkCurrentSeenAsync(accountId, cancellationToken);
        return NoContent();
    }

    [HttpGet("members/new-members")]
    public async Task<IActionResult> NewMemberNotifications(CancellationToken cancellationToken)
    {
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var accountId) ||
            !await IsPrimaryAdmin(accountId, cancellationToken)) return Forbid();
        Response.Headers.CacheControl = "no-store";
        return Ok(await dailyLoginNotifications.GetUnseenNewMembersAsync(cancellationToken));
    }

    [HttpPost("members/new-members/seen")]
    public async Task<IActionResult> MarkNewMemberNotificationsSeen([FromBody] string[] accountIds, CancellationToken cancellationToken)
    {
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var accountId) ||
            !await IsPrimaryAdmin(accountId, cancellationToken)) return Forbid();
        if (accountIds.Length > 5000 || accountIds.Any(id => !Guid.TryParse(id, out _)))
            return BadRequest(new { detail = "Yeni üye bildirim listesi geçersiz." });
        await dailyLoginNotifications.MarkNewMembersSeenAsync(
            accountIds.Select(Guid.Parse), cancellationToken);
        return NoContent();
    }

    [HttpGet("analytics/game-matches")]
    public async Task<IActionResult> GameMatches(
        [FromQuery] string from, [FromQuery] string to, [FromQuery] string? game,
        [FromQuery] string? matchType, [FromQuery] Guid? playerId, [FromQuery] string? cursor,
        CancellationToken cancellationToken)
    {
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var accountId) ||
            !await moderation.CanAccessAdminMenuAsync(accountId, "overview", cancellationToken)) return Forbid();
        if (!DateOnly.TryParseExact(from, "yyyy-MM-dd", System.Globalization.CultureInfo.InvariantCulture,
                System.Globalization.DateTimeStyles.None, out var fromDate) ||
            !DateOnly.TryParseExact(to, "yyyy-MM-dd", System.Globalization.CultureInfo.InvariantCulture,
                System.Globalization.DateTimeStyles.None, out var toDate))
            return BadRequest(new { detail = "Geçerli bir tarih aralığı seç." });
        try
        {
            var excludedAccounts = moderation.IsAdmin(accountId)
                ? null : await moderation.GetProtectedAdminAccountsAsync(cancellationToken);
            var result = await gameAnalytics.QueryAsync(fromDate, toDate, game, matchType, playerId, cursor, cancellationToken, excludedAccounts);
            Response.Headers.CacheControl = "no-store";
            return Ok(result);
        }
        catch (ArgumentException) { return BadRequest(new { detail = "Tarih aralığı veya filtre geçersiz." }); }
    }

    private async Task<bool> HasMenu(string menu, CancellationToken cancellationToken) =>
        Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var accountId) &&
        await moderation.CanAccessAdminMenuAsync(accountId, menu, cancellationToken);

    private async Task<bool> IsPrimaryAdmin(Guid accountId, CancellationToken cancellationToken)
    {
        if (!moderation.IsAdmin(accountId)) return false;
        var account = await db.GetAsync<FirebaseAccountRecord>($"accounts/{accountId:N}", cancellationToken);
        return account is { IsGuest: false, IsBot: false } &&
            string.Equals(account.DisplayName, "Admin", StringComparison.OrdinalIgnoreCase);
    }
}

public sealed record AdminMemberDto(Guid Id, string DisplayName, string Email, bool IsGuest, long CreatedAt,
    string? AvatarId, CustomRole[] Roles);
public sealed record AdminTopicMetric(string Name, int Rooms, int Occupants);
public sealed class AdminDailyMetric(string date)
{
    public string Date { get; } = date;
    public int Members { get; set; }
    public int Guests { get; set; }
    public long GoldAdded { get; set; }
    public long GoldSpent { get; set; }
    public int RoomJoins { get; set; }
    public int RoomUsers { get; set; }
    public int AverageOccupants { get; set; }
    public int PeakOccupants { get; set; }
    public int AverageRooms { get; set; }
    public int PeakRooms { get; set; }
}
