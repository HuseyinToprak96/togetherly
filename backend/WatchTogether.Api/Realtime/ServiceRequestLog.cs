using System.Diagnostics;
using System.Globalization;
using System.Security.Claims;
using System.Text.RegularExpressions;
using System.Threading.Channels;
using WatchTogether.Infrastructure.Persistence;

namespace WatchTogether.Api.Realtime;

public sealed record ServiceRequestEntry(
    string Id, long Timestamp, string Direction, string Service, string Operation, string Outcome,
    int? StatusCode, string? Reason, long DurationMs, string? RequestId, Guid? AccountId, Guid? RoomId)
{
    public string Description => Service switch
    {
        "Uygulama sunucusu" => ActivityAuditDescriptions.Describe("http", Operation),
        "Firebase" => Operation.Split(' ', 2) is [var method, var area] ?
            $"{(method switch { "GET" => "Veri okuma", "PUT" or "PATCH" or "POST" => "Veri kaydetme", "DELETE" => "Veri silme", _ => "Veritabanı isteği" })} · {(area switch { "accounts" => "hesaplar", "rooms" => "odalar", "wallets" => "cüzdanlar", "activityAudit" => "işlem günlükleri", _ => "diğer veriler" })}" :
            "Veritabanı isteği",
        "YouTube" => "Video süresi ve bilgisi sorgulama",
        "Web Push" => "Bildirim gönderme isteği",
        "iyzico" when Operation.Contains("başlatma", StringComparison.Ordinal) => "Ödeme işlemi başlatma",
        "iyzico" when Operation.Contains("sorgulama", StringComparison.Ordinal) => "Ödeme sonucu sorgulama",
        "iyzico" => "Ödeme servisine istek",
        "Medya bilgisi (oEmbed)" => Operation.StartsWith("GET ", StringComparison.Ordinal) ? Operation[4..] : "Medya bilgisi sorgulama",
        _ => "Servis isteği"
    };
}

public sealed record ServiceRequestPage(ServiceRequestEntry[] Entries, string? NextCursor, long Dropped);

public sealed class ServiceRequestLog(ILogger<ServiceRequestLog> logger)
{
    private readonly Channel<ServiceRequestEntry> _queue = Channel.CreateBounded<ServiceRequestEntry>(new BoundedChannelOptions(4096)
    {
        FullMode = BoundedChannelFullMode.Wait, SingleReader = true
    });
    private long _dropped;
    public long Dropped => Interlocked.Read(ref _dropped);
    public ChannelReader<ServiceRequestEntry> Reader => _queue.Reader;
    public void RecordDropped() => Interlocked.Increment(ref _dropped);

    public void Add(string direction, string service, string operation, int? status, string? reason,
        long elapsed, HttpContext? context = null)
    {
        var now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        var id = $"{now:D13}-{Guid.NewGuid():N}";
        var account = Guid.TryParse(context?.User.FindFirstValue(ClaimTypes.NameIdentifier), out var accountId) ? accountId : (Guid?)null;
        var roomValue = context?.Request.RouteValues.GetValueOrDefault("roomId");
        if (roomValue is null && context?.GetEndpoint()?.Metadata.GetMetadata<Microsoft.AspNetCore.Mvc.Controllers.ControllerActionDescriptor>()?.ControllerName
            is "Rooms" or "AdminRooms" or "AdminPublicRooms")
            roomValue = context.Request.RouteValues.GetValueOrDefault("id");
        var room = Guid.TryParse(roomValue?.ToString(), out var roomId) ? roomId : (Guid?)null;
        var entry = new ServiceRequestEntry(id, now, direction, service, operation,
            reason is not null || status is >= 400 ? "error" : status is >= 300 ? "redirect" : "success", status,
            reason ?? StatusReason(status), elapsed, context?.TraceIdentifier, account, room);
        if (!_queue.Writer.TryWrite(entry))
        {
            var dropped = Interlocked.Increment(ref _dropped);
            if ((dropped & (dropped - 1)) == 0)
                logger.LogWarning("Service request log queue full; {Count} records have been dropped.", dropped);
        }
    }

