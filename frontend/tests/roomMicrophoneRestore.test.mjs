import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test, { afterEach } from 'node:test'
import ts from 'typescript'

const source = await readFile(new URL('../src/lib/useCall.ts', import.meta.url), 'utf8')
const react = 'data:text/javascript,export const useState=(...a)=>globalThis.hooks.useState(...a),useRef=(...a)=>globalThis.hooks.useRef(...a),useEffect=(...a)=>globalThis.hooks.useEffect(...a),useCallback=(...a)=>globalThis.hooks.useCallback(...a),useMemo=(...a)=>globalThis.hooks.useMemo(...a)'
const capacitor = 'data:text/javascript,export const Capacitor={getPlatform:()=>globalThis.capacitorPlatform??globalThis.defaultCapacitorPlatform};export const registerPlugin=()=>({setActive:options=>globalThis.nativeBackgroundMicrophone.setActive(options)})'
const api = 'data:text/javascript,export const getIceServers=async()=>[]'
const camera = 'data:text/javascript,export class CameraPreview { close(){} }'
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText
  .replace("from 'react'", `from '${react}'`)
  .replace("from '@capacitor/core'", `from '${capacitor}'`)
  .replace("from './api'", `from '${api}'`)
  .replace("from './cameraPreview'", `from '${camera}'`)
