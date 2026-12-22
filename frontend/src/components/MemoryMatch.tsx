import { useState } from 'react'
import type { Member, MemoryMatchState, RoomPairGameQueue, RoomPairGameView } from '../lib/types'
import { PublicGameParticipation } from './PublicGameParticipation'
import { PairGameRoomRosters } from './PairGameLobby'

const symbols = [
  { icon: '🌟', name: 'yıldız' }, { icon: '🚀', name: 'roket' },
  { icon: '🌈', name: 'gökkuşağı' }, { icon: '🦋', name: 'kelebek' },
  { icon: '🍀', name: 'yonca' }, { icon: '🐳', name: 'balina' },
  { icon: '🍓', name: 'çilek' }, { icon: '🎈', name: 'balon' },
  { icon: '🐱', name: 'kedi' }, { icon: '🐶', name: 'köpek' },
  { icon: '🐸', name: 'kurbağa' }, { icon: '🐼', name: 'panda' },
  { icon: '🦊', name: 'tilki' }, { icon: '🐢', name: 'kaplumbağa' },
  { icon: '🐝', name: 'arı' }, { icon: '🐙', name: 'ahtapot' },
  { icon: '🌻', name: 'ayçiçeği' }, { icon: '🌵', name: 'kaktüs' },
  { icon: '🍄', name: 'mantar' }, { icon: '🌙', name: 'ay' },
  { icon: '☀️', name: 'güneş' }, { icon: '❄️', name: 'kar tanesi' },
  { icon: '🍎', name: 'elma' }, { icon: '🍉', name: 'karpuz' },
  { icon: '🍋', name: 'limon' }, { icon: '🍒', name: 'kiraz' },
  { icon: '🥕', name: 'havuç' }, { icon: '🍕', name: 'pizza' },
  { icon: '🎸', name: 'gitar' }, { icon: '⚽', name: 'futbol topu' },
  { icon: '🚲', name: 'bisiklet' }, { icon: '✈️', name: 'uçak' },
  { icon: '⚓', name: 'çapa' }, { icon: '🔑', name: 'anahtar' },
  { icon: '💎', name: 'elmas' }, { icon: '🎁', name: 'hediye' },
]

type Props = {
  game: MemoryMatchState | null
  members: Member[]
  myAccountId?: string | null
  isPublic?: boolean
  pairMode?: boolean
  pairGameQueue?: RoomPairGameQueue | null
  pairGameTable?: RoomPairGameView | null
  friendRequestsEnabled?: boolean
  friendIds?: string[]
  outgoingFriendIds?: string[]
  friendRequestBusy?: string | null
  friendsLoaded?: boolean
  onAddFriend?: (accountId: string) => void
  publicGameParticipantAccountIds?: string[]
  connected: boolean
  onStart: () => Promise<void | undefined>
  onSetPublicGameParticipation?: (participate: boolean) => Promise<void | undefined>
  onCancelQueue?: () => Promise<void | undefined>
  onFlip: (index: number) => Promise<void | undefined>
  onClose?: () => void
}

