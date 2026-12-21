import { useEffect, useRef, useState, type PointerEvent } from 'react'
import { Avatar } from '../lib/avatars'
import type { Member } from '../lib/types'
import { GameInfo } from './GameInfo'
import './DrawGuessTable.css'

export type DrawGuessView = {
  round: number
  phase: 'drawing' | 'guessing' | 'finished'
  players: { accountId: string; score: number }[]
  currentArtist: string
  currentTeam: number
  teamScores: [number, number]
  prompt?: string | null
  strokes: { points: { x: number; y: number }[]; color: string; width: number }[]
  guessedBy: string[]
  remainingSeconds?: number
}

type Props = {
  game: DrawGuessView
  members: Member[]
  myAccountId?: string | null
  connected: boolean
  onStroke: (stroke: DrawGuessView['strokes'][number]) => void
  onClear: () => void
  onGuess: (answer: string) => void
}

const palette = ['#22242b', '#e34b48', '#3e79d7', '#25a477', '#edb846', '#9c62cf', '#f08c42', '#f4f0e5']

export function DrawGuessTable({ game, members, myAccountId, connected, onStroke, onClear, onGuess }: Props) {
  const [color, setColor] = useState(palette[0])
  const [draftStroke, setDraftStroke] = useState<DrawGuessView['strokes'][number] | null>(null)
  const [remainingSeconds, setRemainingSeconds] = useState(game.remainingSeconds ?? 60)
  const drawing = useRef(false)
  const myIndex = game.players.findIndex((player) => player.accountId === myAccountId)
  const twoPlayer = game.players.length === 2
  const artist = game.currentArtist === myAccountId
  const teammate = myIndex >= 0 && myIndex % 2 === game.currentTeam
  const nameFor = (id: string) => members.find((member) => member.accountId === id)?.displayName ?? 'Oyuncu'
  useEffect(() => {
    const deadline = Date.now() + (game.remainingSeconds ?? 60) * 1000
    const updateRemaining = () => setRemainingSeconds(Math.max(0, Math.ceil((deadline - Date.now()) / 1000)))
    updateRemaining()
    const timer = window.setInterval(updateRemaining, 250)
    return () => window.clearInterval(timer)
  }, [game.round, game.remainingSeconds, game.phase])
  const pointFor = (event: PointerEvent<SVGSVGElement>) => {
    const bounds = event.currentTarget.getBoundingClientRect()
    return { x: Math.max(0, Math.min(100, (event.clientX - bounds.left) / bounds.width * 100)),
      y: Math.max(0, Math.min(100, (event.clientY - bounds.top) / bounds.height * 100)) }
  }
  const startStroke = (event: PointerEvent<SVGSVGElement>) => {
    if (!artist || !connected || game.phase !== 'drawing') return
    drawing.current = true
    event.currentTarget.setPointerCapture(event.pointerId)
    setDraftStroke({ points: [pointFor(event)], color, width: 3 })
  }
  const continueStroke = (event: PointerEvent<SVGSVGElement>) => {
    if (!drawing.current) return
    const point = pointFor(event)
    setDraftStroke((stroke) => stroke ? { ...stroke, points: [...stroke.points, point] } : stroke)
  }
  const finishStroke = () => {
    if (!drawing.current) return
    drawing.current = false
    setDraftStroke((stroke) => {
      if (stroke) onStroke(stroke)
      return null
    })
  }
  return <section className="drawguess-game" aria-label="Takım çiz ve tahmin et">
    <header className="drawguess-header">
      <div><p className="drawguess-eyebrow">{twoPlayer ? '2 OYUNCU · İKİLİ ÇİZİM' : '4 OYUNCU · TAKIMLI ÇİZİM'}</p><h2>Çiz &amp; Tahmin Et</h2>
        <span>{game.phase === 'drawing' ? `${nameFor(game.currentArtist)} çiziyor` : 'Tahmin zamanı'} · El {game.round}</span></div>
      <div className="drawguess-scores"><div><small>TAKIM 1</small><strong>{game.teamScores[0]}</strong></div><b>:</b><div><small>TAKIM 2</small><strong>{game.teamScores[1]}</strong></div></div>
      <GameInfo game="drawguess" />
    </header>
    <div className="drawguess-players">
      {game.players.map((player, index) => {
        const member = members.find((item) => item.accountId === player.accountId)
        const position = (index - Math.max(myIndex, 0) + 4) % 4
        return <div key={player.accountId} className={`drawguess-player seat-${position}${player.accountId === game.currentArtist ? ' artist' : ''}`}>
          {member ? <Avatar avatarId={member.avatarId} name={member.displayName} className="drawguess-avatar" /> : <span className="drawguess-avatar">?</span>}
          <div><strong>{nameFor(player.accountId)}{player.accountId === myAccountId ? ' (sen)' : ''}</strong>
            <span>Takım {index % 2 + 1} · {player.score} puan</span></div>
        </div>
      })}
    </div>
    <div className="drawguess-workspace">
      <div className="drawguess-canvas" aria-label="Çizim alanı">
        <svg viewBox="0 0 640 360" role="img" aria-label={artist ? `Çizim tuvali. Kelimen: ${game.prompt ?? 'yükleniyor'}` : 'Takım arkadaşının çizimi'}
          onPointerDown={startStroke} onPointerMove={continueStroke} onPointerUp={finishStroke} onPointerCancel={finishStroke}>
          <rect width="640" height="360" rx="14" fill="#fffdf8" />
          <defs><pattern id="draw-grid" width="24" height="24" patternUnits="userSpaceOnUse"><circle cx="2" cy="2" r="1" fill="#e9e5db" /></pattern></defs>
          <rect width="640" height="360" fill="url(#draw-grid)" />
          {game.strokes.map((stroke, index) => <polyline key={index} points={stroke.points.map((point) => `${point.x * 6.4},${point.y * 3.6}`).join(' ')}
            fill="none" stroke={stroke.color} strokeWidth={stroke.width} strokeLinecap="round" strokeLinejoin="round" />)}
          {draftStroke && <polyline points={draftStroke.points.map((point) => `${point.x * 6.4},${point.y * 3.6}`).join(' ')}
            fill="none" stroke={draftStroke.color} strokeWidth={draftStroke.width} strokeLinecap="round" strokeLinejoin="round" />}
        </svg>
        {artist && <div className="drawguess-word"><small>ÇİZMEN GEREKEN</small><strong>{game.prompt ?? 'Gizli kelime'}</strong></div>}
        {!artist && <div className="drawguess-mask">{twoPlayer ? 'Rakibinin çizimini izle ve kelimeyi tahmin et' : 'Takım arkadaşının çizimini izle ve kelimeyi tahmin et'}</div>}
      </div>
      <aside className="drawguess-side">
        <div className="drawguess-turn"><span>TAHMİN EDENLER</span>
          {game.guessedBy.map((id) => <strong key={id}>✓ {nameFor(id)}</strong>)}
            {!game.guessedBy.length && <small>{twoPlayer ? `Tahmin puanı: ${remainingSeconds} saniye kaldı` : 'İlk doğru tahmin puanı kapar.'}</small>}
        </div>
      </aside>
    </div>
    {artist ? <div className="drawguess-tools" aria-label="Çizim araçları">
      <div className="drawguess-colors">{palette.map((option) => <button key={option} type="button" className={`drawguess-color${option === color ? ' selected' : ''}`}
        aria-label={`Renk ${option}`} aria-pressed={option === color} style={{ backgroundColor: option }} onClick={() => setColor(option)} />)}</div>
      <button type="button" className="secondary-button" disabled={!connected} onClick={onClear}>Temizle</button>
      <span className="drawguess-hint">Kalem · orta · silgi</span>
    </div> : null}
    {(teammate || twoPlayer) && !artist && <form className="drawguess-input" onSubmit={(event) => {
      event.preventDefault()
      const input = event.currentTarget.elements.namedItem('guess')
      if (input instanceof HTMLInputElement && input.value.trim()) { onGuess(input.value.trim()); input.value = '' }
    }}>
      <input name="guess" aria-label="Tahminin" placeholder="Ne çizildiğini tahmin et…" autoComplete="off" disabled={!connected || game.guessedBy.includes(myAccountId ?? '')} />
      <button type="submit" className="primary-button" disabled={!connected || game.guessedBy.includes(myAccountId ?? '')}>Tahmin et</button>
    </form>}
  </section>
}
