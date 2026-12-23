using System.Globalization;
using WatchTogether.Infrastructure.Persistence;

namespace WatchTogether.Api.Realtime;

public sealed record RoomCardSettings(bool Enabled = true, int DailyCount = 2, int DailyCountWithoutGold = 5);
public sealed record RoomCardGrant(Guid AccountId, long? ExpiresAt, Guid? OperationId = null, string? Source = null);
public sealed record RoomCardDistribution(long CreatedAt, Dictionary<string, RoomCardGrant> Grants);
public sealed record AvailableRoomCard(string Day, long? ExpiresAt);
public sealed record RoomCardGiftOperation(Guid SenderAccountId, Guid RecipientAccountId, string Day, long? ExpiresAt);

public sealed class RoomCardService(FirebaseRealtimeDatabase database, SocialFeatureSettings features, ILogger<RoomCardService> logger)
{
    private const long DayMilliseconds = 86_400_000;
    private static readonly TimeZoneInfo Turkey = TimeZoneInfo.FindSystemTimeZoneById(
        OperatingSystem.IsWindows() ? "Turkey Standard Time" : "Europe/Istanbul");
    private static string Day(DateTimeOffset time) => TimeZoneInfo.ConvertTime(time, Turkey).ToString("yyyyMMdd", CultureInfo.InvariantCulture);
    private static string Path(string day) => $"roomCardDistributions/{day}";
    private static bool ValidDay(string day) => DateOnly.TryParseExact(day, "yyyyMMdd", CultureInfo.InvariantCulture, DateTimeStyles.None, out _);

    public async Task<RoomCardSettings> GetSettingsAsync(CancellationToken cancellationToken = default)
    {
        var settings = await database.GetAsync<RoomCardSettings>("settings/roomCards", cancellationToken) ?? new();
        if (settings.DailyCount is < 0 or > 10000 || settings.DailyCountWithoutGold is < 0 or > 10000)
            throw new InvalidOperationException("Oda kartı ayarları geçersiz.");
        return settings;
    }

    public Task SetSettingsAsync(RoomCardSettings settings, CancellationToken cancellationToken = default)
    {
        if (settings.DailyCount is < 0 or > 10000 || settings.DailyCountWithoutGold is < 0 or > 10000)
            throw new ArgumentOutOfRangeException(nameof(settings));
        return database.PatchRootAsync(new Dictionary<string, object?> { ["settings/roomCards"] = settings }, cancellationToken);
    }

    public Task RecordActivityAsync(Guid accountId, CancellationToken cancellationToken = default)
    {
        var now = DateTimeOffset.UtcNow;
        var day = now.ToString("yyyyMMdd", CultureInfo.InvariantCulture);
        return database.PatchRootAsync(new Dictionary<string, object?>
        {
            [$"roomCardActivity/{day}/{accountId:N}"] = now.ToUnixTimeMilliseconds()
        }, cancellationToken);
    }

    public async Task DistributeAsync(CancellationToken cancellationToken)
    {
        var now = DateTimeOffset.UtcNow;
        var day = Day(now);
        var goldEnabled = await features.IsEnabledAsync(SocialFeatureSettings.Gold, cancellationToken);
        var settings = await GetSettingsAsync(cancellationToken);
        var dailyCount = goldEnabled ? settings.DailyCount : settings.DailyCountWithoutGold;
        if (!settings.Enabled || dailyCount == 0) return;
        var existing = await database.GetAsync<RoomCardDistribution>(Path(day), cancellationToken);
        if (existing is not null && existing.Grants.Count >= dailyCount) return;

        var since = now.ToUnixTimeMilliseconds() - DayMilliseconds;
        var candidates = new HashSet<Guid>();
        foreach (var date in new[] { now.UtcDateTime.Date.AddDays(-1), now.UtcDateTime.Date })
        {
            var activityDay = date.ToString("yyyyMMdd", CultureInfo.InvariantCulture);
            var activity = await database.GetAsync<Dictionary<string, long>>($"roomCardActivity/{activityDay}", cancellationToken);
            foreach (var (key, timestamp) in activity ?? [])
                if (Guid.TryParseExact(key, "N", out var id) && timestamp >= since && timestamp <= now.ToUnixTimeMilliseconds())
                    candidates.Add(id);
        }
        var eligible = new List<Guid>();
        foreach (var id in candidates.OrderBy(_ => Random.Shared.Next()))
        {
            if (existing?.Grants.ContainsKey(id.ToString("N")) == true) continue;
            var account = await database.GetAsync<FirebaseAccountRecord>($"accounts/{id:N}", cancellationToken);
            if (account is { IsGuest: false, IsBot: false }) eligible.Add(id);
            if (eligible.Count == dailyCount) break;
        }
        if (eligible.Count == 0) return;
        var expiresAt = now.ToUnixTimeMilliseconds() + DayMilliseconds;
        var distribution = new RoomCardDistribution(now.ToUnixTimeMilliseconds(), new Dictionary<string, RoomCardGrant>());
        void AddGrants(RoomCardDistribution current)
        {
            foreach (var id in eligible)
            {
                if (current.Grants.Count >= dailyCount) break;
                current.Grants.TryAdd(id.ToString("N"), new RoomCardGrant(id, expiresAt));
            }
        }
        AddGrants(distribution);
        if (existing is null && await database.TryCreateAsync(Path(day), distribution, cancellationToken))
            logger.LogInformation("Distributed {CardCount} public room cards for {Day}.", distribution.Grants.Count, day);
        else
        {
            var before = 0;
            var updated = await database.UpdateAsync<RoomCardDistribution>(Path(day), current =>
            {
                before = current.Grants.Count;
                AddGrants(current);
                return current;
            }, cancellationToken);
            if (updated.Grants.Count > before)
                logger.LogInformation("Distributed {CardCount} additional public room cards for {Day}.", updated.Grants.Count - before, day);
        }
    }

