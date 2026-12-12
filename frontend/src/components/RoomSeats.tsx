import { useState } from 'react'
import { Avatar } from '../lib/avatars'
import type { Member } from '../lib/types'

type Props = {
  seatCount: number
  members: Member[]
  me?: string
  disabled?: boolean
  currentTime?: number
  onTakeSeat?: (index: number) => Promise<void | undefined>
  onLeaveSeat?: () => Promise<void | undefined>
  onAddSeat?: () => Promise<void | undefined>
  onRemoveSeat?: (index: number) => Promise<void | undefined>
  onSelectMember?: (connectionId: string) => void
  controlsOnly?: boolean
}

export function RoomSeats({ seatCount, members, me, disabled, currentTime, onTakeSeat, onLeaveSeat, onAddSeat, onRemoveSeat, onSelectMember, controlsOnly }: Props) {
  const [busy, setBusy] = useState(false)
  const myMember = members.find((member) => member.connectionId === me)
  const mySeat = myMember?.seatIndex
  const cooldownSeconds = myMember?.seatCooldownUntil != null && currentTime != null
    ? Math.max(0, Math.ceil((myMember.seatCooldownUntil - currentTime) / 1000))
    : 0
  const run = async (action: () => Promise<void | undefined>) => {
    if (busy) return
    setBusy(true)
    try { await action() }
    catch { /* The room hook displays the server's error. */ }
    finally { setBusy(false) }
  }
  if (controlsOnly) {
    const emptySeat = Array.from({ length: seatCount }, (_, index) => index).find((index) => !members.some((member) => member.seatIndex === index))
    return (
      <section className="taboo-voice-control" aria-label="Ses alanı">
        {mySeat != null && onLeaveSeat
          ? <button className="secondary-button" disabled={disabled || busy} onClick={() => void run(onLeaveSeat)}>Ses alanından ayrıl</button>
          : <button className="secondary-button" disabled={disabled || busy || cooldownSeconds > 0 || emptySeat == null || !onTakeSeat}
              onClick={() => { if (emptySeat != null && onTakeSeat) void run(() => onTakeSeat(emptySeat)) }}>
              {cooldownSeconds > 0 ? `${cooldownSeconds} saniye bekle` : emptySeat == null ? 'Ses alanı dolu' : 'Ses alanına katıl'}
            </button>}
      </section>
    )
  }
  return (
    <section className="room-seats" aria-label="Ses koltukları">
      <h2>Ses koltukları <span>{members.filter((member) => member.seatIndex != null).length}/{seatCount}</span>
        {onAddSeat && <button type="button" className="seat-manage-add" aria-label="Koltuk ekle" title="Koltuk ekle" disabled={disabled || busy || seatCount >= 20} onClick={() => void run(onAddSeat)}>＋</button>}
      </h2>
      <div className="room-seat-grid">
        {Array.from({ length: seatCount }, (_, index) => {
          const occupant = members.find((member) => member.seatIndex === index)
          const remainingSeconds = occupant?.expiresAt != null && currentTime != null ? Math.max(0, Math.ceil((occupant.expiresAt - currentTime) / 1000)) : null
          return occupant ? (
            <div className={`room-seat occupied${occupant.mic ? ' mic-enabled' : ''}`} key={index}>
              {onRemoveSeat && <button type="button" className="seat-manage-remove" aria-label={`${index + 1}. koltuğu sil`} title="Koltuk sil" disabled={disabled || busy || seatCount <= 2} onClick={() => { if (window.confirm('Koltuk silinince kişi dinleyiciye iner. Devam edilsin mi?')) void run(() => onRemoveSeat(index)) }}>×</button>}
              <button type="button" className="room-seat-person" onClick={() => onSelectMember?.(occupant.connectionId)} aria-label={`${occupant.displayName} profilini aç`}>
                <span className="room-seat-avatar-wrap">
                  <Avatar avatarId={occupant.avatarId} name={occupant.displayName} className="room-seat-avatar" />
                  <span className={`room-seat-mic-indicator${occupant.mic ? ' enabled' : ''}`} aria-hidden="true">{occupant.mic ? '🎙' : '🔇'}</span>
                </span>
                <strong>{occupant.displayName}{occupant.connectionId === me ? ' (sen)' : ''}</strong>
              </button>
              <small>{occupant.mic ? '🎙️ Mikrofon açık' : 'Mikrofon kapalı'}</small>
              {remainingSeconds !== null && <small className="room-person-expiry">⏱ {Math.floor(remainingSeconds / 60)}:{String(remainingSeconds % 60).padStart(2, '0')}</small>}
              {occupant.connectionId === me && onLeaveSeat && <button type="button" className="ghost-button" disabled={disabled || busy} onClick={() => void run(onLeaveSeat)}>Kalk</button>}
            </div>
          ) : (
            <div className="room-seat" key={index}>
              {onRemoveSeat && <button type="button" className="seat-manage-remove" aria-label={`${index + 1}. koltuğu sil`} title="Koltuk sil" disabled={disabled || busy || seatCount <= 2} onClick={() => void run(() => onRemoveSeat(index))}>×</button>}
              <span className="room-seat-empty" aria-hidden="true">＋</span>
              <small>{index + 1}. koltuk · Boş</small>
              {cooldownSeconds > 0 && <small className="room-person-expiry">{cooldownSeconds} saniye bekle</small>}
              {onTakeSeat && <button type="button" className="secondary-button" disabled={disabled || busy || mySeat != null || cooldownSeconds > 0} onClick={() => void run(() => onTakeSeat(index))}>Otur</button>}
            </div>
          )
        })}
      </div>
    </section>
  )
}
