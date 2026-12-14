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
  export class HubConnectionBuilder {
    withUrl() { return this }
    withAutomaticReconnect() { return this }
    configureLogging() { return this }
    build() { return globalThis.testRoomConnection }
  }
`)
const api = moduleUrl('export const API_BASE = "", AUTH_TOKEN_KEY = "token"; export const errorMessage = String; export async function getGameVisibility() {} export async function getOperationTariffs() {}')
const typing = moduleUrl('const noop=()=>{}; export function useTypingState(){return {names:[],update:noop,clear:noop}}')
const unread = moduleUrl('export function roomChatUnreadReducer(state){return state}')
const source = await readFile(new URL('../src/lib/useRoom.ts', import.meta.url), 'utf8')
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText
  .replace("from 'react'", `from '${react}'`)
  .replace("from '@microsoft/signalr'", `from '${signalr}'`)
  .replace("from './api'", `from '${api}'`)
  .replace("from './useTyping'", `from '${typing}'`)
  .replace("from './roomChatUnread'", `from '${unread}'`)
const { useRoom } = await import(moduleUrl(compiled))

test('room setting notifications are queued and each remains for three seconds', () => {
  const handlers = {}
  globalThis.testRoomConnection = {
    on(name, callback) { handlers[name] = callback },
    onreconnecting() {}, onreconnected() {}, onclose() {},
    start() { return new Promise(() => {}) },
    stop() { return Promise.resolve() },
  }
  globalThis.localStorage = { getItem() { return null } }
  globalThis.document = { addEventListener() {}, removeEventListener() {}, visibilityState: 'visible', hasFocus: () => true }
  let nextTimer = 0
  const timers = new Map()
  globalThis.window = {
    addEventListener() {}, removeEventListener() {},
    setTimeout(callback, delay) { const id = ++nextTimer; timers.set(id, { callback, delay }); return id },
    clearTimeout(id) { timers.delete(id) },
  }
  const slots = []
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
  const expire = () => {
    const entry = [...timers.entries()].find(([, timer]) => timer.delay === 3000)
    assert.ok(entry)
    timers.delete(entry[0])
    entry[1].callback()
  }
  render()
  handlers.roomLockChanged(true)
  handlers.roomVisibilityChanged(true)
  assert.equal(render().settingNotice.message, 'Oda kilitlendi.')
  expire()
  assert.equal(render().settingNotice.message, 'İkili oda herkesin görmesine açıldı.')
  expire()
  assert.equal(render().settingNotice, undefined)
})
