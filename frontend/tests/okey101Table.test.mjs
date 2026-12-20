import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'

const moduleUrl = (source) => `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`
const rackSource = await readFile(new URL('../src/lib/okey101Rack.ts', import.meta.url), 'utf8')
const rack = moduleUrl(ts.transpileModule(rackSource, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText)
const react = moduleUrl('export const useState = (...args) => globalThis.okeyHooks.useState(...args); export const useRef = (...args) => globalThis.okeyHooks.useRef(...args)')
const source = await readFile(new URL('../src/components/Okey101Table.tsx', import.meta.url), 'utf8')
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
}).outputText
  .replace('from "react/jsx-runtime"', `from "${import.meta.resolve('react/jsx-runtime')}"`)
  .replace("from 'react'", `from '${react}'`)
  .replace("from '../lib/avatars'", "from 'data:text/javascript,export function Avatar(){return null}'")
  .replace("from './TransientError'", "from 'data:text/javascript,export function TransientError({children}){return children}'")
  .replace("from '../lib/okey101Rack'", `from '${rack}'`)
const { Okey101Table } = await import(moduleUrl(compiled))

const tile = (id, number, isJoker = false) => ({ id, color: 0, number, isJoker, isFalseJoker: false })

function harness(onOpen, onDiscard = async () => {}) {
  const slots = []
  let index = 0
  globalThis.okeyHooks = {
    useState(initial) {
      const current = index++
      if (!(current in slots)) slots[current] = initial
      return [slots[current], (value) => { slots[current] = typeof value === 'function' ? value(slots[current]) : value }]
    },
    useRef(initial) {
      const current = index++
      if (!(current in slots)) slots[current] = { current: initial }
      return slots[current]
    },
  }
  const game = {
    roundNumber: 1, finished: false, teamScores: [0, 0],
    round: {
      indicator: tile(99, 1), players: [{ accountId: 'me', tileCount: 4, opened: false }],
      myTiles: [tile(1, 10), tile(2, 11), tile(3, 12, true), tile(4, 13)],
      melds: [], lastDiscard: null, stockCount: 10, turn: 'me', mustDraw: false, finished: false,
    },
  }
  const props = {
    game, members: [{ accountId: 'me', displayName: 'Ben' }], myAccountId: 'me', canAct: true, connected: true,
    onOpen, onDraw: async () => {}, onTakeDiscard: async () => {}, onPlayMeld: async () => {},
    onAddToMeld: async () => {}, onDiscard, onAdvance: async () => {},
  }
  const render = () => { index = 0; return Okey101Table(props) }
  const elements = (tree) => {
    const result = []
    const visit = (node) => {
      if (Array.isArray(node)) return node.forEach(visit)
      if (!node || typeof node !== 'object') return
      if (node.type) result.push(node)
      visit(node.props?.children)
    }
    visit(tree)
    return result
  }
  const button = (label) => {
    const found = elements(render()).find((element) => element.type === 'button' &&
      (element.props['aria-label'] === label || element.props.children === label))
    assert.ok(found, `button ${label}`)
    return found
  }
  return { render, elements, button, game, props }
}

test('pair match mute controls target only opposing players and reflect the local selection', () => {
  const h = harness(async () => {})
  h.game.round.players = ['me', 'opponent-a', 'partner', 'opponent-b'].map((accountId) =>
    ({ accountId, tileCount: 20, opened: false }))
  h.props.mutedOpponentIds = []
  h.props.onToggleOpponentMute = (id) => {
    h.props.mutedOpponentIds = h.props.mutedOpponentIds.includes(id)
      ? h.props.mutedOpponentIds.filter((current) => current !== id) : [...h.props.mutedOpponentIds, id]
  }
  assert.equal(h.button('Oyuncu 2 sessize al').props['aria-pressed'], false)
  assert.equal(h.button('Oyuncu 4 sessize al').props['aria-pressed'], false)
  assert.equal(h.elements(h.render()).filter((item) => item.props.className === 'okey101-mute').length, 2)
  h.button('Oyuncu 2 sessize al').props.onClick()
  assert.equal(h.button('Oyuncu 2 sesini aç').props['aria-pressed'], true)
  assert.equal(h.button('Oyuncu 4 sessize al').props['aria-pressed'], false)
  h.button('Oyuncu 4 sessize al').props.onClick()
  h.button('Oyuncu 2 sesini aç').props.onClick()
  assert.equal(h.button('Oyuncu 2 sessize al').props['aria-pressed'], false)
  assert.equal(h.button('Oyuncu 4 sesini aç').props['aria-pressed'], true)
  h.props.onToggleOpponentMute = undefined
  assert.equal(h.elements(h.render()).filter((item) => item.props.className === 'okey101-mute').length, 0)
})

test('table places the draw pile, indicator and discard together between four seats', () => {
  const h = harness(async () => {})
  const elements = h.elements(h.render())
  const arena = elements.find((element) => element.props.className === 'okey101-arena')
  const center = elements.find((element) => element.props.className === 'okey101-center')
  assert.ok(arena && center)
  assert.deepEqual(center.props.children.map((element) => element.props.className), [
    'okey101-pile', 'okey101-stock', 'okey101-pile',
  ])
})

