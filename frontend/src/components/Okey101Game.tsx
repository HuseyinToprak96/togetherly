import { useEffect, useMemo, useState } from 'react'
import { TransientError } from './TransientError'
import { getOkey101PairQueueStats, type Okey101PairQueueStats } from '../lib/api'
import type { Member, Okey101Color, Okey101PairQueue, Okey101State, Okey101Tile } from '../lib/types'

type MoveTile = { tileId: number; color: Okey101Color; number: number }
type Props = {
  game: Okey101State | null
  members: Member[]
  myAccountId?: string | null
  isPublic?: boolean
  crossRoom?: boolean
  canStart: boolean
  matchFee: number | null
  pairQueue?: Okey101PairQueue | null
  onPairConsent?: (consent: boolean) => Promise<void | undefined>
  connected: boolean
  onStart: (expectedMatchFee: number) => Promise<void | undefined>
  onDraw: () => Promise<void | undefined>
  onTakeDiscard: () => Promise<void | undefined>
  onOpen: (pairs: boolean, groups: MoveTile[][]) => Promise<void | undefined>
  onPlayMeld: (tiles: MoveTile[]) => Promise<void | undefined>
  onAddToMeld: (meldIndex: number, tiles: MoveTile[]) => Promise<void | undefined>
  onDiscard: (tileId: number) => Promise<void | undefined>
  onAdvance: () => Promise<void | undefined>
  onPostFlag?: (expectedPrice: number) => Promise<void | undefined>
  onCancelFlag?: () => Promise<void | undefined>
  flagFee?: number | null
  flagActive?: boolean
  onClose?: () => void
  onDismiss?: () => void
}

const colors: Record<Okey101Color, string> = { 0: 'Kırmızı', 1: 'Mavi', 2: 'Siyah', 3: 'Sarı' }

function tileName(tile: Okey101Tile) {
  return `${colors[tile.color]} ${tile.number}${tile.isJoker ? ' · Okey' : tile.isFalseJoker ? ' · Sahte okey' : ''}`
}

