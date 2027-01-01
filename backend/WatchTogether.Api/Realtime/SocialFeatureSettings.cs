using WatchTogether.Infrastructure.Persistence;

namespace WatchTogether.Api.Realtime;

public sealed record SocialTariff(int Price, int? DurationMinutes);
public sealed record GiftTariff(string Id, string Name, int Amount, int Fee);
public sealed record GiftPrice(int Amount, int Fee);
public sealed record DailyRoomUsageLimits(int VoiceJoins = 10, int TimeExtensions = 5);
public sealed record PairRoomDurationOption(int Hours, int Price);
public sealed record PairRoomDurationSettings(PairRoomDurationOption Short, PairRoomDurationOption Long);
public sealed record WelcomePopupSettings(bool Enabled, string Title, string Message, long Revision);
public sealed record UsernameChangePolicy(int CooldownHours = 0, int InappropriatePrice = 0);
public sealed record OperationTariffs(
    int Camera = 0,
    int CallInvitation = 0,
    int VoiceEntry = 0,
    int TimeExtension = 0,
    int MemberTimeExtension = 0,
    int RoomCreation = 0,
    int PrivateRoomCreation = 0,
    int PrivateYouTube = 0,
    int PrivateElementParkour = 0,
    int PrivateBackgammon = 0,
    int PrivateMemoryMatch = 0,
    int PrivateTaboo = 0,
    int PrivateOkey101 = 0,
    int Okey101Flag = 0,
    int Okey101Match = 0,
    int PrivateBatak = 0,
    int PrivatePisti = 0,
    int PrivateDrawGuess = 0,
    int PrivateTeamQuiz = 0,
    int PrivateTeamLudo = 0,
    int PrivateWordChain = 0);
public sealed record PrivateTeamGameTariffs(
    int Batak,
    int Pisti,
    int DrawGuess,
    int TeamQuiz,
    int TeamLudo,
    int WordChain);

public sealed class SocialFeatureSettings(FirebaseRealtimeDatabase database)
{
    private const string Path = "settings/socialFeatures";
    private const string DailyRoomUsageLimitsPath = "settings/dailyRoomUsageLimits";
    private const string RoomPollSettingsPath = "settings/roomPoll";
    public const string Calls = "private-calls";
    public const string Pokes = "pokes";
    public const string Messages = "direct-messages";
    public const string GroupMessages = "group-messages";
    public const string FriendRequests = "friend-requests";
    public const string Gold = "gold";
    public const string GoldPurchase = "gold-purchase";
    public const string RoomLock = "room-lock";
    public const string ScreenShare = "screen-share";
    public const string NotifyFriendRequests = "notify-friend-requests";
    public const string NotifyRoomInvites = "notify-room-invites";
    public const string NotifyRoomArrivals = "notify-room-arrivals";
    public const string NotifyFriendPokes = "notify-friend-pokes";
    public const string NotifyMissedCalls = "notify-missed-calls";
    public const string NotifyDirectMessages = "notify-direct-messages";
    public const string NotifyFriendPublicRooms = "notify-friend-public-rooms";
    public const string AdminRoomRequests = "admin-room-requests";
    public const string RoomGames = "room-games";
    public const string RoomYouTube = "room-youtube";
    public const string RoomCamera = "room-camera";
    public const string RoomSongMode = "room-song-mode";
    public const string RoomCinemaMode = "room-cinema-mode";
    public const string RoomKaraokeMode = "room-karaoke-mode";
    public const string VsRoomsTab = "vs-rooms-tab";
    public const string PublicRoomCreation = "public-room-creation";
    public const string PairRoomCreation = "pair-room-creation";
    public const string ModernAppearance = "modern-appearance";
    public const string SeasonalWeather = "seasonal-weather";
    public const string NewYearMode = "new-year-mode";
    private static readonly string[] TariffFeatures = [Calls, Pokes, Messages, GroupMessages, FriendRequests];
    private static readonly string[] ButtonFeatures =
        [AdminRoomRequests, RoomGames, RoomYouTube, RoomCamera, RoomSongMode, RoomCinemaMode, RoomKaraokeMode, VsRoomsTab];
    private static readonly string[] NotificationFeatures =
    [
        NotifyFriendRequests, NotifyRoomInvites, NotifyRoomArrivals, NotifyFriendPokes,
        NotifyMissedCalls, NotifyDirectMessages, NotifyFriendPublicRooms
    ];
    private static readonly string[] Features =
        [Calls, Pokes, Messages, GroupMessages, FriendRequests, Gold, GoldPurchase, RoomLock, ScreenShare,
            PublicRoomCreation, PairRoomCreation, ModernAppearance, SeasonalWeather, NewYearMode, .. NotificationFeatures, .. ButtonFeatures];
    private static readonly GiftTariff[] DefaultGifts =
    [
        new("rocket", "Roket", 1500, 75), new("galaxy", "Galaksi", 1000, 50),
        new("trophy", "Kupa", 750, 37), new("crown", "Taç", 500, 25),
        new("castle", "Şato", 400, 20), new("planet", "Gezegen", 300, 15),
        new("diamond", "Elmas", 250, 12), new("butterfly", "Kelebek", 200, 10),
        new("rainbow", "Gökkuşağı", 150, 7), new("star", "Yıldız", 100, 5),
        new("moon", "Ay", 75, 3), new("heart", "Kalp", 50, 2),
        new("clover", "Yonca", 40, 2), new("cupcake", "Pasta", 30, 1),
        new("flower", "Çiçek", 25, 1), new("coffee", "Kahve", 20, 1),
        new("music", "Müzik", 15, 0), new("cherry", "Kiraz", 10, 0),
        new("sun", "Güneş", 5, 0), new("sparkle", "Işıltı", 2, 0)
    ];

