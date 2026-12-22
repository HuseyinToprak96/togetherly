import { useEffect, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode } from 'react'
import type { RoomSummary } from '../lib/api'
import { Avatar } from '../lib/avatars'
import { ROOM_ICONS } from '../lib/roomIcons'
import { RoomLockIcon } from './RoomLockIcon'
import { RoomActivityBadge, RoomCardCounts } from './RoomVoiceCount'

type Props = {
  room: RoomSummary
  canJoin: boolean
  roomAction: string | null
  style?: CSSProperties
  themeIsDark?: boolean
  onJoin: () => void
  onUnlock: () => void
  onRemove: (beforeRemove?: () => Promise<void>) => void
  children?: ReactNode
}

export function PrivateRoomCard({ room, canJoin, roomAction, style, themeIsDark = true, onJoin, onUnlock, onRemove, children }: Props) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (room.cardKind !== 0 || room.cardRoomExpiresAt == null) return
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [room.cardKind, room.cardRoomExpiresAt])
  const remaining = room.cardKind === 0 && room.cardRoomExpiresAt != null
    ? Math.max(0, Math.ceil((room.cardRoomExpiresAt - now) / 1000)) : null
  const owner = room.participants?.find((member) => member.isOwner)
  const other = room.isOneToOne ? room.participants?.find((member) => !member.isOwner) : undefined
  const roomIcon = ROOM_ICONS.find((icon) => icon.id === room.roomIcon)
  const adminBackgroundEnabled = room.adminBackgroundEnabled === true
  const card = (
    <article className={`private-room-card${room.isOneToOne ? ' one-to-one' : ''}`} data-room-theme={room.themeId ?? undefined}
      data-room-theme-tone={room.themeId ? (themeIsDark ? 'dark' : 'light') : undefined} style={style}>
      {adminBackgroundEnabled && <span className="admin-room-card-background" aria-hidden="true" />}
      <button type="button" className="private-room-entry"
        aria-label={room.canEnter === false ? `${room.name}: yalnızca görüntülenebilir` : `${room.name} odasına gir`}
        disabled={!canJoin} onClick={onJoin} />
      {adminBackgroundEnabled && <span className="admin-room-background-mark" role="img"
        aria-label="Asıl Admin bu odaya girdi" title="Asıl Admin bu odaya girdi">Admin girdi</span>}
      <div className="private-room-portrait">
        {owner ? <Avatar avatarId={owner.avatarId} name={owner.displayName} fillFrame /> : (
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
            <path d="M4 10.5 12 4l8 6.5V20H4z" /><path d="M9 20v-6h6v6" />
          </svg>
        )}
      </div>
      <div className="private-room-content">
        {room.isOneToOne ? (
          <>
            <div className="private-room-heading">
              <h3 title={room.name}><span>{room.name}</span>{room.isLocked && <span className="private-room-lock" role="img" aria-label="Kilitli" title="Kilitli"><RoomLockIcon locked /></span>}</h3>
            </div>
            <div className="private-room-pair-names">
              {owner && <span title={`${owner.displayName} · Kurucu · ${owner.isInRoom ? 'Odada' : 'Odada değil'}`}>
                <strong>{owner.displayName}</strong>
                <small className={`private-room-pair-presence${owner.isInRoom ? ' in-room' : ''}`}>
                  {owner.isInRoom ? 'Odada' : 'Odada değil'}
                </small>
              </span>}
              {owner && other && <span aria-hidden="true">·</span>}
              {other && <span title={`${other.displayName} · ${other.isInRoom ? 'Odada' : 'Odada değil'}`}>
                <strong>{other.displayName}</strong>
                <small className={`private-room-pair-presence${other.isInRoom ? ' in-room' : ''}`}>
                  {other.isInRoom ? 'Odada' : 'Odada değil'}
                </small>
              </span>}
            </div>
            <div className="private-room-pair-icons">
              <span className="private-room-pair-icon" role="img" aria-label={roomIcon ? `${roomIcon.label} odası` : 'İkili oda'}>
                {roomIcon?.icon ?? '👥'}
              </span>
              {room.activity && <RoomActivityBadge activity={room.activity} />}
            </div>
            {room.canEnter === false && <small className="private-room-view-only">Yalnızca görüntülenebilir</small>}
            <div className="private-room-pair-counts">
              <RoomCardCounts voiceCount={room.voiceCount} voiceCapacity={room.voiceCapacity} listenerCount={room.listenerCount} cameraCount={room.cameraCount} />
            </div>
          </>
        ) : (
          <>
            <div className="private-room-heading">
              <h3><span>{room.name}</span>{room.isLocked && <span className="private-room-lock" role="img" aria-label="Kilitli" title="Kilitli"><RoomLockIcon locked /></span>}</h3>
              <RoomCardCounts voiceCount={room.voiceCount} voiceCapacity={room.voiceCapacity} listenerCount={room.listenerCount} cameraCount={room.cameraCount} activity={room.activity ? <RoomActivityBadge activity={room.activity} /> : null} />
            </div>
            {owner && <p className="private-room-owner" title={owner.displayName}>{owner.displayName} · Kurucu</p>}
            {remaining !== null && (
              <small className="private-room-card-expiry" role="timer"
                aria-label={`Kalan süre ${Math.floor(remaining / 3600)}:${String(Math.floor(remaining % 3600 / 60)).padStart(2, '0')}:${String(remaining % 60).padStart(2, '0')}`}>
                {Math.floor(remaining / 3600)}:{String(Math.floor(remaining % 3600 / 60)).padStart(2, '0')}:{String(remaining % 60).padStart(2, '0')}
              </small>
            )}
          </>
        )}
        <div className="private-room-body">
          {children}
          {(room.isOwner || room.isOneToOne && room.isLocked && room.canEnter !== false) && <div className="private-room-actions">
            {room.isLocked && (
              <button type="button" className="ghost-button room-toolbar-icon" disabled={roomAction !== null}
                aria-label={`${room.name} odasının kilidini aç`} title="Odanın kilidini aç" onClick={onUnlock}>
                <RoomLockIcon locked />
              </button>
            )}
            {!room.isOneToOne && <button type="button" className="delete-room-button" disabled={roomAction !== null}
              aria-label={`${room.name} odasını sil`} title="Odayı sil" onClick={() => onRemove()}>
              {roomAction === room.id ? '…' : 'Sil'}
            </button>}
          </div>}
        </div>
      </div>
      {room.isOneToOne && (
        <div className="private-room-portrait">
          {other ? <Avatar avatarId={other.avatarId} name={other.displayName} fillFrame /> : (
            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="8" r="4" /><path d="M4 20a8 8 0 0 1 16 0" />
            </svg>
          )}
        </div>
      )}
    </article>
  )
  return room.isOneToOne && room.isOwner
    ? <SwipeableRoomCard name={room.name} disabled={roomAction !== null} onRemove={onRemove}>{card}</SwipeableRoomCard>
    : card
}

