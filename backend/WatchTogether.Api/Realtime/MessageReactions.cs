namespace WatchTogether.Api.Realtime;

public static class MessageReactions
{
    private static readonly HashSet<string> Allowed = ["♥️", "😄", "😮", "🥲", "😡"];

    public static bool IsAllowed(string? emoji) => emoji is not null && Allowed.Contains(emoji);

    public static Dictionary<string, string> Toggle(Dictionary<string, string>? reactions, string actor, string emoji)
    {
        var result = reactions is null ? new Dictionary<string, string>() : new Dictionary<string, string>(reactions);
        if (result.GetValueOrDefault(actor) == emoji) result.Remove(actor);
        else result[actor] = emoji;
        return result;
    }
}

public sealed record SetMessageReactionRequest(string? Emoji);
