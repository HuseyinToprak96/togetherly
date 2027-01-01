using Microsoft.AspNetCore.RateLimiting;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.SignalR;
using Google.Apis.Auth.OAuth2;
using System.Text;
using System.Security.Claims;
using System.Diagnostics;
using System.Threading.RateLimiting;
using Microsoft.AspNetCore.Mvc.Controllers;
using WatchTogether.Api.Authentication;
using WatchTogether.Api.Moderation;
using WatchTogether.Api.Payments;
using WatchTogether.Api.Realtime;
using WatchTogether.Application.Contracts;
using WatchTogether.Application.Providers;
using WatchTogether.Domain.Entities;
using WatchTogether.Infrastructure;
using WatchTogether.Infrastructure.Persistence;
using WatchTogether.Infrastructure.Providers;

var builder = WebApplication.CreateBuilder(args);

builder.Services.AddControllers();
builder.Services.AddEndpointsApiExplorer();
builder.Services.AddSwaggerGen();
builder.Services.AddAuthentication("Session")
    .AddScheme<AuthenticationSchemeOptions, SessionAuthenticationHandler>("Session", _ => { });
builder.Services.AddAuthorization();
builder.Services.AddSignalR(o =>
{
    o.MaximumReceiveMessageSize = 256 * 1024;
    o.ClientTimeoutInterval = TimeSpan.FromSeconds(60);
    o.KeepAliveInterval = TimeSpan.FromSeconds(15);
    o.AddFilter<IpBanHubFilter>();
    o.AddFilter<ActivityAuditHubFilter>();
});
builder.Services.AddHttpContextAccessor();
builder.Services.AddSingleton<IpBanService>();
builder.Services.AddSingleton<ServiceRequestLog>();
builder.Services.AddSingleton<ServiceRequestStore>();
builder.Services.AddHostedService<ServiceRequestLogWorker>();
builder.Services.AddHttpClient("youtube-search", client => client.Timeout = TimeSpan.FromSeconds(8))
    .AddHttpMessageHandler(provider => new ServiceRequestHandler(provider.GetRequiredService<ServiceRequestLog>(),
        provider.GetRequiredService<IHttpContextAccessor>(), "YouTube"));
builder.Services.AddSingleton<YouTubeDurationPolicy>();
builder.Services.AddHttpClient<IyzicoCheckoutClient>()
    .AddHttpMessageHandler(provider => new ServiceRequestHandler(provider.GetRequiredService<ServiceRequestLog>(),
        provider.GetRequiredService<IHttpContextAccessor>(), "iyzico"));