export function MemoryMatch({
  game, members, myAccountId, isPublic = false, publicGameParticipantAccountIds = [], connected,
  pairMode = false, pairGameQueue = null, pairGameTable = null,
  friendRequestsEnabled = false, friendIds = [], outgoingFriendIds = [], friendRequestBusy = null,
  friendsLoaded = false, onAddFriend = () => undefined,
  onStart, onSetPublicGameParticipation, onCancelQueue, onFlip, onClose,
}: Props) {
  const [busy, setBusy] = useState(false)
  const eligibleMembers = members.filter((member) => !isPublic || member.seatIndex != null)
  const onlinePlayers = pairMode
    ? pairGameTable?.players.length ?? (pairGameQueue ? 1 : 0)
    : isPublic
    ? new Set(eligibleMembers.flatMap((member) => member.accountId && publicGameParticipantAccountIds.includes(member.accountId) ? [member.accountId] : [])).size
    : new Set(eligibleMembers.flatMap((member) => member.accountId ? [member.accountId] : [])).size
  const seated = eligibleMembers.some((member) => member.accountId === myAccountId)
  const player = game?.players.findIndex((id) => id === myAccountId) ?? -1
  const names = game?.players.map((id) => members.find((member) => member.accountId === id)?.displayName ??
    pairGameTable?.players.find((playerInfo) => playerInfo.accountId === id)?.displayName ?? 'Oyuncu') ?? []
  const canJoinGame = pairMode
    ? publicGameParticipantAccountIds.includes(myAccountId ?? '')
    : isPublic ? publicGameParticipantAccountIds.length === 2 : onlinePlayers === 2
  const canAct = connected && (!isPublic || seated) && player >= 0 && game && !game.finished && !game.waiting && game.turn === player

  const run = async (action: () => Promise<void | undefined>) => {
    if (busy) return
    setBusy(true)
    try {
      await action()
    } catch {
      // The room hook displays the server's error.
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="memory-match" aria-label="Eşini Bul">
      <header className="backgammon-heading">
        <div><p className="eyebrow">{pairMode ? 'İKİLİ ODA · EŞLEŞME KOLTUĞU' : isPublic ? 'PUBLIC ODA · KOLTUKTAKİLER' : 'ÖZEL ODA · 2 OYUNCU'}</p><h2>Eşini Bul</h2></div>
        {onClose && <button className="ghost-button" onClick={onClose}>Kapat</button>}
      </header>
      {pairMode && <PairGameRoomRosters table={pairGameTable} myAccountId={myAccountId}
        participantAccountIds={publicGameParticipantAccountIds} friendRequestsEnabled={friendRequestsEnabled}
        friendIds={friendIds} outgoingFriendIds={outgoingFriendIds} friendRequestBusy={friendRequestBusy}
        friendsLoaded={friendsLoaded} onAddFriend={onAddFriend} />}
      {!game ? (
        <div className="backgammon-wait">
          {(isPublic || pairMode) && onSetPublicGameParticipation && <PublicGameParticipation
            participantAccountIds={publicGameParticipantAccountIds}
            myAccountId={myAccountId}
            maxPlayers={pairMode ? 1 : 2}
            connected={connected}
            onChange={onSetPublicGameParticipation}
          />}
          <p>{pairMode
            ? pairGameQueue ? 'Rakip aranıyor. Diğer oda üyeleri izleyici olarak kalabilir.' : 'Oyuncu koltuğuna katıl ve başka bir odadan rakip bul.'
            : 'İki oyuncu hazır olduğunda kartları eşleştirmeye başlayın.'}</p>
          <button className="primary-button" disabled={!connected || !canJoinGame || (isPublic && !seated) || pairGameQueue !== null || busy}
            onClick={() => void run(onStart)}>{pairGameQueue ? 'Eşleşme aranıyor…' : pairMode ? 'Rakip ara' : 'Oyunu başlat'}</button>
          {pairGameQueue && onCancelQueue && <button className="secondary-button" disabled={!connected || busy}
            onClick={() => void run(onCancelQueue)}>Eşleşmeyi iptal et</button>}
        </div>
      ) : (
        <>
          <div className="backgammon-status" role="status">
            <strong>{game.finished
              ? game.winner === null ? 'Berabere!' : `${names[game.winner]} kazandı!`
              : `${names[game.turn]} sırası${canAct ? ' · Sıra sende' : ''}`}</strong>
            <span>{onlinePlayers < 2 ? 'Diğer oyuncu bekleniyor.' : game.waiting ? 'Kartlar eşleşmedi.' : 'Eşleri bul, en çok çifti topla.'}</span>
          </div>
          <div className="backgammon-players">
            {names.map((name, index) => <span key={game.players[index]}>{name}{player === index ? ' (sen)' : ''} · {game.scores[index]} puan</span>)}
          </div>
          <div className="memory-board-scroll" role="region" aria-label="Eşleştirme kartları" tabIndex={0}>
            <div className="memory-board">
              {game.cards.map((card, index) => (
                <button
                  key={index}
                  type="button"
                  className={`memory-card${card.value !== null ? ' revealed' : ''}${card.matched ? ' matched' : ''}`}
                  disabled={!canAct || busy || card.value !== null}
                  onClick={() => void run(() => onFlip(index))}
                  aria-label={`${index + 1}. kart, ${card.value === null ? 'kapalı' : `${symbols[card.value].name}${card.matched ? ', eşleşti' : ', açık'}`}`}
                >
                  <span aria-hidden="true">{card.value === null ? '?' : symbols[card.value].icon}</span>
                </button>
              ))}
            </div>
          </div>
          {game.finished && (
            <div className="backgammon-actions">
              {pairMode && pairGameQueue && <p role="status">Rakip aranıyor…
                {onCancelQueue && <button className="secondary-button" disabled={!connected || busy}
                  onClick={() => void run(onCancelQueue)}>İptal et</button>}
              </p>}
              {(isPublic || pairMode) && onSetPublicGameParticipation && <PublicGameParticipation
                participantAccountIds={publicGameParticipantAccountIds}
                myAccountId={myAccountId}
                maxPlayers={pairMode ? 1 : 2}
                connected={connected}
                onChange={onSetPublicGameParticipation}
              />}
              <button className="primary-button" disabled={!connected || !canJoinGame || (isPublic && !seated) || pairGameQueue !== null || busy}
                onClick={() => void run(onStart)}>{pairMode ? 'Yeni rakip ara' : 'Yeniden oyna'}</button>
            </div>
          )}
        </>
      )}
      <p className="memory-rules">20 kartta 10 çift var. Sırayla iki kart açın. Eşleşen çift bir puandır ve aynı oyuncu devam eder; eşleşmezse kartlar kapanır ve sıra değişir. En çok çifti bulan kazanır.</p>
      <p className="memory-scroll-hint">Küçük ekranlarda kartları görmek için yana kaydırın.</p>
    </section>
  )
}
