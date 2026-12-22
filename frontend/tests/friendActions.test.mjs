import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { setImmediate } from 'node:timers/promises'
import test from 'node:test'
import vm from 'node:vm'
import * as React from 'react'
import ts from 'typescript'

const lobby = await readFile(new URL('../src/components/Lobby.tsx', import.meta.url), 'utf8')
const privateCall = await readFile(new URL('../src/components/PrivateCall.tsx', import.meta.url), 'utf8')
const parse = (source) => ts.createSourceFile('component.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
function find(node, predicate) {
  if (predicate(node)) return node
  return ts.forEachChild(node, (child) => find(child, predicate))
}
const compile = (source) => ts.transpileModule(source, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React },
}).outputText

const lobbyTree = parse(lobby)
const actions = find(lobbyTree, (node) => ts.isJsxElement(node) &&
  node.openingElement.attributes.properties.some((attribute) =>
    ts.isJsxAttribute(attribute) && attribute.name.text === 'className' && attribute.initializer?.text === 'friend-actions'))
assert.ok(actions, 'friend actions are present')
const renderActions = new Function('React', 'friend', 'socialFeatures', 'socialBusy', 'poke', 'unfriend', 'ActionIcon',
  compile(`return (${actions.getText(lobbyTree)});`))
const friend = { id: 'friend', displayName: 'Friend', isOnline: true }
function button(name, overrides = {}, enabled = true) {
  const tree = renderActions(React, { ...friend, ...overrides }, { pokes: enabled, 'private-calls': enabled },
    null, () => {}, () => {}, () => null)
  return React.Children.toArray(tree.props.children).find((child) =>
    child.type === 'button' && child.props['aria-label'].endsWith(name))
}

test('friend actions disable offline calls and pending pokes, then unlock when refreshed eligibility allows', () => {
  assert.equal(button('ara', { isOnline: false }).props.disabled, true)
  assert.equal(button('ara').props.disabled, false)
  assert.equal(button('dürt', { canPoke: false }).props.disabled, true)
  assert.equal(button('dürt', { canPoke: true }).props.disabled, false)
  assert.equal(button('ara', {}, false).props.disabled, true)
  assert.equal(button('dürt', { canPoke: true }, false).props.disabled, true)
})

test('friend three-dot menu uses labeled icon-only controls', () => {
  assert.match(lobby, /<ActionMenu label="Profil işlemleri">[\s\S]*?Kullanıcı adını düzenle[\s\S]*?Hakkında bilgisini düzenle[\s\S]*?Yönetim paneli[\s\S]*?Çıkış yap[\s\S]*?<\/ActionMenu>/)
  assert.match(lobby, /<ActionMenu label=\{`\$\{friend\.displayName\} için işlemler`\}>[\s\S]*?className="friend-actions"/)
  const icon = () => null
  const tree = renderActions(React, friend, { pokes: true, 'private-calls': true }, null, () => {}, () => {}, icon)
  const buttons = React.Children.toArray(tree.props.children)
  assert.deepEqual(buttons.map((child) => child.props.children.props.name), ['message', 'poke', 'call', 'delete'])
  assert.ok(buttons.every((child) => child.props.children.type === icon && child.props['aria-label'] && child.props.title))
})

const callTree = parse(privateCall)
const start = find(callTree, (node) => ts.isVariableDeclaration(node) && node.name.getText(callTree) === 'start')
assert.ok(start?.initializer, 'call start handler is present')
const startCode = compile(`const start = ${start.initializer.getText(callTree)};`)
function callHarness(serverStart = async () => true) {
  const requests = []
  const messages = []
  const state = { current: null }
  const context = {
    connection: { current: { state: 'Connected', invoke: async (...args) => { requests.push(args); return serverStart() } } },
    accountIdRef: { current: 'me' }, current: state, generation: { current: 0 }, starting: { current: null },
    HubConnectionState: { Connected: 'Connected' },
    crypto: { randomUUID: () => 'call-id' },
    mediaRef: { current: { toggleMic: async () => { requests.push('microphone'); return true } } },
    getTargetSocialTariffs: async () => { requests.push('tariff'); return { calls: { price: 0, durationMinutes: null } } },
    setMessage: (message) => messages.push(message),
    reset: (message) => { messages.push(message); state.current = null },
    updateCall: (call) => { state.current = call },
    errorMessage: (error) => error.message,
  }
  return { start: vm.runInNewContext(`${startCode}\nstart`, context), requests, messages, state }
}

