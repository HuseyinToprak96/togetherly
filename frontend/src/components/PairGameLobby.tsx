import { useEffect, useState } from 'react'
import type { GameId } from '../lib/games'
import type { Member, RoomPairGameQueue, RoomPairGameView } from '../lib/types'
import { getPairGamePlayerStats } from '../lib/api'
import type { PairGamePlayerStats } from '../lib/api'
import { Avatar } from '../lib/Avatar'
import { useAppName } from '../lib/appIdentity'
import { GameIcon } from './GameIcon'
import './PairGameLobby.css'

type Props = {
  game: 'backgammon' | 'memory-match'
  members: Member[]
  myAccountId: string | null
  participantAccountIds: string[]
  queue: RoomPairGameQueue | null
  table: RoomPairGameView | null
  waitingPlayers: Record<string, number>
  availableGames: GameId[]
  connected: boolean
  onSelectGame: (game: GameId) => Promise<void>
  onJoinSeat: (join: boolean) => Promise<void>
  onStart: () => Promise<void>
  onStartLocal: () => Promise<void>
  onReady: (ready: boolean) => Promise<void>
  onRematch: () => Promise<void>
  serverOffset: number
  onCancelQueue: () => Promise<void>
  friendRequestsEnabled: boolean
  friendIds: string[]
  outgoingFriendIds: string[]
  friendRequestBusy: string | null
  friendsLoaded: boolean
  onAddFriend: (accountId: string) => void
  onClose: () => void
  hidden?: boolean
  activeMatches?: PairGameMatchListItem[]
}

export type PairGameMatchListItem = {
  id: string
  game: 'backgammon' | 'memory-match'
  players: { id: string; name: string; avatarId: string | null }[]
  roundWins: number[]
  started: boolean
  countdown: number | null
  matchFinished: boolean
}

export function PairGameMatchList({ matches }: { matches: PairGameMatchListItem[] }) {
  if (matches.length === 0) return null
  return <section className="pair-match-list" aria-label="Aktif VS maçları">
    <header>
      <p>CANLI VS</p>
      <strong>{matches.length} maç</strong>
    </header>
    <div className="pair-match-list-scroll">
      {matches.map((match) => {
        const [left, right] = match.players
        const status = match.matchFinished ? 'Maç tamamlandı'
          : match.countdown !== null ? `Başlıyor · ${match.countdown}`
          : match.started ? 'Canlı' : 'Hazırlanıyor'
        return <article className="pair-match-list-card" key={match.id}>
          <span className={`pair-match-list-game ${match.game}`} aria-hidden="true">
            <GameIcon id={match.game} />
          </span>
          <div className="pair-match-list-player">
            <Avatar avatarId={left?.avatarId} name={left?.name ?? 'Oyuncu'} className="pair-match-list-avatar" />
            <strong>{left?.name ?? 'Bekleniyor'}</strong>
          </div>
          <div className="pair-match-list-vs">
            <strong>{match.matchFinished ? 'VS' : match.countdown ?? 'VS'}</strong>
            <span>{match.roundWins[0]} - {match.roundWins[1]}</span>
          </div>
          <div className="pair-match-list-player">
            <Avatar avatarId={right?.avatarId} name={right?.name ?? 'Oyuncu'} className="pair-match-list-avatar" />
            <strong>{right?.name ?? 'Bekleniyor'}</strong>
          </div>
          <span className={`pair-match-list-status${match.started ? ' is-live' : ''}`}>{status}</span>
        </article>
      })}
    </div>
  </section>
}

