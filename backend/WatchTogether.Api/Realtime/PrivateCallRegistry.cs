namespace WatchTogether.Api.Realtime;

public sealed record PrivateCall(Guid Id, Guid CallerId, Guid RecipientId, string CallerConnection, string? RecipientConnection, string CallerName);

public sealed class PrivateCallRegistry
{
    private readonly object _sync = new();
    private readonly Dictionary<Guid, HashSet<string>> _connections = [];
    private readonly Dictionary<Guid, PrivateCall> _calls = [];

    public void Connect(Guid accountId, string connectionId)
    {
        lock (_sync)
        {
            if (!_connections.TryGetValue(accountId, out var connections))
                _connections[accountId] = connections = [];
            connections.Add(connectionId);
        }
    }

    public PrivateCall? Start(Guid id, Guid caller, Guid recipient, string connectionId, string callerName = "Arkadaşın")
    {
        lock (_sync)
        {
            if (id == Guid.Empty || caller == recipient || !IsConnected(caller, connectionId))
                throw new InvalidOperationException("Arama başlatılamadı.");
            if (_calls.ContainsKey(caller) || _calls.ContainsKey(recipient))
                throw new InvalidOperationException("Kullanıcılardan biri zaten bir aramada.");
            if (!_connections.TryGetValue(recipient, out var connections) || connections.Count == 0)
                return null;
            var call = new PrivateCall(id, caller, recipient, connectionId, null, callerName);
            _calls.Add(caller, call);
            _calls.Add(recipient, call);
            return call;
        }
    }

    public Guid PendingCaller(Guid id, Guid recipient, string connectionId)
    {
        lock (_sync)
        {
            if (!_calls.TryGetValue(recipient, out var call) || call.Id != id ||
                call.RecipientId != recipient || call.RecipientConnection is not null || !IsConnected(recipient, connectionId))
                throw new InvalidOperationException("Arama artık mevcut değil.");
            return call.CallerId;
        }
    }

    public PrivateCall Accept(Guid id, Guid recipient, string connectionId)
    {
        lock (_sync)
        {
            PendingCaller(id, recipient, connectionId);
            var call = _calls[recipient] with { RecipientConnection = connectionId };
            _calls[call.CallerId] = call;
            _calls[call.RecipientId] = call;
            return call;
        }
    }

    public string SignalTarget(Guid id, Guid accountId, string connectionId)
    {
        lock (_sync)
        {
            if (!_calls.TryGetValue(accountId, out var call) || call.Id != id || call.RecipientConnection is null)
                throw new InvalidOperationException("Aktif arama bulunamadı.");
            if (call.CallerId == accountId && call.CallerConnection == connectionId) return call.RecipientConnection;
            if (call.RecipientId == accountId && call.RecipientConnection == connectionId) return call.CallerConnection;
            throw new InvalidOperationException("Bu aramaya erişim iznin yok.");
        }
    }

    public PrivateCall End(Guid id, Guid accountId, string connectionId)
    {
        lock (_sync)
        {
            if (!_calls.TryGetValue(accountId, out var call) || call.Id != id ||
                (call.CallerId == accountId ? call.CallerConnection != connectionId :
                    call.RecipientConnection is null ? !IsConnected(accountId, connectionId) : call.RecipientConnection != connectionId))
                throw new InvalidOperationException("Arama artık mevcut değil.");
            Remove(call);
            return call;
        }
    }

    public void CancelStart(Guid id, Guid caller, string connectionId)
    {
        lock (_sync)
        {
            if (_calls.TryGetValue(caller, out var call) && call.Id == id && call.CallerConnection == connectionId)
                Remove(call);
        }
    }

    public PrivateCall? Disconnect(Guid accountId, string connectionId)
    {
        lock (_sync)
        {
            if (_connections.TryGetValue(accountId, out var connections))
            {
                connections.Remove(connectionId);
                if (connections.Count == 0) _connections.Remove(accountId);
            }
            if (!_calls.TryGetValue(accountId, out var call)) return null;
            var endsCall = call.CallerConnection == connectionId || call.RecipientConnection == connectionId ||
                (call.RecipientId == accountId && call.RecipientConnection is null && !_connections.ContainsKey(accountId));
            if (!endsCall) return null;
            Remove(call);
            return call;
        }
    }

    private bool IsConnected(Guid accountId, string connectionId) =>
        _connections.TryGetValue(accountId, out var connections) && connections.Contains(connectionId);

    private void Remove(PrivateCall call)
    {
        _calls.Remove(call.CallerId);
        _calls.Remove(call.RecipientId);
    }
}
