import type { CSSProperties, ReactNode } from 'react'
import type { RoomSummary } from '../lib/api'
import { Avatar } from '../lib/avatars'
import { RoomLockIcon } from './RoomLockIcon'
import { RoomActivityBadge, RoomCardCounts } from './RoomVoiceCount'

type Props = {
  room: RoomSummary
  canJoin: boolean
  roomAction: string | null
  style?: CSSProperties
  onJoin: () => void
  onUnlock: () => void
  onRemove: () => void
  children?: ReactNode
}

export function PrivateRoomCard({ room, canJoin, roomAction, style, onJoin, onUnlock, onRemove, children }: Props) {
  const owner = room.participants?.find((member) => member.isOwner)
  return (
    <article className="private-room-card" data-room-theme={room.themeId ?? undefined} style={style}>
      <button type="button" className="private-room-entry" aria-label={`${room.name} odasına gir`} disabled={!canJoin} onClick={onJoin} />
      <div className="private-room-portrait">
        {owner ? <Avatar avatarId={owner.avatarId} name={owner.displayName} fillFrame /> : (
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
            <path d="M4 10.5 12 4l8 6.5V20H4z" /><path d="M9 20v-6h6v6" />
          </svg>
        )}
      </div>
      <div className="private-room-content">
        <div className="private-room-heading">
          <h3><span>{room.name}</span>{room.isLocked && <span className="private-room-lock" role="img" aria-label="Kilitli" title="Kilitli"><RoomLockIcon locked /></span>}</h3>
          <RoomCardCounts voiceCount={room.voiceCount} voiceCapacity={room.voiceCapacity} listenerCount={room.listenerCount} activity={room.activity ? <RoomActivityBadge activity={room.activity} /> : null} />
        </div>
        {owner && <p className="private-room-owner" title={owner.displayName}>{owner.displayName} · Kurucu</p>}
        <div className="private-room-body">
          {children}
          {room.isOwner && <div className="private-room-actions">
            {room.isLocked && (
              <button type="button" className="ghost-button room-toolbar-icon" disabled={roomAction !== null}
                aria-label={`${room.name} odasının kilidini aç`} title="Odanın kilidini aç" onClick={onUnlock}>
                <RoomLockIcon locked />
              </button>
            )}
            <button type="button" className="delete-room-button" disabled={roomAction !== null}
              aria-label={`${room.name} odasını sil`} title="Odayı sil" onClick={onRemove}>
              {roomAction === room.id ? '…' : 'Sil'}
            </button>
          </div>}
        </div>
      </div>
    </article>
  )
}