    public static string? StatusReason(int? status) => status switch
    {
        400 => "Geçersiz istek", 401 => "Kimlik doğrulama gerekli", 403 => "Yetki reddedildi",
        404 => "Kayıt veya servis bulunamadı", 408 => "İstek zaman aşımına uğradı",
        409 => "İşlem çakışması", 412 => "Ön koşul sağlanmadı; eşzamanlı işlemde yeniden deneme olabilir", 429 => "İstek sınırı aşıldı",
        >= 500 => "Sunucu veya servis hatası", >= 400 => "İstek reddedildi", _ => null
    };

    public static string ExceptionReason(Exception exception, CancellationToken token) => exception switch
    {
        OperationCanceledException when token.IsCancellationRequested => "İstek iptal edildi veya zaman aşımına uğradı",
        OperationCanceledException => "Servis zaman aşımına uğradı",
        HttpRequestException => "Servis bağlantısı kurulamadı",
        _ => "Beklenmeyen sunucu hatası"
    };
}

public sealed class ServiceRequestHandler(ServiceRequestLog log, IHttpContextAccessor accessor, string service) : DelegatingHandler
{
    private static readonly HashSet<string> FirebaseAreas = [
        "accounts", "rooms", "wallets", "moderation", "dailyGamePuzzles", "dailyGameAttempts",
        "activityAudit", "friendships", "friendRequests", "socialFeatures", "roomCards", "dailyGameDrafts"
    ];

    private string Operation(HttpRequestMessage request)
    {
        if (service == "YouTube") return $"{request.Method.Method} Video süresi ve bilgisi";
        if (service == "iyzico")
            return request.RequestUri?.AbsolutePath switch
            {
                "/payment/iyzipos/checkoutform/initialize/auth/ecom" => "POST Ödeme başlatma",
                "/payment/iyzipos/checkoutform/auth/ecom/detail" => "POST Ödeme sonucu sorgulama",
                _ => request.Method.Method
            };
        if (service == "Medya bilgisi (oEmbed)")
            return request.RequestUri?.Host switch
            {
                "www.youtube.com" => "GET YouTube medya bilgisi",
                "open.spotify.com" => "GET Spotify medya bilgisi",
                "soundcloud.com" => "GET SoundCloud medya bilgisi",
                "vimeo.com" => "GET Vimeo medya bilgisi",
                _ => request.Method.Method
            };
        if (service != "Firebase") return request.Method.Method;
        var area = request.RequestUri?.AbsolutePath.Split('/', StringSplitOptions.RemoveEmptyEntries).FirstOrDefault();
        return FirebaseAreas.Contains(area ?? "") ? $"{request.Method.Method} {area}" : $"{request.Method.Method} veritabanı";
    }

    protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
    {
        if (request.Options.TryGetValue(FirebaseRealtimeDatabase.SuppressServiceLog, out var suppressed) && suppressed)
            return await base.SendAsync(request, cancellationToken);
        var watch = Stopwatch.StartNew();
        try
        {
            var response = await base.SendAsync(request, cancellationToken);
            log.Add("outbound", service, Operation(request), (int)response.StatusCode, null, watch.ElapsedMilliseconds, accessor.HttpContext);
            return response;
        }
        catch (Exception exception)
        {
            log.Add("outbound", service, Operation(request), null,
                ServiceRequestLog.ExceptionReason(exception, cancellationToken), watch.ElapsedMilliseconds, accessor.HttpContext);
            throw;
        }
    }
}

