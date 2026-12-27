import { Avatar } from '../lib/Avatar'
import type { Member } from '../lib/types'
import { GameInfo } from './GameInfo'
import './TeamPistiTable.css'

export type PistiCard = { id: string; suit: 'clubs' | 'diamonds' | 'hearts' | 'spades'; rank: number }
export type PistiView = {
  round: number
  phase: 'playing' | 'finished'
  players: { accountId: string; cardCount: number }[]
  turn: string
  teamScores: [number, number]
  captured: [number, number]
  playerScores?: number[]
  playerCaptured?: number[]
  stockCount: number
  pile: (PistiCard | null)[]
  hand: PistiCard[]
  lastCapture: { team: number; points: number; pisti: boolean } | null
}

type Props = {
  game: PistiView
  members: Member[]
  myAccountId?: string | null
  connected: boolean
  canStart?: boolean
  onPlay: (cardId: string) => void
  onNewGame: () => void
}

const suits = [
  { id: 'spades', symbol: '♠', name: 'Maça' }, { id: 'hearts', symbol: '♥', name: 'Kupa' },
  { id: 'diamonds', symbol: '♦', name: 'Karo' }, { id: 'clubs', symbol: '♣', name: 'Sinek' },
] as const

function PlayingCard({ card }: { card: PistiCard }) {
  const suit = suits.find((item) => item.id === card.suit)!
  const rank = ({ 1: 'A', 11: 'J', 12: 'Q', 13: 'K' } as Record<number, string>)[card.rank] ?? card.rank
  return <span className={`pisti-card-face ${card.suit}`} aria-hidden="true">
    <span>{rank}<small>{suit.symbol}</small></span><strong>{suit.symbol}</strong>
  </span>
}

