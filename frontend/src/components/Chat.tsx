import { TransientError } from './TransientError'
import { useEffect, useRef, useState } from 'react'
import { Avatar } from '../lib/Avatar'
import { formatTime } from '../lib/people'
import type { ChatMessage } from '../lib/types'
import { useTypingSender } from '../lib/useTyping'
import { MessageActionIcons } from './MessageActionIcons'
import { MessageReplyQuote } from './MessageReplyQuote'
import { DeletedMessageMarker } from './DeletedMessageMarker'
import { MessageContent } from './Stickers'
import { MessageReactions } from './MessageReactions'

export function Chat({ messages, me, onSend, onEdit, onDelete, onReact, onTyping, typingNames, onSelectMember, visible = true, reportedAccountIds }: {
  messages: ChatMessage[]; me: string; onSend: (text: string, replyToMessageId?: string) => void;
  onEdit?: (messageId: string, text: string) => Promise<unknown> | void;
  onDelete?: (messageId: string) => Promise<unknown> | void;
  onReact: (messageId: string, emoji: string) => Promise<unknown>;
  onTyping: (active: boolean) => Promise<unknown>; typingNames: string[];
  onSelectMember?: (connectionId: string) => void; visible?: boolean; reportedAccountIds?: ReadonlySet<string>
}) {
  const [text, setText] = useState('')
  const [menuMessageId, setMenuMessageId] = useState<string | null>(null)
  const [editingMessageId, setEditingMessageId] = useState<string | null>(null)
  const [replyTarget, setReplyTarget] = useState<ChatMessage | null>(null)
  const [typingError, setTypingError] = useState<string | null>(null)
  const [reactionError, setReactionError] = useState<string | null>(null)
  const reactionBusy = useRef(false)
  const { change: changeTyping, stop: stopTyping } = useTypingSender(onTyping, (error) => setTypingError(error instanceof Error ? error.message : 'Yazma durumu gönderilemedi.'))
  const listRef = useRef<HTMLDivElement>(null)
  const longPressTimer = useRef<number | null>(null)

  const cancelLongPress = () => {
    if (longPressTimer.current !== null) window.clearTimeout(longPressTimer.current)
    longPressTimer.current = null
  }

  useEffect(() => cancelLongPress, [])
  useEffect(() => { if (!visible) stopTyping() }, [visible, stopTyping])
  useEffect(() => {
    if (visible) listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: 'smooth' })
  }, [messages.length, visible])

  const send = () => {
    if (!text.trim()) return
    if (editingMessageId) {
      onEdit?.(editingMessageId, text.trim())
      setEditingMessageId(null)
    } else {
      onSend(text.trim(), replyTarget?.id)
    }
    setText('')
    setReplyTarget(null)
    stopTyping()
  }

  return (
    <div className="chat">
      <div className="chat-list" ref={listRef}>
        {messages.length === 0 && <p className="chat-empty">Sohbeti başlat 👋</p>}
        {messages.map((m) => {
          const reported = Boolean(m.accountId && reportedAccountIds?.has(m.accountId))
          const unknownSender = Boolean(!m.accountId && reportedAccountIds?.size)
          const hidden = reported || unknownSender
          const replyMessage = messages.find((message) => message.id === m.replyToMessageId)
          const hiddenReply = Boolean(m.replyToMessageId && reportedAccountIds?.size &&
            (!replyMessage?.accountId || reportedAccountIds.has(replyMessage.accountId)))
          return m.system ? (
            <p className="chat-system" key={m.id}>
              {m.text}
            </p>
          ) : (
            <div className={`chat-message ${m.connectionId === me ? 'mine' : ''}${menuMessageId === m.id ? ' actions-open' : ''}`} key={m.id}
              onPointerDown={() => {
                cancelLongPress()
                setMenuMessageId(null)
                if (m.isDeleted || hidden) return
                longPressTimer.current = window.setTimeout(() => {
                  setMenuMessageId(m.id)
                }, 500)
              }}
              onPointerUp={cancelLongPress}
              onPointerLeave={cancelLongPress}
              onPointerCancel={cancelLongPress}
              tabIndex={m.isDeleted || hidden ? undefined : 0}
              onKeyDown={(event) => { if (event.target === event.currentTarget && !m.isDeleted && !hidden && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); setMenuMessageId(m.id) } }}
              onContextMenu={(event) => { event.preventDefault(); if (!m.isDeleted && !hidden) setMenuMessageId(m.id) }}>
              {onSelectMember ? <button type="button" className="chat-sender-avatar"
                aria-label={`${m.displayName} profilini aç`}
                onPointerDown={(event) => event.stopPropagation()}
                onClick={(event) => { event.stopPropagation(); onSelectMember(m.connectionId) }}>
                <Avatar avatarId={m.avatarId} name={m.displayName} className="chat-avatar" />
              </button> : <Avatar avatarId={m.avatarId} name={m.displayName} className="chat-avatar" />}
              <div className="chat-message-content">
                {onSelectMember ? <button type="button" className="chat-sender-name"
                  aria-label={`${m.displayName} profilini aç`}
                  onPointerDown={(event) => event.stopPropagation()}
                  onClick={(event) => { event.stopPropagation(); onSelectMember(m.connectionId) }}>
                  {m.displayName}
                </button> : <strong>{m.displayName}</strong>}
                {reported && <small className="reported-message-mark">🚫 Raporlu kişi</small>}
                <small>{formatTime(m.sentAt)}</small>
                {!hidden && m.replyToMessageId && m.replyToDisplayName && m.replyToText && (
                  <MessageReplyQuote author={m.replyToDisplayName} text={hiddenReply ? 'Raporlu kişinin mesajı gizlendi' : m.replyToText} />
                )}
                {hidden ? <p className="reported-message-placeholder">{reported ? 'Raporlu kişinin mesajı gizlendi.' : 'Göndereni doğrulanamayan mesaj gizlendi.'}</p> : m.isDeleted ? m.text
                  ? <p><MessageContent text={m.text} /><DeletedMessageMarker /></p>
                  : <p className="message-deleted-placeholder">Mesaj silindi</p>
                  : <p><MessageContent text={m.text} /></p>}
                {!hidden && !m.isDeleted && <MessageReactions reactions={m.reactions} open={menuMessageId === m.id}
                  onReact={(emoji) => {
                    if (reactionBusy.current) return
                    reactionBusy.current = true
                    setMenuMessageId(null)
                    void onReact(m.id, emoji).catch((error: unknown) =>
                      setReactionError(error instanceof Error ? error.message : 'Tepki gönderilemedi.'))
                      .finally(() => { reactionBusy.current = false })
                  }} />}
                {!hidden && !m.isDeleted && menuMessageId === m.id && (
                  <MessageActionIcons own={m.connectionId === me}
                    onReply={() => { setEditingMessageId(null); setReplyTarget(m); setMenuMessageId(null) }}
                    onEdit={() => { setReplyTarget(null); setEditingMessageId(m.id); setText(m.text); setMenuMessageId(null) }}
                    onDelete={() => { if (window.confirm('Mesaj herkesten silinsin mi?')) onDelete?.(m.id); setMenuMessageId(null) }} />
                )}
              </div>
            </div>
          )
        })}
      </div>
      {typingNames.length > 0 && <p className="chat-typing" role="status">{typingNames.join(', ')} yazıyor…</p>}
      {typingError && <TransientError message={typingError} onDismiss={() => setTypingError(null)}><p className="form-error small">{typingError}</p></TransientError>}
      {reactionError && <TransientError message={reactionError} onDismiss={() => setReactionError(null)}><p className="form-error small" role="alert">{reactionError}</p></TransientError>}
      {replyTarget && <div className="message-reply-composer">
        <MessageReplyQuote author={replyTarget.displayName} text={reportedAccountIds?.size && (!replyTarget.accountId || reportedAccountIds.has(replyTarget.accountId)) ? 'Mesaj gizlendi' : replyTarget.text} />
        <button type="button" aria-label="Yanıtı iptal et" onClick={() => setReplyTarget(null)}>×</button>
      </div>}
      {editingMessageId && <div className="message-reply-composer"><span>Mesaj düzenleniyor</span>
        <button type="button" aria-label="Düzenlemeyi iptal et" onClick={() => { setEditingMessageId(null); setText('') }}>×</button>
      </div>}
      <div className="chat-input">
        <input value={text} maxLength={500} onChange={(e) => { setText(e.target.value); changeTyping(Boolean(e.target.value.trim())) }} onBlur={stopTyping} onKeyDown={(e) => e.key === 'Enter' && send()} placeholder="Mesaj yaz…" />
        <button onClick={send} aria-label="Gönder">
          ↑
        </button>
      </div>
    </div>
  )
}
