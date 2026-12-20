import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'

const source = await readFile(new URL('../src/components/PlaylistLibrary.tsx', import.meta.url), 'utf8')
const react = 'data:text/javascript,export const useState=(...args)=>globalThis.playlistHooks.useState(...args),useEffect=(...args)=>globalThis.playlistHooks.useEffect(...args)'
const apiNames = [
  'addTrackToMyPlaylist', 'addTrackToRoomPlaylist', 'createMyPlaylist', 'createRoomPlaylist',
  'deleteMyPlaylist', 'deleteRoomPlaylist', 'getMyPlaylists', 'getRoomPlaylists',
  'removeTrackFromMyPlaylist', 'removeTrackFromRoomPlaylist',
]
const api = `data:text/javascript,${apiNames.map((name) => `export const ${name}=(...args)=>globalThis.playlistApi.${name}(...args);`).join('')}`
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
}).outputText
  .replace('from "react/jsx-runtime"', `from "${import.meta.resolve('react/jsx-runtime')}"`)
  .replace("from 'react'", `from '${react}'`)
  .replace("from '../lib/api'", `from '${api}'`)
  .replace("from './TransientError'", "from 'data:text/javascript,export function TransientError(props){return props.children}'")
const { PlaylistLibrary } = await import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`)

const track = (id) => ({ id, url: `https://example.com/${id}`, title: id, provider: 'YouTube' })
const personal = { id: 'personal', name: 'Kişisel liste', createdBy: 'Ben', tracks: [track('one'), track('two')] }
const shared = { id: 'shared', name: 'Ortak liste', createdBy: 'Diğer', tracks: [track('shared')] }
const flush = () => new Promise((resolve) => setImmediate(resolve))

function harness(overrides = {}) {
  const slots = []
  const requests = []
  const queued = []
  const played = []
  let index = 0
  let effects = []
  globalThis.playlistHooks = {
    useState(initial) {
      const current = index++
      if (!(current in slots)) slots[current] = typeof initial === 'function' ? initial() : initial
      return [slots[current], (value) => { slots[current] = typeof value === 'function' ? value(slots[current]) : value }]
    },
    useEffect(effect, dependencies) {
      const current = index++
      const previous = slots[current]
      if (!previous || dependencies.some((value, i) => !Object.is(value, previous.dependencies[i]))) {
        effects.push(() => { previous?.cleanup?.(); slots[current] = { dependencies, cleanup: effect() } })
      }
    },
  }
  globalThis.playlistApi = {
    getMyPlaylists: async () => { requests.push('mine'); return [personal] },
    getRoomPlaylists: async () => { requests.push('room'); return [shared] },
    addTrackToMyPlaylist: async (id, value) => { requests.push(['add', id, value.url]); return personal },
  }
  const props = {
    roomId: 'room', roomPlaylistsEnabled: false, canPlayPlaylists: false,
    current: { ...track('current'), author: null }, addCurrentOpen: true,
    onCloseAddCurrent() {}, onClose() {},
    onQueueTrack: async (url) => { queued.push(url); return { id: `queue-${queued.length}` } },
    onQueuePlaylistTrack: async (url) => { queued.push(url); return { id: `queue-${queued.length}` } },
    onPlayItem: async (id) => { played.push(id) },
    ...overrides,
  }
  const render = () => {
    index = 0
    effects = []
    const tree = PlaylistLibrary(props)
    effects.forEach((effect) => effect())
    return tree
  }
  return { render, requests, queued, played }
}

function elements(node) {
  if (Array.isArray(node)) return node.flatMap(elements)
  if (!node || typeof node !== 'object') return []
  return [node, ...elements(node.props?.children)]
}