const { useCall, microphoneAudioConstraints } = await import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`)
const callHook = useCall

class FakeStream {
  constructor(tracks = []) { this.tracks = [...tracks] }
  getTracks() { return [...this.tracks] }
  getAudioTracks() { return this.tracks.filter((track) => track.kind === 'audio') }
  addTrack(track) { this.tracks.push(track) }
  removeTrack(track) { this.tracks = this.tracks.filter((item) => item !== track) }
}
globalThis.MediaStream = FakeStream

class FakePeer {
  signalingState = 'stable'
  connectionState = 'connected'
  closed = false
  senders = []
  transceivers = []
  remoteDescription = null
  candidates = []
  restartIceCalls = 0
  rollbacks = 0
  addTrack(track) {
    const transceiver = this.transceivers.find((item) =>
      item.sender.track === null && item.receiver.track.kind === track.kind && item.direction === 'recvonly')
    const sender = transceiver?.sender ?? this.createSender(track)
    if (transceiver) {
      sender.track = track
      transceiver.direction = 'sendrecv'
    }
    this.senders.push(sender)
    return sender
  }
  createSender(track) {
    const sender = { track, parameters: null }
    sender.getParameters = function () { return this.parameters ?? { encodings: [] } }
    sender.setParameters = async function (parameters) { this.parameters = parameters }
    return sender
  }
  addTransceiver(kind, { direction }) {
    const transceiver = { sender: this.createSender(null), receiver: { track: { kind } }, direction }
    this.transceivers.push(transceiver)
    return transceiver
  }
  async setRemoteDescription(description) { this.remoteDescription = description }
  async setLocalDescription(descriptionOverride) {
    if (descriptionOverride?.type === 'rollback') {
      this.rollbacks++
      this.signalingState = 'stable'
      this.localDescription = { type: 'rollback', sdp: '', toJSON: () => ({ type: 'rollback', sdp: '' }) }
      return
    }
    const description = { type: this.remoteDescription?.type === 'offer' ? 'answer' : 'offer', sdp: 'test' }
    this.localDescription = { ...description, toJSON: () => description }
  }
  async addIceCandidate(candidate) { this.candidates.push(candidate) }
  setConfiguration() {}
  getTransceivers() { return this.transceivers }
  restartIce() { this.restartIceCalls++ }
  async getStats() { return new Map() }
  removeTrack(sender) {
    const transceiver = this.transceivers.find((item) => item.sender === sender)
    if (transceiver) {
      sender.track = null
      if (transceiver.direction === 'sendrecv') transceiver.direction = 'recvonly'
    }
    this.senders = this.senders.filter((item) => item !== sender)
  }
  close() { this.closed = true; this.signalingState = 'closed' }
}
globalThis.RTCRtpSender = class { static getCapabilities() { return null } }
globalThis.RTCPeerConnection = FakePeer

function harness(initial = {}) {
  const slots = []
  let index = 0
  let effects = []
  let cleanups = []
  const requests = []
  const constraintUpdates = []
  const mediaUpdates = []
  const peerConnections = []
  const signals = []
  let signalHandler
  globalThis.RTCPeerConnection = class extends FakePeer {
    constructor() { super(); peerConnections.push(this) }
  }
  globalThis.hooks = {
    useState(initialValue) {
      const current = index++
      if (!(current in slots)) slots[current] = typeof initialValue === 'function' ? initialValue() : initialValue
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
    useMemo(fn, dependencies) {
      const current = index++
      const previous = slots[current]
      if (!previous || dependencies.some((value, i) => !Object.is(value, previous.dependencies[i])))
        slots[current] = { value: fn(), dependencies }
      return slots[current].value
    },
    useEffect(effect, dependencies) {
      const current = index++
      const previous = slots[current]
      if (!dependencies || !previous || dependencies.some((value, i) => !Object.is(value, previous.dependencies[i]))) {
        if (previous?.cleanup) cleanups.push(previous.cleanup)
        effects.push(() => {
          slots[current] = { dependencies, cleanup: effect() }
        })
      }
    },
  }
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: {
    mediaDevices: { getUserMedia: async (constraints) => {
      const track = Object.assign(new EventTarget(), { id: `mic-${requests.length}`, kind: 'audio', readyState: 'live', stopped: false,
        stop() { this.stopped = true; this.readyState = 'ended' },
        applyConstraints: async (constraints) => { constraintUpdates.push(constraints) } })
      requests.push({ constraints, track })
      return new FakeStream([track])
    } },
  } })
  const options = {
    me: 'me', members: [], signal: async (to, payload) => { signals.push({ to, payload }) },
    onSignal: (handler) => { signalHandler = handler; return () => { signalHandler = undefined } },
    setMedia: async (mic, cam) => { mediaUpdates.push({ mic, cam }) },
    allowCamera: false, allowMicrophone: true, voicePosition: true, microphoneMuted: false,
    signalingReady: true,
    ...initial,
  }
  let call
  const render = (changes = {}) => {
    Object.assign(options, changes)
    index = 0
    effects = []
    cleanups = []
    call = callHook(options)
    for (const cleanup of cleanups) cleanup()
    for (const effect of effects) effect()
    return call
  }
  const settle = async () => {
    for (let i = 0; i < 24; i++) await Promise.resolve()
    return render()
  }
  render()
  return {
    render, settle, requests, constraintUpdates, mediaUpdates, peerConnections, signals,
    peerRecord: (id) => slots.map((slot) => slot?.current).find((value) => value instanceof Map && value.get(id)?.pc)?.get(id),
    emitSignal: (from, payload) => signalHandler?.(from, payload),
    get call() { return call },
  }
}

afterEach(() => {
  delete globalThis.window
  delete globalThis.document
  delete globalThis.capacitorPlatform
  delete globalThis.nativeBackgroundMicrophone
  globalThis.defaultCapacitorPlatform = 'web'
})

globalThis.defaultCapacitorPlatform = 'web'

test('karaoke singer microphone keeps echo cancellation but avoids suppressing backing music', () => {
  assert.deepEqual(microphoneAudioConstraints(true), {
    echoCancellation: { ideal: true },
    noiseSuppression: { ideal: false },
    autoGainControl: { ideal: false },
    channelCount: { ideal: 1 },
    sampleRate: { ideal: 48000 },
  })

  test('a listener establishes an audio receive channel before enabling the microphone', () => {
    const room = harness({
      members: [{ connectionId: 'speaker', accountId: 'speaker-account', mic: true }],
      allowMicrophone: false,
    })
    assert.equal(room.peerConnections.length, 1)
    assert.deepEqual(room.peerConnections[0].transceivers.map(({ receiver, direction }) =>
      ({ kind: receiver.track.kind, direction })), [{ kind: 'audio', direction: 'recvonly' }])
  })
  assert.deepEqual(microphoneAudioConstraints(false), {
    echoCancellation: { ideal: true },
    noiseSuppression: { ideal: true },
    autoGainControl: { ideal: true },
    channelCount: { ideal: 1 },
    sampleRate: { ideal: 48000 },
  })
})

test('reported or locally muted audio tracks stay silent until unmuted', () => {
  const members = [{ connectionId: 'speaker', accountId: 'account', mic: true }]
  const room = harness({ members })
  const track = { kind: 'audio', readyState: 'live', enabled: true }
  const stream = new FakeStream([track])
  room.peerConnections[0].ontrack({ track, streams: [stream] })
  assert.equal(track.enabled, true)
  room.render({ mutedIncomingPeerIds: ['speaker'] })
  assert.equal(track.enabled, false)
  const newTrack = { kind: 'audio', readyState: 'live', enabled: true }
  room.peerConnections[0].ontrack({ track: newTrack, streams: [new FakeStream([newTrack])] })
  assert.equal(newTrack.enabled, false)
  room.render({ mutedIncomingPeerIds: [] })
  assert.equal(newTrack.enabled, true)
  room.render({ members: [{ ...members[0], isMuted: true }] })
  assert.equal(newTrack.enabled, false)
})

test('karaoke singer audio profile also updates an already-open microphone', async () => {
  installPage()
  const room = harness()
  await room.call.toggleMic()
  room.render({ karaokeSinger: true })
  assert.deepEqual(room.constraintUpdates.at(-1), microphoneAudioConstraints(true))
})

function installPage() {
  globalThis.window = new EventTarget()
  window.setTimeout = globalThis.setTimeout
  window.clearTimeout = globalThis.clearTimeout
  globalThis.document = Object.assign(new EventTarget(), { visibilityState: 'visible' })
  return (visibility) => {
    document.visibilityState = visibility
    document.dispatchEvent(new Event('visibilitychange'))
  }
}

test('backgrounding retains live capture; a system-ended microphone is reacquired only after visibility and signaling return', async () => {
  const visibility = installPage()
  const room = harness()
  await room.call.toggleMic()
  room.render()
  const original = room.requests[0].track
  visibility('hidden')
  assert.equal(original.stopped, false)
  assert.equal(room.call.mic, true)
  original.readyState = 'ended'
  original.dispatchEvent(new Event('ended'))
  assert.equal(room.requests.length, 1)
  room.render({ signalingReady: false })
  visibility('visible')
  assert.equal(room.requests.length, 1)
  room.render({ signalingReady: true })
  assert.equal((await room.settle()).mic, true)
  assert.equal(room.requests.length, 2)
  assert.equal(room.requests[1].track.readyState, 'live')
  room.requests[1].track.readyState = 'ended'
  room.requests[1].track.dispatchEvent(new Event('ended'))
  assert.equal((await room.settle()).mic, true)
  assert.equal(room.requests.length, 3, 'a delayed system termination after visibility also recovers once')
})

test('a briefly muted microphone is preserved, but a persistently muted track is reacquired', async () => {
  installPage()
  const timers = new Map()
  let nextTimer = 0
  window.setTimeout = (callback) => { timers.set(++nextTimer, callback); return nextTimer }
  window.clearTimeout = (id) => timers.delete(id)
  const room = harness()
  await room.call.toggleMic()
  room.render()
  const original = room.requests[0].track
  original.muted = true
  original.dispatchEvent(new Event('mute'))
  assert.equal(room.requests.length, 1)
  original.muted = false
  original.dispatchEvent(new Event('unmute'))
  assert.equal(timers.size, 0)
  original.muted = true
  original.dispatchEvent(new Event('mute'))
  const timer = [...timers.values()][0]
  timers.clear()
  timer()
  assert.equal((await room.settle()).mic, true)
  assert.equal(room.requests.length, 2)
  assert.equal(original.stopped, true)
  assert.equal(room.requests[1].track.readyState, 'live')
})

test('native Android keeps the foreground microphone service active until the user mutes', async () => {
  const activeChanges = []
  globalThis.capacitorPlatform = 'android'
  globalThis.nativeBackgroundMicrophone = { setActive: async ({ active }) => activeChanges.push(active) }
  const visibility = installPage()
  const room = harness()
  await room.call.toggleMic()
  room.render()
  assert.deepEqual(activeChanges, [true])
  visibility('hidden')
  assert.deepEqual(activeChanges, [true])
  await room.call.toggleMic()
  assert.deepEqual(activeChanges, [true, false])
})

test('Android refreshes a still-live microphone after returning and waiting for signaling', async () => {
  const activeChanges = []
  globalThis.capacitorPlatform = 'android'
  globalThis.nativeBackgroundMicrophone = { setActive: async ({ active }) => activeChanges.push(active) }
  const visibility = installPage()
  const room = harness({ members: [{ connectionId: 'other' }] })
  await room.call.toggleMic()
  room.render()
  const original = room.requests[0].track
  visibility('hidden')
  room.render({ signalingReady: false })
  assert.equal(original.stopped, false)
  visibility('visible')
  assert.equal(room.requests.length, 1)
  room.render({ signalingReady: true })
  assert.equal((await room.settle()).mic, true)
  assert.equal(original.stopped, true)
  assert.equal(room.requests.length, 2)
  assert.equal(room.peerConnections.at(-1).senders[0].track, room.requests[1].track)
  assert.deepEqual(activeChanges, [true, true])
  window.dispatchEvent(new Event('focus'))
  await room.settle()
  assert.equal(room.requests.length, 2)
})

test('iOS refreshes a still-live microphone on return without restarting it in the background', async () => {
  globalThis.capacitorPlatform = 'ios'
  const visibility = installPage()
  const room = harness({ members: [{ connectionId: 'other' }] })
  await room.call.toggleMic()
  room.render()
  const original = room.requests[0].track
  visibility('hidden')
  assert.equal(original.stopped, false)
  assert.equal(room.requests.length, 1)
  visibility('visible')
  assert.equal((await room.settle()).mic, true)
  assert.equal(original.stopped, true)
  assert.equal(room.requests.length, 2)
  assert.equal(room.peerConnections.at(-1).senders[0].track, room.requests[1].track)
})

for (const platform of ['android', 'ios']) test(`${platform} background recovery respects manual and moderator mute`, async () => {
  globalThis.capacitorPlatform = platform
  globalThis.nativeBackgroundMicrophone = { setActive: async () => {} }
  const visibility = installPage()
  const room = harness()
  await room.call.toggleMic()
  room.render()
  visibility('hidden')
  await room.call.toggleMic()
  room.render()
  visibility('visible')
  assert.equal((await room.settle()).mic, false)
  assert.equal(room.requests.length, 1)

  await room.call.toggleMic()
  room.render()
  visibility('hidden')
  room.render({ microphoneMuted: true, allowMicrophone: false })
  visibility('visible')
  assert.equal((await room.settle()).mic, false)
  assert.equal(room.requests.length, 2)
})

test('a failed iOS microphone refresh reports the error and does not claim capture is active', async () => {
  globalThis.capacitorPlatform = 'ios'
  const visibility = installPage()
  const room = harness()
  await room.call.toggleMic()
  room.render()
  visibility('hidden')
  navigator.mediaDevices.getUserMedia = async () => { throw new Error('Microphone unavailable') }
  visibility('visible')
  const call = await room.settle()
  assert.equal(call.mic, false)
  assert.equal(call.error, 'Microphone unavailable')
  assert.equal(room.requests[0].track.stopped, true)
  assert.deepEqual(room.mediaUpdates.map((update) => update.mic), [true, false])
})

test('a live browser microphone is not restarted solely because the tab was hidden', async () => {
  const visibility = installPage()
  const room = harness()
  await room.call.toggleMic()
  room.render()
  visibility('hidden')
  visibility('visible')
  assert.equal((await room.settle()).mic, true)
  assert.equal(room.requests.length, 1)
  assert.equal(room.requests[0].track.stopped, false)
})

test('returning to the page never overrides a manually disabled microphone or a moderation restriction', async () => {
  const visibility = installPage()
  const room = harness()
  await room.call.toggleMic()
  room.render()
  await room.call.toggleMic()
  room.render()
  visibility('hidden')
  visibility('visible')
  assert.equal((await room.settle()).mic, false)
  assert.equal(room.requests.length, 1)

  await room.call.toggleMic()
  room.render()
  visibility('hidden')
  room.requests[1].track.readyState = 'ended'
  room.render({ microphoneMuted: true, allowMicrophone: false })
  visibility('visible')
  assert.equal((await room.settle()).mic, false)
  assert.equal(room.requests.length, 2)
})

test('device failures during background microphone restoration remain visible instead of reporting active capture', async () => {
  const visibility = installPage()
  const room = harness()
  await room.call.toggleMic()
  room.render()
  visibility('hidden')
  room.requests[0].track.readyState = 'ended'
  navigator.mediaDevices.getUserMedia = async () => { throw new Error('Microphone unavailable') }
  visibility('visible')
  const call = await room.settle()
  assert.equal(call.mic, false)
  assert.equal(call.error, 'Microphone unavailable')
})

test('a microphone active before listening resumes only after returning to voice', async () => {
  const room = harness()
  await room.call.toggleMic()
  room.render()
  room.render({ voicePosition: false, allowMicrophone: false })
  assert.equal(room.requests[0].track.stopped, true)
  assert.equal((await room.settle()).mic, false)
  room.render({ voicePosition: true, allowMicrophone: true })
  assert.equal((await room.settle()).mic, true)
  assert.equal(room.requests.length, 2)
  assert.deepEqual(room.mediaUpdates.map((update) => update.mic), [true, false, true])
})

test('a microphone that was off, or was muted by a moderator, stays off', async () => {
  const off = harness()
  off.render({ voicePosition: false, allowMicrophone: false })
  off.render({ voicePosition: true, allowMicrophone: true })
  assert.equal((await off.settle()).mic, false)
  assert.equal(off.requests.length, 0)

  const muted = harness()
  await muted.call.toggleMic()
  muted.render()
  muted.render({ voicePosition: false, allowMicrophone: false })
  muted.render({ microphoneMuted: true })
  muted.render({ microphoneMuted: false })
  muted.render({ voicePosition: true, allowMicrophone: true })
  assert.equal((await muted.settle()).mic, false)
  assert.equal(muted.requests.length, 1)
})

test('stopping all media cancels a pending microphone restoration', async () => {
  let finishStop
  const room = harness({ setMedia: (mic) => mic ? Promise.resolve() : new Promise((resolve) => { finishStop = resolve }) })
  await room.call.toggleMic()
  room.render()
  room.render({ voicePosition: false, allowMicrophone: false })
  room.render({ voicePosition: true, allowMicrophone: true })
  room.call.stopAllMedia()
  finishStop()
  assert.equal((await room.settle()).mic, false)
  assert.equal(room.requests.length, 1)
})

test('a mute cancels a pending device request even if it is lifted before the device responds', async () => {
  const room = harness()
  await room.call.toggleMic()
  room.render()
  room.render({ voicePosition: false, allowMicrophone: false })
  await room.settle()
  let finishRequest
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: {
    mediaDevices: { getUserMedia: () => new Promise((resolve) => { finishRequest = resolve }) },
  } })
  room.render({ voicePosition: true, allowMicrophone: true })
  for (let i = 0; i < 4; i++) await Promise.resolve()
  assert.equal(typeof finishRequest, 'function')
  room.render({ microphoneMuted: true, allowMicrophone: false })
  room.render({ microphoneMuted: false, allowMicrophone: true })
  const track = { id: 'late', kind: 'audio', stopped: false, stop() { this.stopped = true } }
  finishRequest(new FakeStream([track]))
  assert.equal((await room.settle()).mic, false)
  assert.equal(track.stopped, true)
})

test('an expiration notification before the seat update preserves the previous microphone state', async () => {
  const room = harness()
  await room.call.toggleMic()
  room.render()
  room.call.stopMicrophone()
  room.render({ voicePosition: false, allowMicrophone: false })
  room.render({ voicePosition: true, allowMicrophone: true })
  assert.equal((await room.settle()).mic, true)
})

test('a failed microphone shutdown is shown instead of silently resuming', async () => {
  const room = harness({ setMedia: async (mic) => { if (!mic) throw new Error('Bağlantı hatası') } })
  await room.call.toggleMic()
  room.render()
  room.render({ voicePosition: false, allowMicrophone: false })
  await room.settle()
  room.render({ voicePosition: true, allowMicrophone: true })
  const call = await room.settle()
  assert.equal(call.mic, false)
  assert.equal(call.error, 'Bağlantı hatası')
})

test('a short signaling interruption retains the same microphone and republishes it to fresh peers on rejoin', async () => {
  const room = harness({ members: [{ connectionId: 'other' }] })
  await room.call.toggleMic()
  room.render()
  const track = room.requests[0].track
  const oldPeer = room.peerConnections[0]
  room.render({ signalingReady: false })
  room.call.stopCamera()
  assert.equal(track.stopped, false)
  assert.equal(room.render().mic, true)
  room.render({ me: 'rejoined', signalingReady: true, members: [{ connectionId: 'other' }] })
  assert.equal((await room.settle()).mic, true)
  assert.equal(room.requests.length, 1)
  assert.equal(track.stopped, false)
  assert.equal(oldPeer.closed, true)
  const newPeer = room.peerConnections.at(-1)
  assert.notEqual(newPeer, oldPeer)
  assert.equal(newPeer.closed, false)
  assert.equal(newPeer.senders[0].track, track)
  assert.deepEqual(room.mediaUpdates.map((update) => update.mic), [true, true])
})

test('rejoining never reopens a manually disabled microphone or bypasses a new moderation mute', async () => {
  const off = harness()
  await off.call.toggleMic()
  off.render({ signalingReady: false })
  await off.call.toggleMic()
  off.render({ signalingReady: true, me: 'rejoined' })
  assert.equal((await off.settle()).mic, false)
  assert.equal(off.requests.length, 1)
  assert.deepEqual(off.mediaUpdates.map((update) => update.mic), [true, false])

  const muted = harness()
  await muted.call.toggleMic()
  muted.render({ signalingReady: false })
  muted.render({ signalingReady: true, me: 'rejoined', microphoneMuted: true, allowMicrophone: false })
  assert.equal((await muted.settle()).mic, false)
  assert.equal(muted.requests[0].track.stopped, true)
  assert.deepEqual(muted.mediaUpdates.map((update) => update.mic), [true, false])
})

test('a rejected media registration after rejoining stops capture and displays the failure', async () => {
  let calls = 0
  const room = harness({ setMedia: async () => { if (++calls > 1) throw new Error('Mikrofon yetkisi kaldırıldı.') } })
  await room.call.toggleMic()
  room.render({ signalingReady: false })
  room.render({ signalingReady: true, me: 'rejoined' })
  const call = await room.settle()
  assert.equal(call.mic, false)
  assert.equal(room.requests[0].track.stopped, true)
  assert.equal(call.error, 'Mikrofon yetkisi kaldırıldı.')
})

test('a late registration failure from an older connection cannot stop the currently restored microphone', async () => {
  let calls = 0
  let rejectOld
  const room = harness({ setMedia: () => {
    calls++
    return calls === 2 ? new Promise((_, reject) => { rejectOld = reject }) : Promise.resolve()
  } })
  await room.call.toggleMic()
  room.render({ signalingReady: false })
  room.render({ signalingReady: true, me: 'rejoined' })
  room.render({ signalingReady: false })
  room.render({ signalingReady: true, me: 'rejoined-again' })
  rejectOld(new Error('Eski bağlantı kapandı.'))
  const call = await room.settle()
  assert.equal(call.mic, true)
  assert.equal(room.requests[0].track.stopped, false)
  assert.equal(call.error, null)
  assert.equal(room.requests.length, 1)
  assert.equal(room.requests.length, 1)
})

test('a late registration failure cannot stop a microphone the user has since reopened', async () => {
  let calls = 0
  let rejectOld
  const room = harness({ setMedia: () => {
    calls++
    return calls === 2 ? new Promise((_, reject) => { rejectOld = reject }) : Promise.resolve()
  } })
  await room.call.toggleMic()
  room.render({ signalingReady: false })
  room.render({ signalingReady: true, me: 'rejoined' })
  await room.call.toggleMic()
  await room.call.toggleMic()
  rejectOld(new Error('Eski mikrofon kaydı reddedildi.'))
  const call = await room.settle()
  assert.equal(call.mic, true)
  assert.equal(room.requests[0].track.stopped, true)
  assert.equal(room.requests[1].track.stopped, false)
  assert.equal(call.error, null)
})

test('degraded audio statistics lower the bitrate before restarting ICE', async () => {
  installPage()
  const timers = []
  window.setInterval = (callback) => { timers.push(callback); return timers.length }
  const cleared = []
  window.clearInterval = (id) => { cleared.push(id) }
  const room = harness({ members: [{ connectionId: 'other' }] })
  await room.call.toggleMic()
  room.render()
  const peer = room.peerConnections[0]
  const videoSender = peer.addTrack({ id: 'camera', kind: 'video' })
  room.peerRecord('other').senders.set('camera', videoSender)
  let packetsLost = 10
  peer.getStats = async () => new Map([
    ['inbound', { type: 'inbound-rtp', kind: 'audio', packetsLost, packetsReceived: 100 }],
  ])

  timers[0]()
  for (let i = 0; i < 8; i++) await Promise.resolve()
  packetsLost = 18
  timers[0]()
  for (let i = 0; i < 8; i++) await Promise.resolve()
  packetsLost = 26
  timers[0]()
  for (let i = 0; i < 8; i++) await Promise.resolve()
  assert.equal(peer.senders[0].parameters?.encodings?.[0]?.maxBitrate, 64_000)
  assert.equal(videoSender.parameters, null, 'audio recovery does not change the video sender')

  packetsLost = 34
  const realDateNow = Date.now
  Date.now = () => realDateNow() + 16_000
  try {
    timers[0]()
    for (let i = 0; i < 8; i++) await Promise.resolve()
    assert.equal(peer.restartIceCalls, 1)
  } finally {
    Date.now = realDateNow
  }
  peer.connectionState = 'failed'
  peer.onconnectionstatechange()
  assert.ok(cleared.includes(1), 'closing a failed peer stops its statistics timer')
  assert.equal(room.peerConnections.length, 2)
})

test('a listener can recover a degraded audio connection without sending a microphone track', async () => {
  installPage()
  const timers = []
  window.setInterval = (callback) => { timers.push(callback); return timers.length }
  window.clearInterval = () => {}
  const room = harness({ members: [{ connectionId: 'other' }] })
  room.emitSignal('other', { candidate: { candidate: 'incoming' } })
  const peer = room.peerConnections[0]
  let packetsLost = 10
  peer.getStats = async () => new Map([
    ['inbound', { type: 'inbound-rtp', kind: 'audio', packetsLost, packetsReceived: 100 }],
  ])
  for (const value of [10, 18, 26]) {
    packetsLost = value
    timers[0]()
    for (let i = 0; i < 8; i++) await Promise.resolve()
  }
  const realDateNow = Date.now
  Date.now = () => realDateNow() + 16_000
  try {
    packetsLost = 34
    timers[0]()
    for (let i = 0; i < 8; i++) await Promise.resolve()
    assert.equal(peer.restartIceCalls, 1)
    assert.equal(room.requests.length, 0)
  } finally { Date.now = realDateNow }
})

test('a simultaneous WebRTC offer rolls back the polite local offer before answering', async () => {
  const room = harness()
  await room.call.toggleMic()
  room.render()
  room.emitSignal('other', { candidate: { candidate: 'pending-collision-candidate' } })
  const peer = room.peerConnections[0]
  peer.signalingState = 'have-local-offer'
  const peerRecord = room.peerRecord('other')
  peerRecord.makingOffer = true

  room.emitSignal('other', { description: { type: 'offer', sdp: 'collision-offer' } })
  await room.settle()

  assert.equal(peer.rollbacks, 1)
  assert.equal(peer.localDescription?.type, 'answer')
  assert.equal(peer.remoteDescription?.type, 'offer')
  assert.deepEqual(peer.candidates, [{ candidate: 'pending-collision-candidate' }])
  assert.deepEqual(room.signals.map(({ payload }) => payload.description?.type), ['answer'])
})

test('a stale queued ICE candidate does not discard later candidates or the answer', async () => {
  const room = harness()
  room.emitSignal('other', { candidate: { candidate: 'stale' } })
  room.emitSignal('other', { candidate: { candidate: 'valid' } })
  room.emitSignal('other', { description: { type: 'offer', sdp: 'offer' } })
  const peer = room.peerConnections[0]
  const warn = console.warn
  console.warn = () => {}
  peer.addIceCandidate = async (candidate) => {
    if (candidate.candidate === 'stale') throw new Error('Candidate belongs to an old ICE generation')
    peer.candidates.push(candidate)
  }

  try {
    await room.settle()
  } finally {
    console.warn = warn
  }

  assert.deepEqual(peer.candidates, [{ candidate: 'valid' }])
  assert.equal(peer.localDescription?.type, 'answer')
  assert.deepEqual(room.signals.map(({ payload }) => payload.description?.type), ['answer'])
})

test('failed outbound offer signaling is surfaced instead of silently dropped', async () => {
  const room = harness({
    members: [{ connectionId: 'other' }],
    signal: async () => { throw new Error('Signaling unavailable') },
  })
  await room.call.toggleMic()
  room.render()
  const warn = console.warn
  console.warn = () => {}
  let call
  try {
    room.peerConnections[0].onnegotiationneeded()
    call = await room.settle()
  } finally {
    console.warn = warn
  }
  assert.equal(call.error, 'Signaling unavailable')
})
