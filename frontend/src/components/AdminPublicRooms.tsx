import { TransientError } from './TransientError'
import { useEffect, useState, type FormEvent } from 'react'
import { createAdminPublicRoom, getAdminPublicRooms, getGameRoomAccessMembers, getGameVisibility, getGoldPartyPublicAccess, getMeetingPointAccessSettings, getMeetingPointMembers, getPublicRoomBots, refreshPublicRoomBotAvatars, setAdminPublicRoomClosed, setAdminPublicRoomDetails, setAdminPublicRoomFeatured, setAdminPublicRoomMicrophoneMode, setAdminPublicRoomSeats, setGameRoomAccess, setGoldPartyPublicAccess, setMeetingPointAccess, setMeetingPointAllUsersAccess, setPublicRoomBots, type AdminPublicRoom, type GameRoomAccessMember, type MeetingPointAccessMember, type PublicRoomBotOverview } from '../lib/api'
import { Avatar } from '../lib/Avatar'
import { GAMES } from '../lib/games'
import { RoomSeats } from './RoomSeats'
import { SeatCountSelect } from './SeatCountSelect'
import { AdminPrivateBotRooms } from './AdminPrivateBotRooms'
import { AdminAllRooms } from './AdminAllRooms'
import { AdminControlRoom } from './AdminControlRoom'
import { PUBLIC_ROOM_THEMES, publicRoomTheme } from '../lib/publicRoomThemes'

function CategoryPicker({ value, onChange, disabled, roomId }: { value: string; onChange: (value: string) => void; disabled: boolean; roomId?: string }) {
  const categories = ['', ...Object.keys(PUBLIC_ROOM_THEMES)]
  if (value && !categories.includes(value)) categories.push(value)
  return <fieldset className="admin-room-categories" disabled={disabled}>
    <legend>Kategori ve sembol</legend>
    <div className="admin-room-category-options">
      {categories.map((category) => <label key={category} className={`admin-room-category-option${value === category ? ' selected' : ''}`}>
        <input type="radio" name="category" value={category} checked={value === category} onChange={() => onChange(category)} />
        <span aria-hidden="true">{publicRoomTheme(category, roomId)?.icon ?? '☻'}</span>
        <span>{category || 'Topluluk'}</span>
      </label>)}
    </div>
  </fieldset>
}

