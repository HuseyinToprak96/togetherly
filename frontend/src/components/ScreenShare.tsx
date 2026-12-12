import { useEffect, useRef, useState } from 'react'
import type { ScreenShare } from '../lib/types'
import type { useScreenShare } from '../lib/useScreenShare'

type Screen = ReturnType<typeof useScreenShare>

export function ScreenShareControl({ screen, share, me, connected }: { screen: Screen; share: ScreenShare | null; me: string; connected: boolean }) {
  const own = share?.connectionId === me
  const label = own ? 'Ekran paylaşımını durdur' : share ? 'Odada ekran paylaşılıyor' : 'Ekran paylaş'
  return (
    <button type="button" className={`ghost-button room-toolbar-icon screen-share-control${own ? ' on' : ''}`}
      disabled={!connected || screen.busy || Boolean(share && !own)} aria-label={label} title={label}
      aria-pressed={own} onClick={() => void (own ? screen.stop() : screen.start())}>
      <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <rect x="3" y="4" width="18" height="13" rx="2" /><path d="M8 21h8M12 17v4M12 13V7m-3 3 3-3 3 3" />
      </svg>
    </button>
  )
}

export function ScreenSharePanel({ screen, share, me, name, canModerate }: {
  screen: Screen
  share: ScreenShare
  me: string
  name: string
  canModerate: boolean
}) {
  const video = useRef<HTMLVideoElement>(null)
  const [blocked, setBlocked] = useState(false)
  const own = share.connectionId === me
  useEffect(() => {
    const element = video.current
    if (!element || !screen.stream) return
    element.srcObject = screen.stream
    void element.play().then(() => setBlocked(false)).catch(() => setBlocked(true))
    return () => { element.srcObject = null }
  }, [screen.stream, share.shareId])
  return (
    <section className="screen-share-panel" aria-label="Ekran paylaşımı">
      <div className="screen-share-heading">
        <strong>{own ? 'Ekranını paylaşıyorsun' : `${name} ekranını paylaşıyor`}</strong>
        {(own || canModerate) && <button type="button" className="ghost-button" disabled={screen.busy}
          onClick={() => void screen.stop()}>Paylaşımı durdur</button>}
      </div>
      {screen.stream ? <video ref={video} autoPlay playsInline controls muted={own} /> : <p>Paylaşım bağlantısı bekleniyor…</p>}
      {blocked && <button type="button" className="secondary-button" onClick={() => {
        void video.current?.play().then(() => setBlocked(false)).catch(() => setBlocked(true))
      }}>Yayını oynat</button>}
      {own && screen.stream && screen.stream.getAudioTracks().length === 0 &&
        <p>Paylaşım sesi seçilmedi veya tarayıcı tarafından desteklenmiyor.</p>}
    </section>
  )
}
