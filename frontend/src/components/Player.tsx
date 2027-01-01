import { useEffect, useMemo, useRef, useState } from 'react'
import { TransientError } from './TransientError'
import { detectMedia } from '../lib/media'
import { createAdapter, type PlayerAdapter } from '../lib/players'
import { createKaraokeVolume } from '../lib/karaokeVolume'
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
  songMode?: boolean
  karaokeMode?: boolean
  karaokeVolume?: number
  canSeekForward?: boolean
  canRewind?: boolean
  canSeek?: boolean
  canPause?: boolean
  passiveYouTube?: boolean
  backgrounded?: boolean
}

const SEEK_TOLERANCE = 1.5
const DRIFT_TOLERANCE = 2.5

function formatSongTime(seconds: number) {
  const total = Math.floor(Math.max(0, seconds))
  const minutes = Math.floor(total / 60)
  const remaining = String(total % 60).padStart(2, '0')
  return minutes >= 60
    ? `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}:${remaining}`
    : `${minutes}:${remaining}`
}

export function Player({ item, playback, serverOffset, onLocalChange, onEnded, onCountdown, queueOnly = false, songMode = false, karaokeMode = false, karaokeVolume = 25, canSeekForward = false, canRewind = false, canSeek = true, canPause = true, passiveYouTube = false, backgrounded = false }: Props) {
  const itemUrl = item?.url
  const itemId = item?.id
  const hostRef = useRef<HTMLDivElement>(null)
  const stageRef = useRef<HTMLDivElement>(null)
  const adapterRef = useRef<PlayerAdapter | null>(null)
  const karaokeVolumeControl = useRef(createKaraokeVolume())
  const karaokeSettings = useRef({ karaokeMode, karaokeVolume })
  const readyRef = useRef(false)
  const suppressUntil = useRef(0)
  /** False while the player is still moving towards the state we just applied (its events are echoes, not user actions). */
  const settled = useRef(true)
  const lastSample = useRef<{ t: number; at: number; paused: boolean } | null>(null)
  const backgroundResumeAttempted = useRef(false)
  const [needsClickForItem, setNeedsClickForItem] = useState<string | null>(null)
  const [playerError, setPlayerError] = useState<{ itemId: string; message: string } | null>(null)
  const [localVolume, setLocalVolume] = useState(100)
  const [fullscreen, setFullscreen] = useState(false)
  const [fullscreenError, setFullscreenError] = useState<string | null>(null)
  const [songPosition, setSongPosition] = useState(playback.position)
  const [songDuration, setSongDuration] = useState(0)
  const [seekDraft, setSeekDraft] = useState<{ itemId: string | undefined; value: number } | null>(null)
  const seekGesture = useRef<{ itemId: string | undefined; value: number | null } | null>(null)
  const [songProgressItemId, setSongProgressItemId] = useState(itemId)
  const songProgressItemRef = useRef(itemId)
  const playerErrorRef = useRef<string | null>(null)
  const extensionAvailable = useExtensionAvailable()
  const media = useMemo(() => (itemUrl ? detectMedia(itemUrl) : null), [itemUrl])
  const latest = useRef({ playback, serverOffset, onLocalChange, onEnded, itemId, queueOnly, songMode, canSeekForward, canRewind, canSeek, canPause, backgrounded })
  const playerItemId = media?.kind === 'youtube' ? null : itemId

  const applyKaraokeVolume = () => {
    const adapter = adapterRef.current
    karaokeVolumeControl.current(readyRef.current ? adapter : null, karaokeSettings.current.karaokeMode, karaokeSettings.current.karaokeVolume)
  }

  useEffect(() => {
    latest.current = { playback, serverOffset, onLocalChange, onEnded, itemId, queueOnly, songMode, canSeekForward, canRewind, canSeek, canPause, backgrounded }
    playerErrorRef.current = playerError && playerError.itemId === itemId ? playerError.message : null
  })

  useEffect(() => {
    if (passiveYouTube && readyRef.current && adapterRef.current?.getVolume)
      setLocalVolume(adapterRef.current.getVolume())
  }, [passiveYouTube, itemId])

  useEffect(() => {
    const update = () => setFullscreen(stageRef.current !== null && document.fullscreenElement === stageRef.current)
    document.addEventListener('fullscreenchange', update)
    return () => document.removeEventListener('fullscreenchange', update)
  }, [])

  const expected = () => {
    const { playback: p, serverOffset: offset } = latest.current
    return Math.max(0, p.position + (p.playing ? (Date.now() + offset - p.updatedAt) / 1000 : 0))
  }

  const isBackgroundPlayback = () => media?.kind === 'youtube' &&
    (latest.current.backgrounded || document.visibilityState === 'hidden')

  /** Brings the local player in line with the shared room state. */
  const applyRoomState = () => {
    const adapter = adapterRef.current
    if (!adapter || !readyRef.current) return
    const target = expected()
    settled.current = false
    suppressUntil.current = Date.now() + 1500
    if (adapter.canSeek && Math.abs(adapter.time() - target) > SEEK_TOLERANCE) adapter.seek(target)
    if (latest.current.playback.playing) {
      if (isBackgroundPlayback()) backgroundResumeAttempted.current = true
      adapter.play()
    } else adapter.pause()
    lastSample.current = null
  }

  const maintainBackgroundPlayback = () => {
    if (!isBackgroundPlayback()) return false
    lastSample.current = null
    const adapter = adapterRef.current
    if (adapter && readyRef.current) {
      const playing = latest.current.playback.playing
      if ((!playing && !adapter.paused()) ||
          (playing && adapter.paused() && !backgroundResumeAttempted.current && !playerErrorRef.current))
        applyRoomState()
    }
    return true
  }

  const rejectDisallowedSeek = (time: number, ended = false) => {
    const difference = time - expected()
    const disallowed = latest.current.queueOnly
      ? (!ended && difference < -SEEK_TOLERANCE && !latest.current.canRewind) ||
        (difference > SEEK_TOLERANCE && !latest.current.canSeekForward)
      : !latest.current.canSeek && (difference > SEEK_TOLERANCE || !ended && difference < -SEEK_TOLERANCE)
    if (disallowed) {
      applyRoomState()
      return true
    }
    return false
  }

  /** Called when the local user interacts with the player; shares the change with the room. */
  const reportLocal = () => {
    const adapter = adapterRef.current
    if (!adapter || !readyRef.current) return
    if (maintainBackgroundPlayback()) return
    const playing = !adapter.paused()
    const time = adapter.time()
    if (playing !== latest.current.playback.playing && !latest.current.canPause) {
      applyRoomState()
      return
    }
    if (playing === latest.current.playback.playing && Math.abs(time - expected()) < SEEK_TOLERANCE) {
      settled.current = true
      return
    }
    if (!settled.current && Date.now() < suppressUntil.current) return
    if (rejectDisallowedSeek(time)) return
    settled.current = true
    latest.current.onLocalChange(playing, time)
  }

  useEffect(() => {
    const host = hostRef.current
    if (!media || !host || !itemId) return
    readyRef.current = false
    setPlayerError(null)
    const adapter = createAdapter(media, host, {
      ready: () => {
        readyRef.current = true
        setPlayerError(null)
        applyKaraokeVolume()
        if (adapterRef.current?.getVolume) setLocalVolume(adapterRef.current.getVolume())
        applyRoomState()
      },
      play: () => {
        setPlayerError(null)
        setNeedsClickForItem(null)
        reportLocal()
      },
      pause: reportLocal,
      seek: reportLocal,
      ended: () => {
        if (rejectDisallowedSeek(adapterRef.current?.time() ?? 0, true)) return
        const currentItemId = latest.current.itemId
        if (currentItemId) latest.current.onEnded(currentItemId)
      },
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
        const currentItemId = latest.current.itemId
        if (currentItemId) {
          setPlayerError({ itemId: currentItemId, message: messages[code] ?? `YouTube oynatma hatası (${code}).` })
        }
        setNeedsClickForItem(null)
      },
      autoplayBlocked: () => {
        const currentItemId = latest.current.itemId
        if (currentItemId) setNeedsClickForItem(currentItemId)
      },
    })
    adapterRef.current = adapter
    return () => {
      adapter?.destroy()
      adapterRef.current = null
      readyRef.current = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [media?.kind, playerItemId])

  useEffect(() => {
    karaokeSettings.current = { karaokeMode, karaokeVolume }
    applyKaraokeVolume()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [karaokeMode, karaokeVolume])

  useEffect(() => {
    if (!media || !itemId) return
    if (media.kind === 'youtube' && media.id) {
      adapterRef.current?.loadVideo?.(media.id, expected(), latest.current.playback.playing)
      applyRoomState()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [itemId, media?.id])

  useEffect(() => {
    if (playback.source !== 'local') applyRoomState()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playback])

  useEffect(() => {
    if (media?.kind !== 'youtube') return
    const syncVisibility = () => {
      backgroundResumeAttempted.current = false
      lastSample.current = null
      if (!maintainBackgroundPlayback()) applyRoomState()
    }
    document.addEventListener('visibilitychange', syncVisibility)
    syncVisibility()
    return () => document.removeEventListener('visibilitychange', syncVisibility)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [media?.kind, backgrounded])

  // Heartbeat: detect manual seeks, correct drift and spot blocked autoplay.
  useEffect(() => {
    const timer = window.setInterval(() => {
      const adapter = adapterRef.current
      if (!adapter || !readyRef.current) return
      if (latest.current.songMode && (adapter.isCurrentVideo?.() ?? true)) {
        if (songProgressItemRef.current !== latest.current.itemId) {
          songProgressItemRef.current = latest.current.itemId
          seekGesture.current = null
          setSeekDraft(null)
        }
        const duration = adapter.duration?.() ?? 0
        setSongProgressItemId(latest.current.itemId)
        setSongDuration(Number.isFinite(duration) && duration > 0 ? duration : 0)
        const position = adapter.time()
        setSongPosition(Number.isFinite(position) ? Math.max(0, position) : 0)
      }
      if (maintainBackgroundPlayback()) return
      const now = Date.now()
      const time = adapter.time()
      const paused = adapter.paused()
      const p = latest.current.playback
      const previous = lastSample.current
      lastSample.current = { t: time, at: now, paused }
      if (!settled.current && now < suppressUntil.current) return

      if (media?.kind === 'youtube' && previous && now - previous.at > 3000) {
        applyRoomState()
        return
      }
      if ((!latest.current.queueOnly && !latest.current.canSeek) && rejectDisallowedSeek(time)) return
      if (previous) {
        const predicted = previous.t + (previous.paused ? 0 : (now - previous.at) / 1000)
        if (Math.abs(time - predicted) > DRIFT_TOLERANCE && Math.abs(time - expected()) > SEEK_TOLERANCE) return reportLocal()
      }
      if (p.playing && !paused && adapter.canSeek && Math.abs(time - expected()) > DRIFT_TOLERANCE) {
        settled.current = false
        suppressUntil.current = now + 1500
        adapter.seek(expected())
      }
      const needsClick = !playerErrorRef.current && p.playing && paused && media?.kind !== 'external'
      setNeedsClickForItem(needsClick ? latest.current.itemId ?? null : null)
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
  const needsClick = Boolean(itemId && needsClickForItem === itemId)
  const currentPlayerError = playerError && playerError.itemId === itemId ? playerError.message : null
  const showSongMode = songMode && media.kind === 'youtube'
  const passivePlayer = media.kind === 'youtube' && passiveYouTube && !showSongMode
  const progressIsCurrent = songProgressItemId === itemId
  const activeSongPosition = progressIsCurrent ? songPosition : playback.position
  const activeSongDuration = progressIsCurrent ? songDuration : 0
  const displayedSongPosition = progressIsCurrent && seekDraft && seekDraft.itemId === itemId
    ? seekDraft.value
    : activeSongPosition
  const seekSong = (requestedPosition: number) => {
    const adapter = adapterRef.current
    if (!adapter || !readyRef.current || activeSongDuration <= 0) return
    const target = Math.max(0, Math.min(activeSongDuration, requestedPosition))
    const delta = target - expected()
    const allowed = latest.current.queueOnly
      ? (delta >= -SEEK_TOLERANCE || latest.current.canRewind) &&
        (delta <= SEEK_TOLERANCE || latest.current.canSeekForward)
      : latest.current.canSeek
    if (!allowed || rejectDisallowedSeek(target)) {
      setSeekDraft(null)
      return
    }
    settled.current = false
    suppressUntil.current = Date.now() + 1500
    adapter.seek(target)
    songProgressItemRef.current = itemId
    setSongProgressItemId(itemId)
    setSongPosition(target)
    setSeekDraft(null)
    latest.current.onLocalChange(
      latest.current.canPause ? !adapter.paused() : latest.current.playback.playing,
      target)
  }
  const finishSeekGesture = (commit: boolean) => {
    const gesture = seekGesture.current
    seekGesture.current = null
    setSeekDraft(null)
    if (commit && gesture && gesture.itemId === itemId && gesture.value !== null) seekSong(gesture.value)
  }
  const toggleSongPlayback = () => {
    const adapter = adapterRef.current
    if (!adapter || !readyRef.current || !latest.current.canPause) return
    if (adapter.paused()) adapter.play()
    else adapter.pause()
  }
  const toggleFullscreen = async () => {
    try {
      if (!stageRef.current) throw new Error('Video ekranı bulunamadı.')
      if (document.fullscreenElement === stageRef.current) await document.exitFullscreen()
      else await stageRef.current.requestFullscreen()
      setFullscreenError(null)
    } catch (error) {
      setFullscreenError(error instanceof Error ? error.message : 'Tam ekran açılamadı.')
    }
  }
  return (
    <div ref={stageRef} className={`player-stage ${media.kind} ${media.audioOnly ? 'audio' : ''}${showSongMode ? ' song-mode' : ''}${passivePlayer ? ' player-passive' : ''}`}>
      <div ref={hostRef} className="player-host" inert={passivePlayer || undefined} />
      {passivePlayer && <div className="player-passive-controls">
        <label>
          <span>Ses</span>
          <input type="range" min={0} max={100} value={localVolume} aria-label="Video sesi"
            onChange={(event) => {
              const volume = Number(event.currentTarget.value)
              setLocalVolume(volume)
              adapterRef.current?.setVolume?.(volume)
            }} />
        </label>
        <button type="button" className="secondary-button" disabled={!fullscreen && !document.fullscreenEnabled}
          aria-label={fullscreen ? 'Tam ekrandan çık' : 'Videoyu tam ekran yap'}
          onClick={() => void toggleFullscreen()}>{fullscreen ? 'Tam ekrandan çık' : 'Tam ekran'}</button>
        {fullscreenError && <TransientError message={fullscreenError} onDismiss={() => setFullscreenError(null)}>
          <p className="form-error" role="alert">{fullscreenError}</p>
        </TransientError>}
      </div>}
      {showSongMode && (
        <div className="song-mode-overlay" role="group" aria-label="Şarkı oynatıcısı">
          <div className="song-mode-cover" aria-hidden="true">
            <img
              src={item.thumbnailUrl || `https://i.ytimg.com/vi/${media.id}/hqdefault.jpg`}
              alt=""
              onError={(event) => { event.currentTarget.style.display = 'none' }}
            />
            <span>♪</span>
          </div>
          <div className="song-mode-content">
            <span className="song-mode-label">ŞARKI DİNLE</span>
            <h2 title={item.title}>{item.title}</h2>
            <p>{item.author || 'YouTube'}</p>
            <div className="song-mode-progress">
              <input
                type="range"
                aria-label="Şarkı konumu"
                aria-valuetext={`${formatSongTime(displayedSongPosition)} / ${activeSongDuration > 0 ? formatSongTime(activeSongDuration) : '--:--'}`}
                min={0}
                max={activeSongDuration}
                step={1}
                value={Math.max(0, Math.min(activeSongDuration, displayedSongPosition))}
                disabled={activeSongDuration <= 0 || (!canSeekForward && !canRewind)}
                onPointerDown={() => { seekGesture.current = { itemId, value: null } }}
                onChange={(event) => {
                  const value = Number(event.currentTarget.value)
                  const gesture = seekGesture.current
                  if (gesture && gesture.itemId === itemId) {
                    gesture.value = value
                    setSeekDraft({ itemId, value })
                  } else seekSong(value)
                }}
                onPointerUp={() => finishSeekGesture(true)}
                onPointerCancel={() => finishSeekGesture(false)}
                onBlur={() => finishSeekGesture(true)}
              />
              <div className="song-mode-time">
                <span>{formatSongTime(displayedSongPosition)}</span>
                <span>{activeSongDuration > 0 ? formatSongTime(activeSongDuration) : '--:--'}</span>
              </div>
            </div>
            <div className="song-mode-controls">
              <button type="button" className="song-mode-skip" aria-label="10 saniye geri sar" title="10 saniye geri sar"
                disabled={!canRewind || activeSongDuration <= 0} onClick={() => seekSong(activeSongPosition - 10)}>−10</button>
              <button type="button" className="song-mode-play"
                aria-label={canPause ? playback.playing ? 'Duraklat' : 'Oynat' : queueOnly ? 'Oynatmayı yalnızca yönetici kontrol edebilir' : 'Yalnızca kurucu veya moderatör duraklatabilir'}
                title={!canPause ? queueOnly ? 'Oynatmayı yalnızca yönetici kontrol edebilir' : 'Yalnızca kurucu veya moderatör duraklatabilir' : undefined}
                disabled={!canPause}
                onClick={toggleSongPlayback}>{playback.playing ? 'Ⅱ' : '▶'}</button>
              <button type="button" className="song-mode-skip" aria-label="10 saniye ileri sar" title="10 saniye ileri sar"
                disabled={!canSeekForward || activeSongDuration <= 0} onClick={() => seekSong(activeSongPosition + 10)}>+10</button>
            </div>
          </div>
        </div>
      )}
      {currentPlayerError && (
        <div className="player-error">
          <TransientError message={currentPlayerError}><div role="alert"><strong>Bu video burada oynatılamadı</strong>
          <p>{currentPlayerError}</p></div></TransientError>
          <a className="primary-button" href={item.url} target="_blank" rel="noopener noreferrer">
            YouTube'da aç ↗
          </a>
        </div>
      )}
      {isExternal && (
        <div className="external-card" style={{ background: `radial-gradient(circle at 20% 0%, ${media.color}55, transparent 60%), var(--media-card-base)` }}>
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
              setNeedsClickForItem(null)
              if (media.kind === 'youtube') {
                const attemptedItemId = itemId
                window.setTimeout(() => {
                  if (attemptedItemId && latest.current.itemId === attemptedItemId && adapterRef.current?.paused()) {
                    setPlayerError({
                      itemId: attemptedItemId,
                      message: 'Oynatıcı başlamadı. Video gömülü oynatmayı engelliyor olabilir veya tarayıcı bu videoyu desteklemiyor.',
                    })
                    setNeedsClickForItem(null)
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
