import { TransientError } from './TransientError'
import { useEffect, useState, type FormEvent } from 'react'
import {
  closePrivateBotRoom, getPrivateBotRooms, openPrivateBotRoom, refreshPrivateBotAvatars, setPrivateBotRoomSettings, updatePrivateBotRoom,
  type PrivateBotRoomOverview, type PrivateBotRoomSettings,
} from '../lib/api'

type Counts = { speakers: number; listeners: number }

export function AdminPrivateBotRooms() {
  const [overview, setOverview] = useState<PrivateBotRoomOverview | null>(null)
  const [settings, setSettings] = useState<PrivateBotRoomSettings | null>(null)
  const [drafts, setDrafts] = useState<Record<string, Counts>>({})
  const [newRoom, setNewRoom] = useState<Counts>({ speakers: 12, listeners: 3 })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)

  const applyOverview = (result: PrivateBotRoomOverview, updateSettings: boolean) => {
    setOverview(result)
    if (updateSettings) setSettings(result.settings)
    setDrafts(Object.fromEntries(result.state.rooms.map((room) => [room.id, { speakers: room.speakers.length, listeners: room.listeners.length }])))
  }
  useEffect(() => {
    let active = true
    void getPrivateBotRooms().then((result) => { if (active) applyOverview(result, true) })
      .catch((e: unknown) => { if (active) setError(e instanceof Error ? e.message : 'Özel bot odaları alınamadı.') })
    return () => { active = false }
  }, [])

  const execute = async (action: () => Promise<unknown>, success: string, updateSettings = false) => {
    setBusy(true)
    setError(null)
    setMessage(null)
    try {
      await action()
      applyOverview(await getPrivateBotRooms(), updateSettings)
      setMessage(success)
    } catch (e) { setError(e instanceof Error ? e.message : 'İşlem tamamlanamadı.') }
    finally { setBusy(false) }
  }
  const saveSettings = (event: FormEvent) => {
    event.preventDefault()
    if (settings) void execute(() => setPrivateBotRoomSettings(settings), 'Özel bot odası ayarları kaydedildi.', true)
  }
  const setCount = (id: string, key: keyof Counts, value: number) => {
    setDrafts((current) => ({ ...current, [id]: { ...current[id], [key]: value } }))
  }

  return <section className="admin-bot-settings" aria-labelledby="private-bot-rooms-title">
    <h3 id="private-bot-rooms-title">Özel bot odaları</h3>
    <p className="account-empty">Otomatik oda açma kapalı başlar. Ayarlardan etkinleştirilirse odalar kilitli açılır ve en az bir saat açık kalır. Kapatıldığında açık bot odaları da kapatılır.</p>
    {error && <TransientError message={error}><p className="form-error" role="alert">{error}</p></TransientError>}
    {message && <p className="social-message" role="status">{message}</p>}
    {!settings || !overview ? (
      <button type="button" className="secondary-button" disabled={busy}
        onClick={() => void execute(() => getPrivateBotRooms(), 'Liste yenilendi.', true)}>Tekrar dene</button>
    ) : <>
      <form className="account-form" onSubmit={saveSettings}>
        <label><input type="checkbox" checked={settings.enabled} onChange={(event) => setSettings({ ...settings, enabled: event.target.checked })} /> Otomatik açılma</label>
        <label>En fazla oda<input type="number" min="1" max="3" required value={settings.maxRooms} onChange={(event) => setSettings({ ...settings, maxRooms: Number(event.target.value) })} /></label>
        <label>En kısa açılma aralığı (dakika)<input type="number" min="1" max="1440" required value={settings.minIntervalMinutes} onChange={(event) => setSettings({ ...settings, minIntervalMinutes: Number(event.target.value) })} /></label>
        <label>En uzun açılma aralığı (dakika)<input type="number" min={settings.minIntervalMinutes} max="1440" required value={settings.maxIntervalMinutes} onChange={(event) => setSettings({ ...settings, maxIntervalMinutes: Number(event.target.value) })} /></label>
        <label>En kısa açık kalma süresi (dakika)<input type="number" min="60" max="1440" required value={settings.minDurationMinutes} onChange={(event) => setSettings({ ...settings, minDurationMinutes: Number(event.target.value) })} /></label>
        <label>En uzun açık kalma süresi (dakika)<input type="number" min={settings.minDurationMinutes} max="1440" required value={settings.maxDurationMinutes} onChange={(event) => setSettings({ ...settings, maxDurationMinutes: Number(event.target.value) })} /></label>
        <button className="secondary-button" disabled={busy}>Ayarları kaydet</button>
      </form>
      <form className="account-form" onSubmit={(event) => {
        event.preventDefault()
        void execute(() => openPrivateBotRoom(newRoom.speakers, newRoom.listeners), 'Oda açıldı.')
      }}>
        <h4>Şimdi oda aç</h4>
        <label>Sesteki kişi sayısı<input type="number" min="8" max="20" required value={newRoom.speakers} onChange={(event) => setNewRoom({ ...newRoom, speakers: Number(event.target.value) })} /></label>
        <label>Dinleyici sayısı<input type="number" min="1" max="10" required value={newRoom.listeners} onChange={(event) => setNewRoom({ ...newRoom, listeners: Number(event.target.value) })} /></label>
        <button className="secondary-button" disabled={busy || overview.state.rooms.length >= settings.maxRooms}>Şimdi aç</button>
      </form>
      <div className="admin-bot-preview">
        <div className="account-room-heading"><h4>Açık odalar · {overview.state.rooms.length}</h4>
          <div className="account-room-actions">
            <button type="button" className="ghost-button" disabled={busy} onClick={() => void execute(() => getPrivateBotRooms(), 'Liste yenilendi.')}>Yenile</button>
            <button type="button" className="secondary-button" disabled={busy || overview.state.rooms.length === 0}
              onClick={() => void execute(() => refreshPrivateBotAvatars(), 'Bot avatarları değiştirildi.')}>
              {busy ? 'Güncelleniyor…' : 'Bot avatarlarını değiştir'}
            </button>
          </div></div>
        {overview.state.rooms.map((room) => {
          const draft = drafts[room.id] ?? { speakers: room.speakers.length, listeners: room.listeners.length }
          return <form className="admin-item" key={room.id} onSubmit={(event) => {
            event.preventDefault()
            void execute(() => updatePrivateBotRoom(room.id, draft.speakers, draft.listeners), 'Oda güncellendi.')
          }}>
            <div className="owned-room-info"><strong>{room.name}</strong><small>Kilitli · {new Date(room.closesAt).toLocaleString('tr-TR')} kapanış</small></div>
            <label>Seste<input type="number" min="8" max="20" required value={draft.speakers} onChange={(event) => setCount(room.id, 'speakers', Number(event.target.value))} /></label>
            <label>Dinleyici<input type="number" min="1" max="10" required value={draft.listeners} onChange={(event) => setCount(room.id, 'listeners', Number(event.target.value))} /></label>
            <button className="secondary-button" disabled={busy}>Güncelle</button>
            <button type="button" className="secondary-button" disabled={busy} onClick={() => void execute(() => closePrivateBotRoom(room.id), 'Oda kapatıldı.')}>Kapat</button>
          </form>
        })}
      </div>
    </>}
  </section>
}
