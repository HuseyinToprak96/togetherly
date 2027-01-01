import { TransientError } from './TransientError'
import { useEffect, useState } from 'react'
import { getAdminOperationTariffs, getAdminSocialTariffs, getDailyRoomUsageLimits, getFriendRequestLimit, getGifts, getPairRoomDurations, getRoomCardSettings, getRoomPollSettings, getSocialFeatures, getUsernameChangePolicy, getWelcomePopup, setDailyRoomUsageLimits, setFriendRequestLimit, setGifts, setOperationTariffs, setPairRoomDurations, setRoomCardSettings, setRoomPollSettings, setSocialFeature, setSocialTariff, setUsernameChangePolicy, setWelcomePopup, type GiftTariff, type NotificationFeatureId, type OperationTariffs, type PairRoomDurationSettings as PairDurationSettings, type RoomCreationFeatureId, type RoomFeatureId, type SocialFeatureId, type SocialFeatures, type SocialTariffs, type UsernameChangePolicy, type WelcomePopupSettings } from '../lib/api'

const SOCIAL_FEATURES: { id: SocialFeatureId; name: string }[] = [
  { id: 'private-calls', name: 'Bire bir arama' },
  { id: 'pokes', name: 'Dürtme' },
  { id: 'direct-messages', name: 'Özel mesajlaşma' },
  { id: 'group-messages', name: 'Grup mesajlaşma' },
  { id: 'friend-requests', name: 'Arkadaşlık istekleri' },
]

const ROOM_FEATURES: { id: RoomFeatureId; name: string }[] = [
  { id: 'room-lock', name: 'Oda kilitleme' },
  { id: 'screen-share', name: 'Ekran paylaşımı' },
]
const ROOM_CREATION_FEATURES: { id: RoomCreationFeatureId; name: string }[] = [
  { id: 'public-room-creation', name: 'Herkese açık oda oluşturma' },
  { id: 'pair-room-creation', name: 'İkili oda oluşturma' },
]

const NOTIFICATION_FEATURES: { id: NotificationFeatureId; name: string }[] = [
  { id: 'notify-friend-requests', name: 'Arkadaşlık istekleri' },
  { id: 'notify-room-invites', name: 'Oda davetleri ve ikili oda açılışları' },
  { id: 'notify-friend-public-rooms', name: 'Arkadaşların herkese açık oda açması' },
  { id: 'notify-room-arrivals', name: 'Özel odaya katılımlar' },
  { id: 'notify-friend-pokes', name: 'Dürtmeler' },
  { id: 'notify-missed-calls', name: 'Cevapsız aramalar' },
  { id: 'notify-direct-messages', name: 'Yeni özel mesajlar' },
]

const OPERATION_PRICES: { id: keyof OperationTariffs; name: string }[] = [
  { id: 'camera', name: 'Aramada kamera açma' },
  { id: 'callInvitation', name: 'Aramaya kişi ekleme' },
  { id: 'voiceEntry', name: 'Ücretsiz hak sonrası sese çıkma' },
  { id: 'timeExtension', name: 'Ücretsiz hak sonrası süre uzatma' },
  { id: 'memberTimeExtension', name: 'Başkasının süresini uzatma' },
  { id: 'roomCreation', name: 'Herkese açık oda oluşturma' },
  { id: 'privateRoomCreation', name: 'İki kişilik oda oluşturma' },
  { id: 'privateYouTube', name: 'İki kişilik odada YouTube' },
  { id: 'privateElementParkour', name: 'İki kişilik odada İkili Element Parkuru' },
  { id: 'privateBackgammon', name: 'İki kişilik odada Tavla' },
  { id: 'privateMemoryMatch', name: 'İki kişilik odada Eşini Bul' },
  { id: 'privateTaboo', name: 'İki kişilik odada Tabu' },
  { id: 'privateOkey101', name: 'Özel odada Eşli 101 Okey açma' },
  { id: 'privateBatak', name: 'Özel grup odasında Eşli Batak' },
  { id: 'privatePisti', name: 'Özel grup odasında Eşli Pişti' },
  { id: 'privateDrawGuess', name: 'Özel grup odasında Çiz & Tahmin Et' },
  { id: 'privateTeamQuiz', name: 'Özel grup odasında Takım Bilgi Yarışı' },
  { id: 'privateTeamLudo', name: 'Özel grup odasında Takım Ludo' },
  { id: 'privateWordChain', name: 'Özel grup odasında Kelime Zinciri' },
  { id: 'okey101Flag', name: 'Takım oyunu eşleşme bayrağı gönderme' },
  { id: 'okey101Match', name: '101 Okey eşleşme ücreti · oyuncu başı' },
]

