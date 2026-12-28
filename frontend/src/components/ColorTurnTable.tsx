import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { errorMessage } from '../lib/api'
import type { ColorTurnCard, ColorTurnColor, ColorTurnMove, ColorTurnView, Member } from '../lib/types'
import { TransientError } from './TransientError'
import { PhaserColorTurnArena } from './PhaserColorTurnArena'
import './ColorTurnTable.css'

const colors = { red: 'Kırmızı', yellow: 'Sarı', green: 'Yeşil', blue: 'Mavi' } as const
const colorKeys = ['red', 'yellow', 'green', 'blue'] as const
const kinds = {
  skip: ['⊘', 'Sıra atla'], reverse: ['⇄', 'Yön değiştir'], 'draw-two': ['+2', 'İki kart çektir'],
  wild: ['✦', 'Renk seç'], 'wild-four': ['+4', 'Dört kart çektir ve renk seç'],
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

export function ColorTurnDialog({ open, onDismiss, seats, groupRoom, children }: {
  open: boolean
  onDismiss: () => void
  seats?: ReactNode
  groupRoom?: boolean
  children: ReactNode
}) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const dialog = dialogRef.current
    if (!open || !dialog) return
    dialog.showModal()
    return () => dialog.close()
  }, [open])

  return <>
    {!open && seats}
    <dialog ref={dialogRef} id="room-color-turn-dialog"
      className={`color-turn-dialog${groupRoom ? '' : ' color-turn-dialog-pair'}`}
      aria-labelledby="room-color-turn-title" onCancel={(event) => { event.preventDefault(); onDismiss() }}>
      <header className="color-turn-dialog-heading">
        <h2 id="room-color-turn-title">Renk Sırası</h2>
        <button type="button" className="ghost-button room-toolbar-icon" onClick={onDismiss}
          aria-label="Oyun penceresini kapat" title="Odaya dön" autoFocus>×</button>
      </header>
      {open && seats && <div className="color-turn-dialog-seats">{seats}</div>}
      <div className="color-turn-dialog-content">{children}</div>
    </dialog>
  </>
}

