import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'

const source = await readFile(new URL('../src/lib/okey101Rack.ts', import.meta.url), 'utf8')
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText
const { reconcileRack, sortRack, getSeriesRunBreaks, getRackGroupBreaks, getRackRowBreak, getSeriesRackPoints, getRackPairCount, moveRackTile, makeMoves } = await import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`)
const tile = (id, color, number, isJoker = false) => ({ id, color, number, isJoker, isFalseJoker: false })

test('opening points count valid series and sets, not isolated tiles', () => {
  const tiles = [tile(1, 0, 3), tile(2, 0, 4), tile(3, 0, 5),
    tile(4, 0, 9), tile(5, 1, 9), tile(6, 2, 9), tile(7, 3, 13)]
  assert.equal(getSeriesRackPoints(tiles, {}), 39)
})

test('opening points include a joker only after its value is assigned', () => {
  const tiles = [tile(1, 0, 10), tile(2, 0, 11), tile(3, 1, 1, true)]
  assert.equal(getSeriesRackPoints(tiles, {}), 0)
  assert.equal(getSeriesRackPoints(tiles, { 3: { color: 0, number: 12 } }), 33)
})

test('pair counter counts matching pairs and honors an assigned joker value', () => {
  const tiles = [tile(1, 0, 3), tile(2, 0, 3), tile(3, 0, 3), tile(4, 1, 5, true)]
  assert.equal(getRackPairCount(tiles, {}), 1)
  assert.equal(getRackPairCount(tiles, { 4: { color: 0, number: 3 } }), 2)
})

test('series sorting finds consecutive runs without losing duplicates or jokers', () => {
  const tiles = [tile(1, 0, 3), tile(2, 0, 1), tile(3, 0, 2), tile(4, 0, 1), tile(5, 1, 9), tile(6, 2, 4, true)]
  assert.deepEqual(sortRack(tiles, 'series'), [2, 3, 1, 4, 5, 6])
  assert.deepEqual(tiles.map((item) => item.id), [1, 2, 3, 4, 5, 6])
})

test('series sorting splits long runs into groups of three to five tiles', () => {
  const tiles = [tile(1, 0, 3), tile(2, 0, 6), tile(3, 0, 4), tile(4, 0, 5), tile(5, 0, 8), tile(6, 0, 7)]
  const sortedIds = sortRack(tiles, 'series')
  const sortedTiles = sortedIds.map((id) => tiles.find((item) => item.id === id))
  assert.deepEqual(sortedTiles.map((item) => item.number), [3, 4, 5, 6, 7, 8])
  assert.deepEqual(getSeriesRunBreaks(sortedTiles), [2])

  for (let length = 3; length <= 13; length += 1) {
    const run = Array.from({ length }, (_, index) => tile(index + 1, 0, index + 1))
    const ordered = sortRack(run, 'series').map((id) => run.find((item) => item.id === id))
    const boundaries = [-1, ...getSeriesRunBreaks(ordered), length - 1]
    const groupSizes = boundaries.slice(1).map((boundary, index) => boundary - boundaries[index])
    assert.ok(groupSizes.every((size) => size >= 3 && size <= 5), `run of ${length} tiles`)
  }
})

test('pair sorting puts true duplicate tiles together before singles and jokers', () => {
  const tiles = [tile(1, 1, 2), tile(2, 0, 9), tile(3, 0, 9), tile(4, 1, 2, true), tile(5, 2, 1)]
  assert.deepEqual(sortRack(tiles, 'pairs'), [2, 3, 5, 1, 4])
})

test('series sorting groups same-number sets of different colors', () => {
  const tiles = [tile(1, 0, 9), tile(2, 0, 2), tile(3, 1, 9), tile(4, 2, 9), tile(5, 1, 3)]
  assert.deepEqual(sortRack(tiles, 'series'), [1, 3, 4, 2, 5])
})

test('rack rows never split same-number sets and per tiles stay adjacent', () => {
  const tiles = [
    ...Array.from({ length: 7 }, (_, index) => tile(index + 1, 0, index + 1)),
    tile(8, 0, 9), tile(9, 1, 9), tile(10, 2, 9),
    ...Array.from({ length: 12 }, (_, index) =>
      tile(index + 11, index % 4, [1, 3, 5, 7, 10, 12][Math.floor(index / 4)])),
  ]
  const sorted = reconcileRack(sortRack(tiles, 'series'), tiles)
  const setIndexes = [0, 1, 2].map((color) => sorted.findIndex((item) => item.number === 9 && item.color === color))
  assert.deepEqual(setIndexes, [setIndexes[0], setIndexes[0] + 1, setIndexes[0] + 2])
  const rowBreak = getRackRowBreak(sorted, 'series')
  assert.ok(rowBreak <= setIndexes[0] || rowBreak > setIndexes.at(-1))
  assert.ok(!getRackGroupBreaks(sorted, 'series').includes(setIndexes[0] + 1))
  assert.ok(!getRackGroupBreaks(sorted, 'series').includes(setIndexes[1] + 1))
})

test('series sorting keeps 13 and 1 apart and retains both copies of a tile', () => {
  const tiles = [tile(1, 0, 1), tile(2, 0, 13), tile(3, 0, 12), tile(4, 0, 11), tile(5, 0, 10), tile(6, 0, 12)]
  const sorted = sortRack(tiles, 'series')
  assert.deepEqual(sorted, [5, 4, 3, 2, 1, 6])
  assert.deepEqual([...sorted].sort((a, b) => a - b), tiles.map((item) => item.id).sort((a, b) => a - b))
})

test('rack reconciliation and moving retain newly drawn tiles and remove stale IDs', () => {
  const tiles = [tile(1, 0, 1), tile(2, 0, 2), tile(3, 0, 3)]
  const rack = reconcileRack([2, 99, 2, 1], tiles)
  assert.deepEqual(rack.map((item) => item.id), [2, 1, 3])
  assert.deepEqual(moveRackTile([2, 1, 3], 3, 2), [3, 2, 1])
  assert.deepEqual(moveRackTile([2, 1, 3], 2, 99), [2, 1, 3])
})

test('only actual jokers can receive a chosen replacement in a move', () => {
  const ordinary = tile(1, 0, 5)
  const joker = tile(2, 1, 7, true)
  assert.deepEqual(makeMoves([ordinary, joker], { 1: { color: 3, number: 12 }, 2: { color: 3, number: 12 } }), [
    { tileId: 1, color: 0, number: 5 }, { tileId: 2, color: 3, number: 12 },
  ])
})
