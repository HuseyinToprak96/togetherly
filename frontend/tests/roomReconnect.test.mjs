import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'

const moduleUrl = (source) => `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`
const react = moduleUrl(`
  export const useState=(...a)=>globalThis.hooks.useState(...a),useRef=(...a)=>globalThis.hooks.useRef(...a),
    useEffect=(...a)=>globalThis.hooks.useEffect(...a),useCallback=(...a)=>globalThis.hooks.useCallback(...a),
    useMemo=(...a)=>globalThis.hooks.useMemo(...a),useReducer=(...a)=>globalThis.hooks.useReducer(...a)
`)
const signalr = moduleUrl(`
  export const HubConnectionState={Connected:'Connected',Disconnected:'Disconnected',Reconnecting:'Reconnecting'}
  export const LogLevel={Warning:3}
  export class HttpError extends Error {constructor(message,statusCode){super(message);this.statusCode=statusCode}}
  export class HubConnectionBuilder {
    withUrl(){return this}
    withAutomaticReconnect(policy){globalThis.hub.policy=policy;return this}
    configureLogging(){return this}
    build(){return globalThis.hub}
  }
`)
const { HttpError } = await import(signalr)
const api = moduleUrl(`
  export const API_BASE='',AUTH_TOKEN_KEY='token',deviceHubUrl=url=>url,errorMessage=e=>e.message,
    getCurrentAccount=()=>globalThis.authProbe(),getMyLikeCount=async()=>({count:0}),
    getGameVisibility=async()=>({}),getPrivateGamesRoomVisibility=async()=>({}),getOperationTariffs=async()=>({})
  export class ApiError extends Error {constructor(message,status){super(message);this.status=status}}
`)
const { ApiError } = await import(api)
const typing = moduleUrl('export const useTypingState=()=>globalThis.typing')
const unread = moduleUrl('export const roomChatUnreadReducer=(state)=>state')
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
const { setMemberLikesTransport, updateWatchedMemberLikes } = await import(likes)

function harness({ failStart = false } = {}) {
  const slots = []
  let index = 0
  let effects = []
  const cleanups = []
  const timers = new Map()
  const confirmations = []
  let nextTimer = 0
  let token = 'session'
  globalThis.window = Object.assign(new EventTarget(), {
    setTimeout: (callback, delay) => { timers.set(++nextTimer, { callback, delay }); return nextTimer },
    clearTimeout: (id) => timers.delete(id),
    confirm: (message) => { confirmations.push(message); return true },
  })
  globalThis.document = Object.assign(new EventTarget(), { visibilityState: 'visible', hasFocus: () => true })
  globalThis.localStorage = { getItem: () => token }
  globalThis.authProbe = async () => ({ id: 'me' })
  globalThis.typing = { names: [], update() {}, clear() {} }
  const callbacks = new Map()
  const hub = {
    state: 'Disconnected', starts: 0, stops: 0, joins: [], invocations: [], activityPrice: 0, failStart, failJoin: false,
    on(name, callback) { callbacks.set(name, callback) },
    onreconnecting(callback) { this.reconnecting = callback },
    onreconnected(callback) { this.reconnected = callback },
    onclose(callback) { this.closed = callback },
    async start() {
      this.starts++
      if (this.failStart) {
        this.state = 'Disconnected'
        throw this.failStart instanceof Error ? this.failStart : new Error('Network unavailable')
      }
      this.state = 'Connected'
    },
    async stop() {
      this.stops++
      if (this.state !== 'Disconnected') { this.state = 'Disconnected'; this.closed() }
    },
    async invoke(method, ...args) {
      this.invocations.push([method, ...args])
      if (method === 'JoinRoom') {
        this.joins.push(args)
        if (this.failJoin) throw new Error('Room access revoked')
        this.joinEvent?.()
        return { you: `me-${this.joins.length}`, members: [], ownerAccountId: 'owner', isPublic: false, isOneToOne: false, serverTime: Date.now(), chat: [], ...this.snapshot }
      }
      if (method === 'GetActivityPrice') return this.activityPrice
      if (method === 'GetMemberLikeStates') return this.likeStates ?? []
    },
    disconnect() { this.state = 'Disconnected'; this.closed() },
    event(name, ...args) { callbacks.get(name)(...args) },
  }
  globalThis.hub = hub
  const memo = (fn, dependencies) => {
    const current = index++
    const previous = slots[current]
    if (!previous || dependencies.some((value, i) => !Object.is(value, previous.dependencies[i])))
      slots[current] = { value: fn(), dependencies }
    return slots[current].value
  }
  const state = (initial) => {
    const current = index++
    if (!(current in slots)) slots[current] = typeof initial === 'function' ? initial() : initial
    return [slots[current], (value) => { slots[current] = typeof value === 'function' ? value(slots[current]) : value }]
  }
  globalThis.hooks = {
    useState: state,
    useReducer(reducer, initial) {
      const [value, set] = state(initial)
      return [value, (action) => set((current) => reducer(current, action))]
    },
    useRef(initial) {
      const current = index++
      if (!(current in slots)) slots[current] = { current: initial }
      return slots[current]
    },
    useMemo: memo,
    useCallback: (fn, dependencies) => memo(() => fn, dependencies),
    useEffect(effect, dependencies) {
      const current = index++
      const previous = slots[current]
      if (!previous || dependencies.some((value, i) => !Object.is(value, previous.dependencies[i]))) {
        effects.push(() => {
          previous?.cleanup?.()
          const cleanup = effect()
          slots[current] = { dependencies, cleanup }
          if (cleanup) cleanups.push(cleanup)
        })
      }
    },
  }
  let room
  const render = () => {
    index = 0
    effects = []
    room = useRoom('ROOM', 'Member')
    for (const effect of effects) effect()
    return room
  }
  const settle = async () => {
    for (let i = 0; i < 12; i++) await Promise.resolve()
    return render()
  }
  render()
  return {
    hub, timers, confirmations, render, settle,
    dispose() { for (const cleanup of cleanups) cleanup() },
    changeSession() { token = 'different-session' },
  }
}

