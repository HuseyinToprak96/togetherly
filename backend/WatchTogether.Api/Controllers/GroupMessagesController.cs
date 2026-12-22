using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.SignalR;
using WatchTogether.Api.Hubs;
using WatchTogether.Api.Moderation;
using WatchTogether.Api.Realtime;
using WatchTogether.Infrastructure.Persistence;

namespace WatchTogether.Api.Controllers;

public sealed record CreateMessageGroupRequest(Guid Id, string? Name, Guid[]? MemberIds);
public sealed record GroupMemberRequest(Guid? AccountId);
public sealed record SendGroupMessageRequest(string? Text, Guid? OperationId, int? ExpectedPrice,
    int? ExpectedDurationMinutes, bool ConfirmStart = false);
public sealed record GroupMessageAccess(bool Active, long? ExpiresAt, int Price, int? DurationMinutes);
public sealed record GroupMessagePage(IReadOnlyList<FirebaseGroupMessageItem> Messages, bool HasMore);
public sealed record GroupMemberProfile(Guid Id, string DisplayName, string? AvatarId, string? About);
public sealed record GroupMessageSummary(Guid Id, string Name, Guid OwnerAccountId, Guid[] MemberIds,
    FirebaseGroupMessageItem? LastMessage, int UnreadCount, GroupMessageAccess Access, GroupMemberProfile[] Members);

