import { useEffect, useState, type FormEvent } from 'react'
import { getGoldWheelSettings, setGoldWheelSettings } from '../lib/api'
import type { GoldWheelSettings } from '../lib/types'

const fields: { key: keyof GoldWheelSettings; label: string; max: number }[] = [
  { key: 'bettingSeconds', label: 'Bahis süresi (saniye)', max: 600 },
  { key: 'revealSeconds', label: 'Çarpan dağıtım süresi (saniye)', max: 600 },
  { key: 'spinSeconds', label: 'Çarkın dönme süresi (saniye)', max: 600 },
  { key: 'resultSeconds', label: 'Sonuç gösterim süresi (saniye)', max: 600 },
  { key: 'maximumBet', label: 'Tur başına en fazla altın', max: 1000000 },
  { key: 'maximumColors', label: 'En fazla renk sayısı', max: 6 },
]

export function GoldWheelSettingsForm() {
  const [settings, setSettings] = useState<GoldWheelSettings | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [saved, setSaved] = useState(false)
  const [reload, setReload] = useState(0)

  useEffect(() => {
    let active = true
    void getGoldWheelSettings().then((value) => {
      if (active) { setSettings(value); setError(null) }
    }).catch((exception: unknown) => {
      if (active) setError(exception instanceof Error ? exception.message : 'Çark ayarları yüklenemedi.')
    })
    return () => { active = false }
  }, [reload])

  const save = async (event: FormEvent) => {
    event.preventDefault()
    if (!settings) return
    setBusy(true)
    setError(null)
    setSaved(false)
    try { setSettings(await setGoldWheelSettings(settings)); setSaved(true) }
    catch (exception) { setError(exception instanceof Error ? exception.message : 'Çark ayarları kaydedilemedi.') }
    finally { setBusy(false) }
  }

  return <section aria-labelledby="gold-wheel-settings-title">
    <h3 id="gold-wheel-settings-title">Çark ayarları</h3>
    <p className="room-settings-description">Değişiklikler sonraki turda uygulanır.</p>
    {error && <p className="form-error" role="alert">{error}</p>}
    {!settings ? <button type="button" className="secondary-button" onClick={() => setReload((value) => value + 1)}>
      Ayarları tekrar yükle
    </button> : <form className="account-form" onSubmit={(event) => void save(event)}>
      {fields.map(({ key, label, max }) => <label key={key}>{label}
        <input type="number" min={1} max={max} step={1} required value={settings[key]}
          disabled={busy} onChange={(event) => {
            setSaved(false)
            setSettings({ ...settings, [key]: Number(event.target.value) })
          }} />
      </label>)}
      <button className="secondary-button" disabled={busy}>{busy ? 'Kaydediliyor…' : 'Çark ayarlarını kaydet'}</button>
      {saved && <p role="status">Ayarlar kaydedildi; sonraki turda uygulanacak.</p>}
    </form>}
  </section>
}
