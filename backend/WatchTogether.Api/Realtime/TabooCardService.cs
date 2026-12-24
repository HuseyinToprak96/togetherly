using System.Globalization;
using WatchTogether.Infrastructure.Persistence;

namespace WatchTogether.Api.Realtime;

public sealed record TabooCardEntry(string Id, string Word, string[] ForbiddenWords);
public sealed class TabooCardCollection
{
    public Dictionary<string, TabooCard> Cards { get; set; } = new();
    public int DefaultsVersion { get; set; }
}

public sealed class TabooCardService(FirebaseRealtimeDatabase database)
{
    private const string Path = "settings/tabooCards";
    private const int OriginalDefaultCardCount = 60;
    private const int FirstExpansionCardCount = 260;
    private const int SecondExpansionCardCount = 460;
    private const int ThirdExpansionCardCount = 700;
    private const int FourthExpansionCardCount = 1000;
    private const int FifthExpansionCardCount = 1300;
    private const int CurrentDefaultsVersion = 6;
    private static readonly StringComparer WordComparer = StringComparer.Create(new CultureInfo("tr-TR"), true);

    private static TabooCardCollection Defaults() => new()
    {
        DefaultsVersion = CurrentDefaultsVersion,
        Cards = TabooGame.DefaultCards.Select((card, index) => (card, id: $"default-{index:D3}"))
            .ToDictionary(item => item.id, item => item.card)
    };

    public async Task<TabooCardEntry[]> GetAsync(CancellationToken cancellationToken = default)
    {
        var collection = await database.GetAsync<TabooCardCollection>(Path, cancellationToken);
        if (collection is null) collection = Defaults();
        else if (collection.DefaultsVersion < CurrentDefaultsVersion)
        {
            collection = await database.UpdateAsync<TabooCardCollection>(Path, current =>
            {
                if (current.DefaultsVersion < CurrentDefaultsVersion)
                {
                    var firstNewIndex = current.DefaultsVersion switch
                    {
                        0 => OriginalDefaultCardCount,
                        1 => FirstExpansionCardCount,
                        2 => SecondExpansionCardCount,
                        3 => ThirdExpansionCardCount,
                        4 => FourthExpansionCardCount,
                        _ => FifthExpansionCardCount
                    };
                    var words = new HashSet<string>(current.Cards.Values.Select(card => card.Word), WordComparer);
                    for (var index = firstNewIndex; index < TabooGame.DefaultCards.Length; index++)
                    {
                        var card = TabooGame.DefaultCards[index];
                        var cardId = $"default-{index:D3}";
                        if (!current.Cards.ContainsKey(cardId) && words.Add(card.Word))
                            current.Cards.Add(cardId, card);
                    }
                    current.DefaultsVersion = CurrentDefaultsVersion;
                }
                return current;
            }, cancellationToken);
        }
        return collection.Cards.Select(item => new TabooCardEntry(item.Key, item.Value.Word, item.Value.ForbiddenWords))
            .OrderBy(item => item.Word, WordComparer).ToArray();
    }

    public async Task SaveAsync(string? id, string? word, string[]? forbiddenWords, CancellationToken cancellationToken = default)
    {
        var card = Validate(word, forbiddenWords);
        var cardId = id ?? Guid.NewGuid().ToString("N");
        await EnsureInitialized(cancellationToken);
        await database.UpdateAsync<TabooCardCollection>(Path, collection =>
        {
            if (id is not null && !collection.Cards.ContainsKey(cardId))
                throw new KeyNotFoundException("Kart bulunamadı.");
            if (collection.Cards.Any(item => item.Key != cardId && WordComparer.Equals(item.Value.Word, card.Word)))
                throw new ArgumentException("Bu hedef kelime zaten mevcut.");
            collection.Cards[cardId] = card;
            return collection;
        }, cancellationToken);
    }

    public async Task DeleteAsync(string id, CancellationToken cancellationToken = default)
    {
        await EnsureInitialized(cancellationToken);
        await database.UpdateAsync<TabooCardCollection>(Path, collection =>
        {
            if (!collection.Cards.ContainsKey(id)) throw new KeyNotFoundException("Kart bulunamadı.");
            if (collection.Cards.Count <= 1) throw new ArgumentException("En az bir Tabu kartı kalmalı.");
            collection.Cards.Remove(id);
            return collection;
        }, cancellationToken);
    }

    private async Task EnsureInitialized(CancellationToken cancellationToken)
    {
        await database.TryCreateAsync(Path, Defaults(), cancellationToken);
        _ = await GetAsync(cancellationToken);
    }

    private static TabooCard Validate(string? word, string[]? forbiddenWords)
    {
        var normalizedWord = word?.Trim();
        if (string.IsNullOrWhiteSpace(normalizedWord) || normalizedWord.Length > 80)
            throw new ArgumentException("Hedef kelime 1–80 karakter olmalı.");
        if (forbiddenWords is null || forbiddenWords.Length != 5)
            throw new ArgumentException("Tam olarak beş yasaklı kelime gerekli.");
        var normalized = forbiddenWords.Select(item => item?.Trim() ?? "").ToArray();
        if (normalized.Any(item => item.Length is 0 or > 80) ||
            normalized.Distinct(WordComparer).Count() != 5 ||
            normalized.Any(item => WordComparer.Equals(item, normalizedWord)))
            throw new ArgumentException("Yasaklı kelimeler farklı, 1–80 karakter uzunluğunda ve hedef kelimeden farklı olmalı.");
        return new TabooCard(normalizedWord, normalized);
    }
}
