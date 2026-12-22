using WatchTogether.Application.Contracts;
using WatchTogether.Domain.Entities;

namespace WatchTogether.Api.Realtime;

public sealed record CallParticipant(Guid AccountId, string ConnectionId, string Name, string? AvatarId, Guid ParticipationId,
    Guid CameraPaymentId, bool CameraPaid = false, bool CameraOn = false);
public sealed record CallInvitation(Guid Id, Guid CallId, Guid InviterId, Guid RecipientId, string InviterName, string? AvatarId, int Price = 0);

public sealed record PrivateCall(Guid Id, Guid CallerId, Guid RecipientId, string CallerConnection, string? RecipientConnection, string CallerName,
    int? DurationMinutes = null, long? ExpiresAt = null, int Price = 0, IReadOnlyList<CallParticipant>? Participants = null,
    IReadOnlyList<CallInvitation>? Invitations = null, Guid? DepartedId = null, bool Closed = true, long? AcceptedAt = null);

public sealed record CompletedTaskCall(Guid Id, Guid CallerId, Guid RecipientId, long AcceptedAt, long EndedAt);

public sealed record PendingCallHistory(Guid CallId, Guid CallerId, Guid RecipientId,
    FriendCallHistory CallerHistory, FriendCallHistory RecipientHistory)
{
    public Dictionary<string, object?> Updates() => new()
    {
        [$"callHistory/{CallerId:N}/{CallId:N}"] = CallerHistory,
        [$"callHistory/{RecipientId:N}/{CallId:N}"] = RecipientHistory
    };
}

public sealed class PrivateCallRegistry
{
    private sealed class State(PrivateCall call)
    {
        public PrivateCall Call = call;
        public Dictionary<Guid, CallParticipant> Participants = [];
        public Dictionary<Guid, CallInvitation> Invitations = [];
    }

    private readonly object _sync = new();
    private readonly Dictionary<Guid, HashSet<string>> _connections = [];
    private readonly Dictionary<Guid, State> _calls = [];
    private readonly Dictionary<Guid, State> _live = [];
    private readonly Dictionary<Guid, CallInvitation> _invitations = [];
    private readonly Dictionary<Guid, PrivateCall> _expired = [];
    private readonly Dictionary<Guid, PendingCallHistory> _pendingHistory = [];
    private readonly Dictionary<Guid, CompletedTaskCall> _completedTaskCalls = [];
    private readonly HashSet<(Guid CallId, Guid AccountId, Guid OperationId, string Kind)> _completedPayments = [];
    private readonly long _startedAt = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
    private bool _callingEnabled = true;

    public void Connect(Guid accountId, string connectionId)
    {
        lock (_sync)
        {
            if (!_connections.TryGetValue(accountId, out var connections))
                _connections[accountId] = connections = [];
            connections.Add(connectionId);
        }
    }

    public bool IsOnline(Guid accountId)
    {
        lock (_sync) return _connections.TryGetValue(accountId, out var connections) && connections.Count > 0;
    }

    public bool IsInCall(Guid accountId)
    {
        lock (_sync) return _calls.TryGetValue(accountId, out var state) && state.Participants.ContainsKey(accountId);
    }

    public PrivateCall[] ActiveCalls()
    {
        lock (_sync) return _live.Values
            .Where(state => state.Call.RecipientConnection is not null && !IsExpired(state) &&
                state.Participants.ContainsKey(state.Call.CallerId) && state.Participants.ContainsKey(state.Call.RecipientId))
            .Select(Snapshot).ToArray();
    }

    public CompletedTaskCall[] CompletedTaskCalls()
    {
        lock (_sync) return _completedTaskCalls.Values.ToArray();
    }

    public void AcknowledgeTaskCall(Guid id)
    {
        lock (_sync) _completedTaskCalls.Remove(id);
    }

