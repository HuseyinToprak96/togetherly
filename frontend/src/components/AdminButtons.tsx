import { TransientError } from './TransientError'
import { useEffect, useState, type ReactNode } from 'react'
import {
  createAdminRoomJoinAccess,
  deleteAdminRoomJoinRequest,
  getAdminRoomJoinRequests,
  getGameVisibility,
  getRoomThemes,
  getSocialFeatures,
  setGameVisibility,
  setRoomThemesEnabled,
  setSocialFeature,
  type AdminRoomJoinRequest,
  type ButtonFeatureId,
  type SocialFeatures,
} from '../lib/api'
import { GAMES, type GameId, type GameVisibility } from '../lib/games'
import { GameIcon } from './GameIcon'

type Props = {
  accountName: string
  onEnterRoom: (code: string, name: string) => Promise<boolean>
}

type ToggleRowProps = {
  label: ReactNode
  description: string
  enabled: boolean
  disabled: boolean
  onToggle: () => void
}

function ToggleRow({ label, description, enabled, disabled, onToggle }: ToggleRowProps) {
  return (
    <article className="admin-item">
      <div className="owned-room-info"><strong>{label}</strong><small>{description}</small></div>
      <button type="button" className="secondary-button" aria-pressed={enabled} disabled={disabled} onClick={onToggle}>
        {enabled ? 'Açık · kapat' : 'Kapalı · aç'}
      </button>
    </article>
  )
}

