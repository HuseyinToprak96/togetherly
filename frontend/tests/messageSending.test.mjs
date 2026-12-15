import assert from 'node:assert/strict'
import { createHash, webcrypto } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'

const source = (await readFile(new URL('../src/lib/api.ts', import.meta.url), 'utf8'))
  .replace('import.meta.env.VITE_API_URL', "''")
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText
const api = await import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`)
const hash = (value) => createHash('sha256').update(value).digest('hex')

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
  assert.equal(h.storage.size, 1, 'only the session remains after both requests are acknowledged')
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
  assert.equal(h.storage.size, 1)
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
