import { useRef } from 'react'
import type { RoomLikeEffect } from '../lib/types'

export function RoomLikeButton({
  targetConnectionId, likeCount, disabled, liked = false, onLike,
}: {
  targetConnectionId: string
  likeCount: number
  disabled: boolean
  liked?: boolean
  onLike: (connectionId: string) => void
}) {
  const previousTap = useRef(0)
  return (
    <button
      type="button"
      className="room-like-button"
      aria-label={liked ? `${likeCount} beğeni. Bu kişiyi zaten beğendin.` : `${likeCount} beğeni. Yeni beğeni göndermek için kalbe iki kez tıkla`}
      title={liked ? 'Bu kişiyi zaten beğendin.' : 'Beğeni göndermek için iki kez tıkla'}
      disabled={disabled}
      onClick={(event) => {
        event.stopPropagation()
        const now = Date.now()
        if (now - previousTap.current < 400) {
          previousTap.current = 0
          onLike(targetConnectionId)
        } else {
          previousTap.current = now
        }
      }}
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
    <span key={effect.id} className="room-like-effect" aria-hidden="true">♥</span>
  ))
}

export function RoomLikeCount({ count }: { count: number }) {
  return <span className="room-like-count" aria-label={`${count} beğeni`}>{count}</span>
}
