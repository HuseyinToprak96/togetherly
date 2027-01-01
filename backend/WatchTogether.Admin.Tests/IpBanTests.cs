using System.Net;
using System.Security.Claims;
using Google.Apis.Auth.OAuth2;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Http.Connections.Features;
using Microsoft.AspNetCore.Http.Features;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.SignalR;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging.Abstractions;
using WatchTogether.Api.Controllers;
using WatchTogether.Api.Hubs;
using WatchTogether.Api.Moderation;
using WatchTogether.Infrastructure.Persistence;

static class IpBanTests
{
    public static async Task Run()
    {
        var admin = Guid.NewGuid();
        var target = Guid.NewGuid();
        var other = Guid.NewGuid();
        var config = new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?>
        {
            ["Firebase:DatabaseUrl"] = "https://example.invalid",
            ["IpBans:Enabled"] = "true",
            ["IpBans:TrustedProxies:0"] = "10.1.1.1",
            ["Moderation:AdminAccountIds:0"] = admin.ToString()
        }).Build();
        var fake = new FakeFirebase();
        var db = new FirebaseRealtimeDatabase(new HttpClient(fake), GoogleCredential.FromAccessToken("test"), config);
        var services = new ServiceCollection();
        services.AddLogging();
        services.AddSignalR();
        services.AddSingleton<Microsoft.Extensions.Hosting.IHostApplicationLifetime, TestApplicationLifetime>();
        services.AddSingleton<IConfiguration>(config);
        services.AddSingleton(db);
        services.AddScoped<ModerationService>();
        services.AddSingleton<IpBanService>();
        using (var provider = services.BuildServiceProvider(new ServiceProviderOptions { ValidateScopes = true, ValidateOnBuild = true }))
            Assert(provider.GetRequiredService<IpBanService>().Enabled, "singleton resolves with scoped dependency validation enabled");
        IpBanService CreateService() => new(db, config, new ProxyRoomHubContext(new FailingProxy()),
            new TestPrivateCallHubContext(), NullLogger<IpBanService>.Instance);
        var bans = CreateService();
        var request = Request("10.1.1.1", "9.9.9.9, 8.8.8.8");
        Assert(bans.ResolveAddress(request)?.ToString() == "8.8.8.8", "untrusted left forwarded values cannot spoof a client");
        Assert(bans.ResolveAddress(Request("10.1.1.2", "8.8.8.8")) is null, "unknown proxy is rejected");
        Assert(bans.ResolveAddress(Request("10.1.1.1", "8.8.8.8, invalid")) is null, "invalid forwarding chain is rejected");
        Assert(bans.ResolveAddress(Request("10.1.1.1", "192.0.2.1")) is null, "reserved addresses are rejected");
        Assert(bans.ResolveAddress(Request("10.1.1.1", "::ffff:8.8.8.8"))?.ToString() == "8.8.8.8", "mapped addresses are normalized");
        Assert(bans.ResolveAddress(Request("10.1.1.1", "2001:4860:4860::8888")) is not null, "public IPv6 is supported");