export function AdminButtons({ accountName, onEnterRoom }: Props) {
  const [features, setFeatures] = useState<SocialFeatures | null>(null)
  const [games, setGames] = useState<GameVisibility | null>(null)
  const [themesEnabled, setThemesEnabled] = useState<boolean | null>(null)
  const [requests, setRequests] = useState<AdminRoomJoinRequest[]>([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [reload, setReload] = useState(0)

  useEffect(() => {
    let active = true
    Promise.all([getSocialFeatures(), getGameVisibility(), getRoomThemes(), getAdminRoomJoinRequests()])
      .then(([nextFeatures, nextGames, nextThemes, nextRequests]) => {
        if (!active) return
        setFeatures(nextFeatures)
        setGames(nextGames)
        setThemesEnabled(nextThemes.enabled)
        setRequests(nextRequests)
        setError(null)
      })
      .catch((e: unknown) => {
        if (active) setError(e instanceof Error ? e.message : 'Buton ayarları alınamadı.')
      })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [reload])

  const retryLoad = () => {
    setError(null)
    setLoading(true)
    setReload((value) => value + 1)
  }

  useEffect(() => {
    let active = true
    const refreshRequests = () => {
      void getAdminRoomJoinRequests().then((nextRequests) => {
        if (active) setRequests(nextRequests)
      }).catch((e: unknown) => {
        if (active) setError(e instanceof Error ? e.message : 'Yönetici çağrıları alınamadı.')
      })
    }
    const timer = window.setInterval(refreshRequests, 30000)
    window.addEventListener('togetherly:admin-room-requests-changed', refreshRequests)
    return () => {
      active = false
      window.clearInterval(timer)
      window.removeEventListener('togetherly:admin-room-requests-changed', refreshRequests)
    }
  }, [])

  const toggleFeature = async (id: ButtonFeatureId | 'pokes' | 'private-calls') => {
    if (!features) return
    setBusy(id)
    setError(null)
    try {
      setFeatures(await setSocialFeature(id, !features[id]))
      window.dispatchEvent(new Event('togetherly:social-features-changed'))
    }
    catch (e) { setError(e instanceof Error ? e.message : 'Buton ayarı değiştirilemedi.') }
    finally { setBusy(null) }
  }

  const toggleGame = async (id: GameId) => {
    if (!games) return
    setBusy(`game:${id}`)
    setError(null)
    try { setGames(await setGameVisibility(id, !games[id])) }
    catch (e) { setError(e instanceof Error ? e.message : 'Oyun ayarı değiştirilemedi.') }
    finally { setBusy(null) }
  }

  const toggleThemes = async () => {
    if (themesEnabled === null) return
    setBusy('themes')
    setError(null)
    try {
      const catalog = await setRoomThemesEnabled(!themesEnabled)
      setThemesEnabled(catalog.enabled)
      window.dispatchEvent(new Event('togetherly:room-themes-changed'))
    } catch (e) { setError(e instanceof Error ? e.message : 'Tema ayarı değiştirilemedi.') }
    finally { setBusy(null) }
  }

  const joinRoom = async (request: AdminRoomJoinRequest) => {
    setBusy(request.id)
    setError(null)
    try {
      const access = await createAdminRoomJoinAccess(request.id)
      if (!await onEnterRoom(access.joinCode, accountName)) return
      await deleteAdminRoomJoinRequest(request.id)
      setRequests((current) => current.filter((item) => item.id !== request.id))
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Odaya katılma isteği işlenemedi.')
    } finally { setBusy(null) }
  }

  const dismissRequest = async (requestId: string) => {
    setBusy(requestId)
    setError(null)
    try {
      await deleteAdminRoomJoinRequest(requestId)
      setRequests((current) => current.filter((request) => request.id !== requestId))
    } catch (e) { setError(e instanceof Error ? e.message : 'Çağrı kapatılamadı.') }
    finally { setBusy(null) }
  }

  return (
    <section className="admin-section">
      <h2>Buton ayarları</h2>
      <p className="account-empty">Odalarda ve sosyal alanda görünecek özellikleri buradan açıp kapatabilirsin.</p>
      {error && <TransientError message={error}><p className="form-error" role="alert">{error}</p></TransientError>}
      {loading && <p className="account-empty">Ayarlar yükleniyor…</p>}
      {!loading && !features && <button className="secondary-button" onClick={retryLoad}>Tekrar dene</button>}
      {features && (
        <>
          <h3>Oda özellikleri</h3>
          <ToggleRow label="VS sekmesi" description="Odalar ekranındaki VS maçları sekmesini göster." enabled={features['vs-rooms-tab'] === true} disabled={busy !== null} onToggle={() => void toggleFeature('vs-rooms-tab')} />
          <ToggleRow label="Yönetici çağırma simgesi" description="Oda ayarlarından yöneticilere katılma isteği gönder." enabled={features['admin-room-requests']} disabled={busy !== null} onToggle={() => void toggleFeature('admin-room-requests')} />
          <ToggleRow label="Oyunlar" description="Odalardaki oyun simgesini ve oyunları devre dışı bırak." enabled={features['room-games']} disabled={busy !== null} onToggle={() => void toggleFeature('room-games')} />
          <ToggleRow label="YouTube" description="Odalarda YouTube oynatma ve video kontrollerini devre dışı bırak." enabled={features['room-youtube']} disabled={busy !== null} onToggle={() => void toggleFeature('room-youtube')} />
          <ToggleRow label="Şarkı modu" description="Özel odalardaki mod seçicisinde Şarkı modu seçeneğini göster veya gizle." enabled={features['room-song-mode']} disabled={busy !== null} onToggle={() => void toggleFeature('room-song-mode')} />
          <ToggleRow label="Film modu" description="Özel odalardaki mod seçicisinde Film modu seçeneğini göster veya gizle." enabled={features['room-cinema-mode']} disabled={busy !== null} onToggle={() => void toggleFeature('room-cinema-mode')} />
          <ToggleRow label="Karaoke modu" description="Özel odalardaki mod seçicisinde Karaoke modu seçeneğini göster veya gizle." enabled={features['room-karaoke-mode']} disabled={busy !== null} onToggle={() => void toggleFeature('room-karaoke-mode')} />
          <ToggleRow label="Kamera" description="Tüm odalardaki kamera simgelerini ve kamera yayınını devre dışı bırak." enabled={features['room-camera']} disabled={busy !== null} onToggle={() => void toggleFeature('room-camera')} />
          <ToggleRow label="Temalar" description="Özel odalardaki tema seçimini devre dışı bırak." enabled={themesEnabled === true} disabled={busy !== null || themesEnabled === null} onToggle={() => void toggleThemes()} />
          {games && GAMES.map((game) => (
            <ToggleRow key={game.id} label={<><GameIcon id={game.id} /> {game.name}</>} description={games[game.id] ? 'Oda ayarlarında seçilebilir.' : 'Oda ayarlarında gizli.'}
              enabled={games[game.id]} disabled={busy !== null} onToggle={() => void toggleGame(game.id)} />
          ))}
          <h3>Sosyal simgeler</h3>
          <ToggleRow label="Dürtme" description="Dürtme simgesini ve dürtme işlemlerini açıp kapat." enabled={features.pokes} disabled={busy !== null} onToggle={() => void toggleFeature('pokes')} />
          <ToggleRow label="Arama" description="Özel arama simgesini ve arama işlemlerini açıp kapat." enabled={features['private-calls']} disabled={busy !== null} onToggle={() => void toggleFeature('private-calls')} />
          <h3>Yönetici çağrıları</h3>
          {requests.length === 0 ? <p className="account-empty">Bekleyen oda çağrısı yok.</p> : requests.map((request) => (
            <article className="admin-item" key={request.id}>
              <div className="owned-room-info">
                <strong>{request.roomName}</strong>
                <small>{request.requesterName} · {new Date(request.createdAt).toLocaleString('tr-TR')}</small>
              </div>
              <div className="admin-item-actions">
                <button className="secondary-button" disabled={busy !== null} onClick={() => void joinRoom(request)}>
                  {busy === request.id ? 'Katılıyor…' : 'Odaya katıl'}
                </button>
                <button className="ghost-button" disabled={busy !== null} onClick={() => void dismissRequest(request.id)}>Kapat</button>
              </div>
            </article>
          ))}
        </>
      )}
    </section>
  )
}