    public SemaphoreSlim ChangeGate { get; } = new(1, 1);
    public async Task<PairRoomDurationSettings> GetPairRoomDurationSettingsAsync(CancellationToken cancellationToken = default)
    {
        var settings = await database.GetAsync<PairRoomDurationSettings>("settings/pairRoomDurations", cancellationToken)
            ?? new(new(12, 50), new(24, 80));
        if (!ValidPairRoomDurationSettings(settings))
            throw new InvalidOperationException("İkili oda süre ayarları geçersiz.");
        return settings;
    }

    public static bool ValidPairRoomDurationSettings(PairRoomDurationSettings? settings) =>
        settings?.Short is { Hours: >= 1 and <= 720, Price: >= 0 and <= 1000000 } &&
        settings.Long is { Hours: >= 1 and <= 720, Price: >= 0 and <= 1000000 } &&
        settings.Short.Hours < settings.Long.Hours;

    public Task SetPairRoomDurationSettingsAsync(PairRoomDurationSettings settings, CancellationToken cancellationToken = default)
    {
        if (!ValidPairRoomDurationSettings(settings)) throw new ArgumentException("İkili oda süre ayarları geçersiz.");
        return database.PatchRootAsync(new Dictionary<string, object?> { ["settings/pairRoomDurations"] = settings }, cancellationToken);
    }
    public async Task<RoomPollSettings> GetRoomPollSettingsAsync(CancellationToken cancellationToken = default)
    {
        var settings = await database.GetAsync<RoomPollSettings>(RoomPollSettingsPath, cancellationToken) ?? new();
        if (settings.DurationSeconds is < 5 or > 3600)
            throw new InvalidOperationException("Anket süresi geçersiz.");
        return settings;
    }

    public Task SetRoomPollSettingsAsync(RoomPollSettings settings, CancellationToken cancellationToken = default)
    {
        if (settings.DurationSeconds is < 5 or > 3600) throw new ArgumentOutOfRangeException(nameof(settings));
        return database.PatchRootAsync(new Dictionary<string, object?> { [RoomPollSettingsPath] = settings }, cancellationToken);
    }
    public async Task<int> GetDailyFriendRequestLimitAsync(CancellationToken cancellationToken = default)
    {
        var limit = await database.GetAsync<int?>("settings/dailyFriendRequestLimit", cancellationToken) ?? 0;
        if (limit is < 0 or > 10000) throw new InvalidOperationException("Günlük arkadaşlık isteği sınırı geçersiz.");
        return limit;
    }

    public Task SetDailyFriendRequestLimitAsync(int limit)
    {
        if (limit is < 0 or > 10000) throw new ArgumentOutOfRangeException(nameof(limit));
        return database.PatchRootAsync(new Dictionary<string, object?> { ["settings/dailyFriendRequestLimit"] = limit });
    }