test('karaoke mode and singer follow live events and join races', async () => {
  const h = harness()
  h.hub.snapshot = { karaokeMode: true, karaokeSingerConnectionId: 'old-singer' }
  assert.equal((await h.settle()).room.karaokeSingerConnectionId, 'old-singer')
  h.hub.event('karaokeChanged', true, 'new-singer')
  assert.equal(h.render().room.karaokeSingerConnectionId, 'new-singer')
  assert.equal(h.render().room.cinemaMode, true)
  h.hub.joinEvent = () => h.hub.event('karaokeChanged', false, null)
  h.hub.reconnecting()
  h.hub.reconnected()
  const room = (await h.settle()).room
  assert.equal(room.karaokeMode, false)
  assert.equal(room.karaokeSingerConnectionId, null)
  h.dispose()
})

test('daily founder deadline follows events, join races and reconnect snapshots', async () => {
  const h = harness()
  h.hub.snapshot = { dailyOwnerReturnUntil: 10000 }
  assert.equal((await h.settle()).room.dailyOwnerReturnUntil, 10000)
  h.hub.event('dailyOwnerReturnChanged', 20000)
  assert.equal(h.render().room.dailyOwnerReturnUntil, 20000)
  h.hub.event('dailyOwnerReturnChanged', null)
  assert.equal(h.render().room.dailyOwnerReturnUntil, null)

  h.hub.joinEvent = () => h.hub.event('dailyOwnerReturnChanged', null)
  h.hub.state = 'Reconnecting'
  h.hub.reconnecting()
  h.hub.state = 'Connected'
  h.hub.reconnected()
  assert.equal((await h.settle()).room.dailyOwnerReturnUntil, null)

  h.hub.joinEvent = () => h.hub.event('dailyOwnerReturnChanged', 30000)
  h.hub.snapshot = { dailyOwnerReturnUntil: null }
  h.hub.reconnecting()
  h.hub.reconnected()
  assert.equal((await h.settle()).room.dailyOwnerReturnUntil, 30000)
  h.hub.event('roomOwnerChanged', 'successor')
  assert.equal(h.render().room.dailyOwnerReturnUntil, null)
  h.dispose()
})

