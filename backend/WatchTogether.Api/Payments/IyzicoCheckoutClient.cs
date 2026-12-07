using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Microsoft.Extensions.Configuration;

namespace WatchTogether.Api.Payments;

public sealed class IyzicoApiException(string message) : Exception(message) { }

public sealed class IyzicoCheckoutClient(HttpClient http, IConfiguration configuration)
{
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);
    private readonly string _apiKey = configuration["Iyzico:ApiKey"] ?? "";
    private readonly string _secretKey = configuration["Iyzico:SecretKey"] ?? "";
    private readonly string _baseUrl = (configuration["Iyzico:BaseUrl"] ?? "https://sandbox-api.iyzipay.com").TrimEnd('/');

    public bool IsConfigured => !string.IsNullOrWhiteSpace(_apiKey) && !string.IsNullOrWhiteSpace(_secretKey);

    public async Task<T> PostAsync<T>(string path, object payload, CancellationToken cancellationToken = default)
    {
        if (!IsConfigured) throw new InvalidOperationException("iyzico API anahtarları yapılandırılmamış.");
        if (!Uri.TryCreate(_baseUrl, UriKind.Absolute, out var baseUri) || baseUri.Scheme != Uri.UriSchemeHttps)
            throw new InvalidOperationException("Iyzico:BaseUrl geçerli bir HTTPS adresi olmalı.");

        var body = JsonSerializer.Serialize(payload, JsonOptions);
        var randomKey = Guid.NewGuid().ToString("N");
        var signatureBytes = HMACSHA256.HashData(
            Encoding.UTF8.GetBytes(_secretKey),
            Encoding.UTF8.GetBytes(randomKey + path + body));
        var signature = Convert.ToHexString(signatureBytes).ToLowerInvariant();
        var authorizationPayload = $"apiKey:{_apiKey}&randomKey:{randomKey}&signature:{signature}";
        var authorization = Convert.ToBase64String(Encoding.UTF8.GetBytes(authorizationPayload));

        using var request = new HttpRequestMessage(HttpMethod.Post, new Uri(baseUri, path.TrimStart('/')));
        request.Headers.TryAddWithoutValidation("Authorization", $"IYZWSv2 {authorization}");
        request.Headers.TryAddWithoutValidation("x-iyzi-rnd", randomKey);
        request.Content = new StringContent(body, Encoding.UTF8, "application/json");
        HttpResponseMessage response;
        try
        {
            response = await http.SendAsync(request, cancellationToken);
        }
        catch (HttpRequestException exception)
        {
            throw new IyzicoApiException($"iyzico servisine ulaşılamadı: {exception.Message}");
        }
        catch (OperationCanceledException) when (!cancellationToken.IsCancellationRequested)
        {
            throw new IyzicoApiException("iyzico isteği zaman aşımına uğradı.");
        }
        using (response)
        {
            var responseBody = await response.Content.ReadAsStringAsync(cancellationToken);
            if (!response.IsSuccessStatusCode)
                throw new IyzicoApiException(ReadErrorMessage(responseBody) ?? $"iyzico isteği başarısız oldu ({(int)response.StatusCode}).");

            try
            {
                return JsonSerializer.Deserialize<T>(responseBody, JsonOptions)
                    ?? throw new IyzicoApiException("iyzico boş bir yanıt döndürdü.");
            }
            catch (JsonException exception)
            {
                throw new IyzicoApiException($"iyzico yanıtı okunamadı: {exception.Message}");
            }
        }
    }

    private static string? ReadErrorMessage(string body)
    {
        try
        {
            using var document = JsonDocument.Parse(body);
            var root = document.RootElement;
            return root.ValueKind == JsonValueKind.Object &&
                root.TryGetProperty("errorMessage", out var message) &&
                message.ValueKind == JsonValueKind.String
                ? message.GetString()
                : null;
        }
        catch (JsonException)
        {
            return null;
        }
    }
}