    public async Task<AvailableRoomCard[]> AvailableAsync(Guid accountId, CancellationToken cancellationToken = default)
    {
        var now = DateTimeOffset.UtcNow;
        var available = new List<AvailableRoomCard>();
        AvailableRoomCard? latestDaily = null;
        foreach (var day in new[] { Day(now.AddDays(-1)), Day(now) }.Distinct())
        {
            var distribution = await database.GetAsync<RoomCardDistribution>(Path(day), cancellationToken);
            if (distribution?.Grants.TryGetValue(accountId.ToString("N"), out var card) == true &&
                card.OperationId is null && (card.ExpiresAt is null || card.ExpiresAt > now.ToUnixTimeMilliseconds()))
            {
                var candidate = new AvailableRoomCard(day, card.ExpiresAt);
                if (candidate.ExpiresAt is not null &&
                    (latestDaily is null || candidate.ExpiresAt > latestDaily.ExpiresAt))
                    latestDaily = candidate;
                else if (candidate.ExpiresAt is null)
                    available.Add(candidate);
            }
        }
        var manual = await database.GetAsync<Dictionary<string, RoomCardGrant>>($"manualRoomCards/{accountId:N}", cancellationToken);
        foreach (var (id, card) in manual ?? [])
            if (card.AccountId == accountId && card.OperationId is null &&
                (card.ExpiresAt is null || card.ExpiresAt > now.ToUnixTimeMilliseconds()))
            {
                var candidate = new AvailableRoomCard($"m{id}", card.ExpiresAt);
                if (card.Source == "daily-game")
                    available.Add(candidate);
                else if (candidate.ExpiresAt is not null &&
                    (latestDaily is null || candidate.ExpiresAt > latestDaily.ExpiresAt))
                    latestDaily = candidate;
                else if (candidate.ExpiresAt is null)
                    available.Add(candidate);
            }
        if (latestDaily is not null) available.Add(latestDaily);
        return available
            .DistinctBy(card => card.Day)
            .OrderBy(card => card.ExpiresAt ?? long.MaxValue)
            .ToArray();
    }

    public async Task<bool> HasActiveDailyRoomCardAsync(Guid accountId, CancellationToken cancellationToken = default)
    {
        var now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        foreach (var day in new[] { Day(DateTimeOffset.UtcNow.AddDays(-1)), Day(DateTimeOffset.UtcNow) }.Distinct())
        {
            var distribution = await database.GetAsync<RoomCardDistribution>(Path(day), cancellationToken);
            if (distribution?.Grants.TryGetValue(accountId.ToString("N"), out var dailyCard) == true &&
                dailyCard.ExpiresAt is { } expiresAt && expiresAt > now)
                return true;
        }

        var manualCards = await database.GetAsync<Dictionary<string, RoomCardGrant>>(
            $"manualRoomCards/{accountId:N}", cancellationToken);
        return manualCards?.Values.Any(card => card.AccountId == accountId &&
            card.ExpiresAt is { } expiresAt && expiresAt > now) == true;
    }

