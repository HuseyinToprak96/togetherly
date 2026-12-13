import type { Ref } from 'react'
import type { CSSProperties } from 'react'
import { Avatar } from '../lib/avatars'
import { RoomCardCounts } from './RoomVoiceCount'

export type MinimizedRoomSummary = {
  name: string
  displayName: string
  avatarId?: string | null
  voiceCount: number
  voiceCapacity: number | null
  listenerCount: number
  themeStyle?: CSSProperties
}

export function MinimizedRoomBar({ summary, unreadCount, onRestore, buttonRef }: {
  summary: MinimizedRoomSummary
  unreadCount: number
  onRestore: () => void
  buttonRef?: Ref<HTMLButtonElement>
}) {
  return <aside className="minimized-room-bar" aria-label="Küçültülmüş oda" style={summary.themeStyle}>
    <Avatar avatarId={summary.avatarId} name={summary.displayName} className="minimized-room-avatar" />
    <div className="minimized-room-info">
      <strong>{summary.name}</strong>
      <div className="minimized-room-counts">
        <RoomCardCounts voiceCount={summary.voiceCount} voiceCapacity={summary.voiceCapacity} listenerCount={summary.listenerCount} />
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
