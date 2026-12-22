import { useEffect, useMemo, useRef, useState } from 'react'
import { findSticker, isStickerCatalogLoaded, loadStickerCatalog, searchStickers, stickerGroups, stickerImage, stickerText } from '../lib/stickers'

const pageSize = 48

function useStickerCatalog(enabled: boolean) {
  const [loaded, setLoaded] = useState(isStickerCatalogLoaded)
  const [error, setError] = useState(false)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    if (!enabled || loaded) return
    let active = true
    loadStickerCatalog().then(() => {
      if (active) { setLoaded(true); setError(false) }
    }).catch(() => { if (active) setError(true) })
    return () => { active = false }
  }, [enabled, loaded, attempt])
  return { loaded, error, retry: () => { setError(false); setAttempt((value) => value + 1) } }
}

export function MessageContent({ text }: { text: string }) {
  const { loaded, error, retry } = useStickerCatalog(text.startsWith('[Çıkartma: '))
  if (error) return <span>{text} <span role="alert">Çıkartma yüklenemedi. <button type="button" onClick={retry}>Tekrar dene</button></span></span>
  if (!loaded) return text
  const sticker = findSticker(text)
  return sticker ? <img className="message-sticker" src={stickerImage(sticker)} alt={`Çıkartma: ${sticker.label}`} /> : text
}

export function StickerPicker({ onSelect, disabled = false }: { onSelect: (text: string) => void; disabled?: boolean }) {
  const details = useRef<HTMLDetailsElement>(null)
  const [query, setQuery] = useState('')
  const [group, setGroup] = useState('')
  const [visibleCount, setVisibleCount] = useState(pageSize)
  const [open, setOpen] = useState(false)
  const { loaded, error, retry } = useStickerCatalog(open)
  const results = useMemo(() => loaded ? searchStickers(query, group) : [], [query, group, loaded])
  const fitPanel = () => {
    const picker = details.current
    const container = picker?.closest('.conversation-room-panel, .direct-message-dialog')
    if (!picker || !container || !picker.open) return
    const available = picker.getBoundingClientRect().top - Math.max(container.getBoundingClientRect().top, 0) - 16
    picker.style.setProperty('--sticker-picker-available', `${Math.max(0, available)}px`)
  }
  useEffect(() => {
    const container = details.current?.closest('.conversation-room-panel, .direct-message-dialog')
    const observer = new ResizeObserver(fitPanel)
    if (container) observer.observe(container)
    window.addEventListener('resize', fitPanel)
    return () => { observer.disconnect(); window.removeEventListener('resize', fitPanel) }
  }, [])
  return <details className="sticker-picker" ref={details} onToggle={(event) => { setOpen(event.currentTarget.open); fitPanel() }} onBlur={(event) => {
    if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false
  }}>
    <summary aria-label="Çıkartmalar" title="Çıkartmalar" aria-disabled={disabled}
      onClick={(event) => { if (disabled) event.preventDefault() }}>☺</summary>
    <div className="sticker-picker-panel" aria-label="Çıkartma seç">
      <input type="search" aria-label="Çıkartma ara" placeholder="Çıkartma ara…" value={query}
        onChange={(event) => { setQuery(event.target.value); setVisibleCount(pageSize) }} />
      <select aria-label="Çıkartma kategorisi" value={group}
        onChange={(event) => { setGroup(event.target.value); setVisibleCount(pageSize) }}>
        <option value="">Tüm kategoriler</option>
        {stickerGroups.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
      </select>
      <div className="sticker-picker-grid">
        {results.slice(0, visibleCount).map((sticker) => <button key={sticker.id} type="button" disabled={disabled}
          aria-label={sticker.label} title={sticker.label} onClick={() => {
            if (details.current) details.current.open = false
            onSelect(stickerText(sticker))
          }}><img loading="lazy" src={stickerImage(sticker)} alt="" /></button>)}
      </div>
      {error ? <p role="alert">Çıkartmalar yüklenemedi. <button type="button" onClick={retry}>Tekrar dene</button></p>
        : !loaded ? <p role="status">Çıkartmalar yükleniyor...</p>
          : results.length === 0 && <p className="sticker-picker-empty">Çıkartma bulunamadı.</p>}
      {visibleCount < results.length && <button className="sticker-picker-more" type="button"
        onClick={() => setVisibleCount((count) => count + pageSize)}>Daha fazla göster</button>}
    </div>
  </details>
}
