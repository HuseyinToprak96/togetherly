import type { Okey101Color, Okey101Placement, Okey101Tile } from './types'

export type Okey101MoveTile = { tileId: number; color: Okey101Color; number: number }

export function canAddTileToMeld(meldTiles: Okey101Placement[], tile: Okey101Tile, placement: Okey101MoveTile): boolean {
  if (meldTiles.some((item) => item.tile.id === tile.id)) return false
  const placements = [...meldTiles, { tile, color: placement.color, number: placement.number }]
  if (placements.length < 3 || placements.length > 13 ||
    placements.some((item) => !Number.isInteger(item.number) || item.number < 1 || item.number > 13 ||
      !Number.isInteger(item.color) || item.color < 0 || item.color > 3 ||
      (!item.tile.isJoker && (item.tile.color !== item.color || item.tile.number !== item.number)))) return false

  const sameNumber = placements.every((item) => item.number === placements[0].number)
  if (sameNumber && placements.length <= 4 &&
    new Set(placements.map((item) => item.color)).size === placements.length) return true
  if (new Set(placements.map((item) => item.color)).size !== 1) return false

  const numbers = placements.map((item) => item.number)
  return new Set(numbers).size === numbers.length &&
    Math.max(...numbers) - Math.min(...numbers) === numbers.length - 1
}

function seriesRunSizes(length: number): number[] {
  const groupCount = Math.ceil(length / 5)
  const baseSize = Math.floor(length / groupCount)
  const largerGroups = length % groupCount
  return Array.from({ length: groupCount }, (_, index) => baseSize + (index < largerGroups ? 1 : 0))
}

export function getSeriesRunBreaks(tiles: Okey101Tile[]): number[] {
  const breaks: number[] = []
  for (let start = 0; start < tiles.length;) {
    let end = start + 1
    while (end < tiles.length && tiles[end].color === tiles[end - 1].color &&
      tiles[end].number === tiles[end - 1].number + 1) end += 1
    const length = end - start
    if (length >= 3) {
      let position = start
      for (const size of seriesRunSizes(length).slice(0, -1)) {
        position += size
        breaks.push(position - 1)
      }
      start = end
    } else {
      start += 1
    }
  }
  return breaks
}

export function getRackGroupBreaks(tiles: Okey101Tile[], mode: 'series' | 'pairs'): number[] {
  const seriesBreaks = new Set(getSeriesRunBreaks(tiles))
  const breaks: number[] = []
  for (let index = 0; index < tiles.length - 1; index += 1) {
    const tile = tiles[index]
    const next = tiles[index + 1]
    const sameSeries = tile.color === next.color && next.number === tile.number + 1
    const samePair = tile.color === next.color && tile.number === next.number
    const sameSet = tile.number === next.number && tile.color !== next.color
    const sameGroup = mode === 'pairs'
      ? samePair
      : (sameSeries && !seriesBreaks.has(index)) || sameSet
    if (!sameGroup) breaks.push(index + 1)
  }
  return breaks
}

export function getRackRowBreak(tiles: Okey101Tile[], mode: 'series' | 'pairs'): number {
  if (tiles.length < 2) return tiles.length
  const target = Math.ceil(tiles.length / 2)
  const candidates = getRackGroupBreaks(tiles, mode)
  if (candidates.length === 0) return target
  return candidates.reduce((nearest, candidate) =>
    Math.abs(candidate - target) < Math.abs(nearest - target) ? candidate : nearest)
}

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
      for (let start = 1; start <= 13;) {
        const run: Okey101Tile[] = []
        for (let number = start; number <= 13; number++) {
          const tile = remaining.find((item) => item.color === color && item.number === number)
          if (!tile) break
          run.push(tile)
        }
        if (run.length >= 3) {
          let offset = 0
          for (const size of seriesRunSizes(run.length)) {
            arranged.push(...run.slice(offset, offset + size))
            offset += size
          }
          const ids = new Set(run.map((tile) => tile.id))
          for (let index = remaining.length - 1; index >= 0; index--) {
            if (ids.has(remaining[index].id)) remaining.splice(index, 1)
          }
          start += run.length
        } else {
          start += 1
        }
      }
    }
    for (let number = 1; number <= 13; number++) {
      const set = [0, 1, 2, 3].flatMap((color) => {
        const tile = remaining.find((item) => item.color === color && item.number === number)
        return tile ? [tile] : []
      })
      if (set.length >= 3) {
        arranged.push(...set)
        const ids = new Set(set.map((tile) => tile.id))
        for (let index = remaining.length - 1; index >= 0; index--) {
          if (ids.has(remaining[index].id)) remaining.splice(index, 1)
        }
      }
    }
    remaining.sort((a, b) => a.color - b.color || a.number - b.number || a.id - b.id)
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

