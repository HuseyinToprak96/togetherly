import { useEffect, useRef, useState } from 'react'
import { Avatar } from '../lib/avatars'
import { formatTime } from '../lib/people'
import type { ChatMessage } from '../lib/types'
import { useTypingSender } from '../lib/useTyping'

export function Chat({ messages, me, onSend, onEdit, onDelete, onTyping, typingNames, visible = true }: {
  messages: ChatMessage[]; me: string; onSend: (text: string) => void;
  onEdit?: (messageId: string, text: string) => Promise<unknown> | void;
  onDelete?: (messageId: string) => Promise<unknown> | void;
  onTyping: (active: boolean) => Promise<unknown>; typingNames: string[]; visible?: boolean
}) {
  const [text, setText] = useState('')
  const [menuMessageId, setMenuMessageId] = useState<string | null>(null)
  const [editingMessageId, setEditingMessageId] = useState<string | null>(null)
  const [typingError, setTypingError] = useState<string | null>(null)
  const { change: changeTyping, stop: stopTyping } = useTypingSender(onTyping, (error) => setTypingError(error instanceof Error ? error.message : 'Yazma durumu gönderilemedi.'))
  const listRef = useRef<HTMLDivElement>(null)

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
      onSend(text.trim())
    }
    setText('')
    stopTyping()
  }

  return (
    <div className="chat">
      <div className="chat-list" ref={listRef}>
        {messages.length === 0 && <p className="chat-empty">Sohbeti başlat 👋</p>}
        {messages.map((m) =>
          m.system ? (
            <p className="chat-system" key={m.id}>
              {m.text}
            </p>
          ) : (
            <div className={`chat-message ${m.connectionId === me ? 'mine' : ''}`} key={m.id}
              onClick={() => setMenuMessageId((current) => current === m.id ? null : m.id)}>
              <Avatar avatarId={m.avatarId} name={m.displayName} className="chat-avatar" />
              <div className="chat-message-content">
                <strong>{m.displayName}</strong> <small>{formatTime(m.sentAt)}</small>
                <p>{m.text}</p>
                {menuMessageId === m.id && (
                  <div className="chat-message-actions" onClick={(event) => event.stopPropagation()}>
                    {m.connectionId !== me && <button type="button" onClick={() => { setText(`${text ? `${text} ` : ''}@${m.displayName} `); setMenuMessageId(null) }}>Cevapla</button>}
                    {m.connectionId === me && <>
                      <button type="button" onClick={() => { setEditingMessageId(m.id); setText(m.text); setMenuMessageId(null) }}>Düzenle</button>
                      <button type="button" className="danger" onClick={() => { if (window.confirm('Mesaj herkesten silinsin mi?')) onDelete?.(m.id); setMenuMessageId(null) }}>Herkesten sil</button>
                    </>}
                  </div>
                )}
              </div>
            </div>
          ),
        )}
      </div>
      {typingNames.length > 0 && <p className="chat-typing" role="status">{typingNames.join(', ')} yazıyor…</p>}
      {typingError && <p className="form-error small">{typingError}</p>}
      <div className="chat-input">
        <input value={text} maxLength={500} onChange={(e) => { setText(e.target.value); changeTyping(Boolean(e.target.value.trim())) }} onBlur={stopTyping} onKeyDown={(e) => e.key === 'Enter' && send()} placeholder="Mesaj yaz…" />
        <button onClick={send} aria-label="Gönder">
          ↑
        </button>
      </div>
    </div>
  )
}
