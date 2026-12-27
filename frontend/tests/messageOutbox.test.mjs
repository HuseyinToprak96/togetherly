import assert from 'node:assert/strict'
import { createHash, webcrypto } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'

const compile = (source) => ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText
const url = (source) => `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`
const apiSource = (await readFile(new URL('../src/lib/api.ts', import.meta.url), 'utf8'))
  .replace('import.meta.env.VITE_API_URL', "''")
const apiUrl = url(compile(apiSource))
const api = await import(apiUrl)
const source = await readFile(new URL('../src/lib/messageOutbox.ts', import.meta.url), 'utf8')
const outbox = await import(url(compile(source).replace("'./api'", JSON.stringify(apiUrl))))

function harness() {
  const storage = new Map([[api.AUTH_TOKEN_KEY, 'token-a']])
  const window = new EventTarget()
  window.setTimeout = setTimeout
  window.clearTimeout = clearTimeout
  window.confirm = () => true
  globalThis.window = window
  Object.defineProperty(globalThis, 'crypto', { configurable: true, value: webcrypto })
  globalThis.localStorage = {
    get length() { return storage.size },
    key(index) { return [...storage.keys()][index] ?? null },
    getItem(key) { return storage.get(key) ?? null },
    setItem(key, value) { storage.set(key, value) },
    removeItem(key) { storage.delete(key) },
  }
  const access = new Map()
  const history = new Map()
  const attempts = []
  const delivered = new Map()
  let send = (body) => Response.json({ id: body.operationId, text: body.text, toAccountId: body.friendId })
  globalThis.fetch = async (path, init) => {
    const match = /^\/api\/messages\/([^/?]+)(\/access)?(?:\?.*)?$/.exec(path)
    if (!match) throw new Error(`Unexpected request: ${path}`)
    const friendId = decodeURIComponent(match[1])
    if (match[2]) {
      const value = access.get(friendId) ?? { active: true, price: 0, durationMinutes: null }
      return typeof value === 'function' ? value() : Response.json(value)
    }
    if (init?.method !== 'POST') {
      const value = history.get(friendId) ?? { messages: [], hasMore: false }
      return Response.json(typeof value === 'function' ? value(path) : value)
    }
    const body = { ...JSON.parse(init.body), friendId }
    attempts.push(body)
    return send(body)
  }
  return {
    storage, window, access, history, attempts, delivered,
    setSend(value) { send = value },
    async process() {
      const acknowledged = []
      await outbox.processOutbox('account-a', 'token-a', async () => true, (message) => acknowledged.push(message), () => true)
      return acknowledged
    },
  }
}

test('messages survive a lost response and replay in order with unique stable IDs', async () => {
  const h = harness()
  outbox.enqueueMessage('account-a', 'friend', 'Ada', 'aynı')
  outbox.enqueueMessage('account-a', 'friend', 'Ada', 'aynı')
  const initial = outbox.readOutbox('account-a')
  assert.notEqual(initial[0].id, initial[1].id)
  h.setSend((body) => {
    h.delivered.set(body.operationId, body.text)
    if (h.attempts.length === 1) throw new TypeError('network lost after server committed')
    return Response.json({ id: body.operationId, text: body.text, toAccountId: body.friendId })
  })
  assert.deepEqual(await h.process(), [])
  assert.equal(outbox.readOutbox('account-a').length, 2)
  assert.equal(outbox.readOutbox('account-a')[0].terms.operationId, initial[0].id)
  const sent = await h.process()
  assert.deepEqual(h.attempts.map((body) => body.operationId), [initial[0].id, initial[0].id, initial[1].id])
  assert.equal(h.delivered.size, 2)
  assert.equal(sent.length, 2)
  assert.deepEqual(outbox.readOutbox('account-a'), [])
})

test('preapproved access terms are stored with the generated operation ID', () => {
  const h = harness()
  h.access.set('friend', { active: false, price: 5, durationMinutes: 30 })
  outbox.enqueueMessage('account-a', 'friend', 'Ada', 'ilk mesaj', undefined, {
    expectedPrice: 5, expectedDurationMinutes: 30, confirmStart: true,
  })
  const [message] = outbox.readOutbox('account-a')
  assert.ok(message.id)
  assert.deepEqual(message.terms, {
    operationId: message.id, expectedPrice: 5, expectedDurationMinutes: 30, confirmStart: true,
  })
})

