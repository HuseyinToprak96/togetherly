import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import ts from 'typescript'

const source = await readFile(new URL('../src/components/RoomSeatAvatars.tsx', import.meta.url), 'utf8')
const styles = await readFile(new URL('../src/App.css', import.meta.url), 'utf8')
const lobbySource = await readFile(new URL('../src/components/Lobby.tsx', import.meta.url), 'utf8')
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
}).outputText
  .replace('from "react/jsx-runtime"', `from "${import.meta.resolve('react/jsx-runtime')}"`)
  .replace("from '../lib/Avatar'", "from 'data:text/javascript,export function Avatar(props){return props.name}'")
const { RoomSeatAvatars } = await import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`)
const carouselSource = await readFile(new URL('../src/components/RoomMembersCarousel.tsx', import.meta.url), 'utf8')
const carouselCompiled = ts.transpileModule(carouselSource, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
}).outputText
  .replace('from "react/jsx-runtime"', `from "${import.meta.resolve('react/jsx-runtime')}"`)
  .replace("from 'react'", "from 'data:text/javascript,export const useRef=(v)=>globalThis.roomCarouselHooks.ref(v);export const useState=(v)=>globalThis.roomCarouselHooks.state(v);export const useEffect=(f)=>globalThis.roomCarouselHooks.effects.push(f);export const useCallback=(f)=>f'")
  .replace("from './RoomSeatAvatars'", "from 'data:text/javascript,export function RoomSeatAvatars(){}'")
const { RoomMembersCarousel } = await import(`data:text/javascript;base64,${Buffer.from(carouselCompiled).toString('base64')}`)

test('seat previews show occupied avatars and the remaining empty seats', () => {
  for (const [capacity, members, empty] of [
    [4, [{ displayName: 'Deniz' }], 3],
    [6, [{ displayName: 'Deniz' }], 5],
    [4, [], 4],
    [4, Array.from({ length: 4 }, (_, i) => ({ displayName: `Kişi ${i}` })), 0],
    [2, Array.from({ length: 3 }, (_, i) => ({ displayName: `Kişi ${i}` })), 0],
  ]) {
    const markup = renderToStaticMarkup(createElement(RoomSeatAvatars, { members, capacity }))
    assert.equal((markup.match(/class="private-room-member"/g) ?? []).length, Math.max(capacity, members.length))
    assert.equal((markup.match(/aria-label="Boş koltuk"/g) ?? []).length, empty)
    if (members.length) assert.match(markup, new RegExp(members[0].displayName))
  }
})

test('room seat previews have no edge shadows and room counts stay at the card top right', () => {
  assert.doesNotMatch(styles, /\.private-room-members-wrap\.is-auto-scrolling::(?:before|after)/)
  assert.match(styles, /\.public-room-counts\s*\{[^}]*position:\s*absolute;[^}]*top:\s*14px;[^}]*right:\s*14px;/)
  assert.match(lobbySource, /className="public-room-counts"><RoomCardCounts/)
})

test('overflowing seat carousel moves in both directions and respects reduced motion', () => {
  const previousWindow = globalThis.window
  const strip = { scrollWidth: 101, clientWidth: 100, scrollLeft: 0 }
  const effects = []
  let refIndex = 0
  let stateIndex = 0
  let frame
  globalThis.roomCarouselHooks = {
    effects,
    ref: (value) => ({ current: refIndex++ === 0 ? strip : value }),
    state: (value) => [stateIndex++ === 1 ? true : value, () => {}],
  }
  globalThis.window = {
    matchMedia: () => ({ matches: false }),
    requestAnimationFrame: (callback) => { frame = callback; return 1 },
    cancelAnimationFrame: () => {},
  }
  try {
    RoomMembersCarousel({ members: [], capacity: 4 })
    const cleanup = effects[2]()
    frame(100)
    frame(150)
    assert.ok(strip.scrollLeft > 0)
    frame(200)
    assert.equal(strip.scrollLeft, 1)
    frame(250)
    assert.ok(strip.scrollLeft < 1)
    cleanup()
    frame = undefined
    globalThis.window.matchMedia = () => ({ matches: true })
    effects[2]()
    assert.equal(frame, undefined)
  } finally {
    globalThis.window = previousWindow
    delete globalThis.roomCarouselHooks
  }
})