    public async Task GrantAsync(Guid accountId, Guid operationId, bool unlimited, CancellationToken cancellationToken)
    {
        var path = $"manualRoomCards/{accountId:N}/{operationId:N}";
        if (!unlimited)
        {
            var existing = await database.GetAsync<RoomCardGrant>(path, cancellationToken);
            if (existing is null)
            {
                var manual = await database.GetAsync<Dictionary<string, RoomCardGrant>>($"manualRoomCards/{accountId:N}", cancellationToken);
                if (manual?.Values.Any(card => card.AccountId == accountId && card.ExpiresAt is not null &&
                    card.OperationId is null && card.ExpiresAt > DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()) == true)
                    throw new GoldTransactionConflictException("Hesapta zaten bir günlük oda kartı bulunuyor.");
            }
        }
        var card = new RoomCardGrant(accountId, unlimited ? null : DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() + DayMilliseconds);
        if (!await database.TryCreateAsync(path, card, cancellationToken))
        {
            var existing = await database.GetAsync<RoomCardGrant>(path, cancellationToken);
            if (existing is null || existing.AccountId != accountId || (existing.ExpiresAt is null) != unlimited)
                throw new GoldTransactionConflictException("Kart işlem kimliği farklı bir işlem için kullanılmış.");
        }
        else logger.LogInformation("Manual room card granted to account {AccountId}; unlimited: {Unlimited}.", accountId, unlimited);
    }

    public async Task GrantCompetitionAsync(Guid accountId, Guid operationId, bool permanent,
        CancellationToken cancellationToken)
    {
        var path = $"manualRoomCards/{accountId:N}/{operationId:N}";
        var existingCard = await database.GetAsync<RoomCardGrant>(path, cancellationToken);
        if (existingCard is not null)
        {
            if (existingCard.AccountId != accountId || existingCard.Source != "daily-game" ||
                (existingCard.ExpiresAt is null) != permanent)
                throw new GoldTransactionConflictException("Günlük oyun kartı işlem kimliği farklı bir işlem için kullanılmış.");
            return;
        }
        var card = new RoomCardGrant(accountId, permanent ? null :
            DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() + DayMilliseconds, Source: "daily-game");
        if (!await database.TryCreateAsync(path, card, cancellationToken))
        {
            var existing = await database.GetAsync<RoomCardGrant>(path, cancellationToken);
            if (existing is null || existing.AccountId != accountId || existing.Source != "daily-game" ||
                (existing.ExpiresAt is null) != permanent)
                throw new GoldTransactionConflictException("Günlük oyun kartı işlem kimliği farklı bir işlem için kullanılmış.");
        }
        else logger.LogInformation("Daily game room card granted to account {AccountId}; permanent: {Permanent}.",
            accountId, permanent);
    }

    public async Task<AvailableRoomCard> GiftAsync(Guid senderId, Guid recipientId, string day, Guid operationId, CancellationToken cancellationToken)
    {
        if (senderId == Guid.Empty || recipientId == Guid.Empty || senderId == recipientId)
            throw new GoldTransactionConflictException("Geçerli bir kart alıcısı gerekli.");
        if (operationId == Guid.Empty)
            throw new GoldTransactionConflictException("Kart hediye işlem kimliği gerekli.");

        var operationPath = $"roomCardGiftOperations/{operationId:N}";
        var existing = await database.GetAsync<RoomCardGiftOperation>(operationPath, cancellationToken);
        if (existing is not null)
        {
            if (existing.SenderAccountId != senderId || existing.RecipientAccountId != recipientId || existing.Day != day)
                throw new GoldTransactionConflictException("Kart hediye işlem kimliği farklı bir işlem için kullanılmış.");
            return new AvailableRoomCard(existing.Day, existing.ExpiresAt);
        }

        AvailableRoomCard gifted;
        if (day.Length == 33 && day[0] == 'm' && Guid.TryParseExact(day[1..], "N", out var manualId))
        {
            var senderPath = $"manualRoomCards/{senderId:N}/{manualId:N}";
            var card = await database.GetAsync<RoomCardGrant>(senderPath, cancellationToken)
                ?? throw new GoldTransactionConflictException("Gönderilecek oda kartı bulunamadı.");
            if (card.AccountId != senderId || card.OperationId is not null ||
                card.ExpiresAt is { } expiry && expiry <= DateTimeOffset.UtcNow.ToUnixTimeMilliseconds())
                throw new GoldTransactionConflictException("Oda kartı kullanılamıyor veya süresi doldu.");

            await database.UpdateAsync<RoomCardGrant>(senderPath, current =>
                current.AccountId == senderId && current.OperationId is null
                    ? current with { OperationId = operationId }
                    : throw new GoldTransactionConflictException("Oda kartı kullanılamıyor."),
                cancellationToken);

            var recipientPath = $"manualRoomCards/{recipientId:N}/{operationId:N}";
            var recipientCard = new RoomCardGrant(recipientId, card.ExpiresAt);
            if (!await database.TryCreateAsync(recipientPath, recipientCard, cancellationToken))
            {
                await ReleaseAsync(senderId, day, operationId);
                throw new GoldTransactionConflictException("Kart alıcıya aktarılamadı.");
            }
            await database.DeleteAsync(senderPath, cancellationToken);
            gifted = new AvailableRoomCard($"m{operationId:N}", card.ExpiresAt);
        }
        else
        {
            if (!ValidDay(day)) throw new GoldTransactionConflictException("Oda kartı geçersiz.");
            var card = await database.UpdateAsync<RoomCardDistribution>(Path(day), distribution =>
            {
                var senderKey = senderId.ToString("N");
                var recipientKey = recipientId.ToString("N");
                if (!distribution.Grants.TryGetValue(senderKey, out var senderCard) ||
                    senderCard.AccountId != senderId ||
                    senderCard.OperationId is not null)
                    throw new GoldTransactionConflictException("Gönderilecek oda kartı bulunamadı.");
                distribution.Grants.Remove(senderKey);
                distribution.Grants[recipientKey] = senderCard with { AccountId = recipientId, OperationId = null };
                return distribution;
            }, cancellationToken);
            var giftedCard = card.Grants.TryGetValue(recipientId.ToString("N"), out var recipientCard)
                ? recipientCard
                : throw new GoldTransactionConflictException("Kart alıcıya aktarılamadı.");
            gifted = new AvailableRoomCard(day, giftedCard.ExpiresAt);
        }

        var gift = new RoomCardGiftOperation(senderId, recipientId, day, gifted.ExpiresAt);
        if (!await database.TryCreateAsync(operationPath, gift, cancellationToken))
        {
            var recorded = await database.GetAsync<RoomCardGiftOperation>(operationPath, cancellationToken);
            if (recorded is null || recorded.SenderAccountId != senderId ||
                recorded.RecipientAccountId != recipientId || recorded.Day != gifted.Day)
                throw new GoldTransactionConflictException("Kart hediye işlemi doğrulanamadı.");
        }
        return gifted;
    }

