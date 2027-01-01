import assert from 'node:assert/strict'
import { createHash, webcrypto } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { setImmediate } from 'node:timers/promises'
import test from 'node:test'
import * as React from 'react'
import ts from 'typescript'

const source = (await readFile(new URL('../src/lib/api.ts', import.meta.url), 'utf8'))
  .replace('import.meta.env.VITE_API_URL', "''")
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText
const api = await import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`)
const hash = (value) => createHash('sha256').update(value).digest('hex')
const statusSource = await readFile(new URL('../src/lib/messageAccess.ts', import.meta.url), 'utf8')
const statusCode = ts.transpileModule(statusSource, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText
const { messageAccessStatus } = await import(`data:text/javascript;base64,${Buffer.from(statusCode).toString('base64')}`)

test('message access hides free tariffs and counts paid rights down through their final minute', async () => {
  const paid = { active: true, expiresAt: 4_660_000, price: 5, durationMinutes: 120 }
  assert.equal(messageAccessStatus({ ...paid, price: 0 }, 100_000), null)
  assert.equal(messageAccessStatus({ ...paid, price: 0, active: false }, 100_000), null)
  assert.deepEqual(messageAccessStatus(paid, 100_000), { active: true, remaining: '1 saat 16 dk' })
  assert.deepEqual(messageAccessStatus(paid, paid.expiresAt - 60_000), { active: true, remaining: '1 dk' })
  assert.deepEqual(messageAccessStatus(paid, paid.expiresAt - 59_999), { active: true, remaining: '59 sn' })
  assert.deepEqual(messageAccessStatus(paid, paid.expiresAt - 1_000), { active: true, remaining: '1 sn' })
  assert.deepEqual(messageAccessStatus(paid, paid.expiresAt), { active: false, remaining: null })
  assert.deepEqual(messageAccessStatus({ ...paid, active: false }, 100_000), { active: false, remaining: null })
  assert.deepEqual(messageAccessStatus({ ...paid, expiresAt: null }, 100_000), { active: true, remaining: 'Sınırsız' })
})

test('message list and open conversation show paid status without displaying free tariffs', async () => {
  async function renderExpression(file, prefix, parameters) {
    const text = await readFile(new URL(file, import.meta.url), 'utf8')
    const tree = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
    function find(node) {
      if (ts.isJsxExpression(node) && node.expression?.getText(tree).startsWith(prefix)) return node.expression
      return ts.forEachChild(node, find)
    }
    const expression = find(tree)
    assert.ok(expression, `${prefix} expression exists`)
    const code = ts.transpileModule(`return (${expression.getText(tree)})`, {
      compilerOptions: { target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React },
    }).outputText
    return new Function('React', 'messageAccessStatus', ...parameters, code)
  }
  const list = await renderExpression('../src/components/Lobby.tsx', 'goldEnabled && (() =>', [
    'goldEnabled', 'messageAccessEntries', 'friend', 'messageAccessClock',
  ])
  const dialog = await renderExpression('../src/components/Notifications.tsx', 'features?.gold && messageAccess &&', [
    'features', 'messageAccess', 'messageClock',
  ])
  const paid = { active: true, expiresAt: 60_000, price: 5, durationMinutes: 30 }
  const row = (access, now = 0) => list(React, messageAccessStatus, true, { friend: { access, error: null } }, { id: 'friend' }, now)
  assert.equal(row({ ...paid, price: 0 }), null)
  assert.equal(row(paid).props.children, 'Aktif · 1 dk')
  assert.equal(row(paid, 1_000).props.children, 'Aktif · 59 sn')
  assert.equal(row(paid, 60_000).props.children, 'Süre aktif değil')
  assert.equal(dialog(React, messageAccessStatus, { gold: true }, { ...paid, price: 0 }, 0), null)
  assert.equal(dialog(React, messageAccessStatus, { gold: false }, paid, 0), false)
  const activeStatus = dialog(React, messageAccessStatus, { gold: true }, paid, 1_000)
  assert.equal(activeStatus.props.children, 'Kalan sohbet süresi: 59 sn')
  assert.equal(activeStatus.props.className, 'direct-message-access-status')
  const notifications = await readFile(new URL('../src/components/Notifications.tsx', import.meta.url), 'utf8')
  assert.ok(notifications.indexOf('direct-message-access-status') < notifications.indexOf('className="direct-message-list"'))
})

test('message list refreshes individual access on messages and ignores stale responses', async () => {
  const text = await readFile(new URL('../src/components/Lobby.tsx', import.meta.url), 'utf8')
  const tree = ts.createSourceFile('Lobby.tsx', text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  function find(node) {
    if (ts.isCallExpression(node) && node.expression.getText(tree) === 'useEffect' &&
        node.getText(tree).includes('togetherly:message-access-refresh')) return node.arguments[0]
    return ts.forEachChild(node, find)
  }
  const effect = find(tree)
  assert.ok(effect)
  const js = ts.transpileModule(`return (${effect.getText(tree)})()`, {
    compilerOptions: { target: ts.ScriptTarget.ES2022 },
  }).outputText
  const run = new Function('accountId', 'activeTab', 'goldEnabled', 'friendIds', 'window', 'getMessageAccess',
    'setMessageAccesses', 'setMessageAccessClock', js)
  const pending = []
  let state = null
  const window = new EventTarget()
  window.setInterval = () => 1
  window.clearInterval = () => {}
  const cleanup = run('me', 'messages', true, 'a,b', window,
    (id) => new Promise((resolve, reject) => pending.push({ id, resolve, reject })),
    (update) => { state = update(state) }, () => {})
  assert.deepEqual(pending.map(({ id }) => id), ['a', 'b'])
  const message = new Event('togetherly:direct-message')
  Object.defineProperty(message, 'detail', { value: { fromAccountId: 'me', toAccountId: 'a' } })
  window.dispatchEvent(message)
  assert.deepEqual(pending.map(({ id }) => id), ['a', 'b', 'a'])
  pending[2].resolve({ active: true, price: 5, expiresAt: 60_000 })
  pending[0].resolve({ active: false, price: 5, expiresAt: null })
  pending[1].reject(new Error('Bağlantı hatası'))
  await setImmediate()
  assert.equal(state.entries.a.access.active, true)
  assert.equal(state.entries.b.error, 'Bağlantı hatası')
  cleanup()
  window.dispatchEvent(message)
  assert.equal(pending.length, 3)
})

function harness({ access = { active: true, price: 0, durationMinutes: null }, post } = {}) {
  const storage = new Map([[api.AUTH_TOKEN_KEY, 'session']])
  const sends = []
  const confirmations = []
  Object.defineProperty(globalThis, 'crypto', { configurable: true, value: webcrypto })
  globalThis.localStorage = {
    getItem: (key) => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, value),
    removeItem: (key) => storage.delete(key),
  }
  globalThis.window = {
    confirm: (message) => { confirmations.push(message); return true },
    dispatchEvent() {},
  }
  globalThis.fetch = async (path, init) => {
    if (path === '/api/auth/me') return Response.json({ id: 'me' })
    if (path === '/api/wallet') return Response.json({ balance: 100 })
    if (path === '/api/messages/friend/access') return Response.json(access)
    if (path === '/api/messages/friend' && init?.method === 'POST') {
      const body = JSON.parse(init.body)
      sends.push(body)
      return post ? post(body, sends.length) : Response.json({ id: body.operationId, text: body.text })
    }
    throw new Error(`Unexpected request: ${path}`)
  }
  return { storage, sends, confirmations }
}

test('a failed message does not block different text, and retrying the original retains its operation ID', async () => {
  const h = harness({
    post: (body, attempt) => {
      if (attempt === 1) throw new TypeError('Connection lost')
      return Response.json({ id: body.operationId, text: body.text })
    },
  })
  await assert.rejects(api.sendDirectMessage('friend', 'First message'), /Connection lost/)
  const originalId = h.sends[0].operationId
  assert.equal((await api.sendDirectMessage('friend', 'Different message')).text, 'Different message')
  assert.notEqual(h.sends[1].operationId, originalId)
  await api.sendDirectMessage('friend', 'First message')
  assert.equal(h.sends[2].operationId, originalId)
  assert.equal(h.storage.size, 2, 'only the session and installation ID remain after both requests are acknowledged')
})

test('legacy pending messages do not block new text and retain their confirmed paid terms on retry', async () => {
  const h = harness({ access: { active: false, price: 7, durationMinutes: 60 } })
  const legacyKey = `togetherly:social-operation:me:direct-messages:${hash('friend')}`
  h.storage.set(legacyKey, JSON.stringify({
    operationId: 'original-paid-operation',
    fingerprint: hash('Original message'),
    expectedPrice: 3,
    expectedDurationMinutes: 30,
    confirmStart: true,
  }))
  await api.sendDirectMessage('friend', 'New message')
  assert.equal(h.sends[0].text, 'New message')
  assert.equal(h.sends[0].expectedPrice, 7)
  assert.ok(h.storage.has(legacyKey), 'an unresolved legacy operation must not be discarded')
  await api.sendDirectMessage('friend', 'Original message')
  assert.equal(h.sends[1].operationId, 'original-paid-operation')
  assert.equal(h.sends[1].expectedPrice, 3)
  assert.equal(h.sends[1].expectedDurationMinutes, 30)
  assert.equal(h.confirmations.length, 1, 'the pending paid operation is not confirmed or charged as a new request')
  assert.equal(h.storage.size, 2)
})

test('sending identical text again after success creates a new message, not a replay', async () => {
  const h = harness()
  await api.sendDirectMessage('friend', 'Hello')
  await api.sendDirectMessage('friend', 'Hello')
  assert.notEqual(h.sends[0].operationId, h.sends[1].operationId)
})

test('server rejections are still shown and a definitive rejection can be retried with a fresh operation', async () => {
  const h = harness({
    post: (body, attempt) => attempt === 1
      ? Response.json({ detail: 'Insufficient funds' }, { status: 402 })
      : Response.json({ id: body.operationId, text: body.text }),
  })
  await assert.rejects(api.sendDirectMessage('friend', 'Hello'),
    (error) => error instanceof api.ApiError && error.status === 402 && error.message === 'Insufficient funds')
  await api.sendDirectMessage('friend', 'Hello')
  assert.notEqual(h.sends[0].operationId, h.sends[1].operationId)
})
