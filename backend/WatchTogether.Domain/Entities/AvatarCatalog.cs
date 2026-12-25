namespace WatchTogether.Domain.Entities;

public static class AvatarCatalog
{
    public const string DefaultId = "default-profile";
    private static readonly HashSet<string> ValidIds = new(StringComparer.Ordinal)
    {
        "fox", "cat", "owl", "bear", "bunny", "panda",
        "frog", "tiger", "robot", "whale", "dino", "alien", "pink-cat",
        "hero-star", "hero-lightning", "hero-moon", "hero-nature",
        "astronaut", "wizard", "pirate", "ghost", "bee", "mushroom", "octopus",
        "aurora-fox", "moon-cat", "panda-star", "coral-axolotl", "cloud-dragon",
        "neon-robot", "berry-frog", "star-owl", "cosmic-whale", "meadow-bunny",
        "dj-woman", "dj-man", "neon-woman", "moon-wolf",
        "snow-leopard", "detective-raccoon", "space-explorer", "night-explorer", "night-explorer-woman",
        "sun-lion", "ocean-cat",
        "library-raven", "city-adventurer", "bamboo-panda", "steam-robot", "lantern-fox", "sugar-beet",
        "violet-portrait-man", "violet-portrait-woman",
        "moon-wolf-woman", "moon-wolf-man", "golden-portrait-man", "flower-portrait-woman",
        "redhead-portrait-woman", "amber-portrait-woman", "brunette-portrait-woman",
        "neon-mask",
        "crew-smile-boy", "crew-wink-girl", "crew-sunglasses-boy", "crew-redhead-girl",
        "crew-bearded-man", "crew-glasses-girl", "crew-curly-boy", "crew-headphones-girl",
        "crew-cap-boy", "crew-blonde-girl", "crew-thoughtful-boy", "crew-red-hoodie-girl",
        "crew-bangs-girl", "crew-curly-smile-boy", "crew-wink-woman", "crew-golden-boy",
        "admin-gold", "admin-crimson", "admin-sovereign", DefaultId
    };

    public static bool IsValid(string? avatarId) =>
        avatarId is not null && ValidIds.Contains(avatarId);

    public static bool IsSelectable(string? avatarId) =>
        avatarId != DefaultId && IsValid(avatarId);

    public static bool IsAdminOnly(string? avatarId) =>
        avatarId is "admin-gold" or "admin-crimson" or "admin-sovereign";

    public static bool IsPrimaryAdminOnly(string? avatarId) =>
        avatarId == "admin-sovereign";

    public static bool IsAllowedForRole(string? avatarId, bool isAdmin, bool isPrimaryAdmin) =>
        avatarId is not null && (isPrimaryAdmin ? IsAdminOnly(avatarId) :
            isAdmin ? IsAdminOnly(avatarId) && !IsPrimaryAdminOnly(avatarId) : !IsAdminOnly(avatarId));
}
