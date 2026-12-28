using System.Security.Cryptography;
using System.Text;
using System.Collections.Concurrent;
using WatchTogether.Infrastructure.Persistence;

namespace WatchTogether.Api.Realtime;

public sealed record DailyGameAttempt(
    Guid AccountId,
    string DisplayName,
    long StartedAt,
    long? CompletedAt = null,
    long? ElapsedMilliseconds = null,
    long HintPenaltyMilliseconds = 0,
    long HintAvailableAt = 0);

public sealed record DailyGameLeader(string DisplayName, long ElapsedMilliseconds, int Rank);
public sealed record DailyGameStreak(string LastPeriod, int Days);
public sealed record DailyGameView(
    string Type,
    int[]? ZipCheckpoints,
    string? SudokuPuzzle,
    long? StartedAt,
    long? ElapsedMilliseconds,
    int? Rank,
    DailyGameLeader[] Leaders,
    bool HasMoreLeaders,
    string? Difficulty = null,
    int StreakDays = 0,
    long HintPenaltyMilliseconds = 0,
    long HintAvailableAt = 0,
    DailyGameHintRules? HintRules = null);
public sealed record DailyGamesOverview(string Period, long ResetAt, DailyGameView[] Games, bool CanReplay = false,
    int ResetRevision = 0);
public sealed class DailyGameResetState { public int Revision { get; set; } }
public sealed record DailyGameCompletion(int[]? ZipPath = null, string? SudokuSolution = null);
public sealed record DailyGameHintRules(int CooldownSeconds, int PenaltySeconds);
public sealed record DailyGameHint(int[]? ZipCells, string? SudokuDigit, long HintPenaltyMilliseconds,
    long HintAvailableAt, DailyGameHintRules HintRules);
public sealed record DailyGamePuzzleRecord(string Type, int[]? ZipCheckpoints, string? SudokuPuzzle, string? SudokuSolution,
    string? Difficulty = null);
public sealed record DailyGameDraft(DailyGamePuzzleRecord Puzzle, string Difficulty, bool Approved, bool Frozen, int Revision);
public sealed record DailyGamePrizeAward(Guid AccountId, string Game, bool Permanent);
public sealed record DailyGameGoldAward(Guid AccountId, string Game, int Amount, bool FirstPlace);
public sealed class DailyGamePrizeSettlement
{
    public Dictionary<string, DailyGamePrizeAward> Awards { get; set; } = new();
    public Dictionary<string, DailyGameGoldAward> GoldAwards { get; set; } = new();
    public bool Completed { get; set; }
}