function PublicRoomBotSettings() {
  const [settings, setSettings] = useState<PublicRoomBotOverview | null>(null)
  const [enabled, setEnabled] = useState(true)
  const [count, setCount] = useState('20')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)
  const [avatarsUpdated, setAvatarsUpdated] = useState(false)
  const load = async () => {
    setError(null)
    try {
      const result = await getPublicRoomBots()
      setSettings(result)
      setEnabled(result.enabled)
      setCount(String(result.count))
    } catch (e) { setError(e instanceof Error ? e.message : 'Bot ayarları alınamadı.') }
  }
  useEffect(() => {
    let active = true
    void getPublicRoomBots().then((result) => {
      if (!active) return
      setSettings(result)
      setEnabled(result.enabled)
      setCount(String(result.count))
    }).catch((e: unknown) => { if (active) setError(e instanceof Error ? e.message : 'Bot ayarları alınamadı.') })
    return () => { active = false }
  }, [])
  const refreshPreview = async () => {
    setError(null)
    try { setSettings(await getPublicRoomBots()) }
    catch (e) { setError(e instanceof Error ? e.message : 'Bot önizlemesi alınamadı.') }
  }
  const refreshAvatars = async () => {
    setBusy(true)
    setError(null)
    setAvatarsUpdated(false)
    try {
      setSettings(await refreshPublicRoomBotAvatars())
      setAvatarsUpdated(true)
    } catch (e) { setError(e instanceof Error ? e.message : 'Bot avatarları değiştirilemedi.') }
    finally { setBusy(false) }
  }
  const save = async (event: FormEvent) => {
    event.preventDefault()
    const value = count.trim() === '' ? NaN : Number(count)
    if (!Number.isInteger(value) || value < 0 || value > 100) {
      setError('Bot sayısı 0 ile 100 arasında bir tam sayı olmalı.')
      return
    }
    setBusy(true)
    setError(null)
    setSaved(false)
    try {
      setSettings(await setPublicRoomBots(enabled, value))
      setSaved(true)
    } catch (e) { setError(e instanceof Error ? e.message : 'Bot ayarları kaydedilemedi.') }
    finally { setBusy(false) }
  }
  return <section className="admin-bot-settings" aria-labelledby="public-bot-title">
    <h3 id="public-bot-title">Public oda botları</h3>
    <p className="account-empty">Public oda botları yalnızca dinleyicidir; odalarda 1–30 dakika kalır.</p>
    {error && <TransientError message={error}><p className="form-error" role="alert">{error}</p></TransientError>}
    {!settings ? <button type="button" className="secondary-button" onClick={() => void load()}>Tekrar dene</button> : <>
      <form className="account-form" onSubmit={(event) => void save(event)}>
        <label><input type="checkbox" checked={enabled} onChange={(event) => { setEnabled(event.target.checked); setSaved(false) }} /> Botlar açık</label>
        <label>Bot sayısı<input type="number" min="0" max="100" step="1" required value={count} onChange={(event) => { setCount(event.target.value); setSaved(false) }} /></label>
        <button className="secondary-button" disabled={busy}>{busy ? 'Kaydediliyor…' : 'Bot ayarlarını kaydet'}</button>
      </form>
      {saved && <p role="status">Bot ayarları kaydedildi.</p>}
      {avatarsUpdated && <p className="social-message" role="status">Bot avatarları değiştirildi.</p>}
      <div className="admin-bot-preview">
        <div className="account-room-heading"><h4>Aktif botlar · {settings.bots.length}</h4>
          <div className="account-room-actions">
            <button type="button" className="ghost-button" disabled={busy} onClick={() => void refreshPreview()}>Önizlemeyi yenile</button>
            <button type="button" className="secondary-button" disabled={busy || settings.bots.length === 0} onClick={() => void refreshAvatars()}>
              {busy ? 'İşleniyor…' : 'Bot avatarlarını değiştir'}
            </button>
          </div></div>
        {settings.bots.length === 0 ? <p className="account-empty">Aktif bot yok.</p> : <div className="admin-bot-list">
          {settings.bots.map((bot) => <div className="admin-bot" key={bot.id}>
            <Avatar avatarId={bot.avatarId} name={bot.displayName} /><span>{bot.displayName}</span>
          </div>)}
        </div>}
      </div>
    </>}
  </section>
}

export function AdminBotSettings() {
  return <section className="admin-section">
    <h2>Bot ayarları</h2>
    <p className="account-empty">Public oda botlarını ve özel bot odalarını buradan yönet.</p>
    <PublicRoomBotSettings />
    <AdminPrivateBotRooms />
  </section>
}

