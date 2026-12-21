import { useEffect, useState } from 'react'
import { TransientError } from './TransientError'
import { Okey101Table } from './Okey101Table'
import { PublicGameParticipation } from './PublicGameParticipation'
import { getOkey101PairQueueStats, type Okey101PairQueueStats } from '../lib/api'
import type { Okey101MoveTile } from '../lib/okey101Rack'
import type { Member, Okey101PairQueue, Okey101State } from '../lib/types'

type Props = {
  game: Okey101State | null
  members: Member[]
  myAccountId?: string | null
  isPublic?: boolean
  publicGameParticipantAccountIds?: string[]
  crossRoom?: boolean
  canStart: boolean
  matchFee: number | null
  pairQueue?: Okey101PairQueue | null
  onPairConsent?: (consent: boolean) => Promise<void | undefined>
  connected: boolean
  onStart: (expectedMatchFee: number) => Promise<void | undefined>
  onSetPublicGameParticipation?: (participate: boolean) => Promise<void | undefined>
  onDraw: () => Promise<void | undefined>
  onTakeDiscard: () => Promise<void | undefined>
  onOpen: (pairs: boolean, groups: Okey101MoveTile[][]) => Promise<void | undefined>
  onPlayMeld: (tiles: Okey101MoveTile[]) => Promise<void | undefined>
  onAddToMeld: (meldIndex: number, tiles: Okey101MoveTile[]) => Promise<void | undefined>
  onDiscard: (tileId: number) => Promise<void | undefined>
  onAdvance: () => Promise<void | undefined>
  onPostFlag?: (expectedPrice: number) => Promise<void | undefined>
  onCancelFlag?: () => Promise<void | undefined>
  flagFee?: number | null
  flagActive?: boolean
  onClose?: () => void
  onDismiss?: () => void
  mutedOpponentIds?: string[]
  onToggleOpponentMute?: (accountId: string) => void
}

