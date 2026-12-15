import { AUTH_TOKEN_KEY, deletePushSubscription, getPushConfiguration, savePushSubscription } from './api'

export function browserNotificationsAvailable() {
  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  const installed = window.matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches ||
    ('standalone' in navigator && navigator.standalone === true)
  return (!ios || installed) && 'Notification' in window && 'serviceWorker' in navigator &&
    'PushManager' in window && window.isSecureContext
}

export async function registerMessageNotifications() {
  await navigator.serviceWorker.register('/message-notifications-sw.js', { updateViaCache: 'none' })
  return navigator.serviceWorker.ready
}

export type PreparedPush = { registration: ServiceWorkerRegistration; applicationServerKey: Uint8Array<ArrayBuffer> }

function checkSession(sessionToken: string) {
  if (localStorage.getItem(AUTH_TOKEN_KEY) !== sessionToken)
    throw new Error('Oturum değişti. Bildirim ayarını yeniden aç.')
}

export async function preparePushNotifications(sessionToken: string): Promise<PreparedPush> {
  const [configuration, registration] = await Promise.all([getPushConfiguration(), registerMessageNotifications()])
  checkSession(sessionToken)
  if (!configuration.enabled || !configuration.publicKey)
    throw new Error('Telefon bildirimleri sunucuda kapalı.')
  const encoded = configuration.publicKey.replace(/-/g, '+').replace(/_/g, '/')
  const raw = atob(encoded.padEnd(Math.ceil(encoded.length / 4) * 4, '='))
  const applicationServerKey = Uint8Array.from(raw, (character) => character.charCodeAt(0))
  if (applicationServerKey.length !== 65 || applicationServerKey[0] !== 4)
    throw new Error('Sunucunun bildirim anahtarı geçersiz.')
  return { registration, applicationServerKey }
}

export async function syncPushSubscription(prepared: PreparedPush, sessionToken: string) {
  const subscription = await prepared.registration.pushManager.getSubscription()
  checkSession(sessionToken)
  if (subscription && Notification.permission === 'granted')
    await savePushSubscription(subscription.toJSON())
  checkSession(sessionToken)
  return Boolean(subscription && Notification.permission === 'granted')
}

export async function enablePushNotifications(prepared: PreparedPush, sessionToken: string) {
  checkSession(sessionToken)
  // subscribe prompts for permission itself, before the first await consumes iOS user activation.
  const subscription = await prepared.registration.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: prepared.applicationServerKey,
  })
  checkSession(sessionToken)
  await savePushSubscription(subscription.toJSON())
  checkSession(sessionToken)
}

export async function disablePushNotifications(prepared: PreparedPush, sessionToken: string) {
  const subscription = await prepared.registration.pushManager.getSubscription()
  checkSession(sessionToken)
  if (!subscription) return
  await deletePushSubscription(subscription.endpoint)
  checkSession(sessionToken)
  if (!await subscription.unsubscribe())
    throw new Error('Sunucuda bildirimler kapatıldı fakat cihaz aboneliği kaldırılamadı. Tekrar dene.')
}
