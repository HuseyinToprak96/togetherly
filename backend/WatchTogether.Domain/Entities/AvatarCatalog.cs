namespace WatchTogether.Domain.Entities;

public static class AvatarCatalog
{
    private static readonly HashSet<string> ValidIds = new(StringComparer.Ordinal)
    {
        "fox", "cat", "owl", "bear", "bunny", "panda",
        "frog", "tiger", "robot", "whale", "dino", "alien"
    };

    public static bool IsValid(string? avatarId) =>
        avatarId is not null && ValidIds.Contains(avatarId);
}
