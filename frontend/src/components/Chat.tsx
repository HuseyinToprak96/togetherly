import { useEffect, useRef, useState } from 'react'
import { Avatar } from '../lib/avatars'
import { formatTime } from '../lib/people'
import type { ChatMessage } from '../lib/types'

export function Chat({ messages, me, onSend, guestCount, onShowGuests, visible = true }: { messages: ChatMessage[]; me: string; onSend: (text: string) => void; guestCount?: number; onShowGuests?: () => void; visible?: boolean }) {
  const [text, setText] = useState('')
  const listRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (visible) listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: 'smooth' })
  }, [messages.length, visible])

  const send = () => {
    if (!text.trim()) return
    onSend(text.trim())
    setText('')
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
            <div className={`chat-message ${m.connectionId === me ? 'mine' : ''}`} key={m.id}>
              <Avatar avatarId={m.avatarId} name={m.displayName} className="chat-avatar" />
              <div>
                <strong>{m.displayName}</strong> <small>{formatTime(m.sentAt)}</small>
                <p>{m.text}</p>
              </div>
            </div>
          ),
        )}
      </div>
      <div className="chat-input">
        <input value={text} maxLength={500} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && send()} placeholder="Mesaj yaz…" />
        {onShowGuests && <button type="button" className="chat-guests-button" onClick={onShowGuests} aria-label={`Misafirler, ${guestCount ?? 0} kişi`} title="Misafirler">👥 <span>{guestCount}</span></button>}
        <button onClick={send} aria-label="Gönder">
          ↑
        </button>
      </div>
    </div>
  )
}