    public async Task<DailyRoomUsageLimits> GetDailyRoomUsageLimitsAsync(CancellationToken cancellationToken = default)
    {
        var limits = await database.GetAsync<DailyRoomUsageLimits>(DailyRoomUsageLimitsPath, cancellationToken) ?? new();
        if (!ValidDailyRoomUsageLimits(limits))
            throw new InvalidOperationException("Günlük oda kullanım sınırı ayarları geçersiz.");
        return limits;
    }

    public Task SetDailyRoomUsageLimitsAsync(DailyRoomUsageLimits limits, CancellationToken cancellationToken = default)
    {
        if (!ValidDailyRoomUsageLimits(limits))
            throw new ArgumentException("Günlük oda kullanım sınırı ayarları geçersiz.", nameof(limits));
        return database.PatchRootAsync(
            new Dictionary<string, object?> { [DailyRoomUsageLimitsPath] = limits }, cancellationToken);
    }

    public static bool ValidDailyRoomUsageLimits(DailyRoomUsageLimits? limits) =>
        limits is not null && limits.VoiceJoins is >= 0 and <= 10000 &&
        limits.TimeExtensions is >= 0 and <= 10000;

    public static bool IsKnown(string feature) => Features.Contains(feature);
    public static bool IsButtonFeature(string feature) => ButtonFeatures.Contains(feature);
    public static bool HasTariff(string feature) => TariffFeatures.Contains(feature);
    private static bool DefaultEnabled(string feature) => feature is not (ScreenShare or ModernAppearance or GoldPurchase or VsRoomsTab);

    public async Task<GiftTariff[]> GetGiftsAsync(CancellationToken cancellationToken = default)
    {
        var saved = await database.GetAsync<Dictionary<string, GiftPrice>>("settings/giftTariffs", cancellationToken);
        if (saved is null) return DefaultGifts.ToArray();
        if (saved.Count != DefaultGifts.Length || DefaultGifts.Any(gift => !saved.ContainsKey(gift.Id)))
            throw new InvalidOperationException("Hediye ücret ayarları geçersiz.");
        var gifts = DefaultGifts.Select(gift => saved[gift.Id] is { } price
            ? gift with { Amount = price.Amount, Fee = price.Fee }
            : throw new InvalidOperationException("Hediye ücret ayarları geçersiz.")).ToArray();
        if (!ValidGifts(gifts)) throw new InvalidOperationException("Hediye ücret ayarları geçersiz.");
        return gifts;
    }

    public static bool ValidGifts(IReadOnlyCollection<GiftTariff>? gifts) =>
        gifts is not null && gifts.Count == DefaultGifts.Length && gifts.All(gift => gift is not null) &&
        gifts.Select(gift => gift.Id).Distinct().Count() == DefaultGifts.Length &&
        gifts.All(gift => gift.Amount is >= 1 and <= 1000000 && gift.Fee >= 0 && gift.Fee < gift.Amount &&
            DefaultGifts.Any(known => known.Id == gift.Id && known.Name == gift.Name));

    public Task SetGiftsAsync(IReadOnlyCollection<GiftTariff> gifts)
    {
        if (!ValidGifts(gifts)) throw new ArgumentException("Hediye ücret ayarları geçersiz.");
        return database.PatchRootAsync(new Dictionary<string, object?>
        {
            ["settings/giftTariffs"] = gifts.ToDictionary(gift => gift.Id, gift => new GiftPrice(gift.Amount, gift.Fee))
        });
    }

    public async Task<OperationTariffs> GetOperationTariffsAsync(CancellationToken cancellationToken = default)
    {
        var result = await database.GetAsync<OperationTariffs>("settings/operationTariffs", cancellationToken) ?? new();
        if (!ValidOperationTariffs(result)) throw new InvalidOperationException("İşlem ücret ayarları geçersiz.");
        return result;
    }

    public async Task<OperationTariffs> GetEffectiveOperationTariffsAsync(CancellationToken cancellationToken = default) =>
        await IsEnabledAsync(Gold, cancellationToken) ? await GetOperationTariffsAsync(cancellationToken) : new();

