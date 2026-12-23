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
    DailyGameLeader[] Leaders);
public sealed record DailyGamesOverview(string Period, long ResetAt, DailyGameView[] Games);
public sealed record DailyGameCompletion(int[]? ZipPath = null, string? SudokuSolution = null);
public sealed record DailyGamePuzzleRecord(string Type, int[]? ZipCheckpoints, string? SudokuPuzzle, string? SudokuSolution);
public sealed record DailyGamePrizeAward(Guid AccountId, string Game, bool Permanent);
public sealed class DailyGamePrizeSettlement
{
    public Dictionary<string, DailyGamePrizeAward> Awards { get; set; } = new();
    public bool Completed { get; set; }
}

public sealed class DailyGameService(FirebaseRealtimeDatabase database, RoomCardService roomCards)
{
    private const int BoardSize = 5;
    private const long DayMilliseconds = 86_400_000;
    private static readonly string[] GameTypes = ["zip", "sudoku"];
    private static readonly string BaseSudoku =
        "530070000600195000098000060800060003400803001700020006060000280000419005000080079";
    private static readonly string BaseSudokuSolution =
        "534678912672195348198342567859761423426853791713924856961537284287419635345286179";
    private static readonly ConcurrentDictionary<(string Period, string Game), DailyGamePuzzleRecord> PuzzleCache = new();
    private static readonly TimeZoneInfo Turkey = TimeZoneInfo.FindSystemTimeZoneById(
        OperatingSystem.IsWindows() ? "Turkey Standard Time" : "Europe/Istanbul");

    public static string PeriodKey(DateTimeOffset now) =>
        DailyTaskRules.PeriodKey(now);

