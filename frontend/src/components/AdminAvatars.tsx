import { TransientError } from './TransientError'
import { useRef, useState, type FormEvent } from 'react'
import { removeAdminAvatar, renameAdminAvatar, saveAvatarGroup, setAvatarGroupOrder, setAvatarOptions, uploadAdminAvatar, type AvatarGroup, type RoomTheme } from '../lib/api'
import { Avatar } from '../lib/Avatar'
import { AVATAR_OPTIONS, DEFAULT_AVATAR_ID, useAvatarSettings } from '../lib/avatars'
import { useRoomThemes } from '../lib/roomThemes'
import { prepareAvatarImage } from '../lib/prepareAvatarImage'

function AvatarOptionsEditor({ id, name, groupId, price, themeId, themes, groups, disabled, onSave }: {
  id: string; name: string; groupId: string; price: number; themeId: string | null; themes: RoomTheme[]; groups: AvatarGroup[]; disabled: boolean
  onSave: (id: string, groupId: string, price: number, themeId: string | null) => Promise<void>
}) {
  const [selectedGroup, setSelectedGroup] = useState(groupId)
  const [selectedPrice, setSelectedPrice] = useState(String(price))
  const [selectedTheme, setSelectedTheme] = useState(themeId ?? '')
  return (
    <form className="admin-avatar-options" aria-label={`${name} ayarları`} onSubmit={(event) => {
      event.preventDefault()
      void onSave(id, selectedGroup, Number(selectedPrice), selectedTheme || null)
    }}>
      <label><span>Grup</span><select aria-label={`${name} grubu`} value={selectedGroup} disabled={disabled}
        onChange={(event) => setSelectedGroup(event.target.value)}>
        {groups.map((group) => <option key={group.id} value={group.id}>{group.name}</option>)}
      </select></label>
      <label><span>Fiyat (altın)</span><input aria-label={`${name} fiyatı`} type="number" min={0} max={1000000} step={1} required
        value={selectedPrice} disabled={disabled} onChange={(event) => setSelectedPrice(event.target.value)} /></label>
      <label><span>Paket oda arka planı</span><select aria-label={`${name} paket oda arka planı`} value={selectedTheme} disabled={disabled}
        onChange={(event) => setSelectedTheme(event.target.value)}>
        <option value="">Paket yok</option>
        {selectedTheme && !themes.some((theme) => theme.id === selectedTheme) && <option value={selectedTheme}>Kaldırılmış tema</option>}
        {themes.map((theme) => <option key={theme.id} value={theme.id}>{theme.name}</option>)}
      </select></label>
      <button className="secondary-button" type="submit" disabled={disabled}>Kaydet</button>
    </form>
  )
}