test('offline call events cannot request tariffs, microphone permission or contact the call hub', async () => {
  const h = callHarness()
  h.start({ detail: { ...friend, isOnline: false } })
  await setImmediate()
  assert.deepEqual(h.requests, [])
  assert.equal(h.state.current, null)
  assert.match(h.messages.at(-1), /Çevrim dışı/)
})

test('a recipient going offline after the UI check rejects the attempt without claiming a missed call was sent', async () => {
  for (const response of [
    async () => false,
    async () => { throw new Error('Çevrim dışı kişileri arayamazsın.') },
  ]) {
    const h = callHarness(response)
    h.start({ detail: friend })
    await setImmediate()
    assert.equal(h.requests.filter(Array.isArray).length, 1)
    assert.equal(h.state.current, null)
    assert.match(h.messages.at(-1), /Çevrim dışı/)
    assert.doesNotMatch(h.messages.at(-1), /bildirimi bırakıldı/)
  }
})

const retryPreviousCall = find(callTree, (node) => ts.isVariableDeclaration(node) &&
  node.name.getText(callTree) === 'retryPreviousCall')
assert.ok(retryPreviousCall?.initializer, 'manual retry handler is present')
const retryCode = compile(`const retryPreviousCall = ${retryPreviousCall.initializer.getText(callTree)};return retryPreviousCall;`)
function retryHarness({ ready = true, friends = [friend] } = {}) {
  const messages = []
  const dispatched = []
  const retryState = { current: { id: friend.id } }
  const window = { dispatchEvent: (event) => dispatched.push(event.detail) }
  class CustomEvent {
    constructor(type, options) { this.type = type; this.detail = options.detail }
  }
  const retry = new Function('retryCall', 'callConnectionReady', 'getFriends', 'setMessage', 'setRetryCall',
    'window', 'CustomEvent', 'errorMessage', retryCode)(
    retryState.current, ready, async () => ({ friends }), (message) => messages.push(message),
    (value) => { retryState.current = value }, window, CustomEvent, (error) => error.message)
  return { retry, messages, dispatched, retryState }
}

test('a disconnected call is retried only by explicit user action after confirming the friend is online', async () => {
  const notReady = retryHarness({ ready: false })
  await notReady.retry()
  assert.deepEqual(notReady.dispatched, [])
  assert.deepEqual(notReady.messages, [])
  assert.ok(notReady.retryState.current)

  const offline = retryHarness({ friends: [{ ...friend, isOnline: false }] })
  await offline.retry()
  assert.deepEqual(offline.dispatched, [])
  assert.match(offline.messages.at(-1), /çevrim dışı/i)
  assert.ok(offline.retryState.current)

  const removed = retryHarness({ friends: [] })
  await removed.retry()
  assert.deepEqual(removed.dispatched, [])
  assert.match(removed.messages.at(-1), /arkadaş listende değil/i)
  assert.ok(removed.retryState.current)

  const online = retryHarness()
  await online.retry()
  assert.deepEqual(online.dispatched, [friend])
  assert.equal(online.retryState.current, null)
})

const grid = find(callTree, (node) => ts.isJsxElement(node) &&
  node.openingElement.attributes.properties.some((attribute) =>
    ts.isJsxAttribute(attribute) && attribute.name.text === 'className' &&
    attribute.initializer?.getText(callTree).includes('private-call-grid')))
const compactPair = find(callTree, (node) => ts.isVariableDeclaration(node) && node.name.getText(callTree) === 'compactPair')
const avatar = () => null
const video = () => null
const renderGrid = new Function('React', 'participants', 'accountId', 'media', 'Avatar', 'MediaElement',
  compile(`const compactPair = ${compactPair.initializer.getText(callTree)};return (${grid.getText(callTree)});`))

