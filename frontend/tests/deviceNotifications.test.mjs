import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import vm from 'node:vm'
import ts from 'typescript'

const source = await readFile(new URL('../src/lib/deviceNotifications.ts', import.meta.url), 'utf8')
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText
const { notifyMessageIfBackground } = await import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`)

const message = {
  id: 'message-1',
  fromAccountId: 'friend-1',
  toAccountId: 'recipient-1',
  fromDisplayName: 'Ayşe',
  text: 'Merhaba',
  createdAt: 1,
}

function installBrowser({ visible = true, focused = true, permission = 'granted', fail = false } = {}) {
  const calls = []
  const registration = {
    showNotification: async (title, options) => {
      if (fail) throw new Error('notification failed')
      calls.push({ title, options })
    },
  }
  const serviceWorker = {
    register: async () => registration,
    ready: Promise.resolve(registration),
  }
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { serviceWorker } })
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { Notification: {}, isSecureContext: true } })
  Object.defineProperty(globalThis, 'Notification', { configurable: true, value: { permission } })
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: { visibilityState: visible ? 'visible' : 'hidden', hasFocus: () => focused },
  })
  return calls
}

test('notifies only when permission is granted and the site is in the background', async () => {
  let calls = installBrowser()
  await notifyMessageIfBackground(message)
  assert.equal(calls.length, 0)

  calls = installBrowser({ visible: false })
  await notifyMessageIfBackground(message)
  assert.equal(calls.length, 1)
  assert.equal(calls[0].title, 'Yeni mesaj · Ayşe')
  assert.equal(calls[0].options.body, 'Merhaba')
  assert.deepEqual(calls[0].options.data, { friendId: 'friend-1', friendName: 'Ayşe' })

  calls = installBrowser({ focused: false })
  await notifyMessageIfBackground(message)
  assert.equal(calls.length, 1)

  calls = installBrowser({ visible: false, permission: 'denied' })
  await notifyMessageIfBackground(message)
  assert.equal(calls.length, 0)
})

test('limits message previews and propagates delivery errors', async () => {
  const calls = installBrowser({ visible: false })
  await notifyMessageIfBackground({ ...message, text: 'a'.repeat(200) })
  assert.equal(calls[0].options.body.length, 158)
  assert.ok(calls[0].options.body.endsWith('…'))
  installBrowser({ visible: false, fail: true })
  await assert.rejects(notifyMessageIfBackground(message), /notification failed/)
})

test('notification click focuses an open app and opens the sender conversation', async () => {
  let handler
  let focused = false
  let posted
  let closed = false
  const client = {
    focused: false,
    postMessage: (data) => { posted = data },
    focus: async () => { focused = true },
  }
  const self = {
    addEventListener: (_name, callback) => { handler = callback },
    clients: { matchAll: async () => [client] },
  }
  vm.runInNewContext(await readFile(new URL('../public/message-notifications-sw.js', import.meta.url), 'utf8'), { self })
  let task
  handler({
    notification: { data: { friendId: 'friend-1', friendName: 'Ayşe' }, close: () => { closed = true } },
    waitUntil: (promise) => { task = promise },
  })
  await task
  assert.equal(closed, true)
  assert.equal(focused, true)
  assert.equal(posted.type, 'open-direct-message')
  assert.equal(posted.friendId, 'friend-1')
  assert.equal(posted.friendName, 'Ayşe')
})

test('notification click opens the app when no window remains', async () => {
  let handler
  let opened
  const self = {
    addEventListener: (_name, callback) => { handler = callback },
    clients: { matchAll: async () => [], openWindow: async (url) => { opened = url } },
  }
  vm.runInNewContext(await readFile(new URL('../public/message-notifications-sw.js', import.meta.url), 'utf8'), { self })
  let task
  handler({
    notification: { data: {}, close: () => {} },
    waitUntil: (promise) => { task = promise },
  })
  await task
  assert.equal(opened, '/')
})