test('a sender that loses its cross-tab lock leaves the acknowledged operation for safe replay', async () => {
  const h = harness()
  let ownsLock = true
  h.setSend((body) => {
    ownsLock = false
    return Response.json({ id: body.operationId, toAccountId: body.friendId })
  })
  outbox.enqueueMessage('account-a', 'friend', 'Ada', 'mesaj')
  await outbox.processOutbox('account-a', 'token-a', async () => ownsLock, () => assert.fail('lost lock'), () => true)
  const pending = outbox.readOutbox('account-a')
  assert.equal(pending.length, 1)
  assert.equal(pending[0].terms.operationId, h.attempts[0].operationId)
  h.setSend((body) => Response.json({ id: body.operationId, toAccountId: body.friendId }))
  await h.process()
  assert.equal(h.attempts[1].operationId, h.attempts[0].operationId)
  assert.equal(outbox.readOutbox('account-a').length, 0)
})

test('a rejected conversation blocks its later messages but not other conversations', async () => {
  const h = harness()
  h.access.set('blocked', () => Response.json({ detail: 'Arkadaşlık sona erdi.' }, { status: 403 }))
  outbox.enqueueMessage('account-a', 'blocked', 'Ada', 'ilk')
  outbox.enqueueMessage('account-a', 'blocked', 'Ada', 'ikinci')
  outbox.enqueueMessage('account-a', 'other', 'Deniz', 'merhaba')
  await h.process()
  const pending = outbox.readOutbox('account-a')
  assert.equal(pending.length, 2)
  assert.equal(pending[0].blocked, true)
  assert.equal(pending[0].error, 'Arkadaşlık sona erdi.')
  assert.deepEqual(h.attempts.map((body) => body.friendId), ['other'])
  h.access.delete('blocked')
  outbox.retryMessage(pending[0])
  await h.process()
  assert.deepEqual(h.attempts.map((body) => body.text), ['merhaba', 'ilk', 'ikinci'])
  assert.equal(outbox.readOutbox('account-a').length, 0)
})

test('a reply already stored before its target was deleted is acknowledged without sending it twice', async () => {
  const h = harness()
  h.setSend(() => Response.json({ detail: 'Yanıtlanacak mesaj bulunamadı.' }, { status: 404 }))
  h.history.set('friend', (path) => path.includes('beforeMessageId=')
    ? { messages: [{ id: h.attempts[0].operationId, fromAccountId: 'account-a', toAccountId: 'friend', text: 'yanıt' }], hasMore: false }
    : { messages: [{ id: 'later' }], hasMore: true })
  outbox.enqueueMessage('account-a', 'friend', 'Ada', 'yanıt', 'deleted-reply-target')
  const acknowledged = await h.process()
  assert.equal(acknowledged.length, 1)
  assert.equal(h.attempts.length, 1)
  assert.equal(outbox.readOutbox('account-a').length, 0)

  h.history.set('friend', { messages: [], hasMore: false })
  outbox.enqueueMessage('account-a', 'friend', 'Ada', 'gönderilmemiş', 'deleted-reply-target')
  await h.process()
  assert.equal(outbox.readOutbox('account-a')[0].blocked, true)
})

test('paid approval and terms survive response loss, while cancellation retains the message', async () => {
  const h = harness()
  h.access.set('friend', { active: false, price: 3, durationMinutes: 30 })
  let confirmations = 0
  h.window.confirm = () => ++confirmations > 1
  outbox.enqueueMessage('account-a', 'friend', 'Ada', 'ücretli')
  await h.process()
  const blocked = outbox.readOutbox('account-a')[0]
  assert.equal(blocked.blocked, true)
  assert.equal(h.attempts.length, 0)
  outbox.retryMessage(blocked)
  h.setSend((body) => {
    if (h.attempts.length === 1) throw new TypeError('response lost')
    return Response.json({ id: body.operationId, toAccountId: body.friendId })
  })
  await h.process()
  h.access.set('friend', { active: false, price: 9, durationMinutes: 60 })
  await h.process()
  assert.equal(confirmations, 2)
  assert.equal(h.attempts[0].operationId, h.attempts[1].operationId)
  assert.equal(h.attempts[1].expectedPrice, 3)
  assert.equal(h.attempts[1].expectedDurationMinutes, 30)
  assert.equal(h.attempts[1].confirmStart, true)
})

