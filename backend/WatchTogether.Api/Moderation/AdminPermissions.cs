namespace WatchTogether.Api.Moderation;

public static class AdminPermissions
{
    public static readonly IReadOnlySet<string> Menus = new HashSet<string>(StringComparer.Ordinal)
    {
        "overview", "members", "gold", "recovery", "ban", "bans", "reports", "new-report",
        "moderators", "themes", "room-themes", "games", "game-rooms", "social", "buttons", "avatars", "public-rooms"
    };
}
