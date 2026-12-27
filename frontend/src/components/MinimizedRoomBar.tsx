import type { CSSProperties, Ref } from 'react'
import { Avatar } from '../lib/Avatar'
import { useMinimizedBarPosition } from '../lib/useMinimizedBarPosition'
import { RoomActivityBadge, RoomCardCounts } from './RoomVoiceCount'
import type { GameId } from '../lib/games'

export type MinimizedRoomSummary = {
  name: string
  displayName: string
  avatarId?: string | null
  voiceCount: number
  voiceCapacity: number | null
  listenerCount: number
  cameraCount?: number
  activeGame: GameId | null
  canUseYouTube: boolean
  themeStyle?: CSSProperties
  themeTone?: 'dark' | 'light'
}

export function MinimizedRoomBar({ summary, unreadCount, onRestore, buttonRef }: {
  summary: MinimizedRoomSummary
  unreadCount: number
  onRestore: () => void
  buttonRef?: Ref<HTMLButtonElement>
}) {
  const { barRef, style, dragHandlers } = useMinimizedBarPosition()
  return <aside ref={barRef} className="minimized-room-bar" aria-label="Küçültülmüş oda"
    data-room-theme-tone={summary.themeTone}
    style={{ ...summary.themeStyle, ...style }}>
    <button type="button" className="minimized-room-drag" aria-label="Oda penceresini yukarı veya aşağı taşı"
      title="Yukarı veya aşağı sürükle" {...dragHandlers}>
      <span aria-hidden="true">⋮⋮</span>
    </button>
    <Avatar avatarId={summary.avatarId} name={summary.displayName} className="minimized-room-avatar" />
    <div className="minimized-room-info">
      <div className="minimized-room-heading">
        <strong>{summary.name}</strong>
      </div>
      <div className="minimized-room-counts">
        <RoomCardCounts voiceCount={summary.voiceCount} voiceCapacity={summary.voiceCapacity} listenerCount={summary.listenerCount} cameraCount={summary.cameraCount}
          afterListeners={<span className="minimized-room-unread" aria-label={`${unreadCount} okunmamış mesaj`} title="Okunmamış mesaj">
            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <path d="M21 11.5a8.5 8.5 0 0 1-8.5 8.5 9 9 0 0 1-4-.9L3 21l1.9-5.5a9 9 0 0 1-.9-4A8.5 8.5 0 0 1 12.5 3a8.5 8.5 0 0 1 8.5 8.5Z" />
            </svg>
            {unreadCount}
          </span>}
          activity={summary.activeGame || summary.canUseYouTube ? <>
            {summary.activeGame && <RoomActivityBadge activity={summary.activeGame} />}
            {summary.canUseYouTube && <RoomActivityBadge activity="youtube" />}
          </> : null} />
      </div>
    </div>
    <button ref={buttonRef} className="secondary-button" onClick={onRestore}>Odaya dön</button>
  </aside>
}
