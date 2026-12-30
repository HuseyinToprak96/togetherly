using System.Security.Cryptography;
using System.Globalization;

namespace WatchTogether.Api.Realtime;

public sealed partial class DailyGameService
{
    private DateTimeOffset CurrentTime => (timeProvider ?? TimeProvider.System).GetUtcNow();
    public DateTimeOffset UtcNow => CurrentTime;
    private static string DraftPath(string period, string game) => $"dailyGameDrafts/{period}/{game}";

    public static string? ReviewPeriod(DateTimeOffset now)
    {
        var local = TimeZoneInfo.ConvertTime(now, Turkey);
        return local.Hour is >= 10 and < 12 ? local.ToString("yyyyMMdd", System.Globalization.CultureInfo.InvariantCulture) : null;
    }

    public static string NextEditablePeriod(DateTimeOffset now) =>
        DailyTaskRules.Period(now).AddDays(1).ToString("yyyyMMdd", CultureInfo.InvariantCulture);

    private static void EnsureEditablePeriod(string period, DateTimeOffset now)
    {
        if (!DateOnly.TryParseExact(period, "yyyyMMdd", CultureInfo.InvariantCulture, DateTimeStyles.None, out _) ||
            string.CompareOrdinal(period, PeriodKey(now)) <= 0)
            throw new DailyGameDraftConflictException("Yayınlanmamış geçerli bir tarih seç.");
    }

    public async Task PrepareDraftsAsync(DateTimeOffset now, CancellationToken cancellationToken = default)
    {
        var period = ReviewPeriod(now);
        if (period is null) return;
        await PrepareDraftsForPeriodAsync(period, cancellationToken);
    }

    private async Task PrepareDraftsForPeriodAsync(string period, CancellationToken cancellationToken)
    {
        EnsureEditablePeriod(period, CurrentTime);
        foreach (var game in GameTypes)
        {
            var path = DraftPath(period, game);
            if (await database.GetAsync<DailyGameDraft>(path, cancellationToken) is null)
            {
                var difficulty = game == "zip" ? DailyZipDifficulty(period) : DailySudokuDifficulty(period);
                var puzzle = GenerateDraft(game, difficulty);
                EnsureEditablePeriod(period, CurrentTime);
                await database.TryCreateAsync(path, new DailyGameDraft(puzzle, difficulty, false, false, 0), cancellationToken);
            }
        }
    }

    public async Task<DailyGameReview?> GetReviewDraftsAsync(CancellationToken cancellationToken = default)
    {
        var now = CurrentTime;
        var period = ReviewPeriod(now);
        if (period is null) return null;
        await PrepareDraftsAsync(now, cancellationToken);
        if (ReviewPeriod(CurrentTime) != period) return null;
        var result = new Dictionary<string, DailyGameDraft>();
        foreach (var game in GameTypes)
            result[game] = await database.GetAsync<DailyGameDraft>(DraftPath(period, game), cancellationToken)
                ?? throw new InvalidOperationException("Günlük bulmaca taslağı bulunamadı.");
        return new DailyGameReview(period, result);
    }

    public async Task<DailyGameReview> GetScheduledDraftsAsync(string period, CancellationToken cancellationToken = default)
    {
        EnsureEditablePeriod(period, CurrentTime);
        await PrepareDraftsForPeriodAsync(period, cancellationToken);
        var result = new Dictionary<string, DailyGameDraft>();
        foreach (var game in GameTypes)
            result[game] = await database.GetAsync<DailyGameDraft>(DraftPath(period, game), cancellationToken)
                ?? throw new InvalidOperationException("Günlük bulmaca taslağı bulunamadı.");
        EnsureEditablePeriod(period, CurrentTime);
        return new DailyGameReview(period, result);
    }

