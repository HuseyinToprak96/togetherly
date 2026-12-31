import { useState } from 'react'
import { Avatar } from '../lib/Avatar'
import type { Member, RoomGiftEffect } from '../lib/types'
import { MediaElement, RoomGiftEffects } from './CallPanel'
import { Icon } from './Icons'
import { ReportedOverlay } from './ReportedOverlay'
import { PairCameraExpand } from './PairCameraExpand'

type Props = {
  members: Member[]
  seats: Record<string, number>
  me: string
  seatCount: number
  currentTime: number
  disabled: boolean
  founderCannotLeave?: boolean
  onSelectSeat: (index: number | null) => Promise<void | undefined>
  onAddSeat?: () => Promise<void | undefined>
  onRemoveSeat?: (index: number) => Promise<void | undefined>
  onSelectMember: (connectionId: string) => void
  videoStreams?: Record<string, MediaStream>
  localStream?: MediaStream | null
  speakingMembers?: string[]
  hideVoiceTimers?: boolean
  roomGiftEffects?: RoomGiftEffect[]
  reportedAccountIds?: ReadonlySet<string>
  locallyMutedAccountIds?: ReadonlySet<string>
  isOneToOne?: boolean
}

export function CinemaSeats({ members, seats, me, seatCount, currentTime, disabled, founderCannotLeave = false, onSelectSeat, onAddSeat, onRemoveSeat, onSelectMember, videoStreams, localStream, speakingMembers = [], hideVoiceTimers, roomGiftEffects = [], reportedAccountIds, locallyMutedAccountIds, isOneToOne = false }: Props) {
  const [busy, setBusy] = useState(false)
  const run = async (action: () => Promise<void | undefined>) => {
    if (busy) return
    setBusy(true)
    try { await action() }
    catch { /* The room hook displays the server's error. */ }
    finally { setBusy(false) }
  }
  const occupied = members.filter((member) => seats[member.connectionId] != null)
  return (
    <section className="cinema-seats" aria-label="Sinema koltukları">
      <div className="cinema-seats-heading">
        <h2>Sinema koltukları <span>{occupied.length}/{seatCount}</span></h2>
        <div className="cinema-seats-actions">
          {seats[me] != null && founderCannotLeave
            ? <small className="cinema-seat-founder-note">Kurucu boş koltuğa geçebilir, kalkamaz.</small>
            : seats[me] != null && <button type="button" className="ghost-button" disabled={disabled || busy} onClick={() => void run(() => onSelectSeat(null))}>Koltuktan kalk</button>}
          {onAddSeat && <button type="button" className="seat-manage-add" aria-label="Sinema koltuğu ekle" title="Sinema koltuğu ekle"
            disabled={disabled || busy || seatCount >= 20} onClick={() => void run(onAddSeat)}>＋</button>}
        </div>
      </div>
      <div className="cinema-seat-grid">
        {Array.from({ length: seatCount }, (_, index) => {
          const label = `${String.fromCharCode(65 + Math.floor(index / 5))}${index % 5 + 1}`
          const occupant = occupied.find((member) => seats[member.connectionId] === index)
          const remainingSeconds = !hideVoiceTimers && occupant?.expiresAt != null
            ? Math.max(0, Math.ceil((occupant.expiresAt - currentTime) / 1000))
            : null
          const videoStream = occupant?.cam ? (occupant.connectionId === me ? localStream : videoStreams?.[occupant.connectionId]) : null
          const isMirrored = occupant?.connectionId === me && videoStream?.getVideoTracks()[0]?.getSettings().facingMode !== 'environment'
          return (
            <div className={`cinema-seat-item${onRemoveSeat ? ' managed' : ''}`} key={index}>
              <button type="button" className={`cinema-seat${occupant ? ' occupied' : ''}${occupant?.connectionId === me ? ' mine' : ''}${occupant && speakingMembers.includes(occupant.connectionId) ? ' speaking' : ''}`}
                disabled={disabled || busy} title={occupant ? `${label}: ${occupant.displayName}` : `${label} koltuğa otur`}
                aria-label={occupant ? `${label}: ${occupant.displayName}, profili aç` : `${label} koltuğa otur`}
                onClick={() => occupant ? onSelectMember(occupant.connectionId) : void run(() => onSelectSeat(index))}>
                {occupant ? (
                  videoStream?.getVideoTracks().length
                    ? <span className={`cinema-seat-avatar cinema-seat-video${isMirrored ? ' self' : ''}`}><MediaElement stream={videoStream} kind="video" muted /></span>
                    : <Avatar avatarId={occupant.avatarId} name={occupant.displayName} className="cinema-seat-avatar" fillFrame />
                ) : <span aria-hidden="true">＋</span>}
                <ReportedOverlay reported={Boolean(occupant?.accountId && reportedAccountIds?.has(occupant.accountId))} muted={Boolean(occupant?.accountId && locallyMutedAccountIds?.has(occupant.accountId))} />
                {remainingSeconds !== null && <small className="cinema-seat-expiry" aria-label={`Koltuk süresi ${remainingSeconds} saniye`}>
                  ⏱ {Math.floor(remainingSeconds / 60)}:{String(remainingSeconds % 60).padStart(2, '0')}
                </small>}
                <small className="cinema-seat-name"><span>{occupant ? `${label} · ${occupant.displayName}` : label}</span>
                  {occupant && <span className={`cinema-seat-mic${occupant.mic ? ' is-open' : ''}`} role="img" aria-label={occupant.mic ? 'Mikrofon açık' : 'Mikrofon kapalı'}>
                    <Icon name={occupant.mic ? 'microphone' : 'microphone-off'} />
                  </span>}
                </small>
                {occupant && <RoomGiftEffects effects={roomGiftEffects} targetConnectionId={occupant.connectionId} />}
              </button>
              {isOneToOne && occupant && videoStream?.getVideoTracks().some((track) => track.readyState !== 'ended') && (
                <PairCameraExpand stream={videoStream} name={occupant.displayName} mirror={Boolean(isMirrored)}
                  video={<MediaElement stream={videoStream} kind="video" muted />} />
              )}
              {onRemoveSeat && !occupant?.isRoomOwner && (
                <button type="button" className="seat-manage-remove" aria-label={`${label} sinema koltuğunu kapat`} title="Sinema koltuğunu kapat"
                  disabled={disabled || busy || seatCount <= 1}
                  onClick={() => {
                    if (occupant && !window.confirm('Sinema koltuğu kapatılınca kişi dinleyiciye iner. Devam edilsin mi?')) return
                    void run(() => onRemoveSeat(index))
                  }}>×</button>
              )}
            </div>
          )
        })}
      </div>
    </section>
  )
}
