import type { Okey101Color, Okey101Tile } from './types'

export type Okey101MoveTile = { tileId: number; color: Okey101Color; number: number }

export function reconcileRack(order: number[], tiles: Okey101Tile[]): Okey101Tile[] {
  const byId = new Map(tiles.map((tile) => [tile.id, tile]))
  const arranged: Okey101Tile[] = []
  for (const id of order) {
    const tile = byId.get(id)
    if (tile) {
      arranged.push(tile)
      byId.delete(id)
    }
  }
  return [...arranged, ...byId.values()]
}

export function sortRack(tiles: Okey101Tile[], mode: 'series' | 'pairs'): number[] {
  if (mode === 'series') {
    const remaining = [...tiles].filter((tile) => !tile.isJoker)
      .sort((a, b) => a.color - b.color || a.number - b.number || a.id - b.id)
    const arranged: Okey101Tile[] = []
    for (let color = 0; color < 4; color++) {
      for (let start = 1; start <= 13; start++) {
        const run: Okey101Tile[] = []
        for (let number = start; number <= 13; number++) {
          const tile = remaining.find((item) => item.color === color && item.number === number)
          if (!tile) break
          run.push(tile)
        }
        if (run.length < 3) continue
        arranged.push(...run)
        const ids = new Set(run.map((tile) => tile.id))
        for (let index = remaining.length - 1; index >= 0; index--) {
          if (ids.has(remaining[index].id)) remaining.splice(index, 1)
        }
        start--
      }
    }
    for (let number = 1; number <= 13; number++) {
      const set = [0, 1, 2, 3].flatMap((color) => {
        const tile = remaining.find((item) => item.color === color && item.number === number)
        return tile ? [tile] : []
      })
      if (set.length < 3) continue
      arranged.push(...set)
      const ids = new Set(set.map((tile) => tile.id))
      for (let index = remaining.length - 1; index >= 0; index--) {
        if (ids.has(remaining[index].id)) remaining.splice(index, 1)
      }
      number--
    }
    return [...arranged, ...remaining, ...tiles.filter((tile) => tile.isJoker)].map((tile) => tile.id)
  }
  const counts = new Map<string, number>()
  for (const tile of tiles) {
    if (!tile.isJoker) {
      const key = `${tile.color}:${tile.number}`
      counts.set(key, (counts.get(key) ?? 0) + 1)
    }
  }
  return [...tiles].sort((a, b) => {
    if (a.isJoker !== b.isJoker) return a.isJoker ? 1 : -1
    const aPair = (counts.get(`${a.color}:${a.number}`) ?? 0) >= 2
    const bPair = (counts.get(`${b.color}:${b.number}`) ?? 0) >= 2
    if (aPair !== bPair) return aPair ? -1 : 1
    return a.number - b.number || a.color - b.color || a.id - b.id
  }).map((tile) => tile.id)
}

export function moveRackTile(order: number[], source: number, target: number): number[] {
  const from = order.indexOf(source)
  const to = order.indexOf(target)
  if (from < 0 || to < 0 || from === to) return order
  const next = [...order]
  next.splice(from, 1)
  next.splice(to, 0, source)
  return next
}

export function makeMoves(tiles: Okey101Tile[], substitutions: Record<number, { color: Okey101Color; number: number }>): Okey101MoveTile[] {
  return tiles.map((tile) => ({
    tileId: tile.id,
    color: tile.isJoker ? substitutions[tile.id]?.color ?? tile.color : tile.color,
    number: tile.isJoker ? substitutions[tile.id]?.number ?? tile.number : tile.number,
  }))
}
