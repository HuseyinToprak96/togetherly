using System.Security.Cryptography;
using Microsoft.AspNetCore.SignalR;
using WatchTogether.Api.Hubs;
using WatchTogether.Infrastructure.Persistence;

namespace WatchTogether.Api.Realtime;

public sealed record GoldWheelStoredBet(GoldWheelBet Bet, string Name, string Status);
public sealed record GoldWheelStanding(Guid AccountId, string Name, int Winnings);
public sealed record GoldWheelCredit(Guid AccountId, int Amount, string Description);
public sealed record GoldWheelResult(Guid AccountId, string Name, int Amount);
public sealed record GoldWheelRecentResult(string Color, int? Multiplier);
public sealed record GoldWheelLeaderAvatar(Guid AccountId, string? AvatarId);
public sealed record GoldWheelParticipant(Guid AccountId, string Name, int Amount);
public sealed record GoldWheelStateView(
    Guid RoundId, long StartedAt, string Phase, long ServerTime, long Rotation,
    IReadOnlyDictionary<string, int> Multipliers, IReadOnlyDictionary<string, int> Bets,
    string[] RecentResults, GoldWheelStanding[] Leaderboard, GoldWheelResult[] Winners,
    GoldWheelSettings Settings, long BaseRotation, long? TargetRotation, GoldWheelRecentResult[] RecentResultDetails,
    GoldWheelParticipant[] Participants);

public sealed class GoldWheelDocument
{
    public Guid RoundId { get; set; }
    public long StartedAt { get; set; }
    public long Rotation { get; set; }
    public long TargetRotation { get; set; }
    public string[]? ColorOrder { get; set; }
    public string? WinningColor { get; set; }
    public Dictionary<string, GoldWheelStoredBet> Bets { get; set; } = new();
    public bool ResultRecorded { get; set; }
    public GoldWheelResult[] Winners { get; set; } = [];
    public string[] RecentResults { get; set; } = [];
    public GoldWheelRecentResult[]? RecentResultDetails { get; set; }
    public string Period { get; set; } = "";
    public Dictionary<string, GoldWheelStanding> Standings { get; set; } = new();
    public Dictionary<string, GoldWheelCredit> PendingCredits { get; set; } = new();
    public GoldWheelSettings Settings { get; set; } = new();
}