export function TeamPistiTable({ game, members, myAccountId, connected, canStart = false, onPlay, onNewGame }: Props) {
  const playerIndex = game.players.findIndex((player) => player.accountId === myAccountId)
  const twoPlayer = game.players.length === 2
  const threePlayer = game.players.length === 3
  const bestScore = game.playerScores?.length ? Math.max(...game.playerScores) : null
  const scoreWinners = game.playerScores?.map((score, index) => score === bestScore ? index : -1)
    .filter((index) => index >= 0) ?? []
  const canPlay = connected && playerIndex >= 0 && game.turn === myAccountId && game.phase === 'playing'
  const nameFor = (id: string) => members.find((member) => member.accountId === id)?.displayName ??
    `Oyuncu ${game.players.findIndex((player) => player.accountId === id) + 1}`
  return <section className="pisti-game" aria-label={threePlayer ? 'Üç kişilik Pişti' : 'Eşli Pişti'}>
    <header className="pisti-heading">
      <div><p className="pisti-eyebrow">{threePlayer ? '3 OYUNCU · BİREYSEL PİŞTİ' :
        twoPlayer ? '2 OYUNCU · İKİLİ PİŞTİ' : '4 OYUNCU · TAKIMLI PİŞTİ'}</p><h2>{threePlayer ? 'Pişti' : 'Eşli Pişti'}</h2>
        <span>{game.phase === 'finished'
          ? threePlayer && scoreWinners.length === 1
            ? `${nameFor(game.players[scoreWinners[0]].accountId)} kazandı`
            : threePlayer ? 'Oyun berabere bitti' : 'Oyun tamamlandı'
          : `${nameFor(game.turn)} oynuyor${canPlay ? ' · Sıra sende' : ''}`}</span></div>
      <div className={`pisti-score${threePlayer ? ' pisti-score-individual' : ''}`}>
        {threePlayer ? game.players.map((player, index) => <div key={player.accountId}>
          <small>{nameFor(player.accountId)}</small><strong>{game.playerScores?.[index] ?? 0}</strong>
        </div>) : <>
          <div><small>TAKIM 1</small><strong>{game.teamScores[0]}</strong></div><b>:</b>
          <div><small>TAKIM 2</small><strong>{game.teamScores[1]}</strong></div>
        </>}
      </div>
      <GameInfo game="pisti" />
    </header>
    <div className="pisti-round-info"><span>EL <strong>{game.round}</strong></span><span>DESTE <strong>{game.stockCount}</strong></span>
      <span>{threePlayer ? 'ALINAN KARTLAR' : 'ALINAN KART'} <strong>{threePlayer
        ? game.playerCaptured?.join(' – ') ?? '0 – 0 – 0'
        : `${game.captured[0]} – ${game.captured[1]}`}</strong></span></div>
    <div className="pisti-arena">
      {game.players.map((player, index) => {
        const member = members.find((item) => item.accountId === player.accountId)
        const position = twoPlayer ? ((index - Math.max(playerIndex, 0) + 2) % 2) * 2 :
          (index - Math.max(playerIndex, 0) + 4) % 4
        return <div key={player.accountId} className={`pisti-player seat-${position}${player.accountId === game.turn && game.phase === 'playing' ? ' active' : ''}`}>
          {member ? <Avatar avatarId={member.avatarId} name={member.displayName} className="pisti-avatar" /> :
            <span className="pisti-avatar placeholder">?</span>}
          <div><strong>{nameFor(player.accountId)}{player.accountId === myAccountId ? ' (sen)' : ''}</strong>
            <span>{threePlayer ? `Puan: ${game.playerScores?.[index] ?? 0}` : `Takım ${index % 2 + 1}`} · {player.cardCount} kart</span></div>
        </div>
      })}
      <div className="pisti-play-area">
        <div className="pisti-deck" aria-label={`Destede ${game.stockCount} kart`}>
          <div className="pisti-card-back"><span>♠</span><strong>PİŞTİ</strong><small>♥ ♦ ♣</small></div>
          <span>{game.stockCount} kart</span>
        </div>
        <div className="pisti-pile" aria-label="Ortadaki kartlar">
          <span className="pisti-table-mark">PİŞTİ</span>
          {game.pile.slice(-4).map((card, index) =>
            <span className="pisti-pile-card" key={card?.id ?? `hidden-${index}`} style={{ transform: `translate(${index * 7}px, ${-index * 3}px) rotate(${index % 2 ? 3 : -2}deg)` }}>
              {card ? <PlayingCard card={card} /> : <span className="pisti-card-back pisti-pile-back" aria-label="Kapalı kart" />}</span>)}
          {!game.pile.length && <span className="pisti-empty-pile">Kartı ortaya bırak</span>}
          {game.lastCapture?.pisti && <span className="pisti-flash">PİŞTİ! +10</span>}
        </div>
        <div className="pisti-team-capture">{threePlayer
          ? game.players.map((player, index) => <span key={player.accountId}>{nameFor(player.accountId)}
            <strong>{game.playerScores?.[index] ?? 0} puan</strong></span>)
          : <><span>Takım 1 <strong>{game.teamScores[0]}</strong></span>
            <span>Takım 2 <strong>{game.teamScores[1]}</strong></span></>}</div>
      </div>
    </div>
    {playerIndex >= 0 && <div className="pisti-hand-area">
      <div className="pisti-hand-label"><div><strong>Kartların</strong><small>Ortadakiyle aynı sayıyı veya valeyi atıp kartları al.</small></div><span>{game.hand.length} kart</span></div>
      <div className="pisti-hand-scroll"><div className="pisti-hand">{game.hand.map((card) =>
        <button type="button" className="pisti-hand-card" key={card.id} aria-label={`${card.rank} ${card.suit}`}
          disabled={!canPlay} onClick={() => onPlay(card.id)}><PlayingCard card={card} /></button>)}</div></div>
    </div>}
    {game.phase === 'finished' && canStart && <button type="button" className="primary-button" disabled={!connected} onClick={onNewGame}>Yeni oyun</button>}
  </section>
}
