using System.Globalization;
using System.Text.RegularExpressions;
using WatchTogether.Infrastructure.Persistence;

namespace WatchTogether.Api.Realtime;

public sealed record ActivityAuditEntry(
    string Id, long Timestamp, Guid? AccountId, string? AccountName, Guid? RoomId,
    string? RoomName, string Source, string Action, string Outcome, int? StatusCode, string? WishText = null)
{
    public string Description => ActivityAuditDescriptions.Describe(Source, Action);
}

public static class ActivityAuditDescriptions
{
    private static readonly Dictionary<string, string> UiActions = new(StringComparer.Ordinal)
    {
        ["screen"] = "Ekran açıldı", ["button"] = "Arayüzde genel işlem yaptı",
        ["new-year-wish"] = "Yeni yıl dileğini görüntüledi",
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
        ["nav-tasks"] = "Günlük görevler bölümüne girdi", ["nav-games"] = "Günlük oyunlar bölümüne girdi",
        ["nav-rooms"] = "Odalar bölümüne girdi", ["nav-messages"] = "Mesajlar bölümüne girdi",
        ["nav-profile"] = "Profilim bölümüne girdi", ["nav-public-rooms"] = "Public odalar bölümüne girdi",
        ["nav-private-rooms"] = "Özel odalar bölümüne girdi", ["nav-vs"] = "VS maçları bölümüne girdi",
        ["profile-gold-history"] = "Altın geçmişine baktı", ["profile-wallet"] = "Cüzdanını açtı",
        ["profile-friends"] = "Arkadaşlar bölümünü açtı", ["profile-rooms"] = "Odalarım bölümünü açtı",
        ["profile-calls"] = "Arama geçmişini açtı",
        ["daily-game-zip"] = "İz Rotası günlük oyununu açtı", ["daily-game-sudoku"] = "Sayı Örgüsü günlük oyununu açtı",
        ["daily-game-back"] = "Günlük oyun listesine döndü", ["daily-game-replay"] = "Günlük oyunu tekrar açtı",
        ["daily-game-hint"] = "Günlük oyun için yardım istedi", ["daily-game-undo"] = "Günlük oyunda son hamlesini geri aldı",
        ["message-open-conversation"] = "Bire bir mesajlaşmayı açtı",
        ["message-open-group"] = "Mesaj grubunu açtı", ["message-create-group"] = "Mesaj grubu oluşturmayı açtı",
        ["message-send"] = "Mesaj gönder düğmesine bastı",
        ["profile-avatar"] = "Avatar seçimini açtı", ["profile-edit-name"] = "Kullanıcı adını düzenlemeyi açtı",
        ["profile-save-name"] = "Kullanıcı adını kaydetti", ["profile-edit-about"] = "Profil açıklamasını düzenlemeyi açtı",
        ["profile-save-about"] = "Profil açıklamasını kaydetti",
        ["mic-on"] = "Mikrofonunu açtı", ["mic-off"] = "Mikrofonunu kapattı",
        ["camera-on"] = "Kamerasını açtı", ["camera-off"] = "Kamerasını kapattı",
        ["camera-switch"] = "Kamerayı değiştirdi", ["listener"] = "Dinleyiciye geçti",
        ["room-settings-open"] = "Oda ayarlarını açtı", ["invite-open"] = "Arkadaş davetlerini açtı",
        ["room-minimize"] = "Odayı küçülttü", ["player-mode"] = "Oynatıcı modunu değiştirdi",
        ["singer-select"] = "Karaoke şarkıcısı seçimi değiştirildi", ["music-volume"] = "Kendi müzik sesi ayarı değiştirildi"
    };
    private static readonly Dictionary<string, string> HubActions = new(StringComparer.Ordinal)
    {
        ["RoomHub.JoinRoom"] = "Odaya katılma", ["RoomHub.LeaveRoom"] = "Odadan ayrılma",
        ["RoomHub.Disconnected"] = "Oda bağlantısının kesilmesi", ["RoomHub.TakeSeat"] = "Mikrofon koltuğuna oturdu",
        ["RoomHub.SelectCinemaSeat"] = "Film koltuğu seçimi", ["RoomHub.SetActiveGame"] = "Oyun seçimi",
        ["RoomHub.SetActiveGameWithPrice"] = "Ücretli oyun seçimi", ["RoomHub.StartPrivateTeamGame"] = "Oyun başlatma",
        ["RoomHub.SetRoomLocked"] = "Oda kilidini değiştirme", ["RoomHub.SetYouTubeEnabled"] = "YouTube modunu değiştirme",
        ["RoomHub.SetYouTubeEnabledWithPrice"] = "Ücretli YouTube modunu değiştirme",
        ["RoomHub.SetOkey101PairConsent"] = "101 Okey eşleşme tercihini değiştirme",
        ["RoomHub.LeaveSeat"] = "Mikrofon koltuğundan ayrıldı", ["RoomHub.SetKaraokeMode"] = "Karaoke modunu değiştirme",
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
            if (name == "screen")
                return screen switch
                {
                    "lobby" => "Ana sayfayı açtı",
                    "room" => "Odaya girdi",
                    "admin" => "Yönetim panelini açtı",
                    _ => "Uygulamayı açtı"
                };
            if (UiActions.TryGetValue(name, out var description) &&
                (name.StartsWith("nav-", StringComparison.Ordinal) ||
                 name.StartsWith("profile-", StringComparison.Ordinal) ||
                 name.StartsWith("daily-game-", StringComparison.Ordinal) ||
                 name.StartsWith("message-", StringComparison.Ordinal) ||
                 name is "mic-on" or "mic-off" or "camera-on" or "camera-off" or "camera-switch" or "listener" or
                     "room-settings-open" or "invite-open" or "room-minimize" or "player-mode" or "singer-select" or "music-volume"))
                return description;
            var location = screen switch { "room" => "Oda", "lobby" => "Ana ekran", "admin" => "Yönetim paneli", _ => "Ekran" };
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
public sealed record DailyAccountActivity(Guid AccountId, string DisplayName, bool IsGuest, long? LastActiveAt);
public sealed record DailyActivityReport(string Date, DailyAccountActivity[] ActiveUsers, DailyAccountActivity[] InactiveUsers);

public sealed class ActivityAuditService(FirebaseRealtimeDatabase database, ILogger<ActivityAuditService> logger)
{
    private long _writeFailures;
    public long WriteFailures => Interlocked.Read(ref _writeFailures);

    public async Task<bool> RecordAsync(Guid? accountId, string? accountName, Guid? roomId, string? roomName,
        string source, string action, string outcome, int? statusCode = null, string? wishText = null)
    {
        var now = DateTimeOffset.UtcNow;
        var key = $"{now.ToUnixTimeMilliseconds():D13}-{Guid.NewGuid():N}";
        var entry = new ActivityAuditEntry(key, now.ToUnixTimeMilliseconds(), accountId,
            Trim(accountName, 100), roomId, Trim(roomName, 100), source, action, outcome, statusCode, wishText);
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

    public async Task<DailyActivityReport> GetDailyActivityAsync(DateOnly date, CancellationToken cancellationToken)
    {
        var today = DateOnly.FromDateTime(DateTime.UtcNow);
        if (date > today || date < today.AddDays(-89))
            throw new ArgumentOutOfRangeException(nameof(date), "Tarih son 90 gün içinde olmalı.");

        var accountsTask = database.GetAsync<Dictionary<string, FirebaseAccountRecord>>("accounts", cancellationToken);
        var accountActivity = new Dictionary<Guid, long>();
        var day = date.ToString("yyyyMMdd", CultureInfo.InvariantCulture);
        var path = $"activityAudit/{day}/all/all";
        string? before = null;
        while (true)
        {
            var rows = await database.GetLastByKeyAsync<ActivityAuditEntry>(path, 501, before, cancellationToken);
            var ordered = rows.Where(row => row.Key != before)
                .OrderByDescending(row => row.Key, StringComparer.Ordinal).ToArray();
            if (ordered.Length == 0) break;
            foreach (var row in ordered)
            {
                if (row.Value.AccountId is not { } accountId || accountId == Guid.Empty) continue;
                accountActivity[accountId] = Math.Max(accountActivity.GetValueOrDefault(accountId), row.Value.Timestamp);
            }
            if (rows.Count < 501) break;
            before = ordered[^1].Key;
        }

        var endOfDay = new DateTimeOffset(date.AddDays(1).ToDateTime(TimeOnly.MinValue, DateTimeKind.Utc))
            .ToUnixTimeMilliseconds();
        var accounts = await accountsTask ?? [];
        var active = new List<DailyAccountActivity>();
        var inactive = new List<DailyAccountActivity>();
        foreach (var account in accounts.Values)
        {
            if (account.IsBot || account.Id == Guid.Empty || account.CreatedAt >= endOfDay) continue;
            var user = new DailyAccountActivity(account.Id, account.DisplayName, account.IsGuest,
                accountActivity.GetValueOrDefault(account.Id) is var lastActiveAt && lastActiveAt > 0 ? lastActiveAt : null);
            if (user.LastActiveAt is not null) active.Add(user);
            else inactive.Add(user);
        }

        return new DailyActivityReport(date.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
            active.OrderByDescending(user => user.LastActiveAt).ThenBy(user => user.DisplayName, StringComparer.Ordinal).ToArray(),
            inactive.OrderBy(user => user.DisplayName, StringComparer.Ordinal).ToArray());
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
        bool errorsOnly, string? cursor, CancellationToken cancellationToken, string? source = null, string? action = null,
        IReadOnlySet<Guid>? excludedAccounts = null)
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
                if ((row.Value.AccountId is not { } actor || excludedAccounts?.Contains(actor) != true) &&
                    (source is null || row.Value.Source == source) &&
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
