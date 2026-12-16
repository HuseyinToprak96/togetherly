import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import vm from 'node:vm'
import ts from 'typescript'

const moduleUrl = (source) => `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`
const api = moduleUrl(`
  export const AUTH_TOKEN_KEY = 'token'
  export const getPushConfiguration = () => globalThis.pushApi.configuration()
  export const savePushSubscription = (value) => globalThis.pushApi.save(value)
  export const deletePushSubscription = (endpoint) => globalThis.pushApi.remove(endpoint)
`)
const source = await readFile(new URL('../src/lib/deviceNotifications.ts', import.meta.url), 'utf8')
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText.replace("from './api'", `from '${api}'`)
const notifications = await import(moduleUrl(compiled))
const workerSource = await readFile(new URL('../public/message-notifications-sw.js', import.meta.url), 'utf8')

function installBrowser({ ios = false, installed = true, permission = 'granted', subscribed = false } = {}) {
  const calls = []
  let token = 'session-1'
  const subscription = {
    endpoint: 'https://web.push.apple.com/test',
    toJSON: () => ({ endpoint: 'https://web.push.apple.com/test', keys: { p256dh: 'public', auth: 'auth' } }),
    unsubscribe: async () => { calls.push('unsubscribe'); return true },
  }
  const manager = {
    getSubscription: async () => subscribed ? subscription : null,
    subscribe: async (options) => { calls.push(['subscribe', options]); return subscription },
  }
  const registration = { pushManager: manager }
  globalThis.pushApi = {
    configuration: async () => ({ enabled: true, publicKey: Buffer.from([4, ...Array(64).fill(1)]).toString('base64url') }),
    save: async (value) => { calls.push(['save', value]) },
    remove: async (endpoint) => { calls.push(['remove', endpoint]) },
  }
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: {
    userAgent: ios ? 'iPhone' : 'Chrome', platform: '', maxTouchPoints: 0,
    serviceWorker: { register: async () => registration, ready: Promise.resolve(registration) },
  } })
  globalThis.window = { Notification: {}, PushManager: {}, isSecureContext: true, matchMedia: () => ({ matches: installed }) }
  globalThis.Notification = { permission }
  globalThis.localStorage = { getItem: () => token }
  return { calls, subscription, manager, registration, switchSession() { token = 'session-2' } }
}

test('iPhone requires the installed Home Screen app, and unsupported or insecure browsers are excluded', () => {
  installBrowser({ ios: true, installed: false })
  assert.equal(notifications.browserNotificationsAvailable(), false)
  installBrowser({ ios: true })
  assert.equal(notifications.browserNotificationsAvailable(), true)
  window.isSecureContext = false
  assert.equal(notifications.browserNotificationsAvailable(), false)
  installBrowser()
  delete window.PushManager
  assert.equal(notifications.browserNotificationsAvailable(), false)
})

test('subscribe is invoked synchronously on the user gesture, then persisted; server errors propagate', async () => {
  const { calls } = installBrowser()
  const prepared = await notifications.preparePushNotifications('session-1')
  const enabling = notifications.enablePushNotifications(prepared, 'session-1')
  assert.equal(calls[0][0], 'subscribe')
  assert.equal(calls[0][1].userVisibleOnly, true)
  assert.equal(calls[0][1].applicationServerKey.length, 65)
  await enabling
  assert.equal(calls[1][0], 'save')
  pushApi.save = async () => { throw new Error('registration failed') }
  await assert.rejects(notifications.enablePushNotifications(prepared, 'session-1'), /registration failed/)
})

test('an account change while subscription permission is pending cannot bind it to a different account', async () => {
  const browser = installBrowser()
  const prepared = await notifications.preparePushNotifications('session-1')
  browser.manager.subscribe = async () => {
    browser.switchSession()
    return browser.subscription
  }
  await assert.rejects(notifications.enablePushNotifications(prepared, 'session-1'), /Oturum değişti/)
  assert.equal(browser.calls.length, 0)
})

test('existing subscriptions rebind to the current session without another permission prompt', async () => {
  const { calls } = installBrowser({ subscribed: true })
  const prepared = await notifications.preparePushNotifications('session-1')
  assert.equal(await notifications.syncPushSubscription(prepared, 'session-1'), true)
  assert.equal(calls.length, 1)
  assert.equal(calls[0][0], 'save')
  Notification.permission = 'denied'
  assert.equal(await notifications.syncPushSubscription(prepared, 'session-1'), false)
  assert.equal(calls.length, 1)
})

