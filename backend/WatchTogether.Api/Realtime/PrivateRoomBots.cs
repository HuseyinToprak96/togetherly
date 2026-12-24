using Microsoft.AspNetCore.SignalR;
using WatchTogether.Api.Hubs;
using WatchTogether.Infrastructure.Persistence;

namespace WatchTogether.Api.Realtime;

public sealed record PrivateBotRoomSettings(bool Enabled = false, int MaxRooms = 3,
    int MinIntervalMinutes = 30, int MaxIntervalMinutes = 120, int MinDurationMinutes = 60, int MaxDurationMinutes = 360);
internal sealed record PrivateBotRoomSettingsRecord(bool Enabled = false, int MaxRooms = 3,
    int MinIntervalMinutes = 30, int MaxIntervalMinutes = 120, int MinDurationMinutes = 60, int MaxDurationMinutes = 360,
    bool? EnabledConfigured = null);
public sealed record PrivateBotRoom(Guid Id, string Name, string JoinCode, long OpenedAt, long ClosesAt,
    string[] Speakers, string[] Listeners);
public sealed record PrivateBotRoomState
{
    public long NextOpenAt { get; init; }
    public PrivateBotRoom[] Rooms { get; init; }

    public PrivateBotRoomState(long nextOpenAt, PrivateBotRoom[]? rooms)
    {
        NextOpenAt = nextOpenAt;
        Rooms = rooms ?? [];
    }
}
public sealed record PrivateBotRoomOverview(PrivateBotRoomSettings Settings, PrivateBotRoomState State);
public sealed class PrivateBotRoomLimitException(string message) : InvalidOperationException(message);

