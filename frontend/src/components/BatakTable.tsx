import { Avatar } from '../lib/avatars'
import type { Member } from '../lib/types'
import { GameInfo } from './GameInfo'
import './BatakTable.css'

export type BatakSuit = 'clubs' | 'diamonds' | 'hearts' | 'spades'
export type BatakCard = { id: string; suit: BatakSuit; rank: number }
export type BatakTableView = {
  round: number
  phase: 'auction' | 'trump' | 'playing' | 'roundFinished' | 'finished'
  players: { accountId: string; cardCount: number; tricks: number }[]
  turn: string
  teamScores: [number, number]
  teamTricks: [number, number]
  highestBid: number | null
  bidder: string | null
  trump: BatakSuit | null
  trick: { player: string; card: BatakCard }[]
  hand: BatakCard[]
  legalCardIds: string[]
}

type Props = {
  game: BatakTableView
  members: Member[]
  myAccountId?: string | null
  connected: boolean
  busy?: boolean
  onBid: (bid: number | null) => void
  onChooseTrump: (suit: BatakSuit) => void
  onPlayCard: (cardId: string) => void
  onAdvance: () => void
}

const suits: { id: BatakSuit; symbol: string; name: string }[] = [
  { id: 'spades', symbol: '♠', name: 'Maça' },
  { id: 'hearts', symbol: '♥', name: 'Kupa' },
  { id: 'diamonds', symbol: '♦', name: 'Karo' },
  { id: 'clubs', symbol: '♣', name: 'Sinek' },
]

function cardName(card: BatakCard) {
  const suit = suits.find((item) => item.id === card.suit)!
  const rank = ({ 11: 'Vale', 12: 'Kız', 13: 'Papaz', 14: 'As' } as Record<number, string>)[card.rank] ?? String(card.rank)
  return `${suit.name} ${rank}`
}

function Card({ card }: { card: BatakCard }) {
  const suit = suits.find((item) => item.id === card.suit)!
  const rank = ({ 11: 'J', 12: 'Q', 13: 'K', 14: 'A' } as Record<number, string>)[card.rank] ?? card.rank
  return <span className={`batak-card-face ${card.suit}`} aria-hidden="true">
    <span className="batak-card-corner">{rank}<small>{suit.symbol}</small></span>
    <span className="batak-card-symbol">{suit.symbol}</span>
    <span className="batak-card-corner bottom">{rank}<small>{suit.symbol}</small></span>
  </span>
}

export function BatakTable({ game, members, myAccountId, connected, busy = false, onBid, onChooseTrump, onPlayCard, onAdvance }: Props) {
  const playerIndex = game.players.findIndex((player) => player.accountId === myAccountId)
  const canAct = connected && !busy && playerIndex >= 0 && game.turn === myAccountId
  const nameFor = (id: string) => members.find((member) => member.accountId === id)?.displayName ??
    `Oyuncu ${game.players.findIndex((player) => player.accountId === id) + 1}`
  const activeTrump = suits.find((suit) => suit.id === game.trump)
  const status = game.phase === 'finished' ? 'Karşılaşma tamamlandı' :
    game.phase === 'roundFinished' ? 'El tamamlandı' :
      `${nameFor(game.turn)} sırası${canAct ? ' · Sıra sende' : ''}`

  return <section className="batak-game" aria-label="Eşli ihaleli Batak">
    <header className="batak-header">
      <div><p className="batak-eyebrow">4 OYUNCU · 2 TAKIM</p><h2>Eşli Batak</h2><p>{status}</p></div>
      <div className="batak-scoreboard" aria-label={`Takım puanları ${game.teamScores[0]} ve ${game.teamScores[1]}`}>
        <div><small>TAKIM 1</small><strong>{game.teamScores[0]}</strong></div>
        <span>:</span>
        <div><small>TAKIM 2</small><strong>{game.teamScores[1]}</strong></div>
      </div>
      <GameInfo game="batak" />
    </header>
    <div className="batak-info">
      <span>EL <strong>{game.round} / 5</strong></span>
      <span>İHALE <strong>{game.highestBid ?? '—'}</strong></span>
      <span>KOZ <strong className={game.trump ?? ''}>{activeTrump ? `${activeTrump.symbol} ${activeTrump.name}` : '—'}</strong></span>
      <span>ALINAN EL <strong>{game.teamTricks[0]} – {game.teamTricks[1]}</strong></span>
    </div>
    <div className="batak-arena" aria-label="Batak masası">
      {game.players.map((player, index) => {
        const member = members.find((item) => item.accountId === player.accountId)
        const position = (index - Math.max(playerIndex, 0) + 4) % 4
        return <div key={player.accountId} className={`batak-player seat-${position}${player.accountId === game.turn && game.phase !== 'finished' && game.phase !== 'roundFinished' ? ' active' : ''}`}>
          {member ? <Avatar avatarId={member.avatarId} name={member.displayName} className="batak-avatar" /> :
            <span className="batak-avatar placeholder" aria-hidden="true">?</span>}
          <div><strong>{nameFor(player.accountId)}{player.accountId === myAccountId ? ' (sen)' : ''}</strong>
            <span>Takım {index % 2 + 1} · {player.cardCount} kart</span></div>
        </div>
      })}
      <div className="batak-center">
        <div className="batak-center-label"><strong>BAT<strong>AK</strong></strong><span>İHALELİ · EŞLİ</span></div>
        {game.trick.map(({ player, card }) => {
          const index = game.players.findIndex((item) => item.accountId === player)
          const position = (index - Math.max(playerIndex, 0) + 4) % 4
          return <div className={`batak-played-card seat-${position}`} key={player} aria-label={`${nameFor(player)}: ${cardName(card)}`}><Card card={card} /></div>
        })}
      </div>
    </div>
    {playerIndex >= 0 && <>
      <div className="batak-hand-heading"><div><strong>Kartların</strong><small>{game.phase === 'playing' ? 'Oynamak için bir kart seç.' : 'İhale ve koz seçimini takip et.'}</small></div>
        <span>{game.hand.length} kart</span></div>
      <div className="batak-hand-scroll" aria-label="Kartların">
        <div className="batak-hand">{game.hand.map((card) =>
          <button type="button" className="batak-hand-card" key={card.id} aria-label={cardName(card)}
            disabled={!canAct || game.phase !== 'playing' || !game.legalCardIds.includes(card.id)}
            onClick={() => onPlayCard(card.id)}><Card card={card} /></button>)}</div>
      </div>
      {game.phase === 'auction' && <div className="batak-actions" aria-label="İhale">
        <span>İhale ver</span>
        {[8, 9, 10, 11, 12, 13].map((bid) => <button type="button" key={bid} className="secondary-button"
          disabled={!canAct || bid <= (game.highestBid ?? 0)} onClick={() => onBid(bid)}>{bid}</button>)}
        <button type="button" className="secondary-button" disabled={!canAct} onClick={() => onBid(null)}>Pas</button>
      </div>}
      {game.phase === 'trump' && <div className="batak-actions" aria-label="Koz seçimi">
        <span>Koz seç</span>
        {suits.map((suit) => <button type="button" className={`secondary-button ${suit.id}`} key={suit.id}
          disabled={!canAct} onClick={() => onChooseTrump(suit.id)}>{suit.symbol} {suit.name}</button>)}
      </div>}
      {game.phase === 'roundFinished' && <div className="batak-actions">
        <button type="button" className="primary-button" disabled={!connected || busy} onClick={onAdvance}>Sonraki el</button>
      </div>}
    </>}
  </section>
}