        var one = new BanContext("one", target, "8.8.8.8");
        var second = new BanContext("two", target, "1.1.1.1");
        var shared = new BanContext("shared", other, "8.8.8.8");
        var guest = new BanContext("guest", null, "8.8.8.8");
        foreach (var connection in new[] { one, second, shared, guest })
            Assert(await bans.RegisterAsync(connection, nameof(RoomHub), default), "connection registered");
        try
        {
            await bans.CreateAsync(admin, target, IPAddress.Parse("8.8.8.8"), IPAddress.Parse("8.8.8.8"), "reason", default);
            throw new Exception("Own network ban unexpectedly succeeded");
        }
        catch (InvalidOperationException) { }
        var adminConnection = new BanContext("admin", admin, "8.8.8.8");
        Assert(await bans.RegisterAsync(adminConnection, nameof(RoomHub), default), "admin connection registered");
        try
        {
            await bans.CreateAsync(admin, target, IPAddress.Parse("9.9.9.9"), IPAddress.Parse("8.8.8.8"), "reason", default);
            throw new Exception("Admin network ban unexpectedly succeeded");
        }
        catch (InvalidOperationException) { }
        await bans.UnregisterAsync(adminConnection, nameof(RoomHub));
        await bans.CreateAsync(admin, target, IPAddress.Parse("9.9.9.9"), IPAddress.Parse("8.8.8.8"), "test reason", default);
        Assert(one.Aborted && second.Aborted && shared.Aborted && guest.Aborted,
            "all matching IP and account connections abort even if notifications fail");
        Assert(await bans.IsAccountBannedAsync(target) && await bans.IsAccountBannedAsync(other), "shared accounts are banned");
        var later = Guid.NewGuid();
        var laterConnection = new BanContext("later", later, "1.1.1.1");
        Assert(await bans.RegisterAsync(laterConnection, nameof(RoomHub), default), "other network session registered");
        Assert(await bans.CheckIpAsync(IPAddress.Parse("8.8.8.8"), later), "banned IP is denied");
        Assert(await bans.IsAccountBannedAsync(later) && laterConnection.Aborted, "verified account using banned IP is banned and disconnected elsewhere");
        var racingAccount = Guid.NewGuid();
        var racingConnection = new BanContext("race", racingAccount, "8.8.8.8");
        Assert(!await bans.RegisterAsync(racingConnection, nameof(RoomHub), default) &&
            await bans.IsAccountBannedAsync(racingAccount), "connection racing with ban is rejected and account is banned");
        var retryAccount = Guid.NewGuid();
        var retryConnection = new BanContext("retry", retryAccount, "1.1.1.1");
        Assert(await bans.RegisterAsync(retryConnection, nameof(RoomHub), default), "retry account connected");
        fake.FailNextPatch = true;
        try
        {
            await bans.CheckIpAsync(IPAddress.Parse("8.8.8.8"), retryAccount);
            throw new Exception("Firebase failure was hidden");
        }
        catch (HttpRequestException) { }
        Assert(retryConnection.Aborted && !await bans.IsAccountBannedAsync(retryAccount),
            "uncertain write aborts connections and reloads persisted state");
        Assert(await bans.CheckIpAsync(IPAddress.Parse("8.8.8.8"), retryAccount) &&
            await bans.IsAccountBannedAsync(retryAccount), "account ban can be retried after a failed write");
        var reloaded = CreateService();
        Assert(await reloaded.IsAccountBannedAsync(later), "account bans persist after restart");
        await reloaded.RemoveIpAsync(IPAddress.Parse("8.8.8.8"), default);
        Assert(!await reloaded.CheckIpAsync(IPAddress.Parse("8.8.8.8"), null) &&
            await reloaded.IsAccountBannedAsync(later), "IP removal leaves account bans intact");
        await reloaded.RemoveAccountAsync(later, default);
        Assert(!await reloaded.IsAccountBannedAsync(later), "account bans can be removed separately");

        var controller = new AdminIpBansController(bans, new ModerationService(db, config))
        { ControllerContext = new ControllerContext { HttpContext = new DefaultHttpContext { User = Principal(target) } } };
        Assert(await controller.List(default) is ForbidResult, "non-primary administrator cannot manage IP bans");
    }

    private static void Assert(bool condition, string message)
    {
        if (!condition) throw new Exception($"IP ban test failed: {message}");
        Console.WriteLine($"PASS IP ban: {message}");
    }
    private static ClaimsPrincipal Principal(Guid id) =>
        new(new ClaimsIdentity([new Claim(ClaimTypes.NameIdentifier, id.ToString())], "test"));
    private static DefaultHttpContext Request(string remote, string forwarded)
    {
        var context = new DefaultHttpContext();
        context.Connection.RemoteIpAddress = IPAddress.Parse(remote);
        context.Request.Headers["X-Forwarded-For"] = forwarded;
        return context;
    }
    private sealed class FailingProxy : IClientProxy
    {
        public Task SendCoreAsync(string method, object?[] args, CancellationToken cancellationToken = default) =>
            Task.FromException(new InvalidOperationException("test notification failure"));
    }
    private sealed class ContextFeature(HttpContext context) : IHttpContextFeature
    {
        public HttpContext? HttpContext { get; set; } = context;
    }
    private sealed class BanContext : HubCallerContext
    {
        public BanContext(string id, Guid? account, string address)
        {
            ConnectionId = id;
            User = account is { } value ? Principal(value) : null;
            Features.Set<IHttpContextFeature>(new ContextFeature(Request("10.1.1.1", address)));
        }
        public bool Aborted { get; private set; }
        public override string ConnectionId { get; }
        public override string? UserIdentifier => null;
        public override ClaimsPrincipal? User { get; }
        public override IDictionary<object, object?> Items { get; } = new Dictionary<object, object?>();
        public override IFeatureCollection Features { get; } = new FeatureCollection();
        public override CancellationToken ConnectionAborted => CancellationToken.None;
        public override void Abort() => Aborted = true;
    }
}
