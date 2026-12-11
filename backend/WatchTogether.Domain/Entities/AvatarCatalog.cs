namespace WatchTogether.Domain.Entities;

public static class AvatarCatalog
{
    public const string DefaultId = "default-profile";
    private static readonly HashSet<string> ValidIds = new(StringComparer.Ordinal)
    {
        "fox", "cat", "owl", "bear", "bunny", "panda",
        "frog", "tiger", "robot", "whale", "dino", "alien", "pink-cat",
        "hero-star", "hero-lightning", "hero-moon", "hero-nature",
        "astronaut", "wizard", "pirate", "ghost", "bee", "mushroom", "octopus", DefaultId
    };

    public static bool IsValid(string? avatarId) =>
        avatarId is not null && ValidIds.Contains(avatarId);

    public static bool IsSelectable(string? avatarId) =>
        avatarId != DefaultId && IsValid(avatarId);
}
