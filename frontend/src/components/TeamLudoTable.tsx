import { Avatar } from '../lib/avatars'
import type { Member } from '../lib/types'
import { GameInfo } from './GameInfo'
import './TeamLudoTable.css'

export type LudoPlayerView = {
  accountId: string
  color: 'coral' | 'blue' | 'green' | 'gold'
  tokensHome: number
  tokensFinished: number
  tokens: number[]
}

export type TeamLudoView = {
  players: LudoPlayerView[]
  turn: string
  teamScores: [number, number]
  die: number | null
  phase: 'rolling' | 'moving' | 'finished'
  legalTokens: number[]
  lastMove?: string | null
}

type Props = {
  game: TeamLudoView
  members: Member[]
  myAccountId?: string | null
  connected: boolean
  onRoll: () => void
  onMove: (token: number) => void
}

const colors = {
  coral: { fill: '#e65e55', label: 'Kırmızı' },
  blue: { fill: '#5686e8', label: 'Mavi' },
  green: { fill: '#4aa878', label: 'Yeşil' },
  gold: { fill: '#e4ad43', label: 'Sarı' },
} as const

const trackCoordinates: [number, number][] = [
  ...[5, 4, 3, 2, 1, 0].map((row) => [43.5, 3 + row * 6.5] as [number, number]),
  [50, 3], [56.5, 3], ...[1, 2, 3, 4, 5].map((row) => [56.5, 3 + row * 6.5] as [number, number]),
  ...[0, 1, 2, 3, 4, 5].map((column) => [63 + column * 6.8, 43.5] as [number, number]),
  [97, 50], [97, 56.5], ...[4, 3, 2, 1, 0].map((column) => [63 + column * 6.8, 56.5] as [number, number]),
  ...[0, 1, 2, 3, 4, 5].map((row) => [56.5, 63 + row * 6.8] as [number, number]),
  [50, 97], [43.5, 97], ...[4, 3, 2, 1, 0].map((row) => [43.5, 63 + row * 6.8] as [number, number]),
  ...[5, 4, 3, 2, 1, 0].map((column) => [35.5 - column * 6.5, 56.5] as [number, number]),
  [3, 50], [3, 43.5], ...[1, 2, 3, 4, 5].map((column) => [3 + column * 6.5, 43.5] as [number, number]),
]
const homeLanes: [number, number][][] = [
  [[43.5, 38], [46.5, 38], [50, 38], [53.5, 38], [56.5, 38]],
  [[62, 43.5], [62, 46.5], [62, 50], [62, 53.5], [62, 56.5]],
  [[56.5, 62], [53.5, 62], [50, 62], [46.5, 62], [43.5, 62]],
  [[38, 56.5], [38, 53.5], [38, 50], [38, 46.5], [38, 43.5]],
]