    public async Task<DailyGameDraft> UpdateDraftAsync(string period, string game, int revision,
        DailyGamePuzzleRecord? puzzle, string? difficulty, bool approve, CancellationToken cancellationToken = default)
    {
        EnsureGame(game);
        EnsureEditablePeriod(period, CurrentTime);
        if (puzzle is not null) puzzle = ValidateDraft(game, puzzle);
        if (difficulty is not null)
        {
            if (difficulty is not ("easy" or "medium" or "hard"))
                throw new ArgumentException("Geçerli bir zorluk seç.");
            puzzle = GenerateDraft(game, difficulty);
        }
        if (puzzle is null && !approve) throw new ArgumentException("Bulmaca veya onay gerekli.");
        return await database.UpdateAsync<DailyGameDraft>(DraftPath(period, game), current =>
        {
            EnsureEditablePeriod(period, CurrentTime);
            if (current.Frozen)
                throw new DailyGameDraftConflictException("Düzenleme süresi sona erdi; listeyi yenile.");
            if (current.Revision != revision)
                throw new DailyGameDraftConflictException("Bulmaca başka bir yönetici tarafından değiştirildi; listeyi yenile.");
            return current with
            {
                Puzzle = (puzzle ?? current.Puzzle) with
                {
                    Difficulty = difficulty ?? (puzzle is null ? current.Difficulty : "custom")
                },
                Difficulty = difficulty ?? (puzzle is null ? current.Difficulty : "custom"),
                Approved = approve && puzzle is null, Revision = current.Revision + 1
            };
        }, cancellationToken);
    }

    private async Task<DailyGameDraft?> FreezeDraftAsync(string period, string game, CancellationToken cancellationToken)
    {
        var path = DraftPath(period, game);
        var draft = await database.GetAsync<DailyGameDraft>(path, cancellationToken);
        if (draft is null || draft.Frozen) return draft;
        return await database.UpdateAsync<DailyGameDraft>(path, current => current with { Frozen = true }, cancellationToken);
    }

    public static DailyGamePuzzleRecord ValidateDraft(string game, DailyGamePuzzleRecord input)
    {
        EnsureGame(game);
        if (game == "zip")
        {
            var clues = input.ZipCheckpoints;
            if (clues is null || ZipBoardSize(clues.Length) == 0 || clues.Any(value => value < 0 || value > clues.Length))
                throw new ArgumentException("İz Rotası için 5×5, 6×6 veya 7×7 geçerli kare gerekli.");
            var ordered = clues.Where(value => value > 0).Order().ToArray();
            if (ordered.Length < 2 || !ordered.SequenceEqual(Enumerable.Range(1, ordered.Length)) ||
                FindZipSolution(clues, [], CancellationToken.None) is null)
                throw new ArgumentException("İpuçları sıralı ve bulmaca çözülebilir olmalı.");
            return new DailyGamePuzzleRecord("zip", clues, null, null);
        }
        var puzzle = input.SudokuPuzzle;
        if (puzzle is not { Length: 36 } || puzzle.Any(value => value is < '0' or > '6'))
            throw new ArgumentException("Sayı Örgüsü için 36 adet 0–6 rakamı gerekli.");
        var (count, solution) = SolveSudoku(puzzle);
        if (count != 1) throw new ArgumentException("Sayı Örgüsü bulmacasının tek bir çözümü olmalı.");
        return new DailyGamePuzzleRecord("sudoku", null, puzzle, solution);
    }

