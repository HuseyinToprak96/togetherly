using System.Text.Json;
using System.Xml;
using Microsoft.AspNetCore.SignalR;
using Microsoft.AspNetCore.WebUtilities;

namespace WatchTogether.Api.Realtime;

public sealed class YouTubeDurationPolicy(
    IHttpClientFactory clients,
    IConfiguration configuration,
    ILogger<YouTubeDurationPolicy> logger)
{
    public async Task<string?> RejectionAsync(string url, CancellationToken cancellationToken) =>
        (await CheckAsync(url, cancellationToken)).Rejection;

    public async Task<TimeSpan?> GetAllowedDurationAsync(string url, CancellationToken cancellationToken)
    {
        var result = await CheckAsync(url, cancellationToken);
        return result.Rejection is null ? result.Duration : null;
    }

    public async Task<TimeSpan?> GetDurationAsync(string url, CancellationToken cancellationToken)
    {
        var result = await CheckAsync(url, cancellationToken);
        if (result.Duration is null && result.Rejection is { } rejection)
            throw new HubException(rejection);
        return result.Duration;
    }

    private async Task<(TimeSpan? Duration, string? Rejection)> CheckAsync(string url, CancellationToken cancellationToken)
    {
        if (!Uri.TryCreate(url, UriKind.Absolute, out var uri) ||
            (uri.Scheme != Uri.UriSchemeHttp && uri.Scheme != Uri.UriSchemeHttps))
            return (null, "Geçerli bir bağlantı yapıştır (https://... ile başlamalı).");

        var host = uri.Host;
        var shortUrl = HostIs(host, "youtu.be");
        if (!shortUrl && !HostIs(host, "youtube.com") && !HostIs(host, "youtube-nocookie.com"))
            return (null, null);

        string? videoId;
        if (shortUrl) videoId = uri.AbsolutePath.TrimStart('/').Split('/')[0];
        else
        {
            var query = QueryHelpers.ParseQuery(uri.Query);
            videoId = query.TryGetValue("v", out var value) ? value.FirstOrDefault() : null;
            if (string.IsNullOrEmpty(videoId))
            {
                var segments = uri.AbsolutePath.Split('/', StringSplitOptions.RemoveEmptyEntries);
                videoId = segments.Length >= 2 && segments[0] is "shorts" or "embed" or "live" or "v" ? segments[1] : null;
            }
        }
        if (videoId is null || videoId.Length != 11 ||
            !videoId.All(c => char.IsAsciiLetterOrDigit(c) || c is '_' or '-'))
            return (null, "Geçerli bir YouTube videosu seç.");

        var apiKey = configuration["YouTube:ApiKey"];
        if (string.IsNullOrWhiteSpace(apiKey))
        {
            logger.LogWarning("YouTube duration validation is unavailable because the API key is missing.");
            throw new HubException("Video süresi doğrulanamıyor. YouTube API anahtarı yapılandırılmamış.");
        }

        var requestUrl = "https://www.googleapis.com/youtube/v3/videos?part=contentDetails,snippet" +
            $"&id={videoId}&key={Uri.EscapeDataString(apiKey)}";
        try
        {
            using var response = await clients.CreateClient("youtube-search").GetAsync(requestUrl, cancellationToken);
            if (!response.IsSuccessStatusCode)
            {
                logger.LogWarning("YouTube duration API returned status {StatusCode}.", response.StatusCode);
                throw new HubException("Video süresi doğrulanamıyor. Lütfen daha sonra tekrar dene.");
            }

            await using var stream = await response.Content.ReadAsStreamAsync(cancellationToken);
            using var document = await JsonDocument.ParseAsync(stream, cancellationToken: cancellationToken);
            var root = document.RootElement;
            if (root.ValueKind != JsonValueKind.Object ||
                !root.TryGetProperty("items", out var items) || items.ValueKind != JsonValueKind.Array ||
                items.GetArrayLength() != 1)
                return (null, "Video bulunamadı veya süresi doğrulanamadı.");
            var item = items[0];
            if (item.ValueKind != JsonValueKind.Object ||
                !item.TryGetProperty("snippet", out var snippet) || snippet.ValueKind != JsonValueKind.Object ||
                !snippet.TryGetProperty("liveBroadcastContent", out var live) ||
                live.ValueKind != JsonValueKind.String ||
                live.GetString() != "none" ||
                !item.TryGetProperty("contentDetails", out var details) || details.ValueKind != JsonValueKind.Object ||
                !details.TryGetProperty("duration", out var durationValue) ||
                durationValue.ValueKind != JsonValueKind.String)
                return (null, "Canlı yayınlar ve süresi doğrulanamayan videolar eklenemez.");

            try
            {
                var duration = XmlConvert.ToTimeSpan(durationValue.GetString()!);
                if (duration <= TimeSpan.Zero)
                    return (null, "Video süresi doğrulanamadı.");
                return duration > TimeSpan.FromMinutes(7)
                    ? (duration, "Şarkı Dinle odasında 7 dakikadan uzun YouTube videoları oynatılamaz.")
                    : (duration, null);
            }
            catch (FormatException)
            {
                return (null, "Video süresi doğrulanamadı.");
            }
            catch (OverflowException)
            {
                return (null, "Video süresi doğrulanamadı.");
            }
        }
        catch (HttpRequestException exception)
        {
            logger.LogWarning(exception, "YouTube duration request failed.");
            throw new HubException("Video süresi doğrulanamıyor. Lütfen daha sonra tekrar dene.");
        }
        catch (OperationCanceledException) when (!cancellationToken.IsCancellationRequested)
        {
            logger.LogWarning("YouTube duration request timed out.");
            throw new HubException("Video süresi doğrulanamadı. Lütfen tekrar dene.");
        }
        catch (JsonException exception)
        {
            logger.LogWarning(exception, "YouTube duration response was invalid.");
            throw new HubException("Video süresi doğrulanamıyor. Lütfen daha sonra tekrar dene.");
        }
    }

    private static bool HostIs(string host, string domain) =>
        host.Equals(domain, StringComparison.OrdinalIgnoreCase) ||
        host.EndsWith("." + domain, StringComparison.OrdinalIgnoreCase);
}