    public async Task<RoomCardGrant> ReserveAsync(Guid accountId, string day, Guid operationId)
    {
        if (day.Length == 33 && day[0] == 'm' && Guid.TryParseExact(day[1..], "N", out _))
        {
            try
            {
                return await database.UpdateAsync<RoomCardGrant>($"manualRoomCards/{accountId:N}/{day[1..]}", card =>
                {
                    if (card.AccountId != accountId || card.OperationId != operationId &&
                        (card.OperationId is not null || card.ExpiresAt is { } expiry && expiry <= DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()))
                        throw new GoldTransactionConflictException("Oda kartı kullanılamıyor veya süresi doldu.");
                    return card with { OperationId = operationId };
                });
            }
            catch (KeyNotFoundException) { throw new GoldTransactionConflictException("Oda kartı bulunamadı."); }
        }
        if (!ValidDay(day)) throw new GoldTransactionConflictException("Oda kartı geçersiz.");
        try
        {
            var updated = await database.UpdateAsync<RoomCardDistribution>(Path(day), distribution =>
            {
                var key = accountId.ToString("N");
                if (!distribution.Grants.TryGetValue(key, out var card) || card.AccountId != accountId ||
                    card.OperationId != operationId && (card.OperationId is not null || card.ExpiresAt is { } expiry && expiry <= DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()))
                    throw new GoldTransactionConflictException("Oda kartı kullanılamıyor veya süresi doldu.");
                distribution.Grants[key] = card with { OperationId = operationId };
                return distribution;
            });
            return updated.Grants[accountId.ToString("N")];
        }
        catch (KeyNotFoundException) { throw new GoldTransactionConflictException("Oda kartı bulunamadı."); }
    }

    public async Task ReleaseAsync(Guid accountId, string day, Guid operationId)
    {
        if (day.Length == 33 && day[0] == 'm' && Guid.TryParseExact(day[1..], "N", out _))
        {
            await database.UpdateAsync<RoomCardGrant>($"manualRoomCards/{accountId:N}/{day[1..]}", card =>
                card.OperationId == operationId ? card with { OperationId = null } : card);
            return;
        }
        await database.UpdateAsync<RoomCardDistribution>(Path(day), distribution =>
        {
            var key = accountId.ToString("N");
            if (distribution.Grants.TryGetValue(key, out var card) && card.OperationId == operationId)
                distribution.Grants[key] = card with { OperationId = null };
            return distribution;
        });
    }
}

public sealed class RoomCardDistributionService(
    IServiceScopeFactory scopes, SocialFeatureSettings features, ILogger<RoomCardDistributionService> logger) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                await features.ChangeGate.WaitAsync(stoppingToken);
                try
                {
                    using var scope = scopes.CreateScope();
                    await scope.ServiceProvider.GetRequiredService<RoomCardService>().DistributeAsync(stoppingToken);
                }
                finally { features.ChangeGate.Release(); }
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested) { break; }
            catch (Exception exception) { logger.LogError(exception, "Public room card distribution failed."); }
            await Task.Delay(TimeSpan.FromMinutes(5), stoppingToken);
        }
    }
}
