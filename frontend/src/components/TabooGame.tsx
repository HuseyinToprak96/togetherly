import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { Avatar } from '../lib/avatars'
import type { Member, TabooState } from '../lib/types'

type Props = {
  state: TabooState | null
  members: Member[]
  me: string
  serverOffset: number
  isPublic: boolean
  isOneToOne: boolean
  connected: boolean
  onStart: () => Promise<void | undefined>
  onCorrect: () => Promise<void | undefined>
  onSkip: () => Promise<void | undefined>
  onBuzz: () => Promise<void | undefined>
  onEndTurn: () => Promise<void | undefined>
  onEndGame: () => Promise<void | undefined>
  onClose?: () => void
}

export function TabooGame({
  state, members, me, serverOffset, isPublic, isOneToOne, connected,
  onStart, onCorrect, onSkip, onBuzz, onEndTurn, onEndGame,
  onClose,
}: Props) {
  const [now, setNow] = useState(() => Date.now())
  const [busy, setBusy] = useState(false)
  const endingTurn = useRef<number | null>(null)
  const eligible = members
    .filter((member) => isPublic ? member.seatIndex != null : member.mic)
    .sort((a, b) => isPublic
      ? (a.seatIndex ?? 0) - (b.seatIndex ?? 0)
      : a.displayName.localeCompare(b.displayName, 'tr'))
  const minimumPlayers = isOneToOne ? 2 : 4
  const enoughPlayers = eligible.length >= minimumPlayers && eligible.length % 2 === 0
  const myPlayer = state?.players.find((player) => player.connectionId === me)
  const remaining = state ? Math.max(0, Math.ceil((state.turnEndsAt - (now + serverOffset)) / 1000)) : 0

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 250)
    return () => window.clearInterval(timer)
  }, [])

  useEffect(() => {
    if (!state || state.finished || !state.isClueGiver || remaining > 0 || endingTurn.current === state.turnNumber) return
    endingTurn.current = state.turnNumber
    void onEndTurn().catch(() => undefined)
  }, [state, remaining, onEndTurn])

  const run = async (action: () => Promise<void | undefined>) => {
    if (busy) return
    setBusy(true)
    try { await action() }
    catch { /* The room hook displays the server's error. */ }
    finally { setBusy(false) }
  }

  const players = state?.players ?? eligible.map((member, index) => ({
    connectionId: member.connectionId,
    displayName: member.displayName,
    avatarId: member.avatarId ?? null,
    team: index % 2,
  }))

  return (
    <section className="taboo-game" aria-label="Tabu oyunu">
      <header className="taboo-heading">
        <div><p className="eyebrow">{isOneToOne ? 'İKİ KİŞİLİK KELİME OYUNU' : 'TAKIM OYUNU · TABU'}</p><h2>{isOneToOne ? 'Kelimeyi anlat, arkadaşın bulsun!' : 'Kelimeyi anlat, yasaklılara dikkat et!'}</h2></div>
        <div className="taboo-heading-actions">
          {state && !state.finished && <button className="ghost-button" disabled={busy || !connected} onClick={() => void run(onEndGame)}>Oyunu bitir</button>}
          {onClose && <button className="ghost-button" onClick={onClose}>Oyun modundan çık</button>}
        </div>
      </header>

      <div className={`taboo-circle${state ? ' playing' : ''}`} aria-label={`${players.length} oyuncu daire şeklinde`}>
        <div className="taboo-circle-center">
          {state ? (
            <>
              <span className="taboo-team-score team-a">{isOneToOne ? state.players[0]?.displayName : 'Takım A'} · {state.scores[0]}</span>
              <span className="taboo-timer" role="timer" aria-label={`Kalan süre ${remaining} saniye`}>⏱ {remaining}s</span>
              <span className="taboo-team-score team-b">{isOneToOne ? state.players[1]?.displayName : 'Takım B'} · {state.scores[1]}</span>
            </>
          ) : (
            <><strong>{players.length} oyuncu</strong><span>mikrofon / koltuk</span></>
          )}
        </div>
        {players.map((player, index) => {
          const angle = (360 / Math.max(players.length, 1)) * index
          const isGiver = state?.currentClueGiver === player.connectionId
          const member = members.find((item) => item.connectionId === player.connectionId)
          const style = { '--player-angle': `${angle}deg`, '--player-count': players.length } as CSSProperties
          return (
            <div className={`taboo-circle-player team-${player.team === 0 ? 'a' : 'b'}${isGiver ? ' clue-giver' : ''}${player.connectionId === me ? ' is-me' : ''}`}
              key={player.connectionId} style={style}>
              <Avatar avatarId={player.avatarId} name={player.displayName} className="taboo-avatar" />
              <strong>{player.displayName}{player.connectionId === me ? ' (sen)' : ''}</strong>
              <small>{isGiver ? 'İpucu veriyor' : isOneToOne ? (state ? 'Tahmin ediyor' : 'Oyuncu') : `Takım ${player.team === 0 ? 'A' : 'B'}`}{member?.mic ? ' · 🎙️' : ''}</small>
            </div>
          )
        })}
      </div>

      {!state ? (
        <div className="taboo-lobby">
          <p>
            {isOneToOne
              ? 'İki mikrofon da açıkken başlayabilirsiniz. Sırayla kelimeyi anlatıp tahmin edin; yasaklı kelime yok.'
              : `Oyuncular ${isPublic ? 'ses koltuklarına oturunca' : 'mikrofonlarını açınca'} başlar. En az ${minimumPlayers} oyuncu ve çift sayı gerekir.`}
          </p>
          <button className="primary-button" disabled={!connected || !enoughPlayers || !eligible.some((member) => member.connectionId === me) || busy}
            onClick={() => void run(onStart)}>Oyunu başlat</button>
        </div>
      ) : state.finished ? (
        <div className="taboo-result" role="status">
          <h3>{state.result}</h3>
          <p>{isOneToOne ? state.players[0]?.displayName : 'Takım A'} {state.scores[0]} · {state.scores[1]} {isOneToOne ? state.players[1]?.displayName : 'Takım B'}</p>
          <button className="primary-button" disabled={!connected || !myPlayer || busy} onClick={() => void run(onStart)}>Yeniden oyna</button>
        </div>
      ) : (
        <>
          <div className="taboo-card">
            <p className="eyebrow">{!isOneToOne && `TAKIM ${state.currentTeam === 0 ? 'A' : 'B'} · `}{state.currentClueGiverName} İPUCU VERİYOR</p>
            {state.word ? (
              <>
                <h3>{state.word}</h3>
                <p>{isOneToOne ? 'Hedef kelimeyi söylemeden arkadaşına anlat.' : state.isClueGiver ? 'Bu kelimeyi takımına anlat. Aşağıdaki kelimeleri kullanma.' : 'Rakip takımın ipuçlarını takip et; yasaklı kelime söylenirse zile bas.'}</p>
                {!isOneToOne && <ul className="taboo-words">{state.forbiddenWords.map((word) => <li key={word}>{word}</li>)}</ul>}
              </>
            ) : (
              <p>{myPlayer ? `${isOneToOne ? 'Arkadaşın' : 'Takım arkadaşın'} anlatıyor. Kelimeyi bulunca ipucu veren oyuncu doğru cevabı işaretlesin.` : `Oyun sürüyor. ${isOneToOne ? 'Oyuncuları' : 'Takımları'} ve tur süresini izleyebilirsin.`}</p>
            )}
          </div>
          <div className="taboo-actions">
            {state.isClueGiver && <>
              <button className="primary-button" disabled={!connected || busy} onClick={() => void run(onCorrect)}>Doğru bildi ✓</button>
              <button className="secondary-button" disabled={!connected || busy} onClick={() => void run(onSkip)}>Pas geç</button>
              <button className="secondary-button" disabled={!connected || busy} onClick={() => void run(onEndTurn)}>Turu bitir</button>
            </>}
            {state.canBuzz && <button className="taboo-buzz-button" disabled={!connected || busy} onClick={() => void run(onBuzz)}>🚨 Yasaklı kelime!</button>}
          </div>
        </>
      )}
      <p className="taboo-rules">{isOneToOne
        ? 'Sırayla hedef kelimeyi söylemeden arkadaşına anlat; yasaklı kelime yok. Her doğru cevap anlatana 1 puan kazandırır, pas puan kazandırmaz. Turlar 60 saniyedir.'
        : 'İpucu veren, hedef kelimeyi ve yasaklı kelimeleri söylemeden takımına anlatsın. Her doğru cevap 1 puan; pas geçmek puan kazandırmaz. Rakip takım yasaklı kelime duyarsa zile basar. Turlar 60 saniyedir.'}</p>
    </section>
  )
}
