import type { DirectMessage } from './api'

export function browserNotificationsAvailable() {
  return 'Notification' in window && 'serviceWorker' in navigator && window.isSecureContext
}

export async function registerMessageNotifications() {
  await navigator.serviceWorker.register('/message-notifications-sw.js')
  return navigator.serviceWorker.ready
}

export async function notifyMessageIfBackground(message: DirectMessage) {
  if (
    !browserNotificationsAvailable() ||
    Notification.permission !== 'granted' ||
    (document.visibilityState === 'visible' && document.hasFocus())
  ) return

  const registration = await registerMessageNotifications()
  await registration.showNotification(`Yeni mesaj · ${message.fromDisplayName}`, {
    body: message.text.length > 160 ? `${message.text.slice(0, 157)}…` : message.text,
    icon: '/favicon.svg',
    tag: `direct-message:${message.id}`,
    data: { friendId: message.fromAccountId, friendName: message.fromDisplayName },
  })
}