    public static bool ValidOperationTariffs(OperationTariffs tariff) =>
        new[] { tariff.Camera, tariff.CallInvitation, tariff.VoiceEntry, tariff.TimeExtension, tariff.MemberTimeExtension, tariff.RoomCreation,
            tariff.PrivateRoomCreation, tariff.PrivateYouTube, tariff.PrivateElementParkour, tariff.PrivateBackgammon,
            tariff.PrivateMemoryMatch, tariff.PrivateTaboo, tariff.PrivateOkey101, tariff.Okey101Flag, tariff.Okey101Match,
            tariff.PrivateBatak, tariff.PrivatePisti, tariff.PrivateDrawGuess, tariff.PrivateTeamQuiz, tariff.PrivateTeamLudo,
            tariff.PrivateWordChain }
            .All(price => price is >= 0 and <= 1000000);

    public async Task<PrivateTeamGameTariffs> GetPrivateTeamGameTariffsAsync(CancellationToken cancellationToken = default)
    {
        var tariffs = await GetOperationTariffsAsync(cancellationToken);
        return new(tariffs.PrivateBatak, tariffs.PrivatePisti, tariffs.PrivateDrawGuess, tariffs.PrivateTeamQuiz,
            tariffs.PrivateTeamLudo, tariffs.PrivateWordChain);
    }

    public async Task SetPrivateTeamGameTariffsAsync(PrivateTeamGameTariffs tariffs, CancellationToken cancellationToken = default)
    {
        if (tariffs is null || new[] { tariffs.Batak, tariffs.Pisti, tariffs.DrawGuess, tariffs.TeamQuiz, tariffs.TeamLudo, tariffs.WordChain }
                .Any(price => price is < 0 or > 1000000))
            throw new ArgumentException("Takım oyunu ücret ayarları geçersiz.", nameof(tariffs));
        var current = await GetOperationTariffsAsync(cancellationToken);
        await SetOperationTariffsAsync(current with
        {
            PrivateBatak = tariffs.Batak,
            PrivatePisti = tariffs.Pisti,
            PrivateDrawGuess = tariffs.DrawGuess,
            PrivateTeamQuiz = tariffs.TeamQuiz,
            PrivateTeamLudo = tariffs.TeamLudo,
            PrivateWordChain = tariffs.WordChain
        });
    }

    public Task SetOperationTariffsAsync(OperationTariffs tariff)
    {
        if (!ValidOperationTariffs(tariff)) throw new ArgumentException("İşlem ücret ayarları geçersiz.");
        return database.PatchRootAsync(new Dictionary<string, object?> { ["settings/operationTariffs"] = tariff });
    }

    public async Task<UsernameChangePolicy> GetUsernameChangePolicyAsync(CancellationToken cancellationToken = default) =>
        await database.GetAsync<UsernameChangePolicy>("settings/usernameChangePolicy", cancellationToken) ?? new();

    public Task SetUsernameChangePolicyAsync(UsernameChangePolicy policy, CancellationToken cancellationToken = default)
    {
        if (policy.CooldownHours is < 0 or > 87600 ||
            policy.InappropriatePrice is < 0 or > 1000000)
            throw new ArgumentException("Geçersiz kullanıcı adı değiştirme ayarları.", nameof(policy));
        return database.PatchRootAsync(new Dictionary<string, object?>
        {
            ["settings/usernameChangePolicy"] = policy
        }, cancellationToken);
    }

    public async Task<WelcomePopupSettings> GetWelcomePopupAsync(CancellationToken cancellationToken = default)
    {
        var saved = await database.GetAsync<WelcomePopupSettings>("settings/welcomePopup", cancellationToken);
        if (saved is null)
            return new(
                true,
                "Togetherly Test Uygulaması",
                "Merhaba! Togetherly şu anda test aşamasında olan bir uygulamadır. Ticari amaçla kullanılmamaktadır. Denemeleriniz sırasında karşılaşabileceğiniz hatalar için bize geri bildirim verebilirsiniz.",
                1);
        if (saved.Title is null || saved.Message is null ||
            saved.Title.Length is < 1 or > 120 ||
            saved.Message.Length is < 1 or > 2000)
            throw new InvalidOperationException("Açılış bilgilendirme ayarları geçersiz.");
        return saved;
    }

