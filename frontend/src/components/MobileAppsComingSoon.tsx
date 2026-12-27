import { useEffect, useState } from 'react'
import {
  DEFAULT_MOBILE_APP_SETTINGS,
  getMobileAppSettings,
  type MobileAppPlatformSettings,
  type MobileAppSettings,
} from '../lib/api'

function safeStoreUrl(value: string | null) {
  if (!value) return null
  try {
    const url = new URL(value)
    return url.protocol === 'https:' && url.hostname && !url.username && !url.password ? url.href : null
  } catch {
    return null
  }
}

function StoreBadge({ store, platform }: { store: MobileAppPlatformSettings; platform: 'google-play' | 'app-store' }) {
  const url = safeStoreUrl(store.url)
  const status = store.status?.trim()
  const contents = <>
    <span className={`mobile-app-store-icon ${platform}`} aria-hidden="true">{platform === 'google-play' ? '▶' : 'A'}</span>
    <span>
      <small>{store.label}</small>
      {status && <strong>{status}</strong>}
    </span>
  </>
  const label = status
    ? `${store.label}: ${status}. Yeni sekmede açılır.`
    : `${store.label}. Yeni sekmede açılır.`

  return url
    ? <a className="mobile-app-store-badge" role="listitem" href={url} target="_blank" rel="noopener noreferrer" aria-label={label}>{contents}</a>
    : <div className="mobile-app-store-badge" role="listitem">{contents}</div>
}

export function MobileAppsComingSoon({ settings: providedSettings }: { settings?: MobileAppSettings } = {}) {
  const [settings, setSettings] = useState(providedSettings ?? DEFAULT_MOBILE_APP_SETTINGS)
  const [loadError, setLoadError] = useState(false)
  const [reload, setReload] = useState(0)

  useEffect(() => {
    if (providedSettings) return
    let active = true
    void getMobileAppSettings().then((value) => {
      if (active) {
        setSettings(value)
        setLoadError(false)
      }
    }).catch(() => {
      if (active) setLoadError(true)
    })
    return () => { active = false }
  }, [providedSettings, reload])

  return (
    <section className="mobile-apps-coming-soon" aria-labelledby="mobile-apps-heading">
      <div className="mobile-apps-coming-soon-copy">
        {settings.eyebrow && <p className="eyebrow">{settings.eyebrow}</p>}
        <h3 id="mobile-apps-heading">{settings.heading}</h3>
        {settings.description && <p>{settings.description}</p>}
      </div>
      <div className="mobile-app-store-badges" role="list" aria-label="Mobil uygulama mağazaları">
        <StoreBadge store={settings.googlePlay} platform="google-play" />
        <StoreBadge store={settings.appStore} platform="app-store" />
      </div>
      {loadError && <p className="mobile-apps-load-error" role="alert">
        Mağaza bilgileri yüklenemedi; varsayılan tanıtım gösteriliyor.
        <button type="button" className="link-button" onClick={() => {
          setLoadError(false)
          setReload((value) => value + 1)
        }}>Tekrar dene</button>
      </p>}
    </section>
  )
}
