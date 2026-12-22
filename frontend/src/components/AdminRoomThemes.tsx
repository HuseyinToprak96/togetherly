import { useEffect, useRef, useState, type FormEvent } from 'react'
import { removeRoomTheme, setRoomThemeOptions, setRoomThemesEnabled, uploadRoomTheme, type RoomTheme, type RoomThemeCatalog } from '../lib/api'
import { roomThemeStyle, useRoomThemes } from '../lib/roomThemes'
import { TransientError } from './TransientError'

export function AdminRoomThemes() {
  const { catalog, error: catalogError, refresh } = useRoomThemes()
  const [name, setName] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const [preview, setPreview] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview) }, [preview])
  const changed = () => { refresh(); window.dispatchEvent(new Event('togetherly:room-themes-changed')) }
  const toggle = async () => {
    if (!catalog) return
    setBusy(true); setError(null); setMessage(null)
    try { await setRoomThemesEnabled(!catalog.enabled); changed() }
    catch (e) { setError(e instanceof Error ? e.message : 'Tema ayarı değiştirilemedi.') }
    finally { setBusy(false) }
  }
  const upload = async (event: FormEvent) => {
    event.preventDefault()
    if (!file || !['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 256 * 1024) {
      setError('En fazla 256 KB PNG, JPEG veya WebP görseli seç.')
      return
    }
    setBusy(true); setError(null); setMessage(null)
    try {
      await uploadRoomTheme(name.trim(), file)
      setName(''); setFile(null); setPreview(null)
      if (fileInput.current) fileInput.current.value = ''
      setMessage('Tema eklendi.')
      changed()
    } catch (e) { setError(e instanceof Error ? e.message : 'Tema yüklenemedi.') }
    finally { setBusy(false) }
  }
  const remove = async (id: string, title: string) => {
    if (!window.confirm(`“${title}” kaldırılsın mı? Bu temayı kullanan odalar varsayılan görünüme döner.`)) return
    setBusy(true); setError(null); setMessage(null)
    try { await removeRoomTheme(id); setMessage('Tema kaldırıldı.'); changed() }
    catch (e) { setError(e instanceof Error ? e.message : 'Tema kaldırılamadı.') }
    finally { setBusy(false) }
  }
  return (
    <section className="admin-section">
      <h2>Oda temaları</h2>
      <p className="account-empty">Özel oda sahipleri ve moderatörleri bu temaları seçebilir. Seçimi kapatmak mevcut temaları değiştirmez.</p>
      {catalog && <button className="secondary-button" type="button" disabled={busy} onClick={() => void toggle()}>
        Tema seçimi: {catalog.enabled ? 'Açık · kapat' : 'Kapalı · aç'}
      </button>}
      <form className="admin-avatar-upload" onSubmit={(event) => void upload(event)}>
        <h3>Görselle tema ekle</h3>
        <label><span>Tema adı</span><input value={name} onChange={(event) => setName(event.target.value)} minLength={2} maxLength={30} required /></label>
        <label><span>Görsel dosyası</span><input ref={fileInput} type="file" accept="image/png,image/jpeg,image/webp" required onChange={(event) => {
          const nextFile = event.target.files?.[0] ?? null
          setFile(nextFile)
          setPreview(nextFile ? URL.createObjectURL(nextFile) : null)
        }} /></label>
        <small>PNG, JPEG veya WebP; en fazla 256 KB ve 1024×1024 piksel.</small>
        {preview && <div className="room-theme-preview" style={{ backgroundImage: `linear-gradient(#10131a99, #10131ac0), url("${preview}")` }}><strong>Yükleme ön izlemesi</strong></div>}
        <button className="primary-button" disabled={busy || !file || name.trim().length < 2}>Tema ekle</button>
      </form>
      {(error || catalogError) && <div><TransientError message={error ?? catalogError}><p className="form-error" role="alert">{error ?? catalogError}</p></TransientError><button type="button" onClick={refresh}>Tekrar dene</button></div>}
      {message && <p role="status">{message}</p>}
      {!catalog ? <p>Temalar yükleniyor…</p> : <div className="admin-room-themes">
        {catalog.themes.map((theme) => <ThemeEditor key={`${theme.id}:${theme.price}:${theme.order}:${theme.isDark}`} theme={theme} catalog={catalog} busy={busy}
          onRemove={() => void remove(theme.id, theme.name)} onSave={async (price, order, isDark) => {
            setBusy(true); setError(null); setMessage(null)
            try { await setRoomThemeOptions(theme.id, price, order, isDark); setMessage('Tema ayarları kaydedildi.'); changed() }
            catch (e) { setError(e instanceof Error ? e.message : 'Tema ayarları kaydedilemedi.') }
            finally { setBusy(false) }
          }} />)}
      </div>}
    </section>
  )
}

function ThemeEditor({ theme, catalog, busy, onRemove, onSave }: {
  theme: RoomTheme; catalog: RoomThemeCatalog; busy: boolean; onRemove: () => void; onSave: (price: number, order: number, isDark: boolean) => Promise<void>
}) {
  const [price, setPrice] = useState(String(theme.price))
  const [order, setOrder] = useState(String(theme.order))
  const [isDark, setIsDark] = useState(theme.isDark)
  const valid = /^\d+$/.test(price) && /^\d+$/.test(order) && Number(price) <= 1000000 && Number(order) <= 1000000
  return <article className="admin-room-theme">
    <div className="room-theme-swatch" style={roomThemeStyle(theme.id, catalog)} />
    <strong>{theme.name}</strong>
    <label>Tema tonu<select value={isDark ? 'dark' : 'light'} onChange={(event) => setIsDark(event.target.value === 'dark')}>
      <option value="dark">Koyu</option>
      <option value="light">Açık</option>
    </select></label>
    <small>Yazı rengi kartta bu seçime göre ayarlanır.</small>
    <label>Fiyat (altın)<input type="number" min="0" max="1000000" step="1" value={price} onChange={(event) => setPrice(event.target.value)} /></label>
    <label>Görünüm sırası<input type="number" min="0" max="1000000" step="1" value={order} onChange={(event) => setOrder(event.target.value)} /></label>
    <button type="button" className="secondary-button" disabled={busy || !valid || (Number(price) === theme.price && Number(order) === theme.order && isDark === theme.isDark)} onClick={() => void onSave(Number(price), Number(order), isDark)}>Kaydet</button>
    <button type="button" className="secondary-button" disabled={busy} onClick={onRemove}>Kaldır</button>
  </article>
}
