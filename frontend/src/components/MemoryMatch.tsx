import { useEffect, useRef, useState } from 'react'
import type { Member, MemoryMatchState, RoomPairGameQueue, RoomPairGameView, TournamentPlayer } from '../lib/types'
import { PublicGameParticipation } from './PublicGameParticipation'
import { PairGameRoomRosters } from './PairGameLobby'
import { Avatar } from '../lib/Avatar'
import { useAppName } from '../lib/appIdentity'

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
  groupOverlay?: boolean
  hidden?: boolean
  members: Member[]
  myAccountId?: string | null
  isPublic?: boolean
  requireParticipationToStart?: boolean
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
  onStartLocal?: () => Promise<void | undefined>
  onSetPublicGameParticipation?: (participate: boolean) => Promise<void | undefined>
  onCancelQueue?: () => Promise<void | undefined>
  onFlip: (index: number) => Promise<void | undefined>
  onExpire?: () => Promise<void | undefined>
  serverOffset?: number
  onClose?: () => void
  tournamentPlayers?: TournamentPlayer[]
}

export function MemoryMatch({
  game, groupOverlay = false, hidden = false, members, myAccountId, isPublic = false, requireParticipationToStart = false, publicGameParticipantAccountIds = [], connected,
  pairMode = false, pairGameQueue = null, pairGameTable = null,
  friendRequestsEnabled = false, friendIds = [], outgoingFriendIds = [], friendRequestBusy = null,
  friendsLoaded = false, onAddFriend = () => undefined,
  onStart, onStartLocal, onSetPublicGameParticipation, onCancelQueue, onFlip, onExpire = async () => undefined,
  serverOffset = 0, onClose, tournamentPlayers,
}: Props) {
  const appName = useAppName()
  const [busy, setBusy] = useState(false)
  const [remainingSeconds, setRemainingSeconds] = useState(90)
  const [turnRemainingSeconds, setTurnRemainingSeconds] = useState(20)
  const [resultDialogDismissed, setResultDialogDismissed] = useState(false)
  const [previousGameFinished, setPreviousGameFinished] = useState(Boolean(game?.finished))
  const expiredRound = useRef<number | null>(null)
  const onExpireRef = useRef(onExpire)
  useEffect(() => { onExpireRef.current = onExpire }, [onExpire])
  const gameFinished = game?.finished
  if (Boolean(gameFinished) !== previousGameFinished) {
    setPreviousGameFinished(Boolean(gameFinished))
    setResultDialogDismissed(false)
  }
  const showResultDialog = Boolean(gameFinished) && !resultDialogDismissed
  const gameActive = Boolean(game && !gameFinished)
  useEffect(() => {
    if (!gameActive || !game?.roundEndsAt) return
    const roundEndsAt = game.roundEndsAt
    const updateTime = () => {
      const now = Date.now() + serverOffset
      setRemainingSeconds(Math.max(0, Math.ceil((roundEndsAt - now) / 1000)))
      if (now >= roundEndsAt + 1000 && expiredRound.current !== roundEndsAt) {
        expiredRound.current = roundEndsAt
        void onExpireRef.current().catch(() => undefined)
      }
    }
    updateTime()
    const interval = window.setInterval(updateTime, 250)
    return () => window.clearInterval(interval)
  }, [game?.roundEndsAt, gameActive, serverOffset])
  useEffect(() => {
    if (!gameActive || !game?.turnEndsAt) return
    const turnEndsAt = game.turnEndsAt
    const updateTime = () => setTurnRemainingSeconds(
      Math.max(0, Math.ceil((turnEndsAt - Date.now() - serverOffset) / 1000)))
    updateTime()
    const interval = window.setInterval(updateTime, 250)
    return () => window.clearInterval(interval)
  }, [game?.turnEndsAt, gameActive, serverOffset])
  const eligibleMembers = members.filter((member) => !isPublic || member.seatIndex != null)
  const onlinePlayers = pairMode
    ? pairGameTable?.players.length ?? (pairGameQueue ? 1 : 0)
    : isPublic
    ? new Set(eligibleMembers.flatMap((member) => member.accountId && publicGameParticipantAccountIds.includes(member.accountId) ? [member.accountId] : [])).size
    : new Set(eligibleMembers.flatMap((member) => member.accountId ? [member.accountId] : [])).size
  const seated = eligibleMembers.some((member) => member.accountId === myAccountId)
  const player = game?.players.findIndex((id) => id === myAccountId) ?? -1
  const seriesWins = pairGameTable && player >= 0
    ? `${pairGameTable.roundWins[player]}–${pairGameTable.roundWins[1 - player]}`
    : null
  const names = game?.players.map((id) => members.find((member) => member.accountId === id)?.displayName ??
    pairGameTable?.players.find((playerInfo) => playerInfo.accountId === id)?.displayName ??
    tournamentPlayers?.find((playerInfo) => playerInfo.accountId === id)?.displayName ?? 'Oyuncu') ?? []
  const canJoinGame = pairMode
    ? publicGameParticipantAccountIds.includes(myAccountId ?? '')
    : isPublic ? requireParticipationToStart
      ? onlinePlayers === 2 && publicGameParticipantAccountIds.includes(myAccountId ?? '')
      : publicGameParticipantAccountIds.length === 2 : onlinePlayers === 2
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
    <section className={`memory-match${game ? ' memory-match-live' : ''}${groupOverlay ? ' memory-match-group-overlay' : ''}${hidden ? ' is-hidden' : ''}`} aria-label="Eşini Bul">
      {game ? (
        <header className="memory-live-top">
          {onClose ? <button type="button" className="memory-live-back" onClick={onClose}>← Geri</button>
            : <span aria-hidden="true" />}
          <div className="memory-live-brand"><span>♛</span>{appName}</div>
          {gameFinished && !showResultDialog
            ? <button type="button" className="memory-result-reopen" aria-haspopup="dialog"
              onClick={() => setResultDialogDismissed(false)}>Oyun seçenekleri</button>
            : <span className="memory-live-status">{pairGameTable
              ? `Tur ${pairGameTable.roundNumber} · ${seriesWins ?? '0–0'}` : '● Bağlı'}</span>}
        </header>
      ) : (
        <header className="backgammon-heading">
          <div><p className="eyebrow">{pairMode ? 'İKİLİ ODA · EŞLEŞME KOLTUĞU' : requireParticipationToStart ? 'HERKESE AÇIK ÖZEL ODA · 2 OYUNCU' : isPublic ? 'PUBLIC ODA · KOLTUKTAKİLER' : 'ÖZEL ODA · 2 OYUNCU'}</p><h2>Eşini Bul</h2></div>
          {onClose && <button className="ghost-button" onClick={onClose}>Kapat</button>}
        </header>
      )}
      {pairMode && pairGameTable?.started && <details className="memory-live-rosters">
        <summary>İki odanın oyuncuları</summary>
        <PairGameRoomRosters table={pairGameTable} myAccountId={myAccountId}
        participantAccountIds={publicGameParticipantAccountIds} friendRequestsEnabled={friendRequestsEnabled}
        friendIds={friendIds} outgoingFriendIds={outgoingFriendIds} friendRequestBusy={friendRequestBusy}
        friendsLoaded={friendsLoaded} onAddFriend={onAddFriend} />
      </details>}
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
            : requireParticipationToStart ? 'İki oyuncu katıldığında oyun otomatik başlar.' : 'İki oyuncu hazır olduğunda kartları eşleştirmeye başlayın.'}</p>
          {(!requireParticipationToStart || canJoinGame) &&
            <button className="primary-button" disabled={!connected || !canJoinGame || (isPublic && !seated) || pairGameQueue !== null || busy}
              onClick={() => void run(onStart)}>{pairGameQueue ? 'Eşleşme aranıyor…' : pairMode ? 'Rakip ara' : requireParticipationToStart ? 'Başlatmayı tekrar dene' : 'Oyunu başlat'}</button>}
          {pairGameQueue && onCancelQueue && <button className="secondary-button" disabled={!connected || busy}
            onClick={() => void run(onCancelQueue)}>Eşleşmeyi iptal et</button>}
        </div>
      ) : (
        <>
          <div className="memory-live-title" role="status">
            <strong>Eşini Bul</strong>
            <span>{game.finished
              ? game.winner === null ? 'Berabere!' : `${names[game.winner]} kazandı!`
              : 'Eş olan kartları bul ve puan kazan!'}</span>
          </div>
          <div className="memory-live-matchers">
            <div className="memory-live-player">
              <Avatar avatarId={members.find((member) => member.accountId === game.players[0])?.avatarId}
                name={names[0]} className="memory-live-avatar" />
              <div><strong>{names[0]}</strong><b>{game.scores[0]}</b></div>
            </div>
            <div className="memory-live-timer" aria-label={`Kalan süre ${remainingSeconds} saniye`}>
              <span aria-hidden="true">◷</span>{game.roundEndsAt
                ? `${Math.floor(remainingSeconds / 60)}:${String(remainingSeconds % 60).padStart(2, '0')}`
                : '1:30'}
              {!game.finished && game.turnEndsAt && <small className="memory-turn-timer" role="timer">
                Hamle: {turnRemainingSeconds} sn
              </small>}
            </div>
            <div className="memory-live-player memory-live-player-right">
              <div><strong>{names[1]}</strong><b>{game.scores[1]}</b></div>
              <Avatar avatarId={members.find((member) => member.accountId === game.players[1])?.avatarId}
                name={names[1]} className="memory-live-avatar" />
            </div>
          </div>
          <div className="memory-board-scroll" role="region" aria-label="Eşleştirme kartları" tabIndex={0}>
            <div className={`memory-board${game.cards.length === 20 ? ' memory-board-legacy' : ''}`}>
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
          {game.finished && showResultDialog && (
            <div className="memory-result-backdrop">
              <section className="memory-result-dialog" role="dialog" aria-modal="true"
                aria-labelledby="memory-result-title" aria-describedby="memory-result-description">
                <button type="button" className="memory-result-close"
                  onClick={() => setResultDialogDismissed(true)}>Sonucu gör</button>
                <h2 id="memory-result-title">Oyun bitti</h2>
                <p id="memory-result-description">{game.winner === null ? 'Berabere!' : `${names[game.winner]} kazandı!`}</p>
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
                {pairMode && !pairGameTable && onStartLocal && <button className="secondary-button" disabled={!connected || busy}
                  onClick={() => void run(onStartLocal)}>Odadakilerle yeniden oyna</button>}
                {!tournamentPlayers && <button className="primary-button" disabled={!connected || !canJoinGame || (isPublic && !seated) || pairGameQueue !== null || busy}
                  onClick={() => void run(onStart)}>{pairMode ? 'Yeni rakip ara' : 'Yeniden oyna'}</button>}
                </section>
            </div>
          )}
          <div className="memory-live-footer">
            <div><b>★</b><span>Eşleşen Kart: {game.cards.filter((card) => card.matched).length / 2} / {game.cards.length / 2}</span></div>
            <div><b>🏆</b><span>En Yüksek Skor: {Math.max(...game.scores)}</span></div>
          </div>
        </>
      )}
      {!game && <p className="memory-rules">16 kartta 8 çift var. Sırayla iki kart açın. Eşleşen çift bir puandır ve aynı oyuncu devam eder; eşleşmezse kartlar kapanır ve sıra değişir. En çok çifti bulan kazanır.</p>}
    </section>
  )
}
