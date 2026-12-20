import { useRef, useState, type PointerEvent } from 'react'
import { Avatar } from '../lib/avatars'
import { TransientError } from './TransientError'
import { makeMoves, moveRackTile, reconcileRack, sortRack, type Okey101MoveTile } from '../lib/okey101Rack'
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
  const [order, setOrder] = useState<number[]>([])
  const [selected, setSelected] = useState<number[]>([])
  const [groups, setGroups] = useState<Okey101MoveTile[][]>([])
  const [selectedMeld, setSelectedMeld] = useState<number | null>(null)
  const [substitutions, setSubstitutions] = useState<Record<number, { color: Okey101Color; number: number }>>({})
  const [dragged, setDragged] = useState<{ tile: Okey101Tile; x: number; y: number } | null>(null)
  const [dragError, setDragError] = useState<string | null>(null)
  const dragRef = useRef<{ tile: Okey101Tile; pointerId: number; x: number; y: number; active: boolean } | null>(null)
  const suppressClick = useRef(false)
  const [busy, setBusy] = useState(false)
  const round = game.round
  const playerIndex = round.players.findIndex((player) => player.accountId === myAccountId)
  const myPlayer = round.players[playerIndex]
  const rack = reconcileRack(order, round.myTiles)
  const availableIds = new Set(rack.map((tile) => tile.id))
  const staged = groups.filter((group) => group.every((move) => availableIds.has(move.tileId)))
  const stagedIds = new Set(staged.flatMap((group) => group.map((move) => move.tileId)))
  const selectedTiles = rack.filter((tile) => selected.includes(tile.id) && !stagedIds.has(tile.id))
  const canPlay = canAct && !round.mustDraw && !round.finished
  const nameFor = (accountId: string) => members.find((member) => member.accountId === accountId)?.displayName ??
    `Oyuncu ${round.players.findIndex((player) => player.accountId === accountId) + 1}`

  const run = async (action: () => Promise<void | undefined>, clearGroups = false) => {
    if (busy) return
    setBusy(true)
    try {
      await action()
      setSelected([])
      if (clearGroups) setGroups([])
    } catch {
      // The room hook displays the server error.
    } finally {
      setBusy(false)
    }
  }
  const move = (source: number, target: number) => setOrder(moveRackTile(rack.map((tile) => tile.id), source, target))
  const startDrag = (event: PointerEvent<HTMLButtonElement>, tile: Okey101Tile) => {
    if (event.button !== 0 || busy || stagedIds.has(tile.id)) return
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
    } else if (target?.closest('.okey101-center')) {
      if (!canPlay || busy) {
        setDragError(!connected ? 'Taş atmak için bağlantının kurulmasını bekle.' :
          round.mustDraw && canAct ? 'Önce taş çekmelisin.' : 'Taş atmak için sıranın gelmesini bekle.')
        return
      }
      setDragError(null)
      void run(() => onDiscard(drag.tile.id))
    }
  }
  const cancelDrag = () => { dragRef.current = null; setDragged(null) }
  const stage = () => {
    if (selectedTiles.length < 2) return
    setGroups([...staged, makeMoves(selectedTiles, substitutions)])
    setSelected([])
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
        <div className={`okey101-center${dragged ? ' drop-ready' : ''}`} aria-label="Taş atma alanı">
          <div className="okey101-pile">
            <span>Gösterge</span>
            <div className="okey101-tile" aria-label={`Gösterge ${tileName(round.indicator)}`}><TileFace tile={round.indicator} /></div>
          </div>
          <button type="button" className="okey101-stock" aria-label={`Ortadan taş çek, ${round.stockCount} taş kaldı`}
            disabled={!canAct || !round.mustDraw || busy || round.stockCount === 0} onClick={() => void run(onDraw)}>
            <span>101</span><small>Ortadan çek · {round.stockCount}</small>
          </button>
          <div className="okey101-pile">
            <span>Son atılan</span>
            <button type="button" className={`okey101-tile${round.lastDiscard ? '' : ' empty'}`}
              aria-label={round.lastDiscard ? `Yerden al: ${tileName(round.lastDiscard)}` : 'Yerde taş yok'}
              disabled={!canAct || !round.mustDraw || busy || !round.lastDiscard} onClick={() => void run(onTakeDiscard)}>
              {round.lastDiscard ? <TileFace tile={round.lastDiscard} /> : '—'}
            </button>
            <small>Yerden al</small>
          </div>
        </div>
      </div>
      <div className="okey101-melds" aria-label="Masadaki perler">
        {round.melds.length === 0 ? <p>Henüz masaya açılan per yok.</p> : round.melds.map((meld, index) =>
          <button type="button" key={`${meld.owner}-${index}`} className={`okey101-meld${selectedMeld === index ? ' selected' : ''}`}
            aria-label={`${nameFor(meld.owner)}: ${meld.isPair ? 'çift' : 'per'} ${index + 1}, ${meld.tiles.map((placement) => `${colors[placement.color]} ${placement.number}`).join(', ')}${meld.isPair ? ', işlenemez' : ', işlemek için seç'}`}
            aria-pressed={selectedMeld === index} disabled={meld.isPair} onClick={() => setSelectedMeld(index)}>
            <span>{nameFor(meld.owner)} · {meld.isPair ? 'Çift' : 'Per'}</span>
            <span className="okey101-meld-tiles">{meld.tiles.map((placement) =>
              <span className="okey101-tile" key={placement.tile.id}><TileFace tile={placement.tile} color={placement.color} number={placement.number} /></span>)}</span>
          </button>)}
      </div>
    </div>
    {round.finished && !game.finished && <div className="backgammon-actions">
      <p>{round.winner ? `${nameFor(round.winner)} eli bitirdi.` : 'Taş bitti; el puanlandı.'}</p>
      <button className="primary-button" disabled={!connected || busy || playerIndex < 0} onClick={() => void run(onAdvance)}>Sonraki el</button>
    </div>}
    {playerIndex >= 0 && <>
      <div className="okey101-rack-heading">
        <div className="okey101-rack-heading-main">
          <div><strong>Istakan</strong><small>Taşları sürükleyerek diz veya ortaya at.</small></div>
          {!round.finished && !myPlayer?.opened && <div className="okey101-open-actions">
            <button type="button" className="primary-button" disabled={!canPlay || busy || staged.length === 0}
              onClick={() => void run(() => onOpen(false, staged), true)}>Seri aç</button>
            <button type="button" className="secondary-button" disabled={!canPlay || busy || staged.length === 0}
              onClick={() => void run(() => onOpen(true, staged), true)}>Çift aç</button>
          </div>}
        </div>
        <div className="okey101-sort">
          <button type="button" className="secondary-button" disabled={busy} onClick={() => setOrder(sortRack(rack, 'series'))}>Seri diz</button>
          <button type="button" className="secondary-button" disabled={busy} onClick={() => setOrder(sortRack(rack, 'pairs'))}>Çift diz</button>
        </div>
      </div>
      <div className="okey101-rack-scroll" aria-label="101 Okey ıstakan">
        <div className="okey101-rack">
          {[0, 1].map((row) => <div className="okey101-rack-row" key={row}>
            {rack.slice(row * Math.ceil(rack.length / 2), (row + 1) * Math.ceil(rack.length / 2)).map((tile) =>
              <button type="button" key={tile.id} className={`okey101-tile rack-tile${selectedTiles.some((item) => item.id === tile.id) ? ' selected' : ''}${stagedIds.has(tile.id) ? ' staged' : ''}`}
                disabled={busy || stagedIds.has(tile.id)} aria-label={tileName(tile)} aria-pressed={selectedTiles.some((item) => item.id === tile.id)}
                data-okey-tile={tile.id} onPointerDown={(event) => startDrag(event, tile)} onPointerMove={updateDrag}
                onPointerUp={endDrag} onPointerCancel={cancelDrag}
                onClick={() => { if (suppressClick.current) { suppressClick.current = false; return }; setSelected((current) => current.includes(tile.id) ? current.filter((id) => id !== tile.id) : [...current, tile.id]) }}>
                <TileFace tile={tile} />
              </button>)}
          </div>)}
        </div>
      </div>
      <div className="okey101-rack-tools">
        <span>{selectedTiles.length} taş seçili</span>
        <button type="button" className="ghost-button" disabled={busy || selectedTiles.length !== 1 || rack[0]?.id === selectedTiles[0]?.id}
          onClick={() => { const index = rack.findIndex((tile) => tile.id === selectedTiles[0]?.id); if (index > 0) move(selectedTiles[0].id, rack[index - 1].id) }}>← Sola</button>
        <button type="button" className="ghost-button" disabled={busy || selectedTiles.length !== 1 || rack.at(-1)?.id === selectedTiles[0]?.id}
          onClick={() => { const index = rack.findIndex((tile) => tile.id === selectedTiles[0]?.id); if (index >= 0 && index < rack.length - 1) move(selectedTiles[0].id, rack[index + 1].id) }}>Sağa →</button>
        <button type="button" className="ghost-button" disabled={busy || selectedTiles.length === 0} onClick={() => setSelected([])}>Seçimi temizle</button>
      </div>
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
      {dragged && <div className="okey101-tile okey101-drag-ghost" style={{ left: dragged.x, top: dragged.y }} aria-hidden="true"><TileFace tile={dragged.tile} /></div>}
      {dragError && <TransientError message={dragError} onDismiss={() => setDragError(null)}><p className="form-error" role="alert">{dragError}</p></TransientError>}
      {!round.finished && <div className="okey101-actions">
        {!myPlayer?.opened ? <>
          <button type="button" className="secondary-button" disabled={selectedTiles.length < 2 || busy} onClick={stage}>Seçilenleri per yap</button>
        </> : <>
          <button type="button" className="secondary-button" disabled={!canPlay || busy || selectedTiles.length < 2}
            onClick={() => void run(() => onPlayMeld(makeMoves(selectedTiles, substitutions)))}>Peri masaya koy</button>
          <button type="button" className="secondary-button" disabled={!canPlay || busy || selectedTiles.length === 0 || selectedMeld === null || !round.melds[selectedMeld] || round.melds[selectedMeld].isPair}
            onClick={() => { if (selectedMeld !== null) void run(() => onAddToMeld(selectedMeld, makeMoves(selectedTiles, substitutions))) }}>Seçili pere işle</button>
        </>}
        <button type="button" className="primary-button" disabled={!canPlay || busy || selectedTiles.length !== 1}
          onClick={() => void run(() => onDiscard(selectedTiles[0].id))}>Seçili taşı at</button>
      </div>}
      {staged.length > 0 && <div className="okey101-staged">
        <strong>Açılış perleri · {staged.length} grup · {staged.flat().reduce((sum, tile) => sum + tile.number, 0)} puan</strong>
        {staged.map((group, index) => <div className="okey101-staged-group" key={group.map((tile) => tile.tileId).join('-')}>
          <div className="okey101-staged-tiles" aria-label={group.map((tile) => `${colors[tile.color]} ${tile.number}`).join(', ')}>
            {group.map((move) => {
              const tile = rack.find((item) => item.id === move.tileId)
              return tile && <span className="okey101-tile" key={move.tileId}><TileFace tile={tile} color={move.color} number={move.number} /></span>
            })}
          </div>
          <button type="button" className="ghost-button" disabled={busy} onClick={() => setGroups(staged.filter((_, position) => position !== index))}>Geri al</button>
        </div>)}
      </div>}
    </>}
    {game.finished && <p className="backgammon-status">Karşılaşma puanları: {game.teamScores[0]} / {game.teamScores[1]}</p>}
    {game.finished && onDismiss && <button className="secondary-button" onClick={onDismiss}>Masadan ayrıl</button>}
  </>
}