test('a definitive terms change requires a fresh confirmation before retry', async () => {
  const h = harness()
  h.access.set('friend', { active: false, price: 3, durationMinutes: 30 })
  const prompts = []
  h.window.confirm = (text) => { prompts.push(text); return true }
  h.setSend((body) => h.attempts.length === 1
    ? Response.json({ detail: 'Mesajlaşma koşulları değişti; güncel ücreti ve süreyi kontrol et.' }, { status: 409 })
    : Response.json({ id: body.operationId, toAccountId: body.friendId }))
  outbox.enqueueMessage('account-a', 'friend', 'Ada', 'test')
  await h.process()
  const pending = outbox.readOutbox('account-a')[0]
  assert.equal(pending.blocked, true)
  assert.equal(pending.terms, undefined)
  h.access.set('friend', { active: false, price: 9, durationMinutes: 60 })
  outbox.retryMessage(pending)
  await h.process()
  assert.equal(prompts.length, 2)
  assert.equal(h.attempts[1].operationId, h.attempts[0].operationId)
  assert.equal(h.attempts[1].expectedPrice, 9)
})

test('a legacy pending operation is recovered once without merging later identical messages', async () => {
  const h = harness()
  const hash = (value) => createHash('sha256').update(value).digest('hex')
  const legacyKey = `togetherly:social-operation:account-a:direct-messages:${hash('friend')}`
  const key = `${legacyKey}:${hash('aynı')}`
  const legacyValue = JSON.stringify({
    operationId: 'legacy-id', fingerprint: hash('aynı'),
    expectedPrice: 3, expectedDurationMinutes: 30, confirmStart: true,
  })
  h.storage.set(key, legacyValue)
  h.storage.set(legacyKey, legacyValue)
  outbox.enqueueMessage('account-a', 'friend', 'Ada', 'aynı')
  outbox.enqueueMessage('account-a', 'friend', 'Ada', 'aynı')
  h.setSend((body) => {
    if (h.attempts.length === 1) throw new TypeError('response lost')
    return Response.json({ id: body.operationId, toAccountId: body.friendId })
  })
  await h.process()
  assert.equal(h.storage.has(key), true)
  assert.equal(outbox.readOutbox('account-a')[0].terms.operationId, 'legacy-id')
  await h.process()
  assert.deepEqual(h.attempts.map((body) => body.operationId).slice(0, 2), ['legacy-id', 'legacy-id'])
  assert.notEqual(h.attempts[2].operationId, 'legacy-id')
  assert.equal(h.attempts[1].expectedPrice, 3)
  assert.equal(h.storage.has(key), false)
  assert.equal(h.storage.has(legacyKey), false)
})

test('session changes, corrupt storage and quota failures do not silently send or lose messages', async () => {
  const h = harness()
  outbox.enqueueMessage('account-a', 'friend', 'Ada', 'bekleyen')
  h.access.set('friend', () => {
    localStorage.setItem(api.AUTH_TOKEN_KEY, 'token-b')
    return Response.json({ active: true, price: 0, durationMinutes: null })
  })
  await h.process()
  assert.equal(h.attempts.length, 0)
  assert.equal(outbox.readOutbox('account-a').length, 1)
  assert.deepEqual(outbox.readOutbox('account-b'), [])
  const key = [...h.storage.keys()].find((item) => item.startsWith('togetherly:message-outbox:'))
  h.storage.set(key, '{bad json')
  assert.throws(() => outbox.readOutbox('account-a'), /okunamadı/)
  assert.throws(() => outbox.enqueueMessage('account-a', 'friend', 'Ada', 'yeni'), /okunamadı/)
  h.storage.delete(key)
  localStorage.setItem = () => { throw new Error('quota exceeded') }
  assert.throws(() => outbox.enqueueMessage('account-a', 'friend', 'Ada', 'yeni'), /quota exceeded/)
})
