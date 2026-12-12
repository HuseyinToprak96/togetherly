import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'

const source = await readFile(new URL('../src/lib/useCall.ts', import.meta.url), 'utf8')
const react = 'data:text/javascript,export const useState=(...a)=>globalThis.hooks.useState(...a),useRef=(...a)=>globalThis.hooks.useRef(...a),useEffect=(...a)=>globalThis.hooks.useEffect(...a),useCallback=(...a)=>globalThis.hooks.useCallback(...a)'
const api = 'data:text/javascript,export const getIceServers=async()=>[]'
const camera = 'data:text/javascript,export class CameraPreview { close(){} }'
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText
  .replace("from 'react'", `from '${react}'`)
  .replace("from './api'", `from '${api}'`)
  .replace("from './cameraPreview'", `from '${camera}'`)
const { useCall } = await import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`)
const callHook = useCall

class FakeStream {
  constructor(tracks = []) { this.tracks = [...tracks] }
  getTracks() { return [...this.tracks] }
  getAudioTracks() { return this.tracks.filter((track) => track.kind === 'audio') }
  addTrack(track) { this.tracks.push(track) }
  removeTrack(track) { this.tracks = this.tracks.filter((item) => item !== track) }
}
globalThis.MediaStream = FakeStream

function harness(initial = {}) {
  const slots = []
  let index = 0
  let effects = []
  const requests = []
  const mediaUpdates = []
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
    useEffect(effect, dependencies) {
      const current = index++
      const previous = slots[current]
      if (!dependencies || !previous || dependencies.some((value, i) => !Object.is(value, previous.dependencies[i]))) {
        effects.push(() => {
          previous?.cleanup?.()
          slots[current] = { dependencies, cleanup: effect() }
        })
      }
    },
  }
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: {
    mediaDevices: { getUserMedia: async (constraints) => {
      const track = { id: `mic-${requests.length}`, kind: 'audio', stopped: false, stop() { this.stopped = true } }
      requests.push({ constraints, track })
      return new FakeStream([track])
    } },
  } })
  const options = {
    me: 'me', members: [], signal() {}, onSignal: () => () => {},
    setMedia: async (mic, cam) => { mediaUpdates.push({ mic, cam }) },
    allowCamera: false, allowMicrophone: true, voicePosition: true, microphoneMuted: false,
    ...initial,
  }
  let call
  const render = (changes = {}) => {
    Object.assign(options, changes)
    index = 0
    effects = []
    call = callHook(options)
    for (const effect of effects) effect()
    return call
  }
  const settle = async () => {
    for (let i = 0; i < 8; i++) await Promise.resolve()
    return render()
  }
  render()
  return { render, settle, requests, mediaUpdates, get call() { return call } }
}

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
  assert.equal(room.requests.length, 1)
})
