import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { Avatar } from '../lib/Avatar'
import { Icon } from './Icons'
import { tabooCircleLayout } from '../lib/tabooCircleLayout'
import type { Member, TabooPlayer, TabooState } from '../lib/types'

type Props = {
  state: TabooState | null
  members: Member[]
  selections: TabooPlayer[]
  me: string
  serverOffset: number
  isOneToOne: boolean
  blocked: boolean
  connected: boolean
  canManage: boolean
  speakingMembers?: string[]
  onStart: () => Promise<void | undefined>
  onSelectTeam: (team: number) => Promise<void | undefined>
  onLeaveTaboo: () => Promise<void | undefined>
  onSelectMember: (connectionId: string) => void
  onCorrect: () => Promise<void | undefined>
  onSkip: () => Promise<void | undefined>
  onBuzz: () => Promise<void | undefined>
  onEndTurn: () => Promise<void | undefined>
  onEndGame: () => Promise<void | undefined>
  onSetPaused: (paused: boolean) => Promise<void | undefined>
  onClose?: () => void
}

export function TabooGame({
  state, members, selections, me, serverOffset, isOneToOne, blocked, connected, canManage,
  speakingMembers = [],
  onStart, onSelectTeam, onLeaveTaboo, onSelectMember, onCorrect, onSkip, onBuzz, onEndTurn, onEndGame, onSetPaused,
  onClose,
}: Props) {
  const [now, setNow] = useState(() => Date.now())
  const [busy, setBusy] = useState(false)
  const [popupOpen, setPopupOpen] = useState(true)
  const circleScrollRef = useRef<HTMLDivElement>(null)
  const member = members.find((item) => item.connectionId === me)
  const minimumPlayers = isOneToOne ? 2 : 4
  const counts = [0, 1].map((team) => selections.filter((player) => player.team === team).length)
  const enoughPlayers = selections.length >= minimumPlayers && counts[0] === counts[1]
  const myPlayer = state?.players.find((player) => player.connectionId === me)
  const mySelection = selections.find((player) => player.connectionId === me)
  const remaining = state ? Math.max(0, Math.ceil(((state.transitionEndsAt ?? state.turnEndsAt) - (state.pausedAt ?? (now + serverOffset))) / 1000)) : 0

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 250)
    return () => window.clearInterval(timer)
  }, [])

  const run = async (action: () => Promise<void | undefined>) => {
    if (busy) return
    setBusy(true)
    try { await action() }
    catch { /* The room hook displays the server's error. */ }
    finally { setBusy(false) }
  }

  const players = state && !state.finished ? state.players : selections
  const layout = tabooCircleLayout(players.length)

  useLayoutEffect(() => {
    const scrollContainer = circleScrollRef.current
    if (!scrollContainer) return
    const centerCircle = () => {
      scrollContainer.scrollLeft = Math.max(0, (scrollContainer.scrollWidth - scrollContainer.clientWidth) / 2)
    }
    centerCircle()
    window.addEventListener('resize', centerCircle)
    return () => window.removeEventListener('resize', centerCircle)
  }, [layout.size, players.length, popupOpen])

  if (!popupOpen) return <button type="button" className="taboo-open-button" onClick={() => setPopupOpen(true)}>
    Tabu oyununu aç
  </button>

  return (
    <div className="taboo-game-backdrop" onClick={() => setPopupOpen(false)}>
    <section className="taboo-game" role="dialog" aria-modal="true" aria-labelledby="taboo-game-title"
      onClick={(event) => event.stopPropagation()}>
      <header className="taboo-heading">
        <div><p className="eyebrow">{isOneToOne ? 'İKİ KİŞİLİK KELİME OYUNU' : 'TAKIM OYUNU · TABU'}</p><h2 id="taboo-game-title">{isOneToOne ? 'Kelimeyi anlat, arkadaşın bulsun!' : 'Kelimeyi anlat, yasaklılara dikkat et!'}</h2></div>
      </header>

      <div className="taboo-heading-actions" aria-label="Oyun ayarları">
        <button type="button" className="ghost-button" onClick={() => setPopupOpen(false)}>Pencereyi gizle</button>
        {state && !state.finished && myPlayer && <button className="ghost-button" disabled={busy || !connected} onClick={() => void run(onEndGame)}>Oyunu bitir</button>}
        {state && !state.finished && canManage && <button className="ghost-button" disabled={busy || !connected} onClick={() => void run(() => onSetPaused(!state.manuallyPaused))}>{!state.manuallyPaused ? 'Süreyi durdur' : 'Süreyi devam ettir'}</button>}
        {(mySelection || member?.inTabooVoice) && <button className="ghost-button" disabled={busy || !connected} onClick={() => void run(onLeaveTaboo)}>Tabu'dan ayrıl</button>}
        {onClose && <button className="ghost-button" onClick={onClose}>Oyun modundan çık</button>}
      </div>

      {state && (state.finished ? (
        <div className="taboo-result" role="status">
          <h3>{state.result}</h3>
          <p>{isOneToOne ? state.players.find((player) => player.team === 0)?.displayName ?? 'Oyuncu A' : 'Takım A'} {state.scores[0]} · {state.scores[1]} {isOneToOne ? state.players.find((player) => player.team === 1)?.displayName ?? 'Oyuncu B' : 'Takım B'}</p>
          <button className="primary-button" disabled={!connected || !enoughPlayers || !mySelection || busy} onClick={() => void run(onStart)}>Yeniden oyna</button>
        </div>
      ) : (
        <>
          <div className="taboo-card">
            <p className="eyebrow">{!isOneToOne && `TAKIM ${state.currentTeam === 0 ? 'A' : 'B'} · `}{state.currentClueGiverName} {state.transitionEndsAt != null ? 'SIRADAKİ OYUNCU' : 'İPUCU VERİYOR'}</p>
            {state.waitingForPlayers ? <p>İki takımda da oyuncu olduğunda oyun devam edecek.</p>
              : state.pausedAt != null ? <p>Süre yönetici tarafından durduruldu.</p>
                : state.transitionEndsAt != null ? <p>Sonraki tur {remaining} saniye içinde başlayacak.</p>
                  : state.word ? <>
                    <p className="taboo-word-dialog-label">ANLATILACAK KELİME</p>
                    <h3 className="taboo-word-target">{state.word}</h3>
                    {state.forbiddenWords.length > 0 && <>
                      <p className="taboo-word-dialog-label">YASAKLI KELİMELER</p>
                      <ul className="taboo-words">{state.forbiddenWords.map((word) => <li key={word}>{word}</li>)}</ul>
                    </>}
                    <p>{state.isClueGiver
                      ? isOneToOne ? 'Hedef kelimeyi söylemeden arkadaşına anlat.' : 'Kelimeyi takımına anlat; yasaklı kelimeleri kullanma.'
                      : 'Rakip takımın ipuçlarını takip et; yasaklı kelime söylenirse zile bas.'}</p>
                    <span className="taboo-timer" role="timer" aria-label={`Kalan süre ${remaining} saniye`}>⏱ {remaining}s</span>
                  </>
                    : <p>{myPlayer ? `${isOneToOne ? 'Arkadaşın' : 'Takım arkadaşın'} anlatıyor. Kelimeyi bulunca ipucu veren oyuncu doğru cevabı işaretlesin.` : `Oyun sürüyor. ${isOneToOne ? 'Oyuncuları' : 'Takımları'} ve tur süresini izleyebilirsin.`}</p>}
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
      ))}

      <div ref={circleScrollRef} className="taboo-circle-scroll" role="region" aria-label="Oyuncu çemberi, gerekirse yatay kaydırılabilir" tabIndex={0}>
      <div className={`taboo-circle${state ? ' playing' : ''}`}
        style={{ '--circle-size': `${layout.size}px`, '--circle-padding': `${layout.padding}px`, '--card-width': `${layout.cardWidth}px`, '--card-height': `${layout.cardHeight}px` } as CSSProperties}
        aria-label={`${players.length} oyuncu daire şeklinde`}>
        <div className="taboo-circle-center">
          {state ? (
            <>
              <span className="taboo-team-score team-a">{isOneToOne ? state.players.find((player) => player.team === 0)?.displayName ?? 'Oyuncu A' : 'Takım A'} · {state.scores[0]}</span>
              <span className="taboo-timer" role="timer" aria-label={`Kalan süre ${remaining} saniye`}>{state.waitingForPlayers ? 'Oyuncu bekleniyor · ' : state.pausedAt != null ? 'Duraklatıldı · ' : state.transitionEndsAt != null ? 'Sonraki tur · ' : '⏱ '}{remaining}s</span>
              <span className="taboo-team-score team-b">{isOneToOne ? state.players.find((player) => player.team === 1)?.displayName ?? 'Oyuncu B' : 'Takım B'} · {state.scores[1]}</span>
            </>
          ) : (
            <><strong>{players.length} oyuncu</strong><span>takım seçti</span></>
          )}
        </div>
        {players.map((player, index) => {
          const isGiver = !!state && !state.finished && state.currentClueGiver === player.connectionId
          const member = members.find((item) => item.connectionId === player.connectionId)
          const voiceRemaining = member?.expiresAt == null ? null : Math.max(0, Math.ceil((member.expiresAt - (now + serverOffset)) / 1000))
          const style = { '--player-x': `${layout.positions[index].x}px`, '--player-y': `${layout.positions[index].y}px` } as CSSProperties
          return (
            <div className={`taboo-circle-player team-${player.team === 0 ? 'a' : 'b'}${isGiver ? ' clue-giver' : ''}${player.connectionId === me ? ' is-me' : ''}${speakingMembers.includes(player.connectionId) ? ' speaking' : ''}`}
              key={player.connectionId} style={style}>
              <button type="button" className="taboo-player-trigger" onClick={() => { setPopupOpen(false); onSelectMember(player.connectionId) }} aria-label={`${player.displayName} profilini aç`}>
                <Avatar avatarId={player.avatarId} name={player.displayName} className="taboo-avatar" />
                <strong>{player.displayName}{player.connectionId === me ? ' (sen)' : ''}</strong>
              </button>
              {isGiver
                ? <small className="taboo-turn-label" aria-label={state?.transitionEndsAt != null ? 'Sıradaki oyuncu' : 'Sırası gelen oyuncu'}>{state?.transitionEndsAt != null ? 'Sıradaki' : 'Sıra onda'}</small>
                : <small>{isOneToOne ? (state ? 'Tahmin ediyor' : 'Oyuncu') : `Takım ${player.team === 0 ? 'A' : 'B'}`}</small>}
              {!member?.mic && <small className="microphone-closed" role="img" aria-label="Mikrofon kapalı"><Icon name="microphone-off" /></small>}
              {voiceRemaining !== null && <small className="room-person-expiry" aria-label={`Koltuk süresi ${voiceRemaining} saniye`}>⏱ {Math.floor(voiceRemaining / 60)}:{String(voiceRemaining % 60).padStart(2, '0')}</small>}
            </div>
          )
        })}
      </div>
      </div>

      {(!state || state.finished || !myPlayer) && (
        <div className="taboo-team-select">
          <p>{blocked ? 'Kurucu izin verene kadar oyuna katılamazsın.' : state && !state.finished && mySelection ? 'Oyun bitene kadar takımın değişmez.' : 'Takımını seç; oyuncu sayıları dengeli kalır.'}</p>
          {[0, 1].map((team) => (
            <button key={team} className="secondary-button" disabled={!connected || blocked || busy || mySelection?.team === team}
              onClick={() => void run(() => onSelectTeam(team))}>Takım {team === 0 ? 'A' : 'B'} · {counts[team]} kişi</button>
          ))}
        </div>
      )}
      {!state && (
        <div className="taboo-lobby">
          <p>
            {isOneToOne
              ? 'İki oyuncu farklı takımları seçerek başlayabilir. Yasaklı kelime yok.'
              : `En az ${minimumPlayers} oyuncu eşit takımları seçince oyun başlayabilir.`}
          </p>
          <button className="primary-button" disabled={!connected || !enoughPlayers || !mySelection || busy}
            onClick={() => void run(onStart)}>Oyunu başlat</button>
        </div>
      )}

      <p className="taboo-rules">{isOneToOne
        ? 'Sırayla hedef kelimeyi söylemeden arkadaşına anlat; yasaklı kelime yok. Her doğru cevap anlatana 1 puan kazandırır, pas puan kazandırmaz. Turlar 60 saniyedir.'
        : 'İpucu veren, hedef kelimeyi ve yasaklı kelimeleri söylemeden takımına anlatsın. Her doğru cevap 1 puan; pas geçmek puan kazandırmaz. Rakip takım yasaklı kelime duyarsa zile basar. Turlar 60 saniyedir.'}</p>
    </section>
    </div>
  )
}
