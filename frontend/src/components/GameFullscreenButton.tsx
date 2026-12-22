import { useEffect, useState } from 'react'

export function GameFullscreenButton({ active, onError }: { active: boolean; onError: (message: string) => void }) {
  const [fullscreen, setFullscreen] = useState(() => typeof document !== 'undefined' && Boolean(document.fullscreenElement))
  const supported = typeof document !== 'undefined' && Boolean(document.fullscreenEnabled)

  useEffect(() => {
    const update = () => setFullscreen(Boolean(document.fullscreenElement))
    document.addEventListener('fullscreenchange', update)
    return () => document.removeEventListener('fullscreenchange', update)
  }, [])

  const toggle = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen()
      else await document.documentElement.requestFullscreen()
    } catch (cause) {
      console.error('Oyun tam ekranı değiştirilemedi.', cause)
      onError('Tam ekran değiştirilemedi. Tarayıcı ayarlarını kontrol et.')
    }
  }

  const label = fullscreen ? 'Tam ekrandan çık' : 'Oyunu tam ekran yap'
  if (!active && !fullscreen) return null
  return (
    <button type="button" className="ghost-button room-toolbar-icon" onClick={() => void toggle()}
      disabled={!fullscreen && !supported} aria-label={label} title={supported || fullscreen ? label : 'Tarayıcı tam ekranı desteklemiyor'} aria-pressed={fullscreen}>
      <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        {fullscreen ? <path d="M4 8h4V4m8 0v4h4M4 16h4v4m8 0v-4h4" /> : <path d="M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5" />}
      </svg>
    </button>
  )
}
