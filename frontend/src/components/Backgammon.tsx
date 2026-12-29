import { useEffect, useRef, useState } from 'react'
import type { BackgammonMove, BackgammonState, Member, RoomPairGameQueue, RoomPairGameView, TournamentPlayer } from '../lib/types'
import { PublicGameParticipation } from './PublicGameParticipation'
import { PairGameRoomRosters } from './PairGameLobby'
import { Avatar } from '../lib/Avatar'
import { useAppName } from '../lib/appIdentity'

type Props = {
  game: BackgammonState | null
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
  onRoll: () => Promise<void | undefined>
  onMove: (from: number, to: number, die: number) => Promise<void | undefined>
  onClose?: () => void
  tournamentPlayers?: TournamentPlayer[]
}

const diePips: Record<number, number[]> = {
  1: [5],
  2: [1, 9],
  3: [1, 5, 9],
  4: [1, 3, 7, 9],
  5: [1, 3, 5, 7, 9],
  6: [1, 3, 4, 6, 7, 9],
}

function BackgammonDie({ value }: { value: number }) {
  const pipPositions = diePips[value] ?? []
  return (
    <span className="backgammon-die" aria-label={`${value}`}>
      {Array.from({ length: 9 }, (_, index) => (
        <i key={index} className={pipPositions.includes(index + 1) ? 'visible' : ''} />
      ))}
    </span>
  )
}