builder.Services.AddRateLimiter(options =>
{
    options.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
    options.AddPolicy("push-subscriptions", context =>
        RateLimitPartition.GetFixedWindowLimiter(
            context.Connection.RemoteIpAddress?.ToString() ?? "unknown",
            _ => new FixedWindowRateLimiterOptions
            {
                PermitLimit = 40, Window = TimeSpan.FromMinutes(1), QueueLimit = 0, AutoReplenishment = true
            }));
    options.AddPolicy("youtube-search", context =>
        RateLimitPartition.GetFixedWindowLimiter(
            context.Connection.RemoteIpAddress?.ToString() ?? "unknown",
            _ => new FixedWindowRateLimiterOptions
            {
                AutoReplenishment = true,
                PermitLimit = 20,
                Window = TimeSpan.FromMinutes(1),
                QueueLimit = 0
            }));
    options.AddPolicy("account-auth", context =>
        RateLimitPartition.GetFixedWindowLimiter(
            context.Connection.RemoteIpAddress?.ToString() ?? "unknown",
            _ => new FixedWindowRateLimiterOptions
            {
                AutoReplenishment = true,
                PermitLimit = 10,
                Window = TimeSpan.FromMinutes(5),
                QueueLimit = 0
            }));
    options.AddPolicy("account-profile", context =>
        RateLimitPartition.GetFixedWindowLimiter(
            context.User.FindFirstValue(ClaimTypes.NameIdentifier) ?? context.Connection.RemoteIpAddress?.ToString() ?? "unknown",
            _ => new FixedWindowRateLimiterOptions
            {
                AutoReplenishment = true,
                PermitLimit = 120,
                Window = TimeSpan.FromMinutes(1),
                QueueLimit = 0
            }));
    options.AddPolicy("moderation-reports", context =>
        RateLimitPartition.GetFixedWindowLimiter(
            context.Connection.RemoteIpAddress?.ToString() ?? "unknown",
            _ => new FixedWindowRateLimiterOptions
            {
                AutoReplenishment = true,
                PermitLimit = 5,
                Window = TimeSpan.FromMinutes(1),
                QueueLimit = 0
            }));
    options.AddPolicy("friend-pokes", context =>
        RateLimitPartition.GetFixedWindowLimiter(
            context.Connection.RemoteIpAddress?.ToString() ?? "unknown",
            _ => new FixedWindowRateLimiterOptions
            {
                AutoReplenishment = true,
                PermitLimit = 20,
                Window = TimeSpan.FromMinutes(1),
                QueueLimit = 0
            }));
    options.AddPolicy("ui-activity", context =>
        RateLimitPartition.GetFixedWindowLimiter(
            context.User.FindFirstValue(ClaimTypes.NameIdentifier) ?? context.Connection.RemoteIpAddress?.ToString() ?? "unknown",
            _ => new FixedWindowRateLimiterOptions
            {
                PermitLimit = 240, Window = TimeSpan.FromMinutes(1), QueueLimit = 0, AutoReplenishment = true
            }));
});

var allowedOrigins = builder.Configuration.GetSection("Cors:Origins").Get<string[]>() ?? ["http://localhost:5173"];
builder.Services.AddCors(o => o.AddDefaultPolicy(p => p.WithOrigins(allowedOrigins).AllowAnyHeader().AllowAnyMethod().AllowCredentials()));

var firebaseUrl = builder.Configuration["Firebase:DatabaseUrl"];
if (string.IsNullOrWhiteSpace(firebaseUrl) ||
    !Uri.TryCreate(firebaseUrl, UriKind.Absolute, out var databaseUri) ||
    databaseUri.Scheme != Uri.UriSchemeHttps)
    throw new InvalidOperationException("Set Firebase:DatabaseUrl to your HTTPS Realtime Database URL.");
var serviceAccountBase64 = builder.Configuration["Firebase:ServiceAccountJsonBase64"];
if (string.IsNullOrWhiteSpace(serviceAccountBase64))
    throw new InvalidOperationException("Set Firebase:ServiceAccountJsonBase64 to the base64-encoded service account JSON.");

var serviceAccountJson = Encoding.UTF8.GetString(Convert.FromBase64String(serviceAccountBase64));
var firebaseCredential = CredentialFactory.FromJson<ServiceAccountCredential>(serviceAccountJson)
    .ToGoogleCredential()
    .CreateScoped(
        "https://www.googleapis.com/auth/userinfo.email",
        "https://www.googleapis.com/auth/firebase.database");
builder.Services.AddSingleton(firebaseCredential);
builder.Services.AddHttpClient<FirebaseRealtimeDatabase>()
    .AddHttpMessageHandler(provider => new ServiceRequestHandler(provider.GetRequiredService<ServiceRequestLog>(),
        provider.GetRequiredService<IHttpContextAccessor>(), "Firebase"));

