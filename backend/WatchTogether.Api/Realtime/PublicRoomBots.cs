using Microsoft.AspNetCore.SignalR;
using WatchTogether.Api.Hubs;
using WatchTogether.Application.Contracts;
using WatchTogether.Infrastructure.Persistence;

namespace WatchTogether.Api.Realtime;

public sealed record PublicRoomBotSettings(bool Enabled = true, int Count = 20);
public sealed record PublicRoomBotOverview(bool Enabled, int Count, RoomBot[] Bots);

public sealed class PublicRoomBots(
    FirebaseRealtimeDatabase database,
    IServiceScopeFactory scopeFactory,
    RoomPresence presence,
    IHubContext<RoomHub> hub,
    ILogger<PublicRoomBots> logger) : BackgroundService
{
    private const string SettingsPath = "settings/publicRoomBots";
    private sealed record BotSession(RoomBot Bot, Guid RoomId, long Until);
    private readonly Dictionary<string, BotSession> _bots = new();
    private List<RoomBot>? _profiles;
    private readonly SemaphoreSlim _gate = new(1, 1);
    private LiveRoom[] _knownRooms = [];
    private string[] _availableAvatars = [];
    private long _nextDiscovery;

    public async Task<PublicRoomBotSettings> GetSettingsAsync(CancellationToken cancellationToken = default)
    {
        var settings = await database.GetAsync<PublicRoomBotSettings>(SettingsPath, cancellationToken) ?? new();
        if (settings.Count is < 0 or > 100)
            throw new InvalidOperationException("Public oda bot ayarları geçersiz.");
        return settings;
    }

    public async Task SetSettingsAsync(PublicRoomBotSettings settings, CancellationToken cancellationToken = default)
    {
        if (settings.Count is < 0 or > 100) throw new ArgumentOutOfRangeException(nameof(settings));
        await _gate.WaitAsync(cancellationToken);
        try
        {
            await database.PatchRootAsync(new Dictionary<string, object?> { [SettingsPath] = settings }, cancellationToken);
            _nextDiscovery = 0;
            await ReconcileCoreAsync(settings, LiveRoom.Now(), cancellationToken);
        }
        finally { _gate.Release(); }
    }

    public async Task<PublicRoomBotOverview> GetOverviewAsync(CancellationToken cancellationToken = default)
    {
        await _gate.WaitAsync(cancellationToken);
        try
        {
            var settings = await GetSettingsAsync(cancellationToken);
            return new(settings.Enabled, settings.Count, _bots.Values.Select(session => session.Bot).ToArray());
        }
        finally { _gate.Release(); }
    }

    public async Task<int> RefreshAvatarsAsync(CancellationToken cancellationToken = default)
    {
        await _gate.WaitAsync(cancellationToken);
        try
        {
            var settings = await GetSettingsAsync(cancellationToken);
            await ReconcileCoreAsync(settings, LiveRoom.Now(), cancellationToken);
            using var scope = scopeFactory.CreateScope();
            var removedAvatars = await scope.ServiceProvider.GetRequiredService<AvatarVisibilityService>()
                .GetRemovedAsync(cancellationToken);
            var available = BotProfiles.Avatars.Where(id => !removedAvatars.GetValueOrDefault(id)).ToArray();
            if (available.Length == 0) available = [WatchTogether.Domain.Entities.AvatarCatalog.DefaultId];
            _availableAvatars = available;

            var updates = new Dictionary<string, object?>();
            var changedBots = new Dictionary<string, RoomBot>();
            foreach (var (id, session) in _bots)
            {
                var alternatives = available.Where(avatar => avatar != session.Bot.AvatarId).ToArray();
                if (alternatives.Length == 0) continue;
                var bot = session.Bot with { AvatarId = alternatives[Random.Shared.Next(alternatives.Length)] };
                changedBots[id] = bot;
                updates[$"accounts/{id}/avatarId"] = bot.AvatarId;
                updates[$"publicRoomBotProfiles/{id}"] = bot;
            }

            if (updates.Count > 0)
            {
                await database.PatchRootAsync(updates, cancellationToken);
                foreach (var (id, bot) in changedBots)
                {
                    var session = _bots[id];
                    _bots[id] = session with { Bot = bot };
                    var profileIndex = _profiles!.FindIndex(profile => profile.Id == id);
                    if (profileIndex >= 0) _profiles[profileIndex] = bot;
                }
                await BroadcastBotsAsync(cancellationToken);
            }

            return changedBots.Count;
        }
        finally { _gate.Release(); }
    }

    public async Task ReconcileAsync(long now, CancellationToken cancellationToken = default)
    {
        await _gate.WaitAsync(cancellationToken);
        try { await ReconcileCoreAsync(await GetSettingsAsync(cancellationToken), now, cancellationToken); }
        finally { _gate.Release(); }
    }

    private async Task ReconcileCoreAsync(PublicRoomBotSettings settings, long now, CancellationToken cancellationToken)
    {
        if (!settings.Enabled || settings.Count == 0)
        {
            _bots.Clear();
            await BroadcastBotsAsync(cancellationToken);
            return;
        }
        if (now >= _nextDiscovery)
        {
            using var scope = scopeFactory.CreateScope();
            var rooms = scope.ServiceProvider.GetRequiredService<IRoomService>();
            var publicRooms = await rooms.GetPublicRoomsAsync();
            var discoveredRooms = new List<LiveRoom>();
            foreach (var summary in publicRooms)
            {
                var room = await rooms.GetAsync(summary.Id);
                if (room is null || !room.IsPublic || room.OwnerAccountId is not null) continue;
                discoveredRooms.Add(presence.GetOrCreate(room.Id, true, room.CanUseYouTube, null, false, room.MicrophoneSeats, room.SeatsRequired));
            }
            var removedAvatars = await scope.ServiceProvider.GetRequiredService<AvatarVisibilityService>().GetRemovedAsync(cancellationToken);
            var avatars = BotProfiles.Avatars.Where(id => !removedAvatars.GetValueOrDefault(id)).ToArray();
            _availableAvatars = avatars.Length > 0 ? avatars : [WatchTogether.Domain.Entities.AvatarCatalog.DefaultId];
            _knownRooms = discoveredRooms.ToArray();
            _nextDiscovery = now + 30_000;
        }
        var availableRooms = _knownRooms.Where(room => { lock (room.Sync) return !room.IsClosed; }).ToArray();
        var availableAvatars = _availableAvatars;
        now = Math.Max(now, LiveRoom.Now());
        var count = availableRooms.Length > 0 ? settings.Count : 0;
        if (count > 0 && _profiles is null)
        {
            var storedProfiles = await database.GetAsync<Dictionary<string, RoomBot>>("publicRoomBotProfiles", cancellationToken);
            _profiles = storedProfiles?.Values.OrderBy(bot => bot.Id, StringComparer.Ordinal).ToList() ?? [];
        }
        foreach (var key in _bots.Keys.Skip(count).ToArray()) _bots.Remove(key);
        while (_bots.Count < count)
        {
            var bot = _profiles!.FirstOrDefault(profile => !_bots.ContainsKey(profile.Id));
            if (bot is null)
            {
                bot = await BotProfiles.CreateAsync(database, "publicRoomBotProfiles", availableAvatars, now, cancellationToken);
                _profiles!.Add(bot);
            }
            var target = availableRooms[Random.Shared.Next(availableRooms.Length)];
            _bots.Add(bot.Id, new BotSession(bot, target.Id, NextExpiry(now)));
        }
        foreach (var (id, session) in _bots.ToArray())
        {
            var bot = availableAvatars.Contains(session.Bot.AvatarId)
                ? session.Bot : session.Bot with { AvatarId = availableAvatars[Random.Shared.Next(availableAvatars.Length)] };
            if (bot != session.Bot)
            {
                await database.UpdateAsync<FirebaseAccountRecord>($"accounts/{bot.Id}",
                    account => account with { AvatarId = bot.AvatarId }, cancellationToken);
                await database.PatchRootAsync(new Dictionary<string, object?> { [$"publicRoomBotProfiles/{bot.Id}"] = bot }, cancellationToken);
                var profileIndex = _profiles!.FindIndex(profile => profile.Id == id);
                if (profileIndex >= 0) _profiles[profileIndex] = bot;
            }
            if (session.Until <= now || availableRooms.All(room => room.Id != session.RoomId))
            {
                var candidates = availableRooms.Where(room => room.Id != session.RoomId).ToArray();
                if (candidates.Length == 0) candidates = availableRooms.ToArray();
                var target = candidates[Random.Shared.Next(candidates.Length)];
                _bots[id] = new BotSession(bot, target.Id, NextExpiry(now));
            }
            else if (bot != session.Bot) _bots[id] = session with { Bot = bot };
        }

        await BroadcastBotsAsync(cancellationToken);
    }

    private async Task BroadcastBotsAsync(CancellationToken cancellationToken)
    {
        foreach (var room in presence.Rooms.Where(room => room.IsPublic && room.OwnerAccountId is null))
        {
            var bots = _bots.Values.Where(session => session.RoomId == room.Id).Select(session => session.Bot)
                .OrderBy(bot => bot.Id, StringComparer.Ordinal).ToArray();
            await room.ActivityChange.WaitAsync(cancellationToken);
            try
            {
                bool changed;
                lock (room.Sync)
                {
                    if (room.IsClosed) bots = [];
                    changed = !room.Bots.SequenceEqual(bots);
                    room.Bots = bots;
                }
                if (changed) await hub.Clients.Group($"room:{room.Id}").SendAsync("roomListenersChanged", bots, cancellationToken);
            }
            finally { room.ActivityChange.Release(); }
        }
    }

    private static long NextExpiry(long now) => now + Random.Shared.Next(70, 1771) * 1000L;

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        while (!stoppingToken.IsCancellationRequested)
        {
            try { await ReconcileAsync(LiveRoom.Now(), stoppingToken); }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested) { break; }
            catch (Exception exception) { logger.LogError(exception, "Public oda botları güncellenemedi."); }
            await Task.Delay(TimeSpan.FromSeconds(10), stoppingToken);
        }
    }
}
