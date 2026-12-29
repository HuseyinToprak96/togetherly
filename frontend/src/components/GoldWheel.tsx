import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { Avatar } from '../lib/Avatar'
import { TransientError } from './TransientError'
import { displayErrorMessage } from '../lib/errorPresentation'
import { errorMessage } from '../lib/api'
import { goldWheelScheduledRotation, goldWheelSpinDurationMs } from '../lib/goldWheel'
import { goldWheelSoundTick, playGoldWheelReveal, playGoldWheelTick } from './goldWheelSound'
import type { GoldWheelRecentResult, GoldWheelSettings } from '../lib/types'
import './GoldWheel.css'

const colors = [
  { id: 'red', name: 'Kırmızı', color: '#df1742', light: '#ff6274', dark: '#a50c2c' },
  { id: 'orange', name: 'Turuncu', color: '#f17400', light: '#ffb347', dark: '#bc4e00' },
  { id: 'yellow', name: 'Sarı', color: '#e5c000', light: '#fff25c', dark: '#b18b00' },
  { id: 'green', name: 'Yeşil', color: '#00a55b', light: '#54ed98', dark: '#007544' },
  { id: 'blue', name: 'Mavi', color: '#116ee0', light: '#76c0ff', dark: '#064ca7' },
  { id: 'purple', name: 'Mor', color: '#8635cb', light: '#d28cff', dark: '#5f1c99' },
  { id: 'pink', name: 'Pembe', color: '#d92d8b', light: '#ff8ac5', dark: '#9e145d' },
  { id: 'cyan', name: 'Turkuaz', color: '#0096a6', light: '#63e5e8', dark: '#006270' },
] as const

type WheelColor = typeof colors[number]['id']
type Multiplier = 3 | 5 | 6 | 7 | 8 | 9 | 10 | 15
type WheelPhase = 'betting' | 'revealing' | 'spinning' | 'result' | 'finished'
type Leader = { accountId: string; name: string; winnings: number; avatarId?: string | null }
type Winner = { accountId: string; name: string; amount: number }
type Participant = { accountId: string; name: string; amount: number }
type Props = {
  bets: Partial<Record<WheelColor, number>>
  leaderboard: Leader[]
  participants: Participant[]
  enabled: boolean
  phase: WheelPhase
  secondsRemaining: number
  rotation: number
  multipliers: Partial<Record<WheelColor, Multiplier>>
  winners: Winner[]
  recentResults: GoldWheelRecentResult[]
  onBet: (operationId: string, color: WheelColor, amount: number) => Promise<void>
  onLoadLeaderboardAvatars?: () => Promise<{ accountId: string; avatarId: string | null }[]>
  onLoadParticipantAvatars?: () => Promise<{ accountId: string; avatarId: string | null }[]>
  settings?: GoldWheelSettings
  spinSchedule?: { baseRotation: number; targetRotation: number; startAt: number; serverOffset: number }
}

const chips = [1, 5, 10, 50, 100, 1000] as const
const multiplierValues: readonly Multiplier[] = [3, 5, 6, 7, 8, 9, 10, 15]

