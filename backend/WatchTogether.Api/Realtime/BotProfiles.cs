using WatchTogether.Infrastructure.Persistence;

namespace WatchTogether.Api.Realtime;

public static class BotProfiles
{
    private static readonly string[] Names =
    [
        "Alara", "Lavin", "Luna", "Mira", "Lorin", "Liya", "Alya", "Vera", "Sera", "Arya",
        "Atlas", "Arven", "Poyraz", "Kuzey", "Pars", "Alp", "Miran", "Ruzgar", "Eymen", "Tuna"
    ];
    public static readonly string[] Avatars =
        ["fox", "cat", "owl", "bunny", "frog", "tiger", "robot", "whale", "dino", "alien",
         "hero-star", "hero-lightning", "hero-nature", "mushroom", "octopus"];

    public static async Task<RoomBot> CreateAsync(
        FirebaseRealtimeDatabase database, string profilesPath, string[] avatars, long now, CancellationToken cancellationToken)
    {
        var accountId = Guid.NewGuid();
        var usernames = new UsernameRegistry(database);
        string name;
        do { name = $"{Names[Random.Shared.Next(Names.Length)]}{Random.Shared.Next(1, 10000)}"; }
        while (!await usernames.TryClaimAsync(name, accountId, cancellationToken));
        var bot = new RoomBot(accountId.ToString("N"), name, avatars[Random.Shared.Next(avatars.Length)]);
        try
        {
            await database.PatchRootAsync(new Dictionary<string, object?>
            {
                [$"accounts/{bot.Id}"] = new FirebaseAccountRecord(accountId, "", "", name, "", now, AvatarId: bot.AvatarId, IsBot: true),
                [$"{profilesPath}/{bot.Id}"] = bot
            }, cancellationToken);
        }
        catch
        {
            await usernames.ReleaseAsync(name, accountId, cancellationToken);
            throw;
        }
        return bot;
    }
}
