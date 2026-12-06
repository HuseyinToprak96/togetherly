import { useEffect, useRef, useState } from 'react'
import { colorFor, formatTime, initials } from '../lib/people'
import type { ChatMessage } from '../lib/types'

export function Chat({ messages, me, onSend }: { messages: ChatMessage[]; me: string; onSend: (text: string) => void }) {
  const [text, setText] = useState('')
  const listRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: 'smooth' })
  }, [messages.length])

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
              <span className="chat-avatar" style={{ background: colorFor(m.displayName) }}>
                {initials(m.displayName)}
              </span>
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
        <button onClick={send} aria-label="Gönder">
          ↑
        </button>
      </div>
    </div>
  )
}
