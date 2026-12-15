namespace WatchTogether.Domain.Entities;

public static class AvatarCatalog
{
    public const string DefaultId = "default-profile";
    private static readonly HashSet<string> PaidIds = new(StringComparer.Ordinal)
    {
        "aurora-fox", "moon-cat", "panda-star", "coral-axolotl", "cloud-dragon",
        "neon-robot", "berry-frog", "star-owl", "cosmic-whale", "meadow-bunny"
    };
    private static readonly HashSet<string> ValidIds = new(StringComparer.Ordinal)
    {
        "fox", "cat", "owl", "bear", "bunny", "panda",
        "frog", "tiger", "robot", "whale", "dino", "alien", "pink-cat",
        "hero-star", "hero-lightning", "hero-moon", "hero-nature",
        "astronaut", "wizard", "pirate", "ghost", "bee", "mushroom", "octopus",
        "aurora-fox", "moon-cat", "panda-star", "coral-axolotl", "cloud-dragon",
        "neon-robot", "berry-frog", "star-owl", "cosmic-whale", "meadow-bunny",
        "dj-woman", "dj-man", "neon-woman", "moon-wolf",
        "snow-leopard", "detective-raccoon", "space-explorer", "sun-lion", "ocean-cat",
        "library-raven", "city-adventurer", "bamboo-panda", "steam-robot", "lantern-fox", "sugar-beet", DefaultId
    };

    public static bool IsValid(string? avatarId) =>
        avatarId is not null && ValidIds.Contains(avatarId);

    public static bool IsSelectable(string? avatarId) =>
        avatarId != DefaultId && IsValid(avatarId);

    public static bool IsPaid(string? avatarId) =>
        avatarId is not null && PaidIds.Contains(avatarId);
}
