import { Fragment, useRef, useState, type PointerEvent } from 'react'
import { Avatar } from '../lib/Avatar'
import { TransientError } from './TransientError'
import { canAddTileToMeld, getRackGroupBreaks, getRackPairCount, getRackRowBreak, getSeriesRackPoints, groupOpeningTiles, makeMoves, moveRackTile, reconcileRack, sortRack, type Okey101MoveTile } from '../lib/okey101Rack'
import type { Member, Okey101Color, Okey101State, Okey101Tile } from '../lib/types'

type Props = {
  game: Okey101State
  members: Member[]
  myAccountId?: string | null
  canAct: boolean
  connected: boolean
  onDraw: () => Promise<void | undefined>
  onTakeDiscard: () => Promise<void | undefined>
  onOpen: (pairs: boolean, groups: Okey101MoveTile[][]) => Promise<void | undefined>
  onPlayMeld: (tiles: Okey101MoveTile[]) => Promise<void | undefined>
  onAddToMeld: (meldIndex: number, tiles: Okey101MoveTile[]) => Promise<void | undefined>
  onDiscard: (tileId: number) => Promise<void | undefined>
  onAdvance: () => Promise<void | undefined>
  onDismiss?: () => void
  mutedOpponentIds?: string[]
  onToggleOpponentMute?: (accountId: string) => void
}

const colors: Record<Okey101Color, string> = { 0: 'Kırmızı', 1: 'Mavi', 2: 'Siyah', 3: 'Sarı' }
const colorList: Okey101Color[] = [0, 1, 2, 3]

function tileName(tile: Okey101Tile) {
  return `${colors[tile.color]} ${tile.number}${tile.isJoker ? ' · Okey' : tile.isFalseJoker ? ' · Sahte okey' : ''}`
}

function TileFace({ tile, color = tile.color, number = tile.number }: { tile: Okey101Tile; color?: Okey101Color; number?: number }) {
  return <span className={`okey101-tile-face color-${color}`} aria-hidden="true">
    <strong>{tile.isFalseJoker ? '★' : number}</strong>
    <small>{tile.isJoker ? 'OKEY' : tile.isFalseJoker ? 'SAHTE' : '●'}</small>
  </span>
}