function PairRoomDurationSettings() {
  const [values, setValues] = useState({ shortHours: '', shortPrice: '', longHours: '', longPrice: '' })
  const [loaded, setLoaded] = useState(false)
  const [busy, setBusy] = useState(false)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const apply = (settings: PairDurationSettings) => {
    setValues({ shortHours: String(settings.short.hours), shortPrice: String(settings.short.price),
      longHours: String(settings.long.hours), longPrice: String(settings.long.price) })
    setLoaded(true); setError(null)
  }
  const load = async () => {
    try { apply(await getPairRoomDurations()) }
    catch (e) { setError(e instanceof Error ? e.message : 'İkili oda süreleri alınamadı.') }
  }
  useEffect(() => {
    let active = true
    void getPairRoomDurations().then((settings) => { if (active) apply(settings) })
      .catch((e: unknown) => { if (active) setError(e instanceof Error ? e.message : 'İkili oda süreleri alınamadı.') })
    return () => { active = false }
  }, [])
  const save = async () => {
    const shortHours = Number(values.shortHours), longHours = Number(values.longHours)
    const shortPrice = Number(values.shortPrice), longPrice = Number(values.longPrice)
    if (Object.values(values).some((value) => value === '') ||
      ![shortHours, longHours, shortPrice, longPrice].every(Number.isInteger) ||
      shortHours < 1 || longHours > 720 || shortHours >= longHours ||
      shortPrice < 0 || shortPrice > 1000000 || longPrice < 0 || longPrice > 1000000) {
      setError('Süreler 1-720 saat, ücretler 0-1000000 altın arasında olmalı ve uzun süre kısa süreden fazla olmalı.')
      return
    }
    setBusy(true); setSaved(false); setError(null)
    try {
      apply(await setPairRoomDurations({ short: { hours: shortHours, price: shortPrice }, long: { hours: longHours, price: longPrice } }))
      setSaved(true)
    } catch (e) { setError(e instanceof Error ? e.message : 'İkili oda süreleri kaydedilemedi.') }
    finally { setBusy(false) }
  }
  return <section className="admin-section">
    <h2>İki kişilik oda süresi ve ücreti</h2>
    <p className="account-empty">Ayar değişiklikleri yeni odalarda geçerlidir; açık odaların süreleri ve ücretleri değişmez.</p>
    {error && <p className="form-error" role="alert">{error}</p>}
    {!loaded ? <button type="button" className="secondary-button" onClick={() => void load()}>Tekrar dene</button> : <>
      {([
        ['shortHours', 'Kısa seçenek · süre (saat)', 1, 720], ['shortPrice', 'Kısa seçenek · ücret (altın)', 0, 1000000],
        ['longHours', 'Uzun seçenek · süre (saat)', 1, 720], ['longPrice', 'Uzun seçenek · ücret (altın)', 0, 1000000],
      ] as const).map(([key, label, min, max]) => <div className="admin-social-tariff" key={key}>
        <label htmlFor={`pair-duration-${key}`}>{label}</label>
        <input id={`pair-duration-${key}`} type="number" min={min} max={max} step="1" value={values[key]} disabled={busy}
          onChange={(event) => { setSaved(false); setValues((current) => ({ ...current, [key]: event.target.value })) }} />
      </div>)}
      <button type="button" className="secondary-button" disabled={busy} onClick={() => void save()}>{busy ? 'Kaydediliyor…' : 'Kaydet'}</button>
      {saved && <p role="status">İkili oda süreleri kaydedildi.</p>}
    </>}
  </section>
}

function RoomPollSettings() {
  const [enabled, setEnabled] = useState(true)
  const [duration, setDuration] = useState('30')
  const [loaded, setLoaded] = useState(false)
  const [busy, setBusy] = useState(false)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const apply = (settings: Awaited<ReturnType<typeof getRoomPollSettings>>) => {
    setEnabled(settings.enabled); setDuration(String(settings.durationSeconds)); setLoaded(true); setError(null)
  }
  const load = async () => {
    try {
      apply(await getRoomPollSettings())
    } catch (e) { setError(e instanceof Error ? e.message : 'Anket ayarları alınamadı.') }
  }
  useEffect(() => {
    let active = true
    void getRoomPollSettings().then((settings) => {
      if (active) apply(settings)
    }).catch((e: unknown) => { if (active) setError(e instanceof Error ? e.message : 'Anket ayarları alınamadı.') })
    return () => { active = false }
  }, [])
  const save = async () => {
    const seconds = Number(duration)
    if (!duration || !Number.isInteger(seconds) || seconds < 5 || seconds > 3600) {
      setError('Anket süresi 5 ile 3600 saniye arasında bir tam sayı olmalı.')
      return
    }
    setBusy(true); setError(null); setSaved(false)
    try {
      const settings = await setRoomPollSettings({ enabled, durationSeconds: seconds })
      setEnabled(settings.enabled); setDuration(String(settings.durationSeconds)); setSaved(true)
    } catch (e) { setError(e instanceof Error ? e.message : 'Anket ayarları kaydedilemedi.') }
    finally { setBusy(false) }
  }
  return <section className="admin-section">
    <h2>Oda anketleri</h2>
    <p className="account-empty">Kapatıldığında devam eden anketler de sona erer. Yeni süre sonraki anketlerde uygulanır.</p>
    {error && <p className="form-error" role="alert">{error}</p>}
    {!loaded ? <button type="button" className="secondary-button" onClick={() => void load()}>Tekrar dene</button> : <>
      <label><input type="checkbox" checked={enabled} disabled={busy} onChange={(event) => { setEnabled(event.target.checked); setSaved(false) }} /> Anketler açık</label>
      <div className="admin-social-tariff"><label htmlFor="room-poll-duration">Anket süresi (saniye)</label>
        <input id="room-poll-duration" type="number" min="5" max="3600" step="1" value={duration} disabled={busy} onChange={(event) => { setDuration(event.target.value); setSaved(false) }} />
      </div>
      <button type="button" className="secondary-button" disabled={busy} onClick={() => void save()}>{busy ? 'Kaydediliyor…' : 'Kaydet'}</button>
      {saved && <p role="status">Anket ayarları kaydedildi.</p>}
    </>}
  </section>
}

