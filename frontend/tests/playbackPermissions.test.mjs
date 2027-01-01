import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'

const react = 'data:text/javascript,export const useState=(...a)=>globalThis.playerHooks.useState(...a),useRef=(...a)=>globalThis.playerHooks.useRef(...a),useEffect=(...a)=>globalThis.playerHooks.useEffect(...a),useMemo=(...a)=>globalThis.playerHooks.useMemo(...a)'
const media = 'data:text/javascript,export const detectMedia=url=>({kind:"youtube",id:url,url})'
const players = 'data:text/javascript,export const createAdapter=(...a)=>globalThis.playerFactory(...a)'
const extension = 'data:text/javascript,export const useExtensionAvailable=()=>false'
const volumeSource = await readFile(new URL('../src/lib/karaokeVolume.ts', import.meta.url), 'utf8')
const volumeCompiled = ts.transpileModule(volumeSource, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText
const volume = `data:text/javascript;base64,${Buffer.from(volumeCompiled).toString('base64')}`
const source = await readFile(new URL('../src/components/Player.tsx', import.meta.url), 'utf8')
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
}).outputText
  .replace('from "react/jsx-runtime"', `from "${import.meta.resolve('react/jsx-runtime')}"`)
  .replace("from 'react'", `from '${react}'`)
  .replace("from '../lib/media'", `from '${media}'`)
  .replace("from './TransientError'", "from 'data:text/javascript,export function TransientError(props){return props.children}'")
  .replace("from '../lib/players'", `from '${players}'`)
  .replace("from '../lib/karaokeVolume'", `from '${volume}'`)
  .replace("from '../lib/useExtension'", `from '${extension}'`)
