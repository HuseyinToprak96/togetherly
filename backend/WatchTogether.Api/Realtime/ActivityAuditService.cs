using System.Globalization;
using System.Text.RegularExpressions;
using WatchTogether.Infrastructure.Persistence;

namespace WatchTogether.Api.Realtime;

public sealed record ActivityAuditEntry(
    string Id, long Timestamp, Guid? AccountId, string? AccountName, Guid? RoomId,
    string? RoomName, string Source, string Action, string Outcome, int? StatusCode)
{
    public string Description => ActivityAuditDescriptions.Describe(Source, Action);
}

public static class ActivityAuditDescriptions
{
    private static readonly Dictionary<string, string> UiActions = new(StringComparer.Ordinal)
    {
        ["screen"] = "Ekran açıldı", ["button"] = "Butona basıldı (adı belirlenemedi)",
        ["link"] = "Bağlantıya basıldı", ["select"] = "Seçim değiştirildi", ["checkbox"] = "Onay seçimi değiştirildi",
        ["input"] = "Giriş alanı değiştirildi", ["room-entry"] = "Oda seçildi", ["seat"] = "Koltuk seçildi",
        ["settings"] = "Oda ayarlarında işlem", ["game"] = "Oyun alanında işlem", ["notifications"] = "Bildirimlerde işlem",
        ["error"] = "Arayüz hatası bildirildi", ["open-games"] = "Oyunlar düğmesine basıldı", ["close"] = "Kapat düğmesine basıldı",
        ["join"] = "Katıl düğmesine basıldı", ["create-room"] = "Oda oluştur düğmesine basıldı",
        ["send"] = "Gönder düğmesine basıldı", ["leave"] = "Odadan ayrıl düğmesine basıldı",
        ["save"] = "Kaydet düğmesine basıldı", ["retry"] = "Tekrar dene düğmesine basıldı",
        ["search"] = "Ara düğmesine basıldı", ["delete"] = "Sil düğmesine basıldı",
        ["cancel"] = "İptal düğmesine basıldı", ["accept"] = "Kabul et düğmesine basıldı",
        ["game-okey101"] = "101 Okey seçildi", ["game-taboo"] = "Tabu seçildi",
        ["game-backgammon"] = "Tavla seçildi", ["game-memory-match"] = "Eşini Bul seçildi",
        ["game-element-parkour"] = "Element Parkuru seçildi",
        ["section-overview"] = "Analizler menüsü açıldı", ["section-members"] = "Üyeler menüsü açıldı",
        ["section-gold"] = "Altın tanımlama menüsü açıldı", ["section-recovery"] = "Hesap kurtarma menüsü açıldı",
        ["section-ban"] = "Ban uygulama menüsü açıldı", ["section-bans"] = "Aktif banlar menüsü açıldı",
        ["section-reports"] = "Raporlar menüsü açıldı", ["section-new-report"] = "Rapor oluşturma menüsü açıldı",
        ["section-moderators"] = "Ban yetkileri menüsü açıldı", ["section-themes"] = "Mevsim temaları menüsü açıldı",
        ["section-room-themes"] = "Oda temaları menüsü açıldı", ["section-games"] = "Oyun ayarları menüsü açıldı",
        ["section-social"] = "Sosyal özellikler menüsü açıldı", ["section-buttons"] = "Buton ayarları menüsü açıldı",
        ["section-avatars"] = "Avatarlar menüsü açıldı", ["section-public-rooms"] = "Public odalar menüsü açıldı",
        ["section-administrators"] = "Admin yönetimi menüsü açıldı", ["section-activity"] = "İşlem günlükleri menüsü açıldı",
        ["section-service-requests"] = "Servis istekleri menüsü açıldı",
        ["section-daily-games"] = "Günlük oyunlar menüsü açıldı", ["section-daily-tasks"] = "Günlük görevler menüsü açıldı",
        ["section-bot-settings"] = "Bot ayarları menüsü açıldı", ["game-truth-or-dare"] = "Doğruluk mu Cesaret mi seçildi",
        ["nav-tasks"] = "Günlük görevler düğmesine basıldı", ["nav-games"] = "Günlük oyunlar düğmesine basıldı",
        ["nav-rooms"] = "Odalar düğmesine basıldı", ["nav-messages"] = "Mesajlar düğmesine basıldı",
        ["nav-profile"] = "Profil düğmesine basıldı", ["nav-public-rooms"] = "Public odalar düğmesine basıldı",
        ["nav-private-rooms"] = "Özel odalar düğmesine basıldı", ["nav-vs"] = "VS maçları düğmesine basıldı",
        ["mic-on"] = "Mikrofonu aç düğmesine basıldı", ["mic-off"] = "Mikrofonu kapat düğmesine basıldı",
        ["camera-on"] = "Kamerayı aç düğmesine basıldı", ["camera-off"] = "Kamerayı kapat düğmesine basıldı",
        ["camera-switch"] = "Kamera değiştirme düğmesine basıldı", ["listener"] = "Dinleyiciye geç düğmesine basıldı",
        ["room-settings-open"] = "Oda ayarları düğmesine basıldı", ["invite-open"] = "Arkadaş daveti düğmesine basıldı",
        ["room-minimize"] = "Odayı küçült düğmesine basıldı", ["player-mode"] = "Oynatıcı modu seçimi değiştirildi",
        ["singer-select"] = "Karaoke şarkıcısı seçimi değiştirildi", ["music-volume"] = "Kendi müzik sesi ayarı değiştirildi"
    };
    private static readonly Dictionary<string, string> HubActions = new(StringComparer.Ordinal)
    {
        ["RoomHub.JoinRoom"] = "Odaya katılma", ["RoomHub.LeaveRoom"] = "Odadan ayrılma",
        ["RoomHub.Disconnected"] = "Oda bağlantısının kesilmesi", ["RoomHub.TakeSeat"] = "Koltuğa oturma",
        ["RoomHub.SelectCinemaSeat"] = "Film koltuğu seçimi", ["RoomHub.SetActiveGame"] = "Oyun seçimi",
        ["RoomHub.SetActiveGameWithPrice"] = "Ücretli oyun seçimi", ["RoomHub.StartPrivateTeamGame"] = "Oyun başlatma",
        ["RoomHub.SetRoomLocked"] = "Oda kilidini değiştirme", ["RoomHub.SetYouTubeEnabled"] = "YouTube modunu değiştirme",
        ["RoomHub.SetYouTubeEnabledWithPrice"] = "Ücretli YouTube modunu değiştirme",
        ["RoomHub.SetOkey101PairConsent"] = "101 Okey eşleşme tercihini değiştirme",
        ["RoomHub.LeaveSeat"] = "Koltuğu bırakma", ["RoomHub.SetKaraokeMode"] = "Karaoke modunu değiştirme",
        ["RoomHub.SetKaraokeSinger"] = "Karaoke şarkıcısını seçme", ["RoomHub.SetCinemaMode"] = "Film modunu değiştirme",
        ["RoomHub.SetMicrophoneLocked"] = "Mikrofon kilidini değiştirme", ["RoomHub.SetMicrophonePermission"] = "Mikrofon iznini değiştirme",
        ["RoomHub.SetCameraLocked"] = "Kamera kilidini değiştirme", ["RoomHub.SetMemberMuted"] = "Üyenin mikrofonunu değiştirme",
        ["RoomHub.SendChat"] = "Oda mesajı gönderme", ["RoomHub.EditChat"] = "Oda mesajını düzenleme",
        ["RoomHub.DeleteChat"] = "Oda mesajını silme", ["RoomHub.ReactToChat"] = "Oda mesajına tepki verme",
        ["RoomHub.SendGift"] = "Hediye gönderme", ["RoomHub.SendGoldTip"] = "Altın gönderme",
        ["RoomHub.PlayYouTubeNow"] = "YouTube içeriğini oynatma", ["RoomHub.AddPlaylistTrack"] = "Oynatma listesine içerik ekleme",
        ["RoomHub.RemoveFromQueue"] = "Oynatma listesinden içerik çıkarma", ["RoomHub.Next"] = "Sonraki içeriğe geçme",
        ["RoomHub.ExtendMyTime"] = "Kendi süresini uzatma", ["RoomHub.ExtendMemberTime"] = "Üyenin süresini uzatma",
        ["RoomHub.CreateRoomPoll"] = "Oda anketi oluşturma", ["RoomHub.VoteRoomPoll"] = "Oda anketinde oy kullanma",
        ["RoomHub.CloseRoomPoll"] = "Oda anketini kapatma", ["RoomHub.StartOkey101"] = "101 Okey başlatma",
        ["RoomHub.StartBackgammon"] = "Tavla başlatma", ["RoomHub.StartTaboo"] = "Tabu başlatma",
        ["RoomHub.StartMemoryMatch"] = "Eşini Bul başlatma", ["RoomHub.StartTournament"] = "Turnuva başlatma",
        ["RoomHub.JoinTournament"] = "Turnuvaya katılma"
    };
    private static readonly Dictionary<string, string> HttpActions = new(StringComparer.Ordinal)
    {
        ["POST Auth.Login"] = "Hesaba giriş isteği", ["POST Auth.Register"] = "Hesap oluşturma isteği",
        ["POST Auth.CreateGuestSession"] = "Misafir oturumu açma isteği", ["POST Auth.Recover"] = "Hesap kurtarma isteği",
        ["POST Auth.Logout"] = "Hesaptan çıkış isteği", ["PUT Auth.ChangeUsername"] = "Kullanıcı adını değiştirme isteği",
        ["PUT Auth.ChangeAbout"] = "Profil açıklamasını değiştirme isteği", ["PUT Auth.ChangeAvatar"] = "Avatar değiştirme isteği",
        ["POST Auth.PurchaseAvatar"] = "Avatar satın alma isteği", ["POST Rooms.Create"] = "Oda oluşturma isteği",
        ["POST Rooms.Join"] = "Odaya katılma isteği", ["DELETE Rooms.Delete"] = "Oda silme isteği",
        ["PUT Rooms.Rename"] = "Oda adını değiştirme isteği", ["POST Rooms.Invite"] = "Odaya davet gönderme isteği",
        ["POST Rooms.AcceptInvitation"] = "Oda davetini kabul etme isteği", ["POST Rooms.DeclineInvitation"] = "Oda davetini reddetme isteği",
        ["POST Friends.Add"] = "Arkadaşlık isteği gönderme", ["POST Friends.Accept"] = "Arkadaşlık isteğini kabul etme",
        ["POST Friends.Reject"] = "Arkadaşlık isteğini reddetme", ["DELETE Friends.Remove"] = "Arkadaşlıktan çıkarma",
        ["POST Messages.Send"] = "Özel mesaj gönderme isteği", ["PUT Messages.Edit"] = "Özel mesajı düzenleme isteği",
        ["DELETE Messages.Delete"] = "Özel mesajı silme isteği", ["POST Payments.StartCheckout"] = "Altın satın alma işlemi başlatma",
        ["POST Payments.IyzicoCallback"] = "Ödeme sonucu bildirimi",
        ["POST GroupMessages.Create"] = "Grup sohbeti oluşturma", ["POST GroupMessages.Send"] = "Grup mesajı gönderme",
        ["POST GroupMessages.AddMember"] = "Gruba üye ekleme", ["DELETE GroupMessages.RemoveMember"] = "Gruptan üye çıkarma",
        ["POST GroupMessages.Leave"] = "Gruptan ayrılma", ["POST Friends.Poke"] = "Arkadaşa dürtme gönderme",
        ["POST Moderation.Report"] = "Şikâyet gönderme", ["POST Moderation.Ban"] = "Üyeye ban uygulama",
        ["POST Moderation.Unban"] = "Üye banını kaldırma", ["POST Moderation.GrantGold"] = "Üyeye altın tanımlama",
        ["POST Playlists.CreateMine"] = "Oynatma listesi oluşturma", ["DELETE Playlists.DeleteMine"] = "Oynatma listesi silme",
        ["POST Playlists.AddTrackToMine"] = "Listeye içerik ekleme", ["DELETE Playlists.RemoveTrackFromMine"] = "Listeden içerik çıkarma"
    };