export function AdminAvatars() {
  const { removed, customAvatars, groups, options, error: settingsError, refresh } = useAvatarSettings()
  const { catalog: themes, error: themesError, refresh: refreshThemes } = useRoomThemes()
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [avatarName, setAvatarName] = useState('')
  const [customAvatarNames, setCustomAvatarNames] = useState<Record<string, string>>({})
  const [avatarFile, setAvatarFile] = useState<File | null>(null)
  const [editingGroup, setEditingGroup] = useState('')
  const [groupName, setGroupName] = useState('')
  const [groupHidden, setGroupHidden] = useState(false)
  const fileInput = useRef<HTMLInputElement>(null)

  const moveGroup = async (index: number, direction: -1 | 1) => {
    const ids = groups.map((group) => group.id)
    const target = index + direction
    if (target < 0 || target >= ids.length) return
    const moved = ids[index]
    ids[index] = ids[target]
    ids[target] = moved
    setBusy('order')
    setError(null)
    setMessage(null)
    try {
      await setAvatarGroupOrder(ids)
      setMessage('Avatar gruplarının sırası güncellendi.')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Avatar gruplarının sırası kaydedilemedi.')
    } finally {
      await refresh()
      setBusy(null)
    }
  }

  const saveGroup = async (event: FormEvent) => {
    event.preventDefault()
    setBusy('group')
    setError(null)
    setMessage(null)
    try {
      await saveAvatarGroup(groupName.trim(), editingGroup || undefined, groupHidden)
      setMessage(editingGroup ? 'Avatar grubu güncellendi.' : 'Avatar grubu oluşturuldu.')
      setEditingGroup('')
      setGroupName('')
      setGroupHidden(false)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Avatar grubu kaydedilemedi.')
    } finally {
      window.dispatchEvent(new Event('togetherly:avatar-settings-refresh'))
      setBusy(null)
    }
  }

  const saveOptions = async (id: string, groupId: string, price: number, themeId: string | null) => {
    if (!Number.isSafeInteger(price) || price < 0 || price > 1000000) {
      setError('Avatar fiyatı 0 ile 1.000.000 arasında bir tam sayı olmalı.')
      return
    }
    setBusy(id)
    setError(null)
    setMessage(null)
    try {
      await setAvatarOptions(id, groupId, price, themeId)
      setMessage('Avatar ayarları güncellendi.')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Avatar ayarları kaydedilemedi.')
    } finally {
      window.dispatchEvent(new Event('togetherly:avatar-settings-refresh'))
      setBusy(null)
    }
  }

  const rename = async (id: string) => {
    const name = (customAvatarNames[id] ?? customAvatars.find((avatar) => avatar.id === id)?.name ?? '').trim()
    if (name.length < 2 || name.length > 30) {
      setError('Avatar adı 2-30 karakter olmalı.')
      return
    }
    setBusy(id)
    setError(null)
    setMessage(null)
    try {
      const updated = await renameAdminAvatar(id, name)
      setMessage(`Avatar adı “${updated.name}” olarak güncellendi.`)
      setCustomAvatarNames((current) => { const next = { ...current }; delete next[id]; return next })
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Avatar adı güncellenemedi.')
    } finally {
      window.dispatchEvent(new Event('togetherly:avatar-settings-refresh'))
      setBusy(null)
    }
  }

  const renderOptions = (id: string, name: string) => <AvatarOptionsEditor
    key={`${id}:${options[id]?.groupId}:${options[id]?.price}:${options[id]?.themeId}`}
    id={id} name={name} groupId={options[id]?.groupId ?? 'general'} price={options[id]?.price ?? 0}
    themeId={options[id]?.themeId ?? null} themes={themes?.themes ?? []}
    groups={groups} disabled={busy !== null || !removed || !!settingsError || !themes || !!themesError} onSave={saveOptions}
  />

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
    setBusy('upload')
    setError(null)
    setMessage(null)
    try {
      const avatar = await uploadAdminAvatar(avatarName.trim(), await prepareAvatarImage(avatarFile))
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
      <p className="account-empty">Paket arka planı avatar fiyatına dahildir ve seçili avatarla açılan odalara otomatik uygulanır.</p>
      {themesError && <div><TransientError message={themesError}><p className="form-error" role="alert">Oda temaları yüklenemedi: {themesError}</p></TransientError><button type="button" onClick={refreshThemes}>Tekrar dene</button></div>}
      <form className="admin-avatar-upload" onSubmit={(event) => void saveGroup(event)}>
        <h3>Avatar grupları</h3>
        <label><span>Düzenlenecek grup</span><select value={editingGroup} disabled={busy !== null || !removed || !!settingsError} onChange={(event) => {
          setEditingGroup(event.target.value)
          const selectedGroup = groups.find((group) => group.id === event.target.value)
          setGroupName(selectedGroup?.name ?? '')
          setGroupHidden(selectedGroup?.hidden ?? false)
        }}>
          <option value="">Yeni grup oluştur</option>
          {groups.map((group) => <option key={group.id} value={group.id}>{group.name}</option>)}
        </select></label>
        <label><span>Grup adı</span><input value={groupName} minLength={2} maxLength={30} required
          onChange={(event) => setGroupName(event.target.value)} /></label>
        <label><input type="checkbox" checked={groupHidden} disabled={busy !== null || !removed || !!settingsError}
          onChange={(event) => setGroupHidden(event.target.checked)} /> <span>Grubu avatar seçiminde gizle</span></label>
        <small>Boş gruplar avatar seçiminde gösterilmez. Her avatar başlangıçta Genel grubunda ve ücretsizdir; ücretsiz bırakmak için fiyatını 0 tut.</small>
        <button className="primary-button" type="submit" disabled={busy !== null || !removed || !!settingsError || groupName.trim().length < 2}>
          {busy === 'group' ? 'Kaydediliyor…' : editingGroup ? 'Grup adını güncelle' : 'Grup oluştur'}
        </button>
      </form>
      <div className="admin-avatar-upload">
        <h3>Avatar gruplarının görünüm sırası</h3>
        <small>Grupları yukarı veya aşağı taşıyarak avatar seçimindeki sıralamayı değiştirin. Gizli ve boş gruplar kullanıcılara gösterilmez.</small>
        <ol className="admin-avatar-group-order">
          {groups.map((group, index) => <li key={group.id}>
            <span>{group.name}{group.hidden ? ' (gizli)' : ''}</span>
            <div className="admin-avatar-group-actions">
              <button type="button" className="secondary-button" aria-label={`${group.name} grubunu yukarı taşı`}
                disabled={busy !== null || !removed || !!settingsError || index === 0} onClick={() => void moveGroup(index, -1)}>↑</button>
              <button type="button" className="secondary-button" aria-label={`${group.name} grubunu aşağı taşı`}
                disabled={busy !== null || !removed || !!settingsError || index === groups.length - 1} onClick={() => void moveGroup(index, 1)}>↓</button>
            </div>
          </li>)}
        </ol>
      </div>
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
        <small>PNG, JPEG veya WebP · En fazla 1 MB ve 2048×2048 piksel. Gerekirse kalite korunarak otomatik küçültülür.</small>
        <button type="submit" className="primary-button" disabled={busy !== null || !!settingsError || avatarName.trim().length < 2 || !avatarFile}>
          {busy === 'upload' ? 'Yükleniyor…' : 'Avatarı ekle'}
        </button>
      </form>
      {error && <TransientError message={error}><p className="form-error" role="alert">{error} Gerekirse işlemi tekrar uygulayın.</p></TransientError>}
      {message && <p className="account-empty" role="status">{message}</p>}
      {!removed ? <p className="account-empty">{settingsError ? 'Avatarlar yüklenemedi.' : 'Avatarlar yükleniyor…'}</p> : AVATAR_OPTIONS.map((option) => (
        <article className="admin-item admin-avatar-item" key={option.id}>
          <Avatar avatarId={option.id} name={option.name} showRemoved />
          <div className="owned-room-info"><strong>{option.name}</strong><small>{option.id === DEFAULT_AVATAR_ID ? 'Sistem varsayılanı' : removed[option.id] ? 'Kaldırıldı' : 'Seçilebilir'}</small></div>
          {option.id !== DEFAULT_AVATAR_ID && !removed[option.id] && renderOptions(option.id, option.name)}
          {option.id !== DEFAULT_AVATAR_ID && <button type="button" className="secondary-button" disabled={busy !== null || !!settingsError}
            aria-label={`${option.name} ${removed[option.id] ? 'kaldırma işlemini tekrar uygula' : 'avatarını kaldır'}`}
            onClick={() => void remove(option.id, option.name)}>
            {busy === option.id ? 'Kaydediliyor…' : removed[option.id] ? 'Tekrar uygula' : 'Kaldır'}
          </button>}
        </article>
      ))}
      {!!customAvatars.length && <h3 className="admin-avatar-group-heading">Yüklenen avatarlar</h3>}
      {customAvatars.map((avatar) => (
        <article className="admin-item admin-avatar-item" key={avatar.id}>
          <Avatar avatarId={avatar.id} name={avatar.name} />
          <div className="owned-room-info"><strong>{avatar.name}</strong><small>Yüklenen avatar</small>
            <label><span>Avatar adı</span><input aria-label={`${avatar.name} yeni adı`} minLength={2} maxLength={30}
              value={customAvatarNames[avatar.id] ?? avatar.name}
              disabled={busy !== null || !!settingsError}
              onChange={(event) => setCustomAvatarNames((current) => ({ ...current, [avatar.id]: event.target.value }))} /></label>
            <button type="button" className="secondary-button" disabled={busy !== null || !!settingsError ||
              (customAvatarNames[avatar.id] ?? avatar.name).trim().length < 2 ||
              (customAvatarNames[avatar.id] ?? avatar.name).trim().length > 30 ||
              (customAvatarNames[avatar.id] ?? avatar.name).trim() === avatar.name}
              onClick={() => void rename(avatar.id)}>{busy === avatar.id ? 'Kaydediliyor…' : 'Adı güncelle'}</button>
          </div>
          {renderOptions(avatar.id, avatar.name)}
          <button type="button" className="secondary-button" disabled={busy !== null || !!settingsError}
            aria-label={`${avatar.name} avatarını kaldır`} onClick={() => void remove(avatar.id, avatar.name)}>
            {busy === avatar.id ? 'Kaydediliyor…' : 'Kaldır'}
          </button>
        </article>
      ))}
    </section>
  )
}
