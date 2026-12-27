import { TransientError } from './TransientError'
import { useEffect, useRef, useState } from 'react'
import { Capacitor } from '@capacitor/core'
import { useAppName } from '../lib/appIdentity'
import {
  browserNotificationsAvailable, disablePushNotifications, enablePushNotifications,
  preparePushNotifications, syncPushSubscription, type PreparedPush,
} from '../lib/deviceNotifications'

export function PushNotificationSettings({ sessionToken }: { sessionToken: string }) {
  const appName = useAppName()
  const prepared = useRef<PreparedPush | null>(null)
  const [enabled, setEnabled] = useState(false)
  const [ready, setReady] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)
  const supported = !Capacitor.isNativePlatform() && browserNotificationsAvailable()

  useEffect(() => {
    if (!supported) return
    let active = true
    void preparePushNotifications(sessionToken).then(async (value) => {
      if (!active) return
      prepared.current = value
      const subscribed = await syncPushSubscription(value, sessionToken)
      if (active) {
        setEnabled(subscribed)
        setReady(true)
      }
    }).catch((cause: unknown) => {
      if (active) setError(cause instanceof Error ? cause.message : 'Bildirim ayarları alınamadı.')
    })
    return () => { active = false; prepared.current = null }
  }, [sessionToken, supported, attempt])

  const toggle = async () => {
    if (!prepared.current || busy) return
    setBusy(true)
    setError(null)
    try {
      if (enabled) await disablePushNotifications(prepared.current, sessionToken)
      else await enablePushNotifications(prepared.current, sessionToken)
      setEnabled(!enabled)
    } catch (cause) {
      setError(Notification.permission === 'denied'
        ? `Bildirim izni kapalı. Telefonunun veya tarayıcının bildirim ayarlarından ${appName} için izin ver.`
        : cause instanceof Error ? cause.message : 'Bildirim ayarı değiştirilemedi.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="push-notification-settings">
      <strong>Telefon bildirimleri</strong>
      {supported ? (
        <>
          <p>Mesaj ve davetler, uygulama kapalıyken de bildirim olarak gelsin. Bu cihaz için geçerlidir.</p>
          <button type="button" className="secondary-button" disabled={!ready || busy} onClick={() => void toggle()}>
            {busy ? 'Kaydediliyor…' : enabled ? 'Bu cihazda bildirimleri kapat' : 'Bildirimleri aç'}
          </button>
          {enabled && <small role="status">Bu cihazda bildirimler açık.</small>}
          {error && <TransientError message={error}><p className="form-error" role="alert">{error}</p></TransientError>}
          {!ready && error && <button type="button" className="ghost-button" onClick={() => {
            setError(null)
            setAttempt((value) => value + 1)
          }}>Tekrar dene</button>}
        </>
      ) : <p>iPhone/iPad'de iOS 16.4 veya üzerini kullan ve {appName} uygulamasını ana ekrandaki simgesinden aç. Bildirimler HTTPS ve Web Push destekleyen bir tarayıcı gerektirir.</p>}
    </div>
  )
}
