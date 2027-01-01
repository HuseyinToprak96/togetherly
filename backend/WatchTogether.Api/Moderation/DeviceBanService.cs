using System.Security.Claims;
using Microsoft.AspNetCore.SignalR;
using WatchTogether.Api.Authentication;
using WatchTogether.Api.Hubs;
using WatchTogether.Infrastructure.Persistence;

namespace WatchTogether.Api.Moderation;

public sealed record DeviceBanRecord(string DeviceHash, Guid TargetAccountId, Guid CreatedBy, string Reason, long CreatedAt);
public sealed record DeviceAccountBanRecord(Guid AccountId, string DeviceHash, string Reason, long CreatedAt, bool FromBannedDevice);
public sealed record LastDeviceRecord(Guid SessionId, string DeviceHash, long CreatedAt);
public sealed record DeviceConnection(Guid? AccountId, string DeviceHash, string Hub, HubCallerContext Context);

public sealed class DeviceBanService(FirebaseRealtimeDatabase db, IConfiguration configuration,
    IHubContext<RoomHub> roomHub, IHubContext<PrivateCallHub> callHub, ILogger<DeviceBanService> logger)
{
    public const string BlockedItem = "DeviceBan.AccountBlocked";
    private readonly ModerationService moderation = new(db, configuration);
    private readonly SemaphoreSlim gate = new(1, 1);
    private readonly Dictionary<string, DeviceConnection> connections = [];
    private Dictionary<string, DeviceBanRecord>? bans;
    private Dictionary<string, DeviceAccountBanRecord>? accounts;

    public static string? DeviceHash(HttpContext? context)
    {
        if (context is null) return null;
        var value = context.Request.Path.StartsWithSegments("/hubs")
            ? context.Request.Query["device"].ToString()
            : context.Request.Headers["X-Device-Id"].ToString();
        return value.Length == 64 && value.All(c => c is >= '0' and <= '9' or >= 'a' and <= 'f')
            ? SessionTokens.Hash(value) : null;
    }

    private async Task LoadAsync(CancellationToken ct)
    {
        if (bans is not null && accounts is not null) return;
        bans = await db.GetAsync<Dictionary<string, DeviceBanRecord>>("moderation/deviceBans", ct) ?? [];
        accounts = await db.GetAsync<Dictionary<string, DeviceAccountBanRecord>>("moderation/deviceAccountBans", ct) ?? [];
    }

    private async Task<bool> ProtectedAsync(Guid account, CancellationToken ct) =>
        await moderation.IsAdministratorAsync(account, ct) || await moderation.HasLegacyAdminAssignmentAsync(account, ct);

    public async Task<bool> AccountBlockedAsync(Guid account, CancellationToken ct)
    {
        await gate.WaitAsync(ct);
        try { await LoadAsync(ct); return accounts!.ContainsKey(account.ToString("N")); }
        finally { gate.Release(); }
    }

    public async Task<bool> DeviceBlockedAsync(string hash, CancellationToken ct, Guid? account = null)
    {
        await gate.WaitAsync(ct);
        try
        {
            await LoadAsync(ct);
            if (!bans!.ContainsKey(hash)) return false;
            if (account is { } id) await CheckVerifiedAsync(id, hash, ct);
            return true;
        }
        finally { gate.Release(); }
    }

    // Called only after credentials or an existing session have been verified.
    private async Task<bool> CheckVerifiedAsync(Guid account, string hash, CancellationToken ct)
    {
        if (accounts!.ContainsKey(account.ToString("N"))) return false;
        if (!bans!.TryGetValue(hash, out var ban)) return true;
        if (!await ProtectedAsync(account, ct))
        {
            var record = new DeviceAccountBanRecord(account, hash, ban.Reason, DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(), true);
            try { await db.PatchRootAsync(new Dictionary<string, object?> { [$"moderation/deviceAccountBans/{account:N}"] = record }, ct); }
            catch { bans = null; accounts = null; throw; }
            accounts[account.ToString("N")] = record;
            foreach (var connection in connections.Values.Where(connection => connection.AccountId == account))
                connection.Context.Abort();
        }
        return false;
    }

    public async Task<bool> CreateSessionAsync(Guid account, string hash, Func<Task<bool>> createSession, CancellationToken ct)
    {
        await gate.WaitAsync(ct);
        try
        {
            await LoadAsync(ct);
            if (!await CheckVerifiedAsync(account, hash, ct)) return false;
            if (!await createSession()) return false;
            var record = new LastDeviceRecord(Guid.NewGuid(), hash, DateTimeOffset.UtcNow.ToUnixTimeMilliseconds());
            await db.PatchRootAsync(new Dictionary<string, object?> { [$"moderation/accountLastDevice/{account:N}"] = record }, ct);
            return true;
        }
        finally { gate.Release(); }
    }

    public async Task<LastDeviceRecord?> LastDeviceAsync(Guid account, CancellationToken ct) =>
        await db.GetAsync<LastDeviceRecord>($"moderation/accountLastDevice/{account:N}", ct);

    public async Task<(DeviceBanRecord[], DeviceAccountBanRecord[])> ListAsync(CancellationToken ct)
    {
        await gate.WaitAsync(ct);
        try { await LoadAsync(ct); return (bans!.Values.ToArray(), accounts!.Values.ToArray()); }
        finally { gate.Release(); }
    }

    public async Task CreateAsync(Guid actor, Guid target, string actorHash, Guid expectedSession, string reason, CancellationToken ct)
    {
        List<DeviceConnection> affected;
        await gate.WaitAsync(ct);
        try
        {
            await LoadAsync(ct);
            var last = await LastDeviceAsync(target, ct);
            if (last is null || last.SessionId != expectedSession)
                throw new InvalidOperationException("Son giriş değişti veya cihaz bilgisi yok. Bilgiyi yenile.");
            if (actor == target || last.DeviceHash == actorHash || await ProtectedAsync(target, ct))
                throw new InvalidOperationException("Kendi cihazını veya yöneticiyi engelleyemezsin.");
            affected = connections.Values.Where(c => c.DeviceHash == last.DeviceHash).ToList();
            foreach (var id in affected.Select(c => c.AccountId).OfType<Guid>().Distinct())
                if (await ProtectedAsync(id, ct)) throw new InvalidOperationException("Yöneticinin kullandığı cihaz engellenemez.");
            if (bans!.ContainsKey(last.DeviceHash)) throw new InvalidOperationException("Bu cihaz zaten engellenmiş.");
            var now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
            var ban = new DeviceBanRecord(last.DeviceHash, target, actor, reason, now);
            var updates = new Dictionary<string, object?> { [$"moderation/deviceBans/{last.DeviceHash}"] = ban };
            var added = new List<DeviceAccountBanRecord>();
            var ids = affected.Select(c => c.AccountId).OfType<Guid>().Append(target).ToHashSet();
            foreach (var id in ids)
            {
                if (id != target && accounts!.ContainsKey(id.ToString("N"))) continue;
                var accountBan = new DeviceAccountBanRecord(id, last.DeviceHash, reason, now, id != target);
                updates[$"moderation/deviceAccountBans/{id:N}"] = accountBan;
                added.Add(accountBan);
            }
            affected = connections.Values.Where(c => c.DeviceHash == last.DeviceHash || c.AccountId is { } id && ids.Contains(id)).ToList();
            try { await db.PatchRootAsync(updates, ct); }
            catch { bans = null; accounts = null; foreach (var connection in affected) connection.Context.Abort(); throw; }
            bans.Add(last.DeviceHash, ban);
            foreach (var item in added) accounts![item.AccountId.ToString("N")] = item;
        }
        finally { gate.Release(); }
        await DisconnectAsync(affected);
    }

    public async Task<bool> RegisterAsync(HubCallerContext context, string hub, CancellationToken ct)
    {
        var hash = DeviceHash(context.GetHttpContext());
        if (hash is null) return false;
        var account = Guid.TryParse(context.User?.FindFirstValue(ClaimTypes.NameIdentifier), out var id) ? id : (Guid?)null;
        await gate.WaitAsync(ct);
        try
        {
            await LoadAsync(ct);
            if (account is { } current ? !await CheckVerifiedAsync(current, hash, ct) : bans!.ContainsKey(hash)) return false;
            connections[hub + ":" + context.ConnectionId] = new(account, hash, hub, context);
            return true;
        }
        finally { gate.Release(); }
    }

    public async Task UnregisterAsync(HubCallerContext context, string hub)
    {
        await gate.WaitAsync();
        try { connections.Remove(hub + ":" + context.ConnectionId); }
        finally { gate.Release(); }
    }

    private Task DisconnectAsync(IEnumerable<DeviceConnection> affected) => Task.WhenAll(affected.Select(async connection =>
    {
        try
        {
            using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(2));
            var clients = connection.Hub == nameof(RoomHub) ? roomHub.Clients : callHub.Clients;
            await clients.Client(connection.Context.ConnectionId).SendAsync("accessBlocked", "Uygulamaya erişimin engellendi.", timeout.Token);
        }
        catch (Exception exception) { logger.LogWarning(exception, "Could not notify blocked connection."); }
        finally { connection.Context.Abort(); }
    }));

    public async Task RemoveDeviceAsync(string hash, CancellationToken ct)
    {
        await gate.WaitAsync(ct);
        try { await LoadAsync(ct); await db.DeleteAsync($"moderation/deviceBans/{hash}", ct); bans!.Remove(hash); }
        catch { bans = null; accounts = null; throw; }
        finally { gate.Release(); }
    }

    public async Task RemoveAccountAsync(Guid account, CancellationToken ct)
    {
        await gate.WaitAsync(ct);
        try
        {
            await LoadAsync(ct);
            if (!accounts!.TryGetValue(account.ToString("N"), out var ban))
                throw new InvalidOperationException("Hesap banı bulunamadı.");
            var updates = new Dictionary<string, object?> { [$"moderation/deviceAccountBans/{account:N}"] = null };
            var removeDevice = !ban.FromBannedDevice &&
                bans!.TryGetValue(ban.DeviceHash, out var deviceBan) && deviceBan.TargetAccountId == account;
            if (removeDevice) updates[$"moderation/deviceBans/{ban.DeviceHash}"] = null;
            await db.PatchRootAsync(updates, ct);
            accounts.Remove(account.ToString("N"));
            if (removeDevice) bans!.Remove(ban.DeviceHash);
        }
        catch { bans = null; accounts = null; throw; }
        finally { gate.Release(); }
    }
}
