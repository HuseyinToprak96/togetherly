import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'

const source = await readFile(new URL('../src/lib/okey101Rack.ts', import.meta.url), 'utf8')
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText
const { reconcileRack, sortRack, moveRackTile, makeMoves } = await import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`)
const tile = (id, color, number, isJoker = false) => ({ id, color, number, isJoker, isFalseJoker: false })

test('series sorting finds consecutive runs without losing duplicates or jokers', () => {
  const tiles = [tile(1, 0, 3), tile(2, 0, 1), tile(3, 0, 2), tile(4, 0, 1), tile(5, 1, 9), tile(6, 2, 4, true)]
  assert.deepEqual(sortRack(tiles, 'series'), [2, 3, 1, 4, 5, 6])
  assert.deepEqual(tiles.map((item) => item.id), [1, 2, 3, 4, 5, 6])
})

test('pair sorting puts true duplicate tiles together before singles and jokers', () => {
  const tiles = [tile(1, 1, 2), tile(2, 0, 9), tile(3, 0, 9), tile(4, 1, 2, true), tile(5, 2, 1)]
  assert.deepEqual(sortRack(tiles, 'pairs'), [2, 3, 5, 1, 4])
})

test('series sorting groups same-number sets of different colors', () => {
  const tiles = [tile(1, 0, 9), tile(2, 0, 2), tile(3, 1, 9), tile(4, 2, 9), tile(5, 1, 3)]
  assert.deepEqual(sortRack(tiles, 'series'), [1, 3, 4, 2, 5])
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