export function PairGameLobby({
  game, members, myAccountId, participantAccountIds, queue, table, waitingPlayers, availableGames,
  connected, onSelectGame, onJoinSeat, onStart, onStartLocal, onReady, onCancelQueue, friendRequestsEnabled,
  friendIds, outgoingFriendIds, friendRequestBusy, friendsLoaded,   onAddFriend, onClose, activeMatches = [],
  onRematch, serverOffset,
  hidden = false,
}: Props) {
  const appName = useAppName()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [serverNow, setServerNow] = useState(() => Date.now() + serverOffset)
  const tableId = table?.id
  const tableStarted = table?.started
  useEffect(() => {
    if (!tableId || tableStarted) return
    const updateTime = () => setServerNow(Date.now() + serverOffset)
    updateTime()
    const interval = window.setInterval(updateTime, 250)
    return () => window.clearInterval(interval)
  }, [tableId, tableStarted, serverOffset])
  const selected = participantAccountIds.includes(myAccountId ?? '')
  const myQueue = queue?.player.accountId === myAccountId
  const gameInfo = game === 'backgammon'
    ? { title: 'Tavla', description: 'Başka bir odadan rakip bul ve oyna.' }
    : { title: 'Eşini Bul', description: 'Kartları aç, eşleri bul ve puan topla.' }
  const localMembers = members.filter((member) => member.accountId)
    .filter((member, index, list) => list.findIndex((other) => other.accountId === member.accountId) === index)
    .slice(0, 2)
  const localRoomId = table?.rooms.find((room) =>
    room.members.some((member) => participantAccountIds.includes(member.accountId)))?.roomId
  const opponentRoom = table?.rooms.find((room) => room.roomId !== localRoomId)
  const opponentMembers = opponentRoom?.members ??
    table?.players.filter((player) => !participantAccountIds.includes(player.accountId)) ?? []
  const isMatchPlayer = Boolean(table?.players.some((player) => player.accountId === myAccountId))
  const myPlayerIndex = table?.players.findIndex((player) => player.accountId === myAccountId) ?? -1
  const myRoundWins = myPlayerIndex >= 0 ? table?.roundWins[myPlayerIndex] ?? 0 : 0
  const opponentRoundWins = myPlayerIndex >= 0 ? table?.roundWins[1 - myPlayerIndex] ?? 0 : 0
  const isReady = Boolean(myAccountId && table?.readyPlayerIds.includes(myAccountId))
  const rematchSeconds = table ? Math.max(0, Math.ceil((table.rematchAvailableAt - serverNow) / 1000)) : 0
  const opponentReady = Boolean(table?.players.some((player) =>
    player.accountId !== myAccountId && table.readyPlayerIds.includes(player.accountId)))
  const run = async (action: () => Promise<void>) => {
    if (busy) return
    setBusy(true)
    setError(null)
    try { await action() }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Bir hata oluştu.') }
    finally { setBusy(false) }
  }
  return <section className={`pair-lobby${hidden ? ' is-hidden' : ''}`} aria-label={`${gameInfo.title} eşleşme odası`}>
    <header className="pair-lobby-header">
      <div className="pair-lobby-brand"><span>👑</span> {appName}</div>
      <span className="pair-lobby-online">{connected ? '● Bağlı' : '○ Bağlantı bekleniyor'}</span>
    </header>
    <main className="pair-lobby-main">
      <section className="pair-lobby-side pair-lobby-local">
        <h2>Oda oyuncuları</h2>
        {[0, 1].map((index) => {
          const member = localMembers[index]
          const participant = Boolean(member?.accountId && participantAccountIds.includes(member.accountId))
          const ready = Boolean(member?.accountId && table?.readyPlayerIds.includes(member.accountId))
          return <div className={`pair-lobby-person${participant ? ' is-player' : ''}`} key={member?.accountId ?? index}>
            {member
              ? <Avatar avatarId={member.avatarId} name={member.displayName} className="pair-lobby-avatar" />
              : <span className="pair-lobby-placeholder" aria-hidden="true">?</span>}
            <div className="pair-lobby-person-info"><strong>{member?.displayName ?? 'Oda üyesi bekleniyor'}</strong>
              <span>{member ? ready ? 'Hazır' : participant ? 'Eşleşme koltuğu' : 'İzleyici koltuğu' : 'Odaya katılınca izleyici kalabilir'}</span></div>
            {member?.accountId === myAccountId && <span className="pair-lobby-you">SEN</span>}
          </div>
        })}
        {myAccountId && <button type="button" className="pair-lobby-seat"
          disabled={!connected || busy || (!selected && participantAccountIds.length >= 1) || Boolean(table)}
          onClick={() => void run(() => onJoinSeat(!selected))}>
          {selected ? 'İzleyici koltuğuna geç' : '🎮 Eşleşme koltuğuna katıl'}
        </button>}
      </section>
      <section className="pair-lobby-center">
        <div className="pair-lobby-game">
          <span className="pair-lobby-game-icon"><GameIcon id={game} /></span>
          <p className="pair-lobby-kicker">İKİLİ ODA EŞLEŞMESİ</p>
          <h1>{gameInfo.title}</h1>
          <p>{gameInfo.description}</p>
        </div>
        <div className={`pair-lobby-vs${table?.countdown ? ' is-countdown' : ''}`} aria-live="assertive">
          {table?.countdown ?? 'VS'}
        </div>
        {table && <p className="pair-lobby-series" role="status">
          Maç {table.roundNumber}. tur · {table.roundWins[0]} - {table.roundWins[1]} tur galibiyeti
        </p>}
        <p className="pair-lobby-status" role="status" aria-live="polite">
          {table?.matchFinished ? `${myRoundWins > opponentRoundWins ? 'Senin tarafın' : 'Rakip'} maçı kazandı!` :
            table?.started ? 'Oyun başladı!' :
            table?.countdown ? `İki taraf da hazır · ${table.countdown}` :
              table ? isReady ? `Tur ${table.roundNumber} için hazırsın · rakibin başlaması bekleniyor.` :
                opponentReady ? 'Rakibin hazır · başlamak için sen de Başla.' :
                  `Tur ${table.roundNumber} · rakip bulundu, iki taraf da Başla demeli.` :
            queue ? 'Rakip aranıyor… diğer oda üyeleri izleyici olarak kalabilir.' :
              'Oyuncu koltuğuna katıl ve başka bir odadan rakip bul.'}
        </p>
        {table
          ? <button type="button" className={`pair-lobby-start${isReady ? ' secondary' : ''}`}
              disabled={!connected || busy || !selected || !isMatchPlayer || table.countdown !== null || table.started || table.matchFinished}
              onClick={() => void run(() => onReady(!isReady))}>
              {table.matchFinished ? 'Maç tamamlandı' : table.started ? 'Oyun başladı' : table.countdown !== null ? `${table.countdown}...` :
                !isMatchPlayer ? 'Oyuncu koltuğundaki üyeyi bekle' : isReady ? 'Hazırlığı geri al' : 'Başla'}
            </button>
          : queue
          ? myQueue
            ? <button type="button" className="pair-lobby-start secondary" disabled={!connected || busy}
                onClick={() => void run(onCancelQueue)}>Eşleşmeyi iptal et</button>
            : <span className="pair-lobby-start secondary" aria-disabled="true">Eşleşme bekleniyor</span>
          : <button type="button" className="pair-lobby-start" disabled={!connected || busy || !selected || Boolean(table)}
              onClick={() => void run(onStart)}>Rakip ara</button>}
        {table && !table.started && <button type="button" className="pair-lobby-rematch"
          disabled={!connected || busy || rematchSeconds > 0 || table.countdown !== null}
          aria-label={rematchSeconds > 0 ? `Tekrar eşleşme ${rematchSeconds} saniye sonra kullanılabilir` : 'Tekrar eşleş'}
          onClick={() => void run(onRematch)}>
          {rematchSeconds > 0 ? `Yeni rakip ara · ${rematchSeconds} sn` : table.matchFinished ? 'Yeni rakip ara' : 'Tekrar eşleş'}
        </button>}
        {!table && !queue && myAccountId && localMembers.length === 2 && <button type="button" className="pair-lobby-start secondary"
          disabled={!connected || busy} onClick={() => void run(onStartLocal)}>Odadaki iki kişiyle oyna</button>}
        {error && <p className="pair-lobby-error" role="alert">{error}</p>}
        <PairGameMatchList matches={activeMatches} />
      </section>
      <section className="pair-lobby-side pair-lobby-opponent">
        <h2>{table ? 'Rakip' : 'Rakip oda'}</h2>
        {opponentMembers.length > 0
          ? opponentMembers.map((player) => {
            const ready = Boolean(table?.readyPlayerIds.includes(player.accountId))
            const activePlayer = Boolean(table?.players.some((matchPlayer) => matchPlayer.accountId === player.accountId))
            const alreadyFriend = friendIds.includes(player.accountId)
            const requestSent = outgoingFriendIds.includes(player.accountId)
            const friendLabel = alreadyFriend ? 'Arkadaşsınız' : requestSent ? 'İstek gönderildi' : 'Arkadaş ekle'
            return <div className={`pair-lobby-person${activePlayer ? ' pair-lobby-profile-card' : ''}`} key={player.accountId}>
              <Avatar avatarId={player.avatarId} name={player.displayName} className="pair-lobby-avatar" />
              <div className="pair-lobby-person-info"><strong>{player.displayName}</strong>
                <span>{ready ? 'Hazır' : activePlayer ? 'Eşleşme oyuncusu' : 'Rakip oda üyesi'}</span></div>
              {friendsLoaded && <button type="button" className={`pair-lobby-friend${alreadyFriend ? ' is-friend' : requestSent ? ' is-pending' : ''}`}
                aria-label={`${player.displayName}: ${friendLabel}`}
                title={!friendRequestsEnabled && !alreadyFriend && !requestSent ? 'Arkadaşlık istekleri kapalı.' : friendLabel}
                disabled={alreadyFriend || requestSent || !friendRequestsEnabled || friendRequestBusy !== null}
                onClick={() => onAddFriend(player.accountId)}>
                {alreadyFriend ? '✓' : requestSent ? '…' : '+'}
              </button>}
              {activePlayer && <PairGameOpponentStats
                key={`${game}:${player.accountId}:${table?.matchFinished ? 'finished' : 'active'}`}
                game={game} playerId={player.accountId} matchFinished={Boolean(table?.matchFinished)} />}
            </div>
          })
          : [null, null].map((_, index) => <div className="pair-lobby-person" key={index}>
            <span className="pair-lobby-placeholder" aria-hidden="true">?</span>
            <div className="pair-lobby-person-info"><strong>Oyuncu bekleniyor</strong>
              <span>Rakip eşleşince burada görünür</span></div>
          </div>)}
      </section>
    </main>
    <nav className="pair-lobby-games" aria-label="Oyun seçimi">
      {availableGames.map((id) => {
        const info = id === 'backgammon' ? GAMES_BY_ID.backgammon : id === 'memory-match' ? GAMES_BY_ID['memory-match'] : null
        if (!info) return null
        return <button type="button" key={id} className={`pair-lobby-game-option${id === game ? ' active' : ''}`}
          disabled={!connected || busy || Boolean(queue) || Boolean(table)} aria-pressed={id === game}
          onClick={() => void run(() => onSelectGame(id))}>
          <GameIcon id={id} /><strong>{info.name}</strong>
          <small>{waitingPlayers[id] ?? 0} kişi eşleşme bekliyor</small>
        </button>
      })}
    </nav>
    <footer className="pair-lobby-footer">
      <button type="button" className="pair-lobby-back" onClick={onClose}>← Odaya dön</button>
    </footer>
  </section>
}