function FriendRequestLimitSettings() {
  const [value, setValue] = useState('')
  const [loaded, setLoaded] = useState(false)
  const [busy, setBusy] = useState(false)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const apply = (settings: Awaited<ReturnType<typeof getFriendRequestLimit>>) => {
    setValue(String(settings.dailyLimit)); setLoaded(true)
  }
  const load = async () => {
    setError(null)
    try { apply(await getFriendRequestLimit()) }
    catch (e) { setError(e instanceof Error ? e.message : 'Arkadaşlık hakkı ayarı alınamadı.') }
  }
  useEffect(() => {
    let active = true
    void getFriendRequestLimit().then((settings) => {
      if (active) apply(settings)
    }).catch((e: unknown) => { if (active) setError(e instanceof Error ? e.message : 'Arkadaşlık hakkı ayarı alınamadı.') })
    return () => { active = false }
  }, [])
  const save = async () => {
    const limit = value === '' ? NaN : Number(value)
    if (!Number.isInteger(limit) || limit < 0 || limit > 10000) {
      setError('Günlük hak sayısı 0 ile 10000 arasında bir tam sayı olmalı.')
      return
    }
    setBusy(true); setError(null); setSaved(false)
    try { setValue(String((await setFriendRequestLimit(limit)).dailyLimit)); setSaved(true) }
    catch (e) { setError(e instanceof Error ? e.message : 'Arkadaşlık hakkı ayarı kaydedilemedi.') }
    finally { setBusy(false) }
  }
  return <section className="admin-section">
    <h2>Günlük arkadaş ekleme hakkı</h2>
    <p className="account-empty">Ücretsiz haklar bittikten sonra arkadaşlık isteği ücreti uygulanır. Ücret 0 ise kullanım sınırsızdır. Botlar hak kullanmaz.</p>
    {error && <p className="form-error" role="alert">{error}</p>}
    {!loaded ? <button type="button" className="secondary-button" onClick={() => void load()}>Tekrar dene</button> : <>
      <div className="admin-social-tariff">
        <label htmlFor="daily-friend-request-limit">Günlük ücretsiz istek sayısı</label>
        <input id="daily-friend-request-limit" type="number" min="0" max="10000" step="1" value={value} disabled={busy}
          onChange={(event) => { setValue(event.target.value); setSaved(false) }} />
      </div>
      <button type="button" className="secondary-button" disabled={busy} onClick={() => void save()}>{busy ? 'Kaydediliyor…' : 'Kaydet'}</button>
      {saved && <p role="status">Arkadaşlık hakkı ayarı kaydedildi.</p>}
    </>}
  </section>
}

