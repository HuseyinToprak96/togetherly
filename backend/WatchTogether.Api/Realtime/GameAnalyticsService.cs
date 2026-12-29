using System.Globalization;
using System.Runtime.CompilerServices;
using System.Text;
using System.Collections.Concurrent;
using WatchTogether.Infrastructure.Persistence;

namespace WatchTogether.Api.Realtime;

public sealed record GameAnalyticsParticipant(Guid AccountId, string DisplayName, Guid RoomId, int? Team);
public sealed record GameAnalyticsMatch(
    string Id, long StartedAt, string Game, string MatchType, Guid RoomId, string RoomName, bool IsPublic,
    GameAnalyticsParticipant[] Players, long? EndedAt = null, string? Result = null, string? EndReason = null,
    Guid? WinnerAccountId = null);
public sealed record GameAnalyticsGameMetric(string Game, int Matches, int UniquePlayers);
public sealed record GameAnalyticsPlayerMetric(Guid AccountId, string DisplayName, int Matches);
public sealed record PairGamePlayerResult(
    Guid MatchId, string Game, Guid AccountId, Guid OpponentAccountId, Guid WinnerAccountId, long EndedAt);
public sealed record PairGamePlayerStats(int Played, int Wins, int Losses, double WinPercentage);
public sealed record GameAnalyticsSummary(
    int TotalMatches, int UniquePlayers, GameAnalyticsGameMetric[] Games, GameAnalyticsPlayerMetric[] MostActivePlayers,
    Dictionary<string, int> MatchTypes);
public sealed record GameAnalyticsPage(
    GameAnalyticsSummary Summary, GameAnalyticsMatch[] Matches, string? NextCursor);

public sealed class GameAnalyticsService(FirebaseRealtimeDatabase database, ILogger<GameAnalyticsService> logger)
{
    private const int RetentionDays = 90;
    private const int PageSize = 50;
    private readonly ConcurrentDictionary<Guid, (string Day, string Key)> _activeMatches = new();
    private static readonly string[] KnownGames =
        ["backgammon", "memory-match", "okey101", "taboo", "pisti", "batak", "draw-guess", "team-quiz", "team-ludo", "word-chain", "element-parkour"];
    private static readonly string[] PairGames = ["backgammon", "memory-match"];
    private static readonly string[] KnownMatchTypes = ["oda", "oyuncu-eşleşmesi", "takım-eşleşmesi"];

