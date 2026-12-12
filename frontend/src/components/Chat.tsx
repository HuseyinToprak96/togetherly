import { useEffect, useRef, useState } from 'react'
import { Avatar } from '../lib/avatars'
import { formatTime } from '../lib/people'
import type { ChatMessage } from '../lib/types'
import { useTypingSender } from '../lib/useTyping'

export function Chat({ messages, me, onSend, onTyping, typingNames, visible = true }: { messages: ChatMessage[]; me: string; onSend: (text: string) => void; onTyping: (active: boolean) => Promise<unknown>; typingNames: string[]; visible?: boolean }) {
  const [text, setText] = useState('')
  const [typingError, setTypingError] = useState<string | null>(null)
  const { change: changeTyping, stop: stopTyping } = useTypingSender(onTyping, (error) => setTypingError(error instanceof Error ? error.message : 'Yazma durumu gönderilemedi.'))
  const listRef = useRef<HTMLDivElement>(null)

  useEffect(() => { if (!visible) stopTyping() }, [visible, stopTyping])
  useEffect(() => {
    if (visible) listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: 'smooth' })
  }, [messages.length, visible])

  const send = () => {
    if (!text.trim()) return
    onSend(text.trim())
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