export function Backgammon({
  game, groupOverlay = false, hidden = false, members, myAccountId, isPublic = false, requireParticipationToStart = false, publicGameParticipantAccountIds = [], connected,
  pairMode = false, pairGameQueue = null, pairGameTable = null,
  friendRequestsEnabled = false, friendIds = [], outgoingFriendIds = [], friendRequestBusy = null,
  friendsLoaded = false, onAddFriend = () => undefined,
  onStart, onStartLocal, onSetPublicGameParticipation, onCancelQueue, onRoll, onMove, onClose, tournamentPlayers,
}: Props) {
  const appName = useAppName()
  const [selected, setSelected] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  const [moveMenu, setMoveMenu] = useState<number | 'all' | null>(null)
  const [resultDialogDismissed, setResultDialogDismissed] = useState(false)
  const [previousGameFinished, setPreviousGameFinished] = useState(game?.winner != null)
  const gameFinished = game?.winner != null
  if (gameFinished !== previousGameFinished) {
    setPreviousGameFinished(gameFinished)
    setResultDialogDismissed(false)
  }
  const showResultDialog = gameFinished && !resultDialogDismissed
  const player = game?.players.findIndex((id) => id === myAccountId) ?? -1
  const seriesWins = pairGameTable && player >= 0
    ? `${pairGameTable.roundWins[player]}–${pairGameTable.roundWins[1 - player]}`
    : null
  const eligibleMembers = members.filter((member) => !isPublic || member.seatIndex != null)
  const onlinePlayers = pairMode
    ? pairGameTable?.players.length ?? (pairGameQueue ? 1 : 0)
    : isPublic
    ? new Set(eligibleMembers.flatMap((member) => member.accountId && publicGameParticipantAccountIds.includes(member.accountId) ? [member.accountId] : [])).size
    : new Set(eligibleMembers.flatMap((member) => member.accountId ? [member.accountId] : [])).size
  const seated = eligibleMembers.some((member) => member.accountId === myAccountId)
  const canAct = connected && (!isPublic || seated) && player >= 0 && game?.winner === null && game.turn === player
  const legal = canAct ? game.legalMoves : []
  const choices = legal.filter((move) => move.from === selected)
  const bearOffChoices = choices.filter((choice) => choice.to === -1)
  const menuChoices = moveMenu === 'all' ? choices : choices.filter((choice) => choice.to === moveMenu)
  const names = game?.players.map((id) => members.find((member) => member.accountId === id)?.displayName ??
    pairGameTable?.players.find((playerInfo) => playerInfo.accountId === id)?.displayName ??
    tournamentPlayers?.find((playerInfo) => playerInfo.accountId === id)?.displayName ?? 'Oyuncu') ?? []
  const canJoinGame = pairMode
    ? publicGameParticipantAccountIds.includes(myAccountId ?? '')
    : isPublic ? requireParticipationToStart
      ? onlinePlayers === 2 && publicGameParticipantAccountIds.includes(myAccountId ?? '')
      : publicGameParticipantAccountIds.length === 2 : onlinePlayers === 2

  const run = async (action: () => Promise<void | undefined>) => {
    if (busy) return
    setBusy(true)
    try {
      await action()
      setSelected(null)
      setMoveMenu(null)
    } catch {
      // The room hook displays the server's error.
    } finally {
      setBusy(false)
    }
  }
  const rollCountdownKey = game ? `${game.turn}:${game.dice.length}:${game.winner ?? 'live'}` : 'idle'
  const rollCountdownActive = Boolean(game && game.turn === player && game.dice.length === 0 && game.winner === null)
  const [rollCountdown, setRollCountdown] = useState({ key: rollCountdownKey, remaining: 10 })
  if (rollCountdown.key !== rollCountdownKey) setRollCountdown({ key: rollCountdownKey, remaining: 10 })
  const rollCountdownTriggered = useRef(false)
  const displayedRollCountdown = rollCountdown.key === rollCountdownKey ? rollCountdown.remaining : 10

  useEffect(() => {
    if (!canAct || !rollCountdownActive) return
    rollCountdownTriggered.current = false
    const interval = window.setInterval(() => {
      setRollCountdown((current) => {
        const timer = current.key === rollCountdownKey
          ? current
          : { key: rollCountdownKey, remaining: 10 }
        if (timer.remaining <= 1) {
          if (!rollCountdownTriggered.current) {
            rollCountdownTriggered.current = true
            void onRoll()
          }
          return { key: rollCountdownKey, remaining: 10 }
        }
        return { key: rollCountdownKey, remaining: timer.remaining - 1 }
      })
    }, 1000)
    return () => window.clearInterval(interval)
  }, [canAct, rollCountdownActive, rollCountdownKey, onRoll])
  const moveCountdownKey = game
    ? `${game.turn}:${game.dice.join(',')}:${game.winner ?? 'live'}:${game.legalMoves.map((move) =>
      `${move.from}-${move.to}-${move.die}`).join('|')}`
    : 'idle'
  const [moveCountdown, setMoveCountdown] = useState({ key: moveCountdownKey, remaining: 30 })
  const moveCountdownTriggered = useRef(false)
  const displayedMoveCountdown = moveCountdown.key === moveCountdownKey ? moveCountdown.remaining : 30

  useEffect(() => {
    if (!canAct || game?.dice.length === 0 || game.legalMoves.length === 0) return
    moveCountdownTriggered.current = false
    const interval = window.setInterval(() => {
      setMoveCountdown((current) => {
        const timer = current.key === moveCountdownKey
          ? current
          : { key: moveCountdownKey, remaining: 30 }
        if (timer.remaining <= 1) {
          if (!moveCountdownTriggered.current) {
            moveCountdownTriggered.current = true
            const choice = game.legalMoves[0]
            void onMove(choice.from, choice.to, choice.die)
          }
          return { key: moveCountdownKey, remaining: 30 }
        }
        return { key: moveCountdownKey, remaining: timer.remaining - 1 }
      })
    }, 1000)
    return () => window.clearInterval(interval)
  }, [canAct, game?.dice.length, game?.legalMoves, moveCountdownKey, onMove])

  const move = (choice: BackgammonMove) => void run(() => onMove(choice.from, choice.to, choice.die))
  const chooseMove = (moves: BackgammonMove[], target: number | 'all') => {
    if (moves.length === 1) move(moves[0])
    else if (moves.length > 1) setMoveMenu(target)
  }
  const selectPoint = (index: number) => {
    setSelected(selected === index ? null : index)
    setMoveMenu(null)
  }
  const pointName = (index: number) => index === 24 ? 'Kırık' : index === -1 ? 'Topla' : `${index + 1}. hane`
  const point = (index: number) => {
    if (!game) return null
    const count = game.board[index]
    const source = legal.some((choice) => choice.from === index)
    const targets = choices.filter((choice) => choice.to === index)
    const blockedTargetDice = selected === null ? [] : [...new Set(game.dice
      .filter((die, index, dice) => dice.indexOf(die) === index)
      .filter((die) => {
        const target = selected === 24
          ? player === 0 ? 24 - die : die - 1
          : selected + (player === 0 ? -die : die)
        const sign = player === 0 ? 1 : -1
        return target === index && target >= 0 && target < 24 &&
          game.board[target] * sign <= -2
      }))]
    const blocked = blockedTargetDice.length > 0
    return (
      <button
        key={index}
        type="button"
        className={`backgammon-point${selected === index ? ' selected' : ''}${targets.length ? ' target' : ''}${blocked ? ' blocked' : ''}`}
        disabled={busy || (!source && targets.length === 0)}
        onClick={() => targets.length ? chooseMove(targets, index) : selectPoint(index)}
        title={blocked ? `${blockedTargetDice.join(' ve ')} zarıyla rakip kalesi nedeniyle oynanamaz` : undefined}
        aria-label={`${pointName(index)}${count ? `, ${count > 0 ? names[0] : names[1]}, ${Math.abs(count)} pul` : ', boş'}${targets.length ? ', hedef' : ''}${blocked ? `, engelli hedef: ${blockedTargetDice.join(' ve ')} zarıyla oynanamaz` : ''}`}
        aria-pressed={selected === index}
      >
        <span className="backgammon-point-number">{index + 1}</span>
        {count !== 0 && (
          <span className={`backgammon-stack ${count > 0 ? 'light' : 'dark'}`}>
            {Array.from({ length: Math.min(Math.abs(count), 5) }, (_, i) => <i key={i} />)}
            {Math.abs(count) > 5 && <b>{Math.abs(count)}</b>}
          </span>
        )}
      </button>
    )
  }

  return (
    <section className={`backgammon${game ? ' backgammon-live' : ''}${canAct ? ' is-my-turn' : ''}${groupOverlay ? ' backgammon-group-overlay' : ''}${hidden ? ' is-hidden' : ''}`} aria-label="Tavla">
      {game ? (
        <header className="backgammon-live-top">
          {onClose ? <button type="button" className="backgammon-live-icon" aria-label="Oyundan geri" onClick={onClose}>←</button>
            : <span aria-hidden="true" />}
          <div className="backgammon-live-brand"><span>♛</span>{appName}</div>
          {gameFinished && !showResultDialog
            ? <button type="button" className="memory-result-reopen" aria-haspopup="dialog"
              onClick={() => setResultDialogDismissed(false)}>Oyun seçenekleri</button>
            : <span className="backgammon-live-series">{pairGameTable
              ? `Tur ${pairGameTable.roundNumber} · ${seriesWins ?? '0–0'}` : ''}</span>}
        </header>
      ) : (
        <header className="backgammon-heading">
          <div><p className="eyebrow">{pairMode ? 'İKİLİ ODA · EŞLEŞME KOLTUĞU' : requireParticipationToStart ? 'HERKESE AÇIK ÖZEL ODA · 2 OYUNCU' : isPublic ? 'PUBLIC ODA · KOLTUKTAKİLER' : 'ÖZEL ODA · 2 OYUNCU'}</p><h2>Tavla</h2></div>
          {onClose && <button className="ghost-button" onClick={onClose}>Kapat</button>}
        </header>
      )}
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
            : requireParticipationToStart ? 'İki oyuncu katıldığında tavla otomatik başlar.' : 'İki oyuncu hazır olduğunda tavla başlayabilir.'}</p>
          {(!requireParticipationToStart || canJoinGame) &&
            <button className="primary-button" disabled={!connected || !canJoinGame || (isPublic && !seated) || pairGameQueue !== null || busy} onClick={() => void run(onStart)}>
              {pairGameQueue ? 'Eşleşme aranıyor…' : pairMode ? 'Rakip ara' : requireParticipationToStart ? 'Başlatmayı tekrar dene' : 'Oyunu başlat'}
            </button>}
          {pairGameQueue && onCancelQueue && <button className="secondary-button" disabled={!connected || busy}
            onClick={() => void run(onCancelQueue)}>Eşleşmeyi iptal et</button>}
        </div>
      ) : (
        <>
          {canAct && <div className="backgammon-turn-announcement" role="status">
            <strong>SIRA SENDE</strong>
            <span>{game.dice.length === 0 ? 'Zar atabilirsin' : 'Hamleni yapabilirsin'}</span>
          </div>}
          <div className="backgammon-live-players">
            <div className={`backgammon-live-side backgammon-live-side-left${canAct && player === 0 ? ' is-turn' : ''}`}>
              <Avatar avatarId={members.find((member) => member.accountId === game.players[0])?.avatarId ??
                tournamentPlayers?.find((playerInfo) => playerInfo.accountId === game.players[0])?.avatarId}
                name={names[0]} className="backgammon-live-avatar" />
              <div className="backgammon-live-player-info">
                <strong>{names[0]}</strong>
                <small>{game.turn === 0 ? player === 0 ? '● SIRA SENDE' : '● Sıra' : 'Hazır'}</small>
              </div>
            </div>
            <div className="backgammon-live-turn">
              <span aria-hidden="true">{game.turn === 0 ? '♠' : '◆'}</span>
              <strong>Sıra: {names[game.turn]}</strong>
            </div>
            <div>
              <div className={`backgammon-live-side backgammon-live-side-right${canAct && player === 1 ? ' is-turn' : ''}`}>
                <div className="backgammon-live-player-info">
                  <strong>{names[1]}</strong>
                  <small>{game.turn === 1 ? player === 1 ? '● SIRA SENDE' : '● Sıra' : 'Hazır'}</small>
                </div>
                <Avatar avatarId={members.find((member) => member.accountId === game.players[1])?.avatarId ??
                  tournamentPlayers?.find((playerInfo) => playerInfo.accountId === game.players[1])?.avatarId}
                  name={names[1]} className="backgammon-live-avatar" />
              </div>
              <div className="backgammon-live-score" aria-label={`Toplanan pullar: ${game.off[0]} – ${game.off[1]}`}>
                <strong>{game.off[0]} : {game.off[1]}</strong>
                <small>TOPLANAN</small>
              </div>
            </div>
          </div>
          <div className="backgammon-status" role="status">
            <strong>{game.winner !== null ? `${names[game.winner]} kazandı${game.mars ? ' · Mars!' : ''}` : `${names[game.turn]} sırası${canAct ? ' · Sıra sende' : ''}`}</strong>
            <span>{game.message}{onlinePlayers < 2 ? ' Diğer oyuncu bekleniyor.' : ''}</span>
          </div>
          <div className="backgammon-players">
            {names.map((name, index) => (
              <span key={game.players[index]}><i className={`backgammon-token ${index === 0 ? 'light' : 'dark'}`} /> {name}{player === index ? ' (sen)' : ''} · Toplanan: {game.off[index]}</span>
            ))}
          </div>
          <div className="backgammon-board" aria-label="Tavla tahtası">
            <div className="backgammon-row top">{Array.from({ length: 12 }, (_, i) => point(player === 1 ? i : 12 + i))}</div>
            <div className="backgammon-middle">
              <button
                type="button"
                className={`backgammon-bar${selected === 24 ? ' selected' : ''}`}
                disabled={busy || !legal.some((choice) => choice.from === 24)}
                onClick={() => selectPoint(24)}
                aria-pressed={selected === 24}
                aria-label={`Kırık taşlar: ${names[0]} ${game.bar[0]} açık renk, ${names[1]} ${game.bar[1]} koyu renk`}
              >
                <span>Kırık</span>
                {game.bar[0] > 0 && <span className="backgammon-bar-checker light" aria-hidden="true">{game.bar[0]}</span>}
                {game.bar[1] > 0 && <span className="backgammon-bar-checker dark" aria-hidden="true">{game.bar[1]}</span>}
              </button>
              {game.lastRoll.length > 0 && (
                <div className="backgammon-live-dice" aria-label={`Atılan zarlar: ${game.lastRoll.join(' ve ')}`}>
                  {game.lastRoll.slice(0, 2).map((die, index) => (
                    <BackgammonDie key={`${die}-${index}`} value={die} />
                  ))}
                </div>
              )}
              <span>Son zar: {game.lastRoll.join(' – ')} · Kalan: {game.dice.length ? game.dice.join(', ') : '—'}</span>
            </div>
            <div className="backgammon-row bottom">{Array.from({ length: 12 }, (_, i) => point(player === 1 ? 23 - i : 11 - i))}</div>
          </div>
          {game.winner !== null && showResultDialog && (
            <div className="memory-result-backdrop">
              <section className="memory-result-dialog" role="dialog" aria-modal="true"
                aria-labelledby="backgammon-result-title" aria-describedby="backgammon-result-description">
                <button type="button" className="memory-result-close"
                  onClick={() => setResultDialogDismissed(true)}>Sonucu gör</button>
                <h2 id="backgammon-result-title">Oyun bitti</h2>
                <p id="backgammon-result-description">{names[game.winner]} kazandı{game.mars ? ' · Mars!' : ''}</p>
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
                  onClick={() => void run(onStart)}>{pairMode ? 'Yeni rakip ara' : 'Yeni oyun'}</button>}
              </section>
            </div>
          )}
          {game.winner === null && <div className="backgammon-actions backgammon-live-actions">
                <button type="button" className="backgammon-live-action backgammon-live-bear"
                  disabled={busy || bearOffChoices.length === 0} onClick={() => chooseMove(bearOffChoices, -1)}>
                  <b aria-hidden="true">↑</b><span>Topla</span>
                </button>
                {game.dice.length === 0 ? (
                  <button type="button" className={`backgammon-live-action backgammon-live-roll${canAct ? ' is-turn' : ''}`}
                    disabled={!canAct || busy} onClick={() => void run(onRoll)}>
                    <b aria-hidden="true">⚄</b>
                    <span>{canAct ? `Zar At · ${displayedRollCountdown}s` : 'Zar At'}</span>
                  </button>
                ) : (
                  <button type="button" className={`backgammon-live-action backgammon-live-roll${canAct ? ' is-turn' : ''}`}
                    disabled={!canAct || busy || choices.length === 0} onClick={() => chooseMove(choices, 'all')}>
                    <b aria-hidden="true">◆</b>
                    <span>{canAct
                      ? `${choices.length === 1 ? 'Hamleyi Oyna' : 'Hamle Seç'} · ${displayedMoveCountdown}s`
                      : choices.length === 1 ? 'Hamleyi Oyna' : 'Hamle Seç'}</span>
                  </button>
                )}
                <button type="button" className="backgammon-live-action backgammon-live-state" disabled>
                  <span className="backgammon-live-state-dice" aria-hidden="true">
                    {game.lastRoll.length
                      ? game.lastRoll.slice(0, 2).map((die, index) => <BackgammonDie key={`${die}-${index}`} value={die} />)
                      : '—'}
                  </span>
                  <span>{canAct ? 'Hamle Seç' : 'Bekle'}</span>
                </button>
            {moveMenu !== null && menuChoices.length > 1 && (
              <div className="backgammon-moves" role="group" aria-label="Seçilen pulun hamleleri">
                <strong>Hamle seç</strong>
                {menuChoices.map((choice) => (
                  <button className="secondary-button" key={`${choice.from}-${choice.to}-${choice.die}`} disabled={busy} onClick={() => move(choice)}>
                    {pointName(choice.to)} · {choice.die}
                  </button>
                ))}
                <button type="button" className="ghost-button" onClick={() => setMoveMenu(null)}>Kapat</button>
              </div>
            )}
          </div>}
          <details className="backgammon-rules">
            <summary>Nasıl oynanır?</summary>
            <p>Açık renk 24’ten 1’e, koyu renk 1’den 24’e ilerler. Zarları mümkün olduğunca kullan; çift zar dört kez oynanır. Tek rakip pulunu kırabilirsin. Kırık pul önce oyuna girmeli. Bütün pulların son altı hanedeyken topla; rakip hiç toplamadan bitirirsen mars olur.</p>
          </details>
        </>
      )}
    </section>
  )
}