public sealed class PrivateRoomBots(
    FirebaseRealtimeDatabase database,
    IServiceScopeFactory scopeFactory,
    RoomPresence presence,
    ILogger<PrivateRoomBots> logger,
    IHubContext<RoomHub>? hub = null) : BackgroundService
{
    private const string SettingsPath = "settings/privateRoomBots";
    private const string StatePath = "privateRoomBotState";
    private const string ProfilesPath = "privateRoomBotProfiles";
    private readonly SemaphoreSlim _gate = new(1, 1);
    private Dictionary<string, RoomBot>? _profiles;
    private PrivateBotRoomState? _state;
    private PrivateBotRoomSettings? _settings;
    private long _nextAvatarRefresh;

    public static bool Valid(PrivateBotRoomSettings value) =>
        value.MaxRooms is >= 1 and <= 3 &&
        value.MinIntervalMinutes >= 1 && value.MaxIntervalMinutes >= value.MinIntervalMinutes && value.MaxIntervalMinutes <= 1440 &&
        value.MinDurationMinutes >= 60 && value.MaxDurationMinutes >= value.MinDurationMinutes && value.MaxDurationMinutes <= 1440;

    private static long NextInterval(long now, PrivateBotRoomSettings settings) =>
        now + Random.Shared.Next(settings.MinIntervalMinutes, settings.MaxIntervalMinutes + 1) * 60_000L;

    private async Task LoadAsync(long now, CancellationToken cancellationToken)
    {
        if (_state is not null) return;
        var storedSettings = await database.GetAsync<PrivateBotRoomSettingsRecord>(SettingsPath, cancellationToken) ?? new();
        var settings = new PrivateBotRoomSettings(storedSettings.Enabled, storedSettings.MaxRooms,
            storedSettings.MinIntervalMinutes, storedSettings.MaxIntervalMinutes, storedSettings.MinDurationMinutes,
            storedSettings.MaxDurationMinutes);
        if (!Valid(settings)) throw new InvalidOperationException("Özel bot odası ayarları geçersiz.");
        if (storedSettings.EnabledConfigured != true)
        {
            settings = settings with { Enabled = false };
            await database.PatchRootAsync(new Dictionary<string, object?>
            {
                [SettingsPath] = ToStorage(settings)
            }, cancellationToken);
        }
        var profiles = await database.GetAsync<Dictionary<string, RoomBot>>(ProfilesPath, cancellationToken) ?? [];
        var state = await database.GetAsync<PrivateBotRoomState>(StatePath, cancellationToken);
        if (state is null)
        {
            state = new PrivateBotRoomState(NextInterval(now, settings), []);
            await database.PatchRootAsync(new Dictionary<string, object?> { [StatePath] = state }, cancellationToken);
        }
        if (state.Rooms.Length > 3)
            throw new InvalidOperationException("Özel bot odası durumu geçersiz.");
        var validRooms = new List<PrivateBotRoom>();
        foreach (var room in state.Rooms)
        {
            var stored = await database.GetAsync<FirebaseRoomRecord>($"rooms/{room.Id:N}", cancellationToken);
            if (room.Speakers.Length is < 8 or > 20 || room.Listeners.Length is < 1 or > 10 ||
                stored is null || stored.IsClosed || !stored.IsLocked || stored.OwnerAccountId is null ||
                room.Speakers.Concat(room.Listeners).Any(id => !profiles.ContainsKey(id))) continue;
            ApplyPresence(room, stored.OwnerAccountId.Value, profiles);
            validRooms.Add(room);
        }
        if (validRooms.Count != state.Rooms.Length)
        {
            state = state with { Rooms = validRooms.ToArray() };
            await database.PatchRootAsync(new Dictionary<string, object?> { [StatePath] = state }, cancellationToken);
        }
        _profiles = profiles;
        _settings = settings;
        _state = state;
        if (!settings.Enabled)
        {
            foreach (var room in _state.Rooms.ToArray()) await CloseCoreAsync(room, cancellationToken);
            await CloseOrphanedBotRoomsAsync(cancellationToken);
        }
    }

    private static PrivateBotRoomSettingsRecord ToStorage(PrivateBotRoomSettings settings) =>
        new(settings.Enabled, settings.MaxRooms, settings.MinIntervalMinutes, settings.MaxIntervalMinutes,
            settings.MinDurationMinutes, settings.MaxDurationMinutes, EnabledConfigured: true);

    private void ApplyPresence(PrivateBotRoom room, Guid owner, Dictionary<string, RoomBot> profiles)
    {
        var live = presence.GetOrCreate(room.Id, true, false, owner, false, 20, true);
        lock (live.Sync)
        {
            live.IsClosed = false;
            live.IsLocked = true;
            live.BotSpeakers = room.Speakers.Select(id => profiles[id]).ToArray();
            live.Bots = room.Listeners.Select(id => profiles[id]).ToArray();
            live.BotOwnerExpiresAt = room.ClosesAt;
        }
    }

    private async Task<string[]> SelectProfilesAsync(int count, PrivateBotRoom? existing, long now, CancellationToken cancellationToken)
    {
        var used = _state!.Rooms.Where(room => room.Id != existing?.Id)
            .SelectMany(room => room.Speakers.Concat(room.Listeners)).ToHashSet(StringComparer.Ordinal);
        var chosen = (existing?.Speakers.Concat(existing.Listeners) ?? [])
            .Where(id => !used.Contains(id)).Take(count).ToList();
        chosen.AddRange(_profiles!.Keys.Where(id => !used.Contains(id) && !chosen.Contains(id)).Take(count - chosen.Count));
        var available = await AvailableAvatarsAsync(cancellationToken);
        while (chosen.Count < count)
        {
            var profile = await BotProfiles.CreateAsync(database, ProfilesPath, available, now, cancellationToken);
            _profiles.Add(profile.Id, profile);
            chosen.Add(profile.Id);
        }
        await RefreshProfilesAsync(chosen, available, cancellationToken);
        return chosen.ToArray();
    }

    private async Task<string[]> AvailableAvatarsAsync(CancellationToken cancellationToken)
    {
        using var scope = scopeFactory.CreateScope();
        var removed = await scope.ServiceProvider.GetRequiredService<AvatarVisibilityService>().GetRemovedAsync(cancellationToken);
        var available = BotProfiles.Avatars.Where(id => !removed.GetValueOrDefault(id)).ToArray();
        return available.Length > 0 ? available : [WatchTogether.Domain.Entities.AvatarCatalog.DefaultId];
    }

    private async Task RefreshProfilesAsync(IEnumerable<string> ids, string[] available, CancellationToken cancellationToken)
    {
        foreach (var id in ids.Distinct())
        {
            var bot = _profiles![id];
            if (available.Contains(bot.AvatarId)) continue;
            bot = bot with { AvatarId = available[Random.Shared.Next(available.Length)] };
            await database.PatchRootAsync(new Dictionary<string, object?>
            {
                [$"accounts/{id}/avatarId"] = bot.AvatarId,
                [$"{ProfilesPath}/{id}"] = bot
            }, cancellationToken);
            _profiles[id] = bot;
        }
    }

    private async Task<PrivateBotRoom> OpenCoreAsync(int speakers, int listeners, long now, CancellationToken cancellationToken, bool scheduleNext = false)
    {
        if (speakers is < 8 or > 20 || listeners is < 1 or > 10)
            throw new ArgumentOutOfRangeException(nameof(speakers), "Seste 8–20, dinleyicide 1–10 kişi olmalı.");
        if (_state!.Rooms.Length >= _settings!.MaxRooms)
            throw new PrivateBotRoomLimitException("Açık özel bot odası sınırına ulaşıldı.");
        var ids = await SelectProfilesAsync(speakers + listeners, null, now, cancellationToken);
        now = Math.Max(now, LiveRoom.Now());
        var owner = _profiles![ids[0]];
        var id = Guid.NewGuid();
        var code = Guid.NewGuid().ToString("N")[..8].ToUpperInvariant();
        if (!await database.TryCreateAsync($"joinCodes/{code}", id.ToString("N"), cancellationToken))
            throw new InvalidOperationException("Oda kodu oluşturulamadı; tekrar dene.");
        var duration = Random.Shared.Next(_settings.MinDurationMinutes, _settings.MaxDurationMinutes + 1) * 60_000L;
        var room = new PrivateBotRoom(id, $"{owner.DisplayName} Odası", code, now, now + duration,
            ids.Take(speakers).ToArray(), ids.Skip(speakers).ToArray());
        var record = new FirebaseRoomRecord
        {
            Id = id, Name = room.Name, JoinCode = code, IsPublic = true, IsLocked = true,
            OwnerAccountId = Guid.ParseExact(owner.Id, "N"), CreatedAt = DateTimeOffset.FromUnixTimeMilliseconds(now).UtcDateTime,
            MicrophoneSeats = 20, SeatsRequired = true
        };
        var next = _state with
        {
            Rooms = _state.Rooms.Append(room).ToArray(),
            NextOpenAt = scheduleNext ? NextInterval(now, _settings) : _state.NextOpenAt
        };
        try
        {
            await database.PatchRootAsync(new Dictionary<string, object?>
            {
                [$"rooms/{id:N}"] = record,
                [StatePath] = next
            }, cancellationToken);
        }
        catch (Exception exception) when (!cancellationToken.IsCancellationRequested)
        {
            var persisted = await database.GetAsync<PrivateBotRoomState>(StatePath, cancellationToken);
            if (persisted?.Rooms.Any(item => item.Id == id) == true)
            {
                logger.LogWarning(exception, "Özel bot odası kaydedildi ancak kayıt yanıtı alınamadı.");
                _state = persisted;
                ApplyPresence(room, record.OwnerAccountId.Value, _profiles);
                return room;
            }
            await database.DeleteIfEqualAsync($"joinCodes/{code}", id.ToString("N"), cancellationToken);
            throw;
        }
        _state = next;
        ApplyPresence(room, record.OwnerAccountId.Value, _profiles);
        return room;
    }

    private async Task CloseCoreAsync(PrivateBotRoom room, CancellationToken cancellationToken, bool postponeNextOpen = false)
    {
        var next = _state! with
        {
            Rooms = _state.Rooms.Where(item => item.Id != room.Id).ToArray(),
            NextOpenAt = postponeNextOpen ? NextInterval(LiveRoom.Now(), _settings!) : _state.NextOpenAt
        };
        var live = presence.ForRoom(room.Id);
        var activityLocked = false;
        var closeStarted = false;
        try
        {
            if (live is not null)
            {
                await live.ActivityChange.WaitAsync(cancellationToken);
                activityLocked = true;
                closeStarted = presence.BeginAdminClose(live);
                if (!closeStarted) throw new InvalidOperationException("Özel bot odası zaten kapanıyor.");
            }

            var ownerId = Guid.ParseExact(room.Speakers[0], "N");
            try
            {
                await database.PatchRootAsync(new Dictionary<string, object?>
                {
                    [$"rooms/{room.Id:N}/isClosed"] = true,
                    [$"joinCodes/{room.JoinCode}"] = null,
                    [$"ownerRooms/{ownerId:N}/{room.Id:N}"] = null,
                    [StatePath] = next
                }, cancellationToken);
                _state = next;
            }
            catch
            {
                if (closeStarted) presence.ReopenAfterAdminClose(live!);
                throw;
            }

            if (live is not null)
            {
                lock (live.Sync) { live.BotSpeakers = []; live.Bots = []; }
                var connections = presence.FinishAdminClose(live);
                try
                {
                    if (hub is not null)
                        await hub.Clients.Group($"room:{room.Id}").SendAsync("roomClosed", cancellationToken);
                }
                finally
                {
                    if (hub is not null)
                        await Task.WhenAll(connections.Select(connection =>
                            hub.Groups.RemoveFromGroupAsync(connection, $"room:{room.Id}", cancellationToken)));
                }
            }
        }
        finally { if (activityLocked) live!.ActivityChange.Release(); }
    }

    public async Task<PrivateBotRoomOverview> GetAsync(CancellationToken cancellationToken = default)
    {
        await _gate.WaitAsync(cancellationToken);
        try { await LoadAsync(LiveRoom.Now(), cancellationToken); return new(_settings!, _state!); }
        finally { _gate.Release(); }
    }

    public async Task<int> RefreshAvatarsAsync(CancellationToken cancellationToken = default)
    {
        await _gate.WaitAsync(cancellationToken);
        try
        {
            await LoadAsync(LiveRoom.Now(), cancellationToken);
            var ids = _state!.Rooms.SelectMany(room => room.Speakers.Concat(room.Listeners)).Distinct().ToArray();
            var available = await AvailableAvatarsAsync(cancellationToken);
            var updates = new Dictionary<string, object?>();
            var changedProfiles = new Dictionary<string, RoomBot>();
            foreach (var id in ids)
            {
                var profile = _profiles![id];
                var alternatives = available.Where(avatar => avatar != profile.AvatarId).ToArray();
                if (alternatives.Length == 0) continue;
                var changed = profile with { AvatarId = alternatives[Random.Shared.Next(alternatives.Length)] };
                changedProfiles[id] = changed;
                updates[$"accounts/{id}/avatarId"] = changed.AvatarId;
                updates[$"{ProfilesPath}/{id}"] = changed;
            }

            if (updates.Count > 0)
            {
                await database.PatchRootAsync(updates, cancellationToken);
                foreach (var (id, profile) in changedProfiles) _profiles![id] = profile;
                foreach (var room in _state.Rooms)
                {
                    ApplyPresence(room, Guid.ParseExact(room.Speakers[0], "N"), _profiles!);
                    if (hub is not null && room.Speakers.Concat(room.Listeners).Any(changedProfiles.ContainsKey))
                    {
                        var listeners = room.Listeners.Select(id => _profiles![id]).ToArray();
                        await hub.Clients.Group($"room:{room.Id}").SendAsync("roomListenersChanged", listeners, cancellationToken);
                    }
                }
            }

            return changedProfiles.Count;
        }
        finally { _gate.Release(); }
    }

    public async Task SetAsync(PrivateBotRoomSettings settings, CancellationToken cancellationToken = default)
    {
        if (!Valid(settings)) throw new ArgumentOutOfRangeException(nameof(settings));
        await _gate.WaitAsync(cancellationToken);
        try
        {
            var now = LiveRoom.Now();
            await LoadAsync(now, cancellationToken);
            if (_state!.Rooms.Length > settings.MaxRooms)
                throw new PrivateBotRoomLimitException("Önce sınırı aşan odaları kapat.");
            var next = _state with { NextOpenAt = NextInterval(now, settings) };
            await database.PatchRootAsync(new Dictionary<string, object?>
                { [SettingsPath] = ToStorage(settings), [StatePath] = next }, cancellationToken);
            _settings = settings;
            _state = next;
            if (!settings.Enabled)
            {
                foreach (var room in _state.Rooms.ToArray())
                    await CloseCoreAsync(room, cancellationToken);
                await CloseOrphanedBotRoomsAsync(cancellationToken);
            }
        }
        finally { _gate.Release(); }
    }

    public async Task<PrivateBotRoom> OpenAsync(int speakers, int listeners, CancellationToken cancellationToken = default)
    {
        await _gate.WaitAsync(cancellationToken);
        try { var now = LiveRoom.Now(); await LoadAsync(now, cancellationToken); return await OpenCoreAsync(speakers, listeners, now, cancellationToken); }
        finally { _gate.Release(); }
    }

    public async Task UpdateAsync(Guid id, int speakers, int listeners, CancellationToken cancellationToken = default)
    {
        if (speakers is < 8 or > 20 || listeners is < 1 or > 10) throw new ArgumentOutOfRangeException(nameof(speakers));
        await _gate.WaitAsync(cancellationToken);
        try
        {
            var now = LiveRoom.Now();
            await LoadAsync(now, cancellationToken);
            var room = _state!.Rooms.FirstOrDefault(item => item.Id == id) ?? throw new KeyNotFoundException("Oda bulunamadı.");
            var ids = await SelectProfilesAsync(speakers + listeners, room, now, cancellationToken);
            var changed = room with { Speakers = ids.Take(speakers).ToArray(), Listeners = ids.Skip(speakers).ToArray() };
            var next = _state with { Rooms = _state.Rooms.Select(item => item.Id == id ? changed : item).ToArray() };
            await database.PatchRootAsync(new Dictionary<string, object?> { [StatePath] = next }, cancellationToken);
            _state = next;
            ApplyPresence(changed, Guid.ParseExact(changed.Speakers[0], "N"), _profiles!);
        }
        finally { _gate.Release(); }
    }

    public async Task CloseAsync(Guid id, CancellationToken cancellationToken = default)
    {
        if (!await TryCloseAsync(id, cancellationToken))
            throw new KeyNotFoundException("Oda bulunamadı.");
    }

    public async Task<bool> TryCloseAsync(Guid id, CancellationToken cancellationToken = default)
    {
        await _gate.WaitAsync(cancellationToken);
        try
        {
            await LoadAsync(LiveRoom.Now(), cancellationToken);
            var room = _state!.Rooms.FirstOrDefault(item => item.Id == id);
            if (room is null) return false;
            await CloseCoreAsync(room, cancellationToken, postponeNextOpen: true);
            return true;
        }
        finally { _gate.Release(); }
    }

    private async Task CloseOrphanedBotRoomsAsync(CancellationToken cancellationToken)
    {
        var records = await database.GetAsync<Dictionary<string, FirebaseRoomRecord>>("rooms", cancellationToken) ?? [];
        var candidates = records.Values.Where(room =>
            !room.IsClosed && room.IsPublic && room.IsLocked && room.OwnerAccountId is not null &&
            _state!.Rooms.All(active => active.Id != room.Id)).ToArray();
        foreach (var room in candidates)
        {
            var ownerId = room.OwnerAccountId!.Value;
            if (await database.GetAsync<FirebaseAccountRecord>($"accounts/{ownerId:N}", cancellationToken) is not { IsBot: true })
                continue;

            var live = presence.ForRoom(room.Id);
            var activityLocked = false;
            var closeStarted = false;
            try
            {
                if (live is not null)
                {
                    await live.ActivityChange.WaitAsync(cancellationToken);
                    activityLocked = true;
                    closeStarted = presence.BeginAdminClose(live);
                    if (!closeStarted) continue;
                }
                try
                {
                    await database.PatchRootAsync(new Dictionary<string, object?>
                    {
                        [$"rooms/{room.Id:N}/isClosed"] = true,
                        [$"rooms/{room.Id:N}/closedByAdmin"] = true,
                        [$"joinCodes/{room.JoinCode}"] = null,
                        [$"ownerRooms/{ownerId:N}/{room.Id:N}"] = null
                    }, cancellationToken);
                }
                catch
                {
                    if (closeStarted) presence.ReopenAfterAdminClose(live!);
                    throw;
                }
                if (live is not null)
                {
                    lock (live.Sync) { live.BotSpeakers = []; live.Bots = []; }
                    var connections = presence.FinishAdminClose(live);
                    try
                    {
                        if (hub is not null)
                            await hub.Clients.Group($"room:{room.Id}").SendAsync("roomClosed", cancellationToken);
                    }
                    finally
                    {
                        if (hub is not null)
                            await Task.WhenAll(connections.Select(connection =>
                                hub.Groups.RemoveFromGroupAsync(connection, $"room:{room.Id}", cancellationToken)));
                    }
                }
            }
            finally { if (activityLocked) live!.ActivityChange.Release(); }
        }
    }

    public async Task ReconcileAsync(long now, CancellationToken cancellationToken = default)
    {
        await _gate.WaitAsync(cancellationToken);
        try
        {
            await LoadAsync(now, cancellationToken);
            if (now >= _nextAvatarRefresh)
            {
                var ids = _state!.Rooms.SelectMany(room => room.Speakers.Concat(room.Listeners)).ToArray();
                if (ids.Length > 0)
                {
                    await RefreshProfilesAsync(ids, await AvailableAvatarsAsync(cancellationToken), cancellationToken);
                    foreach (var room in _state.Rooms) ApplyPresence(room, Guid.ParseExact(room.Speakers[0], "N"), _profiles!);
                }
                _nextAvatarRefresh = now + 30_000;
            }
            foreach (var room in _state!.Rooms.Where(room => room.ClosesAt <= now).ToArray())
                await CloseCoreAsync(room, cancellationToken);
            if (_settings!.Enabled && _state!.NextOpenAt <= now)
            {
                if (_state.Rooms.Length < _settings.MaxRooms)
                    await OpenCoreAsync(Random.Shared.Next(8, 21), Random.Shared.Next(1, 11), now, cancellationToken, scheduleNext: true);
                else
                {
                    var next = _state with { NextOpenAt = NextInterval(now, _settings) };
                    await database.PatchRootAsync(new Dictionary<string, object?> { [StatePath] = next }, cancellationToken);
                    _state = next;
                }
            }
        }
        finally { _gate.Release(); }
    }

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        while (!stoppingToken.IsCancellationRequested)
        {
            try { await ReconcileAsync(LiveRoom.Now(), stoppingToken); }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested) { break; }
            catch (Exception exception) { logger.LogError(exception, "Özel bot odaları güncellenemedi."); }
            await Task.Delay(TimeSpan.FromSeconds(10), stoppingToken);
        }
    }
}
