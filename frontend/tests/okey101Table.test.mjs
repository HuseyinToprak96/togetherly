import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'

const moduleUrl = (source) => `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`
const rackSource = await readFile(new URL('../src/lib/okey101Rack.ts', import.meta.url), 'utf8')
const rack = moduleUrl(ts.transpileModule(rackSource, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText)
const react = moduleUrl('export const Fragment = Symbol.for("react.fragment"); export const useState = (...args) => globalThis.okeyHooks.useState(...args); export const useRef = (...args) => globalThis.okeyHooks.useRef(...args)')
const source = await readFile(new URL('../src/components/Okey101Table.tsx', import.meta.url), 'utf8')
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
}).outputText
  .replace('from "react/jsx-runtime"', `from "${import.meta.resolve('react/jsx-runtime')}"`)
  .replace("from 'react'", `from '${react}'`)
  .replace("from '../lib/Avatar'", "from 'data:text/javascript,export function Avatar(){return null}'")
  .replace("from './TransientError'", "from 'data:text/javascript,export function TransientError({children}){return children}'")
  .replace("from '../lib/okey101Rack'", `from '${rack}'`)
const { Okey101Table } = await import(moduleUrl(compiled))

const coloredTile = (id, color, number, isJoker = false) => ({ id, color, number, isJoker, isFalseJoker: false })
const tile = (id, number, isJoker = false) => coloredTile(id, 0, number, isJoker)