    public async Task<DailyGamesOverview> GetOverviewAsync(Guid? accountId, DateTimeOffset now,
        CancellationToken cancellationToken = default)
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
            var leaders = userAttempt?.ElapsedMilliseconds is null
                ? []
                : completed.Take(10).Select(attempt => new DailyGameLeader(
                    attempt.DisplayName, attempt.ElapsedMilliseconds!.Value,
                    completed.Count(other => other.ElapsedMilliseconds < attempt.ElapsedMilliseconds) + 1)).ToArray();
            var puzzle = await GetPuzzleAsync(period, type, cancellationToken);
            games.Add(new DailyGameView(type, puzzle.ZipCheckpoints, puzzle.SudokuPuzzle,
                userAttempt?.StartedAt, userAttempt?.ElapsedMilliseconds, userRank, leaders));
        }
        return new DailyGamesOverview(period, resetAt, games.ToArray());
    }

    public async Task<DailyGameAttempt> StartAsync(Guid accountId, string displayName, string game,
        DateTimeOffset now, CancellationToken cancellationToken = default)
    {
        EnsureGame(game);
        var period = PeriodKey(now);
        var path = AttemptPath(period, game, accountId);
        var attempt = new DailyGameAttempt(accountId, displayName,
            now.ToUnixTimeMilliseconds());
        if (await database.TryCreateAsync(path, attempt, cancellationToken))
            return attempt;
        var existing = await database.GetAsync<DailyGameAttempt>(path, cancellationToken)
            ?? throw new InvalidOperationException("Günlük oyun denemesi bulunamadı.");
        if (existing.AccountId != accountId)
            throw new InvalidOperationException("Günlük oyun denemesi doğrulanamadı.");
        return existing;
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
            return await database.UpdateAsync<DailyGameAttempt>(path, attempt =>
            {
                if (attempt.AccountId != accountId)
                    throw new InvalidOperationException("Günlük oyun denemesi doğrulanamadı.");
                if (attempt.CompletedAt is not null) return attempt;
                var elapsed = Math.Max(1, now.ToUnixTimeMilliseconds() - attempt.StartedAt);
                return attempt with { CompletedAt = now.ToUnixTimeMilliseconds(), ElapsedMilliseconds = elapsed };
            }, cancellationToken);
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
            foreach (var game in GameTypes)
            {
                var attempts = await database.GetAsync<Dictionary<string, DailyGameAttempt>>(
                    AttemptsPath(day, game), cancellationToken) ?? [];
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

        if (completion.SudokuSolution is not { Length: 81 } solution ||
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
        if (puzzle.Length != 81 || solution.Length != 81 ||
            solution.Any(character => character is < '1' or > '9') ||
            puzzle.Select((given, index) => given == '0' || given == solution[index]).Any(valid => !valid))
            return false;
        for (var group = 0; group < 9; group++)
        {
            var row = Enumerable.Range(0, 9).Select(column => solution[group * 9 + column]);
            var column = Enumerable.Range(0, 9).Select(rowIndex => solution[rowIndex * 9 + group]);
            if (row.Distinct().Count() != 9 || column.Distinct().Count() != 9) return false;
        }
        for (var boxRow = 0; boxRow < 3; boxRow++)
        for (var boxColumn = 0; boxColumn < 3; boxColumn++)
        {
            var box = from row in Enumerable.Range(0, 3)
                      from column in Enumerable.Range(0, 3)
                      select solution[(boxRow * 3 + row) * 9 + boxColumn * 3 + column];
            if (box.Distinct().Count() != 9) return false;
        }
        return true;
    }

    private async Task<DailyGamePuzzleRecord> GetPuzzleAsync(string period, string game,
        CancellationToken cancellationToken)
    {
        if (PuzzleCache.TryGetValue((period, game), out var cached)) return cached;
        var path = $"dailyGamePuzzles/{period}/{game}";
        var puzzle = await database.GetAsync<DailyGamePuzzleRecord>(path, cancellationToken);
        if (puzzle is null)
        {
            var generated = CreatePuzzle(period, game);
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
        return game == "zip" ? CreateZip(random) : CreateSudoku(random);
    }

    private static DailyGamePuzzleRecord CreateZip(StableRandom random)
    {
        var path = new List<int>(BoardSize * BoardSize) { 0 };
        var visited = new bool[BoardSize * BoardSize];
        visited[0] = true;
        if (!FindZipPath(0, visited, path, random))
            throw new InvalidOperationException("Günlük Zip bulmacası üretilemedi.");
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

    private static DailyGamePuzzleRecord CreateSudoku(StableRandom random)
    {
        var rowOrder = Enumerable.Range(0, 9).ToArray();
        var columnOrder = Enumerable.Range(0, 9).ToArray();
        var digitMap = Enumerable.Range(1, 9).ToArray();
        ShuffleBands(rowOrder, random);
        ShuffleBands(columnOrder, random);
        foreach (var band in new[] { 0, 1, 2 })
        {
            ShuffleWithinGroup(rowOrder, band, random);
            ShuffleWithinGroup(columnOrder, band, random);
        }
        for (var index = digitMap.Length - 1; index > 0; index--)
        {
            var swap = random.Next(index + 1);
            (digitMap[index], digitMap[swap]) = (digitMap[swap], digitMap[index]);
        }
        var transpose = random.Next(2) == 1;
        var puzzle = new char[81];
        var solution = new char[81];
        for (var row = 0; row < 9; row++)
        for (var column = 0; column < 9; column++)
        {
            var sourceRow = transpose ? columnOrder[column] : rowOrder[row];
            var sourceColumn = transpose ? rowOrder[row] : columnOrder[column];
            var index = row * 9 + column;
            var given = BaseSudoku[sourceRow * 9 + sourceColumn];
            var answer = BaseSudokuSolution[sourceRow * 9 + sourceColumn] - '0';
            puzzle[index] = given == '0' ? '0' : (char)('0' + digitMap[given - '1']);
            solution[index] = (char)('0' + digitMap[answer - 1]);
        }
        return new DailyGamePuzzleRecord("sudoku", null, new string(puzzle), new string(solution));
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