    public PrivateCall[] ResetAvatars(IReadOnlySet<Guid> accountIds)
    {
        lock (_sync)
        {
            var changed = new List<PrivateCall>();
            foreach (var state in _live.Values)
            {
                if (!state.Participants.Values.Any(member => accountIds.Contains(member.AccountId))) continue;
                foreach (var member in state.Participants.Values.Where(member => accountIds.Contains(member.AccountId)).ToArray())
                    state.Participants[member.AccountId] = member with { AvatarId = AvatarCatalog.DefaultId };
                foreach (var invitation in state.Invitations.Values.Where(invitation => accountIds.Contains(invitation.InviterId)).ToArray())
                {
                    var updated = invitation with { AvatarId = AvatarCatalog.DefaultId };
                    state.Invitations[invitation.Id] = updated;
                    _invitations[invitation.RecipientId] = updated;
                }
                changed.Add(Snapshot(state));
            }
            return changed.ToArray();
        }
    }

    public void QueueHistory(PendingCallHistory history) { lock (_sync) _pendingHistory[history.CallId] = history; }
    public PendingCallHistory[] PendingHistory() { lock (_sync) return _pendingHistory.Values.ToArray(); }
    public void AcknowledgeHistory(Guid callId) { lock (_sync) _pendingHistory.Remove(callId); }

    public PrivateCall? Start(Guid id, Guid caller, Guid recipient, string connectionId, string callerName = "Arkadaşın",
        int? durationMinutes = null, int price = 0, string? avatarId = null, bool allowOfflineRecipient = false)
    {
        lock (_sync)
        {
            if (!_callingEnabled) throw new InvalidOperationException("Bire bir aramalar yönetici tarafından kapatıldı.");
            if (id == Guid.Empty || caller == recipient || !IsConnected(caller, connectionId))
                throw new InvalidOperationException("Arama başlatılamadı.");
            if (_expired.ContainsKey(id) || _live.ContainsKey(id))
                throw new InvalidOperationException("Arama kimliği zaten kullanılıyor.");
            if (Busy(caller) || Busy(recipient))
                throw new InvalidOperationException("Kullanıcılardan biri zaten bir aramada.");
            if (!allowOfflineRecipient && (!_connections.TryGetValue(recipient, out var connections) || connections.Count == 0)) return null;
            var state = new State(new PrivateCall(id, caller, recipient, connectionId, null, callerName, durationMinutes, Price: price));
            state.Participants.Add(caller, new(caller, connectionId, callerName, avatarId, Guid.NewGuid(), Guid.NewGuid()));
            _calls.Add(caller, state);
            _calls.Add(recipient, state);
            _live.Add(id, state);
            return Snapshot(state);
        }
    }

    public PrivateCall Pending(Guid id, Guid recipient, string connectionId)
    {
        lock (_sync)
        {
            if (!_calls.TryGetValue(recipient, out var state) || state.Call.Id != id ||
                state.Call.RecipientId != recipient || state.Call.RecipientConnection is not null || !IsConnected(recipient, connectionId))
                throw new InvalidOperationException("Arama artık mevcut değil.");
            return Snapshot(state);
        }
    }

    public Guid PendingCaller(Guid id, Guid recipient, string connectionId) => Pending(id, recipient, connectionId).CallerId;

    public PrivateCall Accept(Guid id, Guid recipient, string connectionId, string recipientName = "Arkadaşın", string? avatarId = null, bool waivePrice = false)
    {
        lock (_sync)
        {
            if (!_callingEnabled) throw new InvalidOperationException("Bire bir aramalar yönetici tarafından kapatıldı.");
            Pending(id, recipient, connectionId);
            var state = _calls[recipient];
            state.Call = state.Call with
            {
                RecipientConnection = connectionId,
                AcceptedAt = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(),
                Price = waivePrice ? 0 : state.Call.Price,
                ExpiresAt = state.Call.DurationMinutes is int minutes
                    ? DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() + (long)minutes * 60_000
                    : null
            };
            state.Participants.Add(recipient, new(recipient, connectionId, recipientName, avatarId, Guid.NewGuid(), Guid.NewGuid()));
            if (state.Call.Price > 0) _completedPayments.Add((id, recipient, id, "initial"));
            return Snapshot(state);
        }
    }

