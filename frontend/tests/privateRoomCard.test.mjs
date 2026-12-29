import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import ts from 'typescript'

const source = await readFile(new URL('../src/components/PrivateRoomCard.tsx', import.meta.url), 'utf8')
const styles = await readFile(new URL('../src/App.css', import.meta.url), 'utf8')
const themeStyles = await readFile(new URL('../src/themeText.css', import.meta.url), 'utf8')
const avatar = 'data:text/javascript,export function Avatar(props){globalThis.cardAvatar=props;globalThis.cardAvatars?.push(props);return null}'
const lock = 'data:text/javascript,export function RoomLockIcon(){return null}'
const counts = 'data:text/javascript,export function RoomActivityBadge(){return null};export function RoomCardCounts(){return null}'
const icons = 'data:text/javascript,export const ROOM_ICONS=[{id:"couple",label:"Sevgili",icon:"❤️"}]'
const hooks = 'data:text/javascript,export function useEffect(){};export function useRef(initial){return {current:initial}};export function useState(initial){return [typeof initial==="function"?initial():initial,()=>{}]}'
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
}).outputText
  .replace('from "react/jsx-runtime"', `from "${import.meta.resolve('react/jsx-runtime')}"`)
  .replace("from 'react'", `from '${hooks}'`)
  .replace("from '../lib/Avatar'", `from '${avatar}'`)
  .replace("from '../lib/roomIcons'", `from '${icons}'`)
  .replace("from './RoomLockIcon'", `from '${lock}'`)
  .replace("from './RoomVoiceCount'", `from '${counts}'`)