    private static int[]? FindZipSolution(int[] clues, int[] prefix, CancellationToken cancellationToken)
    {
        var start = Array.IndexOf(clues, 1);
        if (start < 0 || prefix.Length >= clues.Length || (prefix.Length > 0 && prefix[0] != start)) return null;
        var finalClue = clues.Max();
        var size = ZipBoardSize(clues.Length);
        var neighbors = Enumerable.Range(0, clues.Length).Select(cell =>
        {
            int row = cell / size, column = cell % size;
            return new[] { row > 0 ? cell - size : -1, row < size - 1 ? cell + size : -1,
                column > 0 ? cell - 1 : -1, column < size - 1 ? cell + 1 : -1 }.Where(neighbor => neighbor >= 0).ToArray();
        }).ToArray();
        var path = new int[clues.Length];
        var remainingSearch = 1_000_000;
        bool Search(int cell, ulong visited, int next, int length)
        {
            if ((remainingSearch & 1023) == 0) cancellationToken.ThrowIfCancellationRequested();
            if (--remainingSearch < 0)
                throw new ArgumentException("Bulmaca doğrulaması çok uzun sürdü; daha fazla ipucu ekle.");
            var value = clues[cell];
            if (value != 0 && value != next) return false;
            if (value == finalClue && length != clues.Length) return false;
            if (value != 0) next++;
            visited |= 1UL << cell;
            path[length - 1] = cell;
            if (length == clues.Length) return value == finalClue && next == finalClue + 1;
            for (var remaining = 0; remaining < clues.Length; remaining++)
            {
                if ((visited & (1UL << remaining)) != 0) continue;
                var degree = 0;
                foreach (var neighbor in neighbors[remaining])
                    if (neighbor == cell || (visited & (1UL << neighbor)) == 0) degree++;
                if (degree < (clues[remaining] == finalClue ? 1 : 2)) return false;
            }
            foreach (var candidate in neighbors[cell])
                if ((visited & (1UL << candidate)) == 0 &&
                    Search(candidate, visited, next, length + 1)) return true;
            return false;
        }
        ulong visited = 0;
        var nextClue = 1;
        for (var index = 0; index < prefix.Length; index++)
        {
            var cell = prefix[index];
            if (cell < 0 || cell >= clues.Length || (visited & (1UL << cell)) != 0 ||
                (index > 0 && !neighbors[prefix[index - 1]].Contains(cell))) return null;
            if (index == prefix.Length - 1)
                return Search(cell, visited, nextClue, prefix.Length) ? path : null;
            if (clues[cell] != 0 && (clues[cell] == finalClue || clues[cell] != nextClue++)) return null;
            path[index] = cell;
            visited |= 1UL << cell;
        }
        return Search(start, 0, 1, 1) ? path : null;
    }

    private static (int Count, string? Solution) SolveSudoku(string puzzle)
    {
        var cells = puzzle.ToCharArray();
        int count = 0;
        string? solution = null;
        bool Allowed(int index, char digit)
        {
            var row = index / 6;
            var column = index % 6;
            for (var i = 0; i < 6; i++)
                if (cells[row * 6 + i] == digit || cells[i * 6 + column] == digit ||
                    cells[(row / 2 * 2 + i / 3) * 6 + column / 3 * 3 + i % 3] == digit) return false;
            return true;
        }
        for (var index = 0; index < cells.Length; index++)
        {
            if (cells[index] == '0') continue;
            var digit = cells[index];
            cells[index] = '0';
            var valid = Allowed(index, digit);
            cells[index] = digit;
            if (!valid) return (0, null);
        }
        void Search()
        {
            if (count >= 2) return;
            var best = -1;
            string options = "";
            for (var index = 0; index < cells.Length; index++)
            {
                if (cells[index] != '0') continue;
                var candidates = new string("123456".Where(digit => Allowed(index, digit)).ToArray());
                if (candidates.Length == 0) return;
                if (best < 0 || candidates.Length < options.Length) { best = index; options = candidates; }
            }
            if (best < 0) { count++; solution = new string(cells); return; }
            foreach (var digit in options)
            {
                cells[best] = digit;
                Search();
                cells[best] = '0';
                if (count >= 2) return;
            }
        }
        Search();
        return (count, solution);
    }

    public static DailyGamePuzzleRecord GenerateDraft(string game, string difficulty)
    {
        EnsureGame(game);
        if (difficulty is not ("easy" or "medium" or "hard")) throw new ArgumentException("Geçerli bir zorluk seç.");
        var random = new StableRandom(BitConverter.ToUInt32(RandomNumberGenerator.GetBytes(4)));
        if (game == "zip")
            return CreateZip(random, difficulty);
        return CreateSudoku(random, difficulty);
    }