    public PrivateCall Active(Guid id, Guid accountId, string connectionId)
    {
        lock (_sync) return Snapshot(ActiveState(id, accountId, connectionId));
    }

    public CallInvitation? Invite(Guid callId, Guid inviterId, string connectionId, Guid recipientId, int price = 0, bool allowOfflineRecipient = false)
    {
        lock (_sync)
        {
            var state = ActiveState(callId, inviterId, connectionId);
            if (inviterId == recipientId || Busy(recipientId))
                throw new InvalidOperationException("Kullanıcı zaten bir aramada veya davette.");
            if (state.Participants.Count + state.Invitations.Count >= 4)
                throw new InvalidOperationException("Aramada en fazla dört kişi olabilir.");
            if (!allowOfflineRecipient && (!_connections.TryGetValue(recipientId, out var connections) || connections.Count == 0)) return null;
            var inviter = state.Participants[inviterId];
            var invitation = new CallInvitation(Guid.NewGuid(), callId, inviterId, recipientId, inviter.Name, inviter.AvatarId, price);
            state.Invitations.Add(invitation.Id, invitation);
            _invitations.Add(recipientId, invitation);
            return invitation;
        }
    }

    public CallInvitation PendingInvitation(Guid id, Guid recipient, string connectionId)
    {
        lock (_sync)
        {
            if (!_invitations.TryGetValue(recipient, out var invitation) || invitation.Id != id ||
                !IsConnected(recipient, connectionId) || !_live.TryGetValue(invitation.CallId, out var state) ||
                !state.Participants.ContainsKey(invitation.InviterId) || IsExpired(state))
                throw new InvalidOperationException("Davet artık mevcut değil.");
            return invitation;
        }
    }

    public PrivateCall AcceptInvitation(Guid id, Guid recipient, string connectionId, string name, string? avatarId, bool waivePrice = false)
    {
        lock (_sync)
        {
            var invitation = PendingInvitation(id, recipient, connectionId);
            var state = _live[invitation.CallId];
            state.Invitations.Remove(id);
            _invitations.Remove(recipient);
            state.Participants.Add(recipient, new(recipient, connectionId, name, avatarId, invitation.Id, Guid.NewGuid()));
            _calls.Add(recipient, state);
            if (invitation.Price > 0 && !waivePrice) _completedPayments.Add((invitation.CallId, recipient, invitation.Id, "invite"));
            return Snapshot(state);
        }
    }

    public CallInvitation DeclineInvitation(Guid id, Guid recipient, string connectionId)
    {
        lock (_sync)
        {
            var invitation = PendingInvitation(id, recipient, connectionId);
            _live[invitation.CallId].Invitations.Remove(id);
            _invitations.Remove(recipient);
            return invitation;
        }
    }

    public CallInvitation CancelInvitation(Guid id, Guid inviter, string connectionId)
    {
        lock (_sync)
        {
            if (!_calls.TryGetValue(inviter, out var state) ||
                !state.Participants.TryGetValue(inviter, out var member) || member.ConnectionId != connectionId ||
                !state.Invitations.TryGetValue(id, out var invitation) || invitation.InviterId != inviter)
                throw new InvalidOperationException("Davet artık mevcut değil.");
            state.Invitations.Remove(id);
            _invitations.Remove(invitation.RecipientId);
            return invitation;
        }
    }

    public string SignalTarget(Guid id, Guid accountId, string connectionId, bool sendingVideo = false)
    {
        lock (_sync)
        {
            var state = ActiveState(id, accountId, connectionId);
            if (sendingVideo && !state.Participants[accountId].CameraPaid)
                throw new InvalidOperationException("Kamera açmak için ödeme gerekli.");
            if (state.Participants.Count != 2) throw new InvalidOperationException("Sinyal hedefi belirtilmeli.");
            return state.Participants.Values.Single(member => member.AccountId != accountId).ConnectionId;
        }
    }