const { Player } = await import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`)

test('music room admin permission controls both the player and minimized controls', async () => {
  const room = await readFile(new URL('../src/components/Room.tsx', import.meta.url), 'utf8')
  assert.match(room, /const canControlPlayback = Boolean\(state && \(state\.listenerOnly\s*\? adminAccess\?\.isAdmin/)
  assert.match(room, /canToggle: canControlPlayback/)
  assert.match(room, /canPause=\{canControlPlayback\}/)
  assert.match(room, /passiveYouTube=\{state\.isPublic && !state\.listenerOnly && !canControlPlayback\}/)
})

function harness(t, initial = {}) {
  let now = 100000
  t.mock.method(Date, 'now', () => now)
  const slots = []
  let index = 0
  let effects = []
  let heartbeat
  const previousWindow = globalThis.window
  const previousDocument = globalThis.document
  const document = Object.assign(new EventTarget(), { visibilityState: 'visible' })
  globalThis.document = document
  globalThis.window = { setInterval(fn) { heartbeat = fn; return 1 }, clearInterval() {} }
  t.after(() => {
    for (const slot of slots) slot?.cleanup?.()
    if (previousWindow === undefined) delete globalThis.window
    else globalThis.window = previousWindow
    if (previousDocument === undefined) delete globalThis.document
    else globalThis.document = previousDocument
    delete globalThis.playerHooks
    delete globalThis.playerFactory
  })
  const changed = (dependencies, previous) => !dependencies || !previous ||
    dependencies.some((value, i) => !Object.is(value, previous.dependencies[i]))
  const hooks = {
    useState(value) {
      const current = index++
      if (!(current in slots)) slots[current] = value
      return [slots[current], (next) => { slots[current] = typeof next === 'function' ? next(slots[current]) : next }]
    },
    useRef(value) {
      const current = index++
      return slots[current] ??= { current: current === 0 ? {} : value }
    },
    useMemo(fn, dependencies) {
      const current = index++
      if (changed(dependencies, slots[current])) slots[current] = { value: fn(), dependencies }
      return slots[current].value
    },
    useEffect(effect, dependencies) {
      const current = index++
      const previous = slots[current]
      if (changed(dependencies, previous)) effects.push(() => {
        previous?.cleanup?.()
        slots[current] = { dependencies, cleanup: effect() }
      })
    },
  }
  const changes = []
  const ended = []
  let tree
  let created = 0
  let events
  const adapter = {
    canSeek: true, position: 100, length: 300, volume: 80, currentVideo: true, isPaused: false, seeks: [], loads: [], plays: 0, blocked: false,
    time() { return this.position },
    duration() { return this.length },
    getVolume() { return this.volume },
    setVolume(volume) { this.volume = volume },
    isCurrentVideo() { return this.currentVideo },
    paused() { return this.isPaused },
    seek(time) { this.seeks.push(time); this.position = time },
    play() { this.plays++; if (!this.blocked) this.isPaused = false },
    pause() { this.isPaused = true },
    loadVideo(id) { this.loads.push(id) },
    destroy() {},
  }
  globalThis.playerFactory = (_media, _host, callbacks) => { created++; events = callbacks; return adapter }
  const props = {
    item: { id: 'song', url: 'video', title: 'Song' },
    playback: { itemId: 'song', playing: true, position: 100, updatedAt: 100000 },
    serverOffset: 0, queueOnly: true, canSeekForward: false, canPause: true,
    onLocalChange: (...args) => changes.push(args), onEnded: (id) => ended.push(id), onCountdown() {},
    ...initial,
  }
  const render = (updates = {}) => {
    Object.assign(props, updates)
    globalThis.playerHooks = hooks
    index = 0
    effects = []
    tree = Player(props)
    for (const effect of effects) effect()
  }
  render()
  events.ready()
  events.play()
  adapter.seeks.length = 0
  return {
    render, adapter, changes, ended, get tree() { return tree }, get events() { return events }, get created() { return created },
    heartbeat: () => heartbeat(),
    advance: (milliseconds) => { now += milliseconds },
    visibility: (visible) => {
      document.visibilityState = visible ? 'visible' : 'hidden'
      document.dispatchEvent(new Event('visibilitychange'))
    },
  }
}

function findNodes(node, predicate, result = []) {
  if (Array.isArray(node)) {
    for (const child of node) findNodes(child, predicate, result)
  } else if (node && typeof node === 'object') {
    if (predicate(node)) result.push(node)
    if (node.props?.children) findNodes(node.props.children, predicate, result)
  }
  return result
}

test('karaoke applies its volume on player readiness and restores it when the mode changes', (t) => {
  const player = harness(t, { karaokeMode: true, karaokeVolume: 25 })
  assert.equal(player.adapter.volume, 25)
  player.render({ karaokeVolume: 35 })
  assert.equal(player.adapter.volume, 35)
  player.render({ karaokeMode: false })
  assert.equal(player.adapter.volume, 80)
  assert.equal(player.changes.length, 0)
})

test('public song mode renders its own controls and seeks only in the permitted direction', (t) => {
  const player = harness(t, { songMode: true, canSeekForward: true })
  player.heartbeat()
  player.render()

  assert.match(player.tree.props.className, /song-mode/)
  const ranges = findNodes(player.tree, (node) => node.type === 'input' && node.props.type === 'range')
  assert.equal(ranges.length, 1)
  ranges[0].props.onPointerDown()
  ranges[0].props.onChange({ currentTarget: { value: '140' } })
  ranges[0].props.onPointerUp()
  assert.deepEqual(player.changes.at(-1), [true, 140])
  ranges[0].props.onChange({ currentTarget: { value: '80' } })
  assert.equal(player.adapter.position, 140)
  assert.equal(player.changes.length, 1)

  player.render({ songMode: false })
  assert.doesNotMatch(player.tree.props.className, /song-mode/)
})

test('only an administrator can pause or resume playback in song-listening mode', (t) => {
  const listener = harness(t, { songMode: true, canPause: false })
  const control = () => findNodes(listener.tree, (node) => node.props?.className === 'song-mode-play')[0]
  assert.equal(control().props.disabled, true)
  assert.match(control().props.title, /yalnızca yönetici kontrol edebilir/)

  const plays = listener.adapter.plays
  listener.adapter.isPaused = true
  listener.events.pause()
  assert.equal(listener.adapter.isPaused, false, 'a non-admin player pause must be immediately undone locally')
  assert.equal(listener.adapter.plays, plays + 1)
  assert.deepEqual(listener.changes, [], 'an unauthorized pause must not be sent to the room')

  listener.render({ canPause: false, playback: { itemId: 'song', playing: false, position: 100, updatedAt: 100000 } })
  assert.equal(control().props.disabled, true)
  assert.match(control().props['aria-label'], /yalnızca yönetici kontrol edebilir/)
  const resumes = listener.adapter.plays
  control().props.onClick()
  assert.equal(listener.adapter.plays, resumes, 'a paused song cannot be resumed manually')
  assert.deepEqual(listener.changes, [])
  listener.render({ canPause: true })
  assert.equal(control().props.disabled, false)
  listener.events.pause()
  control().props.onClick()
  assert.equal(listener.adapter.isPaused, false, 'an administrator can resume the song')
  listener.events.play()
  assert.deepEqual(listener.changes.at(-1), [true, 100])
  listener.render({ playback: { itemId: 'song', playing: true, position: 100, updatedAt: 100000 } })
  listener.events.play()
  control().props.onClick()
  listener.events.pause()
  assert.deepEqual(listener.changes.at(-1), [false, 100])
})

test('public room listeners cannot pause the shared player locally', (t) => {
  const listener = harness(t, { songMode: false, queueOnly: false, canPause: false })
  const plays = listener.adapter.plays
  listener.adapter.isPaused = true
  listener.events.pause()
  assert.equal(listener.adapter.isPaused, false, 'a public listener pause must be immediately undone locally')
  assert.equal(listener.adapter.plays, plays + 1)
  assert.deepEqual(listener.changes, [], 'an unauthorized pause must not be sent to the room')

  listener.render({ playback: { itemId: 'song', playing: false, position: 100, updatedAt: 100000 } })
  listener.adapter.isPaused = false
  listener.events.play()
  assert.equal(listener.adapter.isPaused, true, 'a public listener cannot resume another member-paused song')
  assert.deepEqual(listener.changes, [], 'an unauthorized resume must not be sent to the room')
})

test('passive YouTube viewers retain local volume and autoplay recovery without controlling the player', (t) => {
  const player = harness(t, { queueOnly: false, canPause: false, canSeek: false, passiveYouTube: true })
  player.render()
  const host = () => findNodes(player.tree, (node) => node.props?.className === 'player-host')[0]
  assert.equal(host().props.inert, true)
  assert.match(player.tree.props.className, /player-passive/)
  const volume = findNodes(player.tree, (node) => node.props?.['aria-label'] === 'Video sesi')[0]
  assert.equal(volume.props.value, 80)
  volume.props.onChange({ currentTarget: { value: '35' } })
  assert.equal(player.adapter.volume, 35)
  assert.deepEqual(player.changes, [], 'volume is local and is not synchronized to the room')
  player.events.autoplayBlocked()
  player.render()
  assert.equal(findNodes(player.tree, (node) => node.props?.className === 'sync-play').length, 1)

  player.render({ passiveYouTube: false, canPause: true, canSeek: true })
  assert.equal(host().props.inert, undefined)
  assert.doesNotMatch(player.tree.props.className, /player-passive/)
  assert.equal(player.created, 1, 'permission changes do not recreate or interrupt the video')
  player.render({ passiveYouTube: true, canPause: false, canSeek: false })
  assert.equal(host().props.inert, true)
  assert.equal(player.created, 1)
})

test('passive viewers can enter and leave fullscreen without changing room playback', async (t) => {
  const player = harness(t, { queueOnly: false, canPause: false, canSeek: false, passiveYouTube: true })
  const document = globalThis.document
  document.fullscreenEnabled = true
  const stage = {
    async requestFullscreen() {
      document.fullscreenElement = stage
      document.dispatchEvent(new Event('fullscreenchange'))
    },
  }
  document.exitFullscreen = async () => {
    document.fullscreenElement = null
    document.dispatchEvent(new Event('fullscreenchange'))
  }
  player.tree.props.ref.current = stage
  player.render()
  findNodes(player.tree, (node) => node.props?.['aria-label'] === 'Videoyu tam ekran yap')[0].props.onClick()
  await Promise.resolve()
  player.render()
  assert.equal(document.fullscreenElement, stage)
  findNodes(player.tree, (node) => node.props?.['aria-label'] === 'Tam ekrandan çık')[0].props.onClick()
  await Promise.resolve()
  player.render()
  assert.equal(document.fullscreenElement, null)
  assert.deepEqual(player.changes, [])
})

test('touch and keyboard seeking do not leave a stale progress preview', (t) => {
  const player = harness(t, { songMode: true, canSeekForward: true, canRewind: true })
  player.heartbeat()
  player.render()
  const range = () => findNodes(player.tree, (node) => node.type === 'input' && node.props.type === 'range')[0]
  range().props.onPointerDown()
  range().props.onChange({ currentTarget: { value: '140' } })
  player.render()
  assert.equal(range().props.value, 140)
  range().props.onPointerUp()
  player.render({ playback: { itemId: 'song', playing: true, position: 140, updatedAt: 100000, source: 'local' } })
  player.adapter.position = 145
  player.heartbeat()
  player.render()
  assert.equal(range().props.value, 145)
  range().props.onChange({ currentTarget: { value: '160' } })
  assert.deepEqual(player.changes.at(-1), [true, 160])
  player.render()
  assert.equal(range().props.value, 160)

  range().props.onPointerDown()
  range().props.onChange({ currentTarget: { value: '200' } })
  range().props.onPointerCancel()
  player.render()
  assert.equal(range().props.value, 160)
  assert.equal(player.changes.length, 2)
})

test('song progress covers the full duration for listeners with any seek permission', (t) => {
  const player = harness(t, { songMode: true })
  player.heartbeat()
  for (const permissions of [
    { canSeekForward: false, canRewind: false },
    { canSeekForward: true, canRewind: false },
    { canSeekForward: false, canRewind: true },
    { canSeekForward: true, canRewind: true },
  ]) {
    player.render(permissions)
    const [range] = findNodes(player.tree, (node) => node.type === 'input' && node.props.type === 'range')
    assert.equal(range.props.min, 0)
    assert.equal(range.props.max, 300)
    assert.equal(range.props.value, 100)
    assert.equal(range.props.disabled, !permissions.canSeekForward && !permissions.canRewind)
  }
})

test('next song does not display previous song progress while YouTube loads', (t) => {
  const player = harness(t, { songMode: true })
  player.heartbeat()
  player.render()
  player.adapter.currentVideo = false
  player.render({
    item: { id: 'next', url: 'next-video', title: 'Next song' },
    playback: { itemId: 'next', playing: true, position: 0, updatedAt: 100000 },
  })
  player.adapter.position = 215
  player.heartbeat()
  player.render()
  let [range] = findNodes(player.tree, (node) => node.type === 'input' && node.props.type === 'range')
  assert.equal(range.props.max, 0)
  assert.equal(range.props.value, 0)

  player.adapter.currentVideo = true
  player.adapter.position = 12
  player.adapter.length = 180
  player.heartbeat()
  player.render()
  ;[range] = findNodes(player.tree, (node) => node.type === 'input' && node.props.type === 'range')
  assert.equal(range.props.max, 180)
  assert.equal(range.props.value, 12)
})

test('only the song contributor can seek forward; even the contributor cannot rewind', (t) => {
  const player = harness(t, { canSeekForward: true })
  player.adapter.position = 140
  player.events.seek()
  assert.deepEqual(player.changes, [[true, 140]])

  player.render({ playback: { itemId: 'song', playing: true, position: 140, updatedAt: 100000 } })
  player.events.play()
  player.adapter.position = 80
  player.events.seek()
  assert.deepEqual(player.changes, [[true, 140]])
  assert.equal(player.adapter.position, 140)
})

test('a music room administrator may rewind but cannot seek forward unless they added the song', (t) => {
  const player = harness(t, { canRewind: true })
  player.adapter.position = 40
  player.events.seek()
  assert.deepEqual(player.changes, [[true, 40]])
  player.render({ playback: { itemId: 'song', playing: true, position: 40, updatedAt: 100000 } })
  player.events.play()
  player.adapter.position = 80
  player.events.seek()
  assert.equal(player.adapter.position, 40)
  assert.equal(player.changes.length, 1)
  player.render({ canRewind: false })
  player.events.play()
  player.adapter.position = 10
  player.events.seek()
  assert.equal(player.adapter.position, 40)
})

test('other listeners cannot seek through player events, heartbeat detection, or an early ended event', (t) => {
  const player = harness(t)
  player.adapter.position = 140
  player.events.play()
  assert.equal(player.adapter.position, 100)
  player.events.play()
  player.heartbeat()
  player.adapter.position = 140
  player.heartbeat()
  assert.equal(player.adapter.position, 100)
  player.events.play()
  player.adapter.position = 200
  player.events.ended()
  assert.equal(player.adapter.position, 100)
  assert.deepEqual(player.changes, [])
  assert.deepEqual(player.ended, [])
})

test('music play/pause and natural completion remain available, and contributor rights update without recreating YouTube', (t) => {
  const player = harness(t)
  player.adapter.isPaused = true
  player.events.pause()
  assert.deepEqual(player.changes, [[false, 100]])
  player.events.ended()
  assert.deepEqual(player.ended, ['song'])
  player.adapter.position = 96
  player.events.ended()
  assert.deepEqual(player.ended, ['song', 'song'])

  player.render({ canSeekForward: true })
  player.adapter.isPaused = false
  player.adapter.position = 150
  player.events.seek()
  assert.deepEqual(player.changes.at(-1), [true, 150])
  player.render({ canSeekForward: false })
  player.adapter.position = 180
  player.events.seek()
  assert.equal(player.adapter.position, 100)
  assert.equal(player.changes.length, 2)
  assert.equal(player.created, 1)
})

test('room founder and moderators can seek in both directions outside the music room', (t) => {
  const player = harness(t, { queueOnly: false, canSeek: true })
  player.adapter.position = 140
  player.events.seek()
  player.adapter.position = 20
  player.events.seek()
  assert.deepEqual(player.changes, [[true, 140], [true, 20]])
})

test('other room participants cannot seek, even while paused or at the end, but can pause', (t) => {
  const player = harness(t, { queueOnly: false, canSeek: false })
  player.adapter.position = 140
  player.events.seek()
  assert.equal(player.adapter.position, 100)
  player.events.play()
  player.adapter.isPaused = true
  player.events.pause()
  assert.deepEqual(player.changes, [[false, 100]])
  player.render({ playback: { itemId: 'song', playing: false, position: 100, updatedAt: 100000 } })
  player.advance(2000)
  player.adapter.position = 20
  player.heartbeat()
  assert.equal(player.adapter.position, 100)
  player.adapter.position = 200
  player.events.ended()
  assert.equal(player.adapter.position, 100)
  assert.deepEqual(player.ended, [])
})

test('seek permissions change immediately without recreating the player', (t) => {
  const player = harness(t, { queueOnly: false, canSeek: false })
  player.render({ canSeek: true })
  player.adapter.position = 130
  player.events.seek()
  assert.deepEqual(player.changes, [[true, 130]])
  player.render({ canSeek: false, playback: { itemId: 'song', playing: true, position: 130, updatedAt: 100000 } })
  player.events.play()
  player.adapter.position = 50
  player.events.seek()
  assert.equal(player.adapter.position, 130)
  assert.equal(player.created, 1)
})

test('a background browser pause is resumed locally, never shared, and is retried only once if blocked', (t) => {
  const player = harness(t, { queueOnly: false })
  const plays = player.adapter.plays
  player.visibility(false)
  player.adapter.blocked = true
  player.adapter.isPaused = true
  player.events.pause()
  player.events.pause()
  player.advance(10000)
  player.heartbeat()
  assert.deepEqual(player.changes, [])
  assert.equal(player.adapter.plays, plays + 1)

  player.adapter.blocked = false
  player.advance(10000)
  player.visibility(true)
  assert.equal(player.adapter.isPaused, false)
  assert.equal(player.adapter.position, 120)
  assert.deepEqual(player.changes, [])
  player.events.play()
  player.adapter.isPaused = true
  player.events.pause()
  assert.deepEqual(player.changes, [[false, 120]])
})

test('minimizing the room preserves YouTube playback and a shared pause still wins in the background', (t) => {
  const player = harness(t)
  player.render({ backgrounded: true })
  player.adapter.isPaused = true
  player.events.pause()
  assert.equal(player.adapter.isPaused, false)
  assert.deepEqual(player.changes, [])

  player.render({ playback: { itemId: 'song', playing: false, position: 100, updatedAt: 100000 } })
  const plays = player.adapter.plays
  player.events.pause()
  player.heartbeat()
  player.render({ backgrounded: false })
  assert.equal(player.adapter.isPaused, true)
  assert.equal(player.adapter.plays, plays)
  assert.deepEqual(player.changes, [])
})

test('a throttled heartbeat resynchronizes instead of reporting a false seek or pause to the room', (t) => {
  const player = harness(t, { queueOnly: false })
  player.heartbeat()
  player.advance(10000)
  player.adapter.isPaused = true
  player.heartbeat()
  assert.equal(player.adapter.position, 110)
  assert.equal(player.adapter.isPaused, false)
  assert.deepEqual(player.changes, [])
})

test('the next shared YouTube song loads in the background without recreating the player', (t) => {
  const player = harness(t)
  player.visibility(false)
  player.events.ended()
  assert.deepEqual(player.ended, ['song'])
  player.render({
    item: { id: 'next', url: 'next-video', title: 'Next song' },
    playback: { itemId: 'next', playing: true, position: 0, updatedAt: 100000 },
  })
  assert.equal(player.created, 1)
  assert.equal(player.adapter.loads.at(-1), 'next-video')
  assert.equal(player.adapter.isPaused, false)
  assert.equal(player.adapter.position, 0)
  assert.deepEqual(player.changes, [])
})
