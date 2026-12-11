import { useRef, useState, type FormEvent } from 'react'
import { removeAdminAvatar, uploadAdminAvatar } from '../lib/api'
import { AVATAR_OPTIONS, Avatar, DEFAULT_AVATAR_ID, useAvatarSettings } from '../lib/avatars'

export function AdminAvatars() {
  const { removed, customAvatars, error: settingsError } = useAvatarSettings()
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [avatarName, setAvatarName] = useState('')
  const [avatarFile, setAvatarFile] = useState<File | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)

  const remove = async (id: string, name: string) => {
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

  const upload = async (event: FormEvent) => {
    event.preventDefault()
    if (!avatarFile) {
      setError('Yüklemek için bir görsel seç.')
      return
    }
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(avatarFile.type) || avatarFile.size > 256 * 1024) {
      setError('PNG, JPEG veya WebP biçiminde, en fazla 256 KB bir görsel seç.')
      return
    }

    setBusy('upload')
    setError(null)
    setMessage(null)
    try {
      const avatar = await uploadAdminAvatar(avatarName.trim(), avatarFile)
      setMessage(`“${avatar.name}” avatarı eklendi.`)
      setAvatarName('')
      setAvatarFile(null)
      if (fileInput.current) fileInput.current.value = ''
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Avatar yüklenemedi.')
    } finally {
      window.dispatchEvent(new Event('togetherly:avatar-settings-refresh'))
      setBusy(null)
    }
  }

  return (
    <section className="admin-section">
      <h2>Avatarlar</h2>
      <p className="account-empty">Yüklenen avatarlar hesap seçicisinde ve odalarda kullanılabilir. Kaldırılan avatarı kullanan hesaplar sistem varsayılanına döner.</p>
      <form className="admin-avatar-upload" onSubmit={(event) => void upload(event)}>
        <h3>Bilgisayardan avatar ekle</h3>
        <label>
          <span>Avatar adı</span>
          <input value={avatarName} maxLength={30} minLength={2} required onChange={(event) => setAvatarName(event.target.value)} placeholder="Örn. Güneş Tilkisi" />
        </label>
        <label>
          <span>Görsel dosyası</span>
          <input ref={fileInput} type="file" accept="image/png,image/jpeg,image/webp" required onChange={(event) => setAvatarFile(event.target.files?.[0] ?? null)} />
        </label>
        <small>PNG, JPEG veya WebP · 256 KB’a kadar · en fazla 1024 × 1024 piksel</small>
        <button type="submit" className="primary-button" disabled={busy !== null || !!settingsError || avatarName.trim().length < 2 || !avatarFile}>
          {busy === 'upload' ? 'Yükleniyor…' : 'Avatarı ekle'}
        </button>
      </form>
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
      {!!customAvatars.length && <h3 className="admin-avatar-group-heading">Yüklenen avatarlar</h3>}
      {customAvatars.map((avatar) => (
        <article className="admin-item" key={avatar.id}>
          <Avatar avatarId={avatar.id} name={avatar.name} />
          <div className="owned-room-info"><strong>{avatar.name}</strong><small>Yüklenen avatar</small></div>
          <button type="button" className="secondary-button" disabled={busy !== null || !!settingsError}
            aria-label={`${avatar.name} avatarını kaldır`} onClick={() => void remove(avatar.id, avatar.name)}>
            {busy === avatar.id ? 'Kaydediliyor…' : 'Kaldır'}
          </button>
        </article>
      ))}
    </section>
  )
}