export function GoldWheel({ bets, leaderboard, participants = [], enabled, phase, secondsRemaining, rotation, multipliers, winners, recentResults, onBet, onLoadLeaderboardAvatars, onLoadParticipantAvatars, settings, spinSchedule }: Props) {
  const gradientId = `gold-wheel-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`
  const [chip, setChip] = useState<number>(1)
  const [showLeaders, setShowLeaders] = useState(false)
  const [showParticipants, setShowParticipants] = useState(false)
  const [participantAvatars, setParticipantAvatars] = useState<Record<string, string | null>>({})
  const [participantError, setParticipantError] = useState(false)
  const [participantRetry, setParticipantRetry] = useState(0)
  const participantLoader = useRef(onLoadParticipantAvatars)
  participantLoader.current = onLoadParticipantAvatars
  const participantIds = participants.map(({ accountId }) => accountId).sort().join(',')
  const [leaderAvatars, setLeaderAvatars] = useState<Record<string, string | null>>({})
  const [leaderError, setLeaderError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [soundEnabled, setSoundEnabled] = useState(true)
  const [soundReady, setSoundReady] = useState(false)
  const [soundError, setSoundError] = useState(false)
  const audioContext = useRef<AudioContext | null>(null)
  const previousMultipliers = useRef<Set<Multiplier>>(new Set(Object.values(multipliers)))
  const pendingOperations = useRef(new Map<string, string>())
  const rotorRef = useRef<SVGGElement>(null)
  const total = Object.values(bets).reduce((sum, amount) => sum + (amount ?? 0), 0)
  const formattedTotal = total.toLocaleString('tr-TR')
  const selectedColors = colors.filter(({ id }) => (bets[id] ?? 0) > 0).length
  const leaders = [...leaderboard].sort((a, b) => b.winnings - a.winnings).slice(0, 10)
  const maximumBet = settings?.maximumBet ?? 1000
  const maximumColors = settings?.maximumColors ?? 4
  const baseRotation = spinSchedule?.baseRotation
  const targetRotation = spinSchedule?.targetRotation
  const spinStart = spinSchedule?.startAt
  const serverOffset = spinSchedule?.serverOffset
  const unlockSound = useCallback((preview = false) => {
    try {
      if (!audioContext.current) audioContext.current = new AudioContext()
      const context = audioContext.current
      const ready = () => {
        if (context.state !== 'running') { setSoundReady(false); setSoundError(true); return }
        setSoundReady(true)
        setSoundError(false)
        if (preview) {
          try { playGoldWheelTick(context, 600) } catch { setSoundError(true) }
        }
      }
      if (context.state !== 'running') void context.resume().then(ready, () => { setSoundReady(false); setSoundError(true) })
      else ready()
    } catch { setSoundError(true) }
  }, [])
  useEffect(() => {
    if (!soundEnabled) return
    const unlock = (event: Event) => {
      if (event.target instanceof Element && event.target.closest('.gold-wheel-sound')) return
      if (!audioContext.current || audioContext.current.state !== 'running') unlockSound()
    }
    document.addEventListener('click', unlock, true)
    document.addEventListener('touchend', unlock, true)
    document.addEventListener('keydown', unlock, true)
    return () => {
      document.removeEventListener('click', unlock, true)
      document.removeEventListener('touchend', unlock, true)
      document.removeEventListener('keydown', unlock, true)
    }
  }, [soundEnabled, unlockSound])
  useEffect(() => () => {
    const context = audioContext.current
    audioContext.current = null
    if (context && context.state !== 'closed') void context.close().catch((exception: unknown) => console.warn('Çark sesi kapatılamadı:', exception))
  }, [])
  useEffect(() => {
    const assigned = new Set(Object.values(multipliers))
    const newlyAssigned = multiplierValues.filter((value) => assigned.has(value) && !previousMultipliers.current.has(value))
    previousMultipliers.current = assigned
    const latest = newlyAssigned.at(-1)
    if (phase !== 'revealing' || latest === undefined || !soundEnabled || !soundReady ||
        audioContext.current?.state !== 'running') return
    try { playGoldWheelReveal(audioContext.current, multiplierValues.indexOf(latest)) } catch { setSoundError(true) }
  }, [multipliers, phase, soundEnabled, soundReady])
  useEffect(() => {
    if (!soundEnabled || !soundReady || phase !== 'spinning' || baseRotation === undefined ||
        targetRotation === undefined || spinStart === undefined || serverOffset === undefined) return
    let frame = 0
    let previousElapsed = Math.max(0, Date.now() + serverOffset - spinStart)
    let previousRotation = goldWheelScheduledRotation(baseRotation, targetRotation, previousElapsed)
    const tick = () => {
      const elapsed = Math.max(0, Date.now() + serverOffset - spinStart)
      const rotation = goldWheelScheduledRotation(baseRotation, targetRotation, elapsed)
      const speed = elapsed > previousElapsed ? (rotation - previousRotation) * 1000 / (elapsed - previousElapsed) : 0
      if (elapsed <= goldWheelSpinDurationMs && goldWheelSoundTick(previousRotation, rotation) &&
          speed > 0 && audioContext.current?.state === 'running') {
        try { playGoldWheelTick(audioContext.current, speed) } catch { setSoundError(true) }
      }
      previousElapsed = elapsed
      previousRotation = rotation
      if (elapsed < goldWheelSpinDurationMs) frame = window.requestAnimationFrame(tick)
    }
    frame = window.requestAnimationFrame(tick)
    return () => window.cancelAnimationFrame(frame)
  }, [soundEnabled, soundReady, phase, baseRotation, targetRotation, spinStart, serverOffset])
  const loadLeaderAvatars = async () => {
    if (!onLoadLeaderboardAvatars) return
    try {
      const avatars = await onLoadLeaderboardAvatars()
      setLeaderAvatars(Object.fromEntries(avatars.map(({ accountId, avatarId }) => [accountId, avatarId])))
      setLeaderError(null)
    } catch {
      setLeaderError('Avatarlar yüklenemedi.')
    }
  }
  useEffect(() => {
    if (!showParticipants || !participantIds || !participantLoader.current) return
    let active = true
    setParticipantError(false)
    void participantLoader.current().then((avatars) => {
      if (active) setParticipantAvatars(Object.fromEntries(avatars.map(({ accountId, avatarId }) => [accountId, avatarId])))
    }, () => { if (active) setParticipantError(true) })
    return () => { active = false }
  }, [showParticipants, participantIds, participantRetry])
  useLayoutEffect(() => {
    const rotor = rotorRef.current
    if (!rotor || baseRotation === undefined || targetRotation === undefined ||
        spinStart === undefined || serverOffset === undefined ||
        window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    let frame = 0
    if (phase === 'spinning') {
      const animate = () => {
        const elapsed = Date.now() + serverOffset - spinStart
        rotor.style.transform = `rotate(${goldWheelScheduledRotation(baseRotation, targetRotation, elapsed)}deg)`
        if (elapsed < goldWheelSpinDurationMs) frame = window.requestAnimationFrame(animate)
      }
      animate()
    } else if (phase === 'result' || phase === 'finished') {
      rotor.style.transform = `rotate(${targetRotation}deg)`
    }
    return () => window.cancelAnimationFrame(frame)
  }, [baseRotation, targetRotation, spinStart, serverOffset, phase])

  const placeBet = async (id: WheelColor) => {
    if (!enabled || phase !== 'betting' || busy || total + chip > maximumBet) return
    if (!(bets[id] ?? 0) && selectedColors >= maximumColors) {
      setError(`En fazla ${maximumColors} renk seçebilirsin.`)
      return
    }
    setBusy(true)
    setError(null)
    const operationKey = `${id}:${chip}`
    const operationId = pendingOperations.current.get(operationKey) ?? crypto.randomUUID()
    pendingOperations.current.set(operationKey, operationId)
    try {
      await onBet(operationId, id, chip)
      pendingOperations.current.delete(operationKey)
    }
    catch (exception) {
      const message = exception instanceof Error ? errorMessage(exception) : 'Altın bırakılamadı.'
      if (message === 'Bakiye yetersiz.') pendingOperations.current.delete(operationKey)
      setError(displayErrorMessage(message))
    }
    finally { setBusy(false) }
  }

  return <section className="gold-wheel" aria-label="Altın Partisi çarkı">
    <header className="gold-wheel-header">
      <div className="gold-wheel-unassigned" aria-label="Dağıtılmayı bekleyen çarpanlar">
        {multiplierValues.map((value) => <span key={value}
          className="gold-wheel-unassigned-value"
          style={{ visibility: Object.values(multipliers).includes(value) ? 'hidden' : 'visible' }}>
          {value}x
        </span>)}
      </div>
      <div className="gold-wheel-recent" aria-label="Son çıkan renkler, en yeni sağda">
        <small>Son renkler</small>
        <div>{recentResults.slice(0, 6).reverse().map(({ color: id, multiplier }, index) => {
          const color = colors.find((item) => item.id === id)
          return color && <span key={index} className="gold-wheel-recent-color"
            style={{ backgroundColor: color.color }} aria-label={`${color.name}${multiplier == null ? ', çarpan bilinmiyor' : `, ${multiplier} kat`}`} role="img">
            {multiplier == null ? '–' : `${multiplier}x`}
          </span>
        })}</div>
      </div>
      <div className="gold-wheel-controls">
        <button type="button" className="gold-wheel-trophy" aria-label="Günlük kazananlar"
          aria-expanded={showLeaders} onClick={() => {
            if (!showLeaders) void loadLeaderAvatars()
            setShowParticipants(false)
            setShowLeaders(!showLeaders)
          }}>🏆</button>
        <button type="button" className="gold-wheel-participants-toggle" aria-label={`Oyuna katılanlar: ${participants.length} kişi`}
          aria-expanded={showParticipants} aria-controls="gold-wheel-participants"
          onClick={() => { setShowLeaders(false); setShowParticipants((open) => !open) }}>
          <span aria-hidden="true">👥</span><span>{participants.length}</span>
        </button>
        <p className="gold-wheel-status" role="status">{phase === 'betting'
          ? `Bahis için ${secondsRemaining} saniye`
          : phase === 'revealing' ? 'Çarpanlar yerleşiyor' : phase === 'spinning' ? 'Çark dönüyor'
            : phase === 'result' ? 'Tur tamamlandı' : 'Yeni tur hazırlanıyor'}</p>
        <div className="gold-wheel-sound-group">
          <button type="button" className="gold-wheel-sound" aria-pressed={soundEnabled && soundReady}
            aria-label={soundEnabled && soundReady ? 'Çark sesini kapat' : 'Çark sesini aç'}
            onClick={() => {
              if (!soundEnabled || !audioContext.current || audioContext.current.state !== 'running') {
                setSoundEnabled(true)
                unlockSound(true)
              } else {
                setSoundEnabled(false)
                setSoundError(false)
              }
            }}>{soundEnabled && soundReady ? '🔊' : '🔇'}</button>
          <div className="gold-wheel-personal-bet" role="status"
            aria-label={`Toplam bahis: ${formattedTotal} altın`}>
            <span aria-hidden="true">🚀</span>
            <span>{formattedTotal} altın</span>
          </div>
        </div>
      </div>
    </header>
    {soundError && <div className="gold-wheel-error-notice"><TransientError message="Çark sesi açılamadı." onDismiss={() => setSoundError(false)}>
      <p className="gold-wheel-error" role="alert">Çark sesi açılamadı.</p>
    </TransientError></div>}
    {showParticipants && <section id="gold-wheel-participants" className="gold-wheel-participants" aria-label="Oyuna katılanlar">
      <div className="gold-wheel-leaders-heading">
        <h3>Oyuna katılanlar</h3>
        <button type="button" aria-label="Katılımcıları kapat" onClick={() => setShowParticipants(false)}>×</button>
      </div>
      {participantError && <p role="alert">Avatarlar yüklenemedi. <button type="button" onClick={() => setParticipantRetry((value) => value + 1)}>Tekrar dene</button></p>}
      {participants.length ? <ol>{[...participants].sort((a, b) => b.amount - a.amount || a.accountId.localeCompare(b.accountId)).map((participant) =>
        <li key={participant.accountId}>
          <Avatar avatarId={participantAvatars[participant.accountId]} name={participant.name} className="gold-wheel-participant-avatar" fillFrame />
          <span className="gold-wheel-participant-name">{participant.name}</span>
          <strong aria-label={`${participant.amount.toLocaleString('tr-TR')} altın`}><span aria-hidden="true">🪙</span> {participant.amount.toLocaleString('tr-TR')}</strong>
        </li>)}</ol> : <p>Bu tur henüz katılımcı yok.</p>}
    </section>}
    {showLeaders && <section className="gold-wheel-leaders" aria-label="Günlük ilk 10 kazanan">
      <div className="gold-wheel-leaders-heading">
        <div>
          <span className="gold-wheel-leaders-kicker">ALTIN PARTİSİ · İLK 10</span>
          <h3>🏆 Günün yıldızları</h3>
        </div>
        <button type="button" aria-label="Sıralamayı kapat" onClick={() => setShowLeaders(false)}>×</button>
      </div>
      <p>İlk 10'a gir, zirvede yerini al! Her gün Türkiye saatiyle 12.00'de sıfırlanır. İlk üçe, çark kazancının %10'u, %5'i ve %3'ü ödül verilir.</p>
      {leaderError && <p role="alert">{leaderError} <button type="button" onClick={() => void loadLeaderAvatars()}>Tekrar dene</button></p>}
      {leaders.length ? <ol>{leaders.map((leader, index) =>
        <li className="gold-wheel-leader-row" key={leader.accountId}>
          {index === 0 && <span className="gold-wheel-leader-crown" aria-hidden="true">👑</span>}
          <span className="gold-wheel-leader-rank" aria-label={`${index + 1}. sıra`}>
            {index < 3 ? ['🥇', '🥈', '🥉'][index] : index + 1}
          </span>
          <Avatar avatarId={leaderAvatars[leader.accountId] ?? leader.avatarId} name={leader.name} className="gold-wheel-leader-avatar" fillFrame />
          <span className="gold-wheel-leader-name">{leader.name}</span>
          <strong>{leader.winnings.toLocaleString('tr-TR')} <small>altın</small></strong>
          {index < 3 && <span className="gold-wheel-leader-bonus">%{[10, 5, 3][index]} ödül</span>}
        </li>)}</ol>
        : <p>Henüz kazanan yok.</p>}
    </section>}
    <svg className="gold-wheel-dial" viewBox="0 0 200 200" aria-label="Sekiz renkli çark ve çarpanlar">
      <defs>
        <linearGradient id={`${gradientId}-gold`} x1="0" x2="1" y1="0" y2="1">
          <stop offset="0" stopColor="#fff3ba" />
          <stop offset=".48" stopColor="#d99d3b" />
          <stop offset="1" stopColor="#8e591b" />
        </linearGradient>
        {colors.map(({ id, color, light, dark }) => <radialGradient key={id} id={`${gradientId}-${id}`} cx=".3" cy=".2" r=".95">
          <stop offset="0" stopColor={light} />
          <stop offset=".55" stopColor={color} />
          <stop offset="1" stopColor={dark} />
        </radialGradient>)}
      </defs>
      <g ref={rotorRef} className="gold-wheel-rotor"
        style={{ transform: `rotate(${rotation}deg)` }}>
      <circle cx="100" cy="100" r="99" fill={`url(#${gradientId}-gold)`} />
      <circle cx="100" cy="100" r="95" fill="#6d451e" />
      {colors.map(({ id, name }, index) => {
        const start = (index * 45 - 90) * Math.PI / 180
        const end = ((index + 1) * 45 - 90) * Math.PI / 180
        const middle = (start + end) / 2
        const blocked = !enabled || phase !== 'betting' || busy || total + chip > maximumBet
        return <g key={id} role="button" tabIndex={blocked ? -1 : 0} aria-disabled={blocked}
          aria-label={`${name}, ${bets[id] ?? 0} altın${multipliers[id] ? `, ${multipliers[id]} kat` : ''}`}
          onClick={() => void placeBet(id)} onKeyDown={(event) => {
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault()
              void placeBet(id)
            }
          }}>
          <path d={`M 100 100 L ${100 + 91 * Math.cos(start)} ${100 + 91 * Math.sin(start)} A 91 91 0 0 1 ${100 + 91 * Math.cos(end)} ${100 + 91 * Math.sin(end)} Z`}
            fill={`url(#${gradientId}-${id})`} stroke="#ffe2a0" strokeWidth="1.1" />
          {(bets[id] ?? 0) > 0 && <text x={100 + 38 * Math.cos(middle)} y={100 + 38 * Math.sin(middle)}
            textAnchor="middle" dominantBaseline="middle">{bets[id]}</text>}
        </g>
      })}
      <circle cx="100" cy="100" r="92.5" fill="none" stroke="#fff0b7" strokeWidth="1.5" pointerEvents="none" />
      {Array.from({ length: 18 }, (_, index) => {
        const angle = index * Math.PI / 9
        return <circle key={index} cx={100 + 96 * Math.cos(angle)} cy={100 + 96 * Math.sin(angle)}
          r="1.15" fill="#fff2c1" pointerEvents="none" />
      })}
      <circle cx="100" cy="100" r="10" fill={`url(#${gradientId}-gold)`} stroke="#fff1ba" strokeWidth="1" pointerEvents="none" />
      <circle cx="100" cy="100" r="5.5" fill="#8d561d" stroke="#f8d77f" strokeWidth=".7" pointerEvents="none" />
      {multiplierValues.map((value) => {
        const colorIndex = colors.findIndex(({ id }) => multipliers[id] === value)
        if (colorIndex < 0) return null
        const angle = (colorIndex * 45 - 67.5) * Math.PI / 180
        const x = 100 + 65 * Math.cos(angle)
        const y = 100 + 65 * Math.sin(angle)
        return <g key={value} className={`gold-wheel-multiplier${phase === 'revealing' ? ' gold-wheel-multiplier-revealing' : ''}`}
          data-multiplier={value} data-assigned={colorIndex >= 0}
          style={{ transform: `translate(${x}px, ${y}px)` }} pointerEvents="none">
          <circle r="10.5" fill={`url(#${gradientId}-gold)`} />
          <circle r="9" fill="#382541" stroke="#fff2c6" strokeWidth=".6" />
          <text textAnchor="middle" dominantBaseline="middle">{value}x</text>
        </g>
      })}
      </g>
      <path d="M 91 0 L 109 0 L 100 15 Z" fill={`url(#${gradientId}-gold)`} stroke="#fff1be" strokeWidth="1" pointerEvents="none" />
    </svg>
    <div className="gold-wheel-chips" aria-label="Altın miktarı">
      {chips.map((amount) => <button key={amount} type="button" data-digits={String(amount).length} aria-pressed={chip === amount}
        onClick={() => setChip(amount)}>{amount}</button>)}
    </div>
    {phase === 'result' && <div className="gold-wheel-results" role="status" aria-label="Tur kazananları">
      <div className="gold-wheel-results-scroll">{winners.length
        ? winners.map((winner) => <span key={winner.accountId}>{winner.name}: {winner.amount} altın</span>)
        : <span>Bu tur kazanan yok.</span>}</div>
    </div>}
    {error && <div className="gold-wheel-error-notice">
      <TransientError message={error} onDismiss={() => setError(null)}>
        <p className="gold-wheel-error" role="alert">{error}</p>
      </TransientError>
    </div>}
  </section>
}
