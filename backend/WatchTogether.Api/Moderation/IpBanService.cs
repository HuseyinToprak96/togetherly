using System.Net;
using System.Security.Claims;
using Microsoft.AspNetCore.SignalR;
using WatchTogether.Api.Hubs;
using WatchTogether.Infrastructure.Persistence;

namespace WatchTogether.Api.Moderation;

public sealed record IpBanRecord(string Address, Guid TargetAccountId, Guid CreatedBy, string Reason, long CreatedAt);
public sealed record IpAccountBanRecord(Guid AccountId, string Address, string Reason, long CreatedAt, bool FromBannedIp);
public sealed record ActiveIpConnection(Guid? AccountId, string Address, string Hub, HubCallerContext Context);

public sealed class IpBanService(
    FirebaseRealtimeDatabase db, IConfiguration configuration,
    IHubContext<RoomHub> roomHub, IHubContext<PrivateCallHub> callHub, ILogger<IpBanService> logger)
{
    public const string AccountBlockedItem = "IpBan.AccountBlocked";
    private readonly ModerationService moderation = new(db, configuration);
    private readonly SemaphoreSlim _gate = new(1, 1);
    private readonly Dictionary<string, ActiveIpConnection> _connections = new();
    private Dictionary<string, IpBanRecord>? _bans;
    private Dictionary<string, IpAccountBanRecord>? _accountBans;

    public bool Enabled => configuration.GetValue<bool>("IpBans:Enabled");
    private async Task<bool> IsProtectedAdminAsync(Guid accountId, CancellationToken cancellationToken) =>
        await moderation.IsAdministratorAsync(accountId, cancellationToken) ||
        await moderation.HasLegacyAdminAssignmentAsync(accountId, cancellationToken);

    public IPAddress? ResolveAddress(HttpContext? context)
    {
        if (!Enabled || context?.Connection.RemoteIpAddress is not { } remote) return null;
        var trusted = configuration.GetSection("IpBans:TrustedProxies").Get<string[]>() ?? [];
        var proxies = new HashSet<IPAddress>();
        foreach (var value in trusted)
        {
            if (!IPAddress.TryParse(value, out var address)) return null;
            proxies.Add(Normalize(address));
        }
        if (proxies.Count == 0 || !proxies.Contains(Normalize(remote))) return null;
        var values = context.Request.Headers["X-Forwarded-For"].ToString().Split(',');
        if (values.Length == 0 || values.Length > 20) return null;
        for (var index = values.Length - 1; index >= 0; index--)
        {
            if (!IPAddress.TryParse(values[index].Trim(), out var parsed)) return null;
            var address = Normalize(parsed);
            if (!proxies.Contains(address)) return IsPublic(address) ? address : null;
        }
        return null;
    }

    private static IPAddress Normalize(IPAddress address) => address.IsIPv4MappedToIPv6 ? address.MapToIPv4() : address;
    private static bool IsPublic(IPAddress address)
    {
        if (IPAddress.IsLoopback(address) || address.Equals(IPAddress.Any) || address.Equals(IPAddress.IPv6Any) ||
            address.IsIPv6LinkLocal || address.IsIPv6SiteLocal || address.IsIPv6Multicast) return false;
        var bytes = address.GetAddressBytes();
        if (bytes.Length == 16)
            return (bytes[0] & 0xe0) == 0x20 &&
                   !(bytes[0] == 0x20 && bytes[1] == 0x01 && bytes[2] == 0x0d && bytes[3] == 0xb8);
        return bytes[0] != 0 && bytes[0] != 10 && bytes[0] != 127 && bytes[0] < 224 &&
               !(bytes[0] == 169 && bytes[1] == 254) &&
               !(bytes[0] == 172 && bytes[1] is >= 16 and <= 31) &&
               !(bytes[0] == 192 && bytes[1] == 168) &&
               !(bytes[0] == 192 && bytes[1] == 0 && bytes[2] is 0 or 2) &&
               !(bytes[0] == 192 && bytes[1] == 88 && bytes[2] == 99) &&
               !(bytes[0] == 198 && bytes[1] is 18 or 19) &&
               !(bytes[0] == 198 && bytes[1] == 51 && bytes[2] == 100) &&
               !(bytes[0] == 203 && bytes[1] == 0 && bytes[2] == 113) &&
               !(bytes[0] == 100 && bytes[1] is >= 64 and <= 127);
    }

    private static string Key(IPAddress address) => Convert.ToHexString(Normalize(address).GetAddressBytes());
    private async Task LoadAsync(CancellationToken cancellationToken)
    {
        if (_bans is not null && _accountBans is not null) return;
        var bans = await db.GetAsync<Dictionary<string, IpBanRecord>>("moderation/ipBans", cancellationToken) ?? [];
        var accounts = await db.GetAsync<Dictionary<string, IpAccountBanRecord>>("moderation/ipAccountBans", cancellationToken) ?? [];
        _bans = bans;
        _accountBans = accounts;
    }

    public async Task<bool> IsAccountBannedAsync(Guid accountId, CancellationToken cancellationToken = default)
    {
        if (!Enabled) return false;
        await _gate.WaitAsync(cancellationToken);
        try { await LoadAsync(cancellationToken); return _accountBans!.ContainsKey(accountId.ToString("N")); }
        finally { _gate.Release(); }
    }

    public async Task<bool> CheckIpAsync(IPAddress address, Guid? accountId, CancellationToken cancellationToken = default)
    {
        if (!Enabled) return false;
        List<ActiveIpConnection> affected = [];
        bool blocked;
        await _gate.WaitAsync(cancellationToken);
        try
        {
            await LoadAsync(cancellationToken);
            if (!_bans!.TryGetValue(Key(address), out var ban)) return false;
            blocked = true;
            if (accountId is { } id && !_accountBans!.ContainsKey(id.ToString("N")) &&
                !await IsProtectedAdminAsync(id, cancellationToken))
            {
                var accountBan = new IpAccountBanRecord(id, ban.Address, ban.Reason, DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(), true);
                affected = _connections.Values.Where(connection => connection.AccountId == id).ToList();
                try
                {
                    await db.PatchRootAsync(new Dictionary<string, object?> { [$"moderation/ipAccountBans/{id:N}"] = accountBan }, cancellationToken);
                }
                catch
                {
                    InvalidateAndAbort(affected);
                    throw;
                }
                _accountBans[id.ToString("N")] = accountBan;
            }
        }
        finally { _gate.Release(); }
        await DisconnectAsync(affected);
        return blocked;
    }

    public async Task<bool> RegisterAsync(HubCallerContext context, string hub, CancellationToken cancellationToken)
    {
        if (!Enabled) return true;
        var address = ResolveAddress(context.GetHttpContext());
        if (address is null) return false;
        var accountId = Guid.TryParse(context.User?.FindFirstValue(ClaimTypes.NameIdentifier), out var id) ? id : (Guid?)null;
        var blockedIp = false;
        await _gate.WaitAsync(cancellationToken);
        try
        {
            await LoadAsync(cancellationToken);
            blockedIp = _bans!.ContainsKey(Key(address));
            if (blockedIp || accountId is { } account && _accountBans!.ContainsKey(account.ToString("N")))
                return false;
            _connections[hub + ":" + context.ConnectionId] = new(accountId, address.ToString(), hub, context);
            return true;
        }
        finally
        {
            _gate.Release();
            if (blockedIp) await CheckIpAsync(address, accountId, cancellationToken);
        }
    }

    public async Task UnregisterAsync(HubCallerContext context, string hub)
    {
        await _gate.WaitAsync();
        try { _connections.Remove(hub + ":" + context.ConnectionId); }
        finally { _gate.Release(); }
    }

    public async Task<string[]> GetAddressesAsync(Guid accountId, CancellationToken cancellationToken)
    {
        await _gate.WaitAsync(cancellationToken);
        try { return _connections.Values.Where(connection => connection.AccountId == accountId)
                .Select(connection => connection.Address).Distinct(StringComparer.Ordinal).ToArray(); }
        finally { _gate.Release(); }
    }

    public async Task<(IpBanRecord[] Ips, IpAccountBanRecord[] Accounts)> ListAsync(CancellationToken cancellationToken)
    {
        await _gate.WaitAsync(cancellationToken);
        try { await LoadAsync(cancellationToken); return (_bans!.Values.ToArray(), _accountBans!.Values.ToArray()); }
        finally { _gate.Release(); }
    }

    public async Task CreateAsync(Guid actor, Guid target, IPAddress actorAddress, IPAddress address, string reason, CancellationToken cancellationToken)
    {
        var key = Key(address);
        List<ActiveIpConnection> affected;
        await _gate.WaitAsync(cancellationToken);
        try
        {
            await LoadAsync(cancellationToken);
            if (actor == target || Normalize(actorAddress).Equals(Normalize(address)) ||
                await IsProtectedAdminAsync(target, cancellationToken))
                throw new InvalidOperationException("Kendi ağını veya yönetici hesabını engelleyemezsin.");
            affected = _connections.Values.Where(connection => connection.Address == address.ToString()).ToList();
            if (!affected.Any(connection => connection.AccountId == target))
                throw new InvalidOperationException("Kişi artık bu IP ile bağlı değil.");
            foreach (var account in affected.Select(connection => connection.AccountId).OfType<Guid>().Distinct())
                if (await IsProtectedAdminAsync(account, cancellationToken))
                    throw new InvalidOperationException("Bir yöneticinin bağlı olduğu ağ engellenemez.");
            if (_bans!.ContainsKey(key)) throw new InvalidOperationException("Bu IP zaten engellenmiş.");
            var now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
            var ban = new IpBanRecord(address.ToString(), target, actor, reason, now);
            var updates = new Dictionary<string, object?> { [$"moderation/ipBans/{key}"] = ban };
            var added = new List<IpAccountBanRecord>();
            foreach (var id in affected.Select(connection => connection.AccountId).OfType<Guid>().Distinct())
            {
                if (_accountBans!.ContainsKey(id.ToString("N"))) continue;
                var accountBan = new IpAccountBanRecord(id, ban.Address, reason, now, id != target);
                updates[$"moderation/ipAccountBans/{id:N}"] = accountBan;
                added.Add(accountBan);
            }
            var affectedAccounts = affected.Select(connection => connection.AccountId).OfType<Guid>().ToHashSet();
            affected = _connections.Values.Where(connection =>
                connection.Address == address.ToString() ||
                connection.AccountId is { } account && affectedAccounts.Contains(account)).ToList();
            try { await db.PatchRootAsync(updates, cancellationToken); }
            catch
            {
                InvalidateAndAbort(affected);
                throw;
            }
            _bans.Add(key, ban);
            foreach (var accountBan in added) _accountBans![accountBan.AccountId.ToString("N")] = accountBan;
        }
        finally { _gate.Release(); }
        await DisconnectAsync(affected);
    }

    private Task DisconnectAsync(IEnumerable<ActiveIpConnection> affected) =>
        Task.WhenAll(affected.Select(async connection =>
        {
            try
            {
                var clients = connection.Hub == nameof(RoomHub) ? roomHub.Clients : callHub.Clients;
                using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(2));
                await clients.Client(connection.Context.ConnectionId).SendAsync("accessBlocked", "Uygulamaya erişimin engellendi.", timeout.Token);
            }
            catch (Exception exception) { logger.LogWarning(exception, "Could not notify a blocked connection."); }
            finally { connection.Context.Abort(); }
        }));

    private void InvalidateAndAbort(IEnumerable<ActiveIpConnection> affected)
    {
        _bans = null;
        _accountBans = null;
        foreach (var connection in affected) connection.Context.Abort();
    }

    public async Task RemoveIpAsync(IPAddress address, CancellationToken cancellationToken)
    {
        await _gate.WaitAsync(cancellationToken);
        try
        {
            await LoadAsync(cancellationToken);
            try { await db.DeleteAsync($"moderation/ipBans/{Key(address)}", cancellationToken); }
            catch { InvalidateAndAbort([]); throw; }
            _bans!.Remove(Key(address));
        }
        finally { _gate.Release(); }
    }

    public async Task RemoveAccountAsync(Guid accountId, CancellationToken cancellationToken)
    {
        await _gate.WaitAsync(cancellationToken);
        try
        {
            await LoadAsync(cancellationToken);
            try { await db.DeleteAsync($"moderation/ipAccountBans/{accountId:N}", cancellationToken); }
            catch { InvalidateAndAbort([]); throw; }
            _accountBans!.Remove(accountId.ToString("N"));
        }
        finally { _gate.Release(); }
    }
}