    public static string Describe(string source, string action)
    {
        if (source == "ui")
        {
            var dot = action.IndexOf('.');
            var screen = dot < 0 ? "" : action[..dot];
            var name = dot < 0 ? action : action[(dot + 1)..];
            var location = screen switch { "room" => "Oda", "lobby" => "Lobi", "admin" => "Yönetim paneli", _ => "Ekran" };
            return $"{location}: {UiActions.GetValueOrDefault(name, "Arayüz hareketi").Replace("menüsü açıldı", "menüsü seçildi", StringComparison.Ordinal)}";
        }
        if (source == "hub")
        {
            var index = action.IndexOf(" (", StringComparison.Ordinal);
            var key = index < 0 ? action : action[..index];
            return HubActions.TryGetValue(key, out var description)
                ? description + (index < 0 ? "" : action[index..])
                : "Oda işlemi (türü belirtilmemiş)";
        }
        if (HttpActions.TryGetValue(action, out var httpDescription)) return httpDescription;
        var space = action.IndexOf(' ');
        var endpoint = space >= 0 ? action[(space + 1)..] : action;
        return HttpActions.FirstOrDefault(item => item.Key.EndsWith($" {endpoint}", StringComparison.Ordinal)).Value
            ?? "Sunucu isteği (işlem türü belirtilmemiş)";
    }
}