test('opening submits staged tiles with the joker substitution and clears the staged group on success', async () => {
  const calls = []
  const h = harness(async (...args) => { calls.push(args) })
  h.button('Kırmızı 10').props.onClick()
  h.button('Kırmızı 11').props.onClick()
  h.button('Kırmızı 12 · Okey').props.onClick()
  const selects = h.elements(h.render()).filter((item) => item.type === 'select')
  selects[1].props.onChange({ target: { value: '12' } })
  h.button('Seçilenleri per yap').props.onClick()
  const staged = h.button('Kırmızı 10')
  assert.equal(staged.props.disabled, true)
  h.button('Seri aç').props.onClick()
  await new Promise((resolve) => setTimeout(resolve, 0))
  assert.deepEqual(calls, [[false, [[
    { tileId: 1, color: 0, number: 10 }, { tileId: 2, color: 0, number: 11 }, { tileId: 3, color: 0, number: 12 },
  ]]]])
  assert.equal(h.button('Kırmızı 10').props.disabled, false)
  assert.equal(h.button('Seri aç').props.disabled, true)
})

test('failed opening keeps staged tiles available for correction', async () => {
  const h = harness(async () => { throw new Error('Geçersiz açılış') })
  h.button('Kırmızı 10').props.onClick()
  h.button('Kırmızı 11').props.onClick()
  h.button('Seçilenleri per yap').props.onClick()
  h.button('Seri aç').props.onClick()
  await new Promise((resolve) => setTimeout(resolve, 0))
  assert.equal(h.button('Kırmızı 10').props.disabled, true)
  h.button('Geri al').props.onClick()
  assert.equal(h.button('Kırmızı 10').props.disabled, false)
})

test('pair opening sends the pair flag with the staged groups', async () => {
  const calls = []
  const h = harness(async (...args) => { calls.push(args) })
  h.button('Kırmızı 10').props.onClick()
  h.button('Kırmızı 11').props.onClick()
  h.button('Seçilenleri per yap').props.onClick()
  h.button('Çift aç').props.onClick()
  await new Promise((resolve) => setTimeout(resolve, 0))
  assert.equal(calls[0][0], true)
  assert.equal(calls[0][1].length, 1)
})

test('dragging a tile to another rack tile changes its position without selecting it', () => {
  const h = harness(async () => {})
  const event = { button: 0, pointerId: 1, clientX: 10, clientY: 10, currentTarget: { setPointerCapture() {} } }
  h.button('Kırmızı 10').props.onPointerDown(event)
  h.button('Kırmızı 10').props.onPointerMove({ ...event, clientX: 80 })
  const previousDocument = globalThis.document
  globalThis.document = { elementFromPoint: () => ({ closest: (selector) =>
    selector === '.rack-tile[data-okey-tile]' ? { dataset: { okeyTile: '3' } } : null }) }
  try {
    h.button('Kırmızı 10').props.onPointerUp({ ...event, clientX: 80 })
    h.button('Kırmızı 10').props.onClick()
    const buttons = h.elements(h.render()).filter((item) => item.type === 'button' && item.props['data-okey-tile'])
    assert.deepEqual(buttons.map((item) => item.props['data-okey-tile']), [2, 3, 1, 4])
    assert.equal(h.button('Kırmızı 10').props['aria-pressed'], false)
  } finally { globalThis.document = previousDocument }
})

test('dragging the last tile onto the center sends the normal discard action', async () => {
  const calls = []
  const h = harness(async () => {}, async (id) => { calls.push(id) })
  h.game.round.myTiles = [tile(4, 13)]
  h.game.round.players[0].opened = true
  const event = { button: 0, pointerId: 2, clientX: 10, clientY: 10, currentTarget: { setPointerCapture() {} } }
  h.button('Kırmızı 13').props.onPointerDown(event)
  h.button('Kırmızı 13').props.onPointerMove({ ...event, clientY: 90 })
  const previousDocument = globalThis.document
  globalThis.document = { elementFromPoint: () => ({ closest: (selector) => selector === '.okey101-center' ? {} : null }) }
  try {
    h.button('Kırmızı 13').props.onPointerUp({ ...event, clientY: 90 })
    await new Promise((resolve) => setTimeout(resolve, 0))
    assert.deepEqual(calls, [4])
  } finally { globalThis.document = previousDocument }
})

test('dragging to the center before drawing does not discard and explains the problem', async () => {
  const calls = []
  const h = harness(async () => {}, async (id) => { calls.push(id) })
  h.game.round.mustDraw = true
  const event = { button: 0, pointerId: 3, clientX: 10, clientY: 10, currentTarget: { setPointerCapture() {} } }
  h.button('Kırmızı 10').props.onPointerDown(event)
  h.button('Kırmızı 10').props.onPointerMove({ ...event, clientY: 90 })
  const previousDocument = globalThis.document
  globalThis.document = { elementFromPoint: () => ({ closest: (selector) => selector === '.okey101-center' ? {} : null }) }
  try {
    h.button('Kırmızı 10').props.onPointerUp({ ...event, clientY: 90 })
    await new Promise((resolve) => setTimeout(resolve, 0))
    assert.deepEqual(calls, [])
    assert.ok(h.elements(h.render()).some((element) => element.props.children === 'Önce taş çekmelisin.'))
  } finally { globalThis.document = previousDocument }
})