function DailyRoomUsageLimitSettings() {
  const [values, setValues] = useState({ voiceJoins: '10', timeExtensions: '5' })
  const [loaded, setLoaded] = useState(false)
  const [busy, setBusy] = useState(false)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const apply = (limits: Awaited<ReturnType<typeof getDailyRoomUsageLimits>>) => {
    setValues({ voiceJoins: String(limits.voiceJoins), timeExtensions: String(limits.timeExtensions) })
    setLoaded(true)
  }
  const load = async () => {
    setError(null)
    try {
      apply(await getDailyRoomUsageLimits())
    }
    catch (e) { setError(e instanceof Error ? e.message : 'Günlük oda kullanım hakları alınamadı.') }
  }
  useEffect(() => {
    let active = true
    void getDailyRoomUsageLimits().then((limits) => {
      if (active) apply(limits)
    }).catch((e: unknown) => { if (active) setError(e instanceof Error ? e.message : 'Günlük oda kullanım hakları alınamadı.') })
    return () => { active = false }
  }, [])
  const save = async () => {
    const limits = { voiceJoins: Number(values.voiceJoins), timeExtensions: Number(values.timeExtensions) }
    if ([values.voiceJoins, values.timeExtensions].some((value) => value === '') ||
      [limits.voiceJoins, limits.timeExtensions].some((value) =>
        !Number.isInteger(value) || value < 0 || value > 10000)) {
      setError('Günlük haklar 0 ile 10000 arasında tam sayı olmalı.')
      return
    }
    setBusy(true); setError(null); setSaved(false)
    try {
      const savedLimits = await setDailyRoomUsageLimits(limits)
      setValues({ voiceJoins: String(savedLimits.voiceJoins), timeExtensions: String(savedLimits.timeExtensions) })
      setSaved(true)
    }
    catch (e) { setError(e instanceof Error ? e.message : 'Günlük oda kullanım hakları kaydedilemedi.') }
    finally { setBusy(false) }
  }
  return <section className="admin-section">
    <h2>Günlük oda kullanım hakları</h2>
    <p className="account-empty">Ücretsiz sese çıkış ve süre uzatma haklarını belirler. Haklar bittikten sonra ilgili altın ücreti uygulanır. Ücret 0 ise kullanım ücretsiz devam eder. Varsayılanlar sırasıyla 10 ve 5’tir.</p>
    {error && <p className="form-error" role="alert">{error}</p>}
    {!loaded ? <button type="button" className="secondary-button" onClick={() => void load()}>Tekrar dene</button> : <>
      <div className="admin-social-tariff">
        <label htmlFor="daily-room-voice-joins">Günlük ücretsiz sese çıkış hakkı</label>
        <input id="daily-room-voice-joins" type="number" min="0" max="10000" step="1" value={values.voiceJoins}
          disabled={busy} onChange={(event) => {
            setValues((current) => ({ ...current, voiceJoins: event.target.value }))
            setSaved(false)
          }} />
      </div>
      <div className="admin-social-tariff">
        <label htmlFor="daily-room-time-extensions">Günlük ücretsiz süre uzatma hakkı</label>
        <input id="daily-room-time-extensions" type="number" min="0" max="10000" step="1" value={values.timeExtensions}
          disabled={busy} onChange={(event) => {
            setValues((current) => ({ ...current, timeExtensions: event.target.value }))
            setSaved(false)
          }} />
      </div>
      <button type="button" className="secondary-button" disabled={busy} onClick={() => void save()}>{busy ? 'Kaydediliyor…' : 'Kaydet'}</button>
      {saved && <p role="status">Günlük oda kullanım hakları kaydedildi.</p>}
    </>}
  </section>
}

function RoomCardSettings() {
  const [enabled, setEnabled] = useState(false)
  const [count, setCount] = useState('')
  const [freeCount, setFreeCount] = useState('')
  const [loaded, setLoaded] = useState(false)
  const [busy, setBusy] = useState(false)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const apply = (settings: Awaited<ReturnType<typeof getRoomCardSettings>>) => {
    setEnabled(settings.enabled)
    setCount(String(settings.dailyCount))
    setFreeCount(String(settings.dailyCountWithoutGold))
    setLoaded(true)
  }
  const load = async () => {
    setError(null)
    try {
      apply(await getRoomCardSettings())
    } catch (e) { setError(e instanceof Error ? e.message : 'Oda kartı ayarları alınamadı.') }
  }
  useEffect(() => {
    let active = true
    void getRoomCardSettings().then((settings) => {
      if (active) apply(settings)
    }).catch((e: unknown) => { if (active) setError(e instanceof Error ? e.message : 'Oda kartı ayarları alınamadı.') })
    return () => { active = false }
  }, [])
  const save = async () => {
    const dailyCount = count === '' ? NaN : Number(count)
    const dailyCountWithoutGold = freeCount === '' ? NaN : Number(freeCount)
    if (![dailyCount, dailyCountWithoutGold].every((value) => Number.isInteger(value) && value >= 0 && value <= 10000)) {
      setError('Günlük kart sayısı 0 ile 10000 arasında bir tam sayı olmalı.')
      return
    }
    setBusy(true)
    setError(null)
    setSaved(false)
    try {
      const settings = await setRoomCardSettings({ enabled, dailyCount, dailyCountWithoutGold })
      setEnabled(settings.enabled)
      setCount(String(settings.dailyCount))
      setFreeCount(String(settings.dailyCountWithoutGold))
      setSaved(true)
    } catch (e) { setError(e instanceof Error ? e.message : 'Oda kartı ayarları kaydedilemedi.') }
    finally { setBusy(false) }
  }
  return <section className="admin-section">
    <h2>Günlük oda kartları</h2>
    <p className="account-empty">Son 24 saatte aktif üyelere her gün en fazla birer kart dağıtılır. Rastgele kartlar 24 saat geçerlidir.</p>
    {error && <p className="form-error" role="alert">{error}</p>}
    {!loaded ? <button type="button" className="secondary-button" onClick={() => void load()}>Tekrar dene</button> : <>
      <label className="welcome-popup-enabled">
        <input type="checkbox" checked={enabled} disabled={busy} onChange={(event) => { setEnabled(event.target.checked); setSaved(false) }} />
        <span>Kart dağıtımı açık</span>
      </label>
      <div className="admin-social-tariff">
        <label htmlFor="daily-room-card-count">Altın açıkken günlük kart sayısı</label>
        <input id="daily-room-card-count" type="number" min="0" max="10000" step="1" value={count} disabled={busy}
          onChange={(event) => { setCount(event.target.value); setSaved(false) }} />
      </div>
      <div className="admin-social-tariff">
        <label htmlFor="daily-free-room-card-count">Altın kapalıyken günlük kart sayısı</label>
        <input id="daily-free-room-card-count" type="number" min="0" max="10000" step="1" value={freeCount} disabled={busy}
          onChange={(event) => { setFreeCount(event.target.value); setSaved(false) }} />
      </div>
      <button type="button" className="secondary-button" disabled={busy} onClick={() => void save()}>{busy ? 'Kaydediliyor…' : 'Kaydet'}</button>
      {saved && <p role="status">Oda kartı ayarları kaydedildi.</p>}
    </>}
  </section>
}