function harness(onOpen, onDiscard = async () => {}) {
  const slots = []
  let index = 0
  globalThis.okeyHooks = {
    useState(initial) {
      const current = index++
      if (!(current in slots)) slots[current] = typeof initial === 'function' ? initial() : initial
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
      melds: [], lastDiscard: null, discardHistory: [], openingPoints: 101, openingPairs: 5, stockCount: 10, turn: 'me', mustDraw: false, finished: false,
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
  assert.deepEqual(center.props.children.filter(Boolean).map((element) => element.props.className), [
    'okey101-pile', 'okey101-stock', 'okey101-pile okey101-discard-pile',
  ])
})

test('rack title omits its tile total and discarded tiles are visible with their owners', () => {
  const h = harness(async () => {})
  h.game.round.discardHistory = [
    { owner: 'opponent', tile: tile(20, 7) },
    { owner: 'me', tile: tile(21, 8) },
  ]
  h.game.round.players.push({ accountId: 'opponent', tileCount: 3, opened: true })
  h.props.members.push({ accountId: 'opponent', displayName: 'Ece' })
  assert.equal(h.elements(h.render()).some((element) =>
    element.props.className === 'okey101-discard-history-button'), false)
  h.game.round.players[0].opened = true
  h.game.round.melds = [{ owner: 'me', isPair: true, tiles: [] }]

  assert.equal(h.elements(h.render()).some((element) =>
    element.type === 'strong' && element.props.children === 'Istakan'), false)
  const historyButton = h.elements(h.render()).find((element) =>
    element.props.className === 'okey101-discard-history-button')
  assert.ok(historyButton)
  assert.equal(historyButton.props['aria-label'], 'Atılan taşların geçmişi, 2 taş')
  historyButton.props.onClick()
  const history = h.elements(h.render())
  assert.ok(history.some((element) => element.props.className === 'okey101-melds-overlay'))
  assert.ok(history.some((element) => [].concat(element.props.children).join('').startsWith('Ece')))
  assert.ok(history.some((element) => [].concat(element.props.children).join('').startsWith('Ben')))
})

test('series opening score is shown beside the series-open button without a label', () => {
  const h = harness(async () => {})
  h.game.round.myTiles = [tile(1, 10), tile(2, 11), tile(3, 12), tile(4, 1)]
  h.game.round.openingPoints = 88
  const elements = h.elements(h.render())
  const score = elements.find((element) =>
    element.props['aria-label'] === 'Seri açılış puanı 33/88')
  const seriesOpenIndex = elements.findIndex((element) =>
    element.type === 'button' && element.props.children === 'Seri aç')
  assert.ok(score)
  assert.equal([].concat(score.props.children).join(''), '33/88')
  assert.equal(elements.findIndex((element) => element === score), seriesOpenIndex + 1)
  assert.equal(elements.some((element) => [].concat(element.props.children ?? []).join('').includes('Per puanı')), false)
})

test('rack shows three hand pairs as 3/5 beside the pair-opening requirement', () => {
  const h = harness(async () => {})
  h.game.round.myTiles = [
    coloredTile(1, 0, 3), coloredTile(2, 0, 3),
    coloredTile(3, 1, 5), coloredTile(4, 1, 5),
    coloredTile(5, 2, 8), coloredTile(6, 2, 8),
    coloredTile(7, 3, 1),
  ]
  const pairCount = h.elements(h.render()).find((element) =>
    element.props['aria-label'] === '3 çift, 5 çift gerekli')
  assert.ok(pairCount)
  assert.equal([].concat(pairCount.props.children).join(''), '3/5')
})

test('a tile that fits two melds lets the player choose its destination by tapping that meld', async () => {
  const calls = []
  const h = harness(async () => {})
  h.props.onAddToMeld = async (index) => { calls.push(index) }
  h.game.round.players[0].opened = true
  h.game.round.myTiles = [coloredTile(1, 1, 9)]
  h.game.round.melds = [0, 1].map((meldIndex) => ({
    owner: `opponent-${meldIndex}`,
    isPair: false,
    tiles: [0, 2, 3].map((color, tileIndex) => {
      const meldTile = coloredTile(meldIndex * 10 + tileIndex + 10, color, 9)
      return { tile: meldTile, color, number: 9 }
    }),
  }))

  h.button('Mavi 9').props.onClick()
  const targets = h.elements(h.render()).filter((element) =>
    element.props.className?.includes('process-target'))
  assert.equal(targets.length, 2)
  targets[1].props.onClick()
  await new Promise((resolve) => setTimeout(resolve, 0))
  assert.deepEqual(calls, [1])
})

test('selecting a tile and tapping the discard target discards that tile', async () => {
  const calls = []
  const h = harness(async () => {}, async (id) => { calls.push(id) })
  h.button('Kırmızı 10').props.onClick()
  h.button('Seçili taşı atılacak yere bırak').props.onClick()
  await new Promise((resolve) => setTimeout(resolve, 0))
  assert.deepEqual(calls, [1])
})

test('all opened melds auto-expand when the table fills and can be reopened after dismissal', () => {
  const makeMelds = (count, size) => Array.from({ length: count }, (_, meldIndex) => ({
    owner: 'me',
    isPair: false,
    tiles: Array.from({ length: size }, (_, tileIndex) => ({
      tile: tile(meldIndex * size + tileIndex + 10, tileIndex + 1),
      color: 0,
      number: tileIndex + 1,
    })),
  }))
  const h = harness(async () => {})
  h.game.round.melds = makeMelds(9, 3)

  const expanded = h.render()
  assert.ok(h.elements(expanded).some((element) => element.props.className === 'okey101-melds-overlay'))
  assert.equal(h.elements(expanded).filter((element) => element.props['data-meld-index'] !== undefined).length, 18)
  h.button('Kapat').props.onClick()
  assert.equal(h.elements(h.render()).some((element) => element.props.className === 'okey101-melds-overlay'), false)

  h.button('Tümünü gör').props.onClick()
  assert.ok(h.elements(h.render()).some((element) => element.props.className === 'okey101-melds-overlay'))

  const countDriven = harness(async () => {})
  countDriven.game.round.melds = makeMelds(8, 4)
  assert.ok(countDriven.elements(countDriven.render()).some((element) => element.props.className === 'okey101-melds-overlay'))
})

test('sorting and opening controls share the rack header with sort on the left', () => {
  const h = harness(async () => {})
  const header = h.elements(h.render()).find((element) => element.props.className === 'okey101-rack-heading')
  const buttons = h.elements(header).filter((element) => element.type === 'button')
  assert.deepEqual(buttons.map((element) => element.props.children), ['Seri diz', 'Çift diz', 'Seri aç', 'Çift aç'])
})

test('opening automatically groups selected tiles with joker substitutions', async () => {
  const calls = []
  const h = harness(async (...args) => { calls.push(args) })
  h.button('Kırmızı 10').props.onClick()
  h.button('Kırmızı 11').props.onClick()
  h.button('Kırmızı 12 · Okey').props.onClick()
  const selects = h.elements(h.render()).filter((item) => item.type === 'select')
  selects[1].props.onChange({ target: { value: '12' } })
  h.button('Seri aç').props.onClick()
  await new Promise((resolve) => setTimeout(resolve, 0))
  assert.deepEqual(calls, [[false, [[
    { tileId: 1, color: 0, number: 10 }, { tileId: 2, color: 0, number: 11 }, { tileId: 3, color: 0, number: 12 },
  ]]]])
  assert.equal(h.button('Kırmızı 10').props['aria-pressed'], false)
  assert.equal(h.button('Seri aç').props.disabled, true)
})

test('a selected five-tile run is sent as one opening meld', async () => {
  const calls = []
  const h = harness(async (...args) => { calls.push(args) })
  h.game.round.myTiles.push(tile(5, 9))
  h.game.round.players[0].tileCount = 5
  for (const label of ['Kırmızı 9', 'Kırmızı 10', 'Kırmızı 11', 'Kırmızı 12 · Okey', 'Kırmızı 13'])
    h.button(label).props.onClick()
  h.button('Seri aç').props.onClick()
  await new Promise((resolve) => setTimeout(resolve, 0))
  assert.equal(calls[0][0], false)
  assert.equal(calls[0][1].length, 1)
  assert.equal(calls[0][1][0].length, 5)
})

test('a selected four-tile run is sent as one opening meld', async () => {
  const calls = []
  const h = harness(async (...args) => { calls.push(args) })
  for (const label of ['Kırmızı 10', 'Kırmızı 11', 'Kırmızı 12 · Okey', 'Kırmızı 13'])
    h.button(label).props.onClick()
  h.button('Seri aç').props.onClick()
  await new Promise((resolve) => setTimeout(resolve, 0))
  assert.equal(calls[0][1][0].length, 4)
})

test('failed opening keeps selected tiles available for correction', async () => {
  const h = harness(async () => { throw new Error('Geçersiz açılış') })
  h.button('Kırmızı 10').props.onClick()
  h.button('Kırmızı 11').props.onClick()
  h.button('Kırmızı 12 · Okey').props.onClick()
  h.button('Seri aç').props.onClick()
  await new Promise((resolve) => setTimeout(resolve, 0))
  assert.equal(h.button('Kırmızı 10').props['aria-pressed'], true)
})

test('pair opening automatically groups selected duplicate tiles into pairs', async () => {
  const calls = []
  const h = harness(async (...args) => { calls.push(args) })
  h.game.round.myTiles = [10, 11, 12, 13, 9].flatMap((number, index) =>
    [0, 1].map((copy) => coloredTile(index * 2 + copy + 1, index % 4, number)))
  h.game.round.players[0].tileCount = 10
  for (const id of h.game.round.myTiles.map((item) => item.id)) {
    h.elements(h.render()).find((element) => element.props['data-okey-tile'] === id).props.onClick()
  }
  h.button('Çift aç').props.onClick()
  await new Promise((resolve) => setTimeout(resolve, 0))
  assert.equal(calls[0][0], true)
  assert.equal(calls[0][1].length, 5)
  assert.ok(calls[0][1].every((group) => group.length === 2))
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
    assert.deepEqual(buttons.map((item) => item.props['data-okey-tile']), [2, 4, 3, 1])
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
  globalThis.document = { elementFromPoint: () => ({ closest: (selector) => selector === '.okey101-discard-target, .okey101-discard-pile' ? {} : null }) }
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
  globalThis.document = { elementFromPoint: () => ({ closest: (selector) => selector === '.okey101-discard-target, .okey101-discard-pile' ? {} : null }) }
  try {
    h.button('Kırmızı 10').props.onPointerUp({ ...event, clientY: 90 })
    await new Promise((resolve) => setTimeout(resolve, 0))
    assert.deepEqual(calls, [])
    assert.ok(h.elements(h.render()).some((element) => element.props.children === 'Önce taş çekmelisin.'))
  } finally { globalThis.document = previousDocument }
})
