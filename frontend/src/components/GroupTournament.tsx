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
  onPrepare: () => Promise<void | undefined>
  onStart: () => Promise<void | undefined>
  onDismiss?: () => void
  hidden?: boolean
  onWatch: (id: string) => Promise<void | undefined>
  onRoll: (id: string) => Promise<void | undefined>
  onMove: (id: string, from: number, to: number, die: number) => Promise<void | undefined>
  onFlip: (id: string, index: number) => Promise<void | undefined>
}

export function GroupTournament({ game, mode, tournament, members, myAccountId, canManage, connected, inVoiceSeat = true, pairInProgress = false, serverOffset,
  onMode, onJoin, onPrepare, onStart, onDismiss, hidden = false, onWatch, onRoll, onMove, onFlip }: Props) {
  const drag = useRef<{ x: number; left: number; moved: boolean } | null>(null)
  const suppressClick = useRef(false)
  const watchSwipe = useRef<{ x: number; y: number } | null>(null)
  const watchBusy = useRef(false)
  const selected = tournament?.players.some((player) => player.accountId === myAccountId) ?? false
  const currentRound = tournament?.rounds.at(-1)
  const active = currentRound?.matches.find((match) => !match.finished &&
    (match.first.accountId === myAccountId || match.second?.accountId === myAccountId))
  const watching = currentRound?.matches.find((match) => match.id === tournament?.watchingMatch)
  const canPlay = Boolean(connected && active?.id && active.id === tournament?.watchingMatch)
  const matchId = tournament?.watchingMatch
  const watchableMatches = currentRound?.matches.filter((match) => match.id !== null) ?? []
  const watchingIndex = watchableMatches.findIndex((match) => match.id === matchId)
  const canBrowse = !active && watchingIndex >= 0 && watchableMatches.length > 1
  const isPairBackgammonPlaying = game === 'backgammon' && mode === 'pair'
  const isTournamentBackgammonPlaying = game === 'backgammon' && Boolean(active?.id && active.id === matchId &&
    tournament?.backgammon?.winner === null)
  const standing = tournament ? [...tournament.players].sort((a, b) =>
    (tournament.points[b.accountId] ?? 0) - (tournament.points[a.accountId] ?? 0) || a.displayName.localeCompare(b.displayName, 'tr')) : []
  const invoke = (action: () => Promise<void | undefined>) => { void action().catch(() => undefined) }
  const browseMatch = (direction: -1 | 1) => {
    const target = watchableMatches[watchingIndex + direction]?.id
    if (!connected || !canBrowse || !target || watchBusy.current) return
    watchBusy.current = true
    invoke(async () => {
      try { await onWatch(target) }
      finally { watchBusy.current = false }
    })
  }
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
  return <section className={`group-tournament${game === 'backgammon' ? ' is-backgammon-popup' : ''}${hidden ? ' is-hidden' : ''}${isPairBackgammonPlaying ? ' is-pair-backgammon-playing' : ''}${isTournamentBackgammonPlaying ? ' is-tournament-backgammon-playing' : ''}`}
    role={game === 'backgammon' && !isPairBackgammonPlaying ? 'dialog' : undefined}
    aria-label={`${game === 'backgammon' ? 'Tavla' : 'Eşini Bul'} oyun modu`}>
    <header className="tournament-header"><div><p>OYUN ODASI</p><h2>{game === 'backgammon' ? 'Tavla' : 'Eşini Bul'}</h2></div>
      <span>{connected ? '● Bağlı' : '○ Bağlantı bekleniyor'}</span>
      {game === 'backgammon' && onDismiss && <button type="button" onClick={onDismiss} aria-label="Odaya dön">×</button>}</header>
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
          onClick={() => invoke(game === 'backgammon' && !tournament?.preparedMatches ? onPrepare : onStart)}>
          {game === 'backgammon' && !tournament?.preparedMatches ? 'Eşleşmeleri hazırla' : 'Turnuvayı başlat'}</button>}
        {!myAccountId && !tournament?.started && <small>Katılmak için üye hesabı gerekli.</small>}
        {myAccountId && !inVoiceSeat && !tournament?.started && <small>Katılmak için ses koltuğuna otur.</small>}
      </div></div>
      {tournament && <>
        {!tournament.started && <div className="tournament-roster" aria-label="Turnuva katılımcıları"><strong>Katılımcılar · {tournament.players.length}/16</strong>
          <div>{tournament.players.map((player) => <span key={player.accountId}><Avatar avatarId={player.avatarId} name={player.displayName} className="tournament-avatar" />{player.displayName}</span>)}</div></div>}
        {!tournament.started && tournament.preparedMatches && <section className="tournament-prepared" aria-label="Hazırlanan eşleşmeler">
          <h3>Hazırlanan eşleşmeler</h3>
          {tournament.preparedMatches.map((match, index) => <p key={index}>{match.first.displayName} – {match.second?.displayName ?? 'Bay geçti'}</p>)}
          <small>Başlatıldığında tüm maçlar aynı anda başlar.</small>
        </section>}
        {tournament.mode === 'league' && tournament.started && <section className="tournament-standings"><h3>Puan durumu</h3>
          <ol>{standing.map((player) => <li key={player.accountId}><span>{player.displayName}{tournament.forfeited.includes(player.accountId) ? ' · çekildi' : ''}</span><strong>{tournament.points[player.accountId] ?? 0} puan</strong></li>)}</ol></section>}
        {tournament.rounds.length > 0 && <section className="tournament-bracket"><div className="tournament-section-heading"><div><p>MAÇLAR</p><h3>Turnuva yolculuğu</h3></div><small>← Sola/sağa kaydır · maçı seçerek izle →</small></div>
          {active && <p className="tournament-notice">Kendi maçın bitene kadar diğer maçları izleyemezsin.</p>}
          <div className="tournament-scroll" role="region" aria-label="Turnuva turları, sola ve sağa kaydırılabilir" tabIndex={0}
            onPointerDown={(event) => { if (event.pointerType === 'mouse') { drag.current = { x: event.clientX, left: event.currentTarget.scrollLeft, moved: false }; suppressClick.current = false } }}
            onPointerMove={(event) => { if (!drag.current) return; const delta = event.clientX - drag.current.x; if (Math.abs(delta) > 5) { drag.current.moved = true; event.currentTarget.setPointerCapture(event.pointerId); event.currentTarget.scrollLeft = drag.current.left - delta } }}
            onPointerUp={() => {
              suppressClick.current = Boolean(drag.current?.moved)
              drag.current = null
              if (suppressClick.current) window.setTimeout(() => { suppressClick.current = false }, 0)
            }}
            onClickCapture={(event) => { if (suppressClick.current) { event.preventDefault(); event.stopPropagation(); suppressClick.current = false } }}
            onPointerCancel={() => { drag.current = null }}>
            {tournament.rounds.map((round) => <div className="tournament-round" key={round.number}>
              <h4>{round.number}. Tur <span>{round.phase}</span></h4>
              <div className="tournament-round-matches" role="region"
                aria-label={`${round.number}. Tur maçları, sola ve sağa kaydırılabilir`} tabIndex={0}>
                {round.matches.map((match, index) => {
                  const watchable = round === currentRound && Boolean(match.id) && (!active || active.id === match.id)
                  return <button type="button" className={`tournament-match${match.id && match.id === matchId ? ' is-selected' : ''}`} key={match.id ?? index}
                    disabled={!connected || !watchable} aria-pressed={Boolean(match.id && match.id === matchId)}
                    aria-label={`${match.first.displayName}${isLoser(match, match.first) ? ' (kaybetti)' : ''} - ${match.second?.displayName ?? 'bay'}${isLoser(match, match.second) ? ' (kaybetti)' : ''}${watchable ? ' maçını izle' : ''}`}
                    onClick={() => { if (match.id) invoke(() => onWatch(match.id!)) }}>
                    {renderPlayer(match, 'first', 0)}<span className="tournament-match-divider">{match.finished ? 'TAMAMLANDI' : 'VS'}</span>{renderPlayer(match, 'second', 1)}</button>
                })}
              </div>
            </div>)}
          </div></section>}
        {watching && matchId && (tournament.backgammon || tournament.memoryMatch) && <section
          className={`tournament-watch${canBrowse ? ' is-swipeable' : ''}`} aria-label="Seçilen maç"
          onTouchStart={(event) => {
            if (!canBrowse) return
            event.stopPropagation()
            watchSwipe.current = event.touches.length === 1
              ? { x: event.touches[0].clientX, y: event.touches[0].clientY } : null
          }}
          onTouchEnd={(event) => {
            if (!canBrowse) return
            event.stopPropagation()
            const start = watchSwipe.current
            watchSwipe.current = null
            if (!start || event.touches.length || event.changedTouches.length !== 1) return
            const dx = event.changedTouches[0].clientX - start.x
            const dy = event.changedTouches[0].clientY - start.y
            if (Math.abs(dx) >= 60 && Math.abs(dx) > Math.abs(dy) * 1.5) browseMatch(dx < 0 ? 1 : -1)
          }}
          onTouchCancel={(event) => { if (canBrowse) event.stopPropagation(); watchSwipe.current = null }}>
          <h3>{canPlay ? 'Senin maçın' : 'Maçı izliyorsun'} · {watching.first.displayName} – {watching.second?.displayName}</h3>
          {canBrowse && <nav className="tournament-watch-navigation" aria-label="İzlenen maçlar">
            <button type="button" disabled={!connected || watchingIndex === 0} onClick={() => browseMatch(-1)}
              aria-label="Önceki maçı izle">←</button>
            <span>Maçları değiştirmek için sola veya sağa kaydır <strong>{watchingIndex + 1} / {watchableMatches.length}</strong></span>
            <button type="button" disabled={!connected || watchingIndex === watchableMatches.length - 1} onClick={() => browseMatch(1)}
              aria-label="Sonraki maçı izle">→</button>
          </nav>}
          {tournament.backgammon && game === 'backgammon' && <Backgammon key={matchId} game={tournament.backgammon} members={members} myAccountId={myAccountId}
            tournamentPlayers={tournament.players} connected={canPlay} onStart={async () => undefined}
            onClose={onDismiss}
            onRoll={() => canPlay ? onRoll(matchId) : Promise.resolve()} onMove={(from, to, die) => canPlay ? onMove(matchId, from, to, die) : Promise.resolve()} />}
          {tournament.memoryMatch && game === 'memory-match' && <MemoryMatch key={matchId} game={tournament.memoryMatch} members={members} myAccountId={myAccountId}
            tournamentPlayers={tournament.players} connected={canPlay} serverOffset={serverOffset} onStart={async () => undefined}
            onFlip={(index) => canPlay ? onFlip(matchId, index) : Promise.resolve()} />}
        </section>}
      </>}
    </>}
  </section>
}
