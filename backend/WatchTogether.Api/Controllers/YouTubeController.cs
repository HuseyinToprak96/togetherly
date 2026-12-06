using System.Net;
using System.Text.Json;
using System.Text.Json.Serialization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;

namespace WatchTogether.Api.Controllers;

[ApiController]
[Route("api/youtube")]
public sealed class YouTubeController(IHttpClientFactory clients, IConfiguration configuration, ILogger<YouTubeController> logger) : ControllerBase
{
    [HttpGet("search")]
    [EnableRateLimiting("youtube-search")]
    public async Task<ActionResult<IReadOnlyList<YouTubeSearchResult>>> Search([FromQuery] string q, CancellationToken cancellationToken)
    {
        q = q?.Trim() ?? "";
        if (q.Length is < 2 or > 100)
            return BadRequest(new ProblemDetails { Detail = "Arama en az 2, en fazla 100 karakter olmalı." });

        var apiKey = configuration["YouTube:ApiKey"];
        if (string.IsNullOrWhiteSpace(apiKey))
            return StatusCode(StatusCodes.Status503ServiceUnavailable, new ProblemDetails
            {
                Detail = "YouTube araması için API anahtarı tanımlanmamış. README'deki YouTube__ApiKey adımını uygula."
            });

        var url = "https://www.googleapis.com/youtube/v3/search" +
            $"?part=snippet&type=video&videoEmbeddable=true&maxResults=8&q={Uri.EscapeDataString(q)}&key={Uri.EscapeDataString(apiKey)}";

        try
        {
            using var response = await clients.CreateClient("youtube-search").GetAsync(url, cancellationToken);
            if (response.StatusCode is HttpStatusCode.Forbidden or HttpStatusCode.BadRequest)
            {
                logger.LogWarning("YouTube search API rejected the configured key or quota.");
                return StatusCode(StatusCodes.Status503ServiceUnavailable, new ProblemDetails
                {
                    Detail = "YouTube araması şu anda kullanılamıyor. API anahtarını ve ücretsiz kotayı kontrol et."
                });
            }

            if (!response.IsSuccessStatusCode)
            {
                logger.LogWarning("YouTube search API returned status {StatusCode}.", response.StatusCode);
                return StatusCode(StatusCodes.Status502BadGateway, new ProblemDetails
                {
                    Detail = "YouTube arama servisine şu anda ulaşılamıyor."
                });
            }

            await using var stream = await response.Content.ReadAsStreamAsync(cancellationToken);
            var result = await JsonSerializer.DeserializeAsync<YouTubeSearchResponse>(stream, cancellationToken: cancellationToken);
            return Ok(result?.Items
                .Where(x => !string.IsNullOrWhiteSpace(x.Id.VideoId))
                .Select(x => new YouTubeSearchResult(
                    x.Id.VideoId!,
                    x.Snippet.Title,
                    x.Snippet.ChannelTitle,
                    x.Snippet.Thumbnails.High?.Url ?? x.Snippet.Thumbnails.Medium?.Url ?? x.Snippet.Thumbnails.Default?.Url))
                .ToList() ?? []);
        }
        catch (HttpRequestException exception)
        {
            logger.LogWarning(exception, "YouTube search request failed.");
            return StatusCode(StatusCodes.Status502BadGateway, new ProblemDetails
            {
                Detail = "YouTube arama servisine bağlanılamadı. Bağlantını kontrol et."
            });
        }
        catch (OperationCanceledException) when (!cancellationToken.IsCancellationRequested)
        {
            return StatusCode(StatusCodes.Status504GatewayTimeout, new ProblemDetails
            {
                Detail = "YouTube araması zaman aşımına uğradı. Tekrar dene."
            });
        }
    }

    public sealed record YouTubeSearchResult(string VideoId, string Title, string ChannelTitle, string? ThumbnailUrl);

    private sealed record YouTubeSearchResponse(
        [property: JsonPropertyName("items")] YouTubeSearchItem[] Items);

    private sealed record YouTubeSearchItem(
        [property: JsonPropertyName("id")] YouTubeSearchId Id,
        [property: JsonPropertyName("snippet")] YouTubeSearchSnippet Snippet);

    private sealed record YouTubeSearchId(
        [property: JsonPropertyName("videoId")] string? VideoId);

    private sealed record YouTubeSearchSnippet(
        [property: JsonPropertyName("title")] string Title,
        [property: JsonPropertyName("channelTitle")] string ChannelTitle,
        [property: JsonPropertyName("thumbnails")] YouTubeThumbnails Thumbnails);

    private sealed record YouTubeThumbnails(
        [property: JsonPropertyName("default")] YouTubeThumbnail? Default,
        [property: JsonPropertyName("medium")] YouTubeThumbnail? Medium,
        [property: JsonPropertyName("high")] YouTubeThumbnail? High);

    private sealed record YouTubeThumbnail(
        [property: JsonPropertyName("url")] string? Url);
}
