using System.Net;
using System.Net.Http.Headers;
using System.Text.Json;
using System.Net.Http.Json;
using Google.Apis.Auth.OAuth2;
using Microsoft.Extensions.Configuration;

namespace WatchTogether.Infrastructure.Persistence;

public sealed class FirebaseRealtimeDatabase(HttpClient http, GoogleCredential credential, IConfiguration configuration)
{
    public static readonly HttpRequestOptionsKey<bool> SuppressServiceLog = new("SuppressServiceLog");
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);
    private readonly string _databaseUrl = (configuration["Firebase:DatabaseUrl"]
        ?? throw new InvalidOperationException("Set Firebase:DatabaseUrl to your Realtime Database URL.")).TrimEnd('/');

    public async Task<T?> GetAsync<T>(string path, CancellationToken cancellationToken = default)
    {
        var (json, _) = await GetRawAsync(path, includeEtag: false, cancellationToken);
        return Deserialize<T>(json);
    }

    public async Task<IReadOnlyList<string>> GetChildKeysAsync(string path, CancellationToken cancellationToken = default)
    {
        using var request = new HttpRequestMessage(HttpMethod.Get, AddQuery(BuildUri(path), "shallow=true"));
        using var response = await SendAsync(request, cancellationToken);
        await EnsureSuccessAsync(response, cancellationToken);
        var json = await response.Content.ReadAsStringAsync(cancellationToken);
        return Deserialize<Dictionary<string, JsonElement>>(json)?.Keys.ToArray() ?? [];
    }

    public async Task<Dictionary<string, T>> GetLastByKeyAsync<T>(
        string path, int limit, string? endAt = null, CancellationToken cancellationToken = default)
    {
        if (limit is < 1 or > 501) throw new ArgumentOutOfRangeException(nameof(limit));
        var query = $"orderBy={Uri.EscapeDataString(JsonSerializer.Serialize("$key"))}&limitToLast={limit}";
        if (endAt is not null) query += $"&endAt={Uri.EscapeDataString(JsonSerializer.Serialize(endAt))}";
        using var request = new HttpRequestMessage(HttpMethod.Get, AddQuery(BuildUri(path), query));
        using var response = await SendAsync(request, cancellationToken);
        await EnsureSuccessAsync(response, cancellationToken);
        var json = await response.Content.ReadAsStringAsync(cancellationToken);
        return Deserialize<Dictionary<string, T>>(json) ?? [];
    }

    private static Uri AddQuery(Uri uri, string query) =>
        new($"{uri}{(string.IsNullOrEmpty(uri.Query) ? "?" : "&")}{query}");

    public async Task<bool> TryCreateAsync<T>(string path, T value, CancellationToken cancellationToken = default)
    {
        var (json, etag) = await GetRawAsync(path, includeEtag: true, cancellationToken);
        if (!IsNull(json)) return false;
        return await PutIfMatchAsync(path, value, etag, cancellationToken);
    }

    public async Task<T> UpdateAsync<T>(string path, Func<T, T> update, CancellationToken cancellationToken = default)
        where T : class
    {
        for (var attempt = 0; attempt < 8; attempt++)
        {
            var (json, etag) = await GetRawAsync(path, includeEtag: true, cancellationToken);
            var current = Deserialize<T>(json) ?? throw new KeyNotFoundException("Kayıt bulunamadı.");
            var updated = update(current);
            if (await PutIfMatchAsync(path, updated, etag, cancellationToken)) return updated;
            await Task.Delay(Random.Shared.Next(10, 50), cancellationToken);
        }

        throw new InvalidOperationException("Kayıt eşzamanlı olarak değiştirildi; işlemi yeniden dene.");
    }

    public async Task DeleteAsync(string path, CancellationToken cancellationToken = default)
    {
        using var request = new HttpRequestMessage(HttpMethod.Delete, BuildUri(path));
        using var response = await SendAsync(request, cancellationToken);
        await EnsureSuccessAsync(response, cancellationToken);
    }

    public async Task DeleteIfEqualAsync<T>(string path, T expected, CancellationToken cancellationToken = default)
    {
        var (json, etag) = await GetRawAsync(path, includeEtag: true, cancellationToken);
        var current = Deserialize<T>(json);
        if (EqualityComparer<T?>.Default.Equals(current, expected))
            await DeleteIfMatchAsync(path, etag, cancellationToken);
    }

    public async Task PatchRootAsync(IReadOnlyDictionary<string, object?> updates, CancellationToken cancellationToken = default)
    {
        using var request = new HttpRequestMessage(HttpMethod.Patch, BuildUri(""));
        if (updates.Count > 0 && updates.Keys.All(key => key.StartsWith("serviceRequestLog/", StringComparison.Ordinal)))
            request.Options.Set(SuppressServiceLog, true);
        request.Content = JsonContent.Create(updates, options: JsonOptions);
        using var response = await SendAsync(request, cancellationToken);
        await EnsureSuccessAsync(response, cancellationToken);
    }

    private async Task<(string Json, string ETag)> GetRawAsync(string path, bool includeEtag, CancellationToken cancellationToken)
    {
        using var request = new HttpRequestMessage(HttpMethod.Get, BuildUri(path));
        if (includeEtag) request.Headers.TryAddWithoutValidation("X-Firebase-ETag", "true");
        using var response = await SendAsync(request, cancellationToken);
        await EnsureSuccessAsync(response, cancellationToken);
        var json = await response.Content.ReadAsStringAsync(cancellationToken);
        var etag = "";
        if (includeEtag)
        {
            if (!response.Headers.TryGetValues("ETag", out var values))
                throw new InvalidOperationException("Firebase did not return an ETag for the conditional update.");
            etag = values.First();
        }
        return (json, etag);
    }

    private async Task<bool> PutIfMatchAsync<T>(string path, T value, string etag, CancellationToken cancellationToken)
    {
        using var request = new HttpRequestMessage(HttpMethod.Put, BuildUri(path));
        request.Headers.TryAddWithoutValidation("If-Match", etag);
        request.Content = JsonContent.Create(value, options: JsonOptions);
        using var response = await SendAsync(request, cancellationToken);
        if (response.StatusCode == HttpStatusCode.PreconditionFailed) return false;
        await EnsureSuccessAsync(response, cancellationToken);
        return true;
    }

    private async Task DeleteIfMatchAsync(string path, string etag, CancellationToken cancellationToken)
    {
        using var request = new HttpRequestMessage(HttpMethod.Delete, BuildUri(path));
        request.Headers.TryAddWithoutValidation("If-Match", etag);
        using var response = await SendAsync(request, cancellationToken);
        if (response.StatusCode == HttpStatusCode.PreconditionFailed) return;
        await EnsureSuccessAsync(response, cancellationToken);
    }

    private async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
    {
        if (request.RequestUri?.AbsolutePath.Contains("/serviceRequestLog", StringComparison.Ordinal) == true)
            request.Options.Set(SuppressServiceLog, true);
        var accessToken = await credential.UnderlyingCredential.GetAccessTokenForRequestAsync(cancellationToken: cancellationToken);
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", accessToken);
        return await http.SendAsync(request, HttpCompletionOption.ResponseContentRead, cancellationToken);
    }

    private Uri BuildUri(string path)
    {
        var queryStart = _databaseUrl.IndexOf('?');
        var root = queryStart < 0 ? _databaseUrl : _databaseUrl[..queryStart];
        var query = queryStart < 0 ? "" : _databaseUrl[queryStart..];
        var encodedPath = string.Join("/", path.Split('/', StringSplitOptions.RemoveEmptyEntries).Select(Uri.EscapeDataString));
        return new Uri($"{root}/{encodedPath}.json{query}");
    }

    private static T? Deserialize<T>(string json) =>
        IsNull(json) ? default : JsonSerializer.Deserialize<T>(json, JsonOptions);

    private static bool IsNull(string json) => string.IsNullOrWhiteSpace(json) || json.Trim() == "null";

    private static async Task EnsureSuccessAsync(HttpResponseMessage response, CancellationToken cancellationToken)
    {
        if (response.IsSuccessStatusCode) return;
        var detail = await response.Content.ReadAsStringAsync(cancellationToken);
        if (detail.Length > 500) detail = detail[..500];
        throw new HttpRequestException($"Firebase Realtime Database returned {(int)response.StatusCode}: {detail}", null, response.StatusCode);
    }
}
