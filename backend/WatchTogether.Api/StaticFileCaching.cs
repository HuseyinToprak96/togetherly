namespace WatchTogether.Api;

public static class StaticFileCaching
{
    public static StaticFileOptions CreateOptions() => new()
    {
        OnPrepareResponse = context =>
        {
            var filename = context.File.Name;
            var extension = filename.LastIndexOf('.');
            var hashStart = extension - 8;
            if (context.Context.Request.Path.StartsWithSegments("/assets") &&
                hashStart > 0 && filename[hashStart - 1] == '-' &&
                filename.AsSpan(hashStart, 8).ToString().All(character =>
                    char.IsAsciiLetterOrDigit(character) || character is '-' or '_'))
                context.Context.Response.Headers.CacheControl = "public, max-age=31536000, immutable";
            else if (filename.Equals("index.html", StringComparison.OrdinalIgnoreCase))
                context.Context.Response.Headers.CacheControl = "no-cache";
        }
    };
}