    public string SignalTarget(Guid id, Guid accountId, string connectionId, Guid targetId, bool sendingVideo)
    {
        lock (_sync)
        {
            var state = ActiveState(id, accountId, connectionId);
            if (sendingVideo && !state.Participants[accountId].CameraPaid)
                throw new InvalidOperationException("Kamera açmak için ödeme gerekli.");
            if (targetId == accountId || !state.Participants.TryGetValue(targetId, out var target))
                throw new InvalidOperationException("Arama katılımcısı bulunamadı.");
            return target.ConnectionId;
        }
    }

    public CallParticipant CameraParticipant(Guid id, Guid accountId, string connectionId)
    {
        lock (_sync) return ActiveState(id, accountId, connectionId).Participants[accountId];
    }

    public CallParticipant RenewCameraPayment(Guid id, Guid accountId, string connectionId)
    {
        lock (_sync)
        {
            var state = ActiveState(id, accountId, connectionId);
            var member = state.Participants[accountId];
            if (member.CameraPaid) return member;
            member = member with { CameraPaymentId = Guid.NewGuid() };
            state.Participants[accountId] = member;
            return member;
        }
    }

    public bool HasCompletedPayment(Guid callId, Guid accountId, Guid operationId, string kind)
    {
        lock (_sync)
        {
            return _completedPayments.Contains((callId, accountId, operationId, kind));
        }
    }

    public bool PaymentPredatesRegistry(long createdAt) => createdAt <= _startedAt;

    public void AcknowledgePayment(Guid callId, Guid accountId, Guid operationId, string kind)
    {
        lock (_sync) _completedPayments.Remove((callId, accountId, operationId, kind));
    }

    public PrivateCall SetCamera(Guid id, Guid accountId, string connectionId, bool paid, bool on, bool paymentPending = false)
    {
        lock (_sync)
        {
            var state = ActiveState(id, accountId, connectionId);
            var member = state.Participants[accountId];
            state.Participants[accountId] = member with { CameraPaid = member.CameraPaid || paid, CameraOn = on };
            if (paymentPending && paid && !member.CameraPaid)
                _completedPayments.Add((id, accountId, member.CameraPaymentId, "camera"));
            return Snapshot(state);
        }
    }

    public PrivateCall End(Guid id, Guid accountId, string connectionId)
    {
        lock (_sync)
        {
            if (!_calls.TryGetValue(accountId, out var state) || state.Call.Id != id)
                throw new InvalidOperationException("Arama artık mevcut değil.");
            if (state.Call.RecipientConnection is null && state.Call.RecipientId == accountId)
            {
                if (!IsConnected(accountId, connectionId)) throw new InvalidOperationException("Arama artık mevcut değil.");
                var pending = Snapshot(state);
                Remove(state);
                return pending;
            }
            if (!state.Participants.TryGetValue(accountId, out var member) || member.ConnectionId != connectionId)
                throw new InvalidOperationException("Arama artık mevcut değil.");
            return Leave(state, accountId);
        }
    }

    public void CancelStart(Guid id, Guid caller, string connectionId)
    {
        lock (_sync)
            if (_calls.TryGetValue(caller, out var state) && state.Call.Id == id && state.Call.CallerConnection == connectionId)
                Remove(state);
    }

    public PrivateCall[] SetCallingEnabled(bool enabled)
    {
        lock (_sync)
        {
            _callingEnabled = enabled;
            if (enabled) return [];
            var ended = _live.Values.Select(Snapshot).ToArray();
            foreach (var state in _live.Values.ToArray()) Remove(state);
            return ended;
        }
    }

    public PrivateCall[] ExpireDue(long now)
    {
        lock (_sync)
        {
            foreach (var state in _live.Values.Where(state => state.Call.ExpiresAt <= now).ToArray())
            {
                var call = Snapshot(state);
                Remove(state);
                _expired[call.Id] = call;
            }
            return _expired.Values.ToArray();
        }
    }

