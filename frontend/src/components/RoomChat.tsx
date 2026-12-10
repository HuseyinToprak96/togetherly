import { useId, useImperativeHandle, useLayoutEffect, useRef, useState, type Ref } from 'react'
import { createPortal } from 'react-dom'
import type { ChatMessage } from '../lib/types'
import { Chat } from './Chat'

type Props = {
  messages: ChatMessage[]
  me: string
  onSend: (text: string) => void
  guestCount: number
  onShowGuests: () => void
  portalContainer: Element
  chatRef?: Ref<RoomChatHandle>
}

export type RoomChatHandle = { closeForMinimize: () => void }

export function RoomChat({ messages, me, onSend, guestCount, onShowGuests, portalContainer, chatRef }: Props) {
  const [open, setOpen] = useState(false)
  const [readIds, setReadIds] = useState(() => new Set(messages.map((message) => message.id)))
  const buttonRef = useRef<HTMLButtonElement>(null)
  const closeRef = useRef<HTMLButtonElement>(null)
  const panelId = useId()
  const unread = !open && messages.some((message) => !message.system && message.connectionId !== me && !readIds.has(message.id))

  useLayoutEffect(() => {
    if (open) closeRef.current?.focus()
  }, [open])

  useImperativeHandle(chatRef, () => ({
    closeForMinimize: () => {
      if (!open) return
      setReadIds(new Set(messages.map((message) => message.id)))
      setOpen(false)
    },
  }), [open, messages])

  const close = () => {
    setReadIds(new Set(messages.map((message) => message.id)))
    setOpen(false)
    buttonRef.current?.focus()
  }
  const toggle = () => {
    if (open) {
      close()
      return
    }
    setReadIds(new Set(messages.map((message) => message.id)))
    setOpen(true)
  }

  return (
    <>
      <button ref={buttonRef} type="button" className={`call-button room-chat-toggle${unread ? ' has-unread' : ''}`}
        aria-expanded={open} aria-controls={panelId} aria-label={unread ? 'Mesajlar, yeni mesaj var' : 'Mesajlar'} onClick={toggle}>
        Mesajlar
      </button>
      {createPortal(
        <section id={panelId} className="conversation-room-panel room-chat-popup" aria-label="Oda mesajları" hidden={!open}
          onKeyDown={(event) => { if (event.key === 'Escape') close() }}>
          <div className="side-panel-heading">
            <h2>Mesajlar</h2>
            <button ref={closeRef} type="button" className="ghost-button" onClick={close} aria-label="Mesajları kapat">Kapat</button>
          </div>
          <Chat messages={messages} me={me} onSend={onSend} guestCount={guestCount} onShowGuests={onShowGuests} visible={open} />
        </section>,
        portalContainer,
      )}
    </>
  )
}