test('only voice-only pairs use a small self overlay; cameras and group calls retain separate participant tiles', () => {
  for (const [count, camera, overlay] of [[2, false, true], [2, true, false], [3, false, false], [4, true, false]]) {
    const participants = Array.from({ length: count }, (_,index) => ({
      id: `${index}`, participationId: `stream-${index}`, name: `Person ${index}`, cam: camera,
    }))
    const stream = { getVideoTracks: () => [{}] }
    const media = { cam: camera, localStream: stream, streams: Object.fromEntries(participants.map((p) => [p.participationId, stream])) }
    const element = renderGrid(React, participants, '0', media, avatar, video)
    assert.equal(element.props.className.includes('is-compact-pair'), overlay)
    const tiles = React.Children.toArray(element.props.children)
    assert.equal(tiles.length, count)
    assert.match(tiles[0].props.className, /is-self/)
    for (const tile of tiles) {
      const content = React.Children.toArray(tile.props.children)
      assert.equal(content[0].type, camera ? video : avatar)
      if (camera) assert.equal(content[0].props.muted, true)
      else assert.equal(content[0].props.fillFrame, overlay)
    }
  }
})

const callActions = find(callTree, (node) => ts.isJsxElement(node) &&
  node.openingElement.attributes.properties.some((attribute) =>
    ts.isJsxAttribute(attribute) && attribute.name.text === 'className' && attribute.initializer?.text === 'private-call-actions') &&
  node.getText(callTree).includes('media.toggleMic'))
const renderCallActions = new Function('React', 'media', 'participants', 'minimized', 'inviteOpen', 'MemberActionIcon', 'openInvites', 'toggleCamera',
  compile(`return (${callActions.getText(callTree)});`))

test('microphone and add-person icon controls preserve actions, accessible state and the four-person limit', () => {
  let microphoneClicks = 0
  let inviteClicks = 0
  const media = { mic: true, micBusy: false, camBusy: false, cam: false, toggleMic() { microphoneClicks++ } }
  const render = (count) => React.Children.toArray(renderCallActions(React, media, Array(count).fill({}), false, false,
    () => null, () => { inviteClicks++ }, () => {}).props.children)
  let buttons = render(2)
  const mic = buttons.find((button) => button.props['aria-label'] === 'Mikrofonu kapat')
  assert.equal(mic.props['aria-pressed'], true)
  mic.props.onClick()
  buttons.find((button) => button.props['aria-label'] === 'Kişi ekle').props.onClick()
  assert.equal(microphoneClicks, 1)
  assert.equal(inviteClicks, 1)
  assert.equal(render(4).find((button) => button.props['aria-label'] === 'Kişi ekle').props.disabled, true)
  media.mic = false
  media.micBusy = true
  buttons = render(2)
  assert.equal(buttons.find((button) => button.props['aria-label'] === 'Mikrofon izni bekleniyor').props.disabled, true)
})

const remoteAudio = find(callTree, (node) => ts.isFunctionDeclaration(node) && node.name?.text === 'RemoteAudio')
const makeRemoteAudio = new Function('React', 'useRef', 'useEffect', 'RESUME_CALL_AUDIO', 'window',
  compile(`${remoteAudio.getText(callTree)};return RemoteAudio;`))

test('the speaker resume event plays remote audio synchronously and releases its listener on unmount', () => {
  const target = new EventTarget()
  const stream = new EventTarget()
  const cleanups = []
  let plays = 0
  const audio = { srcObject: null, play: () => { plays++; return Promise.resolve() } }
  const component = makeRemoteAudio(React, () => ({ current: audio }), (effect) => {
    const cleanup = effect()
    if (cleanup) cleanups.push(cleanup)
  }, 'resume-call-audio', target)
  component({ stream, outputId: 'default', onError: (message) => assert.fail(message) })
  assert.equal(plays, 1)
  target.dispatchEvent(new Event('resume-call-audio'))
  assert.equal(plays, 2)
  cleanups.forEach((cleanup) => cleanup())
  target.dispatchEvent(new Event('resume-call-audio'))
  assert.equal(plays, 2)
  assert.equal(audio.srcObject, null)
})