builder.Services.AddScoped<IRoomService, RoomService>();
builder.Services.AddScoped<IPasswordHasher<Account>, PasswordHasher<Account>>();
builder.Services.AddScoped<UsernameRegistry>();
builder.Services.AddScoped<ModerationService>();
builder.Services.AddScoped<AdminRoomJoinRequestService>();
builder.Services.AddScoped<GameVisibilityService>();
builder.Services.AddScoped<Okey101SettingsService>();
builder.Services.AddScoped<MemoryMatchSettingsService>();
builder.Services.AddSingleton<Okey101MatchmakingService>();
builder.Services.AddScoped<AvatarVisibilityService>();
builder.Services.AddSingleton<RoomThemeService>();
builder.Services.AddScoped<TabooCardService>();
builder.Services.AddSingleton<RoomPresence>();
builder.Services.AddSingleton<DailyOwnerReturnScheduler>();
builder.Services.AddSingleton<ActivityAuditService>();
builder.Services.AddSingleton<GameAnalyticsService>();
builder.Services.AddSingleton<RoomUsageAnalyticsService>();
builder.Services.AddHostedService<ActivityAuditCleanupService>();
builder.Services.AddHostedService<RoomUsageAnalyticsSamplingService>();
builder.Services.AddHostedService<MemoryMatchTimeoutService>();
builder.Services.AddHostedService<ColorTurnTimeoutService>();
builder.Services.AddHostedService<PistiStartCountdownService>();
builder.Services.AddHostedService<RoomTournamentService>();
builder.Services.AddSingleton<PrivateCallRegistry>();
builder.Services.AddSingleton<SocialFeatureSettings>();
builder.Services.AddScoped<GoldWalletService>();
builder.Services.AddScoped<GoldWheelService>();
builder.Services.AddScoped<AdminDailyLoginNotifications>();
builder.Services.AddHostedService<GoldWheelRoundService>();
builder.Services.AddScoped<MeetingPointRoomService>();
builder.Services.AddScoped<DailyTaskService>();
builder.Services.AddHostedService<DailyTaskActivityService>();
builder.Services.AddScoped<DailyGameService>();
builder.Services.AddHostedService<DailyGameDraftScheduler>();
builder.Services.AddHostedService<DailyGamePrizeService>();
builder.Services.AddHostedService<DailyGameStreakReminderService>();
builder.Services.AddScoped<SocialOperations>();
builder.Services.AddScoped<WebPushService>();
builder.Services.AddHttpClient("web-push", client => client.Timeout = TimeSpan.FromSeconds(10))
    .AddHttpMessageHandler(provider => new ServiceRequestHandler(provider.GetRequiredService<ServiceRequestLog>(),
        provider.GetRequiredService<IHttpContextAccessor>(), "Web Push"))
    .ConfigurePrimaryHttpMessageHandler(() => new HttpClientHandler { AllowAutoRedirect = false });
builder.Services.AddSingleton<WebPushQueue>();
builder.Services.AddHostedService(provider => provider.GetRequiredService<WebPushQueue>());
builder.Services.AddScoped<RoomUsageService>();
builder.Services.AddScoped<CardRoomTimeExtensions>();
builder.Services.AddScoped<PairRoomTimeExtensions>();
builder.Services.AddScoped<RoomCardService>();
builder.Services.AddHostedService<RoomCardDistributionService>();
builder.Services.AddScoped<RoomCreationPayments>();
builder.Services.AddScoped<RoomActivityPayments>();
builder.Services.AddSingleton<PublicRoomBots>();
builder.Services.AddHostedService(provider => provider.GetRequiredService<PublicRoomBots>());
builder.Services.AddSingleton<PrivateRoomBots>();
builder.Services.AddHostedService(provider => provider.GetRequiredService<PrivateRoomBots>());
builder.Services.AddHostedService<RoomLifecycleService>();
builder.Services.AddHostedService<ChatReplyLifecycleService>();
builder.Services.AddHostedService<PrivateCallLifecycleService>();
builder.Services.AddHostedService<SocialOperationsLifecycleService>();
builder.Services.AddHostedService<MatchPaymentRecoveryService>();

builder.Services.AddHttpClient("oembed", client => client.DefaultRequestHeaders.UserAgent.ParseAdd("Togetherly/1.0"))
    .ConfigurePrimaryHttpMessageHandler(() => new SocketsHttpHandler { PooledConnectionLifetime = TimeSpan.FromMinutes(10) })
    .AddHttpMessageHandler(provider => new ServiceRequestHandler(provider.GetRequiredService<ServiceRequestLog>(),
        provider.GetRequiredService<IHttpContextAccessor>(), "Medya bilgisi (oEmbed)"));
