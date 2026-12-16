self.addEventListener('install', (event) => {
  event.waitUntil(self.skipWaiting())
})
self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim())
})

self.addEventListener('push', (event) => {
  let payload = {}
  try {
    payload = event.data?.json() ?? {}
  } catch (error) {
    console.error('Bildirim içeriği okunamadı.', error)
    payload = { body: 'Bildirim içeriği okunamadı. Ayrıntılar için MIMO uygulamasını aç.' }
  }
  if (typeof payload !== 'object' || payload === null) payload = {}
  const text = (value, fallback, limit) => typeof value === 'string' && value.length > 0 ? value.slice(0, limit) : fallback
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    if (windows.some((client) => client.visibilityState === 'visible')) return
    await self.registration.showNotification(text(payload.title, 'MIMO', 200), {
      body: text(payload.body, 'Yeni bir bildirimin var.', 300),
      icon: '/app-icon-192.png?v=mimo-2',
      tag: text(payload.tag, 'mimo-notification', 256),
      data: { url: notificationUrl(payload.url).href },
    })
  })())
})

function notificationUrl(value) {
  try {
    const url = new URL(typeof value === 'string' ? value : '/?notifications=1', self.location.origin)
    if (url.origin === self.location.origin && url.pathname === '/') return url
  } catch (error) {
    console.error('Bildirim adresi geçersiz.', error)
  }
  return new URL('/?notifications=1', self.location.origin)
}

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const data = event.notification.data ?? {}
  const url = notificationUrl(data.url)
  const friendId = typeof data.friendId === 'string' ? data.friendId : url.searchParams.get('messageFrom')
  const friendName = typeof data.friendName === 'string' ? data.friendName : url.searchParams.get('senderName')
  if (friendId && friendName) {
    url.searchParams.set('messageFrom', friendId)
    url.searchParams.set('senderName', friendName)
  }
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    const client = windows.find((window) => window.focused) ?? windows[0]
    if (!client) {
      await self.clients.openWindow(url.href)
      return
    }
    if (typeof friendId === 'string' && typeof friendName === 'string') {
      client.postMessage({ type: 'open-direct-message', friendId, friendName })
    } else client.postMessage({ type: 'open-notifications' })
    await client.focus()
  })())
})