export function TeamLudoTable({ game, members, myAccountId, connected, onRoll, onMove }: Props) {
  const myIndex = game.players.findIndex((player) => player.accountId === myAccountId)
  const active = game.players.find((player) => player.accountId === game.turn)
  const isMyTurn = connected && game.turn === myAccountId
  const nameFor = (id: string) => members.find((member) => member.accountId === id)?.displayName ?? 'Oyuncu'
  return <section className="teamludo-game" aria-label="Takım Ludo">
    <header className="teamludo-header">
      <div><p className="teamludo-eyebrow">4 OYUNCU · EŞLİ MASA OYUNU</p><h2>Takım Ludo</h2>
        <span>{game.phase === 'finished' ? 'Oyun tamamlandı' : `${nameFor(game.turn)} oynuyor${isMyTurn ? ' · Sıra sende' : ''}`}</span></div>
      <div className="teamludo-score"><div><small>TAKIM 1</small><strong>{game.teamScores[0]}</strong></div><b>:</b><div><small>TAKIM 2</small><strong>{game.teamScores[1]}</strong></div></div>
      <GameInfo game="ludo" />
    </header>
    <div className="teamludo-layout">
      <div className="teamludo-board" role="img" aria-label="Dört renkli Ludo oyun tahtası">
        <div className="teamludo-home coral"><strong>KIRMIZI</strong><div><i/><i/><i/><i/></div></div>
        <div className="teamludo-home blue"><strong>MAVİ</strong><div><i/><i/><i/><i/></div></div>
        <div className="teamludo-home green"><strong>YEŞİL</strong><div><i/><i/><i/><i/></div></div>
        <div className="teamludo-home gold"><strong>SARI</strong><div><i/><i/><i/><i/></div></div>
        <div className="teamludo-track track-top">{Array.from({ length: 15 }, (_, i) => <i key={i} className={i === 7 ? 'safe' : ''}/>)}</div>
        <div className="teamludo-track track-right">{Array.from({ length: 15 }, (_, i) => <i key={i} className={i === 7 ? 'safe' : ''}/>)}</div>
        <div className="teamludo-track track-bottom">{Array.from({ length: 15 }, (_, i) => <i key={i} className={i === 7 ? 'safe' : ''}/>)}</div>
        <div className="teamludo-track track-left">{Array.from({ length: 15 }, (_, i) => <i key={i} className={i === 7 ? 'safe' : ''}/>)}</div>
        <div className="teamludo-center"><span/><span/><span/><span/></div>
        {game.players.map((player, index) => {
          const color = colors[player.color]
          const count = player.tokensHome + player.tokensFinished
          return <div key={player.accountId} className={`teamludo-player seat-${(index - Math.max(myIndex, 0) + 4) % 4}${player.accountId === game.turn ? ' active' : ''}`}>
            {members.find((member) => member.accountId === player.accountId) ? <Avatar
              avatarId={members.find((member) => member.accountId === player.accountId)!.avatarId}
              name={nameFor(player.accountId)} className="teamludo-avatar"/> : <span className="teamludo-avatar">?</span>}
            <div><strong>{nameFor(player.accountId)}{player.accountId === myAccountId ? ' (sen)' : ''}</strong>
              <span><i style={{ backgroundColor: color.fill }}/>{color.label} · {count}/4 evde</span></div>
          </div>
        })}
        <div className="teamludo-pieces" aria-hidden="true">
          {game.players.flatMap((player, playerIndex) => player.tokens.map((progress, tokenIndex) => {
            if (progress < 0) return null
            const position = progress >= 57
              ? [50 + (playerIndex % 2 ? 3 : -3) + (tokenIndex % 2 ? 1 : -1), 50 + (playerIndex > 1 ? 3 : -3) + (tokenIndex > 1 ? 1 : -1)]
              : progress >= 52
                ? homeLanes[playerIndex][progress - 52]
                : trackCoordinates[(playerIndex * 13 + progress) % trackCoordinates.length]
            return <b key={`${player.accountId}-${tokenIndex}`} className={`piece ${player.color}`}
              style={{ left: `${position[0]}%`, top: `${position[1]}%` }}>●</b>
          }))}
        </div>
      </div>
      <aside className="teamludo-controls">
        <div className={`teamludo-die${game.die ? ' rolled' : ''}`} aria-label={game.die ? `Zar ${game.die}` : 'Zar atılmadı'}>
          {game.die ? <strong>{['⚀', '⚁', '⚂', '⚃', '⚄', '⚅'][game.die - 1]}</strong> : <strong>?</strong>}
        </div>
        <strong>{game.phase === 'moving' ? 'Taşını seç' : game.phase === 'finished' ? 'Oyun bitti' : 'Zarını at'}</strong>
        {game.phase === 'moving' && game.legalTokens.map((token) =>
          <button key={token} type="button" className="teamludo-token-choice" disabled={!isMyTurn} onClick={() => onMove(token)}>
            {token + 1}. taşı oynat
          </button>)}
        <button type="button" className="primary-button" disabled={!isMyTurn || game.phase !== 'rolling'} onClick={onRoll}>Zar at</button>
        <small>{game.lastMove ?? (active ? `${nameFor(active.accountId)} zar bekliyor` : 'Sıra bekleniyor')}</small>
      </aside>
    </div>
  </section>
}
