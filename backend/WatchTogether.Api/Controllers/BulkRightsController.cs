using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using WatchTogether.Api.Moderation;
using WatchTogether.Api.Realtime;
using WatchTogether.Infrastructure.Persistence;

namespace WatchTogether.Api.Controllers;

public sealed record BulkRightsAmounts(int DailyCards, int UnlimitedCards, int VoiceJoins, int TimeExtensions, int FriendRequests, int Gold);
public sealed record BulkRightsRequest(Guid OperationId, BulkRightsAmounts? Amounts);
public sealed record BulkRightsSnapshot(bool Captured, List<string>? Accounts);
public sealed record BulkRightsJob(Guid CreatorId, long StartedAt, string Day, BulkRightsAmounts Amounts);

[ApiController]
[Authorize]
public sealed class BulkRightsController(
    FirebaseRealtimeDatabase database, RoomCardService cards, GoldWalletService wallet, ModerationService moderation) : ControllerBase
{
    private static string Path(Guid id) => $"bulkRightsJobs/{id:N}";

    [HttpPost("api/admin/bulk-rights")]
    public async Task<IActionResult> Create(BulkRightsRequest request, CancellationToken cancellationToken)
    {
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var actor) ||
            !await moderation.CanAccessAdminMenuAsync(actor, "members", cancellationToken)) return Forbid();
        var a = request.Amounts;
        if (request.OperationId == Guid.Empty || a is null ||
            a.DailyCards is < 0 or > 100 || a.UnlimitedCards is < 0 or > 100 ||
            a.VoiceJoins is < 0 or > 10000 || a.TimeExtensions is < 0 or > 10000 ||
            a.FriendRequests is < 0 or > 10000 || a.Gold is < 0 or > 1000000 ||
            a.DailyCards + a.UnlimitedCards + a.VoiceJoins + a.TimeExtensions + a.FriendRequests + a.Gold == 0)
            return BadRequest(new { detail = "Geçerli ve sıfırdan büyük en az bir hak miktarı gir." });
        if (a.Gold > 0 && !await moderation.CanAccessAdminMenuAsync(actor, "gold", cancellationToken)) return Forbid();

        var path = Path(request.OperationId);
        var now = DateTimeOffset.UtcNow;
        await database.TryCreateAsync(path, new BulkRightsJob(actor, now.ToUnixTimeMilliseconds(), GoldWalletService.TurkeyDay(now), a), cancellationToken);
        var job = await database.GetAsync<BulkRightsJob>(path, cancellationToken);
        if (job is null) throw new InvalidOperationException("Toplu işlem kaydı oluşturulamadı.");
        if (job.CreatorId != actor || job.Amounts != a)
            return Conflict(new { detail = "İşlem kimliği farklı bir işlem için kullanılmış." });
        if (await database.GetAsync<BulkRightsSnapshot>($"{path}/snapshot", cancellationToken) is null)
        {
            var accounts = await database.GetAsync<Dictionary<string, FirebaseAccountRecord>>("accounts", cancellationToken) ?? [];
            var recipients = accounts.Where(entry =>
                Guid.TryParseExact(entry.Key, "N", out var id) && id == entry.Value.Id &&
                !entry.Value.IsGuest && !entry.Value.IsBot && entry.Value.CreatedAt <= job.StartedAt)
                .Select(entry => entry.Key).Order(StringComparer.Ordinal).ToList();
            await database.TryCreateAsync($"{path}/snapshot", new BulkRightsSnapshot(true, recipients), cancellationToken);
        }
        return await Status(request.OperationId, cancellationToken);
    }

    [HttpGet("api/admin/bulk-rights/{id:guid}")]
    public async Task<IActionResult> Status(Guid id, CancellationToken cancellationToken)
    {
        var authorized = await AuthorizedJob(id, cancellationToken);
        if (authorized.Result is not null) return authorized.Result;
        var snapshot = await database.GetAsync<BulkRightsSnapshot>($"{Path(id)}/snapshot", cancellationToken);
        if (snapshot is null) return Conflict(new { detail = "Alıcı listesi henüz oluşturulmadı; işlemi yeniden başlat." });
        var done = await database.GetChildKeysAsync($"{Path(id)}/completed", cancellationToken);
        Response.Headers.CacheControl = "no-store";
        return Ok(new
        {
            operationId = id, amounts = authorized.Job!.Amounts, day = authorized.Job.Day,
            total = snapshot.Accounts?.Count ?? 0, completed = done.Count,
            dailyRightsExpired = authorized.Job.Day != GoldWalletService.TurkeyDay() &&
                (authorized.Job.Amounts.VoiceJoins > 0 || authorized.Job.Amounts.TimeExtensions > 0 || authorized.Job.Amounts.FriendRequests > 0)
        });
    }

    [HttpPost("api/admin/bulk-rights/{id:guid}/advance")]
    public async Task<IActionResult> Advance(Guid id, CancellationToken cancellationToken)
    {
        var authorized = await AuthorizedJob(id, cancellationToken);
        if (authorized.Result is not null) return authorized.Result;
        var job = authorized.Job!;
        var path = Path(id);
        var snapshot = await database.GetAsync<BulkRightsSnapshot>($"{path}/snapshot", cancellationToken);
        if (snapshot is null) return Conflict(new { detail = "Alıcı listesi henüz oluşturulmadı." });
        var completed = (await database.GetChildKeysAsync($"{path}/completed", cancellationToken)).ToHashSet(StringComparer.Ordinal);
        var next = (snapshot.Accounts ?? []).Where(key => !completed.Contains(key)).Take(3).ToArray();
        await Task.WhenAll(next.Select(async key =>
        {
            var accountId = Guid.ParseExact(key, "N");
            var amounts = job.Amounts;
            if (amounts.VoiceJoins > 0 || amounts.TimeExtensions > 0 || amounts.FriendRequests > 0 || amounts.Gold > 0)
                await wallet.GrantBulkRightsAsync(accountId, id, new(job.Day, amounts.VoiceJoins, amounts.TimeExtensions, amounts.FriendRequests, amounts.Gold));
            var grants = Enumerable.Range(0, Math.Min(1, amounts.DailyCards)).Select(index => (Unlimited: false, Index: index))
                .Concat(Enumerable.Range(0, amounts.UnlimitedCards).Select(index => (Unlimited: true, Index: index)));
            foreach (var group in grants.Chunk(5))
                await Task.WhenAll(group.Select(grant => cards.GrantAsync(accountId,
                    CardOperationId(id, accountId, grant.Unlimited, grant.Index), grant.Unlimited, cancellationToken)));
            await database.TryCreateAsync($"{path}/completed/{key}", true, cancellationToken);
        }));
        return await Status(id, cancellationToken);
    }

    private async Task<(BulkRightsJob? Job, IActionResult? Result)> AuthorizedJob(Guid id, CancellationToken cancellationToken)
    {
        if (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var actor) ||
            !await moderation.CanAccessAdminMenuAsync(actor, "members", cancellationToken)) return (null, Forbid());
        var job = await database.GetAsync<BulkRightsJob>(Path(id), cancellationToken);
        if (job is null) return (null, NotFound(new { detail = "Toplu işlem bulunamadı." }));
        if (job.CreatorId != actor || job.Amounts.Gold > 0 &&
            !await moderation.CanAccessAdminMenuAsync(actor, "gold", cancellationToken)) return (null, Forbid());
        return (job, null);
    }

    private static Guid CardOperationId(Guid job, Guid account, bool unlimited, int index)
    {
        var bytes = SHA256.HashData(Encoding.UTF8.GetBytes($"bulk-card-v1:{job:N}:{account:N}:{unlimited}:{index}"));
        return new Guid(bytes.AsSpan(0, 16));
    }
}