test('public listeners can save to personal playlists but cannot play or load a room playlist', async () => {
  const app = harness()
  app.render()
  await flush()
  let nodes = elements(app.render())
  assert.deepEqual(app.requests, ['mine'])
  assert.equal(nodes.some((node) => node.props?.role === 'tab' && node.props.children === 'Bu oda'), false)
  assert.equal(nodes.some((node) => node.props?.title === "Playlist'i oynat"), false)
  nodes.find((node) => node.props?.['aria-label'] === 'Kişisel liste listesine ekle').props.onClick()
  await flush()
  assert.deepEqual(app.requests[1], ['add', 'personal', 'https://example.com/current'])
  nodes = elements(app.render())
  nodes.find((node) => node.props?.className === 'playlist-expand').props.onClick()
  nodes = elements(app.render())
  assert.equal(nodes.some((node) => node.props?.title === 'Şarkıyı sıraya ekle'), false)
})

test('one-to-one room lists and personal lists can be played from their first queued track', async () => {
  const app = harness({ roomPlaylistsEnabled: true, canPlayPlaylists: true })
  app.render()
  await flush()
  let nodes = elements(app.render())
  assert.deepEqual(app.requests, ['mine', 'room'])
  assert.ok(nodes.some((node) => node.props?.role === 'tab' && node.props.children === 'Bu oda'))
  nodes.find((node) => node.props?.title === "Playlist'i oynat").props.onClick()
  await flush()
  assert.deepEqual(app.queued, ['https://example.com/shared'])
  assert.deepEqual(app.played, ['queue-1'])
  nodes = elements(app.render())
  nodes.find((node) => node.props?.role === 'tab' && node.props.children === 'Kişisel').props.onClick()
  nodes = elements(app.render())
  nodes.find((node) => node.props?.title === "Playlist'i oynat").props.onClick()
  await flush()
  assert.deepEqual(app.queued, ['https://example.com/shared', 'https://example.com/one', 'https://example.com/two'])
  assert.deepEqual(app.played, ['queue-1', 'queue-2'])
})

test('replaying a playlist reuses returned items and starts the original first track', async () => {
  const queued = new Map()
  const calls = []
  const app = harness({
    canPlayPlaylists: true,
    onQueuePlaylistTrack: async (url, playlistId, trackId) => {
      calls.push([playlistId, trackId])
      const key = `${playlistId}:${trackId}`
      if (!queued.has(key)) queued.set(key, { id: `queue-${queued.size + 1}`, url })
      return queued.get(key)
    },
  })
  app.render()
  await flush()
  for (let i = 0; i < 2; i++) {
    elements(app.render()).find((node) => node.props?.title === "Playlist'i oynat").props.onClick()
    await flush()
  }
  assert.equal(queued.size, 2)
  assert.deepEqual(calls, [['personal', 'one'], ['personal', 'two'], ['personal', 'one'], ['personal', 'two']])
  assert.deepEqual(app.played, ['queue-1', 'queue-1'])
})

test('public room owners can play personal playlists without a room playlist tab', async () => {
  const app = harness({ canPlayPlaylists: true })
  app.render()
  await flush()
  const nodes = elements(app.render())
  assert.deepEqual(app.requests, ['mine'])
  assert.equal(nodes.some((node) => node.props?.role === 'tab' && node.props.children === 'Bu oda'), false)
  nodes.find((node) => node.props?.title === "Playlist'i oynat").props.onClick()
  await flush()
  assert.deepEqual(app.queued, ['https://example.com/one', 'https://example.com/two'])
  assert.deepEqual(app.played, ['queue-1'])
})

test('a playlist failure reports queued tracks without explicitly starting the partial list', async () => {
  let count = 0
  const app = harness({
    canPlayPlaylists: true,
    onQueuePlaylistTrack: async () => {
      count++
      if (count === 2) throw new Error('Bağlantı kesildi.')
      return { id: 'queue-1' }
    },
  })
  app.render()
  await flush()
  elements(app.render()).find((node) => node.props?.title === "Playlist'i oynat").props.onClick()
  await flush()
  const alert = elements(app.render()).find((node) => node.props?.role === 'alert')
  assert.equal(alert.props.children, 'Bağlantı kesildi. 1 şarkı işlendi; tekrar deneyebilirsin.')
  assert.deepEqual(app.played, [])
})