public sealed class GoldWheelService(FirebaseRealtimeDatabase database, GoldWalletService wallet,
    IHubContext<RoomHub> hub, TimeProvider? timeProvider = null)
{
    private const string Path = "goldWheel/current";
    private const string SettingsPath = "goldWheel/settings";
    private static readonly SemaphoreSlim Gate = new(1, 1);
    private static readonly string[] Colors = ["red", "orange", "yellow", "green", "blue", "purple", "pink", "cyan"];

    private long Now() => (timeProvider ?? TimeProvider.System).GetUtcNow().ToUnixTimeMilliseconds();

    public async Task<GoldWheelSettings> GetSettingsAsync(CancellationToken cancellationToken = default)
    {
        var settings = await database.GetAsync<GoldWheelSettings>(SettingsPath, cancellationToken) ?? new();
        settings = NormalizeSettings(settings);
        settings.Validate();
        return settings;
    }

    public async Task SetSettingsAsync(GoldWheelSettings settings, CancellationToken cancellationToken = default)
    {
        settings.Validate();
        if (settings.MaximumColors == 3) settings = settings with { ColorLimitVersion = 1 };
        await Gate.WaitAsync(cancellationToken);
        try { await database.PatchRootAsync(new Dictionary<string, object?> { [SettingsPath] = settings }, cancellationToken); }
        finally { Gate.Release(); }
    }

    public async Task<GoldWheelStateView> GetAsync(Guid accountId, CancellationToken cancellationToken = default)
    {
        await Gate.WaitAsync(cancellationToken);
        try
        {
            var state = await AdvanceCoreAsync(Now(), cancellationToken);
            return View(state, accountId, Now());
        }
        finally { Gate.Release(); }
    }

    public async Task<GoldWheelLeaderAvatar[]> GetLeaderboardAvatarsAsync(Guid accountId, CancellationToken cancellationToken = default)
    {
        var state = await GetAsync(accountId, cancellationToken);
        return await Task.WhenAll(state.Leaderboard.Select(async leader =>
        {
            var account = await database.GetAsync<FirebaseAccountRecord>($"accounts/{leader.AccountId:N}", cancellationToken);
            return new GoldWheelLeaderAvatar(leader.AccountId, account?.AvatarId);
        }));
    }

    public async Task<GoldWheelLeaderAvatar[]> GetParticipantAvatarsAsync(Guid accountId, CancellationToken cancellationToken = default)
    {
        var state = await GetAsync(accountId, cancellationToken);
        return await Task.WhenAll(state.Participants.Select(async participant =>
        {
            var account = await database.GetAsync<FirebaseAccountRecord>($"accounts/{participant.AccountId:N}", cancellationToken);
            return new GoldWheelLeaderAvatar(participant.AccountId, account?.AvatarId);
        }));
    }

    public async Task<GoldWheelStateView> BetAsync(Guid accountId, string name, Guid roundId, Guid operationId,
        string color, int amount, CancellationToken cancellationToken = default)
    {
        if (string.IsNullOrWhiteSpace(name) || name.Length > 30)
            throw new ArgumentException("Oyuncu adı geçersiz.", nameof(name));
        await Gate.WaitAsync(cancellationToken);
        try
        {
            var state = await AdvanceCoreAsync(Now(), cancellationToken);
            if (state.RoundId != roundId) throw new InvalidOperationException("Tur değişti; güncel çarkı bekle.");
            var key = BetKey(accountId, operationId);
            if (state.Bets.TryGetValue(key, out var existing))
            {
                if (existing.Bet.Color != color || existing.Bet.Amount != amount)
                    throw new GoldTransactionConflictException("Bahis işlem kimliği başka bir bahis için kullanılmış.");
                if (existing.Status == "rejected")
                    throw new GoldWalletInsufficientFundsException("Bahis için altının yetersiz.");
                return View(state, accountId, Now());
            }
            if (state.ColorOrder is not null) throw new InvalidOperationException("Bu tur için bahis süresi bitti.");
            GoldWheelRules.ValidateBet(state.StartedAt, Now(), accountId, operationId, color, amount,
                state.Bets.Values.Where(bet => bet.Status != "rejected").Select(bet => bet.Bet).ToArray(), state.Settings);
            var pending = new GoldWheelStoredBet(new(operationId, accountId, color, amount), name, "pending");
            state = await database.UpdateAsync<GoldWheelDocument>(Path, current =>
            {
                if (current.RoundId != roundId || current.Bets.ContainsKey(key))
                    throw new GoldTransactionConflictException("Bahis durumu değişti; yeniden dene.");
                if (current.ColorOrder is not null || GoldWheelRules.Phase(current.StartedAt, Now(), current.Settings) != "betting")
                    throw new InvalidOperationException("Bu tur için bahis süresi bitti.");
                current.Bets.Add(key, pending);
                return current;
            }, cancellationToken);
            state = await ResolveBetAsync(state, key, cancellationToken);
            if (state.Bets[key].Status == "rejected")
                throw new GoldWalletInsufficientFundsException("Bahis için altının yetersiz.");
            return View(state, accountId, Now());
        }
        finally { Gate.Release(); }
    }

    public async Task AdvanceAsync(CancellationToken cancellationToken = default)
    {
        await Gate.WaitAsync(cancellationToken);
        try { await AdvanceCoreAsync(Now(), cancellationToken); }
        finally { Gate.Release(); }
    }

    private async Task<GoldWheelDocument> AdvanceCoreAsync(long now, CancellationToken cancellationToken)
    {
        var state = await database.GetAsync<GoldWheelDocument>(Path, cancellationToken);
        if (state is null)
        {
            var initial = NewDocument(now, await GetSettingsAsync(cancellationToken));
            if (await database.TryCreateAsync(Path, initial, cancellationToken)) state = initial;
            else state = await database.GetAsync<GoldWheelDocument>(Path, cancellationToken)
                ?? throw new InvalidOperationException("Çark durumu oluşturulamadı.");
        }
        var normalizedSettings = NormalizeSettings(state.Settings);
        if (state.Settings != normalizedSettings)
            state = await database.UpdateAsync<GoldWheelDocument>(Path, current =>
            {
                current.Settings = normalizedSettings;
                return current;
            }, cancellationToken);
        foreach (var key in state.Bets.Where(item => item.Value.Status == "pending").Select(item => item.Key).ToArray())
            state = await ResolveBetAsync(state, key, cancellationToken);

        var phase = GoldWheelRules.Phase(state.StartedAt, now, state.Settings);
        if (phase != "betting" && state.ColorOrder is null)
        {
            var order = RandomOrder();
            var winnerIndex = RandomNumberGenerator.GetInt32(Colors.Length);
            state = await database.UpdateAsync<GoldWheelDocument>(Path, current =>
            {
                if (current.ColorOrder is not null) return current;
                current.ColorOrder = order;
                current.WinningColor = Colors[winnerIndex];
                current.TargetRotation = GoldWheelRules.TargetRotation(current.Rotation, current.WinningColor, Colors);
                return current;
            }, cancellationToken);
        }
        else if (phase != "betting" && state.WinningColor is { } winningColor)
        {
            var target = GoldWheelRules.TargetRotation(state.Rotation, winningColor, Colors);
            if (state.TargetRotation != target)
                state = await database.UpdateAsync<GoldWheelDocument>(Path, current =>
                {
                    current.TargetRotation = target;
                    return current;
                }, cancellationToken);
        }
        if (phase is "result" or "finished" && !state.ResultRecorded)
        {
            var resultAt = checked(state.StartedAt +
                state.Settings.BettingSeconds * 1000L + state.Settings.RevealSeconds * 1000L +
                GoldWheelRules.SpinMilliseconds);
            state = await database.UpdateAsync<GoldWheelDocument>(Path, current =>
            {
                if (current.ResultRecorded) return current;
                RollPeriod(current, Period(resultAt));
                var bets = current.Bets.Values.Where(bet => bet.Status == "paid").ToArray();
                var winners = GoldWheelRules.CalculateWinners(bets.Select(item => item.Bet).ToArray(),
                    current.ColorOrder ?? throw new InvalidOperationException("Çark çarpanları bulunamadı."),
                    current.WinningColor ?? throw new InvalidOperationException("Çark sonucu bulunamadı."));
                current.Winners = winners.Select(winner =>
                {
                    var name = bets.First(item => item.Bet.AccountId == winner.AccountId).Name;
                    var accountKey = winner.AccountId.ToString("N");
                    var previous = current.Standings.GetValueOrDefault(accountKey);
                    current.Standings[accountKey] = new(winner.AccountId, name,
                        checked((previous?.Winnings ?? 0) + winner.Amount));
                    var transaction = $"wheel-win:{current.RoundId:N}:{accountKey}";
                    current.PendingCredits.Add(transaction, new(winner.AccountId, winner.Amount, "Altın Partisi kazancı"));
                    return new GoldWheelResult(winner.AccountId, name, winner.Amount);
                }).ToArray();
                var previousResults = current.RecentResultDetails ??
                    current.RecentResults.Select(color => new GoldWheelRecentResult(color, null)).ToArray();
                var multiplier = GoldWheelRules.VisibleMultipliers(current.StartedAt, resultAt,
                    current.ColorOrder!, current.Settings)[current.WinningColor!];
                current.RecentResultDetails = new[] { new GoldWheelRecentResult(current.WinningColor!, multiplier) }
                    .Concat(previousResults).Take(6).ToArray();
                current.RecentResults = current.RecentResultDetails.Select(item => item.Color).ToArray();
                current.ResultRecorded = true;
                return current;
            }, cancellationToken);
        }
        var period = Period(now);
        if (state.Period != period)
            state = await database.UpdateAsync<GoldWheelDocument>(Path, current =>
            {
                RollPeriod(current, period);
                return current;
            }, cancellationToken);
        foreach (var (transaction, credit) in state.PendingCredits.ToArray())
        {
            var balance = await wallet.CreditAsync(credit.AccountId, credit.Amount, transaction, credit.Description);
            await hub.Clients.Group(RoomHub.AccountGroup(credit.AccountId))
                .SendAsync("walletBalanceChanged", balance, cancellationToken);
            state = await database.UpdateAsync<GoldWheelDocument>(Path, current =>
            {
                current.PendingCredits.Remove(transaction);
                return current;
            }, cancellationToken);
        }
        if (phase == "finished")
        {
            var nextSettings = await GetSettingsAsync(cancellationToken);
            state = await database.UpdateAsync<GoldWheelDocument>(Path, current =>
            {
                if (!current.ResultRecorded) throw new InvalidOperationException("Çark sonucu kaydedilmedi.");
                current.RoundId = Guid.NewGuid();
                current.StartedAt = now;
                current.Rotation = current.TargetRotation;
                current.ColorOrder = null;
                current.WinningColor = null;
                current.Bets.Clear();
                current.ResultRecorded = false;
                current.Winners = [];
                current.Settings = nextSettings;
                return current;
            }, cancellationToken);
        }
        return state;
    }

    private async Task<GoldWheelDocument> ResolveBetAsync(GoldWheelDocument state, string key, CancellationToken cancellationToken)
    {
        var pending = state.Bets[key];
        var status = "paid";
        try
        {
            await wallet.DebitAsync(pending.Bet.AccountId, pending.Bet.Amount,
                $"wheel-bet:{state.RoundId:N}:{pending.Bet.OperationId:N}", "Altın Partisi bahsi");
        }
        catch (GoldWalletInsufficientFundsException) { status = "rejected"; }
        return await database.UpdateAsync<GoldWheelDocument>(Path, current =>
        {
            if (current.RoundId != state.RoundId || !current.Bets.TryGetValue(key, out var existing) || existing != pending)
                throw new GoldTransactionConflictException("Bahis kaydı değişti.");
            current.Bets[key] = pending with { Status = status };
            return current;
        }, cancellationToken);
    }

    private static GoldWheelStateView View(GoldWheelDocument state, Guid accountId, long now)
    {
        var phase = GoldWheelRules.Phase(state.StartedAt, now, state.Settings);
        var visible = state.ColorOrder is null ? new Dictionary<string, int>() :
            GoldWheelRules.VisibleMultipliers(state.StartedAt, now, state.ColorOrder, state.Settings);
        var bets = state.Bets.Values.Where(item => item.Bet.AccountId == accountId && item.Status == "paid")
            .GroupBy(item => item.Bet.Color, StringComparer.Ordinal)
            .ToDictionary(group => group.Key, group => group.Sum(item => item.Bet.Amount), StringComparer.Ordinal);
        var leaders = state.Standings.Values.OrderByDescending(item => item.Winnings)
            .ThenBy(item => item.AccountId).Take(10).ToArray();
        var participants = state.Bets.Values.Where(item => item.Status == "paid")
            .GroupBy(item => item.Bet.AccountId)
            .Select(group => new GoldWheelParticipant(group.Key, group.Last().Name, group.Sum(item => item.Bet.Amount)))
            .OrderByDescending(item => item.Amount).ThenBy(item => item.AccountId).ToArray();
        return new(state.RoundId, state.StartedAt, phase, now,
            phase is "spinning" or "result" ? state.TargetRotation : state.Rotation, visible, bets,
            state.RecentResults, leaders, phase == "result" ? state.Winners : [], state.Settings,
            state.Rotation, state.ColorOrder is null ? null : state.TargetRotation,
            state.RecentResultDetails ?? state.RecentResults.Select(color => new GoldWheelRecentResult(color, null)).ToArray(),
            participants);
    }

    private static GoldWheelDocument NewDocument(long now, GoldWheelSettings settings) =>
        new() { RoundId = Guid.NewGuid(), StartedAt = now, Period = Period(now), Settings = settings };

    private static string Period(long now) => DailyTaskRules.PeriodKey(DateTimeOffset.FromUnixTimeMilliseconds(now));
    private static string BetKey(Guid accountId, Guid operationId) => $"{accountId:N}:{operationId:N}";
    private static GoldWheelSettings NormalizeSettings(GoldWheelSettings settings) =>
        settings.MaximumColors == 3 && settings.ColorLimitVersion is null
            ? settings with { MaximumColors = 4, ColorLimitVersion = 1 }
            : settings.MaximumColors > GoldWheelRules.MaximumSelectableColors
            ? settings with { MaximumColors = GoldWheelRules.MaximumSelectableColors }
            : settings;

    private static void RollPeriod(GoldWheelDocument state, string next)
    {
        if (state.Period == next) return;
        if (string.CompareOrdinal(next, state.Period) < 0)
            throw new InvalidOperationException("Çark sıralama dönemi geriye alınamaz.");
        var winners = state.Standings.Values.OrderByDescending(item => item.Winnings)
            .ThenBy(item => item.AccountId).Take(3).ToArray();
        for (var index = 0; index < winners.Length; index++)
        {
            var winner = winners[index];
            var amount = GoldWheelRules.DailyBonus(winner.Winnings, index + 1);
            if (amount > 0)
                state.PendingCredits.Add($"wheel-daily:{state.Period}:{winner.AccountId:N}",
                    new(winner.AccountId, amount, "Altın Partisi günlük sıralama ödülü"));
        }
        state.Period = next;
        state.Standings.Clear();
    }

    private static string[] RandomOrder()
    {
        var order = (string[])Colors.Clone();
        for (var index = order.Length - 1; index > 0; index--)
        {
            var swap = RandomNumberGenerator.GetInt32(index + 1);
            (order[index], order[swap]) = (order[swap], order[index]);
        }
        return order;
    }
}
