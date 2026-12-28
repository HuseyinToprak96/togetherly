using System.Net;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Threading.Channels;
using Lib.Net.Http.WebPush;
using Lib.Net.Http.WebPush.Authentication;
using Microsoft.AspNetCore.WebUtilities;
using WatchTogether.Api.Authentication;
using WatchTogether.Api.Controllers;
using WatchTogether.Infrastructure.Persistence;

namespace WatchTogether.Api.Realtime;

public sealed record WebPushKeys(string PublicKey, string PrivateKey);
public sealed record WebPushDevice(Guid AccountId, string SessionHash, string Endpoint, string P256dh, string Auth);
public sealed record WebPushNotification(string Title, string Body, string Tag, string Url = "/?notifications=1");

public sealed class WebPushService(FirebaseRealtimeDatabase db, IConfiguration configuration)
{
    public bool Enabled => configuration.GetValue("WebPush:Enabled", true);
    public static string DeviceKey(string endpoint) => SessionTokens.Hash(endpoint);
    public static string DevicePath(string key) => $"webPush/devices/{key}";
    public static string AccountPath(Guid accountId) => $"webPush/accounts/{accountId:N}";

    public async Task<WebPushKeys> GetKeysAsync(CancellationToken cancellationToken)
    {
        const string path = "webPush/vapid";
        var stored = await db.GetAsync<WebPushKeys>(path, cancellationToken);
        if (stored is not null) return stored;
        using var key = ECDsa.Create(ECCurve.NamedCurves.nistP256);
        var parameters = key.ExportParameters(true);
        var proposed = new WebPushKeys(
            WebEncoders.Base64UrlEncode([4, .. parameters.Q.X!, .. parameters.Q.Y!]),
            WebEncoders.Base64UrlEncode(parameters.D!));
        if (await db.TryCreateAsync(path, proposed, cancellationToken)) return proposed;
        return await db.GetAsync<WebPushKeys>(path, cancellationToken)
            ?? throw new InvalidOperationException("Bildirim anahtarı oluşturulamadı.");
    }

    public static bool ValidSubscription(string? endpoint, string? p256dh, string? auth)
    {
        if (endpoint is null || endpoint.Length > 2048 ||
            !Uri.TryCreate(endpoint, UriKind.Absolute, out var uri) || uri.Scheme != "https" ||
            !uri.IsDefaultPort || uri.UserInfo.Length != 0 || uri.Fragment.Length != 0)
            return false;
        // Only browser-owned push services may receive requests, never arbitrary client-supplied URLs.
        var host = uri.IdnHost;
        if (!(host == "fcm.googleapis.com" || host == "updates.push.services.mozilla.com" ||
              host == "web.push.apple.com" || host.EndsWith(".push.apple.com", StringComparison.Ordinal) ||
              host.EndsWith(".notify.windows.com", StringComparison.Ordinal)))
            return false;
        if (p256dh is null || p256dh.Length != 87 || auth is null || auth.Length != 22) return false;
        try
        {
            var publicKey = WebEncoders.Base64UrlDecode(p256dh);
            if (publicKey.Length != 65 || publicKey[0] != 4 || WebEncoders.Base64UrlDecode(auth).Length != 16)
                return false;
            using var key = ECDiffieHellman.Create(new ECParameters
            {
                Curve = ECCurve.NamedCurves.nistP256,
                Q = new ECPoint { X = publicKey[1..33], Y = publicKey[33..65] }
            });
            return true;
        }
        catch (Exception exception) when (exception is FormatException or CryptographicException or ArgumentException)
        {
            return false;
        }
    }

    public async Task SaveAsync(WebPushDevice device, CancellationToken cancellationToken)
    {
        var key = DeviceKey(device.Endpoint);
        var path = DevicePath(key);
        var previous = await db.GetAsync<WebPushDevice>(path, cancellationToken);
        var devices = await db.GetAsync<Dictionary<string, bool>>(AccountPath(device.AccountId), cancellationToken);
        if (devices is { Count: >= 20 } && !devices.ContainsKey(key))
            throw new InvalidOperationException("En fazla 20 cihazda bildirim açılabilir.");
        var updates = new Dictionary<string, object?>
        {
            [path] = device,
            [$"{AccountPath(device.AccountId)}/{key}"] = true
        };
        if (previous is not null && previous.AccountId != device.AccountId)
            updates[$"{AccountPath(previous.AccountId)}/{key}"] = null;
        await db.PatchRootAsync(updates, cancellationToken);
    }

    public async Task RemoveAsync(Guid accountId, string endpoint, CancellationToken cancellationToken)
    {
        var key = DeviceKey(endpoint);
        var device = await db.GetAsync<WebPushDevice>(DevicePath(key), cancellationToken);
        if (device?.AccountId == accountId)
            await db.DeleteIfEqualAsync(DevicePath(key), device, cancellationToken);
        await db.DeleteAsync($"{AccountPath(accountId)}/{key}", cancellationToken);
    }
}