const { PrivateRoomCard } = await import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`)
const seatsSource = await readFile(new URL('../src/lib/roomCardSeats.ts', import.meta.url), 'utf8')
const seatsCompiled = ts.transpileModule(seatsSource, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText
const { privateRoomSeatPreview } = await import(`data:text/javascript;base64,${Buffer.from(seatsCompiled).toString('base64')}`)

function elements(node) {
  if (Array.isArray(node)) return node.flatMap(elements)
  if (!node || typeof node !== 'object') return []
  return [node, ...elements(node.props?.children)]
}

const room = {
  id: 'one', name: 'Oda', voiceCount: 1, listenerCount: 0,
  participants: [{ displayName: 'Deniz', avatarId: 'dj-woman', isOwner: true }],
}

test('open rooms show the founder only in the portrait, not among other speakers', () => {
  const other = { displayName: 'Ege', avatarId: null, isOwner: false }
  for (const cardKind of [0, 1, null, undefined]) {
    const preview = privateRoomSeatPreview({ ...room, cardKind, voiceCapacity: 3, participants: [...room.participants, other] })
    assert.deepEqual(preview.members, [other])
    assert.equal(preview.capacity, 2)
    const withoutOwner = privateRoomSeatPreview({ ...room, cardKind, voiceCapacity: 3, participants: [other] })
    assert.deepEqual(withoutOwner.members, [other])
    assert.equal(withoutOwner.capacity, 3)
    const withoutCapacity = privateRoomSeatPreview({ ...room, cardKind, voiceCapacity: null })
    assert.deepEqual(withoutCapacity.members, [])
    assert.equal(withoutCapacity.capacity, null)
  }
})

test('open room card uses the founder portrait and provides a full-card entry control', () => {
  let joined = 0
  const props = { room, canJoin: true, roomAction: null, onJoin: () => joined++, onUnlock() {}, onRemove() {} }
  const markup = renderToStaticMarkup(createElement(PrivateRoomCard, props))
  const entry = elements(PrivateRoomCard(props)).find((node) => node.props?.className === 'private-room-entry')
  assert.equal(entry.props.disabled, false)
  entry.props.onClick()
  assert.equal(joined, 1)
  assert.equal(globalThis.cardAvatar.avatarId, 'dj-woman')
  assert.equal(globalThis.cardAvatar.fillFrame, true)
  assert.doesNotMatch(markup, />Odaya gir<|>Oda kilitli<|private-room-lock/)
  delete globalThis.cardAvatar
})

test('locked room has a lock by its name, disables entry and keeps owner actions separate', () => {
  const calls = []
  const props = {
    room: { ...room, isLocked: true, isOwner: true }, canJoin: false, roomAction: null,
    onJoin: () => calls.push('join'), onUnlock: () => calls.push('unlock'), onRemove: () => calls.push('remove'),
  }
  const markup = renderToStaticMarkup(createElement(PrivateRoomCard, props))
  const nodes = elements(PrivateRoomCard(props))
  assert.match(markup, /private-room-lock" role="img" aria-label="Kilitli"/)
  assert.equal(nodes.find((node) => node.props?.className === 'private-room-entry').props.disabled, true)
  nodes.find((node) => node.props?.title === 'Odanın kilidini aç').props.onClick()
  nodes.find((node) => node.props?.title === 'Odayı sil').props.onClick()
  assert.deepEqual(calls, ['unlock', 'remove'])
  assert.doesNotMatch(markup, />Odaya gir<|>Oda kilitli</)
})

test('a room without a present founder does not display a fabricated profile', () => {
  const markup = renderToStaticMarkup(createElement(PrivateRoomCard, {
    room: { ...room, participants: [] }, canJoin: true, roomAction: null, onJoin() {}, onUnlock() {}, onRemove() {},
  }))
  assert.doesNotMatch(markup, /Deniz|private-room-owner/)
  assert.match(markup, /private-room-portrait"><svg/)
})

test('daily card rooms show only a readable countdown without the card-room label', () => {
  const markup = renderToStaticMarkup(createElement(PrivateRoomCard, {
    room: {
      ...room,
      cardKind: 0,
      cardRoomExpiresAt: Date.now() + 90_610_000,
    },
    canJoin: true,
    roomAction: null,
    onJoin() {},
    onUnlock() {},
    onRemove() {},
  }))
  assert.match(markup, /class="private-room-card-expiry" role="timer"/)
  assert.doesNotMatch(markup, /Günlük kart odası|kaldı/)
  assert.match(markup, /aria-label="Kalan süre [0-9]+:[0-9]{2}:[0-9]{2}"/)
})

test('themed room cards keep countdown and primary text readable on dark backgrounds', () => {
  assert.match(styles, /\.private-room-card-expiry \{[^}]*color: #fff;[^}]*background: rgba\(16,17,20,\.[0-9]+\)/)
  assert.match(themeStyles, /\.private-room-card\[data-room-theme-tone="dark"\] :is\([^)]+\) \{[^}]*color: #f7f5f0;[^}]*text-shadow:/)
  assert.match(themeStyles, /\.private-room-card\[data-room-theme-tone="light"\] :is\([^)]+\) \{[^}]*color: #243247;[^}]*text-shadow:/)
})

test('theme tone is rendered from the administrator-selected light or dark classification', () => {
  const props = {
    room: { ...room, themeId: 'aurora' }, canJoin: false, roomAction: null,
    onJoin() {}, onUnlock() {}, onRemove() {},
  }
  assert.match(renderToStaticMarkup(createElement(PrivateRoomCard, props)), /data-room-theme-tone="dark"/)
  assert.match(renderToStaticMarkup(createElement(PrivateRoomCard, { ...props, themeIsDark: false })), /data-room-theme-tone="light"/)
})

test('one-to-one cards place the two present participants on opposite sides', () => {
  globalThis.cardAvatars = []
  const markup = renderToStaticMarkup(createElement(PrivateRoomCard, {
    room: { ...room, isOneToOne: true, isOwner: true, roomIcon: 'couple', participants: [
      { displayName: 'Ege', avatarId: 'guest-avatar', isOwner: false },
      { displayName: 'Deniz', avatarId: 'owner-avatar', isOwner: true },
    ] },
    canJoin: true, roomAction: null, onJoin() {}, onUnlock() {}, onRemove() {},
  }))
  assert.deepEqual(globalThis.cardAvatars.map((avatar) => avatar.avatarId), ['owner-avatar', 'guest-avatar'])
  assert.match(markup, /private-room-swipe/)
  assert.match(markup, /silmek için sola kaydır veya Delete tuşuna bas/)
  assert.doesNotMatch(markup, /Odayı sil/)
  assert.match(markup, /private-room-card one-to-one/)
  assert.equal((markup.match(/class="private-room-portrait"/g) ?? []).length, 2)
  assert.match(markup, /<strong>Deniz<\/strong>.*<strong>Ege<\/strong>.*Sevgili odası.*private-room-pair-counts/)
  delete globalThis.cardAvatars
})

test('one-to-one cards show an empty portrait for an absent participant and do not expose swipe to guests', () => {
  const markup = renderToStaticMarkup(createElement(PrivateRoomCard, {
    room: { ...room, isOneToOne: true, isOwner: false },
    canJoin: true, roomAction: null, onJoin() {}, onUnlock() {}, onRemove() {},
  }))
  assert.doesNotMatch(markup, /private-room-swipe|Odayı sil/)
  assert.match(markup, /private-room-portrait"><svg/)
})

test('the second participant can unlock a locked pair room but cannot delete it', () => {
  const props = {
    room: { ...room, isOneToOne: true, isOwner: false, isLocked: true },
    canJoin: false, roomAction: null, onJoin() {}, onUnlock() {}, onRemove() {},
  }
  const markup = renderToStaticMarkup(createElement(PrivateRoomCard, props))
  assert.match(markup, /Odanın kilidini aç/)
  assert.doesNotMatch(markup, /private-room-swipe|Odayı sil/)
})

test('publicly visible pair cards are view-only, including when locked', () => {
  const props = {
    room: { ...room, isOneToOne: true, isOwner: false, isLocked: true, canEnter: false },
    canJoin: false, roomAction: null, onJoin() {}, onUnlock() {}, onRemove() {},
  }
  const markup = renderToStaticMarkup(createElement(PrivateRoomCard, props))
  assert.match(markup, /Yalnızca görüntülenebilir/)
  assert.doesNotMatch(markup, /Odanın kilidini aç|private-room-swipe|Odayı sil/)
  assert.equal(elements(PrivateRoomCard(props)).find((node) => node.props?.className === 'private-room-entry').props.disabled, true)
})

test('empty public pair cards show both expected participants as outside the room', () => {
  const markup = renderToStaticMarkup(createElement(PrivateRoomCard, {
    room: { ...room, isOneToOne: true, isOwner: false, canEnter: false, participants: [
      { displayName: 'Deniz', isOwner: true, isInRoom: false },
      { displayName: 'Ege', isOwner: false, isInRoom: false },
    ] },
    canJoin: false, roomAction: null, onJoin() {}, onUnlock() {}, onRemove() {},
  }))
  assert.match(markup, /Deniz<\/strong>.*Odada değil.*Ege<\/strong>.*Odada değil/)
  assert.match(markup, /Yalnızca görüntülenebilir/)
})

test('public pair cards mark participants who are present in that room', () => {
  const markup = renderToStaticMarkup(createElement(PrivateRoomCard, {
    room: { ...room, isOneToOne: true, isOwner: false, canEnter: false, participants: [
      { displayName: 'Deniz', isOwner: true, isInRoom: true },
      { displayName: 'Ege', isOwner: false, isInRoom: false },
    ] },
    canJoin: false, roomAction: null, onJoin() {}, onUnlock() {}, onRemove() {},
  }))
  assert.match(markup, /Deniz<\/strong>.*class="private-room-pair-presence in-room">Odada/)
  assert.match(markup, /Ege<\/strong>.*Odada değil/)
})
