import { useState } from 'react'
import { createRoot } from 'react-dom/client'
import { MinimizedRoomBar, type MinimizedRoomSummary } from './components/MinimizedRoomBar'
import './index.css'
import './App.css'

export function Preview() {
  const [playing, setPlaying] = useState(true)
  const [microphone, setMicrophone] = useState(true)
  const [track, setTrack] = useState(2)
  const [restored, setRestored] = useState(false)
  const trackNames = ['İyi ki Varsın', 'Bir Derdim Var', 'Senden Daha Güzel', 'Yalnızlık Senfonisi']
  const summary: MinimizedRoomSummary = {
    name: 'Şarkı Söyle',
    displayName: 'Ece Yılmaz',
    avatarId: null,
    voiceCount: 3,
    voiceCapacity: 6,
    listenerCount: 12,
    cameraCount: 2,
    activeGame: null,
    canUseYouTube: true,
    playback: {
      playing,
      canToggle: true,
      canPrevious: track > 1,
      canNext: track < trackNames.length,
      toggle: () => setPlaying((value) => !value),
      previous: () => setTrack((value) => Math.max(1, value - 1)),
      next: () => setTrack((value) => Math.min(trackNames.length, value + 1)),
    },
    microphone: {
      enabled: microphone,
      canToggle: true,
      toggle: async () => setMicrophone((value) => !value),
    },
  }

  return <main className="app-shell minimized-seed-preview">
    <header><span className="preview-brand">mimo</span><span>ÖRNEK VERİYLE ÖN İZLEME</span></header>
    <section className="preview-room">
      <div className="preview-room-heading"><span className="preview-live-dot" /> ODA KÜÇÜLTÜLDÜ</div>
      <h1>Arkadaşlarınla aynı ritimde.</h1>
      <p>Odaya dönmeden müziği ve mikrofonunu kontrol et.</p>
      <article className="preview-track">
        <div className="preview-album" aria-hidden="true">♫</div>
        <div><small>ŞİMDİ ÇALIYOR · {track}/{trackNames.length}</small><strong>{trackNames[track - 1]}</strong><span>Örnek çalma listesi · Mimo</span></div>
        <span className="preview-equalizer" aria-hidden="true"><i /><i /><i /><i /></span>
      </article>
      <div className="preview-members"><span>EY</span><span>BA</span><span>SD</span><span>+12</span><div><strong>3 kişi konuşuyor</strong><small>2 kamera açık · 12 dinleyici</small></div></div>
    </section>
    <footer>Kontrolleri deneyebilirsin · Mikrofon simgesine basarak açıp kapat</footer>
    {!restored && <MinimizedRoomBar summary={summary} unreadCount={2} onRestore={() => setRestored(true)} />}
    {restored && <button className="restore-preview" onClick={() => setRestored(false)}>Küçültülmüş odayı göster</button>}
  </main>
}

createRoot(document.getElementById('root')!).render(<Preview />)
