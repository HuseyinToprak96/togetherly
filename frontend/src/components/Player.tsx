import { useEffect, useMemo, useRef, useState } from 'react'
import { detectMedia } from '../lib/media'
import { createAdapter, type PlayerAdapter } from '../lib/players'
import { useExtensionAvailable } from '../lib/useExtension'
import type { Playback, QueueItem } from '../lib/types'

type Props = {
  item: QueueItem | null
  playback: Playback
  serverOffset: number
  onLocalChange: (playing: boolean, position: number) => void
  onEnded: (itemId: string) => void
  onCountdown: () => void
  queueOnly?: boolean
}

const SEEK_TOLERANCE = 1.5
const DRIFT_TOLERANCE = 2.5

export function Player({ item, playback, serverOffset, onLocalChange, onEnded, onCountdown, queueOnly = false }: Props) {
  const hostRef = useRef<HTMLDivElement>(null)
  const adapterRef = useRef<PlayerAdapter | null>(null)
  const readyRef = useRef(false)
  const suppressUntil = useRef(0)
  /** False while the player is still moving towards the state we just applied (its events are echoes, not user actions). */
  const settled = useRef(true)
  const lastSample = useRef<{ t: number; at: number; paused: boolean } | null>(null)
  const latest = useRef({ playback, serverOffset, onLocalChange, onEnded })
  const [needsClick, setNeedsClick] = useState(false)
  const [playerError, setPlayerError] = useState<string | null>(null)
  const playerErrorRef = useRef(playerError)
  const extensionAvailable = useExtensionAvailable()
  const itemUrl = item?.url
  const media = useMemo(() => (itemUrl ? detectMedia(itemUrl) : null), [itemUrl])

  useEffect(() => {
    latest.current = { playback, serverOffset, onLocalChange, onEnded }
    playerErrorRef.current = playerError
  })

  const expected = () => {
    const { playback: p, serverOffset: offset } = latest.current
    return Math.max(0, p.position + (p.playing ? (Date.now() + offset - p.updatedAt) / 1000 : 0))
  }

  /** Brings the local player in line with the shared room state. */
  const applyRoomState = () => {
    const adapter = adapterRef.current
    if (!adapter || !readyRef.current) return
    const target = expected()
    settled.current = false
    suppressUntil.current = Date.now() + 1500
    if (adapter.canSeek && Math.abs(adapter.time() - target) > SEEK_TOLERANCE) adapter.seek(target)
    if (latest.current.playback.playing) adapter.play()
    else adapter.pause()
    lastSample.current = null
  }

  /** Called when the local user interacts with the player; shares the change with the room. */
  const reportLocal = () => {
    const adapter = adapterRef.current
    if (!adapter || !readyRef.current) return
    const playing = !adapter.paused()
    const time = adapter.time()
    if (playing === latest.current.playback.playing && Math.abs(time - expected()) < SEEK_TOLERANCE) {
      settled.current = true
      return
    }
    if (!settled.current && Date.now() < suppressUntil.current) return
    settled.current = true
    latest.current.onLocalChange(playing, time)
  }

  const itemId = item?.id
  useEffect(() => {
    const host = hostRef.current
    if (!media || !host || !itemId) return
    readyRef.current = false
    setNeedsClick(false)
    setPlayerError(null)
    const adapter = createAdapter(media, host, {
      ready: () => {
        readyRef.current = true
        setPlayerError(null)
        applyRoomState()
      },
      play: () => {
        setPlayerError(null)
        reportLocal()
      },
      pause: reportLocal,
      seek: reportLocal,
      ended: () => latest.current.onEnded(itemId),
      error: (code) => {
        const messages: Record<number, string> = {
          [-1]: 'YouTube oynatıcısı yüklenemedi. Bağlantını kontrol et veya videoyu YouTube’da aç.',
          2: 'YouTube bağlantısı geçersiz görünüyor.',
          5: 'Tarayıcı bu videonun YouTube oynatıcısında oynatılmasını desteklemiyor.',
          100: 'Video kaldırılmış, gizli veya artık kullanılamıyor.',
          101: 'Video sahibi bu videonun başka sitelerde oynatılmasına izin vermiyor.',
          150: 'Video sahibi bu videonun başka sitelerde oynatılmasına izin vermiyor.',
          153: 'YouTube oynatıcı bu sayfayı doğrulayamadı. Sayfayı yenileyip tekrar dene.',
        }
        setPlayerError(messages[code] ?? `YouTube oynatma hatası (${code}).`)
        setNeedsClick(false)
      },
      autoplayBlocked: () => setNeedsClick(true),
    })
    adapterRef.current = adapter
    return () => {
      adapter?.destroy()
      adapterRef.current = null
      readyRef.current = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [media, itemId])

  useEffect(() => {
    if (playback.source !== 'local') applyRoomState()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playback])

  // Heartbeat: detect manual seeks, correct drift and spot blocked autoplay.
  useEffect(() => {
    const timer = window.setInterval(() => {
      const adapter = adapterRef.current
      if (!adapter || !readyRef.current) return
      const now = Date.now()
      const time = adapter.time()
      const paused = adapter.paused()
      const p = latest.current.playback
      const previous = lastSample.current
      lastSample.current = { t: time, at: now, paused }
      if (!settled.current && now < suppressUntil.current) return

      if (previous) {
        const predicted = previous.t + (previous.paused ? 0 : (now - previous.at) / 1000)
        if (Math.abs(time - predicted) > DRIFT_TOLERANCE && Math.abs(time - expected()) > SEEK_TOLERANCE) return reportLocal()
      }
      if (p.playing && !paused && adapter.canSeek && Math.abs(time - expected()) > DRIFT_TOLERANCE) {
        settled.current = false
        suppressUntil.current = now + 1500
        adapter.seek(expected())
      }
      setNeedsClick(!playerErrorRef.current && p.playing && paused && media?.kind !== 'external')
    }, 1000)
    return () => window.clearInterval(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [media])

  if (!item || !media) {
    return (
      <div className="player-empty">
        <div className="empty-icon">▶</div>
        <h3>Henüz bir şey oynatılmıyor</h3>
        <p>{queueOnly ? 'YouTube aramasından sıraya şarkı ekleyebilirsin. Sıra otomatik oynatılır.' : 'YouTube aramasından bir videoyu hemen oynatabilir ya da sıraya ekleyebilirsin. Oda katılımcılarının ekranında senkron oynatılır.'}</p>
      </div>
    )
  }

  const isExternal = media.kind === 'external'
  return (
    <div className={`player-stage ${media.kind} ${media.audioOnly ? 'audio' : ''}`}>
      <div ref={hostRef} className="player-host" />
      {playerError && (
        <div className="player-error">
          <strong>Bu video burada oynatılamadı</strong>
          <p>{playerError}</p>
          <a className="primary-button" href={item.url} target="_blank" rel="noopener noreferrer">
            YouTube'da aç ↗
          </a>
        </div>
      )}
      {isExternal && (
        <div className="external-card" style={{ background: `radial-gradient(circle at 20% 0%, ${media.color}55, transparent 60%), #15161b` }}>
          <span className="art-label">{media.service}</span>
          <h3>{item.title}</h3>
          <p className="external-text">
            {media.bridge
              ? `${media.service} içerikleri telif koruması (DRM) nedeniyle buraya gömülemez. Herkes kendi hesabıyla açar, oynatma senkron kalır.`
              : 'Bu site gömülemiyor. Herkes bağlantıyı kendi sekmesinde açsın, geri sayımla birlikte başlatın.'}
          </p>
          <div className="external-actions">
            <a className="primary-button" href={item.url} target="_blank" rel="noopener noreferrer">
              {media.service}'te aç ↗
            </a>
            <button className="secondary-button" onClick={onCountdown}>
              3‑2‑1 geri sayım
            </button>
          </div>
          {media.bridge && (
            <p className={`extension-status ${extensionAvailable ? 'ok' : ''}`}>
              {extensionAvailable
                ? '✓ GatherMates eklentisi bağlı — açtığın sekmedeki oynat/durdur/ileri sar herkesle senkron.'
                : 'Otomatik senkron için ücretsiz GatherMates eklentisini kur (Chrome/Edge). Eklenti yoksa geri sayımı kullan.'}
            </p>
          )}
        </div>
      )}
      {needsClick && (
        <div className="sync-overlay">
          <button
            className="sync-play"
            onClick={() => {
              applyRoomState()
              setNeedsClick(false)
              if (media.kind === 'youtube') {
                window.setTimeout(() => {
                  if (adapterRef.current?.paused()) {
                    setPlayerError('Oynatıcı başlamadı. Video gömülü oynatmayı engelliyor olabilir veya tarayıcı bu videoyu desteklemiyor.')
                    setNeedsClick(false)
                  }
                }, 4000)
              }
            }}
          >
            <span>▶</span>Oynatmak için tıkla
          </button>
          {media.kind === 'youtube' && (
            <a className="sync-fallback" href={item.url} target="_blank" rel="noopener noreferrer">
              Başlamazsa YouTube’da aç ↗
            </a>
          )}
        </div>
      )}
    </div>
  )
}
