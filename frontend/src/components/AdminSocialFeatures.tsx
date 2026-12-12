import { useEffect, useState } from 'react'
import { getAdminOperationTariffs, getAdminSocialTariffs, getSocialFeatures, setOperationTariffs, setSocialFeature, setSocialTariff, type OperationTariffs, type SocialFeatureId, type SocialFeatures, type SocialTariffs } from '../lib/api'

const SOCIAL_FEATURES: { id: SocialFeatureId; name: string }[] = [
  { id: 'private-calls', name: 'Bire bir arama' },
  { id: 'pokes', name: 'Dürtme' },
  { id: 'direct-messages', name: 'Özel mesajlaşma' },
  { id: 'friend-requests', name: 'Arkadaşlık istekleri' },
]

const OPERATION_PRICES: { id: keyof OperationTariffs; name: string }[] = [
  { id: 'camera', name: 'Aramada kamera açma' },
  { id: 'callInvitation', name: 'Aramaya kişi ekleme' },
  { id: 'voiceEntry', name: 'Ücretsiz hak sonrası sese çıkma' },
  { id: 'timeExtension', name: 'Ücretsiz hak sonrası süre uzatma' },
  { id: 'memberTimeExtension', name: 'Başkasının süresini uzatma' },
  { id: 'roomCreation', name: 'Oda oluşturma' },
]

function OperationTariffSettings() {
  const [values, setValues] = useState<Partial<Record<keyof OperationTariffs, string>>>({})
  const [loaded, setLoaded] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)
  const load = async () => {
    setError(null)
    try {
      const prices = await getAdminOperationTariffs()
      setValues(Object.fromEntries(OPERATION_PRICES.map(({ id }) => [id, String(prices[id])])))
      setLoaded(true)
    } catch (e) { setError(e instanceof Error ? e.message : 'İşlem ücretleri alınamadı.') }
  }
  useEffect(() => { void load() }, [])
  const save = async () => {
    const prices = Object.fromEntries(OPERATION_PRICES.map(({ id }) => [id, values[id] === '' || values[id] === undefined ? NaN : Number(values[id])]))
    if (OPERATION_PRICES.some(({ id }) => !Number.isInteger(prices[id]) || prices[id] < 0 || prices[id] > 1000000)) {
      setError('Her ücret 0 ile 1000000 arasında bir tam sayı olmalı.')
      return
    }
    const tariffs: OperationTariffs = {
      camera: prices.camera, callInvitation: prices.callInvitation, voiceEntry: prices.voiceEntry,
      timeExtension: prices.timeExtension, memberTimeExtension: prices.memberTimeExtension, roomCreation: prices.roomCreation,
    }
    setBusy(true)
    setError(null)
    setSaved(false)
    try {
      await setOperationTariffs(tariffs)
      setSaved(true)
      window.dispatchEvent(new Event('togetherly:social-features-changed'))
    } catch (e) { setError(e instanceof Error ? e.message : 'İşlem ücretleri kaydedilemedi.') }
    finally { setBusy(false) }
  }
  return <section className="admin-section">
    <h2>İşlem ücretleri</h2>
    <p className="account-empty">0 ücretsizdir. Yöneticiler bu işlemleri ücretsiz kullanır.</p>
    {error && <p className="form-error">{error}</p>}
    {!loaded ? <button className="secondary-button" onClick={() => void load()}>Tekrar dene</button> : <>
      {OPERATION_PRICES.map(({ id, name }) => <div className="admin-social-tariff" key={id}>
        <label htmlFor={`operation-price-${id}`}>{name} (altın)</label>
        <input id={`operation-price-${id}`} type="number" min="0" max="1000000" step="1" value={values[id] ?? ''}
          onChange={(event) => { setSaved(false); setValues((current) => ({ ...current, [id]: event.target.value })) }} />
      </div>)}
      <button type="button" className="secondary-button" disabled={busy} onClick={() => void save()}>{busy ? 'Kaydediliyor…' : 'Ücretleri kaydet'}</button>
      {saved && <p role="status">Ücretler kaydedildi.</p>}
    </>}
  </section>
}

