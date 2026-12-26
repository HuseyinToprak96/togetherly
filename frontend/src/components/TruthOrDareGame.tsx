import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import type { Member, TruthOrDareBottleView } from '../lib/types'
import { Avatar } from '../lib/Avatar'
import './TruthOrDareGame.css'

type Props = {
  open: boolean
  participants: Member[]
  bottle: TruthOrDareBottleView | null
  connected: boolean
  onSpin: () => Promise<void>
  onClose: () => void
}

export function TruthOrDareGame({ open, participants, bottle, connected, onSpin, onClose }: Props) {
  const orderedParticipants = useMemo(() => [...participants].sort((left, right) =>
    left.connectionId < right.connectionId ? -1 : left.connectionId > right.connectionId ? 1 : 0),
  [participants])
  const [rotation, setRotation] = useState(0)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [spinning, setSpinning] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const lastSpinId = useRef<number | null>(null)
  const bottleElement = useRef<HTMLDivElement>(null)
  const animation = useRef<Animation | null>(null)
  const selectedMember = orderedParticipants.find((member) => member.connectionId === selectedId)

  useEffect(() => {
    if (!bottle || orderedParticipants.length < 2) return
    const targetIndex = orderedParticipants.findIndex((member) => member.connectionId === bottle.targetConnectionId)
    if (targetIndex < 0 || bottle.spinId === lastSpinId.current) return

    const destination = targetIndex * 360 / orderedParticipants.length
    lastSpinId.current = bottle.spinId
    setSelectedId(null)
    setSpinning(true)
    setError(null)
    const node = bottleElement.current
    const matrix = node ? new DOMMatrixReadOnly(window.getComputedStyle(node).transform) : null
    const startRotation = matrix ? Math.atan2(matrix.b, matrix.a) * 180 / Math.PI : rotation
    animation.current?.cancel()
    const currentPosition = ((startRotation % 360) + 360) % 360
    const offset = ((destination - currentPosition + 360) % 360)
    const finalRotation = startRotation + 360 * 6 + offset
    if (!node) {
      setRotation(destination)
      setSpinning(false)
      setSelectedId(bottle.targetConnectionId)
      return
    }
    const duration = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 1400 : 4300
    animation.current = node.animate([
      { transform: `translate(-50%, -50%) rotate(${startRotation}deg)` },
      { transform: `translate(-50%, -50%) rotate(${finalRotation}deg)` },
    ], { duration, easing: 'cubic-bezier(.12, .73, .1, 1)', fill: 'forwards' })
    animation.current.onfinish = () => {
      setRotation(finalRotation)
      setSpinning(false)
      setSelectedId(bottle.targetConnectionId)
      animation.current = null
    }
  }, [bottle, orderedParticipants, rotation])

  useEffect(() => {
    if (!open) return
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', closeOnEscape)
    return () => window.removeEventListener('keydown', closeOnEscape)
  }, [onClose, open])

  useEffect(() => () => animation.current?.cancel(), [])

  if (!open) return null

  const spin = async () => {
    if (busy || spinning || !connected || orderedParticipants.length < 2) return
    setBusy(true)
    setError(null)
    try { await onSpin() }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Şişe çevrilemedi.') }
    finally { setBusy(false) }
  }

  return <div className="truth-dare-backdrop" onClick={onClose}>
    <section className="truth-dare-game" role="dialog" aria-modal="true"
      aria-labelledby="truth-dare-title" onClick={(event) => event.stopPropagation()}>
      <header className="truth-dare-header">
        <div>
          <p>ODA OYUNU</p>
          <h2 id="truth-dare-title">Doğruluk Cesaretlik</h2>
        </div>
        <button type="button" className="truth-dare-close" onClick={onClose}
          aria-label="Oyunu kapat" title="Kapat">×</button>
      </header>

      <p className="truth-dare-instruction">Şişeyi çevir, kime geldiğini görün. Doğruluk mu, cesaret mi?</p>

      {orderedParticipants.length < 2 ? (
        <p className="truth-dare-empty" role="status">Oynamak için odanın sesinde en az iki kişi olmalı.</p>
      ) : (
        <div className="truth-dare-arena" aria-label={`${orderedParticipants.length} kişi şişenin çevresinde`}
          style={{ '--truth-player-count': orderedParticipants.length } as CSSProperties}>
          <div className="truth-dare-ring" aria-hidden="true" />
          {orderedParticipants.map((member, index) => {
            const radians = -Math.PI / 2 + index * 2 * Math.PI / orderedParticipants.length
            const left = 50 + Math.cos(radians) * 41
            const top = 50 + Math.sin(radians) * 41
            const isSelected = selectedId === member.connectionId
            return <div className={`truth-dare-player${isSelected ? ' is-selected' : ''}`}
              key={member.connectionId} style={{ left: `${left}%`, top: `${top}%` }}>
              <Avatar avatarId={member.avatarId} name={member.displayName} className="truth-dare-avatar" />
              <strong>{member.displayName}</strong>
            </div>
          })}
          <div ref={bottleElement} className="truth-dare-bottle" aria-hidden="true"
            style={{ transform: `translate(-50%, -50%) rotate(${rotation}deg)` }}>
            <span className="truth-dare-bottle-neck" />
            <span className="truth-dare-bottle-body" />
          </div>
        </div>
      )}

      {selectedMember && !spinning && <p className="truth-dare-result" role="status">
        Şişe <strong>{selectedMember.displayName}</strong>'i seçti. Doğruluk mu, cesaret mi?
      </p>}
      {error && <p className="truth-dare-error" role="alert">{error}</p>}
      <button type="button" className="truth-dare-spin" disabled={!connected || busy || spinning || orderedParticipants.length < 2}
        onClick={() => void spin()}>
        {busy || spinning ? 'Şişe dönüyor…' : 'Şişeyi çevir'}
      </button>
    </section>
  </div>
}