export function Okey101Game({
  game, members, myAccountId, isPublic = false, publicGameParticipantAccountIds = [], crossRoom = false, canStart, matchFee, pairQueue, onPairConsent,
  onPostFlag, onCancelFlag, flagFee, flagActive = false, connected,
  onStart, onSetPublicGameParticipation, onDraw, onTakeDiscard, onOpen, onPlayMeld, onAddToMeld, onDiscard, onAdvance, onClose, onDismiss,
  mutedOpponentIds, onToggleOpponentMute,
}: Props) {
  const [busy, setBusy] = useState(false)
  const [pairQueueStats, setPairQueueStats] = useState<Okey101PairQueueStats | null>(null)
  const [pairQueueStatsError, setPairQueueStatsError] = useState<string | null>(null)
  const round = game?.round
  const eligible = members.filter((member) => !isPublic || member.seatIndex != null)
  const onlinePlayers = isPublic
    ? new Set(eligible.flatMap((member) => member.accountId && publicGameParticipantAccountIds.includes(member.accountId) ? [member.accountId] : [])).size
    : new Set(eligible.flatMap((member) => member.accountId ? [member.accountId] : [])).size
  const playerIndex = round?.players.findIndex((player) => player.accountId === myAccountId) ?? -1
  const consentedPlayerIds = pairQueue?.consentedPlayerIds ?? []
  const waitingForPartner = onPairConsent && consentedPlayerIds.length === 1
  const waitingForAnotherRoom = onPairConsent && consentedPlayerIds.length === 2
  const myConsent = myAccountId ? consentedPlayerIds.includes(myAccountId) : false
  const pairGameStarted = Boolean(game)
  const canAct = connected && (!isPublic || eligible.some((member) => member.accountId === myAccountId) && publicGameParticipantAccountIds.includes(myAccountId ?? '')) &&
    (crossRoom || isPublic || onlinePlayers === 4) && playerIndex >= 0 &&
    Boolean(round && !round.finished && round.turn === myAccountId)
  const nameFor = (accountId: string) => members.find((member) => member.accountId === accountId)?.displayName ?? 'Oyuncu'

  useEffect(() => {
    if (!crossRoom || !onPairConsent || pairGameStarted) return
    let active = true
    const refresh = () => {
      void getOkey101PairQueueStats().then((stats) => {
        if (active) { setPairQueueStats(stats); setPairQueueStatsError(null) }
      }).catch((error: unknown) => {
        if (active) setPairQueueStatsError(error instanceof Error ? error.message : 'Eşleşme kuyruğu bilgisi alınamadı.')
      })
    }
    refresh()
    const timer = window.setInterval(refresh, 10000)
    return () => { active = false; window.clearInterval(timer) }
  }, [consentedPlayerIds.length, crossRoom, onPairConsent, pairGameStarted])

  const run = async (action: () => Promise<void | undefined>) => {
    if (busy) return
    setBusy(true)
    try { await action() }
    catch { /* The room hook displays the server error. */ }
    finally { setBusy(false) }
  }

  return (
    <section className="backgammon okey101-game" aria-label="Eşli 101 Okey">
      <header className="backgammon-heading">
        <div><p className="eyebrow">{isPublic ? 'PUBLIC ODA · KOLTUKTAKİLER' : 'ÖZEL ODA · 4 OYUNCU'}</p><h2>Eşli 101 Okey</h2></div>
        {onClose && <button className="ghost-button" onClick={onClose}>Kapat</button>}
      </header>
      {onPostFlag && onCancelFlag && (
        <div className="backgammon-actions">
          {flagActive ? (
            <button className="secondary-button" disabled={!connected || busy}
              onClick={() => void run(onCancelFlag)}>Bayrağı kaldır</button>
          ) : (
            <button className="primary-button" disabled={!connected || busy || typeof flagFee !== 'number'}
              onClick={() => {
                if (typeof flagFee !== 'number') return
                if (flagFee > 0 && !window.confirm(`Eşleşme bayrağı için ${flagFee} Altın ödenecek. Bayrak kaldırılırsa ücret iade edilmeyecek. Devam edilsin mi?`)) return
                void run(() => onPostFlag(flagFee))
              }}>
                {typeof flagFee !== 'number' ? 'Bayrak ücreti yükleniyor…' : flagFee > 0 ? `Eşleşme bayrağı gönder (${flagFee} Altın)` : 'Eşleşme bayrağı gönder'}
            </button>
          )}
        </div>
      )}
      {crossRoom && game && (
        <div className="okey101-match-found" role="status" aria-live="polite">
          <strong>İkili eşleşme bulundu!</strong>
          <span>Dört oyuncu aynı 101 Okey masasında. İlk el başladı; sıra sana geldiğinde taşlarını oynayabilirsin.</span>
        </div>
      )}
      {!game ? (
        <div className="backgammon-wait">
          {isPublic && onSetPublicGameParticipation && <PublicGameParticipation
            participantAccountIds={publicGameParticipantAccountIds}
            myAccountId={myAccountId}
            maxPlayers={4}
            connected={connected}
            onChange={onSetPublicGameParticipation}
          />}
          {onPairConsent && (
            <>
              <div className="pair-match-progress" role="status" aria-live="polite">
                <strong>{waitingForAnotherRoom
                  ? 'İkiniz de hazırsınız'
                  : waitingForPartner
                    ? `${nameFor(consentedPlayerIds[0])} onayladı`
                    : 'İkili eşleşmeye katıl'}</strong>
                <span>{waitingForAnotherRoom
                  ? 'Başka bir ikili oda aranıyor. Eşleşme bulununca oyun bu ekranda otomatik açılacak.'
                  : waitingForPartner
                    ? 'Eşleşme için diğer oda arkadaşının da onayı gerekiyor.'
                    : 'Sen ve oda arkadaşın onay verdiğinizde başka bir ikili odayla eşleşeceksiniz.'}</span>
                <span className="pair-match-count">{consentedPlayerIds.length}/2 oda arkadaşı onayladı</span>
                {pairQueueStats
                  ? <span className="pair-match-count">Eşleşme kuyruğunda {pairQueueStats.waitingPlayers} kişi · {pairQueueStats.waitingRooms} ikili oda bekliyor{pairQueueStats.pendingRooms > 0 ? ` · ${pairQueueStats.pendingRooms} oda onay bekliyor` : ''}</span>
                  : pairQueueStatsError ? <TransientError message={pairQueueStatsError}><span>Kuyruk bilgisi alınamadı: {pairQueueStatsError}</span></TransientError>
                    : <span>Kuyruk bilgisi yükleniyor…</span>}
              </div>
              <button className={myConsent ? 'secondary-button' : 'primary-button'}
                disabled={!connected || busy || (!myConsent && matchFee === null)}
                onClick={() => {
                  if (!myConsent && matchFee !== null && matchFee > 0 &&
                    !window.confirm(`Karşılaşmaya katılmak için ${matchFee} Altın ödenecek. Devam edilsin mi?`)) return
                  void run(() => onPairConsent(!myConsent))
                }}>{myConsent ? 'Eşleşmeden ayrıl' : 'Karşılaşmayı kabul et'}</button>
            </>
          )}
          <p>{isPublic ? `${publicGameParticipantAccountIds.length}/4 oyuncu katıldı.` : `${onlinePlayers}/4 oyuncu odada.`} Oyun başlayınca her oyuncu yalnızca kendi taşlarını görür.</p>
          <p>{matchFee === null ? 'Karşılaşma ücreti yükleniyor…' : matchFee > 0
            ? `Karşılaşma ücreti: ${matchFee} Altın / oyuncu`
            : 'Eşleşme ücretsizdir.'}</p>
          <button className="primary-button" disabled={!connected || !canStart || (isPublic ? publicGameParticipantAccountIds.length !== 4 : onlinePlayers !== 4) || busy || matchFee === null}
            onClick={() => {
              if (matchFee === null) return
              if (matchFee > 0 && !window.confirm(`Karşılaşma ücreti oyuncu başına ${matchFee} Altın. Devam edilsin mi?`)) return
              void run(() => onStart(matchFee))
            }}>Karşılaşmayı başlat</button>
        </div>
      ) : round && <Okey101Table key={`${game.roundNumber}-${round.indicator.id}-${myAccountId ?? 'spectator'}`} game={game}
        members={members} myAccountId={myAccountId} canAct={canAct} connected={connected} onDraw={onDraw}
        onTakeDiscard={onTakeDiscard} onOpen={onOpen} onPlayMeld={onPlayMeld} onAddToMeld={onAddToMeld}
        onDiscard={onDiscard} onAdvance={onAdvance} onDismiss={onDismiss}
        mutedOpponentIds={mutedOpponentIds} onToggleOpponentMute={crossRoom ? onToggleOpponentMute : undefined} />}
      <p className="memory-rules">Taş çekip sıranı bir taş atarak bitir. 101 puanlık geçerli perlerle açıl; beş çiftle açılış da desteklenir. Eşler 1–3 ve 2–4 olarak oynar.</p>
    </section>
  )
}