export function Okey101Table({ game, members, myAccountId, canAct, connected, onDraw, onTakeDiscard,
  onOpen, onPlayMeld, onAddToMeld, onDiscard, onAdvance, onDismiss, mutedOpponentIds = [], onToggleOpponentMute }: Props) {
  const round = game.round
  const [order, setOrder] = useState<number[]>(() => sortRack(round.myTiles, 'series'))
  const [sortMode, setSortMode] = useState<'series' | 'pairs'>('series')
  const [selected, setSelected] = useState<number[]>([])
  const [selectedMeld, setSelectedMeld] = useState<number | null>(null)
  const [requestedMeldRound, setRequestedMeldRound] = useState<number | null>(null)
  const [showDiscardHistory, setShowDiscardHistory] = useState(false)
  const [dismissedAutoMelds, setDismissedAutoMelds] = useState<{ roundNumber: number; tileCount: number } | null>(null)
  const [openingError, setOpeningError] = useState<string | null>(null)
  const [processedIds, setProcessedIds] = useState<number[]>([])
  const [substitutions, setSubstitutions] = useState<Record<number, { color: Okey101Color; number: number }>>({})
  const [dragged, setDragged] = useState<{ tile: Okey101Tile; x: number; y: number } | null>(null)
  const [dragError, setDragError] = useState<string | null>(null)
  const dragRef = useRef<{ tile: Okey101Tile; pointerId: number; x: number; y: number; active: boolean } | null>(null)
  const suppressClick = useRef(false)
  const [busy, setBusy] = useState(false)
  const meldTileCount = round.melds.reduce((count, meld) => count + meld.tiles.length, 0)
  const meldDensity = meldTileCount > 72 ? 'dense' : meldTileCount > 44 ? 'compact' : 'regular'
  const shouldAutoExpandMelds = round.melds.length >= 9 || meldTileCount >= 32
  const autoExpandMelds = shouldAutoExpandMelds &&
    (dismissedAutoMelds?.roundNumber !== game.roundNumber || dismissedAutoMelds.tileCount !== meldTileCount)
  const meldGalleryOpen = requestedMeldRound === game.roundNumber || autoExpandMelds
  const playerIndex = round.players.findIndex((player) => player.accountId === myAccountId)
  const myPlayer = round.players[playerIndex]
  const rack = reconcileRack(order, round.myTiles)
  const rackGroupBreaks = new Set(getRackGroupBreaks(rack, sortMode))
  const rackRowBreak = getRackRowBreak(rack, sortMode)
  const availableIds = new Set(rack.map((tile) => tile.id))
  const selectedTiles = rack.filter((tile) => selected.includes(tile.id))
  const seriesRackPoints = getSeriesRackPoints(rack, substitutions)
  const rackPairCount = getRackPairCount(rack, substitutions)
  const canPlay = canAct && !round.mustDraw && !round.finished
  const seriesOpeningGroups = groupOpeningTiles(selectedTiles, 'series', substitutions)
  const pairOpeningGroups = groupOpeningTiles(selectedTiles, 'pairs', substitutions, round.openingPairs)
  const playableMeldIndices = selectedTiles.length === 1 && myPlayer?.opened && canPlay
    ? round.melds.flatMap((meld, index) => !meld.isPair &&
      canAddTileToMeld(meld.tiles, selectedTiles[0], makeMoves([selectedTiles[0]], substitutions)[0]) ? [index] : [])
    : []
  const nameFor = (accountId: string) => members.find((member) => member.accountId === accountId)?.displayName ??
    `Oyuncu ${round.players.findIndex((player) => player.accountId === accountId) + 1}`
  const canSeeDiscardHistory = myPlayer?.opened === true &&
    round.melds.some((meld) => meld.owner === myPlayer.accountId && meld.isPair)

  const closeMeldGallery = () => {
    setRequestedMeldRound(null)
    if (shouldAutoExpandMelds) setDismissedAutoMelds({ roundNumber: game.roundNumber, tileCount: meldTileCount })
  }
  const run = async (action: () => Promise<void | undefined>) => {
    if (busy) return
    setBusy(true)
    try {
      await action()
      setSelected([])
    } catch {
      // The room hook displays the server error.
    } finally {
      setBusy(false)
    }
  }
  const chooseMeld = (index: number) => {
    if (!playableMeldIndices.includes(index)) {
      setSelectedMeld(index)
      return
    }
    const tile = selectedTiles[0]
    void run(async () => {
      await onAddToMeld(index, makeMoves([tile], substitutions))
      setProcessedIds((current) => [...new Set([...current, tile.id])])
      setSelectedMeld(index)
    })
  }
  const move = (source: number, target: number) => setOrder(moveRackTile(rack.map((tile) => tile.id), source, target))
  const startDrag = (event: PointerEvent<HTMLButtonElement>, tile: Okey101Tile) => {
    if (event.button !== 0 || busy) return
    suppressClick.current = false
    dragRef.current = { tile, pointerId: event.pointerId, x: event.clientX, y: event.clientY, active: false }
    event.currentTarget.setPointerCapture(event.pointerId)
  }
  const updateDrag = (event: PointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    if (!drag.active && Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 8) return
    drag.active = true
    setDragged({ tile: drag.tile, x: event.clientX, y: event.clientY })
  }
  const endDrag = (event: PointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    dragRef.current = null
    setDragged(null)
    if (!drag.active) return
    suppressClick.current = true
    const target = document.elementFromPoint(event.clientX, event.clientY)
    const rackTarget = target?.closest<HTMLButtonElement>('.rack-tile[data-okey-tile]')
    if (rackTarget) {
      const targetId = Number(rackTarget.dataset.okeyTile)
      if (availableIds.has(targetId)) move(drag.tile.id, targetId)
    } else {
      const meldTarget = target?.closest<HTMLButtonElement>('.okey101-meld[data-meld-index]')
      if (meldTarget) {
        if (!myPlayer?.opened || !canPlay || busy) {
          setDragError(!myPlayer?.opened
            ? 'Taşı pere işlemek için önce elini açmalısın.'
            : 'Taşı işlemek için sıra sende olmalı.')
          return
        }
        const meldIndex = Number(meldTarget.dataset.meldIndex)
        setDragError(null)
        void run(async () => {
          await onAddToMeld(meldIndex, makeMoves([drag.tile], substitutions))
          setProcessedIds((current) => [...new Set([...current, drag.tile.id])])
          setSelectedMeld(meldIndex)
        })
      } else if (target?.closest('.okey101-discard-target, .okey101-discard-pile')) {
        if (!canPlay || busy) {
          setDragError(!connected ? 'Taş atmak için bağlantının kurulmasını bekle.' :
            round.mustDraw && canAct ? 'Önce taş çekmelisin.' : 'Taş atmak için sıranın gelmesini bekle.')
          return
        }
        setDragError(null)
        void run(() => onDiscard(drag.tile.id))
      }
    }
  }
  const cancelDrag = () => { dragRef.current = null; setDragged(null) }
  const openSelected = (pairs: boolean) => {
    const openingGroups = pairs ? pairOpeningGroups : seriesOpeningGroups
    if (!openingGroups) {
      setOpeningError(pairs
        ? 'Seçili taşlar en az beş geçerli çifte ayrılamıyor.'
        : 'Seçili taşlar 3–5 taşlık geçerli perlere ayrılamıyor.')
      return
    }
    setOpeningError(null)
    void run(() => onOpen(pairs, openingGroups))
  }

  const autoAddSelected = async () => {
    if (selectedTiles.length === 0) return
    const moves = makeMoves(selectedTiles, substitutions)
    for (let index = 0; index < round.melds.length; index += 1) {
      if (round.melds[index].isPair) continue
      try {
        await onAddToMeld(index, moves)
        setSelected([])
        setSelectedMeld(index)
        setProcessedIds((current) => [...new Set([...current, ...moves.map((move) => move.tileId)])])
        setOpeningError(null)
        return
      } catch {
        // Try the next visible meld until one accepts all selected tiles.
      }
    }
    setOpeningError('Seçili taşlar mevcut perlerden hiçbirine uyumlu değil.')
  }

  return <>
    <div className="backgammon-status" role="status">
      <strong>{game.finished ? 'Karşılaşma tamamlandı' : round.finished ? 'El tamamlandı' :
        `${nameFor(round.turn)} sırası${canAct ? ' · Sıra sende' : ''}`}</strong>
      <span>El {game.roundNumber} · Takım puanları {game.teamScores[0]} / {game.teamScores[1]}</span>
    </div>
    <div className="okey101-table" aria-label="101 Okey masası">
      <div className="okey101-arena">
        {round.players.map((player, index) => {
          const member = members.find((item) => item.accountId === player.accountId)
          const position = (index - Math.max(playerIndex, 0) + 4) % 4
          return <div key={player.accountId}
            className={`okey101-player seat-${position}${player.accountId === round.turn && !round.finished ? ' active' : ''}`}>
            {member ? <Avatar avatarId={member.avatarId} name={member.displayName} className="okey101-player-avatar" /> :
              <span className="okey101-player-avatar placeholder" aria-hidden="true">?</span>}
            <div><strong>{nameFor(player.accountId)}{player.accountId === myAccountId ? ' (sen)' : ''}</strong>
              <span>{player.tileCount} taş · {index % 2 === 0 ? 'Takım 1' : 'Takım 2'}{player.opened ? ' · Açtı' : ''}</span>
              {onToggleOpponentMute && playerIndex >= 0 && index % 2 !== playerIndex % 2 && <button type="button"
                className="okey101-mute" aria-pressed={mutedOpponentIds.includes(player.accountId)}
                aria-label={`${nameFor(player.accountId)} ${mutedOpponentIds.includes(player.accountId) ? 'sesini aç' : 'sessize al'}`}
                onClick={() => onToggleOpponentMute(player.accountId)}>
                {mutedOpponentIds.includes(player.accountId) ? 'Sesi aç' : 'Sessize al'}
              </button>}
            </div>
          </div>
        })}
        <div className="okey101-melds" aria-label="Masadaki perler">
          {round.melds.length === 0 ? <p>Perlerini bu yeşil alana aç.</p> : <>
            <div className="okey101-melds-heading">
              <strong>{round.melds.length} per · {meldTileCount} taş</strong>
              <button type="button" className="okey101-melds-expand" onClick={() => setRequestedMeldRound(game.roundNumber)}>Tümünü gör</button>
            </div>
            <div className="okey101-meld-list">{round.melds.map((meld, index) =>
              <button type="button" key={`${meld.owner}-${index}`} className={`okey101-meld${selectedMeld === index ? ' selected' : ''}${playableMeldIndices.includes(index) ? ' process-target' : ''}`}
                data-meld-index={index}
                aria-label={`${nameFor(meld.owner)}: ${meld.isPair ? 'çift' : 'per'} ${index + 1}, ${meld.tiles.map((placement) => `${colors[placement.color]} ${placement.number}`).join(', ')}${playableMeldIndices.includes(index) ? ', seçili taşı buraya işle' : meld.isPair ? ', işlenemez' : ', işlemek için seç'}`}
                title={playableMeldIndices.includes(index) ? 'Seçili taşı bu pere işle' : undefined}
                aria-pressed={selectedMeld === index} disabled={meld.isPair} onClick={() => chooseMeld(index)}>
                <span>{nameFor(meld.owner)} · {meld.isPair ? 'Çift' : 'Per'}</span>
                <span className="okey101-meld-tiles">{meld.tiles.map((placement) =>
                  <span className={`okey101-tile${processedIds.includes(placement.tile.id) ? ' processed-tile' : ''}`} key={placement.tile.id}>
                    <TileFace tile={placement.tile} color={placement.color} number={placement.number} />
                    {processedIds.includes(placement.tile.id) && <span className="okey101-processed-mark" aria-label="İşlek taş">İŞLEK</span>}
                  </span>)}</span>
              </button>)}</div>
          </>}
        </div>
        {meldGalleryOpen && round.melds.length > 0 && <section className="okey101-melds-overlay" role="dialog" aria-modal="true" aria-labelledby="okey101-melds-title"
          onKeyDown={(event) => { if (event.key === 'Escape') closeMeldGallery() }}>
          <div className="okey101-melds-overlay-heading">
            <div><h2 id="okey101-melds-title">Masadaki tüm perler</h2><span>{round.melds.length} per · {meldTileCount} taş</span></div>
            <button type="button" className="secondary-button" onClick={closeMeldGallery}>Kapat</button>
          </div>
          <div className={`okey101-meld-grid ${meldDensity}`}>
            {round.melds.map((meld, index) =>
              <button type="button" key={`${meld.owner}-${index}`} className={`okey101-meld${selectedMeld === index ? ' selected' : ''}${playableMeldIndices.includes(index) ? ' process-target' : ''}`}
                data-meld-index={index}
                aria-label={`${nameFor(meld.owner)}: ${meld.isPair ? 'çift' : 'per'} ${index + 1}, ${meld.tiles.map((placement) => `${colors[placement.color]} ${placement.number}`).join(', ')}${playableMeldIndices.includes(index) ? ', seçili taşı buraya işle' : meld.isPair ? ', işlenemez' : ', işlemek için seç'}`}
                title={playableMeldIndices.includes(index) ? 'Seçili taşı bu pere işle' : undefined}
                aria-pressed={selectedMeld === index} disabled={meld.isPair} onClick={() => { chooseMeld(index); closeMeldGallery() }}>
                <span>{nameFor(meld.owner)} · {meld.isPair ? 'Çift' : 'Per'}</span>
                <span className="okey101-meld-tiles">{meld.tiles.map((placement) =>
                  <span className={`okey101-tile${processedIds.includes(placement.tile.id) ? ' processed-tile' : ''}`} key={placement.tile.id}>
                    <TileFace tile={placement.tile} color={placement.color} number={placement.number} />
                    {processedIds.includes(placement.tile.id) && <span className="okey101-processed-mark" aria-label="İşlek taş">İŞLEK</span>}
                  </span>)}</span>
              </button>)}
          </div>
        </section>}
        <div className={`okey101-center${dragged ? ' drop-ready' : ''}`} aria-label="Taş atma alanı">
          <div className="okey101-pile">
            <span>Gösterge</span>
            <div className="okey101-tile" aria-label={`Gösterge ${tileName(round.indicator)}`}><TileFace tile={round.indicator} /></div>
          </div>
          <button type="button" className="okey101-stock" aria-label={`Ortadan taş çek, ${round.stockCount} taş kaldı`}
            disabled={!canAct || !round.mustDraw || busy || round.stockCount === 0} onClick={() => void run(onDraw)}>
            <span>101</span><small>Çek · {round.stockCount}</small>
          </button>
          <div className="okey101-pile okey101-discard-pile">
            <span>Son atılan</span>
            <button type="button" className={`okey101-tile${round.lastDiscard ? '' : ' empty'}`}
              aria-label={round.lastDiscard ? `Yerden al: ${tileName(round.lastDiscard)}` : 'Yerde taş yok'}
              disabled={!canAct || !round.mustDraw || busy || !round.lastDiscard} onClick={() => void run(onTakeDiscard)}>
              {round.lastDiscard ? <TileFace tile={round.lastDiscard} /> : '—'}
            </button>
            <small>Yerden al</small>
            <button type="button" className="okey101-discard-target"
              aria-label="Seçili taşı atılacak yere bırak"
              disabled={!canPlay || busy || selectedTiles.length !== 1}
              onClick={() => void run(() => onDiscard(selectedTiles[0].id))}>
              {selectedTiles.length === 1 ? 'Seçiliyi at' : 'Atılacak yer'}
            </button>
          </div>
          {canSeeDiscardHistory && <button type="button" className="okey101-discard-history-button" aria-label={`Atılan taşların geçmişi, ${round.discardHistory.length} taş`}
            onClick={() => setShowDiscardHistory(true)}>Atılan ({round.discardHistory.length})</button>}
        </div>
      </div>
    </div>
    {showDiscardHistory && canSeeDiscardHistory && <section className="okey101-melds-overlay" role="dialog" aria-modal="true" aria-labelledby="okey101-discard-history-title"
      onKeyDown={(event) => { if (event.key === 'Escape') setShowDiscardHistory(false) }}>
      <div className="okey101-melds-overlay-heading">
        <div><h2 id="okey101-discard-history-title">Atılan taşlar</h2><span>{round.discardHistory.length} taş · en yeniden eskiye</span></div>
        <button type="button" className="secondary-button" onClick={() => setShowDiscardHistory(false)}>Kapat</button>
      </div>
      <div className="okey101-discard-history-list">
        {[...round.discardHistory].reverse().map((discard, index) =>
          <div className="okey101-discard-history-item" key={`${discard.owner}-${discard.tile.id}`}>
            <span>{nameFor(discard.owner)}{index === 0 ? ' · Son atılan' : ''}</span>
            <span className="okey101-tile"><TileFace tile={discard.tile} /></span>
          </div>)}
        {round.discardHistory.length === 0 && <p>Henüz taş atılmadı.</p>}
      </div>
    </section>}
    {round.finished && !game.finished && <div className="backgammon-actions">
      <p>{round.winner ? `${nameFor(round.winner)} eli bitirdi.` : 'Taş bitti; el puanlandı.'}</p>
      <button className="primary-button" disabled={!connected || busy || playerIndex < 0} onClick={() => void run(onAdvance)}>Sonraki el</button>
    </div>}
    {playerIndex >= 0 && <>
      <div className="okey101-rack-heading">
        <div className="okey101-rack-heading-left">
          <div className="okey101-sort">
          <button type="button" className={`secondary-button${sortMode === 'series' ? ' active' : ''}`} disabled={busy}
            aria-pressed={sortMode === 'series'} onClick={() => { setSortMode('series'); setOrder(sortRack(rack, 'series')) }}>Seri diz</button>
          <button type="button" className={`secondary-button${sortMode === 'pairs' ? ' active' : ''}`} disabled={busy}
            aria-pressed={sortMode === 'pairs'} onClick={() => { setSortMode('pairs'); setOrder(sortRack(rack, 'pairs')) }}>Çift diz</button>
          </div>
        </div>
        {!round.finished && !myPlayer?.opened && <div className="okey101-open-actions">
          <div className="okey101-series-open">
            <button type="button" className="primary-button" disabled={!canPlay || busy || selectedTiles.length < 3}
              onClick={() => openSelected(false)}>Seri aç</button>
            <span aria-label={`Seri açılış puanı ${seriesRackPoints}/${round.openingPoints}`}>
              {seriesRackPoints}/{round.openingPoints}
            </span>
          </div>
          <div className="okey101-pair-open">
            <button type="button" className="secondary-button" disabled={!canPlay || busy || selectedTiles.length < round.openingPairs * 2}
              onClick={() => openSelected(true)}>Çift aç</button>
            <span aria-label={`${rackPairCount} çift, ${round.openingPairs} çift gerekli`}>{rackPairCount}/{round.openingPairs}</span>
          </div>
        </div>}
      </div>
      <div className="okey101-rack-scroll" aria-label="101 Okey ıstakan">
        <div className="okey101-rack">
          {[0, 1].map((row) => {
            const start = row === 0 ? 0 : rackRowBreak
            const end = row === 0 ? rackRowBreak : rack.length
            return <div className="okey101-rack-row" key={row}>
            {rack.slice(start, end).map((tile, localIndex, rowTiles) =>
              <Fragment key={tile.id}>
                <button type="button" className={`okey101-tile rack-tile${selectedTiles.some((item) => item.id === tile.id) ? ' selected' : ''}`}
                  disabled={busy} aria-label={tileName(tile)} aria-pressed={selectedTiles.some((item) => item.id === tile.id)}
                  data-okey-tile={tile.id} onPointerDown={(event) => startDrag(event, tile)} onPointerMove={updateDrag}
                  onPointerUp={endDrag} onPointerCancel={cancelDrag}
                  onClick={() => { if (suppressClick.current) { suppressClick.current = false; return }; setSelected((current) => current.includes(tile.id) ? current.filter((id) => id !== tile.id) : [...current, tile.id]) }}>
                  <TileFace tile={tile} />
                </button>
                {(() => {
                  const next = rowTiles[localIndex + 1]
                  if (!next) return null
                  return rackGroupBreaks.has(start + localIndex + 1)
                    ? <span className="okey101-rack-per-gap" aria-hidden="true" />
                    : null
                })()}
              </Fragment>)}
          </div>})}
        </div>
      </div>
      <div className="okey101-rack-tools">
        <span>{selectedTiles.length} taş seçili</span>
        {rack.some((tile) => tile.isJoker && !substitutions[tile.id]) &&
          <span>Okey değeri seçilince hesaba katılır.</span>}
      </div>
      {playableMeldIndices.length > 1 && <p className="okey101-meld-choice-hint" role="status">Bu taş birden fazla pere işlenebilir; istediğin perin üzerine dokun.</p>}
      {selectedTiles.filter((tile) => tile.isJoker).map((tile) => <div className="okey101-joker-choice" key={tile.id}>
        <span>Okey taşının yerine geçeceği değer:</span>
        <label>Renk <select disabled={busy} value={substitutions[tile.id]?.color ?? tile.color} onChange={(event) =>
          setSubstitutions((current) => ({ ...current, [tile.id]: { color: Number(event.target.value) as Okey101Color, number: current[tile.id]?.number ?? tile.number } }))}>
          {colorList.map((color) => <option key={color} value={color}>{colors[color]}</option>)}
        </select></label>
        <label>Sayı <select disabled={busy} value={substitutions[tile.id]?.number ?? tile.number} onChange={(event) =>
          setSubstitutions((current) => ({ ...current, [tile.id]: { color: current[tile.id]?.color ?? tile.color, number: Number(event.target.value) } }))}>
          {Array.from({ length: 13 }, (_, index) => <option key={index + 1} value={index + 1}>{index + 1}</option>)}
        </select></label>
      </div>)}
      {openingError && <p className="form-error" role="alert">{openingError}</p>}
      {dragged && <div className="okey101-tile okey101-drag-ghost" style={{ left: dragged.x, top: dragged.y }} aria-hidden="true"><TileFace tile={dragged.tile} /></div>}
      {dragError && <TransientError message={dragError} onDismiss={() => setDragError(null)}><p className="form-error" role="alert">{dragError}</p></TransientError>}
      {!round.finished && <div className="okey101-actions">
        {myPlayer?.opened && <>
          <button type="button" className="secondary-button" disabled={!canPlay || busy || selectedTiles.length < 3}
            onClick={() => void run(() => onPlayMeld(makeMoves(selectedTiles, substitutions)))}>Peri masaya koy</button>
          <button type="button" className="secondary-button" disabled={!canPlay || busy || selectedTiles.length === 0}
            onClick={() => void run(autoAddSelected)}>Seçili taşları otomatik işle</button>
          <button type="button" className="secondary-button" disabled={!canPlay || busy || selectedTiles.length === 0 || selectedMeld === null || !round.melds[selectedMeld] || round.melds[selectedMeld].isPair}
            onClick={() => {
              if (selectedMeld === null) return
              const moves = makeMoves(selectedTiles, substitutions)
              void run(async () => {
                await onAddToMeld(selectedMeld, moves)
                setProcessedIds((current) => [...new Set([...current, ...moves.map((move) => move.tileId)])])
              })
            }}>Seçili pere işle</button>
        </>}
        <button type="button" className="primary-button" disabled={!canPlay || busy || selectedTiles.length !== 1}
          onClick={() => void run(() => onDiscard(selectedTiles[0].id))}>Seçili taşı at</button>
      </div>}
    </>}
    {game.finished && <p className="backgammon-status">Karşılaşma puanları: {game.teamScores[0]} / {game.teamScores[1]}</p>}
    {game.finished && onDismiss && <button className="secondary-button" onClick={onDismiss}>Masadan ayrıl</button>}
  </>
}