export function ColorTurnTable({ game, me, canManage, connected, serverOffset = 0, onAction, showHeading = true, members = [] }: Props) {
  const [now, setNow] = useState(Date.now)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [selected, setSelected] = useState<{ id: number; version: number } | null>(null)
  const [callVersion, setCallVersion] = useState<number | null>(null)
  const [sceneReady, setSceneReady] = useState(false)
  const previousView = useRef(game)
  const [draws, setDraws] = useState<{ version: number; accountId: string; count: number; position: ReturnType<typeof tableSeat> }[]>([])
  const seat = game.players.find((player) => player.accountId === me)
  const turn = game.players.find((player) => player.accountId === game.turnAccountId)
  const uncalled = game.players.find((player) => player.accountId === game.uncalledAccountId)
  const winner = game.players.find((player) => player.accountId === game.winnerAccountId)
  const lobby = game.phase === 'lobby'
  const myTurn = Boolean(seat && seat === turn)
  const openingColor = myTurn && game.phase === 'opening-color'
  const choosing = selected?.version === game.version && game.playableCardIds.includes(selected.id) ? selected.id : null
  const riskyDrawFour = choosing !== null && game.hand.some((card) => card.id === choosing && card.kind === 'wild-four') &&
    game.color != null && game.hand.some((card) => card.color === game.color)
  const seconds = game.deadline != null ? Math.min(30, Math.max(0, Math.ceil((game.deadline - now - serverOffset) / 1000))) : null
  const disabled = !connected || busy || seconds === 0
  const called = callVersion === game.version
  const canStart = game.players.length >= 2 && !game.players.some((player) => player.reconnectUntil != null)

  useEffect(() => {
    if (game.deadline == null && !game.players.some((player) => player.reconnectUntil != null)) return
    const timer = window.setInterval(() => setNow(Date.now()), 250)
    return () => window.clearInterval(timer)
  }, [game.deadline, game.players])

  useEffect(() => {
    const previous = previousView.current
    previousView.current = game
    if (previous.id !== game.id || previous.version >= game.version || previous.round !== game.round) return
    const additions = game.players.flatMap((player, index) => {
      const before = previous.players.find((candidate) => candidate.accountId === player.accountId)
      const count = before ? player.cardCount - before.cardCount : 0
      return count > 0 ? [{ accountId: player.accountId, count, version: game.version, position: tableSeat(index, game.players.length) }] : []
    })
    if (additions.length) setDraws((current) => [...current, ...additions])
  }, [game])

  useEffect(() => {
    if (!draws.length) return
    const timer = window.setTimeout(() => setDraws([]), 1700)
    return () => window.clearTimeout(timer)
  }, [draws])

  const run = async (action: ColorTurnMove['action'], options: Partial<Pick<ColorTurnMove, 'cardId' | 'color' | 'callLastCard'>> = {}) => {
    if (disabled) return
    setBusy(true)
    setError(null)
    try {
      await onAction({ id: game.id, version: game.version, action, ...options })
      setSelected(null)
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }
  const play = (card: ColorTurnCard) => {
    if (!card.color) setSelected({ id: card.id, version: game.version })
    else void run('play', { cardId: card.id, callLastCard: called })
  }
  const choose = (color: ColorTurnColor) => {
    if (openingColor) void run('color', { color })
    else if (choosing !== null) void run('play', { cardId: choosing, color, callLastCard: called })
  }

  return <section className="color-turn" aria-label="Renk Sırası masası">
    <header className="color-turn-header">
      <p className="color-turn-kicker">KART MASASI · {game.capacity === 2 ? '2' : `2–${game.capacity}`} KİŞİ</p>
      {showHeading && <h2>Renk Sırası</h2>}
    </header>
    <div className="color-turn-board">
      <div className="color-turn-toolbar">
        <strong>{lobby ? 'Oyuncular bekleniyor' : `${game.round}. el`}</strong>
        <span>{lobby ? `${game.players.length}/${game.capacity} oyuncu` : `Hedef 500 puan · ${game.direction === 1 ? 'Saat yönü ↻' : 'Ters yön ↺'}`}</span>
      </div>
      <div className="color-turn-arena" data-scene-ready={sceneReady}>
        <PhaserColorTurnArena view={game} members={members} me={me} disabled={disabled}
          serverOffset={serverOffset} onPlayCard={play} onReadyChange={setSceneReady} />
        <ul className="color-turn-players" aria-label="Masa koltukları ve puanlar">
          {game.players.map((player, index) => <li key={player.accountId} data-turn={player === turn}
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
          <div className="color-turn-card" data-color={game.topCard.color ?? 'wild'} role="img" aria-label={cardLabel(game.topCard)}>
            <CardFace card={game.topCard} />
          </div>
          <small className="color-turn-active-color">
            {game.color && <i data-color={game.color} aria-hidden="true" />}
            {game.color ? `${colors[game.color]} aktif` : 'Renk seçilecek'}
          </small>
        </div>
        </div> : <div className="color-turn-table-mark" aria-hidden="true"><span>✦</span>RENK SIRASI</div>}
        <div className="color-turn-draws" aria-hidden="true">
          {draws.map(({ accountId, count, version, position }) => {
            return <div key={`${accountId}:${version}`} className="color-turn-draw-target">
              {Array.from({ length: Math.min(count, 6) }, (_, card) => <i key={card} className="color-turn-draw-card"
                style={{ ...position, animationDelay: `${card * 75}ms` }} />)}
              <b className="color-turn-draw-count" style={position}>+{count}</b>
            </div>
          })}
        </div>
      </div>
      <div className="color-turn-status" role="status">
        <strong>{turn ? myTurn ? 'Sıra sende' : `Sıra: ${turn.name}`
          : winner ? game.phase === 'match-over' ? `${winner.name} maçı kazandı!` : `${winner.name} eli kazandı!`
            : lobby ? 'En az 2 oyuncu gerekli' : 'Maç sona erdi'}</strong>
        <span>{game.message}</span>
      </div>
      {seconds !== null && <div className="color-turn-clock" data-urgent={seconds <= 5} aria-label="Kalan süre">
        <progress max={30} value={seconds} aria-label="Hamle süresi" /><strong>{seconds} sn</strong>
      </div>}
    </div>
    {!connected && <p className="color-turn-note" role="status">Oda bağlantısı bekleniyor…</p>}
    {error && <TransientError message={error} onDismiss={() => setError(null)}><p className="form-error" role="alert">{error}</p></TransientError>}
    {seat && game.hand.length > 0 && game.phase !== 'abandoned' && <div className="color-turn-hand">
      <div className="color-turn-hand-header">
        <strong>Senin kartların · {game.hand.length}</strong>
        {myTurn && game.playableCardIds.length > 0 && game.hand.length === 2 && <label>
          <input type="checkbox" checked={called} disabled={disabled}
            onChange={(event) => setCallVersion(event.target.checked ? game.version : null)} /> Son kartı bildir
        </label>}
      </div>
      <div className="color-turn-cards">
        {game.hand.map((card) => <button type="button" key={card.id}
          className="color-turn-card" data-color={card.color ?? 'wild'} aria-label={cardLabel(card)}
          aria-pressed={choosing === card.id ? true : undefined}
          disabled={disabled || !game.playableCardIds.includes(card.id)} onClick={() => play(card)}>
          <CardFace card={card} />
        </button>)}
      </div>
    </div>}
    {(openingColor || choosing !== null) && <div className="color-turn-chooser" role="group" aria-label="Renk seç">
      <strong>Devam rengini seç</strong>
      {riskyDrawFour && <small>Elinde aktif renkten kart var. Rakibin itiraz ederse 4 kartı sen çekersin.</small>}
      <div>{colorKeys.map((color) => <button type="button" key={color} data-color={color} disabled={disabled} onClick={() => choose(color)}>
        {colors[color]}
      </button>)}
      {!openingColor && <button type="button" className="secondary-button" onClick={() => setSelected(null)}>Vazgeç</button>}</div>
    </div>}
    <div className="color-turn-actions">
      {lobby && me && <button type="button" className="secondary-button" disabled={disabled || !seat && game.players.length >= game.capacity}
        onClick={() => void run(seat ? 'leave' : 'join')}>{seat ? 'Masadan ayrıl' : 'Masaya katıl'}</button>}
      {canManage && (lobby || game.phase === 'round-over') && <button type="button" className="primary-button"
        disabled={disabled || !canStart} onClick={() => void run('start')}>{lobby ? 'Oyunu başlat' : 'Sonraki eli başlat'}</button>}
      {canManage && (game.phase === 'match-over' || game.phase === 'abandoned') && <button type="button" className="primary-button"
        disabled={disabled} onClick={() => void run('reset')}>Yeni maç kur</button>}
      {myTurn && game.phase === 'turn' && <button type="button" className="primary-button" disabled={disabled}
        onClick={() => void run('draw')}>Kart çek</button>}
      {myTurn && game.phase === 'drawn' && <button type="button" className="secondary-button" disabled={disabled}
        onClick={() => void run('pass')}>Çektiğim kartı oynama</button>}
      {myTurn && game.phase === 'challenge' && <>
        <button type="button" className="primary-button" disabled={disabled} onClick={() => void run('accept')}>+4 kabul et</button>
        <button type="button" className="secondary-button" disabled={disabled} onClick={() => void run('challenge')}>+4’e itiraz et</button>
      </>}
      {seat && uncalled && <button type="button" className="secondary-button" disabled={disabled}
        onClick={() => void run(uncalled === seat ? 'call' : 'catch')}>
        {uncalled === seat ? 'Son kart!' : `${uncalled.name} bildirmedi`}
      </button>}
    </div>
    {!seat && !lobby && <p className="color-turn-note">Masayı izliyorsun. Oyuncuların elleri gizli.</p>}
    <details className="color-turn-rules">
      <summary>Nasıl oynanır?</summary>
      <ul>
        <li>Herkese 7 kart dağıtılır. Üstteki kartla aynı rengi, sayıyı ya da özel simgeyi oyna. Kart çekersen o sırada yalnızca yeni kartı oynayabilirsin.</li>
        <li>⊘ sırayı atlar, ⇄ yönü değiştirir. İki oyuncuda ⇄ de sırayı atlar. +2 iki kart çektirip sırayı atlar; cezalar üst üste eklenmez.</li>
        <li>Jokerle renk seç. +4, elinde geçerli renkten kart yoksa kurala uygundur. İtiraz haklıysa oynayan 4 kart çeker; haksızsa itiraz eden 6 kart çeker ve sırasını kaybeder.</li>
        <li>Tek kartın kalırken bildir. Bir sonraki hamle başlamadan yakalanırsan 2 kart çekersin.</li>
        <li>Elini bitiren diğer ellerden puan toplar: sayı kartı üzerindeki değer, özel renkli kart 20, joker 50. 500 puana ulaşan maçı kazanır.</li>
        <li>Hamle için 30 saniyen var. Bağlantın koparsa 60 saniye içinde dönerek aynı elden devam edebilirsin.</li>
      </ul>
    </details>
  </section>
}
