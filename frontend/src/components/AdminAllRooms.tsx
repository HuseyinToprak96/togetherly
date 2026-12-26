import { TransientError } from './TransientError'
import { useEffect, useState } from 'react'
import { closeAdminRoom, getAdminRooms, markAdminRoomInappropriate, type AdminManagedRoom } from '../lib/api'

type Props = { onEnterRoom: (joinCode: string) => Promise<boolean> }

const roomTypeLabel: Record<AdminManagedRoom['roomType'], string> = {
  public: 'Public oda',
  group: 'Herkese açık özel oda',
  bot: 'Bot odası',
  private: 'Kişisel özel oda',
  pair: 'İkili özel oda',
}

export function AdminAllRooms({ onEnterRoom }: Props) {
  const [rooms, setRooms] = useState<AdminManagedRoom[] | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)

  const load = async () => {
    setError(null)
    try { setRooms(await getAdminRooms()) }
    catch (e) { setError(e instanceof Error ? e.message : 'Odalar alınamadı.') }
  }

  useEffect(() => {
    let active = true
    void getAdminRooms().then((result) => { if (active) setRooms(result) })
      .catch((e: unknown) => { if (active) setError(e instanceof Error ? e.message : 'Odalar alınamadı.') })
    return () => { active = false }
  }, [])

  const closeRoom = async (room: AdminManagedRoom) => {
    if (!window.confirm(`${room.name} kapatılacak ve odadaki kullanıcılar çıkarılacak. Devam edilsin mi?`)) return
    setBusy(room.id)
    setError(null)
    setMessage(null)
    try {
      await closeAdminRoom(room.id)
      setRooms((current) => current?.filter((item) => item.id !== room.id) ?? null)
      setMessage(`${room.name} kapatıldı.`)
    } catch (e) { setError(e instanceof Error ? e.message : 'Oda kapatılamadı.') }
    finally { setBusy(null) }
  }

  const markInappropriate = async (room: AdminManagedRoom) => {
    if (room.name === 'UYGUNSUZ' ||
        !window.confirm(`${room.name} oda adı “UYGUNSUZ” olarak değiştirilecek. Devam edilsin mi?`)) return
    setBusy(room.id)
    setError(null)
    setMessage(null)
    try {
      await markAdminRoomInappropriate(room.id)
      setRooms((current) => current?.map((item) =>
        item.id === room.id ? { ...item, name: 'UYGUNSUZ' } : item) ?? null)
      setMessage(`Oda adı UYGUNSUZ olarak değiştirildi.`)
    } catch (e) { setError(e instanceof Error ? e.message : 'Oda adı değiştirilemedi.') }
    finally { setBusy(null) }
  }

  return <section className="admin-section admin-all-rooms">
    <div className="admin-public-room-list-heading">
      <div><h2>Tüm açık odalar</h2><p className="account-empty">Asıl Admin tüm oda türlerini görebilir, kilitli odalara girebilir ve odaları kapatabilir.</p></div>
      {rooms && <button type="button" className="ghost-button" disabled={busy !== null} onClick={() => void load()}>Listeyi yenile</button>}
    </div>
    <p className="account-empty">Planlı bot odalarının yeniden açılmasını istemiyorsan Bot ayarları → Özel bot odaları → Otomatik açılma seçeneğini kapat.</p>
    {message && <p className="social-message" role="status">{message}</p>}
    {error && <TransientError message={error}><p className="form-error" role="alert">{error}</p></TransientError>}
    {!rooms ? (
      error ? <button type="button" className="secondary-button" onClick={() => void load()}>Tekrar dene</button>
        : <p className="account-empty">Odalar yükleniyor…</p>
    ) : rooms.length === 0 ? <p className="account-empty">Açık oda yok.</p> : rooms.map((room) => (
      <article className="admin-item" key={room.id}>
        <div className="owned-room-info">
          <strong>{room.name}</strong>
          <small>{roomTypeLabel[room.roomType]} · {room.ownerDisplayName ? `Kurucu: ${room.ownerDisplayName} · ` : ''}{room.memberCount} kişi · {room.isLocked ? 'Kilitli' : 'Açık'}{room.ownerIsBot ? ' · Bot hesabı' : ''}</small>
        </div>
        <div className="admin-item-actions">
          <button type="button" className="secondary-button" disabled={busy !== null}
            onClick={() => void onEnterRoom(room.joinCode)}>Odaya gir</button>
          {!room.isPublic && room.name !== 'UYGUNSUZ' && (
            <button type="button" className="secondary-button" disabled={busy !== null}
              onClick={() => void markInappropriate(room)}>{busy === room.id ? 'Kaydediliyor…' : 'UYGUNSUZ yap'}</button>
          )}
          <button type="button" className="delete-room-button" disabled={busy !== null}
            onClick={() => void closeRoom(room)}>{busy === room.id ? 'Kapatılıyor…' : 'Kapat'}</button>
        </div>
      </article>
    ))}
  </section>
}
