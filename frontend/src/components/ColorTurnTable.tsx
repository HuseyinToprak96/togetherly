import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { errorMessage } from '../lib/api'
import type { ColorTurnCard, ColorTurnColor, ColorTurnMove, ColorTurnView, Member } from '../lib/types'
import { TransientError } from './TransientError'
import { PhaserColorTurnArena } from './PhaserColorTurnArena'
import { playColorTurnSound } from './colorTurnSound'
import './ColorTurnTable.css'

const colors = { red: 'Kırmızı', yellow: 'Sarı', green: 'Yeşil', blue: 'Mavi' } as const
const colorKeys = ['red', 'yellow', 'green', 'blue'] as const
const kinds = {
  skip: ['⊘', 'Sıra atla'], reverse: ['⇄', 'Yön değiştir'], 'draw-two': ['+2', 'İki kart çektir'],
  wild: ['✦', 'Renk seç'], 'wild-four': ['+4', 'Dört kart çektir ve renk seç'],
} as const
const specialEffects = {
  skip: 'SIRA ATLAR', reverse: 'YÖN DEĞİŞİR', 'draw-two': '+2 KART', wild: 'RENK SEÇ', 'wild-four': '+4 · RENK SEÇ',
} as const

function cardLabel(card: ColorTurnCard) {
  const label = card.kind === 'number' ? String(card.number) : kinds[card.kind][1]
  return card.color ? `${colors[card.color]} ${label}` : label
}

function CardFace({ card }: { card: ColorTurnCard }) {
  const symbol = card.kind === 'number' ? card.number : kinds[card.kind][0]
  return <>
    <span className="color-turn-corner" aria-hidden="true">{symbol}</span>
    <strong className="color-turn-symbol" aria-hidden="true">{symbol}</strong>
    <span className="color-turn-card-color" aria-hidden="true">{card.color ? colors[card.color] : 'Joker'}</span>
  </>
}

type Props = {
  game: ColorTurnView
  me?: string | null
  canManage: boolean
  connected: boolean
  serverOffset?: number
  onAction: (move: ColorTurnMove) => Promise<unknown>
  showHeading?: boolean
  members?: Member[]
}

function tableSeat(index: number, count: number) {
  const left = count === 1 ? 50 : 16 + index * 68 / (count - 1)
  const top = count <= 2 ? 28 : index === 0 || index === count - 1 ? 32 : 15
  return { left: `${left}%`, top: `${top}%` }
}

export function ColorTurnScreen({ open, onDismiss, seats, children }: {
  open: boolean
  onDismiss: () => void
  seats?: ReactNode
  children: ReactNode
}) {
  const closeRef = useRef<HTMLButtonElement>(null)
  useLayoutEffect(() => {
    if (!open) return
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const root = document.getElementById('root')
    const previousOverflow = root?.style.overflow
    const previousInert = root?.inert
    if (root) {
      root.style.overflow = 'hidden'
      root.inert = true
    }
    closeRef.current?.focus()
    return () => {
      if (root) {
        root.style.overflow = previousOverflow ?? ''
        root.inert = previousInert ?? false
      }
      if (previousFocus?.isConnected) previousFocus.focus({ preventScroll: true })
    }
  }, [open])

  return <>
    {!open && seats}
    {open && createPortal(<section id="room-color-turn-screen"
      className="color-turn-screen" aria-labelledby="room-color-turn-title"
      onKeyDown={(event) => {
        if (event.key === 'Escape' && !event.defaultPrevented) {
          event.preventDefault()
          onDismiss()
        }
      }}>
      <header className="color-turn-dialog-heading">
        <h2 id="room-color-turn-title">Renk Sırası</h2>
        <button ref={closeRef} type="button" className="ghost-button" onClick={onDismiss}
          aria-label="Odaya dön">← Odaya dön</button>
      </header>
      {seats && <details className="color-turn-room-seats">
        <summary>Oda üyeleri ve ses koltukları</summary>
        <div className="color-turn-dialog-seats">{seats}</div>
      </details>}
      <div className="color-turn-dialog-content">{children}</div>
    </section>, document.body)}
  </>
}

