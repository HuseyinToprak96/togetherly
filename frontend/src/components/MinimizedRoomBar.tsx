import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type Ref } from 'react'
import { Avatar } from '../lib/avatars'
import { clampMinimizedRoomTop } from '../lib/minimizedRoomPosition'
import { RoomActivityBadge, RoomCardCounts } from './RoomVoiceCount'
import type { GameId } from '../lib/games'

export type MinimizedRoomSummary = {
  name: string
  displayName: string
  avatarId?: string | null
  voiceCount: number
  voiceCapacity: number | null
  listenerCount: number
  activeGame: GameId | null
  canUseYouTube: boolean
  themeStyle?: CSSProperties
}

export function MinimizedRoomBar({ summary, unreadCount, onRestore, buttonRef }: {
  summary: MinimizedRoomSummary
  unreadCount: number
  onRestore: () => void
  buttonRef?: Ref<HTMLButtonElement>
}) {
  const barRef = useRef<HTMLElement>(null)
  const drag = useRef<{ pointerId: number; startY: number; startTop: number } | null>(null)
  const [top, setTop] = useState<number | null>(null)
  const clamp = (value: number) => clampMinimizedRoomTop(value, window.innerHeight, barRef.current?.offsetHeight ?? 0)

  useEffect(() => {
    const handleResize = () => setTop((current) => current === null ? null : clamp(current))
    window.addEventListener('resize', handleResize)
    return () => window.removeEventListener('resize', handleResize)
  }, [])

  const startDrag = (event: PointerEvent<HTMLButtonElement>) => {
    if (!event.isPrimary || event.button !== 0 || !barRef.current) return
    event.currentTarget.setPointerCapture(event.pointerId)
    drag.current = { pointerId: event.pointerId, startY: event.clientY, startTop: barRef.current.getBoundingClientRect().top }
  }
  const moveDrag = (event: PointerEvent<HTMLButtonElement>) => {
    if (drag.current?.pointerId !== event.pointerId) return
    setTop(clamp(drag.current.startTop + event.clientY - drag.current.startY))
  }
  const endDrag = (event: PointerEvent<HTMLButtonElement>) => {
    if (drag.current?.pointerId === event.pointerId) drag.current = null
  }
  const moveByKeyboard = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
    event.preventDefault()
    const currentTop = barRef.current?.getBoundingClientRect().top ?? 0
    setTop(clamp(currentTop + (event.key === 'ArrowUp' ? -20 : 20)))
  }
  return <aside ref={barRef} className="minimized-room-bar" aria-label="Küçültülmüş oda"
    style={{ ...summary.themeStyle, ...(top === null ? {} : { top, bottom: 'auto' }) }}>
    <button type="button" className="minimized-room-drag" aria-label="Oda penceresini yukarı veya aşağı taşı"
      title="Yukarı veya aşağı sürükle" onPointerDown={startDrag} onPointerMove={moveDrag}
      onPointerUp={endDrag} onPointerCancel={endDrag} onLostPointerCapture={endDrag} onKeyDown={moveByKeyboard}>
      <span aria-hidden="true">⋮⋮</span>
    </button>
    <Avatar avatarId={summary.avatarId} name={summary.displayName} className="minimized-room-avatar" />
    <div className="minimized-room-info">
      <strong>{summary.name}</strong>
      <div className="minimized-room-counts">
        <RoomCardCounts voiceCount={summary.voiceCount} voiceCapacity={summary.voiceCapacity} listenerCount={summary.listenerCount}
          activity={summary.activeGame || summary.canUseYouTube ? <>
            {summary.activeGame && <RoomActivityBadge activity={summary.activeGame} />}
            {summary.canUseYouTube && <RoomActivityBadge activity="youtube" />}
          </> : null} />
        <span className="minimized-room-unread" aria-label={`${unreadCount} okunmamış mesaj`} title="Okunmamış mesaj">
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <path d="M21 11.5a8.5 8.5 0 0 1-8.5 8.5 9 9 0 0 1-4-.9L3 21l1.9-5.5a9 9 0 0 1-.9-4A8.5 8.5 0 0 1 12.5 3a8.5 8.5 0 0 1 8.5 8.5Z" />
          </svg>
          {unreadCount}
        </span>
      </div>
    </div>
    <button ref={buttonRef} className="secondary-button" onClick={onRestore}>Odaya dön</button>
  </aside>
}