export function Okey101Game({
  game, members, myAccountId, isPublic = false, crossRoom = false, canStart, matchFee, pairQueue, onPairConsent,
  onPostFlag, onCancelFlag, flagFee, flagActive = false, connected,
  onStart, onDraw, onTakeDiscard, onOpen, onPlayMeld, onAddToMeld, onDiscard, onAdvance, onClose, onDismiss,
}: Props) {
  const [selected, setSelected] = useState<number[]>([])
  const [groups, setGroups] = useState<MoveTile[][]>([])
  const [pairs, setPairs] = useState(false)
  const [selectedMeld, setSelectedMeld] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  const [pairQueueStats, setPairQueueStats] = useState<Okey101PairQueueStats | null>(null)
  const [pairQueueStatsError, setPairQueueStatsError] = useState<string | null>(null)
  const round = game?.round
  const eligible = members.filter((member) => !isPublic || member.seatIndex != null)
  const onlinePlayers = new Set(eligible.flatMap((member) => member.accountId ? [member.accountId] : [])).size
  const playerIndex = round?.players.findIndex((player) => player.accountId === myAccountId) ?? -1
  const myPlayer = playerIndex >= 0 ? round?.players[playerIndex] : undefined
  const consentedPlayerIds = pairQueue?.consentedPlayerIds ?? []
  const waitingForPartner = onPairConsent && consentedPlayerIds.length === 1
  const waitingForAnotherRoom = onPairConsent && consentedPlayerIds.length === 2
  const myConsent = myAccountId ? consentedPlayerIds.includes(myAccountId) : false
  const pairGameStarted = Boolean(game)
  const canAct = connected && (crossRoom || onlinePlayers === 4) && playerIndex >= 0 && (!isPublic || eligible.some((member) => member.accountId === myAccountId)) &&
    Boolean(round && !round.finished && round.turn === myAccountId)
  const selectedTiles = useMemo(() => round?.myTiles.filter((tile) => selected.includes(tile.id)) ?? [], [round?.myTiles, selected])
  const nameFor = (accountId: string) => members.find((member) => member.accountId === accountId)?.displayName ?? 'Oyuncu'
  const moves = (tiles = selectedTiles): MoveTile[] => tiles.map((tile) => ({ tileId: tile.id, color: tile.color, number: tile.number }))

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
    try { await action(); setSelected([]) }
    catch { /* The room hook displays the server error. */ }
    finally { setBusy(false) }
  }

  const stageGroup = () => {
    if (!selectedTiles.length) return
    setGroups((current) => [...current, moves()])
    setSelected([])
  }

  const toggleTile = (id: number) => setSelected((current) =>
    current.includes(id) ? current.filter((tileId) => tileId !== id) : [...current, id])

  return (
    <section className="backgammon" aria-label="Eşli 101 Okey">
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
          <p>{onlinePlayers}/4 oyuncu odada. Oyun başlayınca her oyuncu yalnızca kendi taşlarını görür.</p>
          <p>{matchFee === null ? 'Karşılaşma ücreti yükleniyor…' : matchFee > 0
            ? `Karşılaşma ücreti: ${matchFee} Altın / oyuncu`
            : 'Eşleşme ücretsizdir.'}</p>
          <button className="primary-button" disabled={!connected || !canStart || onlinePlayers !== 4 || busy || matchFee === null}
            onClick={() => {
              if (matchFee === null) return
              if (matchFee > 0 && !window.confirm(`Karşılaşma ücreti oyuncu başına ${matchFee} Altın. Devam edilsin mi?`)) return
              void run(() => onStart(matchFee))
            }}>Karşılaşmayı başlat</button>
        </div>
      ) : round && (
        <>
          <div className="backgammon-status" role="status">
            <strong>{game.finished ? 'Karşılaşma tamamlandı' : round.finished ? 'El tamamlandı' :
              `${nameFor(round.turn)} sırası${canAct ? ' · Sıra sende' : ''}`}</strong>
            <span>El {game.roundNumber} · Gösterge: {tileName(round.indicator)} · Ortada {round.stockCount} taş</span>
          </div>
          <div className="backgammon-players">
            {round.players.map((player, index) => (
              <span key={player.accountId}>{nameFor(player.accountId)}{player.accountId === myAccountId ? ' (sen)' : ''}
                {' · '}{player.tileCount} taş{player.opened ? ' · açtı' : ''}{index % 2 === 0 ? ' · Takım 1' : ' · Takım 2'}</span>
            ))}
            <span>Takım puanları: {game.teamScores[0]} / {game.teamScores[1]}</span>
          </div>
          {round.finished && !game.finished && (
            <div className="backgammon-actions">
              <p>{round.winner ? `${nameFor(round.winner)} eli bitirdi.` : 'Taş bitti; el puanlandı.'}</p>
              <button className="primary-button" disabled={!connected || busy || playerIndex < 0} onClick={() => void run(onAdvance)}>Sonraki el</button>
            </div>
          )}
          {round.lastDiscard && <p className="memory-rules">Yerdeki son taş: {tileName(round.lastDiscard)}</p>}
          <div className="memory-board-scroll" aria-label="101 Okey taşların">
            <div className="backgammon-players">
              {round.myTiles.map((tile) => (
                <button key={tile.id} type="button" className={`secondary-button${selected.includes(tile.id) ? ' selected' : ''}`}
                  aria-pressed={selected.includes(tile.id)} disabled={!canAct || busy}
                  onClick={() => toggleTile(tile.id)}>{tileName(tile)}</button>
              ))}
            </div>
          </div>
          {!round.finished && (
            <div className="backgammon-actions">
              {round.mustDraw ? (
                <>
                  <button className="primary-button" disabled={!canAct || busy || round.stockCount === 0} onClick={() => void run(onDraw)}>Ortadan taş çek</button>
                  <button className="secondary-button" disabled={!canAct || busy || !round.lastDiscard} onClick={() => void run(onTakeDiscard)}>Yerden taşı al</button>
                </>
              ) : canAct && (
                <>
                  {!myPlayer?.opened ? (
                    <>
                      <label className="room-toggle">
                        <input type="checkbox" checked={pairs} onChange={(event) => setPairs(event.target.checked)} />
                        Çift açılışı
                      </label>
                      <button className="secondary-button" disabled={busy || selected.length < 2} onClick={stageGroup}>Seçilenleri grup yap</button>
                      {groups.length > 0 && <button className="primary-button" disabled={busy} onClick={() => void run(() => onOpen(pairs, selectedTiles.length ? [...groups, moves()] : groups))}>
                        {pairs ? 'Çiftleri aç' : 'Açılışı yap'}
                      </button>}
                      {groups.length > 0 && <button className="ghost-button" disabled={busy} onClick={() => setGroups([])}>Grupları temizle ({groups.length})</button>}
                    </>
                  ) : (
                    <>
                      <button className="secondary-button" disabled={busy || selected.length < 3}
                        onClick={() => void run(() => onPlayMeld(moves()))}>Peri masaya koy</button>
                      <button className="secondary-button" disabled={busy || selected.length === 0 || selectedMeld === null}
                        onClick={() => void run(() => onAddToMeld(selectedMeld!, moves()))}>Seçili pere işle</button>
                    </>
                  )}
                  <button className="primary-button" disabled={busy || selected.length !== 1}
                    onClick={() => void run(() => onDiscard(selected[0]))}>Taş at</button>
                </>
              )}
            </div>
          )}
          {round.melds.length > 0 && (
            <div className="backgammon-players" aria-label="Masadaki perler">
              {round.melds.map((meld, index) => (
                <button key={`${meld.owner}-${index}`} type="button" className="secondary-button"
                  aria-pressed={selectedMeld === index} disabled={meld.isPair}
                  onClick={() => setSelectedMeld(index)}>
                  {meld.tiles.map((placement) => `${colors[placement.color]} ${placement.number}`).join(' · ')}
                </button>
              ))}
            </div>
          )}
          {game.finished && <p className="backgammon-status">Karşılaşma puanları: {game.teamScores[0]} / {game.teamScores[1]}</p>}
          {game.finished && onDismiss && <button className="secondary-button" onClick={onDismiss}>Masadan ayrıl</button>}
        </>
      )}
      <p className="memory-rules">Taş çekip sıranı bir taş atarak bitir. 101 puanlık geçerli perlerle açıl; beş çiftle açılış da desteklenir. Eşler 1–3 ve 2–4 olarak oynar.</p>
    </section>
  )
}
