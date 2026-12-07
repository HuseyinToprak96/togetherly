self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const { friendId, friendName } = event.notification.data ?? {}
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    const client = windows.find((window) => window.focused) ?? windows[0]
    if (!client) {
      await self.clients.openWindow('/')
      return
    }
    if (typeof friendId === 'string' && typeof friendName === 'string') {
      client.postMessage({ type: 'open-direct-message', friendId, friendName })
    }
    await client.focus()
  })())
})