    public async Task RecordStartedAsync(Guid matchId, string game, string matchType, Guid roomId, string roomName,
        bool isPublic, GameAnalyticsParticipant[] players)
    {
        if (matchId == Guid.Empty || !KnownGames.Contains(game, StringComparer.Ordinal) ||
            !KnownMatchTypes.Contains(matchType, StringComparer.Ordinal) || roomId == Guid.Empty ||
            players.Length is < 2 or > 4 || players.Any(player => player.AccountId == Guid.Empty) ||
            players.Select(player => player.AccountId).Distinct().Count() != players.Length)
        {
            logger.LogWarning("Skipping invalid game analytics record for {Game} {MatchType}", game, matchType);
            return;
        }

        var now = DateTimeOffset.UtcNow;
        var key = $"{now.ToUnixTimeMilliseconds():D13}-{matchId:N}";
        var day = now.ToString("yyyyMMdd", CultureInfo.InvariantCulture);
        var entry = new GameAnalyticsMatch(key, now.ToUnixTimeMilliseconds(), game, matchType, roomId,
            Trim(roomName, 100) ?? "Oda", isPublic, players.Select(player => player with
            {
                DisplayName = Trim(player.DisplayName, 100) ?? "Oyuncu"
            }).ToArray());
        try
        {
            using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(5));
            await database.PatchRootAsync(new Dictionary<string, object?>
            {
                [$"gameAnalytics/{day}/matches/{key}"] = entry
            }, timeout.Token);
            _activeMatches[matchId] = (day, key);
        }
        catch (Exception exception)
        {
            logger.LogError(exception, "Game analytics write failed for {Game} {MatchType}", game, matchType);
        }
    }

    public async Task CompleteAsync(Guid matchId, string? result, string endReason, Guid? winnerAccountId = null)
    {
        if (matchId == Guid.Empty || endReason is not ("completed" or "abandoned")) return;
        if (!_activeMatches.TryGetValue(matchId, out var location)) return;
        try
        {
            using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(5));
            await database.PatchRootAsync(new Dictionary<string, object?>
            {
                [$"gameAnalytics/{location.Day}/matches/{location.Key}/endedAt"] =
                    DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(),
                [$"gameAnalytics/{location.Day}/matches/{location.Key}/result"] = result,
                [$"gameAnalytics/{location.Day}/matches/{location.Key}/endReason"] = endReason,
                [$"gameAnalytics/{location.Day}/matches/{location.Key}/winnerAccountId"] = winnerAccountId
            }, timeout.Token);
            _activeMatches.TryRemove(matchId, out _);
        }
        catch (Exception exception)
        {
            logger.LogError(exception, "Game analytics completion write failed for {MatchId}", matchId);
        }
    }

    public async Task RecordPairGameResultAsync(
        Guid matchId, string game, Guid firstPlayer, Guid secondPlayer, Guid winnerAccountId)
    {
        if (matchId == Guid.Empty || !PairGames.Contains(game, StringComparer.Ordinal) ||
            firstPlayer == Guid.Empty || secondPlayer == Guid.Empty || firstPlayer == secondPlayer ||
            winnerAccountId != firstPlayer && winnerAccountId != secondPlayer)
            throw new ArgumentException("Eşleşmeli oyun sonucu geçersiz.");

        var endedAt = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        try
        {
            using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(5));
            await database.PatchRootAsync(new Dictionary<string, object?>
            {
                [$"pairGameStats/{game}/{firstPlayer:N}/{matchId:N}"] =
                    new PairGamePlayerResult(matchId, game, firstPlayer, secondPlayer, winnerAccountId, endedAt),
                [$"pairGameStats/{game}/{secondPlayer:N}/{matchId:N}"] =
                    new PairGamePlayerResult(matchId, game, secondPlayer, firstPlayer, winnerAccountId, endedAt)
            }, timeout.Token);
        }
        catch (Exception exception)
        {
            logger.LogError(exception, "Pair game result write failed for {Game} {MatchId}", game, matchId);
        }
    }

    public async Task<PairGamePlayerStats> GetPairGameStatsAsync(
        string game, Guid playerId, CancellationToken cancellationToken)
    {
        if (!PairGames.Contains(game, StringComparer.Ordinal) || playerId == Guid.Empty)
            throw new ArgumentException("Oyun veya oyuncu geçersiz.");
        var results = await database.GetAsync<Dictionary<string, PairGamePlayerResult>>(
            $"pairGameStats/{game}/{playerId:N}", cancellationToken);
        var matches = results?.Values.Where(result => result.Game == game && result.AccountId == playerId &&
            result.WinnerAccountId != Guid.Empty).ToArray() ?? [];
        var wins = matches.Count(result => result.WinnerAccountId == playerId);
        var played = matches.Length;
        var losses = played - wins;
        return new PairGamePlayerStats(played, wins, losses,
            played == 0 ? 0 : Math.Round(wins * 100d / played, 1));
    }

    public async Task<GameAnalyticsPage> QueryAsync(DateOnly from, DateOnly to, string? game, string? matchType,
        Guid? playerId, string? cursor, CancellationToken cancellationToken, IReadOnlySet<Guid>? excludedAccounts = null)
    {
        ValidateRange(from, to);
        if (game is not null && !KnownGames.Contains(game, StringComparer.Ordinal))
            throw new ArgumentException("Geçersiz oyun filtresi.");
        if (matchType is not null && !KnownMatchTypes.Contains(matchType, StringComparer.Ordinal))
            throw new ArgumentException("Geçersiz eşleşme filtresi.");

        var after = DecodeCursor(cursor);
        if (after is not null && (after.Value.Day < from || after.Value.Day > to))
            throw new ArgumentException("Geçersiz sayfa anahtarı.");

        var summary = new SummaryAccumulator();
        var matching = new List<GameAnalyticsMatch>(PageSize + 1);
        await foreach (var record in ReadRangeAsync(from, to, cancellationToken))
        {
            var recordDay = DateOnly.FromDateTime(DateTimeOffset.FromUnixTimeMilliseconds(record.StartedAt).UtcDateTime);
            if (excludedAccounts is not null && record.Players.Any(player => excludedAccounts.Contains(player.AccountId)) ||
                game is not null && record.Game != game ||
                matchType is not null && record.MatchType != matchType ||
                playerId is not null && !record.Players.Any(player => player.AccountId == playerId))
                continue;
            summary.Add(record);
            if (after is not null && !(recordDay < after.Value.Day ||
                    recordDay == after.Value.Day && string.CompareOrdinal(record.Id, after.Value.Key) < 0))
                continue;
            if (matching.Count <= PageSize) matching.Add(record);
        }
        var page = matching.Take(PageSize).ToArray();
        var next = matching.Count > PageSize && page.Length > 0
            ? EncodeCursor(DateOnly.FromDateTime(DateTimeOffset.FromUnixTimeMilliseconds(page[^1].StartedAt).UtcDateTime), page[^1].Id)
            : null;
        return new GameAnalyticsPage(summary.Build(), page, next);
    }

    public async Task<GameAnalyticsSummary> GetSummaryAsync(DateOnly from, DateOnly to, CancellationToken cancellationToken)
    {
        ValidateRange(from, to);
        var summary = new SummaryAccumulator();
        await foreach (var record in ReadRangeAsync(from, to, cancellationToken))
            summary.Add(record);
        return summary.Build();
    }

    public async Task DeleteExpiredAsync(CancellationToken cancellationToken)
    {
        var cutoff = DateOnly.FromDateTime(DateTime.UtcNow).AddDays(-(RetentionDays - 1));
        foreach (var key in await database.GetChildKeysAsync("gameAnalytics", cancellationToken))
            if (DateOnly.TryParseExact(key, "yyyyMMdd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var date) &&
                date < cutoff)
                await database.DeleteAsync($"gameAnalytics/{key}", cancellationToken);
    }

    private async IAsyncEnumerable<GameAnalyticsMatch> ReadRangeAsync(DateOnly from, DateOnly to,
        [EnumeratorCancellation] CancellationToken cancellationToken)
    {
        for (var day = to; day >= from; day = day.AddDays(-1))
        {
            string? before = null;
            while (true)
            {
                var dayKey = day.ToString("yyyyMMdd", CultureInfo.InvariantCulture);
                var rows = await database.GetLastByKeyAsync<GameAnalyticsMatch>(
                    $"gameAnalytics/{dayKey}/matches", 501, before, cancellationToken);
                var ordered = rows.OrderByDescending(row => row.Key, StringComparer.Ordinal).ToArray();
                if (ordered.Length == 0) break;
                foreach (var row in ordered)
                    if (row.Key != before)
                        yield return row.Value;
                if (ordered.Length < 501) break;
                before = ordered[^1].Key;
            }
        }
    }

    private sealed class SummaryAccumulator
    {
        private readonly HashSet<Guid> _uniquePlayers = [];
        private readonly Dictionary<string, (int Matches, HashSet<Guid> Players)> _games = new(StringComparer.Ordinal);
        private readonly Dictionary<Guid, (string Name, int Matches)> _players = [];
        private readonly Dictionary<string, int> _matchTypes = new(StringComparer.Ordinal);
        private int _totalMatches;

        public void Add(GameAnalyticsMatch record)
        {
            _totalMatches++;
            if (!_games.TryGetValue(record.Game, out var game))
                game = (0, []);
            game.Matches++;
            foreach (var player in record.Players)
            {
                _uniquePlayers.Add(player.AccountId);
                game.Players.Add(player.AccountId);
                if (_players.TryGetValue(player.AccountId, out var existing))
                    _players[player.AccountId] = (existing.Name, existing.Matches + 1);
                else
                    _players[player.AccountId] = (player.DisplayName, 1);
            }
            _games[record.Game] = game;
            _matchTypes[record.MatchType] = _matchTypes.GetValueOrDefault(record.MatchType) + 1;
        }

        public GameAnalyticsSummary Build() => new(_totalMatches, _uniquePlayers.Count,
            _games.Select(item => new GameAnalyticsGameMetric(item.Key, item.Value.Matches, item.Value.Players.Count))
                .OrderByDescending(item => item.Matches).ThenBy(item => item.Game, StringComparer.Ordinal).ToArray(),
            _players.Select(item => new GameAnalyticsPlayerMetric(item.Key, item.Value.Name, item.Value.Matches))
                .OrderByDescending(item => item.Matches).ThenBy(item => item.DisplayName, StringComparer.Ordinal)
                .Take(10).ToArray(),
            _matchTypes);
    }

    private static void ValidateRange(DateOnly from, DateOnly to)
    {
        var today = DateOnly.FromDateTime(DateTime.UtcNow);
        if (from > to || to > today || from < today.AddDays(-(RetentionDays - 1)) ||
            to.DayNumber - from.DayNumber >= RetentionDays)
            throw new ArgumentOutOfRangeException(nameof(from), "Tarih aralığı son 90 gün içinde olmalı.");
    }

    private static string EncodeCursor(DateOnly day, string key) =>
        Convert.ToBase64String(Encoding.UTF8.GetBytes($"{day:yyyyMMdd}:{key}"))
            .TrimEnd('=').Replace('+', '-').Replace('/', '_');

    private static (DateOnly Day, string Key)? DecodeCursor(string? cursor)
    {
        if (cursor is null) return null;
        try
        {
            var encoded = cursor.Replace('-', '+').Replace('_', '/');
            encoded = encoded.PadRight(encoded.Length + (4 - encoded.Length % 4) % 4, '=');
            var decoded = Encoding.UTF8.GetString(Convert.FromBase64String(encoded));
            var separator = decoded.IndexOf(':');
            if (separator != 8 || !DateOnly.TryParseExact(decoded[..separator], "yyyyMMdd",
                    CultureInfo.InvariantCulture, DateTimeStyles.None, out var day) ||
                decoded.Length <= separator + 1)
                throw new FormatException();
            return (day, decoded[(separator + 1)..]);
        }
        catch (FormatException) { throw new ArgumentException("Geçersiz sayfa anahtarı.", nameof(cursor)); }
    }

    private static string? Trim(string? text, int length) =>
        string.IsNullOrWhiteSpace(text) ? null : text[..Math.Min(text.Length, length)];
}