function MeetingPointAccessManager() {
  const [members, setMembers] = useState<MeetingPointAccessMember[] | null>(null)
  const [allUsers, setAllUsers] = useState(false)
  const [settingsLoaded, setSettingsLoaded] = useState(false)
  const [search, setSearch] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    let active = true
    void getMeetingPointAccessSettings().then((settings) => {
      if (active) {
        setAllUsers(settings.allUsers)
        setSettingsLoaded(true)
      }
    }).catch((e: unknown) => {
      if (active) {
        setError(e instanceof Error ? e.message : 'Buluşma Noktası erişim ayarı alınamadı.')
      }
    })
    return () => { active = false }
  }, [])
  const retrySettings = async () => {
    setBusy('allUsers')
    setError(null)
    try {
      const settings = await getMeetingPointAccessSettings()
      setAllUsers(settings.allUsers)
      setSettingsLoaded(true)
    } catch (e) { setError(e instanceof Error ? e.message : 'Buluşma Noktası erişim ayarı alınamadı.') }
    finally { setBusy(null) }
  }
  const load = async (query = '') => {
    setError(null)
    try { setMembers(await getMeetingPointMembers(query)) }
    catch (e) { setError(e instanceof Error ? e.message : 'Buluşma Noktası izinleri alınamadı.') }
  }
  const toggle = async (member: MeetingPointAccessMember) => {
    setBusy(member.id)
    setError(null)
    try {
      await setMeetingPointAccess(member.id, !member.allowed)
      setMembers((current) => current?.map((item) => item.id === member.id
        ? { ...item, allowed: !item.allowed } : item) ?? null)
    } catch (e) { setError(e instanceof Error ? e.message : 'Buluşma Noktası izni güncellenemedi.') }
    finally { setBusy(null) }
  }
  const toggleAllUsers = async () => {
    const enabled = !allUsers
    const confirmation = enabled
      ? 'Buluşma Noktası mevcut ve yeni tüm üyelere açılacak. Devam edilsin mi?'
      : 'Genel erişim kapanacak. Bireysel izinliler erişmeye devam eder; diğer bağlı üyeler çıkarılır. Devam edilsin mi?'
    if (!window.confirm(confirmation)) return
    setBusy('allUsers')
    setError(null)
    try {
      const settings = await setMeetingPointAllUsersAccess(enabled)
      setAllUsers(settings.allUsers)
    } catch (e) { setError(e instanceof Error ? e.message : 'Genel erişim ayarı değiştirilemedi.') }
    finally { setBusy(null) }
  }
  return <section className="admin-bot-settings" aria-labelledby="meeting-point-access-title">
    <h3 id="meeting-point-access-title">Buluşma Noktası test erişimi</h3>
    <p className="account-empty">{allUsers
      ? 'Oda mevcut ve yeni tüm üyelere açık. Genel erişimi kapatınca bireysel izinliler erişmeye devam eder.'
      : 'Yalnızca bireysel izin verdiğin üye hesapları odayı görebilir ve katılabilir.'}</p>
    <button type="button" className={allUsers ? 'ghost-button' : 'secondary-button'}
      disabled={!settingsLoaded || busy !== null} onClick={() => void toggleAllUsers()}>
      {busy === 'allUsers' ? 'Kaydediliyor…' : allUsers ? 'Genel erişimi kapat' : 'Tüm kullanıcılara aç'}
    </button>
    {!settingsLoaded && <button type="button" className="ghost-button" disabled={busy !== null}
      onClick={() => void retrySettings()}>Erişim ayarını tekrar yükle</button>}
    <form className="account-form" onSubmit={(event) => { event.preventDefault(); void load(search.trim()) }}>
      <label>Üye adı, e-posta veya hesap kimliği
        <input value={search} onChange={(event) => setSearch(event.target.value)} maxLength={100} />
      </label>
      <button className="secondary-button" disabled={busy !== null || (search.trim().length > 0 && search.trim().length < 2)}>Üyeleri ara</button>
      <button type="button" className="ghost-button" disabled={busy !== null}
        onClick={() => { setSearch(''); void load() }}>İzinlileri göster</button>
    </form>
    {error && <TransientError message={error}><p className="form-error" role="alert">{error}</p></TransientError>}
    {members === null
      ? <button type="button" className="secondary-button" onClick={() => void load()}>İzinlileri yükle</button>
      : members.length === 0 ? <p className="account-empty">Üye bulunamadı veya henüz test izni verilmedi.</p>
        : <div className="admin-bot-list">{members.map((member) => <div className="admin-bot" key={member.id}>
          <span><strong>{member.displayName}</strong><small>{member.email}</small></span>
          <button type="button" className={member.allowed ? 'ghost-button' : 'secondary-button'}
            disabled={busy !== null} onClick={() => void toggle(member)}>
            {busy === member.id ? 'Kaydediliyor…' : member.allowed ? 'İzni kaldır' : 'Test izni ver'}
          </button>
        </div>)}</div>}
  </section>
}

