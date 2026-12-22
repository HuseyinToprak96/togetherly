namespace WatchTogether.Api.Realtime;

public sealed class DailyTaskActivityService(RoomPresence rooms, PrivateCallRegistry calls,
    IServiceScopeFactory scopes, ILogger<DailyTaskActivityService> logger) : BackgroundService
{
    private readonly Dictionary<Guid, long> _callBuckets = new();
    private long _nextObservation;
    private long _nextRecoveryScan;
    private string? _recoveryCursor;

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        while (!stoppingToken.IsCancellationRequested)
        {
            var now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
            if (now >= _nextObservation)
            {
                Observe(now);
                _nextObservation = now + 5_000;
            }
            foreach (var call in calls.ActiveCalls())
            {
                if (call.AcceptedAt is not { } acceptedAt) continue;
                var elapsed = (int)Math.Min(int.MaxValue, Math.Max(0, now - acceptedAt) / 1000);
                var bucket = now / 5_000;
                if (elapsed == 0 || _callBuckets.GetValueOrDefault(call.Id, -1) == bucket) continue;
                _callBuckets[call.Id] = bucket;
                rooms.QueueTaskEvent(call.CallerId, new DailyTaskEvent("friend-call",
                    $"call:{call.Id:N}:{bucket}", now, elapsed, call.RecipientId, call.Id, acceptedAt));
            }
            using var scope = scopes.CreateScope();
            var taskService = scope.ServiceProvider.GetRequiredService<DailyTaskService>();
            while (rooms.TryPeekTaskEvent(out var item))
            {
                try
                {
                    await taskService.EnqueueAsync(item.AccountId, item.Event, stoppingToken);
                    rooms.TryRemoveTaskEvent(out _);
                }
                catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested) { return; }
                catch (Exception exception)
                {
                    logger.LogError(exception, "Günlük görev etkinliği kaydedilemedi; yeniden denenecek.");
                    break;
                }
            }
            foreach (var call in calls.CompletedTaskCalls())
            {
                try
                {
                    _callBuckets.Remove(call.Id);
                    var elapsed = (int)Math.Min(int.MaxValue, Math.Max(0, call.EndedAt - call.AcceptedAt) / 1000);
                    if (elapsed > 0)
                        await taskService.EnqueueAsync(call.CallerId, new DailyTaskEvent("friend-call",
                            $"call:{call.Id:N}:finished", call.EndedAt, elapsed, call.RecipientId, call.Id,
                            call.AcceptedAt), stoppingToken);
                    calls.AcknowledgeTaskCall(call.Id);
                }
                catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested) { return; }
                catch (Exception exception)
                {
                    logger.LogError(exception, "Tamamlanan arama görev için kaydedilemedi; yeniden denenecek.");
                }
            }
            try
            {
                foreach (var accountId in await taskService.PendingAccountsAsync(stoppingToken))
                {
                    try { await taskService.ProcessPendingAsync(accountId, stoppingToken); }
                    catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested) { return; }
                    catch (Exception exception)
                    {
                        logger.LogError(exception, "Kalıcı günlük görev kuyruğu işlenemedi; yeniden denenecek.");
                    }
                }
                if (now >= _nextRecoveryScan)
                {
                    _recoveryCursor = await taskService.RecoverPendingPageAsync(_recoveryCursor, stoppingToken);
                    _nextRecoveryScan = now + (_recoveryCursor is null ? 60_000 : 1_000);
                }
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested) { return; }
            catch (Exception exception)
            {
                logger.LogError(exception, "Günlük görev kuyruğu taranamadı; yeniden denenecek.");
            }
            await Task.Delay(TimeSpan.FromSeconds(1), stoppingToken);
        }
    }

    private void Observe(long now)
    {
        rooms.PruneTaskFlagJoins(now);
        foreach (var room in rooms.Rooms)
        {
            lock (room.Sync)
            {
                if (room.IsClosed || room.IsAdminControlRoom) continue;
                foreach (var member in room.Members.Values)
                    rooms.QueueTaskRoomTime(room, member, now);
            }
        }
    }
}