    public void AcknowledgeExpiry(Guid id) { lock (_sync) _expired.Remove(id); }

    public PrivateCall? Disconnect(Guid accountId, string connectionId)
    {
        lock (_sync)
        {
            if (_connections.TryGetValue(accountId, out var connections))
            {
                connections.Remove(connectionId);
                if (connections.Count == 0) _connections.Remove(accountId);
            }
            if (!_calls.TryGetValue(accountId, out var state)) return null;
            if (state.Participants.TryGetValue(accountId, out var member) && member.ConnectionId == connectionId)
                return Leave(state, accountId);
            if (state.Call.RecipientId == accountId && state.Call.RecipientConnection is null && !_connections.ContainsKey(accountId))
            {
                var call = Snapshot(state);
                Remove(state);
                return call;
            }
            return null;
        }
    }

    public CallInvitation? DisconnectInvitation(Guid accountId)
    {
        lock (_sync)
        {
            if (_connections.ContainsKey(accountId) || !_invitations.Remove(accountId, out var invitation)) return null;
            if (_live.TryGetValue(invitation.CallId, out var state)) state.Invitations.Remove(invitation.Id);
            return invitation;
        }
    }

    private PrivateCall Leave(State state, Guid accountId)
    {
        var old = Snapshot(state) with { DepartedId = accountId };
        if (accountId == state.Call.CallerId || accountId == state.Call.RecipientId)
            CompleteTaskCall(state);
        state.Participants.Remove(accountId);
        _calls.Remove(accountId);
        foreach (var invite in state.Invitations.Values.Where(invite => invite.InviterId == accountId).ToArray())
        {
            state.Invitations.Remove(invite.Id);
            _invitations.Remove(invite.RecipientId);
        }
        if (state.Participants.Count < 2)
        {
            Remove(state);
            return old;
        }
        return old with { Closed = false };
    }

    private State ActiveState(Guid id, Guid accountId, string connectionId)
    {
        if (!_calls.TryGetValue(accountId, out var state) || state.Call.Id != id || state.Call.RecipientConnection is null ||
            !state.Participants.TryGetValue(accountId, out var member) || member.ConnectionId != connectionId)
            throw new InvalidOperationException("Aktif arama bulunamadı.");
        if (IsExpired(state)) throw new InvalidOperationException("Arama süresi doldu.");
        return state;
    }

    private static bool IsExpired(State state) => state.Call.ExpiresAt is long expiresAt && expiresAt <= DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
    private bool Busy(Guid accountId) => _calls.ContainsKey(accountId) || _invitations.ContainsKey(accountId);
    private bool IsConnected(Guid accountId, string connectionId) =>
        _connections.TryGetValue(accountId, out var connections) && connections.Contains(connectionId);
    private static PrivateCall Snapshot(State state) => state.Call with
    {
        Participants = state.Participants.Values.ToArray(),
        Invitations = state.Invitations.Values.ToArray()
    };
    private void Remove(State state)
    {
        CompleteTaskCall(state);
        foreach (var accountId in state.Participants.Keys.Append(state.Call.CallerId).Append(state.Call.RecipientId))
            if (_calls.TryGetValue(accountId, out var current) && ReferenceEquals(current, state))
                _calls.Remove(accountId);
        foreach (var invitation in state.Invitations.Values) _invitations.Remove(invitation.RecipientId);
        _live.Remove(state.Call.Id);
    }

    private void CompleteTaskCall(State state)
    {
        if (state.Call.AcceptedAt is not { } acceptedAt ||
            !state.Participants.ContainsKey(state.Call.CallerId) ||
            !state.Participants.ContainsKey(state.Call.RecipientId)) return;
        var endedAt = Math.Min(state.Call.ExpiresAt ?? long.MaxValue, DateTimeOffset.UtcNow.ToUnixTimeMilliseconds());
        _completedTaskCalls.TryAdd(state.Call.Id,
            new(state.Call.Id, state.Call.CallerId, state.Call.RecipientId, acceptedAt, endedAt));
    }
}