function GameRoomAccessManager() {
  const [members, setMembers] = useState<GameRoomAccessMember[] | null>(null)
  const [search, setSearch] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const load = async (query = '') => {
    setError(null)
    try { setMembers(await getGameRoomAccessMembers(query)) }
    catch (e) { setError(e instanceof Error ? e.message : 'Oyun alanı izinleri alınamadı.') }
  }
  const toggle = async (member: GameRoomAccessMember) => {
    setBusy(member.id)
    setError(null)
    try {
      await setGameRoomAccess(member.id, !member.allowed)
      setMembers((current) => current?.map((item) => item.id === member.id
        ? { ...item, allowed: !item.allowed } : item) ?? null)
    } catch (e) { setError(e instanceof Error ? e.message : 'Oyun alanı izni güncellenemedi.') }
    finally { setBusy(null) }
  }
  return <section className="admin-bot-settings" aria-labelledby="game-room-access-title">
    <h3 id="game-room-access-title">Oyun alanı erişimi</h3>
    <p className="account-empty">Buradan herhangi bir üye hesabına Public Odalardaki tüm oyunları görme ve bu odalara katılma izni verebilirsin.</p>
    <form className="account-form" onSubmit={(event) => { event.preventDefault(); void load(search.trim()) }}>
      <label>Üye adı, e-posta veya hesap kimliği
        <input value={search} onChange={(event) => setSearch(event.target.value)} maxLength={100} />
      </label>
      <button className="secondary-button" disabled={busy !== null || (search.trim().length > 0 && search.trim().length < 2)}>Üyeleri ara</button>
      <button type="button" className="ghost-button" disabled={busy !== null}
        onClick={() => { setSearch(''); void load() }}>İzinlileri göster</button>
    </form>
    {error && <TransientError message={error}><p className="form-error" role="alert">{error}</p></TransientError>}
    {members === null
      ? <button type="button" className="secondary-button" onClick={() => void load()}>Üye izinlerini yükle</button>
      : members.length === 0 ? <p className="account-empty">Üye bulunamadı veya henüz oyun alanı izni verilmedi.</p>
        : <div className="admin-bot-list">{members.map((member) => <div className="admin-bot" key={member.id}>
          <span><strong>{member.displayName}</strong><small>{member.email}</small></span>
          <button type="button" className={member.allowed ? 'ghost-button' : 'secondary-button'}
            disabled={busy !== null} onClick={() => void toggle(member)}>
            {busy === member.id ? 'Kaydediliyor…' : member.allowed ? 'İzni kaldır' : 'Oyun izni ver'}
          </button>
        </div>)}</div>}
  </section>
}

function GoldPartyPublicAccessManager() {
  const [enabled, setEnabled] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    void getGoldPartyPublicAccess().then((settings) => {
      if (active) { setEnabled(settings.enabled); setLoaded(true) }
    }).catch((exception: unknown) => {
      if (active) setError(exception instanceof Error ? exception.message : 'Altın Partisi görünürlük ayarı alınamadı.')
    })
    return () => { active = false }
  }, [])

  const toggle = async () => {
    const next = !enabled
    if (!window.confirm(next
      ? 'Altın Partisi tüm üyelere ve ziyaretçilere görünür olacak. Devam edilsin mi?'
      : 'Altın Partisi herkese kapatılacak; yönetici olmayan mevcut oyuncular odadan çıkarılacak. Devam edilsin mi?')) return
    setBusy(true)
    setError(null)
    try { setEnabled((await setGoldPartyPublicAccess(next)).enabled) }
    catch (exception) { setError(exception instanceof Error ? exception.message : 'Altın Partisi görünürlüğü değiştirilemedi.') }
    finally { setBusy(false) }
  }

  return <section className="admin-bot-settings" aria-labelledby="gold-party-visibility-title">
    <h3 id="gold-party-visibility-title">Altın Partisi görünürlüğü</h3>
    <p className="account-empty">{enabled
      ? 'Herkes public oda listesinde görebilir ve katılabilir.'
      : 'Yalnızca ana yöneticiler ve Public Odalar yetkili yöneticiler görebilir.'}</p>
    {error && <TransientError message={error}><p className="form-error" role="alert">{error}</p></TransientError>}
    <button type="button" className={enabled ? 'ghost-button' : 'secondary-button'}
      disabled={!loaded || busy} onClick={() => void toggle()}>
      {busy ? 'Kaydediliyor…' : enabled ? 'Herkese görünürlüğü kapat' : 'Herkese görünür yap'}
    </button>
    {!loaded && <button type="button" className="ghost-button" disabled={busy}
      onClick={() => { setError(null); void getGoldPartyPublicAccess().then((settings) => { setEnabled(settings.enabled); setLoaded(true) }).catch((exception: unknown) => setError(exception instanceof Error ? exception.message : 'Altın Partisi görünürlük ayarı alınamadı.')) }}>
      Ayarı tekrar yükle
    </button>}
  </section>
}