test('room gifts persist, follow join races and disappear when the recipient leaves', async () => {
  const h = harness()
  const first = { id: '1', targetConnectionId: 'target', giftId: 'heart', revision: 1 }
  const latest = { id: '2', targetConnectionId: 'target', giftId: 'crown', revision: 2 }
  h.hub.snapshot = { members: [{ connectionId: 'target', lastGift: first }] }
  assert.deepEqual((await h.settle()).roomGiftEffects, [first])
  h.hub.event('roomGiftReceived', latest)
  h.hub.event('roomGiftReceived', first)
  assert.deepEqual(h.render().roomGiftEffects, [latest])
  h.hub.joinEvent = () => h.hub.event('roomGiftReceived', latest)
  h.hub.reconnecting()
  h.hub.reconnected()
  assert.deepEqual((await h.settle()).roomGiftEffects, [latest])
  h.hub.event('memberLeft', 'target')
  assert.deepEqual(h.render().roomGiftEffects, [])
  h.dispose()
})

test('public room chat displays messages received after joining', async () => {
  const h = harness()
  h.hub.snapshot = { isPublic: true, ownerAccountId: null }
  assert.deepEqual((await h.settle()).room.chat, [])
  const message = { id: 'new-message', connectionId: 'other', displayName: 'Member', text: 'Merhaba', sentAt: Date.now() }
  h.hub.event('chat', message)
  assert.deepEqual(h.render().room.chat, [message])
  h.dispose()
})

test('like totals and own like status load on join and for later arrivals', async () => {
  const h = harness()
  h.hub.likeStates = [{ connectionId: 'target', likeCount: 4, isLiked: true, revision: 6 }]
  let room = (await h.settle()).room
  assert.equal(room.memberLikeCounts.target, 4)
  assert.deepEqual(room.likedMemberConnectionIds, ['target'])
  h.hub.likeStates = [
    { connectionId: 'target', likeCount: 4, isLiked: true, revision: 6 },
    { connectionId: 'new-target', likeCount: 2, isLiked: false, revision: 2 },
  ]
  h.hub.event('memberJoined', { connectionId: 'new-target' })
  room = (await h.settle()).room
  assert.equal(room.memberLikeCounts['new-target'], 2)
  assert.deepEqual(room.likedMemberConnectionIds, ['target'])
  h.dispose()
})

test('room reuses watched member likes and applies live updates without another request', async () => {
  const h = harness()
  h.hub.snapshot = { members: [
    { connectionId: 'me-1', accountId: 'mine' },
    { connectionId: 'target', accountId: 'other' },
  ] }
  let calls = 0
  setMemberLikesTransport({ token: 'session', load: async () => {
    calls++
    return { likeCount: 4, isLiked: false, revision: 1 }
  } })
  try {
    let room = (await h.settle()).room
    assert.equal(room.memberLikeCounts.target, 4)
    h.hub.event('memberLeft', 'target')
    h.hub.event('memberJoined', { connectionId: 'target-again', accountId: 'other' })
    room = (await h.settle()).room
    assert.equal(room.memberLikeCounts['target-again'], 4)
    assert.equal(calls, 1)
    updateWatchedMemberLikes('other', 'session', 5, 2)
    room = h.render().room
    assert.equal(room.memberLikeCounts['target-again'], 5)
    assert.equal(calls, 1)
    assert.equal(h.hub.invocations.filter(([method]) => method === 'GetMemberLikeStates').length, 0)
  } finally {
    setMemberLikesTransport(null)
    h.dispose()
  }
})

test('private group team games quote and confirm the server price before starting', async () => {
  const h = harness()
  h.hub.activityPrice = 37
  await h.settle()
  await h.render().setActiveGame('batak')
  assert.deepEqual(h.hub.invocations.filter(([method]) => method === 'GetActivityPrice' || method === 'SetActiveGameWithPrice'), [
    ['GetActivityPrice', 'batak'],
    ['SetActiveGameWithPrice', 'batak', 37],
  ])
  assert.match(h.confirmations[0], /37 altın/)
  h.dispose()
})

