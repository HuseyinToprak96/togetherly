import { useState } from 'react'
import { getRoomThemePrice, selectRoomTheme, type RoomThemeCatalog } from '../lib/api'
import { roomThemeStyle } from '../lib/roomThemes'
import { useSocialFeatures } from './SocialFeaturesProvider'

type Props = {
  roomId: string
  currentId: string | null
  initialId: string | null
  catalog: RoomThemeCatalog
  connected: boolean
  onPreview: (themeId: string | null) => void
  onShowRoom: () => void
  onApplied: () => void
}

export function RoomThemePicker({ roomId, currentId, initialId, catalog, connected, onPreview, onShowRoom, onApplied }: Props) {
  const { features } = useSocialFeatures()
  const [selected, setSelected] = useState(initialId)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const selectedTheme = catalog.themes.find((theme) => theme.id === selected)
  const save = async () => {
    setBusy(true)
    setError(null)
    try {
      const price = selected ? (await getRoomThemePrice(roomId, selected)).price : 0
      if (price > 0 && !window.confirm(`Bu tema bu oda için bir kez ${price} altın. Devam edilsin mi?`)) return
      await selectRoomTheme(roomId, selected, price)
      onApplied()
    }
    catch (e) { setError(e instanceof Error ? e.message : 'Tema kaydedilemedi.') }
    finally { setBusy(false) }
  }
  return (
    <section className="room-theme-picker" aria-labelledby="room-theme-title">
      <h3 id="room-theme-title">Oda teması</h3>
      {!catalog.enabled ? <p className="room-settings-description">Tema seçimi yönetici tarafından kapatıldı. Mevcut tema korunur.</p> : (
        <>
          <div className="room-theme-preview" style={roomThemeStyle(selected, catalog)}>
            <span>ÖN İZLEME</span><strong>{selectedTheme?.name ?? 'Varsayılan'}</strong>
            <small>Odanın ve oda kartının görünümü</small>
          </div>
          <div className="room-theme-grid">
            {[{ id: null, name: 'Varsayılan' }, ...catalog.themes].map((theme) => (
              <button type="button" className="room-theme-option" key={theme.id ?? 'default'} aria-pressed={selected === theme.id}
                onClick={() => { setSelected(theme.id); onPreview(theme.id) }}>
                <span className="room-theme-swatch" style={roomThemeStyle(theme.id, catalog)} />
                <span>{theme.name}{'price' in theme && theme.price > 0 && features?.gold ? ` · ${theme.price} altın` : ''}</span>
              </button>
            ))}
          </div>
          <button type="button" className="secondary-button" onClick={() => { onPreview(selected); onShowRoom() }}>
            Odayı tam önizle
          </button>
          <small className="room-settings-description">Ücretli temalar oda için bir kez satın alınır; gerçek ücret uygulamadan önce gösterilir.</small>
          <button type="button" className="secondary-button" disabled={busy || !connected || selected === currentId || (selected !== null && !selectedTheme)} onClick={() => void save()}>
            {busy ? 'Kaydediliyor…' : 'Temayı uygula'}
          </button>
        </>
      )}
      {error && <p className="form-error" role="alert">{error}</p>}
    </section>
  )
}
