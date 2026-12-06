using Microsoft.EntityFrameworkCore;
using Microsoft.AspNetCore.RateLimiting;
using System.Threading.RateLimiting;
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
builder.Services.AddSignalR(o => o.MaximumReceiveMessageSize = 256 * 1024);
builder.Services.AddHttpClient("youtube-search", client => client.Timeout = TimeSpan.FromSeconds(8));
builder.Services.AddRateLimiter(options =>
{
    options.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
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
});

var allowedOrigins = builder.Configuration.GetSection("Cors:Origins").Get<string[]>() ?? ["http://localhost:5173"];
builder.Services.AddCors(o => o.AddDefaultPolicy(p => p.WithOrigins(allowedOrigins).AllowAnyHeader().AllowAnyMethod().AllowCredentials()));

var connection = builder.Configuration.GetConnectionString("DefaultConnection");
if (!string.IsNullOrWhiteSpace(connection)) builder.Services.AddDbContext<WatchTogetherDbContext>(o => o.UseSqlServer(connection));
else builder.Services.AddDbContext<WatchTogetherDbContext>(o => o.UseInMemoryDatabase("WatchTogether"));

builder.Services.AddScoped<IRoomService, RoomService>();
builder.Services.AddSingleton<RoomPresence>();

var oembedHttp = new HttpClient(new SocketsHttpHandler { PooledConnectionLifetime = TimeSpan.FromMinutes(10) });
oembedHttp.DefaultRequestHeaders.UserAgent.ParseAdd("Togetherly/1.0");
builder.Services.AddSingleton<IMediaProvider>(new OEmbedMediaProvider(oembedHttp, MediaProvider.YouTube, "https://www.youtube.com/oembed?format=json&url={0}", "youtube.com", "youtu.be"));
builder.Services.AddSingleton<IMediaProvider>(new OEmbedMediaProvider(oembedHttp, MediaProvider.Spotify, "https://open.spotify.com/oembed?url={0}", "spotify.com"));
builder.Services.AddSingleton<IMediaProvider>(new OEmbedMediaProvider(oembedHttp, MediaProvider.SoundCloud, "https://soundcloud.com/oembed?format=json&url={0}", "soundcloud.com"));
builder.Services.AddSingleton<IMediaProvider>(new OEmbedMediaProvider(oembedHttp, MediaProvider.Vimeo, "https://vimeo.com/api/oembed.json?url={0}", "vimeo.com"));
builder.Services.AddSingleton<IMediaProvider>(new PatternMediaProvider(MediaProvider.Netflix, "netflix.com"));
builder.Services.AddSingleton<IMediaProvider>(new PatternMediaProvider(MediaProvider.DisneyPlus, "disneyplus.com"));
builder.Services.AddSingleton<IMediaProvider>(new PatternMediaProvider(MediaProvider.Max, "max.com", "hbomax.com"));
builder.Services.AddSingleton<IMediaProvider>(new PatternMediaProvider(MediaProvider.PrimeVideo, "primevideo.com"));
builder.Services.AddSingleton<IMediaProvider>(new PatternMediaProvider(MediaProvider.Twitch, "twitch.tv"));

var app = builder.Build();

using (var scope = app.Services.CreateScope())
{
    scope.ServiceProvider.GetRequiredService<WatchTogetherDbContext>().Database.EnsureCreated();
}

app.UseCors();
app.UseRateLimiter();
if (app.Environment.IsDevelopment()) { app.UseSwagger(); app.UseSwaggerUI(); }
app.UseDefaultFiles();
app.UseStaticFiles();

app.MapGet("/health", () => Results.Ok(new { status = "ok", service = "watch-together-api" }));

// WebRTC ICE servers. Defaults to Google's free public STUN; add a free TURN (e.g. Metered/Open Relay) via configuration.
app.MapGet("/api/config/ice", (IConfiguration config) =>
{
    var servers = config.GetSection("Ice:Servers").Get<IceServer[]>();
    return Results.Ok(servers is { Length: > 0 } ? servers : [new IceServer(["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"], null, null)]);
});

app.MapControllers();
app.MapHub<WatchTogether.Api.Hubs.RoomHub>("/hubs/room");
app.MapFallbackToFile("index.html");
app.Run();

public sealed record IceServer(string[] Urls, string? Username, string? Credential);
