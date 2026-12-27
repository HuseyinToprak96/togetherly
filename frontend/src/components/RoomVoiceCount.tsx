import type { ReactNode } from 'react'
import { GAMES } from '../lib/games'
import { GameIcon } from './GameIcon'
import { Icon } from './Icons'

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
    <Icon name="microphone" />
    {capacity == null ? count : `${count}/${capacity}`}
  </span>
}

export function RoomCardCounts({ voiceCount, voiceCapacity, listenerCount, cameraCount = 0, afterListeners, activity }: {
  voiceCount: number
  voiceCapacity?: number | null
  listenerCount: number
  cameraCount?: number
  afterListeners?: ReactNode
  activity?: ReactNode
}) {
  const counts = <>
    <RoomVoiceCount count={voiceCount} capacity={voiceCapacity} />
    <span title="Dinleyici" aria-label={`${listenerCount} dinleyici`}>
      <Icon name="headphones" />
      {listenerCount}
    </span>
    {afterListeners}
    {cameraCount > 0 && <span title="Kamera açık" aria-label={`${cameraCount} kamera açık`}>
      <Icon name="camera" />
      {cameraCount}
    </span>}
  </>

  if (!activity) return <div className="room-card-counts">{counts}</div>

  return <div className="room-card-counts-stack">
    <div className="room-card-counts">{counts}</div>
    <div className="room-card-activity-row">{activity}</div>
  </div>
}
