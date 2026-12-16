namespace WatchTogether.Domain.Entities;

public sealed record AvatarPresentationOptions(string GroupId = "general", int Price = 0, string? ThemeId = null)
{
    public static AvatarPresentationOptions DefaultFor(string? avatarId) =>
        avatarId is "night-explorer" or "night-explorer-woman"
            ? new(ThemeId: "night-lounge")
            : new();
}
