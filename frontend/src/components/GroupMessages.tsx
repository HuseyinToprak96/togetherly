import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { createPortal } from 'react-dom'
import {
  addMessageGroupMember,
  createMessageGroup,
  getGroupMessageSummaries,
  getGroupMessages,
  leaveMessageGroup,
  removeMessageGroupMember,
  sendGroupMessage,
  sendGroupMemberFriendRequest,
  reactToGroupMessage,
  transferMessageGroupOwner,
  type Friend,
  type FriendRequest,
  type GroupMessage,
  type GroupMessageSummary,
} from '../lib/api'
import { SocialActionCancelled } from '../lib/api'
import { messageAccessStatus } from '../lib/messageAccess'
import { Avatar } from '../lib/Avatar'
import { useReportedAccounts } from '../lib/useReportedAccounts'
import { TransientError } from './TransientError'
import { MessageContent } from './Stickers'
import { MessageReactionCounts, MessageReactionPicker } from './MessageReactions'

export function GroupMessages({ accountId, friends, outgoingRequests, friendRequestsEnabled, onFriendsChange, enabled, onUnreadCountChange }: {
  accountId: string
  friends: Friend[]
  outgoingRequests: FriendRequest[]
  friendRequestsEnabled: boolean
  onFriendsChange: () => Promise<void>
  enabled: boolean
  onUnreadCountChange: (count: number) => void
}) {
  const { reportedAccountIds, error: reportedAccountsError, ready: reportedAccountsReady } = useReportedAccounts(Boolean(accountId))
  const [groups, setGroups] = useState<GroupMessageSummary[]>([])
  const [error, setError] = useState<string | null>(null)
  const [showCreate, setShowCreate] = useState(false)
  const [selected, setSelected] = useState<GroupMessageSummary | null>(null)
  const [messages, setMessages] = useState<GroupMessage[]>([])
  const [draft, setDraft] = useState('')
  const [groupName, setGroupName] = useState('')
  const [createOperationId, setCreateOperationId] = useState<string | null>(null)
  const [selectedFriends, setSelectedFriends] = useState<string[]>([])
  const [membersView, setMembersView] = useState<'members' | 'add' | null>(null)
  const [profileId, setProfileId] = useState<string | null>(null)
  const [localFriendResults, setLocalFriendResults] = useState<{ id: string; accepted: boolean; accountId: string; friends: Friend[]; outgoingRequests: FriendRequest[] }[]>([])
  const [busy, setBusy] = useState(false)
  const [loadedMessages, setLoadedMessages] = useState<{ groupId: string; revision: number } | null>(null)
  const [messageAccessClock, setMessageAccessClock] = useState(() => Date.now())
  const [revision, setRevision] = useState(0)
  const loadingMessages = Boolean(selected && (loadedMessages?.groupId !== selected.id || loadedMessages.revision !== revision))
  const [reactionMenuId, setReactionMenuId] = useState<string | null>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const longPressTimer = useRef<number | null>(null)
  const reactionBusy = useRef(false)
  const selectedGroupIdRef = useRef<string | null>(null)
  const createDialogOpenRef = useRef(false)
  const memberPanelRef = useRef<HTMLElement>(null)
  const currentFriendResults = localFriendResults.filter((item) =>
    item.accountId === accountId && item.friends === friends && item.outgoingRequests === outgoingRequests)
  const friendIds = new Set(friends.map((friend) => friend.id))
  for (const result of currentFriendResults) if (result.accepted) friendIds.add(result.id)
  const pendingFriendIds = new Set([...outgoingRequests.map((request) => request.accountId), ...currentFriendResults.filter((item) => !item.accepted).map((item) => item.id)])
  const unreadCount = groups.reduce((total, group) => total + group.unreadCount, 0)

  useEffect(() => {
    onUnreadCountChange(unreadCount)
  }, [onUnreadCountChange, unreadCount])

  const applyGroups = useCallback((result: GroupMessageSummary[]) => {
    setGroups(result)
    setMessageAccessClock(Date.now())
    setError(null)
    if (selectedGroupIdRef.current) {
      const current = result.find((group) => group.id === selectedGroupIdRef.current) ?? null
      selectedGroupIdRef.current = current?.id ?? null
      setSelected(current)
    }
  }, [])
  const groupError = useCallback((cause: unknown) =>
    setError(cause instanceof Error ? cause.message : 'Mesaj grupları alınamadı.'), [])
  const refresh = useCallback(async () => {
    try { applyGroups(await getGroupMessageSummaries()) }
    catch (cause) { groupError(cause) }
  }, [applyGroups, groupError])

  useEffect(() => {
    let active = true
    void getGroupMessageSummaries().then((result) => { if (active) applyGroups(result) })
      .catch((cause: unknown) => { if (active) groupError(cause) })
    const timer = window.setInterval(() => void refresh(), 10000)
    const handleChange = () => { void refresh(); setRevision((value) => value + 1) }
    window.addEventListener('togetherly:group-message', handleChange)
    window.addEventListener('togetherly:group-membership-changed', handleChange)
    return () => {
      active = false
      window.clearInterval(timer)
      window.removeEventListener('togetherly:group-message', handleChange)
      window.removeEventListener('togetherly:group-membership-changed', handleChange)
    }
  }, [refresh, applyGroups, groupError])

  useEffect(() => () => {
    if (longPressTimer.current !== null) window.clearTimeout(longPressTimer.current)
  }, [])

  useEffect(() => {
    if (!membersView) return
    if (!profileId) memberPanelRef.current?.focus()
    const close = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.stopPropagation()
      if (profileId) setProfileId(null)
      else setMembersView(null)
    }
    window.addEventListener('keydown', close)
    return () => window.removeEventListener('keydown', close)
  }, [membersView, profileId])

  useEffect(() => {
    const selectedId = selected?.id
    if (!selectedId) return
    let activeRequest = true
    const load = async () => {
      try {
        const page = await getGroupMessages(selectedId)
        if (activeRequest) setMessages(page.messages)
      } catch (cause) {
        if (activeRequest) setError(cause instanceof Error ? cause.message : 'Grup mesajları alınamadı.')
      } finally {
        if (activeRequest) setLoadedMessages({ groupId: selectedId, revision })
      }
    }
    void load()
    const timer = window.setInterval(() => void load(), 5000)
    return () => { activeRequest = false; window.clearInterval(timer) }
  }, [selected?.id, revision])

  useEffect(() => {
    if (listRef.current && messages.length) listRef.current.scrollTop = listRef.current.scrollHeight
  }, [selected?.id, messages])

  const submitCreate = async (event: FormEvent) => {
    event.preventDefault()
    if (busy || selectedFriends.length < 1 || selectedFriends.length > 9 || !globalThis.crypto?.randomUUID) return
    setBusy(true)
    setError(null)
    const operationId = createOperationId ?? globalThis.crypto.randomUUID()
    setCreateOperationId(operationId)
    try {
      const created = await createMessageGroup(operationId, groupName, selectedFriends)
      setCreateOperationId(null)
      setGroupName('')
      setSelectedFriends([])
      await refresh()
      if (!createDialogOpenRef.current) return
      createDialogOpenRef.current = false
      setShowCreate(false)
      selectedGroupIdRef.current = created.id
      setSelected(created)
      setMessages([])
      setRevision((value) => value + 1)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Mesaj grubu oluşturulamadı.')
    } finally { setBusy(false) }
  }

  const sendText = async (text: string, clearDraft: boolean) => {
    if (!selected || !text.trim() || busy) return
    setBusy(true)
    setError(null)
    try {
      await sendGroupMessage(selected.id, text)
      if (clearDraft) setDraft('')
      setRevision((value) => value + 1)
      void refresh()
    } catch (cause) {
      if (!(cause instanceof SocialActionCancelled))
        setError(cause instanceof Error ? cause.message : 'Mesaj gönderilemedi.')
    } finally { setBusy(false) }
  }
  const send = (event: FormEvent) => {
    event.preventDefault()
    void sendText(draft, true)
  }
  const reactToMessage = async (messageId: string, emoji: string) => {
    if (!selected || reactionBusy.current) return
    reactionBusy.current = true
    setReactionMenuId(null)
    setError(null)
    try {
      const reactions = await reactToGroupMessage(selected.id, messageId, emoji)
      if (selectedGroupIdRef.current === selected.id)
        setMessages((current) => current.map((message) => message.id === messageId ? { ...message, reactions } : message))
    } catch (cause) {
      if (selectedGroupIdRef.current === selected.id)
        setError(cause instanceof Error ? cause.message : 'Tepki gönderilemedi.')
    } finally { reactionBusy.current = false }
  }
  const cancelLongPress = () => {
    if (longPressTimer.current !== null) window.clearTimeout(longPressTimer.current)
    longPressTimer.current = null
  }

  const manage = async (action: () => Promise<unknown>) => {
    if (busy) return false
    setBusy(true)
    setError(null)
    try {
      await action()
      await refresh()
      setRevision((value) => value + 1)
      return true
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Grup güncellenemedi.'); return false }
    finally { setBusy(false) }
  }

  const addFriend = async (targetId: string) => {
    if (!selected || busy) return
    setBusy(true)
    setError(null)
    try {
      const result = await sendGroupMemberFriendRequest(selected.id, targetId)
      setLocalFriendResults((items) => [...items.filter((item) => item.id !== targetId),
        { id: targetId, accepted: Boolean(result.accepted), accountId, friends, outgoingRequests }])
      try { await onFriendsChange() }
      catch (cause) { setError(cause instanceof Error ? `İstek işlendi ancak arkadaş listesi yenilenemedi: ${cause.message}` : 'İstek işlendi ancak arkadaş listesi yenilenemedi.') }
    } catch (cause) {
      if (!(cause instanceof SocialActionCancelled))
        setError(cause instanceof Error ? cause.message : 'Arkadaşlık isteği gönderilemedi.')
    } finally { setBusy(false) }
  }

  const closeGroup = () => {
    selectedGroupIdRef.current = null
    setSelected(null)
    setMembersView(null)
    setProfileId(null)
    setMessages([])
    setError(null)
  }
  const closeCreateDialog = () => {
    createDialogOpenRef.current = false
    setShowCreate(false)
  }
  const selectedMemberIds = selected?.memberIds ?? []
  const selectedGroupOwner = selected?.ownerAccountId === accountId
  const remainingFriends = friends.filter((friend) => !selectedMemberIds.includes(friend.id))
  const accessStatus = selected ? messageAccessStatus(selected.access, messageAccessClock) : null
  const profile = selected?.members.find((member) => member.id === profileId)
  const friendControl = (id: string, name: string) => {
    if (id === accountId) return null
    const isFriend = friendIds.has(id)
    const pending = pendingFriendIds.has(id)
    const label = isFriend ? `${name} ile arkadaşsın` : pending ? `${name} için istek gönderildi` : `${name} arkadaş ekle`
    return <button type="button" className="group-member-action" aria-label={label} title={!friendRequestsEnabled && !isFriend && !pending ? 'Arkadaşlık istekleri şu anda kapalı.' : label}
      disabled={busy || isFriend || pending || !friendRequestsEnabled} onClick={() => void addFriend(id)}>
      <GroupActionIcon name={isFriend ? 'friend' : pending ? 'pending' : 'add'} />
    </button>
  }

  return <>
    <section className="account-card group-messages-card">
      <div className="account-room-heading">
        <h3>Mesaj grupları</h3>
        {enabled && <button type="button" className="secondary-button" data-audit-action="message-create-group" disabled={busy}
          onClick={() => { setError(null); setGroupName(''); setSelectedFriends([]); setCreateOperationId(null); closeGroup(); setDraft(''); createDialogOpenRef.current = true; setShowCreate(true) }}>
          Grup oluştur
        </button>}
      </div>
      {error && !selected && <TransientError message={error}><p className="form-error" role="alert">{error}</p></TransientError>}
      {!enabled && <p className="account-empty">Grup mesajlaşma şu anda kapalı.</p>}
      {groups.length === 0 && !error ? <p className="account-empty">Henüz mesaj grubun yok.</p> :
        <div className="friend-list">{groups.map((group) => (
          <article className={`owned-room${group.unreadCount ? ' message-unread' : ''}`} key={group.id}>
            <div className="owned-room-info">
              <strong>{group.name}{group.unreadCount > 0 ? ` · ${group.unreadCount} yeni` : ''}</strong>
              <small>{group.memberIds.length} üye · {!reportedAccountsReady ? 'Mesaj önizlemesi yükleniyor…' : group.lastMessage
                ? reportedAccountIds.has(group.lastMessage.fromAccountId) ? '🚫 Raporlu kişinin mesajı gizlendi'
                  : `${group.lastMessage.fromAccountId === accountId ? 'Sen' : group.lastMessage.fromDisplayName}: ${group.lastMessage.text}`
                : 'Henüz mesaj yok'}</small>
              {group.access.active && group.access.expiresAt !== null &&
                <small className="message-access-status is-active">Aktif · {messageAccessStatus(group.access, messageAccessClock)?.remaining}</small>}
            </div>
            <button type="button" className="secondary-button" onClick={() => {
              selectedGroupIdRef.current = group.id
              setMembersView(null); setProfileId(null)
              setSelected(group); setMessages([]); setDraft(''); setError(null); setRevision((value) => value + 1)
            }} data-audit-action="message-open-group">Grubu aç</button>
          </article>
        ))}</div>}
    </section>
    {showCreate && createPortal(
      <div className="direct-message-backdrop" onMouseDown={(event) => {
        if (event.target === event.currentTarget) closeCreateDialog()
      }}>
        <section className="direct-message-dialog group-message-settings" role="dialog" aria-modal="true" aria-label="Mesaj grubu oluştur">
          <header className="direct-message-heading">
            <div><p className="eyebrow">YENİ GRUP</p><h2>Mesaj grubu oluştur</h2></div>
            <button type="button" className="notification-dismiss" aria-label="Grup oluşturmayı kapat"
              onClick={closeCreateDialog}>×</button>
          </header>
          <form className="group-message-form" onSubmit={(event) => { void submitCreate(event) }}>
            <label>Grup adı
              <input value={groupName} minLength={2} maxLength={40} required disabled={busy || createOperationId !== null}
                onChange={(event) => setGroupName(event.target.value)} />
            </label>
            <p className="account-empty">En fazla 10 kişi. Yalnızca mevcut arkadaşlarını ekleyebilirsin. Yeni eklenen üyeler önceki mesajları göremez.</p>
            <div className="group-member-picker">{friends.map((friend) => (
              <label key={friend.id}><input type="checkbox" checked={selectedFriends.includes(friend.id)}
                disabled={busy || createOperationId !== null || !selectedFriends.includes(friend.id) && selectedFriends.length >= 9}
                onChange={(event) => setSelectedFriends((current) => event.target.checked
                  ? [...current, friend.id] : current.filter((id) => id !== friend.id))} />
                {friend.displayName}</label>
            ))}</div>
            {error && <p className="form-error" role="alert">{error}</p>}
            <button type="submit" className="primary-button" disabled={busy || selectedFriends.length === 0}>
              {busy ? 'Oluşturuluyor…' : `Oluştur · ${selectedFriends.length + 1}/10 kişi`}
            </button>
          </form>
        </section>
      </div>, document.body)}
    {selected && createPortal(
      <div className="direct-message-backdrop group-message-backdrop" onMouseDown={(event) => {
        if (event.target === event.currentTarget) closeGroup()
      }}>
        <section className="direct-message-dialog group-message-dialog" role="dialog" aria-modal="true" aria-label={`${selected.name} mesaj grubu`}>
          <header className="direct-message-heading">
            <div className="group-message-title"><p className="eyebrow">MESAJ GRUBU</p><h2>{selected.name}</h2></div>
            <div className="group-message-heading-actions">
              <button type="button" className="group-members-trigger" aria-label={`Grup üyeleri, ${selected.memberIds.length} kişi`}
                aria-expanded={membersView === 'members'} title="Grup üyeleri" onClick={() => { setError(null); setProfileId(null); setMembersView('members') }}>
                <GroupActionIcon name="members" /><span>{selected.memberIds.length}/10</span>
              </button>
              {selectedGroupOwner && <button type="button" className="group-member-action" aria-label="Gruba arkadaş ekle"
                title={selected.memberIds.length >= 10 ? 'Grup dolu' : 'Gruba arkadaş ekle'}
                disabled={!enabled || selected.memberIds.length >= 10 || busy}
                onClick={() => { setError(null); setProfileId(null); setMembersView('add') }}>
                <GroupActionIcon name="add" />
              </button>}
            <button type="button" className="notification-dismiss" aria-label="Grubu kapat" onClick={closeGroup}>×</button>
            </div>
          </header>
          {membersView && !profile && <section ref={memberPanelRef} tabIndex={-1} className="group-members-panel"
            role="dialog" aria-modal="true" aria-label={membersView === 'members' ? 'Grup üyeleri' : 'Gruba arkadaş ekle'}>
            <header><h3>{membersView === 'members' ? `Grup üyeleri · ${selected.memberIds.length}/10` : 'Arkadaş ekle'}</h3>
              <button type="button" className="notification-dismiss" aria-label="Üye listesini kapat" onClick={() => setMembersView(null)}>×</button></header>
            {error && <TransientError message={error}><p className="form-error" role="alert">{error}</p></TransientError>}
            <div className="group-member-list">
              {membersView === 'members' ? selected.members.map((member) => <div className="group-member-row" key={member.id}>
                <button type="button" className="group-member-profile" aria-label={`${member.displayName} profilini aç`}
                  onClick={() => { setError(null); setProfileId(member.id) }}>
                  <Avatar avatarId={member.avatarId} name={member.displayName} className="group-member-avatar" />
                  <span><strong>{member.id === accountId ? `${member.displayName} (sen)` : member.displayName}</strong>
                    <small>{member.id === selected.ownerAccountId ? 'Kurucu' : 'Üye'}</small></span>
                </button>
                <div className="group-member-actions">
                  {friendControl(member.id, member.displayName)}
                  {selectedGroupOwner && member.id !== accountId && <>
                    <button type="button" className="group-member-action" disabled={busy} aria-label={`${member.displayName} kişisine sahipliği devret`} title="Sahipliği devret"
                      onClick={() => { if (window.confirm(`Grup sahipliği ${member.displayName} kişisine devredilsin mi?`)) void manage(() => transferMessageGroupOwner(selected.id, member.id)) }}>
                      <GroupActionIcon name="transfer" />
                    </button>
                    <button type="button" className="group-member-action is-remove" disabled={busy} aria-label={`${member.displayName} kişisini gruptan çıkar`} title="Gruptan çıkar"
                      onClick={() => { if (window.confirm(`${member.displayName} gruptan çıkarılsın mı?`)) void manage(() => removeMessageGroupMember(selected.id, member.id)) }}>
                      <GroupActionIcon name="remove" />
                    </button>
                  </>}
                </div>
              </div>) : remainingFriends.map((friend) => <div className="group-member-row" key={friend.id}>
                <div className="group-member-profile">
                  <Avatar avatarId={friend.avatarId} name={friend.displayName} className="group-member-avatar" />
                  <span><strong>{friend.displayName}</strong></span>
                </div>
                <button type="button" className="group-member-action" disabled={busy || selected.memberIds.length >= 10}
                  aria-label={`${friend.displayName} kişisini gruba ekle`} title="Gruba ekle"
                  onClick={() => void manage(() => addMessageGroupMember(selected.id, friend.id))}>
                  <GroupActionIcon name="add" />
                </button>
              </div>)}
              {membersView === 'add' && remainingFriends.length === 0 && <p className="account-empty">Gruba ekleyebileceğin başka arkadaşın yok.</p>}
            </div>
            {membersView === 'members' && !selectedGroupOwner && <button type="button" className="ghost-button group-leave-button" disabled={busy}
              onClick={() => { if (window.confirm('Gruptan ayrılmak istiyor musun?')) void manage(() => leaveMessageGroup(selected.id)).then((success) => { if (success) closeGroup() }) }}>Gruptan ayrıl</button>}
          </section>}
          <div className="group-access-status">
            {selected.access.active
              ? accessStatus?.remaining ? `Mesajlaşma aktif · ${accessStatus.remaining}` : 'Mesajlaşma aktif'
              : selected.access.price > 0
                ? `Yeni mesajlaşma dönemi ${selected.access.price} altın · ${selected.access.durationMinutes ?? 'sınırsız'} dakika`
                : 'Mesajlaşma ücretsiz'}
          </div>
          {reportedAccountsError && <p className="form-error small" role="alert">Rapor işaretleri yüklenemedi: {reportedAccountsError}</p>}
          {error && !membersView && <TransientError message={error}><p className="form-error small" role="alert">{error}</p></TransientError>}
          <div className="direct-message-list group-message-list" ref={listRef} aria-live="polite">
            {loadingMessages && messages.length === 0 && <p className="account-empty">Mesajlar yükleniyor…</p>}
            {!loadingMessages && messages.length === 0 && <p className="account-empty">Henüz mesaj yok. Sohbeti başlat.</p>}
            {reportedAccountsReady && messages.map((message) => <article className={`direct-message${message.fromAccountId === accountId ? ' own' : ''}`} key={message.id}
              tabIndex={reportedAccountIds.has(message.fromAccountId) ? undefined : 0}
              onPointerDown={() => { cancelLongPress(); setReactionMenuId(null); if (!reportedAccountIds.has(message.fromAccountId)) longPressTimer.current = window.setTimeout(() => setReactionMenuId(message.id), 500) }}
              onPointerUp={cancelLongPress} onPointerLeave={cancelLongPress} onPointerCancel={cancelLongPress}
              onKeyDown={(event) => { if (!reportedAccountIds.has(message.fromAccountId) && event.target === event.currentTarget && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); setReactionMenuId(message.id) } }}
              onContextMenu={(event) => { event.preventDefault(); if (!reportedAccountIds.has(message.fromAccountId)) setReactionMenuId(message.id) }}>
              {message.fromAccountId !== accountId && <>
                <strong className="direct-message-sender">{message.fromDisplayName}</strong>
                {reportedAccountIds.has(message.fromAccountId) && <small className="reported-message-mark">🚫 Raporlu kişi</small>}
              </>}
              {reportedAccountIds.has(message.fromAccountId) ? <p className="reported-message-placeholder">Raporlu kişinin mesajı gizlendi.</p> : <p><MessageContent text={message.text} /></p>}
              {!reportedAccountIds.has(message.fromAccountId) && <MessageReactionPicker open={reactionMenuId === message.id}
                onReact={(emoji) => { void reactToMessage(message.id, emoji) }} />
              }
              <div className="direct-message-meta">
                {!reportedAccountIds.has(message.fromAccountId) && <MessageReactionCounts reactions={message.reactions} onReact={(emoji) => { void reactToMessage(message.id, emoji) }} />}
                <div className="direct-message-status"><time>{new Date(message.createdAt).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}</time></div>
              </div>
            </article>)}
          </div>
          <form className="direct-message-compose" onSubmit={(event) => { void send(event) }}>
            <textarea aria-label="Grup mesajı" maxLength={2000} value={draft} disabled={busy || !enabled}
              placeholder={enabled ? 'Mesaj yaz…' : 'Grup mesajlaşma kapalı'} onChange={(event) => setDraft(event.target.value)} />
            <button type="submit" className="primary-button" disabled={busy || !enabled || !draft.trim()}>
              {busy ? 'Bekle…' : 'Gönder'}
            </button>
          </form>
        </section>
        {profile && <div className="room-person-sheet-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setProfileId(null) }}>
          <section className="room-person-sheet group-person-sheet" role="dialog" aria-modal="true" aria-label={`${profile.displayName} profili`}>
            <div className="room-person-sheet-handle" aria-hidden="true" />
            <header className="room-person-sheet-header">
              <Avatar avatarId={profile.avatarId} name={profile.displayName} className="room-person-sheet-avatar" />
              <div className="room-person-sheet-identity">
                <p className="eyebrow">KULLANICI PROFİLİ</p>
                <h2>{profile.displayName}{profile.id === accountId ? ' (sen)' : ''}</h2>
                <small>{profile.id === selected.ownerAccountId ? 'Grup kurucusu' : 'Grup üyesi'}</small>
              </div>
              <button type="button" className="ghost-button room-person-sheet-close" aria-label="Profili kapat" onClick={() => setProfileId(null)}>×</button>
            </header>
            <div className="room-person-sheet-content">
              <section className="room-person-about"><h3>Hakkında</h3><p>{profile.about?.trim() || 'Bu kişi henüz hakkında bilgisi eklemedi.'}</p></section>
              {error && <TransientError message={error}><p className="form-error" role="alert">{error}</p></TransientError>}
              <div className="room-person-actions">{friendControl(profile.id, profile.displayName)}</div>
            </div>
          </section>
        </div>}
      </div>, document.body)}
  </>
}

function GroupActionIcon({ name }: { name: 'members' | 'add' | 'friend' | 'pending' | 'remove' | 'transfer' }) {
  return <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    {name === 'remove' ? <><circle cx="9" cy="8" r="3" /><path d="M3 19v-1a6 6 0 0 1 11-3.3M16 16l5 5m0-5-5 5" /></> :
      name === 'transfer' ? <><path d="M4 19h16l-1-10-4 4-3-7-3 7-4-4zM5 22h14" /></> :
        <><circle cx="9" cy="8" r="3" /><path d="M3 19v-1a6 6 0 0 1 11-3.3" />
          {name === 'members' ? <><path d="M16 5a3 3 0 0 1 0 6M16 14a5 5 0 0 1 5 5" /></> :
            name === 'friend' ? <path d="m16 18 2 2 4-5" /> :
              name === 'pending' ? <><circle cx="18" cy="18" r="3.5" /><path d="M18 16v2l1.2.8" /></> :
                <path d="M18 14v7M14.5 17.5h7" />}</>}
  </svg>
}
