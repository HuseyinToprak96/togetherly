using System.Globalization;
using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using WatchTogether.Api.Moderation;
using WatchTogether.Api.Realtime;
using WatchTogether.Infrastructure.Persistence;

namespace WatchTogether.Api.Controllers;

[ApiController]
[Authorize]
public sealed class DailyTasksController(DailyTaskService tasks, FirebaseRealtimeDatabase database,
    ModerationService moderation) : ControllerBase
{
    [HttpGet("api/daily-tasks")]
    public async Task<IActionResult> Get(CancellationToken cancellationToken)
    {
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var accountId)) return Unauthorized();
        var account = await database.GetAsync<FirebaseAccountRecord>($"accounts/{accountId:N}", cancellationToken);
        if (account is not { IsGuest: false, IsBot: false }) return Forbid();
        if (!(await tasks.GetSettingsAsync(cancellationToken)).Enabled) return NotFound(new { detail = "Günlük görevler kapalı." });
        var now = DateTimeOffset.UtcNow;
        var period = DailyTaskRules.Period(now);
        var definitions = await tasks.DefinitionsAsync(period, cancellationToken);
        var progress = await tasks.GetProgressAsync(accountId, now);
        Response.Headers.CacheControl = "no-store";
        return Ok(new { definitions, progress = View(progress), period = DailyTaskService.Key(period),
            resetAt = DailyTaskService.NewProgress(period.AddDays(1)).ActiveSince });
    }

    [HttpGet("api/daily-tasks/status")]
    public async Task<IActionResult> Status(CancellationToken cancellationToken)
    {
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var accountId)) return Unauthorized();
        var account = await database.GetAsync<FirebaseAccountRecord>($"accounts/{accountId:N}", cancellationToken);
        if (account is not { IsGuest: false, IsBot: false }) return Forbid();
        var wallet = await database.GetAsync<FirebaseWalletRecord>($"wallets/{accountId:N}", cancellationToken);
        var progress = wallet?.DailyTasks.GetValueOrDefault(DailyTaskRules.PeriodKey(DateTimeOffset.UtcNow));
        Response.Headers.CacheControl = "no-store";
        return Ok(new { (await tasks.GetSettingsAsync(cancellationToken)).Enabled,
            isNew = wallet?.DailyTasksSeenPeriod != DailyTaskRules.PeriodKey(DateTimeOffset.UtcNow),
            pairMatchRights = progress?.PairMatchRights ?? 0 });
    }

    [HttpPost("api/daily-tasks/seen")]
    public async Task<IActionResult> Seen(DailyTaskSeenRequest request, CancellationToken cancellationToken)
    {
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var accountId)) return Unauthorized();
        var account = await database.GetAsync<FirebaseAccountRecord>($"accounts/{accountId:N}", cancellationToken);
        if (account is not { IsGuest: false, IsBot: false }) return Forbid();
        if (!(await tasks.GetSettingsAsync(cancellationToken)).Enabled) return NotFound(new { detail = "Günlük görevler kapalı." });
        if (request.Period != DailyTaskRules.PeriodKey(DateTimeOffset.UtcNow))
            return Conflict(new { detail = "Görevler yenilendi; listeyi yeniden yükle." });
        var path = $"wallets/{accountId:N}";
        await database.TryCreateAsync(path, new FirebaseWalletRecord(), cancellationToken);
        await database.UpdateAsync<FirebaseWalletRecord>(path, wallet =>
        {
            if (request.Period != DailyTaskRules.PeriodKey(DateTimeOffset.UtcNow))
                throw new InvalidOperationException("Görevler yenilendi; listeyi yeniden yükle.");
            wallet.DailyTasksSeenPeriod = request.Period;
            return wallet;
        }, cancellationToken);
        return NoContent();
    }

    [HttpGet("api/admin/daily-tasks")]
    public async Task<IActionResult> Settings(CancellationToken cancellationToken)
    {
        if (!await CanManage(cancellationToken)) return Forbid();
        var period = DailyTaskRules.Period(DateTimeOffset.UtcNow);
        Response.Headers.CacheControl = "no-store";
        return Ok(new
        {
            current = await tasks.DefinitionsAsync(period, cancellationToken),
            next = await tasks.DefinitionsAsync(period.AddDays(1), cancellationToken),
            (await tasks.GetSettingsAsync(cancellationToken)).Enabled,
            nextAt = DailyTaskService.NewProgress(period.AddDays(1)).ActiveSince
        });
    }

    [HttpPut("api/admin/daily-tasks/status")]
    public async Task<IActionResult> SetStatus(DailyTaskStatusRequest request, CancellationToken cancellationToken)
    {
        if (!await CanManage(cancellationToken)) return Forbid();
        if (request.Enabled is null) return BadRequest(new { detail = "Görev durumu belirtilmeli." });
        await tasks.SetEnabledAsync(request.Enabled.Value, cancellationToken);
        return Ok(new { enabled = request.Enabled.Value });
    }

    [HttpPut("api/admin/daily-tasks")]
    public async Task<IActionResult> Set(DailyTaskDefinition[] definitions, CancellationToken cancellationToken)
    {
        if (!await CanManage(cancellationToken)) return Forbid();
        if (!DailyTaskRules.Valid(definitions)) return BadRequest(new { detail = "On geçerli görev ve ödül gerekli." });
        var now = DateTimeOffset.UtcNow;
        await tasks.SetNextAsync(definitions, now, cancellationToken);
        return Ok(new { next = definitions, nextAt = DailyTaskService.NewProgress(DailyTaskRules.Period(now).AddDays(1)).ActiveSince });
    }

    [HttpGet("api/admin/daily-tasks/progress")]
    public async Task<IActionResult> Progress([FromQuery] string? before, CancellationToken cancellationToken)
    {
        if (!await CanManage(cancellationToken)) return Forbid();
        if (before is not null && !Guid.TryParseExact(before, "N", out _))
            return BadRequest(new { detail = "Sayfalama anahtarı geçersiz." });
        var now = DateTimeOffset.UtcNow;
        var key = DailyTaskRules.PeriodKey(now);
        var page = await database.GetLastByKeyAsync<FirebaseWalletRecord>("wallets", 51, before, cancellationToken);
        var rows = page.Where(item => before is null || string.CompareOrdinal(item.Key, before) < 0)
            .OrderByDescending(item => item.Key, StringComparer.Ordinal).Take(50).ToArray();
        var users = new List<object>();
        foreach (var (id, wallet) in rows)
        {
            if (!wallet.DailyTasks.TryGetValue(key, out var progress)) continue;
            var account = await database.GetAsync<FirebaseAccountRecord>($"accounts/{id}", cancellationToken);
            if (account is not { IsGuest: false, IsBot: false }) continue;
            users.Add(new { accountId = id, account.DisplayName, progress = View(progress) });
        }

        Response.Headers.CacheControl = "no-store";
        return Ok(new { users, nextBefore = rows.Length == 50 ? rows[^1].Key : null });
    }

    private async Task<bool> CanManage(CancellationToken cancellationToken) =>
        Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var id) &&
        await moderation.CanAccessAdminMenuAsync(id, "social", cancellationToken);

    private static object View(FirebaseDailyTaskProgress progress) =>
        new { progress.Completed, progress.Current, progress.VoiceJoins, progress.TimeExtensions,
            progress.FriendRequests, progress.PairMatchRights, progress.Gold,
            TaskCurrents = Enumerable.Range(0, 10).Select(index =>
                progress.TaskCurrents.GetValueOrDefault(index.ToString(CultureInfo.InvariantCulture))).ToArray(),
            TaskCompleted = Enumerable.Range(0, 10).Select(index =>
                progress.TaskCompleted.GetValueOrDefault(index.ToString(CultureInfo.InvariantCulture))).ToArray(),
            TaskRewardClaimed = Enumerable.Range(0, 10).Select(index =>
                progress.TaskRewardClaimed.GetValueOrDefault(index.ToString(CultureInfo.InvariantCulture))).ToArray() };
}

public sealed record DailyTaskStatusRequest(bool? Enabled);
public sealed record DailyTaskSeenRequest(string? Period);