function PairGameOpponentStats({
  game, playerId, matchFinished,
}: { game: Props['game']; playerId: string; matchFinished: boolean }) {
  const [state, setState] = useState<
    { status: 'loading' } | { status: 'error' } | { status: 'loaded'; stats: PairGamePlayerStats }
  >({ status: 'loading' })
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      void getPairGamePlayerStats(game, playerId, controller.signal).then((stats) => {
        if (!controller.signal.aborted) setState({ status: 'loaded', stats })
      }).catch(() => {
        if (!controller.signal.aborted) setState({ status: 'error' })
      })
    }, matchFinished ? 1000 : 0)
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [game, playerId, matchFinished, retry])

  return <div className="pair-game-stats" aria-label={`${game === 'backgammon' ? 'Tavla' : 'Eşini Bul'} istatistikleri`}>
    {state.status === 'error'
      ? <button type="button" className="pair-game-stats-retry" onClick={() => {
          setState({ status: 'loading' })
          setRetry((value) => value + 1)
        }}>
          İstatistikler yüklenemedi · Tekrar dene
        </button>
      : state.status === 'loaded'
        ? <>
            <span><strong>{state.stats.played}</strong> Oynanan</span>
            <span><strong>{state.stats.wins}</strong> Kazanılan</span>
            <span><strong>{state.stats.losses}</strong> Kaybedilen</span>
            <span><strong>%{state.stats.winPercentage.toLocaleString('tr-TR')}</strong> Kazanma</span>
          </>
        : <span className="pair-game-stats-loading">İstatistikler yükleniyor…</span>}
  </div>
}

