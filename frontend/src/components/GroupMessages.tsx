import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { createPortal } from 'react-dom'
import {
  addMessageGroupMember,
  createMessageGroup,
  getGroupMessageSummaries,
  getGroupMessages,
  leaveMessageGroup,
  removeMessageGroupMember,
  sendGroupMessage,
  reactToGroupMessage,
  transferMessageGroupOwner,
  type Friend,
  type GroupMessage,
  type GroupMessageSummary,
} from '../lib/api'
import { SocialActionCancelled } from '../lib/api'
import { messageAccessStatus } from '../lib/messageAccess'
import { TransientError } from './TransientError'
import { MessageContent } from './Stickers'
import { MessageReactionCounts, MessageReactionPicker } from './MessageReactions'

export function GroupMessages({ accountId, friends, enabled, onUnreadCountChange }: {
  accountId: string
  friends: Friend[]
  enabled: boolean
  onUnreadCountChange: (count: number) => void
}) {
  const [groups, setGroups] = useState<GroupMessageSummary[]>([])
  const [error, setError] = useState<string | null>(null)
  const [showCreate, setShowCreate] = useState(false)
  const [selected, setSelected] = useState<GroupMessageSummary | null>(null)
  const [messages, setMessages] = useState<GroupMessage[]>([])
  const [draft, setDraft] = useState('')
  const [groupName, setGroupName] = useState('')
  const [createOperationId, setCreateOperationId] = useState<string | null>(null)
  const [selectedFriends, setSelectedFriends] = useState<string[]>([])
  const [addFriendId, setAddFriendId] = useState('')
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
  const friendById = useMemo(() => new Map(friends.map((friend) => [friend.id, friend])), [friends])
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
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      await action()
      await refresh()
      setRevision((value) => value + 1)
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Grup güncellenemedi.') }
    finally { setBusy(false) }
  }

  const closeGroup = () => {
    selectedGroupIdRef.current = null
    setSelected(null)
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

  return <>
    <section className="account-card group-messages-card">
      <div className="account-room-heading">
        <h3>Mesaj grupları</h3>
        {enabled && <button type="button" className="secondary-button" disabled={busy}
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
              <small>{group.memberIds.length} üye · {group.lastMessage
                ? `${group.lastMessage.fromAccountId === accountId ? 'Sen' : group.lastMessage.fromDisplayName}: ${group.lastMessage.text}`
                : 'Henüz mesaj yok'}</small>
              {group.access.active && group.access.expiresAt !== null &&
                <small className="message-access-status is-active">Aktif · {messageAccessStatus(group.access, messageAccessClock)?.remaining}</small>}
            </div>
            <button type="button" className="secondary-button" onClick={() => {
              selectedGroupIdRef.current = group.id
              setSelected(group); setMessages([]); setDraft(''); setError(null); setRevision((value) => value + 1)
            }}>Grubu aç</button>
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
            <div><p className="eyebrow">MESAJ GRUBU · {selected.memberIds.length}/10 ÜYE</p><h2>{selected.name}</h2></div>
            <button type="button" className="notification-dismiss" aria-label="Grubu kapat" onClick={closeGroup}>×</button>
          </header>
          <details className="group-member-settings">
            <summary>Üyeler ve grup yönetimi</summary>
            <div className="group-member-list">
              {selected.memberIds.map((id) => {
                const member = friendById.get(id)
                return <div key={id}><span>{id === selected.ownerAccountId ? '★ ' : ''}{id === accountId ? 'Sen' : member?.displayName ?? 'Üye'}</span>
                  {selectedGroupOwner && id !== accountId && <div>
                    <button type="button" className="secondary-button" disabled={busy}
                      onClick={() => void manage(() => transferMessageGroupOwner(selected.id, id))}>Sahipliği devret</button>
                    <button type="button" className="ghost-button" disabled={busy}
                      onClick={() => void manage(() => removeMessageGroupMember(selected.id, id))}>Çıkar</button>
                  </div>}
                </div>
              })}
            </div>
            {selectedGroupOwner && enabled && selected.memberIds.length < 10 && remainingFriends.length > 0 && <form className="group-add-member"
              onSubmit={(event) => { event.preventDefault(); if (addFriendId) void manage(() => addMessageGroupMember(selected.id, addFriendId)).then(() => setAddFriendId('')) }}>
              <select aria-label="Eklenecek arkadaş" value={addFriendId} onChange={(event) => setAddFriendId(event.target.value)}>
                <option value="">Arkadaş seç</option>
                {remainingFriends.map((friend) => <option key={friend.id} value={friend.id}>{friend.displayName}</option>)}
              </select>
              <button type="submit" className="secondary-button" disabled={busy || !addFriendId}>Ekle</button>
            </form>}
            {!selectedGroupOwner && <button type="button" className="ghost-button" disabled={busy}
              onClick={() => void manage(() => leaveMessageGroup(selected.id)).then(() => closeGroup())}>Gruptan ayrıl</button>}
            {selectedGroupOwner && <p className="account-empty">Ayrılmadan önce sahipliği başka bir üyeye devret.</p>}
          </details>
          <div className="group-access-status">
            {selected.access.active
              ? accessStatus?.remaining ? `Mesajlaşma aktif · ${accessStatus.remaining}` : 'Mesajlaşma aktif'
              : selected.access.price > 0
                ? `Yeni mesajlaşma dönemi ${selected.access.price} altın · ${selected.access.durationMinutes ?? 'sınırsız'} dakika`
                : 'Mesajlaşma ücretsiz'}
          </div>
          {error && <TransientError message={error}><p className="form-error small" role="alert">{error}</p></TransientError>}
          <div className="direct-message-list group-message-list" ref={listRef} aria-live="polite">
            {loadingMessages && messages.length === 0 && <p className="account-empty">Mesajlar yükleniyor…</p>}
            {!loadingMessages && messages.length === 0 && <p className="account-empty">Henüz mesaj yok. Sohbeti başlat.</p>}
            {messages.map((message) => <article className={`direct-message${message.fromAccountId === accountId ? ' own' : ''}`} key={message.id}
              tabIndex={0}
              onPointerDown={() => { cancelLongPress(); setReactionMenuId(null); longPressTimer.current = window.setTimeout(() => setReactionMenuId(message.id), 500) }}
              onPointerUp={cancelLongPress} onPointerLeave={cancelLongPress} onPointerCancel={cancelLongPress}
              onKeyDown={(event) => { if (event.target === event.currentTarget && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); setReactionMenuId(message.id) } }}
              onContextMenu={(event) => { event.preventDefault(); setReactionMenuId(message.id) }}>
              {message.fromAccountId !== accountId && <strong className="direct-message-sender">{message.fromDisplayName}</strong>}
              <p><MessageContent text={message.text} /></p>
              <MessageReactionPicker open={reactionMenuId === message.id}
                onReact={(emoji) => { void reactToMessage(message.id, emoji) }} />
              <div className="direct-message-meta">
                <MessageReactionCounts reactions={message.reactions} onReact={(emoji) => { void reactToMessage(message.id, emoji) }} />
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
      </div>, document.body)}
  </>
}