public sealed class ServiceRequestLogWorker(ServiceRequestLog log, FirebaseRealtimeDatabase database,
    ILogger<ServiceRequestLogWorker> logger) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        await foreach (var first in log.Reader.ReadAllAsync(stoppingToken))
        {
            var batch = new List<ServiceRequestEntry> { first };
            await Task.Delay(TimeSpan.FromMilliseconds(100), stoppingToken);
            while (batch.Count < 100 && log.Reader.TryRead(out var entry)) batch.Add(entry);
            var updates = new Dictionary<string, object?>();
            foreach (var entry in batch)
            {
                var day = DateTimeOffset.FromUnixTimeMilliseconds(entry.Timestamp).ToString("yyyyMMdd", CultureInfo.InvariantCulture);
                updates[$"serviceRequestLog/{day}/all/{entry.Id}"] = entry;
                if (entry.Outcome == "error") updates[$"serviceRequestLog/{day}/errors/{entry.Id}"] = entry;
            }
            try { await database.PatchRootAsync(updates, stoppingToken); }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested) { throw; }
            catch (Exception exception)
            {
                logger.LogError("Could not persist {Count} service request records; error type {ErrorType}, HTTP status {Status}.",
                    batch.Count, exception.GetType().Name, (exception as HttpRequestException)?.StatusCode);
                foreach (var _ in batch) log.RecordDropped();
            }
        }
    }
}

public sealed class ServiceRequestStore(FirebaseRealtimeDatabase database, ServiceRequestLog log)
{
    public async Task<ServiceRequestPage> QueryAsync(DateOnly date, bool errorsOnly, string? cursor, CancellationToken token,
        string? direction = null, string? service = null, bool successOnly = false, Guid? accountId = null, Guid? roomId = null)
    {
        var today = DateOnly.FromDateTime(DateTime.UtcNow);
        if (date > today || date < today.AddDays(-29) ||
            cursor is not null && !Regex.IsMatch(cursor, @"^\d{13}-[0-9a-f]{32}$") ||
            direction is not (null or "inbound" or "outbound") ||
            service is not (null or "Uygulama sunucusu" or "Firebase" or "YouTube" or "iyzico" or "Web Push" or "Medya bilgisi (oEmbed)"))
            throw new ArgumentException("Geçersiz tarih veya sayfa anahtarı.");
        var path = $"serviceRequestLog/{date:yyyyMMdd}/{(errorsOnly ? "errors" : "all")}";
        var entries = new List<ServiceRequestEntry>();
        var before = cursor;
        var scanned = 0;
        var scanLimitReached = false;
        while (entries.Count < 101)
        {
            var rows = await database.GetLastByKeyAsync<ServiceRequestEntry>(path, 102, before, token);
            var ordered = rows.Where(row => row.Key != before).OrderByDescending(row => row.Key, StringComparer.Ordinal).ToArray();
            if (ordered.Length == 0) break;
            foreach (var row in ordered)
            {
                scanned++;
                if ((direction is null || row.Value.Direction == direction) && (service is null || row.Value.Service == service) &&
                    (!successOnly || row.Value.Outcome == "success") && (accountId is null || row.Value.AccountId == accountId) &&
                    (roomId is null || row.Value.RoomId == roomId))
                    entries.Add(row.Value);
                if (entries.Count == 101) break;
            }
            if (entries.Count == 101 || ordered.Length < (before is null ? 102 : 101)) break;
            before = ordered[^1].Key;
            if (scanned >= 5000) { scanLimitReached = true; break; }
        }
        return new ServiceRequestPage(entries.Take(100).ToArray(),
            entries.Count > 100 ? entries[99].Id : scanLimitReached ? before : null, log.Dropped);
    }

    public async Task DeleteExpiredAsync(CancellationToken token)
    {
        var cutoff = DateOnly.FromDateTime(DateTime.UtcNow).AddDays(-29);
        foreach (var key in await database.GetChildKeysAsync("serviceRequestLog", token))
            if (DateOnly.TryParseExact(key, "yyyyMMdd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var day) && day < cutoff)
                await database.DeleteAsync($"serviceRequestLog/{key}", token);
    }
}