    private static string DailySudokuDifficulty(string period)
    {
        var seed = SHA256.HashData(System.Text.Encoding.UTF8.GetBytes($"togetherly-daily-sudoku-difficulty:{period}"));
        return new StableRandom(BitConverter.ToUInt32(seed, 0)).Next(3) switch
        {
            0 => "easy",
            1 => "medium",
            _ => "hard"
        };
    }

    private static DailyGamePuzzleRecord CreateSudoku(StableRandom random, string difficulty)
    {
        var emptyTarget = difficulty switch { "easy" => 10, "medium" => 14, _ => 18 };
        for (var attempt = 0; attempt < 100; attempt++)
        {
            var solution = CreateMiniSudoku(random).SudokuSolution!;
            var cells = solution.ToCharArray();
            var rowCounts = Enumerable.Repeat(6, 6).ToArray();
            var columnCounts = Enumerable.Repeat(6, 6).ToArray();
            var boxCounts = Enumerable.Repeat(6, 6).ToArray();
            var order = Enumerable.Range(0, 36).ToArray();
            for (var index = order.Length - 1; index > 0; index--)
            {
                var swap = random.Next(index + 1);
                (order[index], order[swap]) = (order[swap], order[index]);
            }
            var emptyCount = 0;
            foreach (var index in order)
            {
                var row = index / 6;
                var column = index % 6;
                var box = row / 2 * 2 + column / 3;
                if (rowCounts[row] <= 2 || columnCounts[column] <= 2 || boxCounts[box] <= 2) continue;
                cells[index] = '0';
                if (!CanSolveSudokuWithSingles(cells))
                {
                    cells[index] = solution[index];
                    continue;
                }
                rowCounts[row]--;
                columnCounts[column]--;
                boxCounts[box]--;
                if (++emptyCount == emptyTarget)
                    return new DailyGamePuzzleRecord("sudoku", null, new string(cells), solution, difficulty);
            }
        }
        throw new InvalidOperationException("Seçilen zorlukta bulmaca üretilemedi; tekrar dene.");
    }

    private static bool CanSolveSudokuWithSingles(char[] puzzle)
    {
        var cells = (char[])puzzle.Clone();
        while (true)
        {
            var emptyCount = 0;
            var progress = false;
            for (var cell = 0; cell < cells.Length; cell++)
            {
                if (cells[cell] != '0') continue;
                emptyCount++;
                var row = cell / 6;
                var column = cell % 6;
                var candidates = 0b1111110;
                for (var i = 0; i < 6; i++)
                {
                    candidates &= ~(1 << (cells[row * 6 + i] - '0'));
                    candidates &= ~(1 << (cells[i * 6 + column] - '0'));
                    candidates &= ~(1 << (cells[(row / 2 * 2 + i / 3) * 6 + column / 3 * 3 + i % 3] - '0'));
                }
                if (candidates == 0) return false;
                if ((candidates & (candidates - 1)) != 0) continue;
                for (var digit = 1; digit <= 6; digit++)
                    if (candidates == 1 << digit) cells[cell] = (char)('0' + digit);
                progress = true;
            }
            if (emptyCount == 0) return true;
            if (!progress) return false;
        }
    }
}

public sealed class DailyGameDraftConflictException(string message) : Exception(message);
public sealed record DailyGameReview(string Period, Dictionary<string, DailyGameDraft> Games);

public sealed class DailyGameDraftScheduler(IServiceScopeFactory scopes, ILogger<DailyGameDraftScheduler> logger) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                using var scope = scopes.CreateScope();
                await scope.ServiceProvider.GetRequiredService<DailyGameService>().PrepareDraftsAsync(DateTimeOffset.UtcNow, stoppingToken);
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested) { break; }
            catch (Exception exception) { logger.LogError(exception, "Günlük oyun taslakları hazırlanamadı; yeniden denenecek."); }
            await Task.Delay(TimeSpan.FromMinutes(1), stoppingToken);
        }
    }
}
