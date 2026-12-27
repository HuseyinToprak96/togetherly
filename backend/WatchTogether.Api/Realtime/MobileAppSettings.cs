namespace WatchTogether.Api.Realtime;

public sealed record MobileAppPlatformSettings(string? Label, string? Status, string? Url);

public sealed record MobileAppSettings(
    string? Eyebrow,
    string? Heading,
    string? Description,
    MobileAppPlatformSettings? GooglePlay,
    MobileAppPlatformSettings? AppStore)
{
    public const string Path = "settings/mobileApps";
    public static MobileAppSettings Defaults { get; } = new(
        "MOBİL UYGULAMALAR",
        "Togetherly cebine geliyor",
        "Android ve iOS için Togetherly uygulamaları.",
        new("GOOGLE PLAY", "Yakında", null),
        new("APP STORE", "Yakında", null));

    public MobileAppSettings Normalize() => new(
        NormalizeText(Eyebrow, Defaults.Eyebrow!, 40, allowEmpty: true),
        NormalizeText(Heading, Defaults.Heading!, 120, allowEmpty: false),
        NormalizeText(Description, Defaults.Description!, 240, allowEmpty: true),
        NormalizePlatform(GooglePlay, Defaults.GooglePlay!),
        NormalizePlatform(AppStore, Defaults.AppStore!));

    public static bool TryNormalize(MobileAppSettings? settings, out MobileAppSettings normalized)
    {
        normalized = Defaults;
        if (settings is null ||
            settings.Eyebrow is null || settings.Eyebrow.Trim().Length > 40 ||
            string.IsNullOrWhiteSpace(settings.Heading) || settings.Heading.Trim().Length > 120 ||
            settings.Description is null || settings.Description.Trim().Length > 240 ||
            settings.GooglePlay is not { } googlePlay ||
            settings.AppStore is not { } appStore ||
            !TryNormalizePlatform(googlePlay, out var normalizedGooglePlay) ||
            !TryNormalizePlatform(appStore, out var normalizedAppStore))
            return false;

        normalized = new(
            settings.Eyebrow.Trim(),
            settings.Heading.Trim(),
            settings.Description.Trim(),
            normalizedGooglePlay,
            normalizedAppStore);
        return true;
    }

    private static string NormalizeText(string? value, string fallback, int maxLength, bool allowEmpty)
    {
        if (value is null) return fallback;
        var trimmed = value.Trim();
        return trimmed.Length > maxLength || (!allowEmpty && trimmed.Length == 0) ? fallback : trimmed;
    }

    private static MobileAppPlatformSettings NormalizePlatform(
        MobileAppPlatformSettings? value,
        MobileAppPlatformSettings fallback)
    {
        if (value is null) return fallback;
        var label = string.IsNullOrWhiteSpace(value.Label) || value.Label.Trim().Length > 40
            ? fallback.Label
            : value.Label.Trim();
        var status = value.Status?.Trim();
        if (status?.Length > 40) status = null;
        var candidateUrl = value.Url?.Trim();
        var url = ValidHttpsUrl(candidateUrl) && !string.IsNullOrEmpty(candidateUrl) ? candidateUrl : null;
        return new(label, status, url);
    }

    private static bool TryNormalizePlatform(
        MobileAppPlatformSettings value,
        out MobileAppPlatformSettings normalized)
    {
        normalized = Defaults.GooglePlay!;
        var label = value.Label?.Trim();
        var status = value.Status?.Trim();
        var url = value.Url?.Trim();
        if (string.IsNullOrEmpty(label) || label.Length > 40 ||
            status?.Length > 40 ||
            (url is not null && url.Length > 2048) ||
            !ValidHttpsUrl(url))
            return false;

        normalized = new(label, string.IsNullOrEmpty(status) ? null : status, string.IsNullOrEmpty(url) ? null : url);
        return true;
    }

    private static bool ValidHttpsUrl(string? value) =>
        string.IsNullOrEmpty(value) ||
        (Uri.TryCreate(value, UriKind.Absolute, out var uri) &&
         uri.Scheme == Uri.UriSchemeHttps &&
         !string.IsNullOrWhiteSpace(uri.Host) &&
         string.IsNullOrEmpty(uri.UserInfo));
}
