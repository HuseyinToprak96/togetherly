import { useState } from 'react'
import { removeAdminAvatar } from '../lib/api'
import { AVATAR_OPTIONS, Avatar, DEFAULT_AVATAR_ID, useAvatarSettings, type AvatarId } from '../lib/avatars'

export function AdminAvatars() {
  const { removed, error: settingsError } = useAvatarSettings()
  const [busy, setBusy] = useState<AvatarId | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)

  const remove = async (id: AvatarId, name: string) => {
    if (!window.confirm(`“${name}” kalıcı olarak kaldırılsın mı? Bu avatarı kullanan hesaplar sistem varsayılanına döner.`)) return
    setBusy(id)
    setError(null)
    setMessage(null)
    try {
      await removeAdminAvatar(id)
      setMessage(`${name} kaldırıldı.`)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Avatar kaldırılamadı.')
    } finally {
      window.dispatchEvent(new Event('togetherly:avatar-settings-refresh'))
      setBusy(null)
    }
  }

  return (
    <section className="admin-section">
      <h2>Avatarlar</h2>
      <p className="account-empty">Kaldırılan avatarlar tekrar seçime açılamaz; kullanıcılar sistem varsayılanına döner. Varsayılan avatar kaldırılamaz.</p>
      {error && <p className="form-error" role="alert">{error} Gerekirse işlemi tekrar uygulayın.</p>}
      {message && <p className="account-empty" role="status">{message}</p>}
      {!removed ? <p className="account-empty">{settingsError ? 'Avatarlar yüklenemedi.' : 'Avatarlar yükleniyor…'}</p> : AVATAR_OPTIONS.map((option) => (
        <article className="admin-item" key={option.id}>
          <Avatar avatarId={option.id} name={option.name} showRemoved />
          <div className="owned-room-info"><strong>{option.name}</strong><small>{option.id === DEFAULT_AVATAR_ID ? 'Sistem varsayılanı' : removed[option.id] ? 'Kaldırıldı' : 'Seçilebilir'}</small></div>
          {option.id !== DEFAULT_AVATAR_ID && <button type="button" className="secondary-button" disabled={busy !== null || !!settingsError}
            aria-label={`${option.name} ${removed[option.id] ? 'kaldırma işlemini tekrar uygula' : 'avatarını kaldır'}`}
            onClick={() => void remove(option.id, option.name)}>
            {busy === option.id ? 'Kaydediliyor…' : removed[option.id] ? 'Tekrar uygula' : 'Kaldır'}
          </button>}
        </article>
      ))}
    </section>
  )
}
