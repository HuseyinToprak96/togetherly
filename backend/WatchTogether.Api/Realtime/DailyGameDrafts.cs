using System.Security.Cryptography;

namespace WatchTogether.Api.Realtime;

public sealed partial class DailyGameService
{
    private DateTimeOffset CurrentTime => (timeProvider ?? TimeProvider.System).GetUtcNow();
    private static string DraftPath(string period, string game) => $"dailyGameDrafts/{period}/{game}";

    public static string? ReviewPeriod(DateTimeOffset now)
    {
        var local = TimeZoneInfo.ConvertTime(now, Turkey);
        return local.Hour is >= 10 and < 12 ? local.ToString("yyyyMMdd", System.Globalization.CultureInfo.InvariantCulture) : null;
    }

    public async Task PrepareDraftsAsync(DateTimeOffset now, CancellationToken cancellationToken = default)
    {
        var period = ReviewPeriod(now);
        if (period is null) return;
        foreach (var game in GameTypes)
        {
            var path = DraftPath(period, game);
            if (await database.GetAsync<DailyGameDraft>(path, cancellationToken) is null)
            {
                var puzzle = GenerateDraft(game, "medium");
                if (ReviewPeriod(CurrentTime) != period) return;
                await database.TryCreateAsync(path, new DailyGameDraft(puzzle, "medium", false, false, 0), cancellationToken);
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

    public async Task<DailyGameDraft> UpdateDraftAsync(string period, string game, int revision,
        DailyGamePuzzleRecord? puzzle, string? difficulty, bool approve, CancellationToken cancellationToken = default)
    {
        EnsureGame(game);
        if (ReviewPeriod(CurrentTime) != period)
            throw new DailyGameDraftConflictException("Düzenleme süresi sona erdi; listeyi yenile.");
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
            if (ReviewPeriod(CurrentTime) != period || current.Frozen)
                throw new DailyGameDraftConflictException("Düzenleme süresi sona erdi; listeyi yenile.");
            if (current.Revision != revision)
                throw new DailyGameDraftConflictException("Bulmaca başka bir yönetici tarafından değiştirildi; listeyi yenile.");
            return current with
            {
                Puzzle = puzzle ?? current.Puzzle, Difficulty = difficulty ?? (puzzle is null ? current.Difficulty : "custom"),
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
            if (clues is null || clues.Length != 25 || clues.Any(value => value < 0 || value > 25))
                throw new ArgumentException("İz Rotası için 25 geçerli kare gerekli.");
            var ordered = clues.Where(value => value > 0).Order().ToArray();
            if (ordered.Length < 2 || !ordered.SequenceEqual(Enumerable.Range(1, ordered.Length)) || !HasZipSolution(clues))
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

    private static bool HasZipSolution(int[] clues)
    {
        var start = Array.IndexOf(clues, 1);
        if (start < 0) return false;
        var finalClue = clues.Max();
        bool Search(int cell, uint visited, int next, int length)
        {
            var value = clues[cell];
            if (value != 0 && value != next) return false;
            if (value == finalClue && length != 25) return false;
            if (value != 0) next++;
            visited |= 1u << cell;
            if (length == 25) return value == finalClue && next == finalClue + 1;
            int row = cell / 5, column = cell % 5;
            foreach (var candidate in new[] { row > 0 ? cell - 5 : -1, row < 4 ? cell + 5 : -1,
                         column > 0 ? cell - 1 : -1, column < 4 ? cell + 1 : -1 })
                if (candidate >= 0 && (visited & (1u << candidate)) == 0 &&
                    Search(candidate, visited, next, length + 1)) return true;
            return false;
        }
        return Search(start, 0, 1, 1);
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
        {
            var path = new List<int> { 0 };
            var visited = new bool[25];
            visited[0] = true;
            if (!FindZipPath(0, visited, path, random)) throw new InvalidOperationException("Bulmaca üretilemedi.");
            var clues = new int[25];
            var step = difficulty == "easy" ? 2 : difficulty == "medium" ? 4 : 6;
            var number = 1;
            for (var index = 0; index < 24; index += step) clues[path[index]] = number++;
            clues[path[^1]] = number;
            return new DailyGamePuzzleRecord("zip", clues, null, null);
        }
        var hidden = difficulty == "easy" ? 8 : difficulty == "medium" ? 14 : 18;
        for (var attempt = 0; attempt < 30; attempt++)
        {
            var solution = CreateMiniSudoku(random).SudokuSolution!;
            var cells = solution.ToCharArray();
            var order = Enumerable.Range(0, 36).ToArray();
            for (var index = order.Length - 1; index > 0; index--)
            {
                var swap = random.Next(index + 1);
                (order[index], order[swap]) = (order[swap], order[index]);
            }
            var removed = 0;
            foreach (var index in order)
            {
                var value = cells[index];
                cells[index] = '0';
                if (SolveSudoku(new string(cells)).Count == 1) removed++;
                else cells[index] = value;
                if (removed == hidden) return new DailyGamePuzzleRecord("sudoku", null, new string(cells), solution);
            }
        }
        throw new InvalidOperationException("Seçilen zorlukta bulmaca üretilemedi; tekrar dene.");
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
