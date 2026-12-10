import { useState } from 'react'
import { Avatar } from '../lib/avatars'
import type { Member } from '../lib/types'

type Props = {
  seatCount: number
  members: Member[]
  me?: string
  disabled?: boolean
  onTakeSeat?: (index: number) => Promise<void | undefined>
  onLeaveSeat?: () => Promise<void | undefined>
}

export function RoomSeats({ seatCount, members, me, disabled, onTakeSeat, onLeaveSeat }: Props) {
  const [busy, setBusy] = useState(false)
  const mySeat = members.find((member) => member.connectionId === me)?.seatIndex
  const run = async (action: () => Promise<void | undefined>) => {
    if (busy) return
    setBusy(true)
    try { await action() }
    catch { /* The room hook displays the server's error. */ }
    finally { setBusy(false) }
  }
  return (
    <section className="room-seats" aria-label="Ses koltukları">
      <h2>Ses koltukları <span>{members.filter((member) => member.seatIndex != null).length}/{seatCount}</span></h2>
      <div className="room-seat-grid">
        {Array.from({ length: seatCount }, (_, index) => {
          const occupant = members.find((member) => member.seatIndex === index)
          return occupant ? (
            <div className="room-seat occupied" key={index}>
              <Avatar avatarId={occupant.avatarId} name={occupant.displayName} className="room-seat-avatar" />
              <strong>{occupant.displayName}{occupant.connectionId === me ? ' (sen)' : ''}</strong>
              <small>{occupant.mic ? '🎙️ Mikrofon açık' : 'Mikrofon kapalı'}</small>
              {occupant.connectionId === me && onLeaveSeat && <button type="button" className="ghost-button" disabled={disabled || busy} onClick={() => void run(onLeaveSeat)}>Kalk</button>}
            </div>
          ) : (
            <div className="room-seat" key={index}>
              <span className="room-seat-empty" aria-hidden="true">＋</span>
              <small>{index + 1}. koltuk · Boş</small>
              {onTakeSeat && <button type="button" className="secondary-button" disabled={disabled || busy || mySeat != null} onClick={() => void run(() => onTakeSeat(index))}>Otur</button>}
            </div>
          )
        })}
      </div>
    </section>
  )
}
