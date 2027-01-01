import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'

const moduleUrl = (source) => `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`
const react = moduleUrl(`
  export const useState = (...args) => globalThis.roomHooks.useState(...args)
  export const useReducer = (...args) => globalThis.roomHooks.useReducer(...args)
  export const useRef = (...args) => globalThis.roomHooks.useRef(...args)
  export const useEffect = (...args) => globalThis.roomHooks.useEffect(...args)
  export const useCallback = (...args) => globalThis.roomHooks.useCallback(...args)
  export const useMemo = (...args) => globalThis.roomHooks.useMemo(...args)
`)
const signalr = moduleUrl(`
  export const HubConnectionState = { Connected: 'connected' }
  export const LogLevel = { Warning: 1 }
  export class HttpError extends Error {}
  export class HubConnectionBuilder {
    withUrl() { return this }
    withAutomaticReconnect() { return this }
    configureLogging() { return this }
    build() { return globalThis.testRoomConnection }
  }
`)
const api = moduleUrl(`
  export const API_BASE = "", AUTH_TOKEN_KEY = "token"
  export const deviceHubUrl = url => url
  export const errorMessage = String
  export class ApiError extends Error { constructor(status) { super(String(status)); this.status = status } }
  export async function getCurrentAccount() {}
  export async function getMyLikeCount() { return { count: 0 } }
  export async function getGameVisibility() {}
  export async function getPrivateGamesRoomVisibility() {}
  export async function getOperationTariffs() { return { voiceEntry: 3 } }
`)
const typing = moduleUrl('const noop=()=>{}; export function useTypingState(){return {names:[],update:noop,clear:noop}}')
const unread = moduleUrl('export function roomChatUnreadReducer(state){return state}')
const games = moduleUrl("export const PRIVATE_TEAM_GAME_IDS=['batak','pisti','draw-guess','team-quiz','team-ludo','word-chain']")
const likesSource = await readFile(new URL('../src/lib/roomLikes.ts', import.meta.url), 'utf8')
const likes = moduleUrl(ts.transpileModule(likesSource, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText)
const giftsSource = await readFile(new URL('../src/lib/roomGifts.ts', import.meta.url), 'utf8')
const gifts = moduleUrl(ts.transpileModule(giftsSource, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText)
const wheelSource = await readFile(new URL('../src/lib/goldWheel.ts', import.meta.url), 'utf8')
const wheel = moduleUrl(ts.transpileModule(wheelSource, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText)
const source = await readFile(new URL('../src/lib/useRoom.ts', import.meta.url), 'utf8')
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText
  .replace("from 'react'", `from '${react}'`)
  .replace("from '@microsoft/signalr'", `from '${signalr}'`)
  .replace("from './api'", `from '${api}'`)
  .replace("from './games'", `from '${games}'`)
  .replace("from './useTyping'", `from '${typing}'`)
  .replace("from './roomChatUnread'", `from '${unread}'`)
  .replace("from './meetingPoint'", "from 'data:text/javascript,export const MEETING_POINT_OWNER_PRICE=20'")
  .replace("from './goldWheel'", `from '${wheel}'`)
  .replace("from './roomLikes'", `from '${likes}'`)
  .replace("from './roomGifts'", `from '${gifts}'`)
const { useRoom } = await import(moduleUrl(compiled))

function createHarness(initialRoom) {
  const handlers = {}
  const invocations = []
  globalThis.testRoomConnection = {
    on(name, callback) { handlers[name] = callback },
    onreconnecting() {}, onreconnected() {}, onclose() {},
    start() { return new Promise(() => {}) },
    stop() { return Promise.resolve() },
    invoke(method, ...args) {
      invocations.push([method, ...args])
      if (method === 'TakeSeat' && args.length !== 3) throw new Error('Incorrect argument count')
      return Promise.resolve()
    },
  }
  globalThis.localStorage = { getItem() { return null } }
  globalThis.document = { addEventListener() {}, removeEventListener() {}, visibilityState: 'visible', hasFocus: () => true }
  let nextTimer = 0
  let now = 0
  const timers = new Map()
  globalThis.window = {
    addEventListener() {}, removeEventListener() {},
    confirm() { return true },
    setTimeout(callback, delay) { const id = ++nextTimer; timers.set(id, { callback, due: now + delay }); return id },
    clearTimeout(id) { timers.delete(id) },
  }
  const slots = initialRoom ? [initialRoom] : []
  let index = 0
  let effects = []
  const changed = (a, b) => !a || !b || a.length !== b.length || a.some((value, i) => !Object.is(value, b[i]))
  const hooks = {
    useState(initial) {
      const current = index++
      if (!(current in slots)) slots[current] = typeof initial === 'function' ? initial() : initial
      return [slots[current], (value) => { slots[current] = typeof value === 'function' ? value(slots[current]) : value }]
    },
    useReducer(reducer, initial) {
      const [value, setValue] = hooks.useState(initial)
      return [value, (action) => setValue((previous) => reducer(previous, action))]
    },
    useRef(value) {
      const current = index++
      if (!(current in slots)) slots[current] = { current: value }
      return slots[current]
    },
    useMemo(factory, dependencies) {
      const current = index++
      if (!slots[current] || changed(slots[current].dependencies, dependencies))
        slots[current] = { dependencies, value: factory() }
      return slots[current].value
    },
    useCallback(fn, dependencies) { return hooks.useMemo(() => fn, dependencies) },
    useEffect(effect, dependencies) {
      const current = index++
      const previous = slots[current]
      if (!previous || changed(previous.dependencies, dependencies)) {
        effects.push(() => {
          previous?.cleanup?.()
          slots[current] = { dependencies, cleanup: effect() }
        })
      }
    },
  }
  const render = () => {
    globalThis.roomHooks = hooks
    index = 0
    effects = []
    const result = useRoom('room', 'Name')
    for (const effect of effects) effect()
    return result
  }
  const advance = (milliseconds) => {
    now += milliseconds
    for (const [id, timer] of timers) {
      if (timer.due > now) continue
      timers.delete(id)
      timer.callback()
    }
  }
  render()
  return { handlers, render, advance, timers, invocations }
}

test('seat requests match the hub signature in free, paid and Gold Party rooms', async () => {
  for (const [roomId, cardKind, expectedPrice] of [
    ['c0000000-0000-0000-0000-000000000005', 0, null],
    ['c0000000-0000-0000-0000-000000000005', 1, 3],
  ]) {
    const { render, invocations } = createHarness({ roomId, cardKind })
    await render().takeSeat(2)
    assert.deepEqual(invocations, [['TakeSeat', 2, expectedPrice, null]])
  }
  const { render, invocations } = createHarness({ roomId: 'c0000000-0000-0000-0000-000000000008', cardKind: 1 })
  await render().takeSeat(1)
  assert.equal(invocations.length, 1)
  assert.deepEqual(invocations[0].slice(0, 3), ['TakeSeat', 1, 2])
  assert.match(invocations[0][3], /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i)
})

test('a new room setting notification replaces the previous one and gets three seconds', () => {
  const { handlers, render, advance } = createHarness()
  handlers.roomLockChanged(true)
  assert.equal(render().settingNotice.message, 'Oda kilitlendi.')
  advance(2000)
  handlers.roomVisibilityChanged(true)
  assert.equal(render().settingNotice.message, 'İkili oda herkesin görmesine açıldı.')
  advance(2999)
  assert.ok(render().settingNotice)
  advance(1)
  assert.equal(render().settingNotice, undefined)
})

test('closing a setting notice does not bring back a replaced notice', () => {
  const { handlers, render, advance, timers } = createHarness()
  handlers.roomLockChanged(true)
  handlers.roomVisibilityChanged(true)
  render()
  advance(2000)
  render().dismissSettingNotice()
  assert.equal(render().settingNotice, undefined)
  assert.equal(timers.size, 0)
})

test('setting and time extension notices replace one another', () => {
  const { handlers, render, advance } = createHarness()
  handlers.roomLockChanged(true)
  assert.ok(render().settingNotice)
  handlers.memberTimeExtended('Ada')
  let state = render()
  assert.equal(state.settingNotice, undefined)
  assert.equal(state.timeExtensionNotice.by, 'Ada')
  advance(2000)
  handlers.roomVisibilityChanged(true)
  state = render()
  assert.equal(state.timeExtensionNotice, null)
  assert.equal(state.settingNotice.message, 'İkili oda herkesin görmesine açıldı.')
  advance(2999)
  assert.ok(render().settingNotice)
  advance(1)
  assert.equal(render().settingNotice, undefined)
})

test('seat changes and local action confirmations replace each other without reappearing', () => {
  const { handlers, render, advance, timers } = createHarness()
  handlers.seatCountChanged(3)
  assert.equal(render().settingNotice.message, 'Ses koltukları değiştirildi.')
  render().setSocialNotice('Oda adı güncellendi.')
  let state = render()
  assert.equal(state.settingNotice, undefined)
  assert.equal(state.socialMessage.text, 'Oda adı güncellendi.')
  advance(2000)
  handlers.seatCountChanged(4)
  state = render()
  assert.equal(state.socialMessage, null)
  assert.equal(state.settingNotice.message, 'Ses koltukları değiştirildi.')
  state.dismissSocialNotice()
  assert.ok(render().settingNotice)
  advance(2999)
  assert.ok(render().settingNotice)
  advance(1)
  assert.equal(render().settingNotice, undefined)
  assert.equal(timers.size, 0)
  render().setSocialNotice('İşlem tamamlandı.')
  assert.equal(render().socialMessage.text, 'İşlem tamamlandı.')
  handlers.memberTimeExtended('Efe')
  state = render()
  assert.equal(state.socialMessage, null)
  assert.equal(state.timeExtensionNotice.by, 'Efe')
  state.setSocialNotice('Başka bir işlem tamamlandı.')
  state = render()
  assert.equal(state.timeExtensionNotice, null)
  assert.equal(state.socialMessage.text, 'Başka bir işlem tamamlandı.')
})

test('time extension notices expire after three seconds, reset on replacement and can be closed', () => {
  const { handlers, render, advance, timers } = createHarness()
  handlers.memberTimeExtended('Ada')
  assert.equal(render().timeExtensionNotice.by, 'Ada')
  advance(2999)
  assert.equal(render().timeExtensionNotice.by, 'Ada')
  advance(1)
  assert.equal(render().timeExtensionNotice, null)
  handlers.memberTimeExtended('Efe')
  render()
  advance(2000)
  handlers.memberTimeExtended('Efe')
  render()
  advance(2999)
  assert.equal(render().timeExtensionNotice.by, 'Efe')
  render().dismissTimeExtensionNotice()
  assert.equal(render().timeExtensionNotice, null)
  assert.equal(timers.size, 0)
})
