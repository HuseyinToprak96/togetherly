import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import ts from 'typescript'

const source = await readFile(new URL('../src/lib/useScreenShare.ts', import.meta.url), 'utf8')
const react = 'data:text/javascript,export const useState=(...a)=>globalThis.screenHooks.useState(...a),useRef=(...a)=>globalThis.screenHooks.useRef(...a),useEffect=(...a)=>globalThis.screenHooks.useEffect(...a),useCallback=(...a)=>globalThis.screenHooks.useCallback(...a)'
const api = 'data:text/javascript,export const getIceServers=async()=>[]'
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText.replace("from 'react'", `from '${react}'`).replace("from './api'", `from '${api}'`)
const { useScreenShare } = await import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`)
const callHook = useScreenShare
const componentSource = await readFile(new URL('../src/components/ScreenShare.tsx', import.meta.url), 'utf8')
const componentCode = ts.transpileModule(componentSource, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
}).outputText
  .replace('from "react/jsx-runtime"', `from "${import.meta.resolve('react/jsx-runtime')}"`)
  .replace("from 'react'", `from '${import.meta.resolve('react')}'`)
const { ScreenShareControl, ScreenSharePanel } = await import(`data:text/javascript;base64,${Buffer.from(componentCode).toString('base64')}`)

class FakeTrack {
  constructor(kind) { this.kind = kind; this.readyState = 'live'; this.stopped = false }
  stop() { this.stopped = true; this.readyState = 'ended' }
}
class FakeStream {
  constructor(tracks = []) { this.tracks = tracks }
  getTracks() { return this.tracks }
  getVideoTracks() { return this.tracks.filter((track) => track.kind === 'video') }
  getAudioTracks() { return this.tracks.filter((track) => track.kind === 'audio') }
  addTrack(track) { this.tracks.push(track) }
}
class FakePeer {
  static instances = []
  constructor() {
    this.tracks = []
    this.candidates = []
    this.remoteDescription = null
    this.closed = false
    FakePeer.instances.push(this)
  }
  addTrack(track) { this.tracks.push(track) }
  async createOffer() { return { type: 'offer', sdp: 'offer' } }
  async createAnswer() { return { type: 'answer', sdp: 'answer' } }
  async setLocalDescription(description) { this.localDescription = { ...description, toJSON: () => description } }
  async setRemoteDescription(description) { this.remoteDescription = description }
  async addIceCandidate(candidate) { this.candidates.push(candidate) }
  close() { this.closed = true }
}
globalThis.MediaStream = FakeStream
globalThis.RTCPeerConnection = FakePeer

function createHarness(options) {
  const slots = []
  let index = 0
  let effects = []
  const hooks = {
    useState(initial) {
      const current = index++
      if (!(current in slots)) slots[current] = typeof initial === 'function' ? initial() : initial
      return [slots[current], (value) => { slots[current] = typeof value === 'function' ? value(slots[current]) : value }]
    },
    useRef(value) {
      const current = index++
      if (!(current in slots)) slots[current] = { current: value }
      return slots[current]
    },
    useCallback(fn, dependencies) {
      const current = index++
      const previous = slots[current]
      if (!previous || dependencies.some((value, i) => !Object.is(value, previous.dependencies[i])))
        slots[current] = { fn, dependencies }
      return slots[current].fn
    },
    useEffect(effect, dependencies) {
      const current = index++
      const previous = slots[current]
      if (!previous || dependencies.some((value, i) => !Object.is(value, previous.dependencies[i]))) {
        effects.push(() => {
          previous?.cleanup?.()
          slots[current] = { dependencies, cleanup: effect() }
        })
      }
    },
  }
  let current
  const render = (updates = {}) => {
    Object.assign(options, updates)
    globalThis.screenHooks = hooks
    index = 0
    effects = []
    current = callHook(options)
    for (const effect of effects) effect()
    return current
  }
  render()
  return { render, get current() { return current } }
}

async function settle() {
  for (let i = 0; i < 20; i++) await Promise.resolve()
}

test('screen controls show the current presenter and reserve moderation actions for managers', () => {
  const screen = { stream: null, busy: false, error: null, start() {}, stop() {} }
  const share = { connectionId: 'owner', shareId: 'one' }
  const control = (me) => renderToStaticMarkup(createElement(ScreenShareControl, { screen, share, me, connected: true }))
  assert.match(control('owner'), /aria-label="Ekran paylaşımını durdur"/)
  assert.match(control('viewer'), /disabled=""[^>]*aria-label="Odada ekran paylaşılıyor"/)
  const panel = (canModerate) => renderToStaticMarkup(createElement(ScreenSharePanel,
    { screen, share, me: 'viewer', name: 'Kurucu', canModerate }))
  assert.match(panel(true), /Paylaşımı durdur/)
  assert.doesNotMatch(panel(false), /Paylaşımı durdur/)
})

test('screen sharing control is limited to private room managers in room settings', async () => {
  const room = await readFile(new URL('../src/components/Room.tsx', import.meta.url), 'utf8')
  const settings = room.slice(room.indexOf('className="room-settings-actions"'), room.indexOf('className="room-settings-name-form"'))
  assert.match(settings, /privateRoom && canModerate && socialFeatures\?\.\['screen-share'\] && <ScreenShareControl/)
  assert.match(settings, /privateRoom && canModerate && socialFeatures\?\.\['room-lock'\]/)
  assert.match(settings, /<RoomLockIcon locked=\{state\.isLocked\}/)
  assert.equal((room.match(/<RoomLockIcon/g) ?? []).length, 1)
  assert.equal((room.match(/<ScreenShareControl/g) ?? []).length, 1)
  assert.doesNotMatch(room, /screenControl=/)
})

test('screen and audio tracks negotiate independently with a viewer and stop on moderation', async () => {
  FakePeer.instances = []
  const captured = new FakeStream([new FakeTrack('video'), new FakeTrack('audio')])
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: {
    mediaDevices: { getDisplayMedia: async (constraints) => {
      assert.deepEqual(constraints, { video: true, audio: true })
      return captured
    } },
  } })
  const handlers = new Map()
  let active = null
  const members = [{ connectionId: 'owner' }, { connectionId: 'viewer' }]
  let owner
  let viewer
  const renderBoth = () => { owner.render({ share: active }); viewer.render({ share: active }) }
  const options = (me) => ({
    enabled: true, me, share: null, members,
    getShare: () => active,
    onSignal: (handler) => { handlers.set(me, handler); return () => handlers.delete(me) },
    signal: async (target, id, payload) => handlers.get(target)?.(me, id, payload),
    startShare: async () => {
      active = { connectionId: me, shareId: 'share-1' }
      renderBoth()
      return active
    },
    stopShare: async () => { active = null; renderBoth() },
  })
  owner = createHarness(options('owner'))
  viewer = createHarness(options('viewer'))
  await owner.current.start()
  await settle()
  const [presenterPeer, viewerPeer] = FakePeer.instances
  assert.deepEqual(presenterPeer.tracks.map((track) => track.kind), ['video', 'audio'])
  assert.equal(viewerPeer.remoteDescription.type, 'offer')
  assert.equal(presenterPeer.remoteDescription.type, 'answer')
  viewerPeer.ontrack({ track: captured.getVideoTracks()[0], streams: [] })
  viewerPeer.ontrack({ track: captured.getAudioTracks()[0], streams: [] })
  assert.deepEqual(viewer.render().stream.getTracks().map((track) => track.kind), ['video', 'audio'])
  await viewer.current.stop()
  assert.equal(captured.getTracks().every((track) => track.stopped), true)
  assert.equal(presenterPeer.closed, true)
  assert.equal(viewerPeer.closed, true)
  assert.equal(owner.render().stream, null)
  assert.equal(viewer.render().stream, null)
})

test('a late browser capture is released after leaving the room', async () => {
  let finishCapture
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: {
    mediaDevices: { getDisplayMedia: () => new Promise((resolve) => { finishCapture = resolve }) },
  } })
  let starts = 0
  const room = createHarness({
    enabled: true, me: 'owner', share: null, members: [{ connectionId: 'owner' }],
    getShare: () => null, startShare: async () => { starts++; return { connectionId: 'owner', shareId: 'late' } },
    stopShare: async () => {}, signal: async () => {}, onSignal: () => () => {},
  })
  const pending = room.current.start()
  room.render({ enabled: false })
  const captured = new FakeStream([new FakeTrack('video')])
  finishCapture(captured)
  await pending
  assert.equal(captured.getVideoTracks()[0].stopped, true)
  assert.equal(starts, 0)
})

test('disconnecting stops an active share and does not restore its stopped stream on reconnect', async () => {
  const captured = new FakeStream([new FakeTrack('video'), new FakeTrack('audio')])
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: {
    mediaDevices: { getDisplayMedia: async () => captured },
  } })
  let active = null
  const room = createHarness({
    enabled: true, me: 'owner', share: null, members: [{ connectionId: 'owner' }],
    getShare: () => active,
    startShare: async () => { active = { connectionId: 'owner', shareId: 'share-1' }; return active },
    stopShare: async () => {}, signal: async () => {}, onSignal: () => () => {},
  })
  await room.current.start()
  assert.equal(room.render({ share: active }).stream, captured)
  room.render({ enabled: false })
  assert.equal(captured.getTracks().every((track) => track.stopped), true)
  assert.equal(room.render({ enabled: true }).stream, null)
})

test('browser capture errors are shown without reserving the room', async () => {
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: {
    mediaDevices: { getDisplayMedia: async () => { throw new Error('İzin verilmedi') } },
  } })
  let starts = 0
  const room = createHarness({
    enabled: true, me: 'owner', share: null, members: [{ connectionId: 'owner' }],
    getShare: () => null, startShare: async () => { starts++; return { connectionId: 'owner', shareId: 'unused' } },
    stopShare: async () => {}, signal: async () => {}, onSignal: () => () => {},
  })
  await room.current.start()
  assert.equal(room.render().error, 'İzin verilmedi')
  assert.equal(starts, 0)
})

test('a different participant starting while the chooser is open wins without interrupting the viewer', async () => {
  let finishCapture
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: {
    mediaDevices: { getDisplayMedia: () => new Promise((resolve) => { finishCapture = resolve }) },
  } })
  let starts = 0
  let active = null
  const room = createHarness({
    enabled: true, me: 'viewer', share: null, members: [{ connectionId: 'owner' }, { connectionId: 'viewer' }],
    getShare: () => active, startShare: async () => { starts++; return active },
    stopShare: async () => {}, signal: async () => {}, onSignal: () => () => {},
  })
  const pending = room.current.start()
  active = { connectionId: 'owner', shareId: 'existing' }
  room.render({ share: active })
  const captured = new FakeStream([new FakeTrack('video')])
  finishCapture(captured)
  await pending
  assert.equal(starts, 0)
  assert.equal(captured.getVideoTracks()[0].stopped, true)
  assert.match(room.render().error, /zaten bir ekran/)
})

test('ending browser capture releases tracks and clears the room share', async () => {
  const captured = new FakeStream([new FakeTrack('video'), new FakeTrack('audio')])
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: {
    mediaDevices: { getDisplayMedia: async () => captured },
  } })
  let active = null
  let stops = 0
  const room = createHarness({
    enabled: true, me: 'owner', share: null, members: [{ connectionId: 'owner' }],
    getShare: () => active,
    startShare: async () => { active = { connectionId: 'owner', shareId: 'one' }; return active },
    stopShare: async () => { stops++; active = null },
    signal: async () => {}, onSignal: () => () => {},
  })
  await room.current.start()
  room.render({ share: active })
  captured.getVideoTracks()[0].onended()
  await settle()
  assert.equal(stops, 1)
  assert.equal(captured.getTracks().every((track) => track.stopped), true)
  assert.equal(room.render({ share: null }).stream, null)
})

test('ICE candidates received before the offer are applied after its description', async () => {
  FakePeer.instances = []
  let handler
  const active = { connectionId: 'owner', shareId: 'share-1' }
  const room = createHarness({
    enabled: true, me: 'viewer', share: active,
    members: [{ connectionId: 'owner' }, { connectionId: 'viewer' }],
    getShare: () => active, startShare: async () => active, stopShare: async () => {},
    signal: async () => {}, onSignal: (callback) => { handler = callback; return () => {} },
  })
  handler('owner', 'share-1', { candidate: { candidate: 'early' } })
  handler('owner', 'share-1', { description: { type: 'offer', sdp: 'offer' } })
  await settle()
  assert.deepEqual(FakePeer.instances[0].candidates, [{ candidate: 'early' }])
  assert.equal(room.render().error, null)
})
