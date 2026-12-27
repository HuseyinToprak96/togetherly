import { useRef } from 'react'
import type { GroupTwoPlayerMode, Member, TournamentMatch, TournamentView } from '../lib/types'
import { Avatar } from '../lib/Avatar'
import { Backgammon } from './Backgammon'
import { MemoryMatch } from './MemoryMatch'
import './GroupTournament.css'

type Props = {
  game: 'backgammon' | 'memory-match'
  mode: GroupTwoPlayerMode | null
  tournament: TournamentView | null
  members: Member[]
  myAccountId: string | null
  canManage: boolean
  connected: boolean
  inVoiceSeat?: boolean
  pairInProgress?: boolean
  serverOffset: number
  onMode: (mode: GroupTwoPlayerMode) => Promise<void | undefined>
  onJoin: (join: boolean) => Promise<void | undefined>
  onStart: () => Promise<void | undefined>
  onWatch: (id: string) => Promise<void | undefined>
  onRoll: (id: string) => Promise<void | undefined>
  onMove: (id: string, from: number, to: number, die: number) => Promise<void | undefined>
  onFlip: (id: string, index: number) => Promise<void | undefined>
}

export function GroupTournament({ game, mode, tournament, members, myAccountId, canManage, connected, inVoiceSeat = true, pairInProgress = false, serverOffset,
  onMode, onJoin, onStart, onWatch, onRoll, onMove, onFlip }: Props) {
  const drag = useRef<{ x: number; left: number; moved: boolean } | null>(null)
  const suppressClick = useRef(false)
  const selected = tournament?.players.some((player) => player.accountId === myAccountId) ?? false
  const currentRound = tournament?.rounds.at(-1)
  const active = currentRound?.matches.find((match) => !match.finished &&
    (match.first.accountId === myAccountId || match.second?.accountId === myAccountId))
  const watching = currentRound?.matches.find((match) => match.id === tournament?.watchingMatch)
  const canPlay = Boolean(connected && active?.id && active.id === tournament?.watchingMatch)
  const matchId = tournament?.watchingMatch
  const standing = tournament ? [...tournament.players].sort((a, b) =>
    (tournament.points[b.accountId] ?? 0) - (tournament.points[a.accountId] ?? 0) || a.displayName.localeCompare(b.displayName, 'tr')) : []
  const invoke = (action: () => Promise<void | undefined>) => { void action().catch(() => undefined) }
  const isLoser = (match: TournamentMatch, player: TournamentMatch['second']) =>
    Boolean(player && match.finished && (match.winner
      ? match.winner !== player.accountId
      : tournament?.forfeited.includes(player.accountId)))
  const renderPlayer = (match: TournamentMatch, side: 'first' | 'second', index: number) => {
    const player = match[side]
    const lost = isLoser(match, player)
    return <span className={`tournament-player${lost ? ' is-loser' : ''}`}>
      {player ? <><span className="tournament-avatar-frame">
        <Avatar avatarId={player.avatarId} name={player.displayName} className="tournament-avatar" />
        {lost && <span className="tournament-defeat-mark" role="img" aria-label="Maçı kaybetti" />}
      </span>
        <strong>{player.displayName}</strong>
        <em>{match.wins[index] ?? 0}</em></> : <strong>Bay geçti</strong>}
    </span>
  }
  return <section className="group-tournament" aria-label={`${game === 'backgammon' ? 'Tavla' : 'Eşini Bul'} oyun modu`}>
    <header className="tournament-header"><div><p>OYUN ODASI</p><h2>{game === 'backgammon' ? 'Tavla' : 'Eşini Bul'}</h2></div>
      <span>{connected ? '● Bağlı' : '○ Bağlantı bekleniyor'}</span></header>
    <div className="tournament-modes" aria-label="Oyun modu">
      {([['pair', 'İki kişilik oyna'], ['elimination', 'Turnuva']] as const).map(([value, label]) =>
        <button key={value} type="button" aria-pressed={value === 'pair' ? mode === 'pair' : mode === 'league' || mode === 'elimination'}
          disabled={!connected || !canManage || pairInProgress || Boolean(tournament?.started && !tournament.finished)}
          onClick={() => { if (value === 'pair' ? mode !== 'pair' : mode !== 'league' && mode !== 'elimination') invoke(() => onMode(value)) }}>{label}</button>)}
    </div>
    {mode && mode !== 'pair' && <div className="tournament-modes" aria-label="Turnuva biçimi">
      {([['league', 'Lig'], ['elimination', 'Eleme']] as const).map(([value, label]) =>
        <button key={value} type="button" aria-pressed={mode === value}
          disabled={!connected || !canManage || Boolean(tournament?.started && !tournament.finished)}
          onClick={() => { if (mode !== value) invoke(() => onMode(value)) }}>{label}</button>)}
    </div>}
    {!canManage && !mode && <p>Oyun modunu oda sahibi veya moderatör seçer.</p>}
    {mode && mode !== 'pair' && <>
      <div className="tournament-intro"><div><p className="tournament-kicker">{mode === 'league' ? 'LİG TURNUVASI' : 'ELEME TURNUVASI'}</p>
        <h3>{tournament?.finished ? 'Turnuva tamamlandı' : tournament?.started ? 'Turnuva devam ediyor' : 'Turnuvaya katıl'}</h3>
        <p>3–16 oyuncu · {game === 'memory-match' ? '2 galibiyete ulaşan kazanır; beraberlikler tekrarlanır.' : 'Her turdaki maçlar tamamlanınca sıradaki tur başlar.'}</p>
        {tournament?.champion && <p className="tournament-champion">🏆 Şampiyon: {tournament.players.find((p) => p.accountId === tournament.champion)?.displayName ?? 'Oyuncu'}</p>}
        {tournament?.nextRoundAt && !tournament.finished && <p role="status">Sıradaki tur hazırlanıyor…</p>}
      </div><div className="tournament-actions">
        {!tournament?.started && <button type="button" disabled={!connected || !myAccountId || !inVoiceSeat || (!selected && (tournament?.players.length ?? 0) >= 16)}
          onClick={() => invoke(() => onJoin(!selected))}>{selected ? 'Katılımdan ayrıl' : 'Turnuvaya katıl'}</button>}
        {!tournament?.started && canManage && <button type="button" disabled={!connected || (tournament?.players.length ?? 0) < 3 || (tournament?.players.length ?? 0) > 16}
          onClick={() => invoke(onStart)}>Turnuvayı başlat</button>}
        {!myAccountId && !tournament?.started && <small>Katılmak için üye hesabı gerekli.</small>}
        {myAccountId && !inVoiceSeat && !tournament?.started && <small>Katılmak için ses koltuğuna otur.</small>}
      </div></div>
      {tournament && <>
        {!tournament.started && <div className="tournament-roster" aria-label="Turnuva katılımcıları"><strong>Katılımcılar · {tournament.players.length}/16</strong>
          <div>{tournament.players.map((player) => <span key={player.accountId}><Avatar avatarId={player.avatarId} name={player.displayName} className="tournament-avatar" />{player.displayName}</span>)}</div></div>}
        {tournament.mode === 'league' && tournament.started && <section className="tournament-standings"><h3>Puan durumu</h3>
          <ol>{standing.map((player) => <li key={player.accountId}><span>{player.displayName}{tournament.forfeited.includes(player.accountId) ? ' · çekildi' : ''}</span><strong>{tournament.points[player.accountId] ?? 0} puan</strong></li>)}</ol></section>}
        {tournament.rounds.length > 0 && <section className="tournament-bracket"><div className="tournament-section-heading"><div><p>MAÇLAR</p><h3>Turnuva yolculuğu</h3></div><small>Kaydır veya sürükle · maçı seçerek izle</small></div>
          {active && <p className="tournament-notice">Kendi maçın bitene kadar diğer maçları izleyemezsin.</p>}
          <div className="tournament-scroll" role="region" aria-label="Turnuva maçları, yatay kaydırılabilir" tabIndex={0}
            onPointerDown={(event) => { if (event.pointerType === 'mouse') { drag.current = { x: event.clientX, left: event.currentTarget.scrollLeft, moved: false }; suppressClick.current = false } }}
            onPointerMove={(event) => { if (!drag.current) return; const delta = event.clientX - drag.current.x; if (Math.abs(delta) > 5) { drag.current.moved = true; event.currentTarget.setPointerCapture(event.pointerId); event.currentTarget.scrollLeft = drag.current.left - delta } }}
            onPointerUp={() => {
              suppressClick.current = Boolean(drag.current?.moved)
              drag.current = null
              if (suppressClick.current) window.setTimeout(() => { suppressClick.current = false }, 0)
            }}
            onClickCapture={(event) => { if (suppressClick.current) { event.preventDefault(); event.stopPropagation(); suppressClick.current = false } }}
            onPointerCancel={() => { drag.current = null }}>
            {tournament.rounds.map((round) => <div className="tournament-round" key={round.number}><h4>{round.number}. Tur <span>{round.phase}</span></h4>
              {round.matches.map((match, index) => {
                const watchable = round === currentRound && Boolean(match.id) && (!active || active.id === match.id)
                return <button type="button" className={`tournament-match${match.id && match.id === matchId ? ' is-selected' : ''}`} key={match.id ?? index}
                  disabled={!connected || !watchable} aria-pressed={Boolean(match.id && match.id === matchId)}
                  aria-label={`${match.first.displayName}${isLoser(match, match.first) ? ' (kaybetti)' : ''} - ${match.second?.displayName ?? 'bay'}${isLoser(match, match.second) ? ' (kaybetti)' : ''}${watchable ? ' maçını izle' : ''}`}
                  onClick={() => { if (match.id) invoke(() => onWatch(match.id!)) }}>
                  {renderPlayer(match, 'first', 0)}<span className="tournament-match-divider">{match.finished ? 'TAMAMLANDI' : 'VS'}</span>{renderPlayer(match, 'second', 1)}</button>
              })}</div>)}
          </div></section>}
        {watching && matchId && (tournament.backgammon || tournament.memoryMatch) && <section className="tournament-watch" aria-label="Seçilen maç">
          <h3>{canPlay ? 'Senin maçın' : 'Maçı izliyorsun'} · {watching.first.displayName} – {watching.second?.displayName}</h3>
          {tournament.backgammon && game === 'backgammon' && <Backgammon key={matchId} game={tournament.backgammon} members={members} myAccountId={myAccountId}
            tournamentPlayers={tournament.players} connected={canPlay} onStart={async () => undefined}
            onRoll={() => canPlay ? onRoll(matchId) : Promise.resolve()} onMove={(from, to, die) => canPlay ? onMove(matchId, from, to, die) : Promise.resolve()} />}
          {tournament.memoryMatch && game === 'memory-match' && <MemoryMatch key={matchId} game={tournament.memoryMatch} members={members} myAccountId={myAccountId}
            tournamentPlayers={tournament.players} connected={canPlay} serverOffset={serverOffset} onStart={async () => undefined}
            onFlip={(index) => canPlay ? onFlip(matchId, index) : Promise.resolve()} />}
        </section>}
      </>}
    </>}
  </section>
}