builder.Services.AddSingleton<IMediaProvider>(provider => new OEmbedMediaProvider(provider.GetRequiredService<IHttpClientFactory>().CreateClient("oembed"), MediaProvider.YouTube, "https://www.youtube.com/oembed?format=json&url={0}", "youtube.com", "youtu.be"));
builder.Services.AddSingleton<IMediaProvider>(provider => new OEmbedMediaProvider(provider.GetRequiredService<IHttpClientFactory>().CreateClient("oembed"), MediaProvider.Spotify, "https://open.spotify.com/oembed?url={0}", "spotify.com"));
builder.Services.AddSingleton<IMediaProvider>(provider => new OEmbedMediaProvider(provider.GetRequiredService<IHttpClientFactory>().CreateClient("oembed"), MediaProvider.SoundCloud, "https://soundcloud.com/oembed?format=json&url={0}", "soundcloud.com"));
builder.Services.AddSingleton<IMediaProvider>(provider => new OEmbedMediaProvider(provider.GetRequiredService<IHttpClientFactory>().CreateClient("oembed"), MediaProvider.Vimeo, "https://vimeo.com/api/oembed.json?url={0}", "vimeo.com"));
builder.Services.AddSingleton<IMediaProvider>(new PatternMediaProvider(MediaProvider.Netflix, "netflix.com"));
builder.Services.AddSingleton<IMediaProvider>(new PatternMediaProvider(MediaProvider.DisneyPlus, "disneyplus.com"));
builder.Services.AddSingleton<IMediaProvider>(new PatternMediaProvider(MediaProvider.Max, "max.com", "hbomax.com"));
builder.Services.AddSingleton<IMediaProvider>(new PatternMediaProvider(MediaProvider.PrimeVideo, "primevideo.com"));
builder.Services.AddSingleton<IMediaProvider>(new PatternMediaProvider(MediaProvider.Twitch, "twitch.tv"));

var app = builder.Build();