test('public group team games quote the room price before starting', async () => {
  const h = harness()
  h.hub.snapshot = { isPublic: true, isOneToOne: false, ownerAccountId: 'owner' }
  h.hub.activityPrice = 12
  await h.settle()
  await h.render().setActiveGame('pisti')
  assert.deepEqual(h.hub.invocations.filter(([method]) => method === 'GetActivityPrice' || method === 'SetActiveGameWithPrice'), [
    ['GetActivityPrice', 'pisti'],
    ['SetActiveGameWithPrice', 'pisti', 12],
  ])
  h.dispose()
})

test('Renk Sırası opens directly in a pair room without a price quote', async () => {
  const h = harness()
  try {
    h.hub.snapshot = { isPublic: false, isOneToOne: true, ownerAccountId: 'owner' }
    h.hub.activityPrice = 37
    await h.settle()
    await h.render().setActiveGame('renk-sirasi')
    assert.deepEqual(h.hub.invocations.filter(([method]) => method === 'GetActivityPrice' || method === 'SetActiveGameWithPrice'), [
      ['SetActiveGameWithPrice', 'renk-sirasi', 0],
    ])
    assert.deepEqual(h.confirmations, [])
  } finally {
    h.dispose()
  }
})

test('pair table peer account mappings follow updates and reconnection snapshots', async () => {
  const h = harness()
  await h.settle()
  const game = { roundNumber: 1 }
  const original = [{ accountId: 'opponent', connectionId: 'peer-old' }]
  h.hub.event('okey101TableChanged', game, ['peer-old'], original)
  let room = h.render().room
  assert.deepEqual(room.okey101TablePeers, original)
  assert.deepEqual(room.okey101TablePeerConnectionIds, ['peer-old'])

  const replacement = [{ accountId: 'opponent', connectionId: 'peer-new' }]
  h.hub.snapshot = { okey101Table: game, okey101TablePeerConnectionIds: ['peer-new'], okey101TablePeers: replacement }
  h.hub.state = 'Reconnecting'
  h.hub.reconnecting()
  h.hub.state = 'Connected'
  h.hub.reconnected()
  room = (await h.settle()).room
  assert.deepEqual(room.okey101TablePeers, replacement)
  assert.deepEqual(room.okey101TablePeerConnectionIds, ['peer-new'])

  h.render().dismissOkey101Table()
  room = h.render().room
  assert.deepEqual(room.okey101TablePeers, [])
  assert.deepEqual(room.okey101TablePeerConnectionIds, [])
  h.dispose()
})

test('room retries do not expire after a short background interruption and retain the snapshot while reconnecting', async () => {
  const h = harness()
  await h.settle()
  h.hub.state = 'Reconnecting'
  h.hub.reconnecting()
  const pending = h.render()
  assert.equal(pending.status, 'reconnecting')
  assert.ok(pending.room)
  h.hub.state = 'Connected'
  h.hub.reconnected()
  const restored = await h.settle()
  assert.equal(restored.status, 'online')
  assert.equal(restored.room.you, 'me-2')
  h.dispose()
})

test('initial transport failures retry without leaving the room screen', async () => {
  const h = harness({ failStart: true })
  const pending = await h.settle()
  assert.equal(pending.status, 'reconnecting')
  assert.equal(pending.room, null)
  assert.equal(h.timers.size, 1)
  h.hub.failStart = false
  window.dispatchEvent(new Event('online'))
  const restored = await h.settle()
  assert.equal(restored.status, 'online')
  assert.equal(restored.room.you, 'me-1')
  assert.equal(h.hub.starts, 2)
  assert.equal(h.timers.size, 0)
  h.dispose()
})

test('initial transport retry stops if the session has expired', async () => {
  const h = harness({ failStart: true })
  await h.settle()
  globalThis.authProbe = async () => { throw new ApiError('Session expired', 401) }
  window.dispatchEvent(new Event('online'))
  const result = await h.settle()
  assert.equal(result.status, 'offline')
  assert.equal(result.error, 'Session expired')
  assert.equal(h.hub.starts, 1)
  assert.equal(h.timers.size, 0)
  h.dispose()
})

