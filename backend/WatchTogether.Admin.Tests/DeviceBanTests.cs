using Google.Apis.Auth.OAuth2;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Http.Connections.Features;
using Microsoft.AspNetCore.Http.Features;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.SignalR;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging.Abstractions;
using System.Security.Claims;
using WatchTogether.Api.Authentication;
using WatchTogether.Api.Controllers;
using WatchTogether.Api.Hubs;
using WatchTogether.Api.Moderation;
using WatchTogether.Infrastructure.Persistence;

static class DeviceBanTests
{
    public static async Task Run()
    {
        var admin = Guid.NewGuid();
        var target = Guid.NewGuid();
        var other = Guid.NewGuid();
        var config = new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?>
        {
            ["Firebase:DatabaseUrl"] = "https://example.invalid",
            ["Moderation:AdminAccountIds:0"] = admin.ToString()
        }).Build();
        var db = new FirebaseRealtimeDatabase(new HttpClient(new FakeFirebase()), GoogleCredential.FromAccessToken("test"), config);
        DeviceBanService NewService() => new(db, config, new TestHubContext(), new TestPrivateCallHubContext(), NullLogger<DeviceBanService>.Instance);
        var service = NewService();
        var context = new DefaultHttpContext();
        context.Request.Headers["X-Device-Id"] = new string('b', 64);
        var hash = DeviceBanService.DeviceHash(context)!;
        var otherHash = SessionTokens.Hash(new string('c', 64));
        Assert(await service.CreateSessionAsync(target, hash, () => Task.FromResult(true), default), "session recorded");
        var old = (await service.LastDeviceAsync(target, default))!;
        Assert(await service.CreateSessionAsync(target, hash, () => Task.FromResult(true), default), "newer session recorded");
        var latest = (await service.LastDeviceAsync(target, default))!;
        var targetConnection = new Context("target", target, new string('b', 64));
        var otherConnection = new Context("target-other-device", target, new string('c', 64));
        var guestConnection = new Context("guest", null, new string('b', 64));
        Assert(await service.RegisterAsync(targetConnection, nameof(RoomHub), default) &&
            await service.RegisterAsync(otherConnection, nameof(RoomHub), default) &&
            await service.RegisterAsync(guestConnection, nameof(RoomHub), default), "active connections registered");
        try { await service.CreateAsync(admin, target, otherHash, old.SessionId, "test reason", default); throw new Exception("Stale session accepted"); }
        catch (InvalidOperationException) { }
        try { await service.CreateAsync(admin, target, hash, latest.SessionId, "test reason", default); throw new Exception("Own device accepted"); }
        catch (InvalidOperationException) { }
        await service.CreateAsync(admin, target, otherHash, latest.SessionId, "test reason", default);
        Assert(await service.DeviceBlockedAsync(hash, default) && await service.AccountBlockedAsync(target, default) &&
            targetConnection.Aborted && otherConnection.Aborted && guestConnection.Aborted,
            "device and target account banned and all their active connections are closed");
        var callbackInvoked = false;
        Assert(!await service.CreateSessionAsync(other, hash, () => { callbackInvoked = true; return Task.FromResult(true); }, default) &&
            !callbackInvoked && await service.AccountBlockedAsync(other, default), "verified login from banned device bans the other account");
        var reloaded = NewService();
        Assert(await reloaded.DeviceBlockedAsync(hash, default) && await reloaded.AccountBlockedAsync(other, default), "bans persist after restart");
        await reloaded.RemoveAccountAsync(other, default);
        Assert(await reloaded.DeviceBlockedAsync(hash, default) && !await reloaded.AccountBlockedAsync(other, default),
            "unbanning an account banned by a device leaves the device ban intact");
        Assert(!await reloaded.CreateSessionAsync(other, hash, () => Task.FromResult(true), default) &&
            await reloaded.AccountBlockedAsync(other, default), "using the still-banned device bans that account again");
        await reloaded.RemoveAccountAsync(target, default);
        Assert(!await reloaded.DeviceBlockedAsync(hash, default) && !await reloaded.AccountBlockedAsync(target, default) &&
            await reloaded.AccountBlockedAsync(other, default), "account unban also removes related device ban but preserves other accounts");
        await reloaded.RemoveAccountAsync(other, default);
        await reloaded.CreateAsync(admin, target, otherHash, latest.SessionId, "first ban", default);
        await reloaded.RemoveDeviceAsync(hash, default);
        Assert(await reloaded.CreateSessionAsync(other, hash, () => Task.FromResult(true), default), "other account can use unbanned device");
        var otherLast = (await reloaded.LastDeviceAsync(other, default))!;
        await reloaded.CreateAsync(admin, other, otherHash, otherLast.SessionId, "second ban", default);
        await reloaded.RemoveAccountAsync(target, default);
        Assert(await reloaded.DeviceBlockedAsync(hash, default) && await reloaded.AccountBlockedAsync(other, default),
            "removing an older target ban does not remove a later device ban");
        var controller = new AdminDeviceBansController(service, new ModerationService(db, config))
        { ControllerContext = new ControllerContext { HttpContext = new DefaultHttpContext
        { User = new ClaimsPrincipal(new ClaimsIdentity([new Claim(ClaimTypes.NameIdentifier, other.ToString())], "test")) } } };
        Assert(await controller.List(default) is ForbidResult &&
            await controller.LastDevice(target, default) is ForbidResult &&
            await controller.Create(new CreateDeviceBanRequest(target, latest.SessionId, "reason"), default) is ForbidResult,
            "only primary admins can inspect or create device bans");
    }

    private static void Assert(bool condition, string message)
    {
        if (!condition) throw new Exception($"Device ban test failed: {message}");
        Console.WriteLine($"PASS device ban: {message}");
    }

    private sealed class ContextFeature(HttpContext context) : IHttpContextFeature
    {
        public HttpContext? HttpContext { get; set; } = context;
    }

    private sealed class Context : HubCallerContext
    {
        public Context(string id, Guid? account, string device)
        {
            ConnectionId = id;
            User = account is { } value
                ? new ClaimsPrincipal(new ClaimsIdentity([new Claim(ClaimTypes.NameIdentifier, value.ToString())], "test"))
                : null;
            var http = new DefaultHttpContext();
            http.Request.Path = "/hubs/room";
            http.Request.QueryString = new QueryString("?device=" + device);
            Features.Set<IHttpContextFeature>(new ContextFeature(http));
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