function OperationTariffSettings() {
  const [values, setValues] = useState<Partial<Record<keyof OperationTariffs, string>>>({})
  const [loaded, setLoaded] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)
  const apply = (prices: OperationTariffs) => {
    setValues(Object.fromEntries(OPERATION_PRICES.map(({ id }) => [id, String(prices[id])])))
    setLoaded(true)
  }
  const load = async () => {
    setError(null)
    try {
      apply(await getAdminOperationTariffs())
    } catch (e) { setError(e instanceof Error ? e.message : 'İşlem ücretleri alınamadı.') }
  }
  useEffect(() => {
    let active = true
    void getAdminOperationTariffs().then((prices) => {
      if (active) apply(prices)
    }).catch((e: unknown) => { if (active) setError(e instanceof Error ? e.message : 'İşlem ücretleri alınamadı.') })
    return () => { active = false }
  }, [])
  const save = async () => {
    const prices = Object.fromEntries(OPERATION_PRICES.map(({ id }) => [id, values[id] === '' || values[id] === undefined ? NaN : Number(values[id])]))
    if (OPERATION_PRICES.some(({ id }) => !Number.isInteger(prices[id]) || prices[id] < 0 || prices[id] > 1000000)) {
      setError('Her ücret 0 ile 1000000 arasında bir tam sayı olmalı.')
      return
    }
    const tariffs: OperationTariffs = {
      camera: prices.camera, callInvitation: prices.callInvitation, voiceEntry: prices.voiceEntry,
      timeExtension: prices.timeExtension, memberTimeExtension: prices.memberTimeExtension, roomCreation: prices.roomCreation,
      privateRoomCreation: prices.privateRoomCreation, privateYouTube: prices.privateYouTube,
      privateElementParkour: prices.privateElementParkour, privateBackgammon: prices.privateBackgammon,
      privateMemoryMatch: prices.privateMemoryMatch, privateTaboo: prices.privateTaboo,
      privateOkey101: prices.privateOkey101, okey101Flag: prices.okey101Flag, okey101Match: prices.okey101Match,
      privateBatak: prices.privateBatak, privatePisti: prices.privatePisti, privateDrawGuess: prices.privateDrawGuess,
      privateTeamQuiz: prices.privateTeamQuiz, privateTeamLudo: prices.privateTeamLudo, privateWordChain: prices.privateWordChain,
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
    <p className="account-empty">İki kişilik oda etkinlikleri ve özel grup takım oyunları oda başına yalnızca bir kez ücretlendirilir.</p>
    {error && <TransientError message={error}><p className="form-error">{error}</p></TransientError>}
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

function WelcomePopupSettings() {
  const [settings, setSettings] = useState<WelcomePopupSettings | null>(null)
  const [enabled, setEnabled] = useState(true)
  const [title, setTitle] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)

  const applySettings = (value: WelcomePopupSettings) => {
    setSettings(value)
    setEnabled(value.enabled)
    setTitle(value.title)
    setMessage(value.message)
  }

  const load = async () => {
    setError(null)
    try { applySettings(await getWelcomePopup()) }
    catch (e) { setError(e instanceof Error ? e.message : 'Açılış bilgilendirmesi alınamadı.') }
  }

  useEffect(() => {
    let active = true
    void getWelcomePopup().then((value) => {
      if (active) applySettings(value)
    }).catch((e: unknown) => { if (active) setError(e instanceof Error ? e.message : 'Açılış bilgilendirmesi alınamadı.') })
    return () => { active = false }
  }, [])

  const save = async () => {
    const cleanTitle = title.trim()
    const cleanMessage = message.trim()
    if (cleanTitle.length < 1 || cleanTitle.length > 120) {
      setError('Başlık 1–120 karakter arasında olmalı.')
      return
    }
    if (cleanMessage.length < 1 || cleanMessage.length > 2000) {
      setError('Bilgilendirme metni 1–2000 karakter arasında olmalı.')
      return
    }
    setBusy(true)
    setError(null)
    setSaved(false)
    try {
      applySettings(await setWelcomePopup({ enabled, title: cleanTitle, message: cleanMessage }))
      setSaved(true)
      window.dispatchEvent(new Event('togetherly:welcome-popup-changed'))
    } catch (e) { setError(e instanceof Error ? e.message : 'Açılış bilgilendirmesi kaydedilemedi.') }
    finally { setBusy(false) }
  }

  const remove = async () => {
    setBusy(true)
    setError(null)
    setSaved(false)
    try {
      applySettings(await setWelcomePopup({ enabled: false, title: title.trim() || 'Togetherly', message: message.trim() || 'Togetherly test uygulamasıdır.' }))
      setSaved(true)
      window.dispatchEvent(new Event('togetherly:welcome-popup-changed'))
    } catch (e) { setError(e instanceof Error ? e.message : 'Açılış bilgilendirmesi kaldırılmadı.') }
    finally { setBusy(false) }
  }

  return <section className="admin-section">
    <h2>Açılış bilgilendirmesi</h2>
    <p className="account-empty">Uygulama ilk açıldığında gösterilen bilgilendirme penceresini düzenleyebilir veya kaldırabilirsin.</p>
    {error && <TransientError message={error}><p className="form-error" role="alert">{error}</p></TransientError>}
    {!settings ? (
      error ? <button className="secondary-button" onClick={() => void load()}>Tekrar dene</button> : <p className="account-empty">Yükleniyor…</p>
    ) : <div className="welcome-popup-settings">
      <label>
        <span>Başlık</span>
        <input value={title} maxLength={120} disabled={busy} onChange={(event) => { setSaved(false); setTitle(event.target.value) }} />
      </label>
      <label>
        <span>Bilgilendirme metni</span>
        <textarea value={message} maxLength={2000} rows={5} disabled={busy} onChange={(event) => { setSaved(false); setMessage(event.target.value) }} />
      </label>
      <label className="welcome-popup-enabled">
        <input type="checkbox" checked={enabled} disabled={busy} onChange={(event) => { setSaved(false); setEnabled(event.target.checked) }} />
        <span>Uygulama açılışında göster</span>
      </label>
      <div className="welcome-popup-actions">
        <button type="button" className="secondary-button" disabled={busy} onClick={() => void save()}>
          {busy ? 'Kaydediliyor…' : 'Bilgilendirmeyi kaydet'}
        </button>
        {settings.enabled && <button type="button" className="ghost-button" disabled={busy} onClick={() => void remove()}>
          Bilgilendirmeyi kaldır
        </button>}
      </div>
      {saved && <p role="status">Açılış bilgilendirmesi kaydedildi.</p>}
    </div>}
  </section>
}

function GiftSettings() {
  const [gifts, setGiftDrafts] = useState<(Omit<GiftTariff, 'amount' | 'fee'> & { amount: string; fee: string })[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)
  const setDrafts = (items: GiftTariff[]) => setGiftDrafts(items.map((gift) => ({ ...gift, amount: String(gift.amount), fee: String(gift.fee) })))
  const load = async () => {
    setError(null)
    try { setDrafts(await getGifts()) }
    catch (e) { setError(e instanceof Error ? e.message : 'Hediyeler alınamadı.') }
  }
  useEffect(() => {
    let active = true
    void getGifts().then((items) => { if (active) setDrafts(items) })
      .catch((e: unknown) => { if (active) setError(e instanceof Error ? e.message : 'Hediyeler alınamadı.') })
    return () => { active = false }
  }, [])
  const save = async () => {
    if (!gifts) return
    const values = gifts.map((gift) => ({
      ...gift,
      amount: gift.amount === '' ? NaN : Number(gift.amount),
      fee: gift.fee === '' ? NaN : Number(gift.fee),
    }))
    if (values.some(({ amount, fee }) => !Number.isInteger(amount) || amount < 1 || amount > 1000000 ||
      !Number.isInteger(fee) || fee < 0 || fee >= amount)) {
      setError('Hediye tutarı 1–1000000 arası, kesinti ise 0 ile tutardan küçük bir tam sayı olmalı.')
      return
    }
    setBusy(true)
    setError(null)
    setSaved(false)
    try {
      setDrafts(await setGifts(values))
      setSaved(true)
      window.dispatchEvent(new Event('togetherly:social-features-changed'))
    } catch (e) { setError(e instanceof Error ? e.message : 'Hediyeler kaydedilemedi.') }
    finally { setBusy(false) }
  }
  return <section className="admin-section">
    <h2>Hediye ücretleri</h2>
    <p className="account-empty">Her hediyenin tutarını ve alıcıya aktarılmadan önce kesilecek altını belirle. Altın kapalıyken de ayarlar saklanır.</p>
    {error && <TransientError message={error}><p className="form-error" role="alert">{error}</p></TransientError>}
    {!gifts ? <button className="secondary-button" onClick={() => void load()}>Tekrar dene</button> : <>
      {gifts.map((gift) => <div className="admin-gift-tariff" key={gift.id}>
        <strong>{gift.name}</strong>
        {(['amount', 'fee'] as const).map((field) => <label key={field}>
          {field === 'amount' ? 'Tutar' : 'Kesinti'} (altın)
          <input type="number" min={field === 'amount' ? '1' : '0'} max="1000000" step="1" value={gift[field]}
            aria-label={`${gift.name} ${field === 'amount' ? 'tutar' : 'kesinti'} (altın)`}
            disabled={busy} onChange={(event) => {
              const value = event.target.value
              setSaved(false)
              setGiftDrafts((current) => current?.map((item) => item.id === gift.id ? { ...item, [field]: value } : item) ?? null)
            }} />
        </label>)}
      </div>)}
      <button type="button" className="secondary-button" disabled={busy} onClick={() => void save()}>{busy ? 'Kaydediliyor…' : 'Hediyeleri kaydet'}</button>
      {saved && <p role="status">Hediye ücretleri kaydedildi.</p>}
    </>}
  </section>
}

function UsernameChangePolicySettings() {
  const [policy, setPolicy] = useState<UsernameChangePolicy>({ cooldownHours: 0, inappropriatePrice: 0 })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)
  useEffect(() => {
    let active = true
    getUsernameChangePolicy()
      .then((value) => { if (active) setPolicy(value) })
      .catch((reason: unknown) => { if (active) setError(reason instanceof Error ? reason.message : 'Kullanıcı adı ayarları alınamadı.') })
    return () => { active = false }
  }, [])
  const save = async () => {
    if (!Number.isInteger(policy.cooldownHours) || policy.cooldownHours < 0 || policy.cooldownHours > 87600 ||
        !Number.isInteger(policy.inappropriatePrice) || policy.inappropriatePrice < 0 || policy.inappropriatePrice > 1000000) {
      setError('Süre 0 ile 87600 saat, ücret 0 ile 1000000 altın arasında olmalı.')
      return
    }
    setBusy(true)
    setError(null)
    setSaved(false)
    try {
      setPolicy(await setUsernameChangePolicy(policy))
      setSaved(true)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Kullanıcı adı ayarları kaydedilemedi.')
    } finally { setBusy(false) }
  }
  return <section className="admin-section">
    <h2>Kullanıcı adı değişikliği</h2>
    <p className="account-empty">Uygunsuz değişiklikte kullanıcıya Uygunsuz + 5 haneli sayı atanır. Süre dolmadan tekrar değişiklikte ayrı ücret uygulanır.</p>
    {error && <TransientError message={error}><p className="form-error">{error}</p></TransientError>}
    <div className="admin-social-tariff">
      <label htmlFor="username-change-cooldown">Değiştirme bekleme süresi (saat)</label>
      <input id="username-change-cooldown" type="number" min="0" max="87600" step="1" value={policy.cooldownHours}
        onChange={(event) => { setSaved(false); setPolicy((current) => ({ ...current, cooldownHours: Number(event.target.value) })) }} />
      <label htmlFor="username-inappropriate-price">Uygunsuz isim için erken değişiklik ücreti (altın)</label>
      <input id="username-inappropriate-price" type="number" min="0" max="1000000" step="1" value={policy.inappropriatePrice}
        onChange={(event) => { setSaved(false); setPolicy((current) => ({ ...current, inappropriatePrice: Number(event.target.value) })) }} />
    </div>
    <button type="button" className="secondary-button" disabled={busy} onClick={() => void save()}>
      {busy ? 'Kaydediliyor…' : 'Ayarları kaydet'}
    </button>
    {saved && <p role="status">Kullanıcı adı ayarları kaydedildi.</p>}
  </section>
}