public sealed partial class DailyGameService(FirebaseRealtimeDatabase database, RoomCardService roomCards,
    GoldWalletService wallet, TimeProvider? timeProvider = null)
{
    private const int MiniSudokuSize = 6;
    private const string HintSettingsPath = "settings/dailyGameHints";
    private const long DayMilliseconds = 86_400_000;
    private static readonly string[] GameTypes = ["zip", "sudoku"];
    private static readonly ConcurrentDictionary<(string Period, string Game), DailyGamePuzzleRecord> PuzzleCache = new();
    private static readonly TimeZoneInfo Turkey = TimeZoneInfo.FindSystemTimeZoneById(
        OperatingSystem.IsWindows() ? "Turkey Standard Time" : "Europe/Istanbul");

    public static string PeriodKey(DateTimeOffset now) =>
        DailyTaskRules.PeriodKey(now);

    public async Task<DailyGamesOverview> GetOverviewAsync(Guid? accountId, DateTimeOffset now,
        CancellationToken cancellationToken = default, bool canReplay = false,
        int zipLeaderLimit = 5, int sudokuLeaderLimit = 5)
    {
        var period = PeriodKey(now);
        var resetAt = DailyTaskService.NewProgress(DailyTaskRules.Period(now).AddDays(1)).ActiveSince;
        var resetRevision = await GetResetRevisionAsync(period, cancellationToken);
        var hintRules = await GetHintRulesAsync(cancellationToken);
        var games = new List<DailyGameView>();
        foreach (var type in GameTypes)
        {
            var attempts = await database.GetAsync<Dictionary<string, DailyGameAttempt>>(
                AttemptsPath(period, type), cancellationToken) ?? [];
            var completed = attempts.Values
                .Where(attempt => attempt.CompletedAt is not null && attempt.ElapsedMilliseconds is > 0)
                .OrderBy(attempt => attempt.ElapsedMilliseconds)
                .ThenBy(attempt => attempt.AccountId)
                .ToArray();
            var userAttempt = accountId is { } id
                ? attempts.GetValueOrDefault(id.ToString("N"))
                : null;
            int? userRank = userAttempt?.ElapsedMilliseconds is { } elapsed
                ? completed.Count(attempt => attempt.ElapsedMilliseconds < elapsed) + 1
                : null;
            var limit = Math.Max(5, type == "zip" ? zipLeaderLimit : sudokuLeaderLimit);
            var leaders = new List<DailyGameLeader>();
            if (userAttempt?.ElapsedMilliseconds is not null)
            {
                var rank = 0;
                for (var index = 0; index < Math.Min(limit, completed.Length); index++)
                {
                    if (index == 0 || completed[index].ElapsedMilliseconds != completed[index - 1].ElapsedMilliseconds)
                        rank = index + 1;
                    leaders.Add(new DailyGameLeader(completed[index].DisplayName,
                        completed[index].ElapsedMilliseconds!.Value, rank));
                }
            }
            var puzzle = await GetPuzzleAsync(period, type, cancellationToken);
            var streak = accountId is { } member
                ? await GetStreakAsync(member, type, DailyTaskRules.Period(now), userAttempt, cancellationToken)
                : 0;
            games.Add(new DailyGameView(type, puzzle.ZipCheckpoints, puzzle.SudokuPuzzle,
                userAttempt?.StartedAt, userAttempt?.ElapsedMilliseconds, userRank, leaders.ToArray(),
                userAttempt?.ElapsedMilliseconds is not null && completed.Length > leaders.Count, puzzle.Difficulty, streak,
                userAttempt?.HintPenaltyMilliseconds ?? 0, userAttempt?.HintAvailableAt ?? 0, hintRules[type]));
        }
        return new DailyGamesOverview(period, resetAt, games.ToArray(), canReplay, resetRevision);
    }

    public async Task<int> GetResetRevisionAsync(string period, CancellationToken cancellationToken = default) =>
        (await database.GetAsync<DailyGameResetState>(ResetStatePath(period), cancellationToken))?.Revision ?? 0;

    public async Task<(string Period, int ResetRevision)> ResetCurrentPeriodAsync(
        DateTimeOffset now, CancellationToken cancellationToken = default)
    {
        var period = PeriodKey(now);
        var resetPath = ResetStatePath(period);
        await database.TryCreateAsync(resetPath, new DailyGameResetState(), cancellationToken);
        var reset = await database.UpdateAsync<DailyGameResetState>(resetPath, current =>
        {
            current.Revision++;
            return current;
        }, cancellationToken);
        var updates = new Dictionary<string, object?>();
        foreach (var game in GameTypes)
        {
            var attemptPath = AttemptsPath(period, game);
            var attempts = await database.GetAsync<Dictionary<string, DailyGameAttempt>>(attemptPath, cancellationToken)
                ?? [];
            foreach (var accountId in attempts.Values.Select(attempt => attempt.AccountId).Distinct())
            {
                var streakPath = $"dailyGameStreaks/{accountId:N}/{game}";
                var streak = await database.GetAsync<DailyGameStreak>(streakPath, cancellationToken);
                if (streak?.LastPeriod == period)
                    await database.DeleteIfEqualAsync(streakPath, streak, cancellationToken);
            }
            updates[attemptPath] = null;
        }
        await database.PatchRootAsync(updates, cancellationToken);
        return (period, reset.Revision);
    }

    public async Task<Guid[]> GetStreakReminderRecipientsAsync(
        DateTimeOffset now, CancellationToken cancellationToken = default)
    {
        var today = DailyTaskRules.Period(now);
        var todayKey = DailyTaskService.Key(today);
        var previousKey = DailyTaskService.Key(today.AddDays(-1));
        var recipients = new HashSet<Guid>();
        foreach (var game in GameTypes)
        {
            var previousAttempts = await database.GetAsync<Dictionary<string, DailyGameAttempt>>(
                AttemptsPath(previousKey, game), cancellationToken) ?? [];
            var todayAttempts = await database.GetAsync<Dictionary<string, DailyGameAttempt>>(
                AttemptsPath(todayKey, game), cancellationToken) ?? [];
            foreach (var attempt in previousAttempts.Values.Where(attempt =>
                         attempt.CompletedAt is not null && attempt.ElapsedMilliseconds is > 0))
            {
                if (todayAttempts.TryGetValue(attempt.AccountId.ToString("N"), out var todayAttempt) &&
                    todayAttempt.CompletedAt is not null)
                    continue;
                recipients.Add(attempt.AccountId);
            }
        }
        return recipients.Order().ToArray();
    }

    public async Task<DailyGameAttempt> StartAsync(Guid accountId, string displayName, string game,
        DateTimeOffset now, CancellationToken cancellationToken = default)
    {
        EnsureGame(game);
        var period = PeriodKey(now);
        var path = AttemptPath(period, game, accountId);
        var attempt = new DailyGameAttempt(accountId, displayName,
            now.ToUnixTimeMilliseconds());
        if (!await database.TryCreateAsync(path, attempt, cancellationToken))
        {
            attempt = await database.GetAsync<DailyGameAttempt>(path, cancellationToken)
                ?? throw new InvalidOperationException("Günlük oyun denemesi bulunamadı.");
            if (attempt.AccountId != accountId)
                throw new InvalidOperationException("Günlük oyun denemesi doğrulanamadı.");
        }
        await wallet.CreditAsync(accountId, 1, ParticipationTransactionId(period, game),
            $"{game} günlük oyun katılım ödülü");
        return attempt;
    }

    public async Task<Dictionary<string, DailyGameHintRules>> GetHintRulesAsync(CancellationToken cancellationToken = default)
    {
        var stored = await database.GetAsync<Dictionary<string, DailyGameHintRules>>(HintSettingsPath, cancellationToken);
        return GameTypes.ToDictionary(game => game, game => stored?.GetValueOrDefault(game) ??
            new DailyGameHintRules(15, game == "sudoku" ? 5 : 2));
    }

    public async Task SetHintRulesAsync(string game, DailyGameHintRules rules, CancellationToken cancellationToken = default)
    {
        EnsureGame(game);
        if (rules.CooldownSeconds is < 0 or > 3600 || rules.PenaltySeconds is < 0 or > 3600)
            throw new ArgumentException("Bekleme ve süre cezası 0–3600 saniye arasında olmalı.");
        await database.PatchRootAsync(new Dictionary<string, object?> { [$"{HintSettingsPath}/{game}"] = rules },
            cancellationToken);
    }

    public async Task<DailyGameHint> UseHintAsync(Guid accountId, string game, long startedAt, int? sudokuCell, int[]? zipPath,
        bool practice, DateTimeOffset now, CancellationToken cancellationToken = default)
    {
        EnsureGame(game);
        var period = PeriodKey(now);
        var timestamp = now.ToUnixTimeMilliseconds();
        var path = AttemptPath(period, game, accountId);
        void VerifyAttempt(DailyGameAttempt? attempt)
        {
            if (attempt is null || attempt.AccountId != accountId || attempt.StartedAt != startedAt ||
                (attempt.CompletedAt is not null) != practice)
                throw new InvalidOperationException("Günlük oyun denemesi doğrulanamadı.");
            if (!practice && timestamp < attempt.HintAvailableAt)
                throw new InvalidOperationException("Tekrar yardım almak için bekle.");
        }

        VerifyAttempt(await database.GetAsync<DailyGameAttempt>(path, cancellationToken));
        var puzzle = await GetPuzzleAsync(period, game, cancellationToken);
        int[]? zipCells = null;
        string? sudokuDigit = null;
        if (game == "zip")
        {
            if (zipPath is null) throw new ArgumentException("Yardım için mevcut rotayı gönder.");
            if (puzzle.ZipCheckpoints is not { } checkpoints || ZipBoardSize(checkpoints.Length) == 0)
                throw new InvalidOperationException("İz Rotası bulmacası doğrulanamadı.");
            var solution = FindZipSolution(checkpoints, zipPath, cancellationToken);
            if (solution is null)
                throw new InvalidOperationException("Bu rotadan çözüme ulaşılamıyor. Birkaç kare geri alıp tekrar dene.");
            zipCells = solution.Skip(zipPath.Length).Take(3).ToArray();
        }
        else
        {
            if (puzzle.SudokuPuzzle is not { Length: MiniSudokuSize * MiniSudokuSize } clues ||
                puzzle.SudokuSolution is not { Length: MiniSudokuSize * MiniSudokuSize } solution)
                throw new InvalidOperationException("Bu Sudoku için çözüm bulunamadı.");
            if (sudokuCell is not int cell || cell < 0 || cell >= clues.Length || clues[cell] != '0')
                throw new ArgumentException("Yardım almak için boş bir kare seç.");
            sudokuDigit = solution[cell].ToString();
        }

        var rules = (await GetHintRulesAsync(cancellationToken))[game];
        var penalty = rules.PenaltySeconds * 1000L;
        var availableAt = timestamp + rules.CooldownSeconds * 1000L;
        if (practice) return new DailyGameHint(zipCells, sudokuDigit, penalty, availableAt, rules);
        try
        {
            var updated = await database.UpdateAsync<DailyGameAttempt>(path, attempt =>
            {
                VerifyAttempt(attempt);
                return attempt with
                {
                    HintPenaltyMilliseconds = attempt.HintPenaltyMilliseconds + penalty,
                    HintAvailableAt = availableAt
                };
            }, cancellationToken);
            return new DailyGameHint(zipCells, sudokuDigit, updated.HintPenaltyMilliseconds, updated.HintAvailableAt, rules);
        }
        catch (KeyNotFoundException)
        {
            throw new InvalidOperationException("Önce bugünün oyununu başlatmalısın.");
        }
    }

    public async Task<DailyGameAttempt> CompleteAsync(Guid accountId, string game, DailyGameCompletion completion,
        DateTimeOffset now, CancellationToken cancellationToken = default)
    {
        EnsureGame(game);
        var period = PeriodKey(now);
        if (!IsCorrect(await GetPuzzleAsync(period, game, cancellationToken), game, completion))
            throw new DailyGameInvalidSolutionException("Bulmaca çözümü doğru değil.");
        var path = AttemptPath(period, game, accountId);
        try
        {
            var completed = await database.UpdateAsync<DailyGameAttempt>(path, attempt =>
            {
                if (attempt.AccountId != accountId)
                    throw new InvalidOperationException("Günlük oyun denemesi doğrulanamadı.");
                if (attempt.CompletedAt is not null) return attempt;
                var elapsed = Math.Max(1, now.ToUnixTimeMilliseconds() - attempt.StartedAt) + attempt.HintPenaltyMilliseconds;
                return attempt with { CompletedAt = now.ToUnixTimeMilliseconds(), ElapsedMilliseconds = elapsed };
            }, cancellationToken);
            return completed;
        }
        catch (KeyNotFoundException)
        {
            throw new InvalidOperationException("Önce bugünün oyununu başlatmalısın.");
        }
    }

    public async Task AwardPreviousPeriodAsync(DateOnly period, CancellationToken cancellationToken = default)
    {
        var day = DailyTaskService.Key(period);
        var settlementPath = $"dailyGamePrizeSettlementPlans/{day}";
        var settlement = await database.GetAsync<DailyGamePrizeSettlement>(settlementPath, cancellationToken);
        if (settlement is null)
        {
            var winnersByGame = new Dictionary<string, HashSet<Guid>>(StringComparer.Ordinal);
            var attemptsByGame = new Dictionary<string, DailyGameAttempt[]>(StringComparer.Ordinal);
            foreach (var game in GameTypes)
            {
                var attempts = await database.GetAsync<Dictionary<string, DailyGameAttempt>>(
                    AttemptsPath(day, game), cancellationToken) ?? [];
                attemptsByGame[game] = attempts.Values.ToArray();
                var completed = attempts.Values
                    .Where(attempt => attempt.CompletedAt is not null && attempt.ElapsedMilliseconds is > 0)
                    .ToArray();
                if (completed.Length == 0) continue;
                var best = completed.Min(attempt => attempt.ElapsedMilliseconds);
                winnersByGame[game] = completed
                    .Where(attempt => attempt.ElapsedMilliseconds == best)
                    .Select(attempt => attempt.AccountId)
                    .ToHashSet();
            }

            var wonGamesByAccount = GameTypes
                .SelectMany(game => winnersByGame.GetValueOrDefault(game, []).Select(accountId => (game, accountId)))
                .GroupBy(item => item.accountId)
                .ToDictionary(group => group.Key, group => group.Select(item => item.game).ToArray());
            var planned = new DailyGamePrizeSettlement();
            foreach (var (game, attempts) in attemptsByGame)
            {
                var winners = winnersByGame.GetValueOrDefault(game, []);
                foreach (var attempt in attempts)
                {
                    planned.GoldAwards[$"{attempt.AccountId:N}_{game}_participation"] =
                        new(attempt.AccountId, game, 1, false);
                    if (winners.Contains(attempt.AccountId))
                        planned.GoldAwards[$"{attempt.AccountId:N}_{game}_first"] =
                            new(attempt.AccountId, game, 50, true);
                }
            }
            foreach (var (accountId, wonGames) in wonGamesByAccount)
            {
                var alreadyHasDailyCard = await roomCards.HasActiveDailyRoomCardAsync(accountId, cancellationToken);
                for (var index = 0; index < wonGames.Length; index++)
                {
                    var game = wonGames[index];
                    var permanent = alreadyHasDailyCard || wonGames.Length > 1 && index > 0;
                    var award = new DailyGamePrizeAward(accountId, game, permanent);
                    planned.Awards[$"{accountId:N}_{game}"] = award;
                }
            }

            if (await database.TryCreateAsync(settlementPath, planned, cancellationToken)) settlement = planned;
            else settlement = await database.GetAsync<DailyGamePrizeSettlement>(settlementPath, cancellationToken);
        }

        if (settlement is null)
            throw new InvalidOperationException("Günlük oyun ödül dağıtım planı kaydedilemedi.");
        if (settlement.Completed) return;

        foreach (var award in settlement.GoldAwards.Values)
        {
            var transactionId = award.FirstPlace
                ? FirstPlaceTransactionId(day, award.Game)
                : ParticipationTransactionId(day, award.Game);
            var description = award.FirstPlace
                ? $"{award.Game} günlük oyun birincilik ödülü"
                : $"{award.Game} günlük oyun katılım ödülü";
            await wallet.CreditAsync(award.AccountId, award.Amount, transactionId, description);
        }
        foreach (var award in settlement.Awards.Values)
        {
            var operationId = PrizeOperationId(day, award.Game, award.AccountId);
            await roomCards.GrantCompetitionAsync(award.AccountId, operationId, award.Permanent, cancellationToken);
        }

        await database.UpdateAsync<DailyGamePrizeSettlement>(settlementPath, current =>
        {
            current.Completed = true;
            return current;
        }, cancellationToken);
    }

    public static string AttemptsPath(string period, string game) => $"dailyGameAttempts/{period}/{game}";
    public static string ResetStatePath(string period) => $"dailyGameResets/{period}";

    public static string AttemptPath(string period, string game, Guid accountId) =>
        $"{AttemptsPath(period, game)}/{accountId:N}";

    private async Task<int> GetStreakAsync(Guid accountId, string game, DateOnly today,
        DailyGameAttempt? todayAttempt, CancellationToken cancellationToken)
    {
        var path = $"dailyGameStreaks/{accountId:N}/{game}";
        var stored = await database.GetAsync<DailyGameStreak>(path, cancellationToken);
        var currentCompleted = todayAttempt is { CompletedAt: not null, ElapsedMilliseconds: > 0 };
        var lastDay = currentCompleted ? today : today.AddDays(-1);
        var lastKey = DailyTaskService.Key(lastDay);
        var count = 0;
        for (var day = lastDay; ; day = day.AddDays(-1))
        {
            var key = DailyTaskService.Key(day);
            if (stored is { Days: > 0 } && stored.LastPeriod == key)
            {
                count += stored.Days;
                break;
            }
            var attempt = day == today ? todayAttempt :
                await database.GetAsync<DailyGameAttempt>(AttemptPath(key, game, accountId), cancellationToken);
            if (attempt is not { CompletedAt: not null, ElapsedMilliseconds: > 0 }) break;
            count++;
        }
        if (count > 0 && (stored is null || string.CompareOrdinal(stored.LastPeriod, lastKey) < 0))
        {
            var candidate = new DailyGameStreak(lastKey, count);
            if (stored is not null || !await database.TryCreateAsync(path, candidate, cancellationToken))
                await database.UpdateAsync<DailyGameStreak>(path, current =>
                    string.CompareOrdinal(current.LastPeriod, lastKey) < 0 ? candidate : current, cancellationToken);
        }
        return count;
    }

    public static Guid PrizeOperationId(string period, string game, Guid accountId)
    {
        var bytes = SHA256.HashData(Encoding.UTF8.GetBytes($"daily-game-prize:{period}:{game}:{accountId:N}"));
        return new Guid(bytes.AsSpan(0, 16));
    }

    public static string ParticipationTransactionId(string period, string game) =>
        $"daily-game-participation:{period}:{game}";

    public static string FirstPlaceTransactionId(string period, string game) =>
        $"daily-game-first-place:{period}:{game}";

    private static void EnsureGame(string game)
    {
        if (!GameTypes.Contains(game, StringComparer.Ordinal))
            throw new ArgumentException("Günlük oyun türü geçersiz.", nameof(game));
    }

    private static bool IsCorrect(DailyGamePuzzleRecord puzzle, string game, DailyGameCompletion completion)
    {
        if (game == "zip")
            return puzzle.ZipCheckpoints is { } checkpoints &&
                completion.ZipPath is { } path && IsValidZipPath(checkpoints, path);

        if (completion.SudokuSolution is not { Length: 36 } solution ||
            solution.Any(character => character is < '1' or > '9') ||
            solution != puzzle.SudokuSolution)
            return false;
        return IsValidSudokuSolution(puzzle.SudokuPuzzle!, solution);
    }

    public static bool IsValidZipPath(IReadOnlyList<int> checkpoints, IReadOnlyList<int> path)
    {
        var size = ZipBoardSize(checkpoints.Count);
        if (size == 0 || path.Count != checkpoints.Count) return false;
        if (path[0] < 0 || path[0] >= checkpoints.Count || checkpoints[path[0]] != 1) return false;
        var visited = new bool[checkpoints.Count];
        var nextCheckpoint = 1;
        for (var index = 0; index < path.Count; index++)
        {
            var cell = path[index];
            if (cell < 0 || cell >= visited.Length || visited[cell]) return false;
            visited[cell] = true;
            if (index > 0)
            {
                var previous = path[index - 1];
                var rowDistance = Math.Abs(cell / size - previous / size);
                var columnDistance = Math.Abs(cell % size - previous % size);
                if (rowDistance + columnDistance != 1) return false;
            }
            var clue = checkpoints[cell];
            if (clue != 0 && clue != nextCheckpoint++) return false;
        }
        return nextCheckpoint == checkpoints.Count(value => value > 0) + 1 &&
            checkpoints[path[^1]] == nextCheckpoint - 1;
    }

    private static int ZipBoardSize(int count) => count switch { 25 => 5, 36 => 6, 49 => 7, _ => 0 };

    public static bool IsValidSudokuSolution(string puzzle, string solution)
    {
        if (puzzle.Length != MiniSudokuSize * MiniSudokuSize ||
            solution.Length != MiniSudokuSize * MiniSudokuSize ||
            puzzle.Any(character => character is < '0' or > '6') ||
            solution.Any(character => character is < '1' or > '6') ||
            puzzle.Select((given, index) => given == '0' || given == solution[index]).Any(valid => !valid))
            return false;
        for (var group = 0; group < MiniSudokuSize; group++)
        {
            var row = Enumerable.Range(0, MiniSudokuSize).Select(column => solution[group * MiniSudokuSize + column]);
            var column = Enumerable.Range(0, MiniSudokuSize).Select(rowIndex => solution[rowIndex * MiniSudokuSize + group]);
            if (row.Distinct().Count() != MiniSudokuSize || column.Distinct().Count() != MiniSudokuSize) return false;
        }
        for (var boxRow = 0; boxRow < MiniSudokuSize; boxRow += 2)
        for (var boxColumn = 0; boxColumn < MiniSudokuSize; boxColumn += 3)
        {
            var box = from row in Enumerable.Range(0, 2)
                      from column in Enumerable.Range(0, 3)
                      select solution[(boxRow + row) * MiniSudokuSize + boxColumn + column];
            if (box.Distinct().Count() != MiniSudokuSize) return false;
        }
        return true;
    }

    private async Task<DailyGamePuzzleRecord> GetPuzzleAsync(string period, string game,
        CancellationToken cancellationToken)
    {
        if (PuzzleCache.TryGetValue((period, game), out var cached)) return cached;
        var puzzleKey = game == "sudoku" ? "mini-sudoku-v2" : game;
        var path = $"dailyGamePuzzles/{period}/{puzzleKey}";
        var puzzle = await database.GetAsync<DailyGamePuzzleRecord>(path, cancellationToken);
        if (puzzle is null)
        {
            var draft = await FreezeDraftAsync(period, game, cancellationToken);
            var generated = draft is null
                ? CreatePuzzle(period, game)
                : draft.Puzzle with { Difficulty = draft.Difficulty };
            if (await database.TryCreateAsync(path, generated, cancellationToken)) puzzle = generated;
            else puzzle = await database.GetAsync<DailyGamePuzzleRecord>(path, cancellationToken);
        }
        if (puzzle is null || puzzle.Type != game)
            throw new InvalidOperationException("Günlük bulmaca kaydı doğrulanamadı.");
        if (puzzle.Difficulty is null)
        {
            var draft = await database.GetAsync<DailyGameDraft>($"dailyGameDrafts/{period}/{game}", cancellationToken);
            var matchesDraft = draft is not null && (game == "zip"
                ? draft.Puzzle.ZipCheckpoints is { } draftCheckpoints &&
                  puzzle.ZipCheckpoints is { } puzzleCheckpoints &&
                  draftCheckpoints.SequenceEqual(puzzleCheckpoints)
                : draft.Puzzle.SudokuPuzzle == puzzle.SudokuPuzzle);
            var difficulty = draft is not null && matchesDraft
                ? draft.Difficulty
                : InferDifficulty(puzzle);
            if (difficulty is not null) puzzle = puzzle with { Difficulty = difficulty };
        }
        return PuzzleCache.GetOrAdd((period, game), puzzle);
    }

    private static string? InferDifficulty(DailyGamePuzzleRecord puzzle)
    {
        if (puzzle.Type == "zip")
            return puzzle.ZipCheckpoints?.Length switch { 25 => "easy", 36 => "medium", 49 => "hard", _ => null };
        return puzzle.SudokuPuzzle?.Count(value => value != '0') switch
        {
            24 or 28 => "easy",
            22 => "medium",
            18 => "hard",
            _ => null
        };
    }

    private static DailyGamePuzzleRecord CreatePuzzle(string period, string game)
    {
        var seedBytes = SHA256.HashData(Encoding.UTF8.GetBytes($"togetherly-daily:{period}:{game}"));
        var random = new StableRandom(BitConverter.ToUInt32(seedBytes, 0));
        var difficulty = game == "zip" ? DailyZipDifficulty(period) : DailySudokuDifficulty(period);
        return game == "zip" ? CreateZip(random, difficulty) : CreateSudoku(random, difficulty);
    }

    private static string DailyZipDifficulty(string period)
    {
        var seed = SHA256.HashData(Encoding.UTF8.GetBytes($"togetherly-daily-zip-difficulty:{period}"));
        return new StableRandom(BitConverter.ToUInt32(seed, 0)).Next(3) switch
        {
            0 => "easy",
            1 => "medium",
            _ => "hard"
        };
    }

    private static DailyGamePuzzleRecord CreateZip(StableRandom random, string difficulty)
    {
        var size = difficulty == "easy" ? 5 : difficulty == "medium" ? 6 : 7;
        var path = Enumerable.Range(0, size).SelectMany(row =>
            row % 2 == 0 ? Enumerable.Range(row * size, size) : Enumerable.Range(row * size, size).Reverse()).ToList();
        for (var attempt = 0; attempt < size * size * 12; attempt++)
        {
            if (random.Next(2) == 0) path.Reverse();
            var first = path[0];
            var candidates = Enumerable.Range(2, path.Count - 2).Where(index =>
                Math.Abs(first / size - path[index] / size) + Math.Abs(first % size - path[index] % size) == 1).ToArray();
            if (candidates.Length > 0) path.Reverse(0, candidates[random.Next(candidates.Length)]);
        }
        var clues = new int[size * size];
        var step = difficulty == "easy" ? 2 : difficulty == "medium" ? 3 : 4;
        var number = 1;
        for (var index = 0; index < path.Count - 1; index += step) clues[path[index]] = number++;
        clues[path[^1]] = number;
        return new DailyGamePuzzleRecord("zip", clues, null, null, difficulty);
    }

    private static DailyGamePuzzleRecord CreateMiniSudoku(StableRandom random)
    {
        var rowOrder = Enumerable.Range(0, MiniSudokuSize).ToArray();
        var columnOrder = Enumerable.Range(0, MiniSudokuSize).ToArray();
        var digitMap = Enumerable.Range(1, MiniSudokuSize).ToArray();
        ShuffleMiniGroups(rowOrder, 2, random);
        ShuffleMiniGroups(columnOrder, 3, random);
        for (var index = digitMap.Length - 1; index > 0; index--)
        {
            var swap = random.Next(index + 1);
            (digitMap[index], digitMap[swap]) = (digitMap[swap], digitMap[index]);
        }
        var puzzle = new char[MiniSudokuSize * MiniSudokuSize];
        var solution = new char[MiniSudokuSize * MiniSudokuSize];
        for (var row = 0; row < MiniSudokuSize; row++)
        for (var column = 0; column < MiniSudokuSize; column++)
        {
            var sourceRow = rowOrder[row];
            var sourceColumn = columnOrder[column];
            var index = row * MiniSudokuSize + column;
            var answer = (sourceRow * 3 + sourceRow / 2 + sourceColumn) % MiniSudokuSize;
            solution[index] = (char)('0' + digitMap[answer]);
            puzzle[index] = (sourceRow + sourceColumn) % 3 != 0 ? solution[index] : '0';
        }
        return new DailyGamePuzzleRecord("sudoku", null, new string(puzzle), new string(solution));
    }

    private static void ShuffleMiniGroups(int[] order, int groupSize, StableRandom random)
    {
        var groups = Enumerable.Range(0, order.Length / groupSize).ToArray();
        for (var index = groups.Length - 1; index > 0; index--)
        {
            var swap = random.Next(index + 1);
            (groups[index], groups[swap]) = (groups[swap], groups[index]);
        }

        var shuffled = new int[order.Length];
        for (var group = 0; group < groups.Length; group++)
        {
            var values = order.Skip(groups[group] * groupSize).Take(groupSize).ToArray();
            for (var index = values.Length - 1; index > 0; index--)
            {
                var swap = random.Next(index + 1);
                (values[index], values[swap]) = (values[swap], values[index]);
            }
            Array.Copy(values, 0, shuffled, group * groupSize, groupSize);
        }
        Array.Copy(shuffled, order, order.Length);
    }

    private static void ShuffleBands(int[] order, StableRandom random)
    {
        var groups = new[] { 0, 1, 2 };
        for (var index = groups.Length - 1; index > 0; index--)
        {
            var swap = random.Next(index + 1);
            (groups[index], groups[swap]) = (groups[swap], groups[index]);
        }
        var shuffled = new int[9];
        for (var group = 0; group < 3; group++)
            Array.Copy(order, groups[group] * 3, shuffled, group * 3, 3);
        Array.Copy(shuffled, order, 9);
    }

    private static void ShuffleWithinGroup(int[] order, int group, StableRandom random)
    {
        var indexes = new[] { group * 3, group * 3 + 1, group * 3 + 2 };
        for (var index = indexes.Length - 1; index > 0; index--)
        {
            var swap = random.Next(index + 1);
            (indexes[index], indexes[swap]) = (indexes[swap], indexes[index]);
        }
        var original = order.Skip(group * 3).Take(3).ToArray();
        for (var index = 0; index < 3; index++) order[group * 3 + index] = original[indexes[index] % 3];
    }

    private sealed class StableRandom(uint seed)
    {
        private uint _state = seed == 0 ? 0x9E3779B9u : seed;

        public int Next(int maximum)
        {
            _state ^= _state << 13;
            _state ^= _state >> 17;
            _state ^= _state << 5;
            return (int)(_state % (uint)maximum);
        }
    }
}

public sealed class DailyGameInvalidSolutionException(string message) : Exception(message);

public sealed class DailyGamePrizeService(
    IServiceScopeFactory scopes,
    ILogger<DailyGamePrizeService> logger) : BackgroundService
{
    public static DateOnly[] PreviousPeriods(DateOnly activePeriod) =>
        Enumerable.Range(1, 7).Select(daysAgo => activePeriod.AddDays(-daysAgo)).ToArray();

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                var period = DailyTaskRules.Period(DateTimeOffset.UtcNow);
                using var scope = scopes.CreateScope();
                var service = scope.ServiceProvider.GetRequiredService<DailyGameService>();
                foreach (var closedPeriod in PreviousPeriods(period))
                    await service.AwardPreviousPeriodAsync(closedPeriod, stoppingToken);
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested) { break; }
            catch (Exception exception) { logger.LogError(exception, "Günlük oyun ödülleri dağıtılamadı; yeniden denenecek."); }
            await Task.Delay(TimeSpan.FromMinutes(1), stoppingToken);
        }
    }
}
