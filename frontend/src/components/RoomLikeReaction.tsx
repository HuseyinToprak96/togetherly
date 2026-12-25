import type { RoomLikeEffect } from '../lib/types'

export function RoomLikeButton({
  targetConnectionId, likeCount, disabled, liked = false, unavailableReason, onLike,
}: {
  targetConnectionId: string
  likeCount: number
  disabled: boolean
  liked?: boolean
  unavailableReason?: string
  onLike: (connectionId: string) => void
}) {
  return (
    <button
      type="button"
      className={`room-like-button${liked ? ' liked' : ''}`}
      aria-label={unavailableReason ? `${likeCount} beğeni. ${unavailableReason}` : liked ? `${likeCount} beğeni. Beğendin` : `${likeCount} beğeni. Kalbe tıklayarak beğen`}
      title={unavailableReason ?? (liked ? 'Beğendin' : 'Beğen')}
      disabled={disabled || liked}
      onClick={(event) => { event.stopPropagation(); onLike(targetConnectionId) }}
    >
      <svg aria-hidden="true" viewBox="0 0 24 24">
        <path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8l1.1 1.1L12 21l7.8-7.5 1.1-1.1a5.5 5.5 0 0 0-.1-7.8Z" />
      </svg>
    </button>
  )
}

export function RoomLikeEffects({ effects, targetConnectionId }: {
  effects: RoomLikeEffect[]
  targetConnectionId: string
}) {
  return effects.filter((effect) => effect.targetConnectionId === targetConnectionId).map((effect) => (
    <span key={effect.id} className="room-like-effect" aria-hidden="true">
      <svg viewBox="0 0 24 24"><path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8l1.1 1.1L12 21l7.8-7.5 1.1-1.1a5.5 5.5 0 0 0-.1-7.8Z" /></svg>
    </span>
  ))
}

export function RoomLikeCount({ count }: { count: number }) {
  return <span className="room-like-count" aria-label={`${count.toLocaleString('tr-TR')} beğeni`}>{count.toLocaleString('tr-TR')}</span>
}
