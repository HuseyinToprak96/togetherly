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
    long? ElapsedMilliseconds = null);

public sealed record DailyGameLeader(string DisplayName, long ElapsedMilliseconds, int Rank);
public sealed record DailyGameView(
    string Type,
    int[]? ZipCheckpoints,
    string? SudokuPuzzle,
    long? StartedAt,
    long? ElapsedMilliseconds,
    int? Rank,
    DailyGameLeader[] Leaders,
    bool HasMoreLeaders);
public sealed record DailyGamesOverview(string Period, long ResetAt, DailyGameView[] Games, bool CanReplay = false);
public sealed record DailyGameCompletion(int[]? ZipPath = null, string? SudokuSolution = null);
public sealed record DailyGamePuzzleRecord(string Type, int[]? ZipCheckpoints, string? SudokuPuzzle, string? SudokuSolution);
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
    private const int BoardSize = 5;
    private const int MiniSudokuSize = 6;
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
            games.Add(new DailyGameView(type, puzzle.ZipCheckpoints, puzzle.SudokuPuzzle,
                userAttempt?.StartedAt, userAttempt?.ElapsedMilliseconds, userRank, leaders.ToArray(),
                userAttempt?.ElapsedMilliseconds is not null && completed.Length > leaders.Count));
        }
        return new DailyGamesOverview(period, resetAt, games.ToArray(), canReplay);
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
                var elapsed = Math.Max(1, now.ToUnixTimeMilliseconds() - attempt.StartedAt);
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

    public static string AttemptPath(string period, string game, Guid accountId) =>
        $"{AttemptsPath(period, game)}/{accountId:N}";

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
        if (checkpoints.Count != BoardSize * BoardSize || path.Count != BoardSize * BoardSize) return false;
        if (path[0] < 0 || path[0] >= checkpoints.Count || checkpoints[path[0]] != 1) return false;
        var visited = new bool[BoardSize * BoardSize];
        var nextCheckpoint = 1;
        for (var index = 0; index < path.Count; index++)
        {
            var cell = path[index];
            if (cell < 0 || cell >= visited.Length || visited[cell]) return false;
            visited[cell] = true;
            if (index > 0)
            {
                var previous = path[index - 1];
                var rowDistance = Math.Abs(cell / BoardSize - previous / BoardSize);
                var columnDistance = Math.Abs(cell % BoardSize - previous % BoardSize);
                if (rowDistance + columnDistance != 1) return false;
            }
            var clue = checkpoints[cell];
            if (clue != 0 && clue != nextCheckpoint++) return false;
        }
        return nextCheckpoint == checkpoints.Count(value => value > 0) + 1;
    }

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
            var generated = draft?.Puzzle ?? CreatePuzzle(period, game);
            if (await database.TryCreateAsync(path, generated, cancellationToken)) puzzle = generated;
            else puzzle = await database.GetAsync<DailyGamePuzzleRecord>(path, cancellationToken);
        }
        if (puzzle is null || puzzle.Type != game)
            throw new InvalidOperationException("Günlük bulmaca kaydı doğrulanamadı.");
        return PuzzleCache.GetOrAdd((period, game), puzzle);
    }

    private static DailyGamePuzzleRecord CreatePuzzle(string period, string game)
    {
        var seedBytes = SHA256.HashData(Encoding.UTF8.GetBytes($"togetherly-daily:{period}:{game}"));
        var random = new StableRandom(BitConverter.ToUInt32(seedBytes, 0));
        return game == "zip" ? CreateZip(random) : CreateMiniSudoku(random);
    }

    private static DailyGamePuzzleRecord CreateZip(StableRandom random)
    {
        var path = new List<int>(BoardSize * BoardSize) { 0 };
        var visited = new bool[BoardSize * BoardSize];
        visited[0] = true;
        if (!FindZipPath(0, visited, path, random))
            throw new InvalidOperationException("Günlük İz Rotası bulmacası üretilemedi.");
        var checkpoints = new int[BoardSize * BoardSize];
        for (var index = 0; index < path.Count; index += 4)
            checkpoints[path[index]] = index / 4 + 1;
        checkpoints[path[^1]] = (path.Count - 1) / 4 + 1;
        return new DailyGamePuzzleRecord("zip", checkpoints, null, null);
    }

    private static bool FindZipPath(int cell, bool[] visited, List<int> path, StableRandom random)
    {
        if (path.Count == visited.Length) return true;
        var row = cell / BoardSize;
        var column = cell % BoardSize;
        Span<int> neighbors = stackalloc int[4];
        var count = 0;
        if (row > 0) neighbors[count++] = cell - BoardSize;
        if (row < BoardSize - 1) neighbors[count++] = cell + BoardSize;
        if (column > 0) neighbors[count++] = cell - 1;
        if (column < BoardSize - 1) neighbors[count++] = cell + 1;
        for (var index = count - 1; index > 0; index--)
        {
            var swap = random.Next(index + 1);
            (neighbors[index], neighbors[swap]) = (neighbors[swap], neighbors[index]);
        }
        for (var index = 0; index < count; index++)
        {
            var next = neighbors[index];
            if (visited[next]) continue;
            visited[next] = true;
            path.Add(next);
            if (FindZipPath(next, visited, path, random)) return true;
            path.RemoveAt(path.Count - 1);
            visited[next] = false;
        }
        return false;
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