[ApiController]
[Authorize]
[Route("api/group-messages")]
public sealed class GroupMessagesController(
    FirebaseRealtimeDatabase database,
    GoldWalletService wallet,
    SocialFeatureSettings features,
    IHubContext<RoomHub> hub) : ControllerBase
{
    private const int MaximumMembers = 10;
    private const int PageSize = 20;
    private static string GroupPath(Guid id) => $"messageGroups/{id:N}";
    private static string IndexPath(Guid accountId, Guid groupId) => $"messageGroupMembership/{accountId:N}/{groupId:N}";
    private static bool Active(FirebaseGroupMessageRecord group, SocialTariff tariff, long now) =>
        group.SocialAccessActive && (group.SocialAccessExpiresAt is null || group.SocialAccessExpiresAt > now) &&
        (group.SocialAccessPrice > 0 ||
         group.SocialAccessPrice == tariff.Price && group.SocialAccessDurationMinutes == tariff.DurationMinutes);

    [HttpGet]
    public async Task<IActionResult> List(CancellationToken cancellationToken)
    {
        if (!TryGetAccountId(out var accountId)) return Unauthorized();
        var index = await database.GetAsync<Dictionary<string, bool>>($"messageGroupMembership/{accountId:N}", cancellationToken);
        var ids = (index ?? []).Where(item => item.Value && Guid.TryParseExact(item.Key, "N", out _))
            .Select(item => Guid.ParseExact(item.Key, "N")).ToArray();
        var groups = await Task.WhenAll(ids.Select(async id =>
        {
            var group = await database.GetAsync<FirebaseGroupMessageRecord>(GroupPath(id), cancellationToken);
            if (group is null || !group.Members.ContainsKey(accountId.ToString("N"))) return null;
            await RecoverPendingAsync(group.Id, group, cancellationToken);
            group = await database.GetAsync<FirebaseGroupMessageRecord>(GroupPath(id), cancellationToken) ?? group;
            if (!group.Members.ContainsKey(accountId.ToString("N"))) return null;
            return await SummaryAsync(accountId, group, cancellationToken);
        }));
        return Ok(groups.OfType<GroupMessageSummary>().OrderByDescending(item => item.LastMessage?.CreatedAt ?? 0)
            .ThenBy(item => item.Name, StringComparer.OrdinalIgnoreCase).ToArray());
    }

    [HttpPost]
    public async Task<IActionResult> Create(CreateMessageGroupRequest request, CancellationToken cancellationToken)
    {
        if (!TryGetAccountId(out var accountId)) return Unauthorized();
        if (!await features.IsEnabledAsync(SocialFeatureSettings.GroupMessages, cancellationToken))
            return Conflict(new { detail = "Grup mesajlaşma yönetici tarafından kapatıldı." });
        var name = request.Name?.Trim() ?? "";
        var members = request.MemberIds ?? [];
        if (request.Id == Guid.Empty || name.Length is < 2 or > 40 || members.Length is < 1 or > MaximumMembers - 1 ||
            members.Contains(accountId) || members.Distinct().Count() != members.Length)
            return BadRequest(new { detail = "Grup adı 2-40 karakter, üye sayısı en fazla 10 olmalı." });
        var owner = await RegisteredAccountAsync(accountId, cancellationToken);
        if (owner is null) return Forbid();
        foreach (var memberId in members)
            if (memberId == Guid.Empty || await RegisteredAccountAsync(memberId, cancellationToken) is null ||
                !await AreFriendsAsync(accountId, memberId, cancellationToken))
                return BadRequest(new { detail = "Gruba yalnızca kayıtlı arkadaşlarını ekleyebilirsin." });

        var now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        var initial = new FirebaseGroupMessageRecord
        {
            Id = request.Id, OwnerAccountId = accountId, Name = name, CreatedAt = now,
            Members = new[] { accountId }.Concat(members).ToDictionary(id => id.ToString("N"), _ => now)
        };
        await database.TryCreateAsync(GroupPath(request.Id), initial, cancellationToken);
        var stored = await database.GetAsync<FirebaseGroupMessageRecord>(GroupPath(request.Id), cancellationToken);
        if (stored is null) throw new InvalidOperationException("Grup oluşturma işlemi kaydedilemedi.");
        if (stored.OwnerAccountId != accountId || stored.Name != name ||
            !stored.Members.Keys.ToHashSet(StringComparer.Ordinal).SetEquals(initial.Members.Keys))
            return Conflict(new { detail = "Grup işlem kimliği başka bir işlem için kullanılmış." });
        foreach (var memberId in stored.Members.Keys)
            await database.TryCreateAsync(IndexPath(Guid.ParseExact(memberId, "N"), request.Id), true, cancellationToken);
        await NotifyMembersAsync(stored.Id, stored.Members.Keys, cancellationToken);
        return Ok(await SummaryAsync(accountId, stored, cancellationToken));
    }

    [HttpGet("{groupId:guid}/messages")]
    public async Task<IActionResult> GetMessages(Guid groupId, [FromQuery] Guid? beforeMessageId,
        CancellationToken cancellationToken)
    {
        if (!TryGetAccountId(out var accountId)) return Unauthorized();
        var group = await GetMemberGroupAsync(groupId, accountId, cancellationToken);
        if (group is null) return NotFound(new { detail = "Grup bulunamadı." });
        await RecoverPendingAsync(groupId, group, cancellationToken);
        group = await database.GetAsync<FirebaseGroupMessageRecord>(GroupPath(groupId), cancellationToken) ?? group;
        if (!group.Members.ContainsKey(accountId.ToString("N"))) return NotFound(new { detail = "Grup bulunamadı." });
        var joinedAt = group.Members[accountId.ToString("N")];
        var messages = group.Messages.Where(item => item.CreatedAt >= joinedAt).OrderBy(item => item.CreatedAt).ToArray();
        var end = messages.Length;
        if (beforeMessageId is { } cursor)
        {
            end = Array.FindIndex(messages, item => item.Id == cursor);
            if (end < 0) return NotFound(new { detail = "Mesaj geçmişi güncellendi. Grubu yeniden aç." });
        }
        var start = Math.Max(0, end - PageSize);
        var page = messages.Skip(start).Take(end - start).ToArray();
        if (beforeMessageId is null && page.Length > 0)
            await database.UpdateAsync<FirebaseGroupMessageRecord>(GroupPath(groupId), current =>
            {
                if (current.Members.ContainsKey(accountId.ToString("N")))
                    current.ReadAt[accountId.ToString("N")] = Math.Max(
                        current.ReadAt.GetValueOrDefault(accountId.ToString("N")), page[^1].CreatedAt);
                return current;
            }, cancellationToken);
        return Ok(new GroupMessagePage(page, start > 0));
    }

    [HttpGet("{groupId:guid}/access")]
    public async Task<IActionResult> Access(Guid groupId, CancellationToken cancellationToken)
    {
        if (!TryGetAccountId(out var accountId)) return Unauthorized();
        var group = await GetMemberGroupAsync(groupId, accountId, cancellationToken);
        if (group is null) return NotFound(new { detail = "Grup bulunamadı." });
        var tariff = await features.GetEffectiveTariffAsync(SocialFeatureSettings.GroupMessages, cancellationToken);
        Response.Headers.CacheControl = "no-store";
        return Ok(new GroupMessageAccess(Active(group, tariff, DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()),
            group.SocialAccessExpiresAt, tariff.Price, tariff.DurationMinutes));
    }

    [HttpPut("{groupId:guid}/messages/{messageId:guid}/reaction")]
    public async Task<IActionResult> React(Guid groupId, Guid messageId, SetMessageReactionRequest request,
        CancellationToken cancellationToken)
    {
        if (!TryGetAccountId(out var accountId)) return Unauthorized();
        if (!MessageReactions.IsAllowed(request.Emoji)) return BadRequest(new { detail = "Geçersiz tepki." });
        Dictionary<string, string>? reactions = null;
        FirebaseGroupMessageRecord updated;
        try
        {
            updated = await database.UpdateAsync<FirebaseGroupMessageRecord>(GroupPath(groupId), current =>
            {
                if (!current.Members.TryGetValue(accountId.ToString("N"), out var joinedAt))
                    throw new GroupMemberChangedException();
                var index = current.Messages.FindIndex(item => item.Id == messageId && item.CreatedAt >= joinedAt);
                if (index < 0) throw new KeyNotFoundException();
                var message = current.Messages[index];
                reactions = MessageReactions.Toggle(message.Reactions, accountId.ToString("N"), request.Emoji!);
                current.Messages[index] = message with { Reactions = reactions };
                return current;
            }, cancellationToken);
        }
        catch (GroupMemberChangedException) { return Forbid(); }
        catch (KeyNotFoundException) { return NotFound(new { detail = "Mesaj bulunamadı." }); }
        await Task.WhenAll(updated.Members.Keys.Select(id =>
            hub.Clients.Group(RoomHub.AccountGroup(Guid.ParseExact(id, "N"))).SendAsync("groupMessage", groupId, cancellationToken)));
        return Ok(reactions);
    }

    [HttpPost("{groupId:guid}/messages")]
    public async Task<IActionResult> Send(Guid groupId, SendGroupMessageRequest request, CancellationToken cancellationToken)
    {
        await features.ChangeGate.WaitAsync(cancellationToken);
        try { return await SendCoreAsync(groupId, request, cancellationToken); }
        finally { features.ChangeGate.Release(); }
    }

    private async Task<IActionResult> SendCoreAsync(Guid groupId, SendGroupMessageRequest request,
        CancellationToken cancellationToken)
    {
        if (!TryGetAccountId(out var accountId)) return Unauthorized();
        var text = request.Text?.Trim() ?? "";
        if (request.OperationId is not Guid operationId || operationId == Guid.Empty ||
            string.IsNullOrWhiteSpace(text) || text.Length > 2000)
            return BadRequest(new { detail = "İşlem kimliği gerekli; mesaj 1-2000 karakter arasında olmalı." });
        var group = await GetMemberGroupAsync(groupId, accountId, cancellationToken);
        if (group is null) return NotFound(new { detail = "Grup bulunamadı." });
        await RecoverPendingAsync(groupId, group, cancellationToken);
        group = await database.GetAsync<FirebaseGroupMessageRecord>(GroupPath(groupId), cancellationToken) ?? group;
        if (!await features.IsEnabledAsync(SocialFeatureSettings.GroupMessages, cancellationToken))
            return Conflict(new { detail = "Grup mesajlaşma yönetici tarafından kapatıldı." });
        var sender = await RegisteredAccountAsync(accountId, cancellationToken);
        if (sender is null) return Unauthorized();
        var tariff = await features.GetEffectiveTariffAsync(SocialFeatureSettings.GroupMessages, cancellationToken);
        var now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        var active = Active(group, tariff, now);
        if (group.MessageOperations.ContainsKey(operationId.ToString("N")))
        {
            var prior = group.Messages.SingleOrDefault(message => message.Id == operationId);
            if (prior is null || prior.FromAccountId != accountId || prior.Text != text)
                return Conflict(new { detail = "Mesaj işlem kimliği başka bir mesaj için kullanılmış." });
            await SettlePaymentAsync(accountId, groupId, operationId, cancellationToken);
            return Ok(prior);
        }
        var pending = group.PendingMessage;
        if (pending is not null && pending.Id != operationId)
            return Conflict(new { detail = "Önce bekleyen grup mesajı tamamlanmalı." });
        if (pending is not null && (pending.FromAccountId != accountId || pending.Text != text))
            return Conflict(new { detail = "Bekleyen mesaj işlemi farklı içerik için kullanılmış." });
        var startNew = pending is null && !active;
        if (startNew && ((request.ExpectedPrice ?? 0) != tariff.Price ||
                         request.ExpectedDurationMinutes != tariff.DurationMinutes))
            return Conflict(new { detail = "Grup mesajlaşma koşulları değişti; güncel ücreti ve süreyi kontrol et." });
        if (startNew && tariff.Price > 0 && !request.ConfirmStart)
            return Conflict(new { detail = "Ücretli grup mesajlaşmasını başlatmak için ücreti onayla." });
        if (pending is null)
        {
            var messageCreatedAt = Math.Max(now, group.Members.Values.DefaultIfEmpty(now).Max());
            var operation = new FirebasePendingGroupMessage(operationId, accountId, sender.DisplayName,
                text, messageCreatedAt, startNew ? tariff.Price : 0, startNew ? tariff.DurationMinutes : group.SocialAccessDurationMinutes,
                startNew);
            try
            {
                group = await database.UpdateAsync<FirebaseGroupMessageRecord>(GroupPath(groupId), current =>
                {
                    if (!current.Members.ContainsKey(accountId.ToString("N")))
                        throw new GroupMemberChangedException();
                    if (current.MessageOperations.ContainsKey(operation.Id.ToString("N"))) return current;
                    if (current.PendingMessage is not null && current.PendingMessage.Id != operation.Id)
                        throw new GroupOperationPendingException();
                    if (current.PendingMessage is null)
                    {
                        var requiresNewSession = !Active(current, tariff, DateTimeOffset.UtcNow.ToUnixTimeMilliseconds());
                        if (requiresNewSession && !startNew)
                            throw new MessageTermsChangedException();
                        current.PendingMessage = operation with
                        {
                            Price = requiresNewSession ? tariff.Price : 0,
                            DurationMinutes = requiresNewSession ? tariff.DurationMinutes : current.SocialAccessDurationMinutes,
                            AllowNewSession = requiresNewSession
                        };
                    }
                    return current;
                }, cancellationToken);
            }
            catch (GroupMemberChangedException) { return Forbid(); }
            catch (GroupOperationPendingException) { return Conflict(new { detail = "Önce bekleyen grup mesajı tamamlanmalı." }); }
            catch (MessageTermsChangedException) { return Conflict(new { detail = "Grup mesajlaşma süresi doldu; yeni koşulları onayla." }); }
        }
        group = await database.GetAsync<FirebaseGroupMessageRecord>(GroupPath(groupId), cancellationToken)
            ?? throw new InvalidOperationException("Grup kaydı bulunamadı.");
        await CompletePendingAsync(groupId, group, cancellationToken);
        var completed = await database.GetAsync<FirebaseGroupMessageRecord>(GroupPath(groupId), cancellationToken)
            ?? throw new InvalidOperationException("Grup kaydı bulunamadı.");
        var sent = completed.Messages.SingleOrDefault(message => message.Id == operationId);
        if (sent is null) throw new InvalidOperationException("Gönderilen grup mesajı bulunamadı.");
        await Task.WhenAll(completed.Members.Keys.Select(key => hub.Clients
            .Group(RoomHub.AccountGroup(Guid.ParseExact(key, "N"))).SendAsync("groupMessage", groupId, sent, cancellationToken)));
        return Ok(sent);
    }

    [HttpPost("{groupId:guid}/members")]
    public async Task<IActionResult> AddMember(Guid groupId, GroupMemberRequest request, CancellationToken cancellationToken)
    {
        if (!TryGetAccountId(out var actor)) return Unauthorized();
        if (!await features.IsEnabledAsync(SocialFeatureSettings.GroupMessages, cancellationToken))
            return Conflict(new { detail = "Grup mesajlaşma yönetici tarafından kapatıldı." });
        if (request.AccountId is not Guid targetId || targetId == Guid.Empty) return BadRequest(new { detail = "Üye hesabı gerekli." });
        var group = await GetMemberGroupAsync(groupId, actor, cancellationToken);
        if (group is null) return NotFound(new { detail = "Grup bulunamadı." });
        if (group.OwnerAccountId != actor) return Forbid();
        if (await RegisteredAccountAsync(targetId, cancellationToken) is null ||
            !await AreFriendsAsync(actor, targetId, cancellationToken))
            return BadRequest(new { detail = "Gruba yalnızca kayıtlı arkadaşını ekleyebilirsin." });
        try
        {
            group = await database.UpdateAsync<FirebaseGroupMessageRecord>(GroupPath(groupId), current =>
            {
                if (current.OwnerAccountId != actor) throw new GroupMemberChangedException();
                if (!current.Members.ContainsKey(targetId.ToString("N")) && current.Members.Count >= MaximumMembers)
                    throw new GroupFullException();
                var joinedAt = Math.Max(DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(),
                    Math.Max(current.Messages.LastOrDefault()?.CreatedAt ?? 0, current.PendingMessage?.CreatedAt ?? 0) + 1);
                current.Members.TryAdd(targetId.ToString("N"), joinedAt);
                return current;
            }, cancellationToken);
        }
        catch (GroupMemberChangedException) { return Forbid(); }
        catch (GroupFullException) { return Conflict(new { detail = "Bir mesaj grubunda en fazla 10 kişi olabilir." }); }
        await database.TryCreateAsync(IndexPath(targetId, groupId), true, cancellationToken);
        await NotifyMembersAsync(groupId, group.Members.Keys, cancellationToken);
        return Ok(await SummaryAsync(actor, group, cancellationToken));
    }

    [HttpDelete("{groupId:guid}/members/{accountId:guid}")]
    public async Task<IActionResult> RemoveMember(Guid groupId, Guid accountId, CancellationToken cancellationToken)
    {
        if (!TryGetAccountId(out var actor)) return Unauthorized();
        var group = await GetMemberGroupAsync(groupId, actor, cancellationToken);
        if (group is null) return NotFound(new { detail = "Grup bulunamadı." });
        if (group.OwnerAccountId != actor || actor == accountId) return Forbid();
        return await RemoveMemberCoreAsync(groupId, group, actor, accountId, cancellationToken);
    }

    [HttpPost("{groupId:guid}/leave")]
    public async Task<IActionResult> Leave(Guid groupId, CancellationToken cancellationToken)
    {
        if (!TryGetAccountId(out var accountId)) return Unauthorized();
        var group = await GetMemberGroupAsync(groupId, accountId, cancellationToken);
        if (group is null) return NotFound(new { detail = "Grup bulunamadı." });
        if (group.OwnerAccountId == accountId)
            return Conflict(new { detail = "Ayrılmadan önce grup sahipliğini başka bir üyeye devret." });
        return await RemoveMemberCoreAsync(groupId, group, accountId, accountId, cancellationToken);
    }

    [HttpPut("{groupId:guid}/owner")]
    public async Task<IActionResult> TransferOwner(Guid groupId, GroupMemberRequest request, CancellationToken cancellationToken)
    {
        if (!TryGetAccountId(out var accountId)) return Unauthorized();
        if (await GetMemberGroupAsync(groupId, accountId, cancellationToken) is null)
            return NotFound(new { detail = "Grup bulunamadı." });
        if (request.AccountId is not Guid target || target == Guid.Empty || target == accountId)
            return BadRequest(new { detail = "Sahipliği devretmek için başka bir grup üyesi seç." });
        FirebaseGroupMessageRecord group;
        try
        {
            group = await database.UpdateAsync<FirebaseGroupMessageRecord>(GroupPath(groupId), current =>
            {
                if (current.OwnerAccountId != accountId) throw new GroupMemberChangedException();
                if (!current.Members.ContainsKey(target.ToString("N"))) throw new KeyNotFoundException();
                current.OwnerAccountId = target;
                return current;
            }, cancellationToken);
        }
        catch (GroupMemberChangedException) { return Forbid(); }
        catch (KeyNotFoundException) { return BadRequest(new { detail = "Yeni sahip grupta bulunmuyor." }); }
        await NotifyMembersAsync(groupId, group.Members.Keys, cancellationToken);
        return NoContent();
    }

    private async Task<IActionResult> RemoveMemberCoreAsync(Guid groupId, FirebaseGroupMessageRecord group,
        Guid actorId, Guid targetId, CancellationToken cancellationToken)
    {
        if (!group.Members.ContainsKey(targetId.ToString("N"))) return NotFound(new { detail = "Üye grupta bulunmuyor." });
        try
        {
            group = await database.UpdateAsync<FirebaseGroupMessageRecord>(GroupPath(groupId), current =>
            {
                if (current.OwnerAccountId != actorId && actorId != targetId) throw new GroupMemberChangedException();
                if (current.PendingMessage?.FromAccountId == targetId) throw new GroupOperationPendingException();
                current.Members.Remove(targetId.ToString("N"));
                current.ReadAt.Remove(targetId.ToString("N"));
                return current;
            }, cancellationToken);
        }
        catch (GroupMemberChangedException) { return Forbid(); }
        catch (GroupOperationPendingException) { return Conflict(new { detail = "Üyenin bekleyen mesajı tamamlandıktan sonra işlem yap." }); }
        await database.DeleteAsync(IndexPath(targetId, groupId), cancellationToken);
        await NotifyMembersAsync(groupId, group.Members.Keys.Append(targetId.ToString("N")), cancellationToken);
        return NoContent();
    }

    private async Task<GroupMessageSummary> SummaryAsync(Guid accountId, FirebaseGroupMessageRecord group,
        CancellationToken cancellationToken)
    {
        var key = accountId.ToString("N");
        var joinedAt = group.Members[key];
        var messages = group.Messages.Where(message => message.CreatedAt >= joinedAt).OrderBy(message => message.CreatedAt).ToArray();
        var readAt = group.ReadAt.GetValueOrDefault(key);
        var unread = messages.Count(message => message.FromAccountId != accountId && message.CreatedAt > readAt);
        var tariff = await features.GetEffectiveTariffAsync(SocialFeatureSettings.GroupMessages, cancellationToken);
        var memberIds = group.Members.Keys.Select(member => Guid.ParseExact(member, "N")).ToArray();
        var members = await Task.WhenAll(memberIds.Select(async id =>
        {
            var account = await database.GetAsync<FirebaseAccountRecord>($"accounts/{id:N}", cancellationToken);
            return new GroupMemberProfile(id, account?.DisplayName ?? "Silinmiş hesap", account?.AvatarId, account?.About);
        }));
        return new(group.Id, group.Name, group.OwnerAccountId,
            memberIds,
            messages.LastOrDefault(), unread,
            new GroupMessageAccess(Active(group, tariff, DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()),
                group.SocialAccessExpiresAt, tariff.Price, tariff.DurationMinutes), members);
    }

    private Task NotifyMembersAsync(Guid groupId, IEnumerable<string> memberKeys, CancellationToken cancellationToken) =>
        Task.WhenAll(memberKeys.Distinct().Select(key => hub.Clients
            .Group(RoomHub.AccountGroup(Guid.ParseExact(key, "N"))).SendAsync("groupMembershipChanged", groupId, cancellationToken)));

    private async Task<FirebaseGroupMessageRecord?> GetMemberGroupAsync(Guid groupId, Guid accountId,
        CancellationToken cancellationToken)
    {
        var group = await database.GetAsync<FirebaseGroupMessageRecord>(GroupPath(groupId), cancellationToken);
        return group?.Members.ContainsKey(accountId.ToString("N")) == true ? group : null;
    }

    private async Task<FirebaseAccountRecord?> RegisteredAccountAsync(Guid accountId, CancellationToken cancellationToken)
    {
        var account = await database.GetAsync<FirebaseAccountRecord>($"accounts/{accountId:N}", cancellationToken);
        return account is { IsGuest: false, IsBot: false } ? account : null;
    }

    private async Task<bool> AreFriendsAsync(Guid first, Guid second, CancellationToken cancellationToken) =>
        await database.GetAsync<bool>($"friendships/{first:N}/{second:N}", cancellationToken) &&
        await database.GetAsync<bool>($"friendships/{second:N}/{first:N}", cancellationToken);

    private async Task RecoverPendingAsync(Guid groupId, FirebaseGroupMessageRecord group, CancellationToken cancellationToken)
    {
        if (group.PendingMessage is not null) await CompletePendingAsync(groupId, group, cancellationToken);
    }

    private async Task CompletePendingAsync(Guid groupId, FirebaseGroupMessageRecord group, CancellationToken cancellationToken)
    {
        var pending = group.PendingMessage;
        if (pending is null) return;
        if (pending.Price > 0)
        {
            try
            {
                await wallet.ReserveSocialPaymentAsync(pending.FromAccountId, pending.Id,
                    SocialFeatureSettings.GroupMessages, groupId, pending.Price);
            }
            catch (GoldWalletInsufficientFundsException)
            {
                await database.UpdateAsync<FirebaseGroupMessageRecord>(GroupPath(groupId), current =>
                {
                    if (current.PendingMessage?.Id == pending.Id) current.PendingMessage = null;
                    return current;
                }, cancellationToken);
                throw;
            }
        }
        var updated = await database.UpdateAsync<FirebaseGroupMessageRecord>(GroupPath(groupId), current =>
        {
            if (current.MessageOperations.ContainsKey(pending.Id.ToString("N"))) return current;
            if (current.PendingMessage?.Id != pending.Id ||
                !current.Members.ContainsKey(pending.FromAccountId.ToString("N")))
                throw new GroupMemberChangedException();
            if (pending.AllowNewSession)
            {
                current.SocialAccessActive = true;
                current.SocialAccessPrice = pending.Price;
                current.SocialAccessDurationMinutes = pending.DurationMinutes;
                current.SocialAccessExpiresAt = pending.DurationMinutes is int minutes
                    ? DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() + (long)minutes * 60_000 : null;
            }
            var message = new FirebaseGroupMessageItem(pending.Id, pending.FromAccountId,
                pending.FromDisplayName, pending.Text, pending.CreatedAt);
            current.Messages.Add(message);
            if (current.Messages.Count > 500) current.Messages.RemoveRange(0, current.Messages.Count - 500);
            current.MessageOperations[pending.Id.ToString("N")] = true;
            current.PendingMessage = null;
            return current;
        }, cancellationToken);
        if (pending.Price > 0)
            await SettlePaymentAsync(pending.FromAccountId, groupId, pending.Id, cancellationToken);
        await Task.WhenAll(updated.Members.Keys.Select(key => hub.Clients
            .Group(RoomHub.AccountGroup(Guid.ParseExact(key, "N"))).SendAsync("groupMessage", groupId,
                updated.Messages.Single(message => message.Id == pending.Id), cancellationToken)));
    }

    private async Task SettlePaymentAsync(Guid payerId, Guid groupId, Guid operationId, CancellationToken cancellationToken)
    {
        var payment = (await database.GetAsync<FirebaseWalletRecord>($"wallets/{payerId:N}", cancellationToken))?
            .SocialPayments.GetValueOrDefault(operationId.ToString("N"));
        if (payment is null) return;
        if (payment.Feature != SocialFeatureSettings.GroupMessages || payment.TargetId != groupId)
            throw new GoldTransactionConflictException("Grup mesajı ödeme kimliği başka bir işlem için kullanılmış.");
        await wallet.SettleSocialPaymentAsync(payerId, operationId, false);
    }

    private bool TryGetAccountId(out Guid accountId) =>
        Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out accountId);

    private sealed class GroupMemberChangedException : Exception;
    private sealed class GroupOperationPendingException : Exception;
    private sealed class GroupFullException : Exception;
}
