import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'

const source = await readFile(new URL('../src/components/Backgammon.tsx', import.meta.url), 'utf8')
const reactMock = 'data:text/javascript,export const useState=(initial)=>globalThis.backgammonTestState(initial);export const useEffect=(effect,deps)=>globalThis.backgammonTestEffect(effect,deps);export const useRef=(initial)=>globalThis.backgammonTestRef(initial)'
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
}).outputText
  .replace('from "react/jsx-runtime"', `from "${import.meta.resolve('react/jsx-runtime')}"`)
  .replace("from 'react'", `from '${reactMock}'`)
  .replace("from './PublicGameParticipation'", "from 'data:text/javascript,export function PublicGameParticipation(){return null}'")
  .replace("from './PairGameLobby'", "from 'data:text/javascript,export function PairGameRoomRosters(){return null}'")
  .replace("from '../lib/Avatar'", "from 'data:text/javascript,export function Avatar(){return null}'")
  .replace("from '../lib/appIdentity'", "from 'data:text/javascript,export function useAppName(){return %22MIMO%22}'")
const { Backgammon } = await import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`)

function harness(legalMoves, extra = {}, runEffects = false) {
  const state = []
  const effects = []
  let hook = 0
  let pendingEffects = []
  globalThis.backgammonTestState = (initial) => {
    const index = hook++
    if (!(index in state)) state[index] = initial
    return [state[index], (value) => { state[index] = typeof value === 'function' ? value(state[index]) : value }]
  }
  globalThis.backgammonTestRef = (initial) => {
    const index = hook++
    if (!(index in state)) state[index] = { current: initial }
    return state[index]
  }
  globalThis.backgammonTestEffect = (effect, deps) => {
    const index = hook++
    if (!runEffects) return
    const previous = effects[index]
    if (previous && deps.length === previous.deps.length && deps.every((dep, i) => Object.is(dep, previous.deps[i]))) return
    pendingEffects.push(() => {
      previous?.cleanup?.()
      effects[index] = { deps, cleanup: effect() }
    })
  }
  const moves = []
  const props = {
    game: {
      players: ['one', 'two'], board: Array.from({ length: 24 }, (_, i) => i === 3 ? 3 : 0),
      bar: [0, 0], off: [2, 0], turn: 0, dice: [4, 6], lastRoll: [4, 6],
      winner: null, legalMoves,
    },
    members: [{ accountId: 'one', displayName: 'Bir' }, { accountId: 'two', displayName: 'İki' }],
    myAccountId: 'one', connected: true, onStart: async () => {}, onRoll: async () => {},
    onMove: async (...move) => { moves.push(move) }, ...extra,
  }
  const render = () => {
    hook = 0
    pendingEffects = []
    const root = Backgammon(props)
    pendingEffects.forEach((effect) => effect())
    const elements = []
    const visit = (node) => {
      if (Array.isArray(node)) return node.forEach(visit)
      if (!node || typeof node !== 'object') return
      elements.push(node)
      visit(node.props?.children)
    }
    visit(root)
    return elements
  }
  return { render, moves, props }
}

test('roll countdown restarts at ten on every new turn without restarting on reconnect', () => {
  const oldWindow = globalThis.window
  const intervals = new Map()
  let nextInterval = 0
  let rolls = 0
  globalThis.window = {
    setInterval(callback) { const id = ++nextInterval; intervals.set(id, callback); return id },
    clearInterval(id) { intervals.delete(id) },
  }
  try {
    const ui = harness([], {
      game: {
        players: ['one', 'two'], board: Array(24).fill(0), bar: [0, 0], off: [0, 0],
        turn: 0, dice: [], lastRoll: [], winner: null, legalMoves: [],
      },
      onRoll: async () => { rolls++ },
    }, true)
    const remaining = () => find(ui.render(), (element) => typeof element.props?.children === 'string'
      && element.props.children.startsWith('Zar At ·')).props.children
    const tick = () => { for (const callback of [...intervals.values()]) callback() }
    assert.equal(remaining(), 'Zar At · 10s')
    tick(); tick(); tick()
    assert.equal(remaining(), 'Zar At · 7s')
    ui.props.connected = false
    ui.render()
    ui.props.connected = true
    assert.equal(remaining(), 'Zar At · 7s')
    ui.props.game = { ...ui.props.game, dice: [2, 4] }
    ui.render()
    ui.props.game = { ...ui.props.game, turn: 1, dice: [] }
    ui.render()
    ui.props.game = { ...ui.props.game, turn: 0 }
    assert.equal(remaining(), 'Zar At · 10s')
    for (let i = 0; i < 9; i++) tick()
    assert.equal(remaining(), 'Zar At · 1s')
    assert.equal(rolls, 0)
    tick()
    assert.equal(rolls, 1)
  } finally {
    globalThis.window = oldWindow
  }
})

function find(elements, predicate) {
  const element = elements.find(predicate)
  assert.ok(element, 'expected control was not found')
  return element
}

test('public private-room backgammon uses two local participants without matchmaking', () => {
  const members = [
    { accountId: 'one', displayName: 'Bir', seatIndex: 0 },
    { accountId: 'two', displayName: 'İki', seatIndex: 1 },
    { accountId: 'watcher', displayName: 'İzleyici', seatIndex: 2 },
  ]
  const ui = harness([], {
    game: null, members, isPublic: true, requireParticipationToStart: true,
    publicGameParticipantAccountIds: ['one'], onSetPublicGameParticipation: async () => {},
  })
  let elements = ui.render()
  assert.ok(elements.some((element) => element.props?.children === 'İki oyuncu katıldığında tavla otomatik başlar.'))
  assert.equal(elements.some((element) => element.props?.children === 'Rakip ara'), false)
  assert.equal(elements.some((element) => element.props?.children === 'Başlatmayı tekrar dene'), false)
  ui.props.publicGameParticipantAccountIds = ['one', 'two']
  elements = ui.render()
  assert.equal(find(elements, (element) => element.props?.children === 'Başlatmayı tekrar dene').props.disabled, false)
  ui.props.myAccountId = 'watcher'
  assert.equal(ui.render().some((element) => element.props?.children === 'Başlatmayı tekrar dene'), false)
})

test('bearing off offers the legal die choices and submits the selected die', async () => {
  const ui = harness([{ from: 3, to: -1, die: 4 }, { from: 3, to: -1, die: 6 }])
  let elements = ui.render()
  assert.equal(find(elements, (e) => e.props?.className?.includes('backgammon-live-bear')).props.disabled, true)
  find(elements, (e) => e.props?.['aria-label']?.startsWith('4. hane')).props.onClick()
  elements = ui.render()
  find(elements, (e) => e.props?.className?.includes('backgammon-live-bear')).props.onClick()
  elements = ui.render()
  assert.ok(find(elements, (e) => e.props?.children?.join?.('') === 'Topla · 4'))
  find(elements, (e) => e.props?.children?.join?.('') === 'Topla · 6').props.onClick()
  await Promise.resolve()
  assert.deepEqual(ui.moves, [[3, -1, 6]])
})

test('a single bear-off move uses its server-provided die directly', async () => {
  const ui = harness([{ from: 3, to: -1, die: 6 }])
  find(ui.render(), (e) => e.props?.['aria-label']?.startsWith('4. hane')).props.onClick()
  find(ui.render(), (e) => e.props?.className?.includes('backgammon-live-bear')).props.onClick()
  await Promise.resolve()
  assert.deepEqual(ui.moves, [[3, -1, 6]])
})

test('other multiple legal moves remain selectable and unavailable to an opponent', async () => {
  const options = [{ from: 3, to: 0, die: 3 }, { from: 3, to: -1, die: 4 }]
  const ui = harness(options)
  find(ui.render(), (e) => e.props?.['aria-label']?.startsWith('4. hane')).props.onClick()
  find(ui.render(), (e) => e.props?.className?.includes('backgammon-live-roll')).props.onClick()
  find(ui.render(), (e) => e.props?.children?.join?.('') === '1. hane · 3').props.onClick()
  await Promise.resolve()
  assert.deepEqual(ui.moves, [[3, 0, 3]])
  const spectator = harness(options, { myAccountId: 'two' })
  assert.equal(find(spectator.render(), (e) => e.props?.className?.includes('backgammon-live-bear')).props.disabled, true)
})

test('turn notification and highlight appear only for the active connected player', () => {
  const ui = harness([{ from: 3, to: 0, die: 3 }])
  const announcement = (elements) => elements.find((element) => element.props?.className === 'backgammon-turn-announcement')
  const highlighted = (elements) => elements.filter((element) =>
    element.props?.className?.includes('backgammon-live-side ') && element.props.className.includes('is-turn'))

  assert.ok(announcement(ui.render()))
  assert.equal(highlighted(ui.render()).length, 1)
  ui.props.game.dice = [3]
  assert.ok(announcement(ui.render()))
  ui.props.game.turn = 1
  assert.equal(announcement(ui.render()), undefined)
  assert.equal(highlighted(ui.render()).length, 0)
  ui.props.game.turn = 0
  ui.props.connected = false
  assert.equal(announcement(ui.render()), undefined)
  assert.equal(highlighted(ui.render()).length, 0)
  ui.props.connected = true
  ui.props.game.winner = 0
  assert.equal(announcement(ui.render()), undefined)
  assert.equal(highlighted(ui.render()).length, 0)
})

test('a selected checker can be deselected to choose a point that is also a target', () => {
  const ui = harness([{ from: 3, to: 0, die: 3 }, { from: 0, to: -1, die: 4 }])
  const point = (index) => find(ui.render(), (e) => e.props?.['aria-label']?.startsWith(`${index + 1}. hane`))
  point(3).props.onClick()
  point(3).props.onClick()
  point(0).props.onClick()
  assert.equal(point(0).props['aria-pressed'], true)
  assert.equal(find(ui.render(), (e) => e.props?.className?.includes('backgammon-live-bear')).props.disabled, false)
  assert.deepEqual(ui.moves, [])
})

test('second player sees a rotated board but moves retain server point indices', async () => {
  const firstPlayer = harness([])
  const firstRows = firstPlayer.render().filter((element) => element.props?.className?.startsWith('backgammon-row '))
  assert.deepEqual(firstRows[0].props.children.map((point) => point.key), Array.from({ length: 12 }, (_, i) => String(12 + i)))
  assert.deepEqual(firstRows[1].props.children.map((point) => point.key), Array.from({ length: 12 }, (_, i) => String(11 - i)))
  const ui = harness([{ from: 20, to: -1, die: 4 }], { myAccountId: 'two' })
  ui.props.game.turn = 1
  const rows = ui.render().filter((element) => element.props?.className?.startsWith('backgammon-row '))
  assert.deepEqual(rows[0].props.children.map((point) => point.key), Array.from({ length: 12 }, (_, i) => String(i)))
  assert.deepEqual(rows[1].props.children.map((point) => point.key), Array.from({ length: 12 }, (_, i) => String(23 - i)))
  find(ui.render(), (element) => element.props?.['aria-label']?.startsWith('21. hane')).props.onClick()
  find(ui.render(), (element) => element.props?.className?.includes('backgammon-live-bear')).props.onClick()
  await Promise.resolve()
  assert.deepEqual(ui.moves, [[20, -1, 4]])
})

test('finished game shows replay actions in a dismissible and reopenable dialog', () => {
  const game = {
    players: ['one', 'two'], board: Array(24).fill(0), bar: [0, 0], off: [15, 8],
    turn: 0, dice: [], lastRoll: [], winner: 0, mars: false, legalMoves: [],
  }
  const ui = harness([], { game })
  let elements = ui.render()
  assert.ok(find(elements, (element) => element.props?.role === 'dialog'))
  assert.ok(find(elements, (element) => element.props?.children === 'Yeni oyun'))
  find(elements, (element) => element.props?.children === 'Sonucu gör').props.onClick()
  elements = ui.render()
  assert.equal(elements.some((element) => element.props?.role === 'dialog'), false)
  find(elements, (element) => element.props?.children === 'Oyun seçenekleri').props.onClick()
  assert.ok(find(ui.render(), (element) => element.props?.role === 'dialog'))
  find(ui.render(), (element) => element.props?.children === 'Sonucu gör').props.onClick()
  ui.props.game.winner = null
  ui.render()
  ui.props.game.winner = 1
  ui.render()
  assert.ok(find(ui.render(), (element) => element.props?.role === 'dialog'))
})

test('tournament player snapshots supply avatars when players are no longer room members', () => {
  const ui = harness([], {
    members: [],
    tournamentPlayers: [
      { accountId: 'one', displayName: 'Bir', avatarId: 'avatar-one' },
      { accountId: 'two', displayName: 'İki', avatarId: 'avatar-two' },
    ],
  })
  const avatars = ui.render().filter((element) =>
    element.type?.name === 'Avatar' && element.props?.className === 'backgammon-live-avatar')
  assert.deepEqual(avatars.map((element) => element.props.avatarId), ['avatar-one', 'avatar-two'])
})