export function getSeriesRackPoints(
  tiles: Okey101Tile[],
  substitutions: Record<number, { color: Okey101Color; number: number }>,
): number {
  const effective = tiles.flatMap((tile) => {
    if (!tile.isJoker) return [tile]
    const substitution = substitutions[tile.id]
    return substitution ? [{ ...tile, ...substitution, isJoker: false }] : []
  })
  const sorted = reconcileRack(sortRack(effective, 'series'), effective)
  const boundaries = [0, ...getRackGroupBreaks(sorted, 'series'), sorted.length]
  return boundaries.slice(1).reduce((total, end, index) => {
    const group = sorted.slice(boundaries[index], end)
    if (group.length < 3 || group.length > 5) return total
    const numbers = group.map((tile) => tile.number)
    const colors = new Set(group.map((tile) => tile.color))
    const uniqueNumbers = new Set(numbers)
    const set = group.length <= 4 && uniqueNumbers.size === 1 && colors.size === group.length
    const run = colors.size === 1 && uniqueNumbers.size === group.length &&
      Math.max(...numbers) - Math.min(...numbers) === group.length - 1
    return set || run ? total + numbers.reduce((sum, number) => sum + number, 0) : total
  }, 0)
}

export function getRackPairCount(
  tiles: Okey101Tile[],
  substitutions: Record<number, { color: Okey101Color; number: number }>,
): number {
  const counts = new Map<string, number>()
  for (const tile of tiles) {
    if (tile.isJoker && !substitutions[tile.id]) continue
    const color = tile.isJoker ? substitutions[tile.id].color : tile.color
    const number = tile.isJoker ? substitutions[tile.id].number : tile.number
    const key = `${color}:${number}`
    counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  return [...counts.values()].reduce((total, count) => total + Math.floor(count / 2), 0)
}

export function groupOpeningTiles(
  tiles: Okey101Tile[],
  mode: 'series' | 'pairs',
  substitutions: Record<number, { color: Okey101Color; number: number }>,
  requiredPairs = 5,
): Okey101MoveTile[][] | null {
  const moves = makeMoves(tiles, substitutions)
  const tilesById = new Map(tiles.map((tile) => [tile.id, tile]))
  const effectiveTiles = moves.map((move) => ({
    ...tilesById.get(move.tileId)!,
    color: move.color,
    number: move.number,
    isJoker: false,
  }))
  const arranged = sortRack(effectiveTiles, mode).map((id) => effectiveTiles.find((tile) => tile.id === id)!)
  const boundaries = [0, ...getRackGroupBreaks(arranged, mode), arranged.length]
  const groups = boundaries.slice(1).map((end, index) =>
    arranged.slice(boundaries[index], end).map((tile) => moves.find((move) => move.tileId === tile.id)!))

  if (mode === 'pairs') return groups.length >= requiredPairs && groups.every((group) => group.length === 2) ? groups : null
  return groups.length > 0 && groups.every((group) => group.length >= 3 && group.length <= 5) ? groups : null
}