test('disabling removes server delivery before unsubscribing and surfaces device failures', async () => {
  const browser = installBrowser({ subscribed: true })
  const prepared = await notifications.preparePushNotifications('session-1')
  await notifications.disablePushNotifications(prepared, 'session-1')
  assert.deepEqual(browser.calls.map((call) => typeof call === 'string' ? call : call[0]), ['remove', 'unsubscribe'])
  browser.subscription.unsubscribe = async () => false
  await assert.rejects(notifications.disablePushNotifications(prepared, 'session-1'), /cihaz aboneliği/)
})

test('disabled server configuration and malformed keys are not presented as ready', async () => {
  installBrowser()
  pushApi.configuration = async () => ({ enabled: false })
  await assert.rejects(notifications.preparePushNotifications('session-1'), /sunucuda kapalı/)
  pushApi.configuration = async () => ({ enabled: true, publicKey: 'AA' })
  await assert.rejects(notifications.preparePushNotifications('session-1'), /anahtarı geçersiz/)
})

function worker(clients = []) {
  const handlers = {}
  const shown = []
  const opened = []
  const errors = []
  const self = {
    location: { origin: 'https://mimo.test' },
    addEventListener: (name, callback) => { handlers[name] = callback },
    registration: { showNotification: async (title, options) => { shown.push({ title, options }) } },
    clients: { matchAll: async () => clients, openWindow: async (url) => { opened.push(url) } },
  }
  vm.runInNewContext(workerSource, { self, URL, console: { error: (...args) => errors.push(args) } })
  const dispatch = async (name, value) => {
    let task
    handlers[name]({ ...value, waitUntil(promise) { task = promise } })
    await task
  }
  const click = (data) => dispatch('notificationclick', { notification: { data, close() {} } })
  return { shown, opened, errors, dispatch, click }
}

test('a server push displays a real device notification with no open app window', async () => {
  const app = worker()
  await app.dispatch('push', { data: { json: () => ({
    title: 'MIMO · Yeni mesaj', body: 'Yeni bir mesajın var.', tag: 'message:1',
    url: '/?messageFrom=friend-1&senderName=Ay%C5%9Fe',
  }) } })
  assert.equal(app.shown[0].title, 'MIMO · Yeni mesaj')
  assert.equal(app.shown[0].options.tag, 'message:1')
  await app.click(app.shown[0].options.data)
  const url = new URL(app.opened[0])
  assert.equal(url.origin, 'https://mimo.test')
  assert.equal(url.searchParams.get('messageFrom'), 'friend-1')
  assert.equal(url.searchParams.get('senderName'), 'Ayşe')
})

test('a server push is suppressed while an app window is visible', async () => {
  const app = worker([{ visibilityState: 'visible', focused: true }])
  await app.dispatch('push', { data: { json: () => ({
    title: 'MIMO · Yeni mesaj', body: 'Yeni bir mesajın var.', tag: 'message:1',
  }) } })
  assert.equal(app.shown.length, 0)
})

test('a server push still displays when an existing app window is hidden', async () => {
  const app = worker([{ visibilityState: 'hidden', focused: false }])
  await app.dispatch('push', { data: { json: () => ({
    title: 'MIMO · Yeni mesaj', body: 'Yeni bir mesajın var.', tag: 'message:1',
  }) } })
  assert.equal(app.shown.length, 1)
})

test('a click focuses an existing app and opens the conversation without navigating away from a room', async () => {
  let focused = false
  let posted
  const app = worker([{ focused: false, postMessage(data) { posted = data }, async focus() { focused = true } }])
  await app.click({ url: '/?messageFrom=friend-1&senderName=Ay%C5%9Fe' })
  assert.equal(focused, true)
  assert.equal(posted.type, 'open-direct-message')
  assert.equal(posted.friendId, 'friend-1')
  assert.equal(posted.friendName, 'Ayşe')
  assert.equal(app.opened.length, 0)
})

test('external notification links are blocked; generic notifications open the notification panel', async () => {
  const closed = worker()
  await closed.click({ url: 'https://untrusted.invalid/steal' })
  assert.equal(closed.opened[0], 'https://mimo.test/?notifications=1')
  let posted
  const open = worker([{ focused: true, postMessage(data) { posted = data }, async focus() {} }])
  await open.click({})
  assert.equal(posted.type, 'open-notifications')
})

test('malformed push payloads are reported and still produce a visible notification on iOS', async () => {
  const app = worker()
  await app.dispatch('push', { data: { json() { throw new SyntaxError('invalid JSON') } } })
  assert.equal(app.errors.length, 1)
  assert.match(app.shown[0].options.body, /okunamadı/)
})
