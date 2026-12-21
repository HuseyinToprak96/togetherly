import { useId, useImperativeHandle, useLayoutEffect, useRef, useState, type Ref } from 'react'
import { createPortal } from 'react-dom'
import type { ChatMessage } from '../lib/types'
import { Chat } from './Chat'

type Props = {
  messages: ChatMessage[]
  me: string
  onSend: (text: string, replyToMessageId?: string) => void
  onTyping: (active: boolean) => Promise<unknown>
  typingNames: string[]
  portalContainer: Element
  unreadCount: number
  onOpenChange: (open: boolean) => void
  onSelectMember?: (connectionId: string) => void
  chatRef?: Ref<RoomChatHandle>
  onEdit?: (messageId: string, text: string) => void
  onDelete?: (messageId: string) => void
}

export type RoomChatHandle = { closeForMinimize: () => void }

export function RoomChat({ messages, me, onSend, onEdit, onDelete, onTyping, typingNames, portalContainer, unreadCount, onOpenChange, onSelectMember, chatRef }: Props) {
  const [open, setOpen] = useState(false)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const closeRef = useRef<HTMLButtonElement>(null)
  const panelId = useId()

  useLayoutEffect(() => {
    if (open) closeRef.current?.focus()
  }, [open])

  useImperativeHandle(chatRef, () => ({
    closeForMinimize: () => {
      if (!open) return
      onOpenChange(false)
      setOpen(false)
    },
  }), [open, onOpenChange])

  const close = () => {
    onOpenChange(false)
    setOpen(false)
    buttonRef.current?.focus()
  }
  const toggle = () => {
    if (open) {
      close()
      return
    }
    onOpenChange(true)
    setOpen(true)
  }

  return (
    <>
      <button ref={buttonRef} type="button" className={`call-button room-chat-toggle${unreadCount ? ' has-unread' : ''}`}
        aria-expanded={open} aria-controls={panelId} aria-label={unreadCount ? `Mesajlar, ${unreadCount} yeni mesaj` : 'Mesajlar'}
        title={unreadCount ? `Mesajlar · ${unreadCount} yeni mesaj` : 'Mesajlar'} onClick={toggle}>
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <path d="M21 11.5a8.5 8.5 0 0 1-8.5 8.5 9 9 0 0 1-4-.9L3 21l1.9-5.5a9 9 0 0 1-.9-4A8.5 8.5 0 0 1 12.5 3a8.5 8.5 0 0 1 8.5 8.5Z" />
        </svg>
        {unreadCount > 0 && <span className="room-chat-count">{unreadCount > 99 ? '99+' : unreadCount}</span>}
      </button>
      {createPortal(
        <section id={panelId} className="conversation-room-panel room-chat-popup" aria-label="Oda mesajları" hidden={!open}
          onKeyDown={(event) => { if (event.key === 'Escape') close() }}>
          <div className="side-panel-heading">
            <h2>Mesajlar</h2>
            <button ref={closeRef} type="button" className="ghost-button" onClick={close} aria-label="Mesajları kapat">Kapat</button>
          </div>
          <Chat messages={messages} me={me} onSend={onSend} onEdit={onEdit} onDelete={onDelete} onTyping={onTyping}
            typingNames={typingNames} onSelectMember={onSelectMember ? (connectionId) => {
              close()
              onSelectMember(connectionId)
            } : undefined} visible={open} />
        </section>,
        portalContainer,
      )}
    </>
  )
}