    public Task SetWelcomePopupAsync(WelcomePopupSettings settings)
    {
        if (settings.Title is null || settings.Message is null ||
            settings.Title.Length is < 1 or > 120 ||
            settings.Message.Length is < 1 or > 2000)
            throw new ArgumentException("Açılış bilgilendirme ayarları geçersiz.");
        return database.PatchRootAsync(new Dictionary<string, object?>
        {
            ["settings/welcomePopup"] = settings
        });
    }

    public async Task<Dictionary<string, bool>> GetAsync(CancellationToken cancellationToken = default)
    {
        var saved = await database.GetAsync<Dictionary<string, bool>>(Path, cancellationToken);
        return Features.ToDictionary(feature => feature,
            feature => saved is not null && saved.TryGetValue(feature, out var enabled) ? enabled : DefaultEnabled(feature));
    }

    public async Task<bool> IsEnabledAsync(string feature, CancellationToken cancellationToken = default)
    {
        if (!IsKnown(feature)) throw new ArgumentException("Bilinmeyen özellik.", nameof(feature));
        return await database.GetAsync<bool?>($"{Path}/{feature}", cancellationToken) ?? DefaultEnabled(feature);
    }

    public async Task SetAsync(string feature, bool enabled)
    {
        if (!IsKnown(feature)) throw new ArgumentException("Bilinmeyen özellik.", nameof(feature));
        await database.PatchRootAsync(new Dictionary<string, object?> { [$"{Path}/{feature}"] = enabled });
    }

    public Task<int?> GetCallDurationAsync(CancellationToken cancellationToken = default) =>
        database.GetAsync<int?>("settings/privateCallDurationMinutes", cancellationToken);

    public Task SetCallDurationAsync(int? durationMinutes) =>
        database.PatchRootAsync(new Dictionary<string, object?>
        {
            ["settings/privateCallDurationMinutes"] = durationMinutes
        });

    public async Task<SocialTariff> GetTariffAsync(string feature, CancellationToken cancellationToken = default)
    {
        if (!TariffFeatures.Contains(feature)) throw new ArgumentException("Bilinmeyen özellik.", nameof(feature));
        var tariff = await database.GetAsync<SocialTariff>($"settings/socialTariffs/{feature}", cancellationToken);
        var duration = feature == Calls
            ? await GetCallDurationAsync(cancellationToken)
            : tariff?.DurationMinutes;
        var result = new SocialTariff(tariff?.Price ?? 0, duration);
        if (result.Price is < 0 or > 1000000 || result.DurationMinutes is <= 0 or > 43200 ||
            (feature is Pokes or FriendRequests && result.DurationMinutes is not null))
            throw new InvalidOperationException("Sosyal ücret ayarları geçersiz.");
        return result;
    }

    public async Task<SocialTariff> GetEffectiveTariffAsync(string feature, CancellationToken cancellationToken = default)
    {
        var tariff = await GetTariffAsync(feature, cancellationToken);
        return await IsEnabledAsync(Gold, cancellationToken) ? tariff : tariff with { Price = 0 };
    }

    public async Task<Dictionary<string, SocialTariff>> GetTariffsAsync(CancellationToken cancellationToken = default)
    {
        var tariffs = await Task.WhenAll(TariffFeatures.Select(feature => GetTariffAsync(feature, cancellationToken)));
        return TariffFeatures.Select((feature, index) => (feature, tariff: tariffs[index]))
            .ToDictionary(item => item.feature, item => item.tariff);
    }

    public Task SetTariffAsync(string feature, SocialTariff tariff)
    {
        if (!TariffFeatures.Contains(feature) || tariff.Price is < 0 or > 1000000 ||
            tariff.DurationMinutes is <= 0 or > 43200 ||
            (feature is Pokes or FriendRequests && tariff.DurationMinutes is not null))
            throw new ArgumentException("Sosyal ücret ayarları geçersiz.");
        var updates = new Dictionary<string, object?> { [$"settings/socialTariffs/{feature}"] = tariff };
        if (feature == Calls) updates["settings/privateCallDurationMinutes"] = tariff.DurationMinutes;
        return database.PatchRootAsync(updates);
    }
}