function SwipeableRoomCard({ name, disabled, onRemove, children }: {
  name: string
  disabled: boolean
  onRemove: Props['onRemove']
  children: ReactNode
}) {
  const [offset, setOffset] = useState(0)
  const [dragging, setDragging] = useState(false)
  const [removing, setRemoving] = useState(false)
  const pointer = useRef<{ id: number; x: number; y: number; swiping: boolean } | null>(null)
  const suppressClick = useRef(false)

  const start = (event: PointerEvent<HTMLDivElement>) => {
    if (disabled || removing || event.button !== 0 || !(event.target instanceof Element) ||
      event.target.closest('.private-room-actions')) return
    pointer.current = { id: event.pointerId, x: event.clientX, y: event.clientY, swiping: false }
    suppressClick.current = false
  }
  const move = (event: PointerEvent<HTMLDivElement>) => {
    const gesture = pointer.current
    if (!gesture || gesture.id !== event.pointerId) return
    const dx = event.clientX - gesture.x
    const dy = event.clientY - gesture.y
    if (!gesture.swiping) {
      if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) { pointer.current = null; return }
      if (dx >= -10 || Math.abs(dx) <= Math.abs(dy)) return
      gesture.swiping = true
      event.currentTarget.setPointerCapture(event.pointerId)
      setDragging(true)
    }
    setOffset(Math.min(0, dx))
  }
  const finish = (event: PointerEvent<HTMLDivElement>, cancelled = false) => {
    const gesture = pointer.current
    if (!gesture || gesture.id !== event.pointerId) return
    pointer.current = null
    setDragging(false)
    setOffset(0)
    if (!gesture.swiping) return
    suppressClick.current = true
    if (!cancelled && event.clientX - gesture.x <= -80) {
      onRemove(async () => {
        setRemoving(true)
        if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches)
          await new Promise<void>((resolve) => window.setTimeout(resolve, 300))
      })
    }
  }

  return (
    <div className={`private-room-swipe${dragging ? ' dragging' : ''}${removing ? ' removing' : ''}`}
      role="group" tabIndex={0} aria-label={`${name}: silmek için sola kaydır veya Delete tuşuna bas`}
      style={{ transform: removing ? undefined : `translateX(${offset}px)` }}
      onPointerDown={start} onPointerMove={move} onPointerUp={finish} onPointerCancel={(event) => finish(event, true)}
      onKeyDown={(event) => {
        if (event.key === 'Delete' && !disabled && !removing) {
          event.preventDefault()
          onRemove()
        }
      }}
      onClickCapture={(event) => {
        if (suppressClick.current) { event.preventDefault(); event.stopPropagation(); suppressClick.current = false }
      }}>
      {children}
    </div>
  )
}