type RoomRostersProps = {
  table: RoomPairGameView | null
  myAccountId: string | null | undefined
  participantAccountIds: string[]
  friendRequestsEnabled: boolean
  friendIds: string[]
  outgoingFriendIds: string[]
  friendRequestBusy: string | null
  friendsLoaded: boolean
  onAddFriend: (accountId: string) => void
}

export function PairGameRoomRosters({
  table, myAccountId, participantAccountIds, friendRequestsEnabled, friendIds, outgoingFriendIds,
  friendRequestBusy, friendsLoaded, onAddFriend,
}: RoomRostersProps) {
  if (!table?.started) return null
  const localRoomId = table.rooms.find((room) =>
    room.members.some((member) => participantAccountIds.includes(member.accountId)))?.roomId
  return <section className="pair-live-rosters" aria-label="İki odanın oyuncuları">
    {table.rooms.map((room) => <div className="pair-live-roster" key={room.roomId}>
      <h3>{room.roomId === localRoomId ? 'Senin odan' : 'Rakip oda'}</h3>
      {room.members.map((member) => <div className="pair-live-member" key={member.accountId}>
        <Avatar avatarId={member.avatarId} name={member.displayName} className="pair-live-avatar" />
        <strong>{member.displayName}</strong>
        <span>{table.players.some((player) => player.accountId === member.accountId) ? 'Oyuncu' : 'İzleyici'}</span>
        {member.accountId !== myAccountId && friendsLoaded && <FriendAction
          accountId={member.accountId}
          displayName={member.displayName}
          friendRequestsEnabled={friendRequestsEnabled}
          friendIds={friendIds}
          outgoingFriendIds={outgoingFriendIds}
          friendRequestBusy={friendRequestBusy}
          onAddFriend={onAddFriend}
        />}
      </div>)}
    </div>)}
  </section>
}