public sealed class WebPushQueue(
    IServiceScopeFactory scopes, IHttpClientFactory clients, IConfiguration configuration,
    ILogger<WebPushQueue> logger) : BackgroundService
{
    private readonly Channel<(Guid AccountId, WebPushNotification Notification)> _queue =
        Channel.CreateBounded<(Guid, WebPushNotification)>(new BoundedChannelOptions(512)
        {
            FullMode = BoundedChannelFullMode.Wait, SingleReader = true
        });
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);

    public void Enqueue(Guid accountId, WebPushNotification notification)
    {
        _ = TryEnqueue(accountId, notification);
    }

    public bool TryEnqueue(Guid accountId, WebPushNotification notification)
    {
        if (!configuration.GetValue("WebPush:Enabled", true)) return false;
        if (!_queue.Writer.TryWrite((accountId, notification)))
        {
            logger.LogWarning("Web Push queue full; notification {Tag} for {AccountId} was not queued.",
                notification.Tag, accountId);
            return false;
        }
        return true;
    }

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        try
        {
            await foreach (var (accountId, notification) in _queue.Reader.ReadAllAsync(stoppingToken))
            {
                try
                {
                    using var scope = scopes.CreateScope();
                    var db = scope.ServiceProvider.GetRequiredService<FirebaseRealtimeDatabase>();
                    var service = scope.ServiceProvider.GetRequiredService<WebPushService>();
                    var indexes = await db.GetAsync<Dictionary<string, bool>>(WebPushService.AccountPath(accountId), stoppingToken);
                    if (indexes is null) continue;
                    var identity = await db.GetAsync<AppIdentity>(AppIdentity.Path, stoppingToken);
                    var brandedNotification = notification with
                    {
                        Title = AppIdentity.NotificationTitle(identity, notification.Title)
                    };
                    var keys = await service.GetKeysAsync(stoppingToken);
                    using var authentication = new VapidAuthentication(keys.PublicKey, keys.PrivateKey)
                    {
                        Subject = configuration["WebPush:Subject"] ?? "https://gathermates.com"
                    };
                    using var http = clients.CreateClient("web-push");
                    var client = new PushServiceClient(http) { AutoRetryAfter = false };
                    foreach (var key in indexes.Where(pair => pair.Value).Select(pair => pair.Key))
                    {
                        var device = await db.GetAsync<WebPushDevice>(WebPushService.DevicePath(key), stoppingToken);
                        if (device is null || device.AccountId != accountId) continue;
                        var session = await db.GetAsync<FirebaseSessionRecord>($"sessions/{device.SessionHash}", stoppingToken);
                        var account = await db.GetAsync<FirebaseAccountRecord>($"accounts/{accountId:N}", stoppingToken);
                        if (session is null || session.AccountId != accountId || session.ExpiresAt <= DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() ||
                            account is null || session.SessionVersion != account.SessionVersion)
                        {
                            await service.RemoveAsync(accountId, device.Endpoint, stoppingToken);
                            continue;
                        }
                        try
                        {
                            await client.RequestPushMessageDeliveryAsync(new PushSubscription
                            {
                                Endpoint = device.Endpoint,
                                Keys = new Dictionary<string, string> { ["p256dh"] = device.P256dh, ["auth"] = device.Auth }
                            }, new PushMessage(JsonSerializer.Serialize(brandedNotification, JsonOptions)) { TimeToLive = 3600 },
                                authentication, stoppingToken);
                        }
                        catch (PushServiceClientException exception) when (exception.StatusCode is HttpStatusCode.Gone or HttpStatusCode.NotFound)
                        {
                            await service.RemoveAsync(accountId, device.Endpoint, stoppingToken);
                        }
                        catch (PushServiceClientException exception)
                        {
                            logger.LogWarning("Web Push service rejected delivery for {AccountId} with HTTP {StatusCode}.",
                                accountId, (int)exception.StatusCode);
                        }
                        catch (Exception exception) when (exception is HttpRequestException or
                            OperationCanceledException or CryptographicException or ArgumentException)
                        {
                            if (stoppingToken.IsCancellationRequested) throw;
                            // Do not log endpoints, keys, payloads or vendor response bodies.
                            logger.LogWarning("Web Push delivery failed for {AccountId}; failure type {FailureType}.",
                                accountId, exception.GetType().Name);
                        }
                    }
                }
                catch (Exception exception) when (exception is HttpRequestException or OperationCanceledException or
                    InvalidOperationException or JsonException or ArgumentException or CryptographicException or FormatException)
                {
                    if (stoppingToken.IsCancellationRequested) throw;
                    logger.LogError("Web Push processing failed for {AccountId}; failure type {FailureType}.",
                        accountId, exception.GetType().Name);
                }
            }
        }
        catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested) { }
    }
}
