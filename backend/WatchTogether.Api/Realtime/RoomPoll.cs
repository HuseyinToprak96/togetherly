namespace WatchTogether.Api.Realtime;

public sealed record RoomPollView(Guid Id, string Question, string[] Options, int[] Counts, long EndsAt, long Revision);

public sealed class RoomPoll(string question, string[] options, long endsAt)
{
    public Guid Id { get; } = Guid.NewGuid();
    public string Question { get; } = question;
    public string[] Options { get; } = options;
    public long EndsAt { get; private set; } = endsAt;
    public long Revision { get; private set; } = 1;
    private readonly Dictionary<Guid, int> _votes = [];

    public int? VoteFor(Guid accountId) => _votes.TryGetValue(accountId, out var option) ? option : null;

    public void Vote(Guid accountId, int option, long now)
    {
        if (now >= EndsAt) throw new InvalidOperationException("Anket sona erdi.");
        if (option < 0 || option >= Options.Length) throw new ArgumentOutOfRangeException(nameof(option));
        _votes[accountId] = option;
        Revision++;
    }

    public void Close(long now)
    {
        if (now >= EndsAt) return;
        EndsAt = now;
        Revision++;
    }

    public RoomPollView View() => new(Id, Question, Options.ToArray(),
        Enumerable.Range(0, Options.Length).Select(index => _votes.Values.Count(vote => vote == index)).ToArray(),
        EndsAt, Revision);
}

public sealed record RoomPollSettings(bool Enabled = true, int DurationSeconds = 30);