type Props = {
  isAdmin: boolean
  isPrimaryAdmin: boolean
  canViewReports: boolean
  onEnterRoom: (joinCode: string, returnToAdminRoomCode?: string, isAdminControlRoom?: boolean) => Promise<boolean>
}

export function AdminPublicRooms({ isAdmin, isPrimaryAdmin, canViewReports, onEnterRoom }: Props) {
  const [rooms, setRooms] = useState<AdminPublicRoom[] | null>(null)
  const [name, setName] = useState('')
  const [category, setCategory] = useState('')
  const [seatCount, setSeatCount] = useState(4)
  const [seatsRequired, setSeatsRequired] = useState(true)
  const [activity, setActivity] = useState<'chat' | 'game' | 'youtube'>('chat')
  const [game, setGame] = useState('backgammon')
  const [gameVisibility, setGameVisibility] = useState<Record<string, boolean> | null>(null)
  const [preview, setPreview] = useState(false)
  const [seatDrafts, setSeatDrafts] = useState<Record<string, number>>({})
  const [editing, setEditing] = useState<{ id: string; name: string; category: string } | null>(null)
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
    const minimumSeats = activity === 'game' && game === 'taboo' ? 4 : 1
    if (!Number.isInteger(seatCount) || seatCount < minimumSeats || seatCount > 20) {
      setError(`Koltuk sayısı ${minimumSeats} ile 20 arasında olmalı.`)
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
      const room = await createAdminPublicRoom(name.trim(), seatCount, seatsRequired, activity, activity === 'game' ? game : undefined, category || null)
      setRooms((current) => [...(current ?? []), room].sort((a, b) => a.name.localeCompare(b.name, 'tr')))
      setName('')
      setCategory('')
      setSeatCount(4)
      setSeatsRequired(true)
      setActivity('chat')
      setGame('backgammon')
      setPreview(false)
      setMessage('Public oda oluşturuldu.')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Public oda oluşturulamadı.')
    } finally { setBusy(null) }
  }

  const saveDetails = async (event: FormEvent) => {
    event.preventDefault()
    if (!editing) return
    if (rooms?.find((room) => room.id === editing.id)?.canManage === false) {
      setError('Kullanıcıların oluşturduğu public odalar buradan düzenlenemez.')
      return
    }
    const trimmedName = editing.name.trim()
    if (!trimmedName || trimmedName.length > 60) {
      setError('Oda adı 1 ile 60 karakter arasında olmalı.')
      return
    }
    setBusy(editing.id)
    setError(null)
    setMessage(null)
    try {
      await setAdminPublicRoomDetails(editing.id, trimmedName, editing.category || null)
      setRooms((current) => current?.map((room) => room.id === editing.id
        ? { ...room, name: trimmedName, category: editing.category || null } : room)
        .sort((a, b) => a.name.localeCompare(b.name, 'tr')) ?? null)
      setEditing(null)
      setMessage('Oda bilgileri güncellendi.')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Oda bilgileri güncellenemedi.')
    } finally { setBusy(null) }
  }

  const changeMicrophoneMode = async (room: AdminPublicRoom, required: boolean) => {
    if (room.canManage === false) return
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
    if (room.canManage === false) return
    const count = seatDrafts[room.id] ?? room.seatCount
    if (!Number.isInteger(count) || count < 1 || count > 20) {
      setError('Koltuk sayısı 1 ile 20 arasında olmalı.')
      return
    }

    setBusy(room.id)
    setError(null)
    setMessage(null)
    try {
      await setAdminPublicRoomSeats(room.id, count)
      setRooms((current) => current?.map((item) => item.id === room.id ? { ...item, seatCount: count } : item) ?? null)
      setMessage('Koltuk sayısı güncellendi.')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Koltuk sayısı değiştirilemedi.')
    } finally { setBusy(null) }
  }

  const toggleFeatured = async (room: AdminPublicRoom) => {
    const featured = !room.isFeaturedPublicRoom
    setBusy(room.id)
    setError(null)
    setMessage(null)
    try {
      await setAdminPublicRoomFeatured(room.id, featured)
      setRooms((current) => current?.map((item) => ({
        ...item,
        isFeaturedPublicRoom: featured && item.id === room.id,
      })) ?? null)
      setMessage(featured ? `${room.name} öne çıkan oda olarak seçildi.` : 'Öne çıkan oda seçimi kaldırıldı.')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Öne çıkan oda seçimi güncellenemedi.')
    } finally { setBusy(null) }
  }

  const toggle = async (room: AdminPublicRoom) => {
    if (room.canManage === false) return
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
    <section className="admin-section admin-public-rooms">
      {isAdmin && <AdminControlRoom isPrimaryAdmin={isPrimaryAdmin} canViewReports={canViewReports} onEnterRoom={onEnterRoom} />}
      <h2>Public odalar</h2>
      <p className="account-empty">Odalar katılımcı sayısına göre öne çıkarılır. Odalar boşken Şarkı Söyle varsayılan olur; istersen bir platform odasını elle seçebilirsin.</p>
      {isAdmin && <>
        <GoldPartyPublicAccessManager />
        <GameRoomAccessManager />
        <MeetingPointAccessManager />
      </>}
      {isPrimaryAdmin && <AdminAllRooms onEnterRoom={onEnterRoom} />}
      <div className="admin-public-room-create">
      <h3>Yeni public oda</h3>
      {!preview ? (
        <form className="account-form" onSubmit={showPreview}>
          <label>Public oda adı<input maxLength={60} required value={name} onChange={(event) => setName(event.target.value)} placeholder="Yeni oda adı" /></label>
          <CategoryPicker value={category} onChange={setCategory} disabled={busy !== null} />
          <label>Oda türü<select value={activity} onChange={(event) => {
            const selected = event.target.value as typeof activity
            setActivity(selected)
            if (selected === 'game') setSeatsRequired(true)
            if (selected === 'game' && game === 'taboo') setSeatCount((count) => Math.max(count, 4))
          }}><option value="chat">Sohbet</option><option value="game">Oyun</option><option value="youtube">YouTube</option></select></label>
          {activity === 'game' && (
            <label>Oyun<select value={game} onChange={(event) => {
              const selected = event.target.value
              setGame(selected)
              if (selected === 'taboo') setSeatCount((count) => Math.max(count, 4))
            }}>
              {GAMES.filter((item) => item.id !== 'element-parkour' &&
                !['batak', 'team-ludo', 'word-chain'].includes(item.id) &&
                gameVisibility?.[item.id]).map((item) => (
                <option key={item.id} value={item.id}>{item.name}</option>
              ))}
            </select></label>
          )}
          {activity === 'game' && <p className="account-empty">{game === 'taboo'
            ? 'En az 4 koltuk gerekir. Oyuna yalnızca dolu koltuklardaki çift sayıda oyuncu katılır.'
            : game === 'pisti' ? 'Koltuktaki iki veya dört oyuncu Pişti oynayabilir.'
            : 'Yalnızca koltukta oturan iki oyuncu oyuna katılabilir; diğerleri dinleyici olur.'}</p>}
          <label>Ses modu<select value={seatsRequired ? 'seats' : 'everyone'} disabled={activity === 'game'} onChange={(event) => setSeatsRequired(event.target.value === 'seats')}><option value="seats">Yalnızca koltuktakiler konuşabilir</option><option value="everyone">Herkes konuşabilir</option></select></label>
          {seatsRequired && <label>Koltuk sayısı<SeatCountSelect value={seatCount} onChange={setSeatCount}
            minimum={activity === 'game' && game === 'taboo' ? 4 : 1} /></label>}
          <button className="secondary-button" disabled={busy !== null || !rooms}>Odayı önizle</button>
        </form>
      ) : (
        <div className="admin-room-preview">
          <p className="eyebrow">ODA ÖNİZLEMESİ · HENÜZ OLUŞTURULMADI</p>
          <div className={`public-room admin-category-preview ${PUBLIC_ROOM_THEMES[category]?.className ?? 'topic-default'}`}>
            <span className="public-room-icon" aria-hidden="true">{PUBLIC_ROOM_THEMES[category]?.icon ?? '☻'}</span>
            <div className="public-room-info"><small className="public-room-category">{category || 'Topluluk'}</small><strong>{name.trim()}</strong></div>
          </div>
          <h3>{name.trim()}</h3>
          <p className="account-empty">Odada olanlar: Henüz katılımcı yok.</p>
          {seatsRequired ? <><RoomSeats seatCount={seatCount} members={[]} /><p className="account-empty">Koltuk almayanlar dinleyici olarak katılır ve sohbete yazabilir.</p></> : <p className="account-empty">Odaya giren herkes mikrofonunu açabilir.</p>}
          {activity === 'game' ? <div className="admin-preview-chat"><strong>{GAMES.find((item) => item.id === game)?.name}</strong><small>{game === 'taboo'
            ? 'Dolu koltuklardaki çift sayıda oyuncu iki takıma ayrılır.'
            : game === 'pisti' ? 'Koltuktaki iki veya dört oyuncu oynayabilir.'
            : 'Koltukta oturan iki oyuncu oynayabilir.'}</small></div>
            : activity === 'youtube' ? <div className="admin-preview-chat"><strong>YouTube</strong><small>Odadakiler videoları senkron izleyebilir.</small></div>
              : <div className="admin-preview-chat"><strong>Sohbet</strong><small>Mesajlar burada gösterilir.</small></div>}
          <div className="admin-item-actions">
            <button type="button" className="secondary-button" disabled={busy !== null} onClick={() => setPreview(false)}>Düzenle</button>
            <button type="button" className="primary-button" disabled={busy !== null} onClick={() => void create()}>{busy === 'create' ? 'Oluşturuluyor…' : 'Onayla ve oluştur'}</button>
          </div>
        </div>
      )}
      </div>
      <div className="admin-public-room-list-heading">
        <div><h3>Mevcut odalar</h3><p className="account-empty">Kapalı odaları düzenleyebilir veya yeniden açabilirsin.</p></div>
        {rooms && <button type="button" className="ghost-button" disabled={busy !== null || editing !== null} onClick={() => void load()}>Listeyi yenile</button>}
      </div>
      {message && <p className="social-message" role="status">{message}</p>}
      {error && <TransientError message={error}><p className="form-error" role="alert">{error}</p></TransientError>}
      {!rooms ? (
        error ? <button className="secondary-button" onClick={() => void load()}>Tekrar dene</button> : <p className="account-empty">Odalar yükleniyor…</p>
      ) : (
        <>
          {rooms.length === 0 && <p className="account-empty">Henüz public oda yok.</p>}
          {rooms.map((room) => (
            <article className="admin-public-room-item" key={room.id}>
              <div className="admin-public-room-top">
              <div className={`public-room admin-public-room-identity ${publicRoomTheme(room.category, room.id)?.className ?? 'topic-default'}`}>
                <span className="public-room-icon" aria-hidden="true">{publicRoomTheme(room.category, room.id)?.icon ?? '☻'}</span>
                <div className="public-room-info"><small className="public-room-category">{room.category ?? 'Topluluk'}</small><strong>{room.name}</strong></div>
              </div>
              <div className="owned-room-info admin-public-room-meta">
                <small>{room.isClosed ? 'Kapalı' : `Açık · ${room.memberCount} kişi`} · {room.isMeetingPoint ? 'İzinli test odası' : room.canManage === false ? 'Kullanıcı odası' : 'Platform odası'} · Kod: {room.joinCode} · {room.activeGame ? `Oyun: ${GAMES.find((item) => item.id === room.activeGame)?.name ?? room.activeGame}` : room.canUseYouTube ? 'YouTube' : 'Sohbet'} · {room.listenerOnly ? 'Yalnızca dinleyici' : room.seatsRequired ? `Ses: ${room.occupiedSeats}/${room.seatCount}` : 'Herkes konuşabilir'}</small>
              </div>
              </div>
              {room.canManage !== false && !room.isMeetingPoint && room.category !== 'Oyun' && !room.activeGame &&
                <div className="admin-featured-room-control">
                  <span>{room.isFeaturedPublicRoom ? '✦ Öne çıkan oda' : 'Otomatik sıralama'}</span>
                  <button type="button" className={room.isFeaturedPublicRoom ? 'secondary-button' : 'ghost-button'}
                    disabled={busy !== null || room.isClosed && !room.isFeaturedPublicRoom}
                    onClick={() => void toggleFeatured(room)}>
                    {busy === room.id ? 'Kaydediliyor…' : room.isFeaturedPublicRoom ? 'Seçimi kaldır' : 'Öne çıkar'}
                  </button>
                </div>}
              {room.isMeetingPoint ? <><p className="account-empty">Oda erişimini yukarıdaki test erişimi bölümünden yönet. Masa ses ve koltuk ayarları bu odada sabittir.</p>
                <button type="button" className="secondary-button" disabled={busy !== null}
                  onClick={() => void toggle(room)}>{busy === room.id ? 'Kaydediliyor…' : room.isClosed ? 'Yeniden aç' : 'Test odasını kapat'}</button>
              </>
                : room.canManage === false ? <p className="account-empty">Kullanıcıya ait oda · Yönetim ve kapatma işlemleri oda sahibine aittir.</p>
                : editing?.id === room.id ? <form className="account-form admin-public-room-edit" onSubmit={(event) => void saveDetails(event)}>
                <label>Oda adı<input maxLength={60} required value={editing.name} disabled={busy !== null} onChange={(event) => setEditing({ ...editing, name: event.target.value })} /></label>
                <CategoryPicker value={editing.category} roomId={room.id} disabled={busy !== null} onChange={(value) => setEditing({ ...editing, category: value })} />
                <div className="admin-item-actions">
                  <button className="primary-button" disabled={busy !== null}>{busy === room.id ? 'Kaydediliyor…' : 'Bilgileri kaydet'}</button>
                  <button type="button" className="secondary-button" disabled={busy !== null} onClick={() => setEditing(null)}>Vazgeç</button>
                </div>
              </form> : <button type="button" className="secondary-button" disabled={busy !== null || editing !== null}
                onClick={() => { setError(null); setMessage(null); setEditing({ id: room.id, name: room.name, category: room.category ?? '' }) }}>Bilgileri düzenle</button>}
              {room.canManage !== false && <div className="admin-public-room-controls">
              {!room.listenerOnly && <label className="admin-seat-input">Ses modu
                <select value={room.seatsRequired ? 'seats' : 'everyone'} disabled={busy !== null}
                  onChange={(event) => void changeMicrophoneMode(room, event.target.value === 'seats')}>
                  <option value="seats">Koltuklu</option><option value="everyone">Herkes</option>
                </select>
              </label>}
              {!room.listenerOnly && room.seatsRequired && <>
              <label className="admin-seat-input">Koltuk
                <input type="number" min="1" max="20" value={seatDrafts[room.id] ?? room.seatCount}
                  disabled={busy !== null} onChange={(event) => setSeatDrafts((current) => ({ ...current, [room.id]: Number(event.target.value) }))} />
              </label>
              <button type="button" className="secondary-button" disabled={busy !== null || (seatDrafts[room.id] ?? room.seatCount) === room.seatCount}
                onClick={() => void saveSeats(room)}>Kaydet</button>
              </>}
              <button type="button" className="secondary-button" disabled={busy !== null}
                onClick={() => void toggle(room)} aria-label={`${room.name} ${room.isClosed ? 'yeniden aç' : 'kapat'}`}>
                {busy === room.id ? 'Kaydediliyor…' : room.isClosed ? 'Yeniden aç' : 'Kapat'}
              </button>
              </div>}
            </article>
          ))}
        </>
      )}
    </section>
  )
}