function FriendAction({
  accountId, displayName, friendRequestsEnabled, friendIds, outgoingFriendIds, friendRequestBusy, onAddFriend,
}: {
  accountId: string
  displayName: string
  friendRequestsEnabled: boolean
  friendIds: string[]
  outgoingFriendIds: string[]
  friendRequestBusy: string | null
  onAddFriend: (accountId: string) => void
}) {
  const alreadyFriend = friendIds.includes(accountId)
  const requestSent = outgoingFriendIds.includes(accountId)
  const label = alreadyFriend ? 'Arkadaşsınız' : requestSent ? 'İstek gönderildi' : 'Arkadaş ekle'
  return <button type="button" className={`pair-lobby-friend${alreadyFriend ? ' is-friend' : requestSent ? ' is-pending' : ''}`}
    aria-label={`${displayName}: ${label}`}
    title={!friendRequestsEnabled && !alreadyFriend && !requestSent ? 'Arkadaşlık istekleri kapalı.' : label}
    disabled={alreadyFriend || requestSent || !friendRequestsEnabled || friendRequestBusy !== null}
    onClick={() => onAddFriend(accountId)}>
    {alreadyFriend ? '✓' : requestSent ? '…' : '+'}
  </button>
}

const GAMES_BY_ID: Record<'backgammon' | 'memory-match', { name: string }> = {
  backgammon: { name: 'Tavla' },
  'memory-match': { name: 'Eşini Bul' },
}