export function ColorTurnTable({ game, me, canManage, connected, serverOffset = 0, onAction, showHeading = true, members = [] }: Props) {
  const [now, setNow] = useState(Date.now)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [selected, setSelected] = useState<{ id: number; version: number } | null>(null)
  const [callVersion, setCallVersion] = useState<number | null>(null)
  const [sceneReady, setSceneReady] = useState(false)
  const [soundEnabled, setSoundEnabled] = useState(true)
  const [soundError, setSoundError] = useState(false)
  const audioContext = useRef<AudioContext | null>(null)
  const chooserRef = useRef<HTMLDivElement>(null)
  const cardsRef = useRef<HTMLDivElement>(null)
  const previousView = useRef(game)
  const [drawnCard, setDrawnCard] = useState<{ card: ColorTurnCard; version: number } | null>(null)
  const [played, setPlayed] = useState<{ card: ColorTurnCard; version: number; player: string; position: ReturnType<typeof tableSeat> } | null>(null)
  const autoDrawTurn = useRef<string | null>(null)
  const [failedDrawTurn, setFailedDrawTurn] = useState<string | null>(null)
  const seat = game.players.find((player) => player.accountId === me)
  const turn = game.players.find((player) => player.accountId === game.turnAccountId)
  const uncalled = game.players.find((player) => player.accountId === game.uncalledAccountId)
  const winner = game.players.find((player) => player.accountId === game.winnerAccountId)
  const lobby = game.phase === 'lobby'
  const myTurn = Boolean(seat && seat === turn)
  const openingColor = myTurn && game.phase === 'opening-color'
  const choosing = selected?.version === game.version && game.playableCardIds.includes(selected.id) ? selected.id : null
  const showChooser = openingColor || choosing !== null
  const riskyDrawFour = choosing !== null && game.hand.some((card) => card.id === choosing && card.kind === 'wild-four') &&
    game.color != null && game.hand.some((card) => card.color === game.color)
  const seconds = game.deadline != null ? Math.min(30, Math.max(0, Math.ceil((game.deadline - now - serverOffset) / 1000))) : null
  const drawEffect = game.drawEffect
  const drawStartedAt = drawEffect?.startedAt
  const drawEndsAt = drawEffect?.endsAt
  const drawCount = drawEffect?.count
  const drawing = drawEffect != null && drawEffect.endsAt > Date.now() + serverOffset
  const drawElapsed = useMemo(() => drawStartedAt == null ? 0 : Math.max(0, Date.now() + serverOffset - drawStartedAt),
    [drawStartedAt, serverOffset])
  const remainingCards = drawing && drawEffect
    ? Math.max(0, drawEffect.count - Math.floor(Math.max(0, now + serverOffset - drawEffect.startedAt) / 300)) : 0
  const shownGame = useMemo(() => {
    if (!drawEffect || remainingCards === 0) return game
    return {
      ...game,
      players: game.players.map((player) => player.accountId === drawEffect.accountId
        ? { ...player, cardCount: Math.max(0, player.cardCount - remainingCards) } : player),
      hand: drawEffect.accountId === me ? game.hand.slice(0, Math.max(0, game.hand.length - remainingCards)) : game.hand,
    }
  }, [game, me, drawEffect, remainingCards])
  const disabled = !connected || busy || seconds === 0 || drawing
  const called = callVersion === game.version
  const canStart = game.players.length >= 2 && !game.players.some((player) => player.reconnectUntil != null)
  const turnKey = `${game.id}:${game.round}:${game.turnAccountId}:${game.deadline}`
  const drawFailed = failedDrawTurn === turnKey

  useLayoutEffect(() => {
    if (!showChooser) return
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null
    chooserRef.current?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus({ preventScroll: true })
    return () => {
      if (previousFocus?.isConnected && !(previousFocus instanceof HTMLButtonElement && previousFocus.disabled))
        previousFocus.focus({ preventScroll: true })
    }
  }, [showChooser])

  const unlockSound = useCallback(() => {
    try {
      if (!audioContext.current) audioContext.current = new AudioContext()
      if (audioContext.current.state === 'suspended')
        void audioContext.current.resume().then(() => setSoundError(false), () => setSoundError(true))
      else setSoundError(false)
    } catch {
      setSoundError(true)
    }
  }, [])

  useEffect(() => {
    if (!soundEnabled) return
    document.addEventListener('pointerdown', unlockSound, true)
    document.addEventListener('keydown', unlockSound, true)
    return () => {
      document.removeEventListener('pointerdown', unlockSound, true)
      document.removeEventListener('keydown', unlockSound, true)
    }
  }, [soundEnabled, unlockSound])

  useEffect(() => () => {
    const context = audioContext.current
    audioContext.current = null
    if (context && context.state !== 'closed') void context.close().catch((error: unknown) => console.warn('Oyun sesi kapatılamadı:', error))
  }, [])

  useEffect(() => {
    if (game.deadline == null && !game.players.some((player) => player.reconnectUntil != null)) return
    const timer = window.setInterval(() => setNow(Date.now()), 250)
    return () => window.clearInterval(timer)
  }, [game.deadline, game.players])

  useEffect(() => {
    if (drawEndsAt == null) return
    const remaining = drawEndsAt - Date.now() - serverOffset
    if (remaining <= 0) return
    setNow(Date.now())
    const interval = window.setInterval(() => setNow(Date.now()), 50)
    const timer = window.setTimeout(() => { window.clearInterval(interval); setNow(Date.now()) }, remaining + 10)
    return () => { window.clearInterval(interval); window.clearTimeout(timer) }
  }, [drawEndsAt, serverOffset])

  useEffect(() => {
    if (drawStartedAt == null || drawCount == null || !soundEnabled || audioContext.current?.state !== 'running') return
    const elapsed = Date.now() + serverOffset - drawStartedAt
    const timers = Array.from({ length: drawCount }, (_, index) => {
      const delay = index * 300 - elapsed
      if (delay < -100) return null
      return window.setTimeout(() => {
        if (audioContext.current?.state === 'running') {
          try { playColorTurnSound(audioContext.current, 'draw') } catch { setSoundError(true) }
        }
      }, Math.max(0, delay))
    })
    return () => { for (const timer of timers) if (timer !== null) window.clearTimeout(timer) }
  }, [drawStartedAt, drawCount, serverOffset, soundEnabled])

  useEffect(() => {
    const previous = previousView.current
    previousView.current = game
    if (previous.id !== game.id || previous.round !== game.round) {
      setPlayed(null)
      return
    }
    if (previous.version >= game.version) return
    if (game.phase === 'drawn' && game.turnAccountId === me && game.version === previous.version + 1) {
      const newCard = game.hand.find((card) => !previous.hand.some((previousCard) => previousCard.id === card.id))
      if (newCard) setDrawnCard({ card: newCard, version: game.version })
    }
    if (game.topCard && previous.topCard && game.topCard.id !== previous.topCard.id) {
      if (soundEnabled && audioContext.current?.state === 'running') {
        try { playColorTurnSound(audioContext.current, game.topCard.kind) } catch { setSoundError(true) }
      }
      const index = game.version === previous.version + 1
        ? previous.players.findIndex((player) => player.accountId === previous.turnAccountId) : -1
      const player = previous.players[index]
      setPlayed({ card: game.topCard, version: game.version, player: player?.name ?? 'Oyuncu',
        position: player?.accountId === me ? { left: '50%', top: '90%' } : tableSeat(Math.max(index, 0), previous.players.length) })
    }
  }, [game, me, soundEnabled])

  useEffect(() => {
    if (!played) return
    const timer = window.setTimeout(() => setPlayed(null), 2200)
    return () => window.clearTimeout(timer)
  }, [played])

  useEffect(() => {
    setDrawnCard(null)
  }, [game.id, game.round])

  const run = useCallback(async (action: ColorTurnMove['action'], options: Partial<Pick<ColorTurnMove, 'cardId' | 'color' | 'callLastCard'>> = {}) => {
    if (disabled) return
    setBusy(true)
    setError(null)
    try {
      await onAction({ id: game.id, version: game.version, action, ...options })
      setSelected(null)
    } catch (e) {
      setError(errorMessage(e))
      if (action === 'draw') setFailedDrawTurn(turnKey)
    } finally {
      setBusy(false)
    }
  }, [disabled, game.id, game.version, onAction, turnKey])

  useEffect(() => {
    if (!myTurn || game.phase !== 'turn') {
      autoDrawTurn.current = null
      return
    }
    if (!connected || disabled || !seat || !myTurn || game.phase !== 'turn' || game.playableCardIds.length > 0) return
    if (autoDrawTurn.current === turnKey) return
    autoDrawTurn.current = turnKey
    void run('draw')
  }, [connected, disabled, game.phase, game.playableCardIds.length, myTurn, run, seat, turnKey])

  useEffect(() => {
    if (!drawnCard) return
    const timer = window.setTimeout(() => setDrawnCard(null), 2100)
    return () => window.clearTimeout(timer)
  }, [drawnCard])

  const play = (card: ColorTurnCard) => {
    if (!card.color) setSelected({ id: card.id, version: game.version })
    else void run('play', { cardId: card.id, callLastCard: called })
  }
  const choose = (color: ColorTurnColor) => {
    if (openingColor) void run('color', { color })
    else if (choosing !== null) void run('play', { cardId: choosing, color, callLastCard: called })
  }
  const scrollCards = (direction: -1 | 1) => {
    const cards = cardsRef.current
    if (cards) cards.scrollLeft += direction * cards.clientWidth * .8
  }

  return <section className="color-turn" aria-label="Renk Sırası masası">
    <header className="color-turn-header">
      <p className="color-turn-kicker">KART MASASI · {game.capacity === 2 ? '2' : `2–${game.capacity}`} KİŞİ</p>
      {showHeading && <h2>Renk Sırası</h2>}
    </header>
    <div className="color-turn-actions">
      {lobby && me && <button type="button" className="secondary-button" disabled={disabled || !seat && game.players.length >= game.capacity}
        onClick={() => void run(seat ? 'leave' : 'join')}>{seat ? 'Masadan ayrıl' : 'Masaya katıl'}</button>}
      {canManage && (lobby || game.phase === 'round-over') && <button type="button" className="primary-button"
        disabled={disabled || !canStart} onClick={() => void run('start')}>{lobby ? 'Oyunu başlat' : 'Sonraki eli başlat'}</button>}
      {canManage && (game.phase === 'match-over' || game.phase === 'abandoned') && <button type="button" className="primary-button"
        disabled={disabled} onClick={() => void run('reset')}>Yeni maç kur</button>}
      {myTurn && game.phase === 'turn' && <button type="button" className="primary-button" disabled={disabled}
        onClick={() => void run('draw')}>{drawFailed ? 'Kart çek · Tekrar dene' : 'Kart çek'}</button>}
      {myTurn && game.phase === 'drawn' && <button type="button" className="secondary-button" disabled={disabled}
        onClick={() => void run('pass')}>Kartı oynamadan sıranı geçir</button>}
      {myTurn && game.phase === 'challenge' && <>
        <button type="button" className="primary-button" disabled={disabled} onClick={() => void run('accept')}>+4 kabul et</button>
        <button type="button" className="secondary-button" disabled={disabled} onClick={() => void run('challenge')}>+4’e itiraz et</button>
      </>}
      {seat && uncalled && <button type="button" className="secondary-button" disabled={disabled}
        onClick={() => void run(uncalled === seat ? 'call' : 'catch')}>
        {uncalled === seat ? 'Son kart!' : `${uncalled.name} bildirmedi`}
      </button>}
      {seat && myTurn && game.playableCardIds.length > 0 && game.hand.length === 2 && <label className="color-turn-call">
        <input type="checkbox" checked={called} disabled={disabled}
          onChange={(event) => setCallVersion(event.target.checked ? game.version : null)} /> Son kartı bildir
      </label>}
    </div>
    {!connected && <p className="color-turn-note" role="status">Oda bağlantısı bekleniyor…</p>}
    {error && !showChooser && <TransientError message={error} onDismiss={() => setError(null)}><p className="form-error" role="alert">{error}</p></TransientError>}
    <div className="color-turn-board">
      <div className="color-turn-toolbar">
        <strong>{lobby ? 'Oyuncular bekleniyor' : `${game.round}. el`}</strong>
        <span>{lobby ? `${game.players.length}/${game.capacity} oyuncu` : `Hedef 500 puan · ${game.direction === 1 ? 'Saat yönü ↻' : 'Ters yön ↺'}`}</span>
        <button type="button" className="color-turn-sound" aria-pressed={soundEnabled}
          onClick={() => {
            if (!soundEnabled) unlockSound()
            setSoundEnabled(!soundEnabled)
            if (soundEnabled) setSoundError(false)
          }}>{soundEnabled ? 'Ses açık' : 'Ses kapalı'}</button>
      </div>
      {soundError && <p className="color-turn-sound-error" role="status">Oyun sesi açılamadı. Ses düğmesiyle tekrar deneyebilirsin.</p>}
      <div className="color-turn-arena" data-scene-ready={sceneReady}>
        <PhaserColorTurnArena view={shownGame} members={members} me={me} disabled={disabled}
          serverOffset={serverOffset} onPlayCard={play} onReadyChange={setSceneReady} />
        <ul className="color-turn-players" aria-label="Masa koltukları ve puanlar">
          {shownGame.players.map((player, index) => <li key={player.accountId} data-turn={player.accountId === turn?.accountId}
            style={tableSeat(index, game.players.length)}>
            <strong title={player.name}>{player.accountId === me ? `${player.name} (sen)` : player.name}</strong>
            {player.cardCount > 0 && <span className="color-turn-player-hand" aria-hidden="true"
              style={{ width: `min(100% - 5px, ${player.cardCount * 6}px)`, gridTemplateColumns: `repeat(${player.cardCount}, minmax(0, 1fr))` }}>
              {Array.from({ length: player.cardCount }, (_, card) => <i key={card} />)}
            </span>}
            <small>{lobby ? 'Hazır' : `${player.cardCount} kart · ${player.score} puan`}</small>
            {player.reconnectUntil != null && game.phase !== 'abandoned' && <small>
              Dönüş: {Math.max(0, Math.ceil((player.reconnectUntil - now - serverOffset) / 1000))} sn
            </small>}
          </li>)}
        </ul>
        {game.topCard ? <div className="color-turn-center">
        <div className="color-turn-pile">
          <div className="color-turn-card color-turn-back" aria-hidden="true"><strong>✦</strong></div>
          <small>Deste · {game.stockCount}</small>
        </div>
        <div className="color-turn-pile">
          <div className="color-turn-card" data-color={game.topCard.color ?? game.color ?? 'wild'} role="img" aria-label={cardLabel(game.topCard)}>
            <CardFace card={game.topCard} />
          </div>
          <small className="color-turn-active-color">
            {game.color && <i data-color={game.color} aria-hidden="true" />}
            {game.color ? `${colors[game.color]} aktif` : 'Renk seçilecek'}
          </small>
        </div>
        </div> : <div className="color-turn-table-mark" aria-hidden="true"><span>✦</span>RENK SIRASI</div>}
        {game.phase === 'draw-two' && (game.drawTwoCards?.length ?? 0) > 0 &&
          <div className="color-turn-penalty-stack" role="img"
            aria-label={`+2 zinciri: ${game.drawTwoCards!.length} kart, toplam +${game.pendingDrawTwo}`}>
            <div className="color-turn-penalty-cards">
              {game.drawTwoCards!.map((card, index) => <div key={`${card.id}:${index}`} className="color-turn-card" data-color={card.color ?? 'wild'}>
                <CardFace card={card} />
              </div>)}
            </div>
            <strong>+{game.pendingDrawTwo} kart</strong>
          </div>}
        {drawing && drawEffect && (() => {
          const index = game.players.findIndex((player) => player.accountId === drawEffect.accountId)
          if (index < 0) return null
          const player = game.players[index]
          const seatPosition = tableSeat(index, game.players.length)
          const position = player.accountId === me ? { left: '50%', top: '90%' }
            : { ...seatPosition, top: `calc(${seatPosition.top} + 12%)` }
          return <div key={`${game.id}:${drawEffect.version}`} className="color-turn-draws" aria-hidden="true">
            {Array.from({ length: drawEffect.count }, (_, card) => <i key={card} className="color-turn-draw-card"
              style={{ ...position, animationDelay: `${card * 300 - drawElapsed}ms` }} />)}
            <b className="color-turn-draw-count" style={position}>+{drawEffect.count}</b>
            <strong className="color-turn-draw-banner">{player.name} {drawEffect.count} kart çekiyor</strong>
          </div>
        })()}
        {played && <div key={played.version} className="color-turn-play-feedback" aria-hidden="true"
          data-special={played.card.kind !== 'number' || undefined}
          style={{ '--play-from-x': played.position.left, '--play-from-y': played.position.top } as CSSProperties}>
          <div className="color-turn-play-card color-turn-card" data-color={played.card.color ?? 'wild'}><CardFace card={played.card} /></div>
          <strong>{played.player} oynadı{played.card.kind !== 'number' && ` · ${specialEffects[played.card.kind]}`}</strong>
        </div>}
        {drawnCard && game.phase === 'drawn' && <div key={drawnCard.version} className="color-turn-drawn-feedback" aria-hidden="true">
          <div className="color-turn-drawn-card color-turn-card" data-color={drawnCard.card.color ?? 'wild'}><CardFace card={drawnCard.card} /></div>
          <strong>ÇEKİLEN KART</strong>
        </div>}
      </div>
      <div className="color-turn-status" role="status">
        <strong>{turn ? myTurn ? 'Sıra sende' : `Sıra: ${turn.name}`
          : winner ? game.phase === 'match-over' ? `${winner.name} maçı kazandı!` : `${winner.name} eli kazandı!`
            : lobby ? 'En az 2 oyuncu gerekli' : 'Maç sona erdi'}</strong>
        <span>{game.message}</span>
        {drawing && drawEffect && <span className="color-turn-drawn-guidance">
          {game.players.find((player) => player.accountId === drawEffect.accountId)?.name ?? 'Oyuncu'} {drawEffect.count} kart çekiyor…
        </span>}
        {game.topCard && <span className="color-turn-current-card">Ortadaki kart: {cardLabel(game.topCard)}{game.color ? ` · ${colors[game.color]} aktif` : ''}</span>}
        {myTurn && game.phase === 'turn' && game.playableCardIds.length === 0 && connected &&
          <span className="color-turn-auto-draw">{busy ? 'Oynanabilir kart yok · Desteden kart çekiliyor…'
            : drawFailed ? 'Otomatik çekiş başarısız. Kart çek ile tekrar dene.' : 'Oynanabilir kart yok · Otomatik kart çekilecek.'}</span>}
        {myTurn && game.phase === 'drawn' && game.playableCardIds.length > 0 &&
          <span className="color-turn-drawn-guidance">Çektiğin vurgulu kartı oynayabilir veya sıranı geçebilirsin.</span>}
        {myTurn && game.phase === 'draw-two' && <span className="color-turn-drawn-guidance">
          +{game.pendingDrawTwo} ceza var. {game.playableCardIds.length > 0
            ? 'Elindeki +2 ile aktar.' : 'Elinde +2 yok, kartlar otomatik çekilecek.'}
        </span>}
        {myTurn && game.playableCardIds.length > 0 && game.phase !== 'drawn' && <span>Altın çerçeveli kartları oynayabilirsin.</span>}
        {played && <span className="color-turn-last-play">{played.player}: {cardLabel(played.card)} oynadı</span>}
      </div>
      {seconds !== null && <div className="color-turn-clock" data-urgent={seconds <= 5} aria-label="Kalan süre">
        <progress max={30} value={seconds} aria-label="Hamle süresi" /><strong>{seconds} sn</strong>
      </div>}
    </div>
    {seat && shownGame.hand.length > 0 && game.phase !== 'abandoned' && <div className="color-turn-hand">
      <div className="color-turn-hand-header">
        <strong>Senin kartların · {shownGame.hand.length}</strong>
      </div>
      <div className="color-turn-hand-controls">
        {shownGame.hand.length > 4 && <button type="button" className="color-turn-hand-nav" aria-label="Önceki kartlar"
          onClick={() => scrollCards(-1)}>‹</button>}
        <div ref={cardsRef} className="color-turn-cards">
          {shownGame.hand.map((card) => <button type="button" key={card.id}
            className="color-turn-card" data-color={card.color ?? 'wild'} aria-label={cardLabel(card)}
            aria-pressed={choosing === card.id ? true : undefined}
            disabled={disabled || !game.playableCardIds.includes(card.id)} onClick={() => play(card)}>
            <CardFace card={card} />
          </button>)}
        </div>
        {shownGame.hand.length > 4 && <button type="button" className="color-turn-hand-nav" aria-label="Sonraki kartlar"
          onClick={() => scrollCards(1)}>›</button>}
      </div>
    </div>}
    {showChooser && <div className="color-turn-chooser-backdrop">
      <div ref={chooserRef} className="color-turn-chooser" role="dialog" aria-modal="true" aria-label="Devam rengini seç"
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.preventDefault()
            event.stopPropagation()
            if (!openingColor && !busy) setSelected(null)
          } else if (event.key === 'Tab') {
            const buttons = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')]
            if (!buttons.length) { event.preventDefault(); return }
            const first = buttons[0]
            const last = buttons[buttons.length - 1]
            if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus() }
            else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus() }
          }
        }}>
        <strong>Devam rengini seç</strong>
        {riskyDrawFour && <small>Elinde aktif renkten kart var. Rakibin itiraz ederse 4 kartı sen çekersin.</small>}
        {error && <TransientError message={error} onDismiss={() => setError(null)}><p className="form-error" role="alert">{error}</p></TransientError>}
        <div className="color-turn-color-options">{colorKeys.map((color) => <button type="button" key={color} data-color={color}
          aria-label={colors[color]} disabled={disabled} onClick={() => choose(color)}>
          <span aria-hidden="true">✦</span>{colors[color]}
        </button>)}</div>
        {!openingColor && <button type="button" className="secondary-button color-turn-cancel"
          disabled={busy} onClick={() => setSelected(null)}>Vazgeç</button>}
      </div>
    </div>}
    {!seat && !lobby && <p className="color-turn-note">Masayı izliyorsun. Oyuncuların elleri gizli.</p>}
    <details className="color-turn-rules">
      <summary>Nasıl oynanır?</summary>
      <ul>
        <li>Herkese 7 kart dağıtılır. Üstteki kartla aynı rengi, sayıyı ya da özel simgeyi oyna. Kart çekersen o sırada yalnızca yeni kartı oynayabilirsin.</li>
        <li>⊘ sırayı atlar, ⇄ yönü değiştirir. İki oyuncuda ⇄ de sıra atlatır. +2 kartları üst üste eklenir; +2'si olmayan oyuncu cezayı otomatik çeker ve sırasını geçirir.</li>
        <li>Jokerle renk seç. +4, elinde geçerli renkten kart yoksa kurala uygundur. İtiraz haklıysa oynayan 4 kart çeker; haksızsa itiraz eden 6 kart çeker ve sırasını kaybeder.</li>
        <li>Tek kartın kalırken bildir. Bir sonraki hamle başlamadan yakalanırsan 2 kart çekersin.</li>
        <li>Elini bitiren diğer ellerden puan toplar: sayı kartı üzerindeki değer, özel renkli kart 20, joker 50. 500 puana ulaşan maçı kazanır.</li>
        <li>Hamle için 30 saniyen var. Bağlantın koparsa 60 saniye içinde dönerek aynı elden devam edebilirsin.</li>
      </ul>
    </details>
  </section>
}