public sealed record ActivityAuditPage(ActivityAuditEntry[] Entries, string? NextCursor, long WriteFailures);
public sealed record ActivityAuditFilters(Dictionary<string, string> Users, Dictionary<string, string> Rooms);
public sealed record DailyRoomUsage(int Joins, int UniqueUsers);

public sealed class ActivityAuditService(FirebaseRealtimeDatabase database, ILogger<ActivityAuditService> logger)
{
    private long _writeFailures;
    public long WriteFailures => Interlocked.Read(ref _writeFailures);

    public async Task<bool> RecordAsync(Guid? accountId, string? accountName, Guid? roomId, string? roomName,
        string source, string action, string outcome, int? statusCode = null)
    {
        var now = DateTimeOffset.UtcNow;
        var key = $"{now.ToUnixTimeMilliseconds():D13}-{Guid.NewGuid():N}";
        var entry = new ActivityAuditEntry(key, now.ToUnixTimeMilliseconds(), accountId,
            Trim(accountName, 100), roomId, Trim(roomName, 100), source, action, outcome, statusCode);
        var day = now.ToString("yyyyMMdd", CultureInfo.InvariantCulture);
        var updates = new Dictionary<string, object?>();
        foreach (var index in Indexes(accountId, roomId))
        {
            updates[$"activityAudit/{day}/{index}/all/{key}"] = entry;
            if (outcome == "error") updates[$"activityAudit/{day}/{index}/errors/{key}"] = entry;
        }
        if (accountId is { } userId && entry.AccountName is { } userName)
            updates[$"activityAudit/{day}/directory/users/{userId:N}"] = userName;
        if (roomId is { } room && entry.RoomName is { } name)
            updates[$"activityAudit/{day}/directory/rooms/{room:N}"] = name;
        try
        {
            using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(5));
            await database.PatchRootAsync(updates, timeout.Token);
            return true;
        }
        catch (Exception exception)
        {
            Interlocked.Increment(ref _writeFailures);
            logger.LogError(exception, "Activity audit write failed for {Source} {Action}", source, action);
            return false;
        }
    }

    public async Task<ActivityAuditFilters> GetFiltersAsync(DateOnly date, CancellationToken cancellationToken)
    {
        var today = DateOnly.FromDateTime(DateTime.UtcNow);
        if (date > today || date < today.AddDays(-89)) throw new ArgumentOutOfRangeException(nameof(date));
        var day = date.ToString("yyyyMMdd", CultureInfo.InvariantCulture);
        var users = database.GetAsync<Dictionary<string, string>>($"activityAudit/{day}/directory/users", cancellationToken);
        var rooms = database.GetAsync<Dictionary<string, string>>($"activityAudit/{day}/directory/rooms", cancellationToken);
        await Task.WhenAll(users, rooms);
        return new ActivityAuditFilters(await users ?? [], await rooms ?? []);
    }

    public async Task<Dictionary<string, DailyRoomUsage>> GetRoomUsageAsync(
        DateOnly from, DateOnly to, CancellationToken cancellationToken)
    {
        var today = DateOnly.FromDateTime(DateTime.UtcNow);
        if (from > to || to > today || from < today.AddDays(-89) || to.DayNumber - from.DayNumber >= 90)
            throw new ArgumentOutOfRangeException(nameof(from));
        var days = Enumerable.Range(0, to.DayNumber - from.DayNumber + 1)
            .Select(offset => from.AddDays(offset)).ToArray();
        var usages = await Task.WhenAll(days.Select(day => GetDailyRoomUsageAsync(day, cancellationToken)));
        return days.Select((day, index) => new KeyValuePair<string, DailyRoomUsage>(
                day.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture), usages[index]))
            .ToDictionary(item => item.Key, item => item.Value, StringComparer.Ordinal);
    }

    private async Task<DailyRoomUsage> GetDailyRoomUsageAsync(DateOnly day, CancellationToken cancellationToken)
    {
        var dateKey = day.ToString("yyyyMMdd", CultureInfo.InvariantCulture);
        var path = $"activityAudit/{dateKey}/all/all";
        var users = new HashSet<Guid>();
        var joins = 0;
        string? before = null;
        while (true)
        {
            var rows = await database.GetLastByKeyAsync<ActivityAuditEntry>(path, 501, before, cancellationToken);
            var ordered = rows.OrderByDescending(row => row.Key, StringComparer.Ordinal).ToArray();
            if (ordered.Length == 0) break;
            foreach (var row in ordered)
                if (row.Key != before && row.Value.Source == "hub" && row.Value.Action == "RoomHub.JoinRoom" &&
                    row.Value.Outcome == "success" && row.Value.AccountId is { } accountId)
                {
                    joins++;
                    users.Add(accountId);
                }
            if (ordered.Length < 501) break;
            before = ordered[^1].Key;
        }
        return new DailyRoomUsage(joins, users.Count);
    }

    public async Task<ActivityAuditPage> QueryAsync(DateOnly date, Guid? accountId, Guid? roomId,
        bool errorsOnly, string? cursor, CancellationToken cancellationToken, string? source = null, string? action = null)
    {
        var today = DateOnly.FromDateTime(DateTime.UtcNow);
        if (date > today || date < today.AddDays(-89)) throw new ArgumentOutOfRangeException(nameof(date));
        if (cursor is not null && !Regex.IsMatch(cursor, @"^\d{13}-[0-9a-f]{32}$"))
            throw new ArgumentException("Geçersiz sayfa anahtarı.", nameof(cursor));
        var index = Indexes(accountId, roomId).Last();
        var day = date.ToString("yyyyMMdd", CultureInfo.InvariantCulture);
        const int pageSize = 100;
        var path = $"activityAudit/{day}/{index}/{(errorsOnly ? "errors" : "all")}";
        var entries = new List<ActivityAuditEntry>(pageSize + 1);
        var before = cursor;
        var hasMore = false;
        var scanned = 0;
        var scanLimitReached = false;
        while (entries.Count <= pageSize)
        {
            var rows = await database.GetLastByKeyAsync<ActivityAuditEntry>(path, pageSize + 1, before, cancellationToken);
            var ordered = rows.Where(row => row.Key != before)
                .OrderByDescending(row => row.Key, StringComparer.Ordinal).ToArray();
            if (ordered.Length == 0) break;
            foreach (var row in ordered)
            {
                scanned++;
                if ((source is null || row.Value.Source == source) &&
                    (action is null || row.Value.Action.Contains(action, StringComparison.OrdinalIgnoreCase) ||
                     row.Value.Description.Contains(action, StringComparison.OrdinalIgnoreCase)))
                {
                    entries.Add(row.Value);
                    if (entries.Count > pageSize)
                    {
                        hasMore = true;
                        break;
                    }
                }
            }
            if (hasMore || rows.Count < pageSize + 1) break;
            before = ordered[^1].Key;
            if (scanned >= 5000) { scanLimitReached = true; break; }
        }
        var page = entries.Take(pageSize).ToArray();
        return new ActivityAuditPage(page, hasMore ? page[^1].Id : scanLimitReached ? before : null, WriteFailures);
    }

    public async Task DeleteExpiredAsync(CancellationToken cancellationToken)
    {
        var today = DateOnly.FromDateTime(DateTime.UtcNow);
        foreach (var key in await database.GetChildKeysAsync("activityAudit", cancellationToken))
            if (DateOnly.TryParseExact(key, "yyyyMMdd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var date) &&
                date < today.AddDays(-89))
                await database.DeleteAsync($"activityAudit/{key}", cancellationToken);
    }

    private static IEnumerable<string> Indexes(Guid? accountId, Guid? roomId)
    {
        yield return "all";
        if (accountId is { } account) yield return $"users/{account:N}";
        if (roomId is { } room) yield return $"rooms/{room:N}";
        if (accountId is { } user && roomId is { } roomForUser) yield return $"userRooms/{user:N}/{roomForUser:N}";
    }

    private static string? Trim(string? text, int length) =>
        string.IsNullOrWhiteSpace(text) ? null : text[..Math.Min(text.Length, length)];
}

public sealed class ActivityAuditCleanupService(
    ActivityAuditService audit, GameAnalyticsService gameAnalytics,
    RoomUsageAnalyticsService roomUsageAnalytics, ServiceRequestStore serviceRequests,
    ILogger<ActivityAuditCleanupService> logger) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                await audit.DeleteExpiredAsync(stoppingToken);
                await gameAnalytics.DeleteExpiredAsync(stoppingToken);
                await roomUsageAnalytics.DeleteExpiredAsync(stoppingToken);
                await serviceRequests.DeleteExpiredAsync(stoppingToken);
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested) { break; }
            catch (Exception exception) { logger.LogError(exception, "Expired activity audit cleanup failed."); }
            await Task.Delay(TimeSpan.FromHours(6), stoppingToken);
        }
    }
}
