import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import ts from 'typescript'

const source = await readFile(new URL('../src/components/PrivateRoomCard.tsx', import.meta.url), 'utf8')
const avatar = 'data:text/javascript,export function Avatar(props){globalThis.cardAvatar=props;return null}'
const lock = 'data:text/javascript,export function RoomLockIcon(){return null}'
const counts = 'data:text/javascript,export function RoomActivityBadge(){return null};export function RoomCardCounts(){return null}'
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
}).outputText
  .replace('from "react/jsx-runtime"', `from "${import.meta.resolve('react/jsx-runtime')}"`)
  .replace("from '../lib/avatars'", `from '${avatar}'`)
  .replace("from './RoomLockIcon'", `from '${lock}'`)
  .replace("from './RoomVoiceCount'", `from '${counts}'`)
const { PrivateRoomCard } = await import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`)

function elements(node) {
  if (Array.isArray(node)) return node.flatMap(elements)
  if (!node || typeof node !== 'object') return []
  return [node, ...elements(node.props?.children)]
}

const room = {
  id: 'one', name: 'Oda', voiceCount: 1, listenerCount: 0,
  participants: [{ displayName: 'Deniz', avatarId: 'dj-woman', isOwner: true }],
}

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
