import { useState } from 'react'
import type { RoomThemeCatalog } from '../lib/api'
import { roomThemeStyle } from '../lib/roomThemes'
import { useSocialFeatures } from './SocialFeaturesProvider'

type Props = {
  currentId: string | null
  initialId: string | null
  catalog: RoomThemeCatalog
  connected: boolean
  onPreview: (themeId: string | null) => void
  onShowRoom: () => void
  onApply: (themeId: string | null) => Promise<boolean>
}

export function RoomThemePicker({ currentId, initialId, catalog, connected, onPreview, onShowRoom, onApply }: Props) {
  const { features } = useSocialFeatures()
  const [selected, setSelected] = useState(initialId)
  const [busy, setBusy] = useState(false)
  const selectedTheme = catalog.themes.find((theme) => theme.id === selected)
  const save = async () => {
    setBusy(true)
    try {
      await onApply(selected)
    }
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
          <button type="button" className="secondary-button room-theme-apply-button" disabled={busy || !connected || selected === currentId || (selected !== null && !selectedTheme)} onClick={() => void save()}>
            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <path d="M5 4h12l3 3v13H4V4h1Z" /><path d="M8 4v6h8V4M8 20v-6h8v6" />
            </svg>
            {busy ? 'Kaydediliyor…' : 'Temayı uygula'}
          </button>
        </>
      )}
    </section>
  )
}
