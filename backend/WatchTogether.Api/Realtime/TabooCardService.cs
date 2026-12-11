using System.Globalization;
using WatchTogether.Infrastructure.Persistence;

namespace WatchTogether.Api.Realtime;

public sealed record TabooCardEntry(string Id, string Word, string[] ForbiddenWords);
public sealed class TabooCardCollection
{
    public Dictionary<string, TabooCard> Cards { get; set; } = new();
}

public sealed class TabooCardService(FirebaseRealtimeDatabase database)
{
    private const string Path = "settings/tabooCards";
    private static readonly StringComparer WordComparer = StringComparer.Create(new CultureInfo("tr-TR"), true);

    private static TabooCardCollection Defaults() => new()
    {
        Cards = TabooGame.DefaultCards.Select((card, index) => (card, id: $"default-{index:D3}"))
            .ToDictionary(item => item.id, item => item.card)
    };

    public async Task<TabooCardEntry[]> GetAsync(CancellationToken cancellationToken = default)
    {
        var collection = await database.GetAsync<TabooCardCollection>(Path, cancellationToken) ?? Defaults();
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

    private async Task EnsureInitialized(CancellationToken cancellationToken) =>
        _ = await database.TryCreateAsync(Path, Defaults(), cancellationToken);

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
