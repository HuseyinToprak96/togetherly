import type { ReactNode } from 'react'
import { GAMES } from '../lib/games'
import { GameIcon } from './GameIcon'

export function RoomActivityBadge({ activity }: { activity?: string | null }) {
  const game = GAMES.find((item) => item.id === activity)
  const label = activity === 'youtube' ? 'YouTube etkinliği' : game ? `${game.name} etkinliği` : null
  if (!label) return null
  return <span className="private-room-activity" role="img" aria-label={label}>
    <span aria-hidden="true">{game ? <GameIcon id={game.id} /> : '▶'}</span>
  </span>
}

export function RoomVoiceCount({ count, capacity }: { count: number; capacity?: number | null }) {
  const label = capacity == null ? `${count} seste` : `${count}/${capacity} seste`
  return <span className="room-voice-count" title="Seste" aria-label={label}>
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <rect x="9" y="2" width="6" height="12" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v4M8 22h8" />
    </svg>
    {capacity == null ? count : `${count}/${capacity}`}
  </span>
}

export function RoomCardCounts({ voiceCount, voiceCapacity, listenerCount, cameraCount = 0, activity }: {
  voiceCount: number
  voiceCapacity?: number | null
  listenerCount: number
  cameraCount?: number
  activity?: ReactNode
}) {
  const counts = <>
    <RoomVoiceCount count={voiceCount} capacity={voiceCapacity} />
    <span title="Dinleyici" aria-label={`${listenerCount} dinleyici`}>
      <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <path d="M4 14v-2a8 8 0 0 1 16 0v2" /><rect x="3" y="13" width="4" height="7" rx="2" /><rect x="17" y="13" width="4" height="7" rx="2" />
      </svg>
      {listenerCount}
    </span>
    {cameraCount > 0 && <span title="Kamera açık" aria-label={`${cameraCount} kamera açık`}>
      <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <rect x="3" y="6" width="12" height="12" rx="2" /><path d="m15 10 6-3v10l-6-3z" />
      </svg>
      {cameraCount}
    </span>}
  </>

  if (!activity) return <div className="room-card-counts">{counts}</div>

  return <div className="room-card-counts-stack">
    <div className="room-card-counts">{counts}</div>
    <div className="room-card-activity-row">{activity}</div>
  </div>
}
