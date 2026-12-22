import { useState } from 'react'
import type { GameId } from '../lib/games'
import type { Member, RoomPairGameQueue, RoomPairGameView } from '../lib/types'
import { Avatar } from '../lib/Avatar'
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
  onCancelQueue: () => Promise<void>
  onClose: () => void
}

export function PairGameLobby({
  game, members, myAccountId, participantAccountIds, queue, table, waitingPlayers, availableGames,
  connected, onSelectGame, onJoinSeat, onStart, onCancelQueue, onClose,
}: Props) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const selected = participantAccountIds.includes(myAccountId ?? '')
  const myQueue = queue?.player.accountId === myAccountId
  const gameInfo = game === 'backgammon'
    ? { title: 'Tavla', description: 'Başka bir odadan rakip bul ve oyna.' }
    : { title: 'Eşini Bul', description: 'Kartları aç, eşleri bul ve puan topla.' }
  const localMembers = members.filter((member) => member.accountId)
    .filter((member, index, list) => list.findIndex((other) => other.accountId === member.accountId) === index)
    .slice(0, 2)
  const run = async (action: () => Promise<void>) => {
    if (busy) return
    setBusy(true)
    setError(null)
    try { await action() }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Bir hata oluştu.') }
    finally { setBusy(false) }
  }
  return <section className="pair-lobby" aria-label={`${gameInfo.title} eşleşme odası`}>
    <header className="pair-lobby-header">
      <button type="button" className="pair-lobby-back" onClick={onClose}>← Odaya dön</button>
      <div className="pair-lobby-brand"><span>👑</span> MIMO</div>
      <span className="pair-lobby-online">{connected ? '● Bağlı' : '○ Bağlantı bekleniyor'}</span>
    </header>
    <main className="pair-lobby-main">
      <section className="pair-lobby-side pair-lobby-local">
        <h2>Oda oyuncuları</h2>
        {[0, 1].map((index) => {
          const member = localMembers[index]
          const participant = Boolean(member?.accountId && participantAccountIds.includes(member.accountId))
          return <div className={`pair-lobby-person${participant ? ' is-player' : ''}`} key={member?.accountId ?? index}>
            {member
              ? <Avatar avatarId={member.avatarId} name={member.displayName} className="pair-lobby-avatar" />
              : <span className="pair-lobby-placeholder" aria-hidden="true">?</span>}
            <div className="pair-lobby-person-info"><strong>{member?.displayName ?? 'Oda üyesi bekleniyor'}</strong>
              <span>{member ? participant ? 'Eşleşme koltuğu' : 'İzleyici koltuğu' : 'Odaya katılınca izleyici kalabilir'}</span></div>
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
        <div className="pair-lobby-vs">VS</div>
        <p className="pair-lobby-status" role="status" aria-live="polite">
          {table ? 'Rakip bulundu · oyun başlıyor' :
            queue ? 'Rakip aranıyor… diğer oda üyeleri izleyici olarak kalabilir.' :
              'Oyuncu koltuğuna katıl ve başka bir odadan rakip bul.'}
        </p>
        {queue
          ? myQueue
            ? <button type="button" className="pair-lobby-start secondary" disabled={!connected || busy}
                onClick={() => void run(onCancelQueue)}>Eşleşmeyi iptal et</button>
            : <span className="pair-lobby-start secondary" aria-disabled="true">Eşleşme bekleniyor</span>
          : <button type="button" className="pair-lobby-start" disabled={!connected || busy || !selected || Boolean(table)}
              onClick={() => void run(onStart)}>Rakip ara</button>}
        {error && <p className="pair-lobby-error" role="alert">{error}</p>}
      </section>
      <section className="pair-lobby-side pair-lobby-opponent">
        <h2>{table ? 'Rakip' : 'Rakip oda'}</h2>
        {(table?.players ?? [null, null]).map((player, index) => <div className="pair-lobby-person" key={player?.accountId ?? index}>
          {player
            ? <Avatar avatarId={player.avatarId} name={player.displayName} className="pair-lobby-avatar" />
            : <span className="pair-lobby-placeholder" aria-hidden="true">?</span>}
          <div className="pair-lobby-person-info"><strong>{player?.displayName ?? 'Oyuncu bekleniyor'}</strong>
            <span>{player ? 'Eşleşme koltuğu' : 'Rakip eşleşince burada görünür'}</span></div>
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
  </section>
}

const GAMES_BY_ID: Record<'backgammon' | 'memory-match', { name: string }> = {
  backgammon: { name: 'Tavla' },
  'memory-match': { name: 'Eşini Bul' },
}