app.UseRouting();
app.UseCors();
app.UseAuthentication();
app.Use(async (context, next) =>
{
    var bans = context.RequestServices.GetRequiredService<IpBanService>();
    if (!bans.Enabled || (!context.Request.Path.StartsWithSegments("/api") &&
        !context.Request.Path.StartsWithSegments("/hubs")))
    {
        await next();
        return;
    }
    var address = bans.ResolveAddress(context);
    if (address is null)
    {
        context.Response.StatusCode = StatusCodes.Status503ServiceUnavailable;
        await context.Response.WriteAsJsonAsync(new { detail = "Bağlantı adresi doğrulanamadı." });
        return;
    }
    var action = context.GetEndpoint()?.Metadata.GetMetadata<ControllerActionDescriptor>();
    if (action is { ControllerName: "Auth", ActionName: "Login" })
    {
        await next();
        return;
    }
    if (context.Items.ContainsKey(IpBanService.AccountBlockedItem))
    {
        context.Response.StatusCode = StatusCodes.Status403Forbidden;
        await context.Response.WriteAsJsonAsync(new { code = "access_blocked", detail = "Bu hesabın uygulamaya erişimi engellendi." });
        return;
    }
    var accountId = Guid.TryParse(context.User.FindFirstValue(ClaimTypes.NameIdentifier), out var id) ? id : (Guid?)null;
    if (await bans.CheckIpAsync(address, accountId, context.RequestAborted))
    {
        context.Response.StatusCode = StatusCodes.Status403Forbidden;
        await context.Response.WriteAsJsonAsync(new { code = "access_blocked", detail = "Bu ağdan uygulamaya erişim engellendi." });
        return;
    }
    await next();
});
app.Use(async (context, next) =>
{
    var action = context.GetEndpoint()?.Metadata.GetMetadata<ControllerActionDescriptor>();
    var logRequest = action is not null &&
        !context.Request.Path.StartsWithSegments("/api/activity/ui");
    var logServiceRequest = action is not null && logRequest &&
        !context.Request.Path.StartsWithSegments("/api/admin/service-requests");
    var timer = Stopwatch.StartNew();
    var failed = false;
    try { await next(); }
    catch { failed = true; throw; }
    finally
    {
        if (logServiceRequest)
            context.RequestServices.GetRequiredService<ServiceRequestLog>().Add(
                "inbound", "Uygulama sunucusu", $"{context.Request.Method} {action!.ControllerName}.{action.ActionName}",
                failed ? 500 : context.Response.StatusCode, failed ? "Beklenmeyen sunucu hatası" : null,
                timer.ElapsedMilliseconds, context);
        if (!failed && context.Response.StatusCode < 400 &&
            context.Request.Path.Equals("/api/social/features", StringComparison.OrdinalIgnoreCase) &&
            Guid.TryParse(context.User.FindFirstValue(ClaimTypes.NameIdentifier), out var activeAccountId))
        {
            try { await context.RequestServices.GetRequiredService<RoomCardService>().RecordActivityAsync(activeAccountId); }
            catch (Exception exception)
            {
                context.RequestServices.GetRequiredService<ILogger<RoomCardService>>()
                    .LogError(exception, "Could not record room card activity.");
            }
        }
        if (logRequest && (context.Request.Method is not "GET" || failed || context.Response.StatusCode >= 400))
        {
            var user = context.User;
            var accountId = Guid.TryParse(user.FindFirstValue(ClaimTypes.NameIdentifier), out var account) ? account : (Guid?)null;
            var roomValue = context.Request.RouteValues.GetValueOrDefault("roomId");
            if (roomValue is null && action!.ControllerName is "Rooms" or "AdminRooms" or "AdminPublicRooms")
                roomValue = context.Request.RouteValues.GetValueOrDefault("id");
            var roomId = Guid.TryParse(roomValue?.ToString(), out var id) ? id : (Guid?)null;
            var presence = context.RequestServices.GetRequiredService<RoomPresence>();
            var roomName = roomId is { } room ? presence.ForRoom(room)?.Name : null;
            var status = failed ? 500 : context.Response.StatusCode;
            await context.RequestServices.GetRequiredService<ActivityAuditService>().RecordAsync(
                accountId, user.FindFirstValue(ClaimTypes.Name), roomId, roomName, "http",
                $"{context.Request.Method} {action!.ControllerName}.{action.ActionName}", status >= 400 ? "error" : "success", status);
        }
    }
});
app.UseRateLimiter();
app.UseAuthorization();
if (app.Environment.IsDevelopment()) { app.UseSwagger(); app.UseSwaggerUI(); }
app.Use(async (context, next) =>
{
    if (context.Request.Path.StartsWithSegments("/admin"))
        context.Response.Headers["X-Robots-Tag"] = "noindex, nofollow";
    await next();
});
app.UseDefaultFiles();
var staticFileOptions = WatchTogether.Api.StaticFileCaching.CreateOptions();
app.UseStaticFiles(staticFileOptions);

app.MapGet("/health", () => Results.Ok(new { status = "ok", service = "watch-together-api" }));

// WebRTC ICE servers. Defaults to Google's free public STUN; add a free TURN (e.g. Metered/Open Relay) via configuration.
app.MapGet("/api/config/ice", (IConfiguration config) =>
{
    var servers = config.GetSection("Ice:Servers").Get<IceServer[]>();
    return Results.Ok(servers is { Length: > 0 } ? servers : [new IceServer(["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"], null, null)]);
});

app.MapControllers();
app.MapHub<WatchTogether.Api.Hubs.RoomHub>("/hubs/room");
app.MapHub<WatchTogether.Api.Hubs.PrivateCallHub>("/hubs/private-call");
app.MapFallbackToFile("index.html", staticFileOptions);
app.Run();

public sealed record IceServer(string[] Urls, string? Username, string? Credential);