export function AdminSocialFeatures() {
  const [features, setFeatures] = useState<SocialFeatures | null>(null)
  const [prices, setPrices] = useState<Partial<Record<SocialFeatureId, string>>>({})
  const [durations, setDurations] = useState<Partial<Record<SocialFeatureId, string>>>({})
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<SocialFeatureId | 'gold' | null>(null)
  const setDrafts = (tariffs: SocialTariffs) => {
    setPrices(Object.fromEntries(SOCIAL_FEATURES.map(({ id }) => [id, String(tariffs[id].price)])))
    setDurations(Object.fromEntries(SOCIAL_FEATURES.map(({ id }) => [id, tariffs[id].durationMinutes?.toString() ?? ''])))
  }
  const load = async () => {
    setError(null)
    try {
      const [settings, tariffs] = await Promise.all([getSocialFeatures(), getAdminSocialTariffs()])
      setFeatures(settings)
      setDrafts(tariffs)
    }
    catch (e) { setError(e instanceof Error ? e.message : 'Sosyal ayarlar alınamadı.') }
  }
  useEffect(() => {
    let active = true
    Promise.all([getSocialFeatures(), getAdminSocialTariffs()]).then(([result, tariffs]) => {
      if (active) {
        setFeatures(result)
        setDrafts(tariffs)
      }
    })
      .catch((e: unknown) => { if (active) setError(e instanceof Error ? e.message : 'Sosyal ayarlar alınamadı.') })
    return () => { active = false }
  }, [])
  const toggle = async (id: SocialFeatureId | 'gold', enabled: boolean) => {
    setBusy(id)
    setError(null)
    try {
      setFeatures(await setSocialFeature(id, enabled))
      window.dispatchEvent(new Event('togetherly:social-features-changed'))
    } catch (e) { setError(e instanceof Error ? e.message : 'Sosyal ayar değiştirilemedi.') }
    finally { setBusy(null) }
  }
  const saveTariff = async (id: SocialFeatureId) => {
    const priceText = prices[id] ?? ''
    const price = priceText === '' ? NaN : Number(priceText)
    const durationText = durations[id] ?? ''
    const minutes = durationText === '' ? null : Number(durationText)
    if (!Number.isInteger(price) || price < 0 || price > 1000000 ||
        (minutes !== null && (!Number.isInteger(minutes) || minutes < 1 || minutes > 43200))) {
      setError('Ücret 0 ile 1000000 altın, süre 1 ile 43200 dakika arasında veya sınırsız olmalı.')
      return
    }
    setBusy(id)
    setError(null)
    try {
      const result = await setSocialTariff(id, { price, durationMinutes: minutes })
      setPrices((current) => ({ ...current, [id]: String(result[id].price) }))
      setDurations((current) => ({ ...current, [id]: result[id].durationMinutes?.toString() ?? '' }))
      window.dispatchEvent(new Event('togetherly:social-features-changed'))
    } catch (e) { setError(e instanceof Error ? e.message : 'Ücret ve süre kaydedilemedi.') }
    finally { setBusy(null) }
  }
  return (
    <>
    <section className="admin-section">
      <h2>Altın özelliği</h2>
      <p className="account-empty">Kapalıyken işlemler ücretsizdir; aşağıdaki tarifeler saklanır ve açılınca uygulanır. Geçici özel avatarlar varsayılana döner.</p>
      {features && <button type="button" className="secondary-button" disabled={busy !== null}
        onClick={() => void toggle('gold', !features.gold)}>
        {busy === 'gold' ? 'Kaydediliyor…' : features.gold ? 'Altını kapat' : 'Altını aç'}
      </button>}
    </section>
    <section className="admin-section">
      <h2>Sosyal özellikler</h2>
      <p className="account-empty">Aramayı kapatmak devam eden aramaları da sonlandırır. Mesajlar ve istekler görüntülenmeye devam eder.</p>
      {error && <p className="form-error">{error}</p>}
      {!features ? (
        error ? <button className="secondary-button" onClick={() => void load()}>Tekrar dene</button> : <p className="account-empty">Yükleniyor…</p>
      ) : SOCIAL_FEATURES.map(({ id, name }) => (
        <article className="admin-item" key={id}>
          <div className="owned-room-info"><strong>{name}</strong><small>{features[id] ? 'Açık' : 'Kapalı'}</small></div>
          <button type="button" className="secondary-button" disabled={busy !== null}
            aria-label={`${name} ${features[id] ? 'kapat' : 'aç'}`}
            onClick={() => void toggle(id, !features[id])}>
            {busy === id ? 'Kaydediliyor…' : features[id] ? 'Kapat' : 'Aç'}
          </button>
          <div className="admin-social-tariff">
            <label htmlFor={`social-price-${id}`}>Ücret (altın)</label>
            <input id={`social-price-${id}`} type="number" min="0" max="1000000" step="1"
              value={prices[id] ?? ''} onChange={(event) => setPrices((current) => ({ ...current, [id]: event.target.value }))} />
            {(id === 'private-calls' || id === 'direct-messages') && <>
              <label htmlFor={`social-duration-${id}`}>Süre (dakika; boş = sınırsız)</label>
              <input id={`social-duration-${id}`} type="number" min="1" max="43200" step="1"
                value={durations[id] ?? ''} onChange={(event) => setDurations((current) => ({ ...current, [id]: event.target.value }))} />
            </>}
            <button type="button" className="secondary-button" disabled={busy !== null} onClick={() => void saveTariff(id)}>
              Kaydet
            </button>
          </div>
        </article>
      ))}
    </section>
    <OperationTariffSettings />
    </>
  )
}
