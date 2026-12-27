import { useEffect, useState, type FormEvent } from 'react'
import {
  DEFAULT_MOBILE_APP_SETTINGS,
  getMobileAppSettings,
  setMobileAppSettings,
  type MobileAppPlatformSettings,
  type MobileAppSettings,
} from '../lib/api'
import { canEditMobileAppSettings, isSafeHttpsUrl, updateMobileAppCopy } from '../lib/mobileAppSettings'

export function AdminMobileApps() {
  const [settings, setSettings] = useState<MobileAppSettings>(DEFAULT_MOBILE_APP_SETTINGS)
  const [loaded, setLoaded] = useState(false)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [reload, setReload] = useState(0)
  const canEdit = canEditMobileAppSettings(loaded, loading, busy, loadError)

  useEffect(() => {
    let active = true
    void getMobileAppSettings().then((value) => {
      if (active) {
        setSettings(value)
        setLoaded(true)
      }
    }).catch((failure: unknown) => {
      if (active) setLoadError(failure instanceof Error ? failure.message : 'Mobil uygulama ayarları alınamadı.')
    }).finally(() => {
      if (active) setLoading(false)
    })
    return () => { active = false }
  }, [reload])

  const change = (platform: 'googlePlay' | 'appStore', field: keyof MobileAppPlatformSettings, value: string) =>
    setSettings((current) => ({
      ...current,
      [platform]: { ...current[platform], [field]: value },
    }))

  const save = async (event: FormEvent) => {
    event.preventDefault()
    const platforms = [settings.googlePlay, settings.appStore]
    if (settings.eyebrow.length > 40 ||
      !settings.heading.trim() || settings.heading.trim().length > 120 ||
      settings.description.length > 240 ||
      platforms.some(({ label, status, url }) =>
      !label.trim() || label.trim().length > 40 ||
      (status?.trim().length ?? 0) > 40 ||
      (url?.trim().length ?? 0) > 2048 ||
      !isSafeHttpsUrl(url ?? ''))) {
      setSaveError('Başlık zorunludur; metin uzunluklarını ve mağaza bağlantılarındaki HTTPS adreslerini kontrol edin.')
      return
    }

    setBusy(true)
    setSaveError(null)
    setMessage(null)
    try {
      const saved = await setMobileAppSettings({
        eyebrow: settings.eyebrow.trim(),
        heading: settings.heading.trim(),
        description: settings.description.trim(),
        googlePlay: cleanPlatform(settings.googlePlay),
        appStore: cleanPlatform(settings.appStore),
      })
      setSettings(saved)
      setMessage('Mobil uygulama mağazası ayarları kaydedildi.')
    } catch (failure) {
      setSaveError(failure instanceof Error ? failure.message : 'Ayarlar kaydedilemedi.')
    } finally {
      setBusy(false)
    }
  }

  return <section className="admin-section" aria-labelledby="admin-mobile-apps-title">
    <h2 id="admin-mobile-apps-title">Mobil uygulama tanıtımı</h2>
    <p className="account-empty">Giriş ekranındaki tanıtım metinlerini, mağaza etiketlerini, yayın durumlarını ve bağlantılarını düzenleyin. Durum metnini boş bırakarak “Yakında” satırını gizleyin; boş bağlantı mağaza rozetini bağlantısız tutar.</p>
    {loading && <p className="account-empty">Ayarlar yükleniyor…</p>}
    {loadError && <div className="form-error" role="alert">
      <p>Mağaza ayarları alınamadı: {loadError}. Mevcut ayarları güvenle korumak için düzenleme ve kaydetme kapalı.</p>
      <button type="button" className="secondary-button" disabled={loading}
        onClick={() => {
          setLoaded(false)
          setLoadError(null)
          setLoading(true)
          setReload((value) => value + 1)
        }}>Tekrar dene</button>
    </div>}
    {saveError && <p className="form-error" role="alert">{saveError}</p>}
    {message && <p className="social-message" role="status">{message}</p>}
    <form className="admin-mobile-apps-form" onSubmit={(event) => void save(event)}>
      <fieldset className="admin-mobile-app-platform admin-mobile-app-copy" disabled={!canEdit}>
        <legend>Tanıtım metinleri</legend>
        <label>Üst başlık (boş bırakarak gizle)
          <input value={settings.eyebrow} maxLength={40}
            onChange={(event) => setSettings((current) => updateMobileAppCopy(current, 'eyebrow', event.target.value))} />
        </label>
        <label>Ana başlık
          <input value={settings.heading} maxLength={120} required
            onChange={(event) => setSettings((current) => updateMobileAppCopy(current, 'heading', event.target.value))} />
        </label>
        <label>Açıklama
          <textarea value={settings.description} maxLength={240} rows={3}
            onChange={(event) => setSettings((current) => updateMobileAppCopy(current, 'description', event.target.value))} />
        </label>
      </fieldset>
      {([
        ['googlePlay', 'Google Play'],
        ['appStore', 'App Store'],
      ] as const).map(([platform, title]) => (
        <fieldset className="admin-mobile-app-platform" key={platform} disabled={!canEdit}>
          <legend>{title}</legend>
          <label>Rozet etiketi
            <input value={settings[platform].label} maxLength={40} required
              onChange={(event) => change(platform, 'label', event.target.value)} />
          </label>
          <label>Durum (boş bırakarak gizle)
            <input value={settings[platform].status ?? ''} maxLength={40} placeholder="Yakında"
              onChange={(event) => change(platform, 'status', event.target.value)} />
          </label>
          <label>Mağaza bağlantısı (HTTPS)
            <input type="url" inputMode="url" maxLength={2048} placeholder="https://…"
              value={settings[platform].url ?? ''}
              onChange={(event) => change(platform, 'url', event.target.value)} />
          </label>
        </fieldset>
      ))}
      <button type="submit" className="primary-button" disabled={!canEdit}>
        {busy ? 'Kaydediliyor…' : 'Mağaza ayarlarını kaydet'}
      </button>
    </form>
  </section>
}

function cleanPlatform(platform: MobileAppPlatformSettings): MobileAppPlatformSettings {
  return {
    label: platform.label.trim(),
    status: platform.status?.trim() || null,
    url: platform.url?.trim() || null,
  }
}