export function AdminSocialFeatures() {
  const [features, setFeatures] = useState<SocialFeatures | null>(null)
  const [prices, setPrices] = useState<Partial<Record<SocialFeatureId, string>>>({})
  const [durations, setDurations] = useState<Partial<Record<SocialFeatureId, string>>>({})
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<SocialFeatureId | RoomFeatureId | RoomCreationFeatureId | NotificationFeatureId | 'gold' | 'gold-purchase' | null>(null)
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
  const toggle = async (id: SocialFeatureId | RoomFeatureId | RoomCreationFeatureId | NotificationFeatureId | 'gold' | 'gold-purchase', enabled: boolean) => {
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
    <WelcomePopupSettings />
    <section className="admin-section">
      <h2>Altın özelliği</h2>
      <p className="account-empty">Kapalıyken altın ücretleri uygulanmaz; public grup odası açmak için kart gerekir. Tarifeler saklanır ve altın açılınca uygulanır. Geçici özel avatarlar varsayılana döner.</p>
      {features && <button type="button" className="secondary-button" disabled={busy !== null}
        onClick={() => void toggle('gold', !features.gold)}>
        {busy === 'gold' ? 'Kaydediliyor…' : features.gold ? 'Altını kapat' : 'Altını aç'}
      </button>}
      {features && <div className="admin-item">
        <div className="owned-room-info"><strong>Altın satın alma</strong><small>{features['gold-purchase'] ? 'Açık' : 'Kapalı'}</small></div>
        <button type="button" className="secondary-button" disabled={busy !== null}
          aria-label={`Altın satın alma ${features['gold-purchase'] ? 'kapat' : 'aç'}`}
          onClick={() => void toggle('gold-purchase', !features['gold-purchase'])}>
          {busy === 'gold-purchase' ? 'Kaydediliyor…' : features['gold-purchase'] ? 'Kapat' : 'Aç'}
        </button>
      </div>}
    </section>
    <FriendRequestLimitSettings />
    <DailyRoomUsageLimitSettings />
    <PairRoomDurationSettings />
    <RoomPollSettings />
    <RoomCardSettings />
    <section className="admin-section">
      <h2>Oda oluşturma</h2>
      <p className="account-empty">Kapatılan oda türünde yeni oda açılamaz; mevcut odalar etkilenmez.</p>
      {features && ROOM_CREATION_FEATURES.map(({ id, name }) => (
        <article className="admin-item" key={id}>
          <div className="owned-room-info"><strong>{name}</strong><small>{features[id] ? 'Açık' : 'Kapalı'}</small></div>
          <button type="button" className="secondary-button" disabled={busy !== null}
            aria-label={`${name} ${features[id] ? 'kapat' : 'aç'}`} onClick={() => void toggle(id, !features[id])}>
            {busy === id ? 'Kaydediliyor…' : features[id] ? 'Kapat' : 'Aç'}
          </button>
        </article>
      ))}
    </section>
    <section className="admin-section">
      <h2>Sosyal özellikler</h2>
      <p className="account-empty">Aramayı kapatmak devam eden aramaları da sonlandırır. Özel ve grup mesajlaşmasını ayrı ayrı açıp kapatabilir, her biri için ücret ve süre belirleyebilirsin.</p>
      {error && <TransientError message={error}><p className="form-error">{error}</p></TransientError>}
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
            {(id === 'private-calls' || id === 'direct-messages' || id === 'group-messages') && <>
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
    <section className="admin-section">
      <h2>Oda özellikleri</h2>
      <p className="account-empty">Simgeleri gizlemek mevcut kilitleri veya devam eden ekran paylaşımlarını değiştirmez.</p>
      {features && ROOM_FEATURES.map(({ id, name }) => (
        <article className="admin-item" key={id}>
          <div className="owned-room-info"><strong>{name}</strong><small>{features[id] ? 'Görünür' : 'Gizli'}</small></div>
          <button type="button" className="secondary-button" disabled={busy !== null}
            aria-label={`${name} ${features[id] ? 'gizle' : 'göster'}`}
            onClick={() => void toggle(id, !features[id])}>
            {busy === id ? 'Kaydediliyor…' : features[id] ? 'Gizle' : 'Göster'}
          </button>
        </article>
      ))}
    </section>
    <section className="admin-section">
      <h2>Bildirimler</h2>
      <p className="account-empty">Kapalı bildirimler gönderilmez ve bildirimler alanında gösterilmez; ilgili özellikler kullanılmaya devam eder.</p>
      {features && NOTIFICATION_FEATURES.map(({ id, name }) => (
        <article className="admin-item" key={id}>
          <div className="owned-room-info"><strong>{name}</strong><small>{features[id] ? 'Açık' : 'Kapalı'}</small></div>
          <button type="button" className="secondary-button" disabled={busy !== null}
            aria-label={`${name} bildirimini ${features[id] ? 'kapat' : 'aç'}`}
            onClick={() => void toggle(id, !features[id])}>
            {busy === id ? 'Kaydediliyor…' : features[id] ? 'Kapat' : 'Aç'}
          </button>
        </article>
      ))}
    </section>
    <UsernameChangePolicySettings />
    <OperationTariffSettings />
    <GiftSettings />
    </>
  )
}
