using WatchTogether.Domain.Entities;
namespace WatchTogether.Application.Providers;

public record MediaMetadata(MediaProvider Provider, string Url, string Title, string? ThumbnailUrl, TimeSpan? Duration, string? Author = null);

public interface IMediaProvider
{
    MediaProvider Provider { get; }
    bool CanHandle(string url);
    Task<MediaMetadata> GetMetadataAsync(string url, CancellationToken cancellationToken = default);
}