test('a forbidden SignalR connection is not retried', async () => {
  const h = harness({ failStart: new HttpError('Forbidden', 403) })
  const result = await h.settle()
  assert.equal(result.status, 'offline')
  assert.equal(result.error, 'Forbidden')
  assert.equal(h.timers.size, 0)
  window.dispatchEvent(new Event('online'))
  assert.equal(h.hub.starts, 1)
  h.dispose()
})

test('resuming a disconnected room bypasses suspended timers and retries failed transport starts without losing the room', async () => {
  const h = harness()
  await h.settle()
  h.hub.disconnect()
  assert.equal(h.render().status, 'reconnecting')
  assert.equal(h.timers.size, 1)
  h.hub.failStart = true
  document.visibilityState = 'visible'
  document.dispatchEvent(new Event('visibilitychange'))
  assert.equal((await h.settle()).status, 'reconnecting')
  assert.ok(h.render().room)
  assert.equal(h.timers.size, 1)
  h.hub.failStart = false
  window.dispatchEvent(new Event('online'))
  window.dispatchEvent(new Event('pageshow'))
  assert.equal((await h.settle()).status, 'online')
  assert.equal(h.hub.starts, 3, 'overlapping resume events must not start duplicate connections')
  assert.deepEqual(h.hub.joins, [['ROOM', 'Member', null, false], ['ROOM', 'Member', null, false]])
  assert.equal(h.timers.size, 0)
  for (let i = 0; i < 10; i++) {
    h.hub.disconnect()
    const timer = h.timers.values().next().value
    timer.callback()
    assert.equal((await h.settle()).status, 'online')
  }
  assert.equal(h.hub.starts, 13, 'room recovery continues after repeated exhausted transport retry cycles')
  h.dispose()
})

test('removal, room closure, expiration and replacement never trigger automatic re-entry', async () => {
  for (const event of ['removedFromRoom', 'roomClosed', 'memberExpired', 'roomSessionReplaced', 'roomDeleted']) {
    const h = harness()
    await h.settle()
    h.hub.event(event)
    h.hub.disconnect()
    document.dispatchEvent(new Event('visibilitychange'))
    window.dispatchEvent(new Event('online'))
    await h.settle()
    assert.equal(h.hub.starts, 1, event)
    assert.equal(h.timers.size, 0, event)
    h.dispose()
  }
})

test('a rejected rejoin, session change or unmount cannot resurrect room membership', async () => {
  const rejected = harness()
  await rejected.settle()
  rejected.hub.failJoin = true
  rejected.hub.reconnected()
  const result = await rejected.settle()
  assert.equal(result.status, 'offline')
  assert.equal(result.room, null)
  assert.equal(result.error, 'Room access revoked')
  window.dispatchEvent(new Event('online'))
  assert.equal(rejected.hub.starts, 1)
  rejected.dispose()

  const expired = harness()
  await expired.settle()
  globalThis.authProbe = async () => { throw new ApiError('Session expired', 401) }
  expired.hub.disconnect()
  window.dispatchEvent(new Event('online'))
  assert.equal((await expired.settle()).status, 'offline')
  assert.equal(expired.hub.starts, 1)
  assert.equal(expired.render().error, 'Session expired')
  expired.dispose()

  const changed = harness()
  await changed.settle()
  changed.changeSession()
  changed.hub.disconnect()
  window.dispatchEvent(new Event('online'))
  assert.equal((await changed.settle()).status, 'offline')
  assert.equal(changed.hub.starts, 1)
  changed.dispose()

  const disposed = harness()
  await disposed.settle()
  disposed.hub.disconnect()
  disposed.dispose()
  window.dispatchEvent(new Event('online'))
  document.dispatchEvent(new Event('visibilitychange'))
  assert.equal(disposed.hub.starts, 1)
  assert.equal(disposed.timers.size, 0)
})
