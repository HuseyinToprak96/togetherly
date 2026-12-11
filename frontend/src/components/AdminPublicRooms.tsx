import { useEffect, useState, type FormEvent } from 'react'
import { createAdminPublicRoom, getAdminPublicRooms, getGameVisibility, setAdminPublicRoomClosed, setAdminPublicRoomMicrophoneMode, setAdminPublicRoomSeats, type AdminPublicRoom } from '../lib/api'
import { GAMES } from '../lib/games'
import { RoomSeats } from './RoomSeats'

export function AdminPublicRooms() {
  const [rooms, setRooms] = useState<AdminPublicRoom[] | null>(null)
  const [name, setName] = useState('')
  const [seatCount, setSeatCount] = useState(10)
  const [seatsRequired, setSeatsRequired] = useState(true)
  const [activity, setActivity] = useState<'chat' | 'game' | 'youtube'>('chat')
  const [game, setGame] = useState('backgammon')
  const [gameVisibility, setGameVisibility] = useState<Record<string, boolean> | null>(null)
  const [preview, setPreview] = useState(false)
  const [seatDrafts, setSeatDrafts] = useState<Record<string, number>>({})
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)

  const load = async () => {
    setError(null)
    try { setRooms(await getAdminPublicRooms()); setSeatDrafts({}) }
    catch (e) { setError(e instanceof Error ? e.message : 'Public odalar alınamadı.') }
  }
  useEffect(() => {
    let active = true
    getAdminPublicRooms().then((result) => { if (active) setRooms(result) })
      .catch((e: unknown) => { if (active) setError(e instanceof Error ? e.message : 'Public odalar alınamadı.') })
    getGameVisibility().then((result) => { if (active) setGameVisibility(result) })
      .catch((e: unknown) => { if (active) setError(e instanceof Error ? e.message : 'Oyunlar alınamadı.') })
    return () => { active = false }
  }, [])

  const showPreview = (event: FormEvent) => {
    event.preventDefault()
    if (!name.trim()) {
      setError('Oda adı boş olamaz.')
      return
    }
    const minimumSeats = activity === 'game' && game === 'taboo' ? 4 : 2
    if (!Number.isInteger(seatCount) || seatCount < minimumSeats || seatCount > 20) {
      setError(`Ses koltuğu sayısı ${minimumSeats} ile 20 arasında olmalı.`)
      return
    }
    if (activity === 'game' && !gameVisibility?.[game]) {
      setError('Oyun odası oluşturmak için kullanılabilir bir oyun seç.')
      return
    }
    setError(null)
    setPreview(true)
  }
  const create = async () => {
    setBusy('create')
    setError(null)
    setMessage(null)
    try {
      const room = await createAdminPublicRoom(name.trim(), seatCount, seatsRequired, activity, activity === 'game' ? game : undefined)
      setRooms((current) => [...(current ?? []), room].sort((a, b) => a.name.localeCompare(b.name, 'tr')))
      setName('')
      setSeatCount(10)
      setSeatsRequired(true)
      setActivity('chat')
      setGame('backgammon')
      setPreview(false)
      setMessage('Public oda oluşturuldu.')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Public oda oluşturulamadı.')
    } finally { setBusy(null) }
  }

  const changeMicrophoneMode = async (room: AdminPublicRoom, required: boolean) => {
    setBusy(room.id)
    setError(null)
    setMessage(null)
    try {
      await setAdminPublicRoomMicrophoneMode(room.id, required)
      setRooms((current) => current?.map((item) => item.id === room.id ? { ...item, seatsRequired: required, occupiedSeats: 0 } : item) ?? null)
      setMessage('Ses modu güncellendi.')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Ses modu değiştirilemedi.')
    } finally { setBusy(null) }
  }

  const saveSeats = async (room: AdminPublicRoom) => {
    const count = seatDrafts[room.id] ?? room.seatCount
    if (!Number.isInteger(count) || count < 2 || count > 20) {
      setError('Ses koltuğu sayısı 2 ile 20 arasında olmalı.')
      return
    }
    setBusy(room.id)
    setError(null)
    setMessage(null)
    try {
      await setAdminPublicRoomSeats(room.id, count)
      setRooms((current) => current?.map((item) => item.id === room.id ? { ...item, seatCount: count } : item) ?? null)
      setMessage('Ses koltuğu sayısı güncellendi.')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Ses koltuğu sayısı değiştirilemedi.')
    } finally { setBusy(null) }
  }

  const toggle = async (room: AdminPublicRoom) => {
    if (!room.isClosed && !window.confirm(`${room.name} kapatılacak ve odadaki kullanıcılar çıkarılacak. Devam edilsin mi?`)) return
    setBusy(room.id)
    setError(null)
    setMessage(null)
    try {
      await setAdminPublicRoomClosed(room.id, !room.isClosed)
      setRooms((current) => current?.map((item) => item.id === room.id ? { ...item, isClosed: !room.isClosed, memberCount: 0, occupiedSeats: 0 } : item) ?? null)
      setMessage(room.isClosed ? 'Oda yeniden açıldı.' : 'Oda kapatıldı.')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Oda durumu değiştirilemedi.')
    } finally { setBusy(null) }
  }

  return (
    <section className="admin-section">
      <h2>Public odalar</h2>
      <p className="account-empty">Eklediğin odalar kapatılana kadar açık kalır. Kapattığın odaları yeniden açabilirsin.</p>
      {!preview ? (
        <form className="account-form" onSubmit={showPreview}>
          <label>Public oda adı<input maxLength={60} required value={name} onChange={(event) => setName(event.target.value)} placeholder="Yeni oda adı" /></label>
          <label>Oda türü<select value={activity} onChange={(event) => {
            const selected = event.target.value as typeof activity
            setActivity(selected)
            if (selected === 'game') setSeatsRequired(true)
          }}><option value="chat">Sohbet</option><option value="game">Oyun</option><option value="youtube">YouTube</option></select></label>
          {activity === 'game' && (
            <label>Oyun<select value={game} onChange={(event) => setGame(event.target.value)}>
              {GAMES.filter((item) => item.id !== 'element-parkour' && gameVisibility?.[item.id]).map((item) => (
                <option key={item.id} value={item.id}>{item.name}</option>
              ))}
            </select></label>
          )}
          {activity === 'game' && <p className="account-empty">{game === 'taboo'
            ? 'En az 4 koltuk gerekir. Oyuna yalnızca dolu koltuklardaki çift sayıda oyuncu katılır.'
            : 'Yalnızca koltukta oturan iki oyuncu oyuna katılabilir; diğerleri dinleyici olur.'}</p>}
          <label>Ses modu<select value={seatsRequired ? 'seats' : 'everyone'} disabled={activity === 'game'} onChange={(event) => setSeatsRequired(event.target.value === 'seats')}><option value="seats">Yalnızca koltuktakiler konuşabilir</option><option value="everyone">Herkes konuşabilir</option></select></label>
          {seatsRequired && <label>Ses koltuğu sayısı<input type="number" min={activity === 'game' && game === 'taboo' ? 4 : 2} max="20" required value={seatCount} onChange={(event) => setSeatCount(Number(event.target.value))} /></label>}
          <button className="secondary-button" disabled={busy !== null || !rooms}>Odayı önizle</button>
        </form>
      ) : (
        <div className="admin-room-preview">
          <p className="eyebrow">ODA ÖNİZLEMESİ · HENÜZ OLUŞTURULMADI</p>
          <h3>{name.trim()}</h3>
          <p className="account-empty">Odada olanlar: Henüz katılımcı yok.</p>
          {seatsRequired ? <><RoomSeats seatCount={seatCount} members={[]} /><p className="account-empty">Koltuk almayanlar dinleyici olarak katılır ve sohbete yazabilir.</p></> : <p className="account-empty">Odaya giren herkes mikrofonunu açabilir.</p>}
          {activity === 'game' ? <div className="admin-preview-chat"><strong>{GAMES.find((item) => item.id === game)?.name}</strong><small>{game === 'taboo'
            ? 'Dolu koltuklardaki çift sayıda oyuncu iki takıma ayrılır.'
            : 'Koltukta oturan iki oyuncu oynayabilir.'}</small></div>
            : activity === 'youtube' ? <div className="admin-preview-chat"><strong>YouTube</strong><small>Odadakiler videoları senkron izleyebilir.</small></div>
              : <div className="admin-preview-chat"><strong>Sohbet</strong><small>Mesajlar burada gösterilir.</small></div>}
          <div className="admin-item-actions">
            <button type="button" className="secondary-button" disabled={busy !== null} onClick={() => setPreview(false)}>Düzenle</button>
            <button type="button" className="primary-button" disabled={busy !== null} onClick={() => void create()}>{busy === 'create' ? 'Oluşturuluyor…' : 'Onayla ve oluştur'}</button>
          </div>
        </div>
      )}
      {message && <p className="social-message">{message}</p>}
      {error && <p className="form-error">{error}</p>}
      {!rooms ? (
        error ? <button className="secondary-button" onClick={() => void load()}>Tekrar dene</button> : <p className="account-empty">Odalar yükleniyor…</p>
      ) : (
        <>
          <button type="button" className="ghost-button" disabled={busy !== null} onClick={() => void load()}>Listeyi yenile</button>
          {rooms.length === 0 && <p className="account-empty">Henüz public oda yok.</p>}
          {rooms.map((room) => (
            <article className="admin-item" key={room.id}>
              <div className="owned-room-info">
                <strong>{room.name}</strong>
                <small>{room.isClosed ? 'Kapalı' : `Açık · ${room.memberCount} kişi`} · Kod: {room.joinCode} · {room.activeGame ? `Oyun: ${GAMES.find((item) => item.id === room.activeGame)?.name ?? room.activeGame}` : room.canUseYouTube ? 'YouTube' : 'Sohbet'} · {room.seatsRequired ? `Ses: ${room.occupiedSeats}/${room.seatCount}` : 'Herkes konuşabilir'}</small>
              </div>
              <label className="admin-seat-input">Ses modu
                <select value={room.seatsRequired ? 'seats' : 'everyone'} disabled={busy !== null}
                  onChange={(event) => void changeMicrophoneMode(room, event.target.value === 'seats')}>
                  <option value="seats">Koltuklu</option><option value="everyone">Herkes</option>
                </select>
              </label>
              {room.seatsRequired && <>
              <label className="admin-seat-input">Koltuk
                <input type="number" min="2" max="20" value={seatDrafts[room.id] ?? room.seatCount}
                  disabled={busy !== null} onChange={(event) => setSeatDrafts((current) => ({ ...current, [room.id]: Number(event.target.value) }))} />
              </label>
              <button type="button" className="secondary-button" disabled={busy !== null || (seatDrafts[room.id] ?? room.seatCount) === room.seatCount}
                onClick={() => void saveSeats(room)}>Kaydet</button>
              </>}
              <button type="button" className="secondary-button" disabled={busy !== null}
                onClick={() => void toggle(room)} aria-label={`${room.name} ${room.isClosed ? 'yeniden aç' : 'kapat'}`}>
                {busy === room.id ? 'Kaydediliyor…' : room.isClosed ? 'Yeniden aç' : 'Kapat'}
              </button>
            </article>
          ))}
        </>
      )}
    </section>
  )
}
