using System.Net.Http.Json;
using System.Text.Json.Serialization;
using WatchTogether.Application.Providers;
using WatchTogether.Domain.Entities;

namespace WatchTogether.Infrastructure.Providers;

public class PatternMediaProvider(MediaProvider provider, params string[] hosts) : IMediaProvider
{
    public MediaProvider Provider => provider;

    public bool CanHandle(string url) =>
        Uri.TryCreate(url, UriKind.Absolute, out var uri) &&
        hosts.Any(h => uri.Host.Equals(h, StringComparison.OrdinalIgnoreCase) || uri.Host.EndsWith("." + h, StringComparison.OrdinalIgnoreCase));

    public virtual Task<MediaMetadata> GetMetadataAsync(string url, CancellationToken cancellationToken = default) =>
        Task.FromResult(new MediaMetadata(Provider, url, FallbackTitle(provider, url), null, null));

    public static string FallbackTitle(MediaProvider provider, string url)
    {
        var name = provider switch { MediaProvider.DisneyPlus => "Disney+", MediaProvider.PrimeVideo => "Prime Video", MediaProvider.CustomUrl => "Bağlantı", _ => provider.ToString() };
        if (!Uri.TryCreate(url, UriKind.Absolute, out var uri)) return name;
        var segment = uri.Segments.LastOrDefault()?.Trim('/') ?? "";
        segment = Uri.UnescapeDataString(segment).Replace('-', ' ').Replace('_', ' ');
        if (provider == MediaProvider.CustomUrl) return string.IsNullOrWhiteSpace(segment) ? uri.Host : segment;
        return $"{name} içeriği";
    }
}

/// <summary>Uses the provider's free, key-less oEmbed endpoint to fetch title and thumbnail.</summary>
public sealed class OEmbedMediaProvider(HttpClient http, MediaProvider provider, string endpoint, params string[] hosts) : PatternMediaProvider(provider, hosts)
{
    public override async Task<MediaMetadata> GetMetadataAsync(string url, CancellationToken cancellationToken = default)
    {
        try
        {
            using var timeout = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
            timeout.CancelAfter(TimeSpan.FromSeconds(5));
            var data = await http.GetFromJsonAsync<OEmbedResponse>(string.Format(endpoint, Uri.EscapeDataString(url)), timeout.Token);
            if (data is { Title.Length: > 0 }) return new MediaMetadata(Provider, url, data.Title, data.ThumbnailUrl, null, data.AuthorName);
        }
        catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException or System.Text.Json.JsonException or NotSupportedException) { }
        return await base.GetMetadataAsync(url, cancellationToken);
    }

    private sealed record OEmbedResponse(
        [property: JsonPropertyName("title")] string? Title,
        [property: JsonPropertyName("author_name")] string? AuthorName,
        [property: JsonPropertyName("thumbnail_url")] string? ThumbnailUrl);
}
