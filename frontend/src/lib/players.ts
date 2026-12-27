import { extensionBridge } from './extension'
import { detectMedia, type MediaInfo } from './media'

export type PlayerEvents = {
  ready(): void
  play(): void
  pause(): void
  seek(): void
  ended(): void
  error?(code: number): void
  autoplayBlocked?(): void
}

/** Common surface every embedded player is wrapped into so the sync engine can drive them identically. */
export interface PlayerAdapter {
  readonly canSeek: boolean
  play(): void
  pause(): void
  seek(seconds: number): void
  loadVideo?(videoId: string, startSeconds: number, play: boolean): void
  time(): number
  paused(): boolean
  duration?(): number
  setVolume?(volume: number): void
  getVolume?(): number
  isCurrentVideo?(): boolean
  destroy(): void
}

const scripts = new Map<string, Promise<void>>()

function loadScript(src: string): Promise<void> {
  let promise = scripts.get(src)
  if (!promise) {
    promise = new Promise<void>((resolve, reject) => {
      const script = document.createElement('script')
      script.src = src
      script.async = true
      script.onload = () => resolve()
      script.onerror = () => {
        scripts.delete(src)
        reject(new Error(`Script yüklenemedi: ${src}`))
      }
      document.head.appendChild(script)
    })
    scripts.set(src, promise)
  }
  return promise
}

let youTubeApi: Promise<NonNullable<Window['YT']>> | undefined
function loadYouTube() {
  youTubeApi ??= new Promise((resolve) => {
    if (window.YT?.Player) return resolve(window.YT)
    const previous = window.onYouTubeIframeAPIReady
    window.onYouTubeIframeAPIReady = () => {
      previous?.()
      resolve(window.YT!)
    }
    void loadScript('https://www.youtube.com/iframe_api')
  })
  return youTubeApi
}

let spotifyApi: Promise<SpotifyIFrameAPI> | undefined
function loadSpotify() {
  spotifyApi ??= new Promise((resolve) => {
    window.onSpotifyIframeApiReady = (api) => resolve(api)
    void loadScript('https://open.spotify.com/embed/iframe-api/v1')
  })
  return spotifyApi
}

/** Tracks a position reported by events and extrapolates it while playing. */
function clock() {
  let position = 0
  let at = performance.now()
  let isPaused = true
  return {
    set(seconds: number, paused = isPaused) {
      position = seconds
      at = performance.now()
      isPaused = paused
    },
    setPaused(paused: boolean) {
      this.set(this.get(), paused)
    },
    get: () => position + (isPaused ? 0 : (performance.now() - at) / 1000),
    paused: () => isPaused,
  }
}

function child(host: HTMLElement, tag = 'div') {
  const el = document.createElement(tag)
  el.className = 'embed'
  host.appendChild(el)
  return el
}

function youtube(media: MediaInfo, host: HTMLElement, ev: PlayerEvents): PlayerAdapter {
  const el = child(host)
  let player: YTPlayer | null = null
  let destroyed = false
  const initialVideoId = media.id!
  let requestedVideoId = initialVideoId
  let requestedStartSeconds = 0
  let shouldPlayRequestedVideo = false
  const loadRequestedVideo = () => {
    if (!player) return
    if (shouldPlayRequestedVideo) player.loadVideoById(requestedVideoId, requestedStartSeconds)
    else player.cueVideoById(requestedVideoId, requestedStartSeconds)
  }
  void loadYouTube().then((YT) => {
    if (destroyed) return
    const instance = new YT.Player(el, {
      videoId: initialVideoId,
      width: '100%',
      height: '100%',
      playerVars: { rel: 0, playsinline: 1, modestbranding: 1 },
      events: {
        onReady: () => {
          player = instance
          const iframe = instance.getIframe()
          iframe.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen'
          iframe.referrerPolicy = 'strict-origin-when-cross-origin'
          if (requestedVideoId !== initialVideoId) loadRequestedVideo()
          ev.ready()
        },
        onStateChange: ({ data }) => {
          if (data === 1) ev.play()
          else if (data === 2) ev.pause()
          else if (data === 0) ev.ended()
        },
        onError: ({ data }) => ev.error?.(data),
        onAutoplayBlocked: () => ev.autoplayBlocked?.(),
      },
    })
  }).catch(() => {
    if (!destroyed) ev.error?.(-1)
  })
  return {
    canSeek: true,
    play: () => player?.playVideo(),
    pause: () => player?.pauseVideo(),
    seek: (t) => player?.seekTo(t, true),
    loadVideo: (videoId, startSeconds, play) => {
      if (videoId === requestedVideoId) return
      requestedVideoId = videoId
      requestedStartSeconds = Math.max(0, startSeconds)
      shouldPlayRequestedVideo = play
      loadRequestedVideo()
    },
    time: () => player?.getCurrentTime() ?? 0,
    duration: () => player?.getDuration() ?? 0,
    setVolume: (volume) => player?.setVolume(volume),
    getVolume: () => player?.getVolume() ?? 100,
    isCurrentVideo: () => {
      const currentUrl = player?.getVideoUrl()
      return !!currentUrl && detectMedia(currentUrl)?.id === requestedVideoId
    },
    paused: () => {
      const state = player?.getPlayerState()
      return state !== 1 && state !== 3
    },
    destroy: () => {
      destroyed = true
      player?.destroy()
      host.replaceChildren()
    },
  }
}

function soundcloud(media: MediaInfo, host: HTMLElement, ev: PlayerEvents): PlayerAdapter {
  const iframe = child(host, 'iframe') as HTMLIFrameElement
  iframe.allow = 'autoplay'
  iframe.src = `https://w.soundcloud.com/player/?url=${encodeURIComponent(media.url)}&auto_play=false&visual=true&show_comments=false`
  const c = clock()
  let widget: SCWidget | null = null
  void loadScript('https://w.soundcloud.com/player/api.js').then(() => {
    const w = window.SC!.Widget(iframe)
    const E = window.SC!.Widget.Events
    w.bind(E.READY, () => {
      widget = w
      ev.ready()
    })
    w.bind(E.PLAY, () => {
      c.setPaused(false)
      ev.play()
    })
    w.bind(E.PAUSE, () => {
      c.setPaused(true)
      ev.pause()
    })
    w.bind(E.FINISH, () => {
      c.setPaused(true)
      ev.ended()
    })
    w.bind(E.PLAY_PROGRESS, (d) => d && c.set(d.currentPosition / 1000))
    w.bind(E.SEEK, (d) => {
      if (d) c.set(d.currentPosition / 1000)
      ev.seek()
    })
  })
  return {
    canSeek: true,
    play: () => widget?.play(),
    pause: () => widget?.pause(),
    seek: (t) => {
      widget?.seekTo(t * 1000)
      c.set(t)
    },
    time: c.get,
    paused: c.paused,
    destroy: () => host.replaceChildren(),
  }
}

function vimeo(media: MediaInfo, host: HTMLElement, ev: PlayerEvents): PlayerAdapter {
  const el = child(host)
  const c = clock()
  let player: VimeoPlayer | null = null
  let destroyed = false
  void loadScript('https://player.vimeo.com/api/player.js').then(() => {
    if (destroyed) return
    const p = new window.Vimeo!.Player(el, { url: media.url })
    p.on('play', () => {
      c.setPaused(false)
      ev.play()
    })
    p.on('pause', () => {
      c.setPaused(true)
      ev.pause()
    })
    p.on('ended', () => {
      c.setPaused(true)
      ev.ended()
    })
    p.on('timeupdate', (d) => d && c.set(d.seconds))
    p.on('seeked', (d) => {
      if (d) c.set(d.seconds)
      ev.seek()
    })
    void p.ready().then(() => {
      player = p
      ev.ready()
    })
  })
  return {
    canSeek: true,
    play: () => void player?.play().catch(() => undefined),
    pause: () => void player?.pause().catch(() => undefined),
    seek: (t) => {
      void player?.setCurrentTime(t).catch(() => undefined)
      c.set(t)
    },
    time: c.get,
    paused: c.paused,
    destroy: () => {
      destroyed = true
      void player?.destroy().catch(() => undefined)
      host.replaceChildren()
    },
  }
}

function spotify(media: MediaInfo, host: HTMLElement, ev: PlayerEvents): PlayerAdapter {
  const el = child(host)
  const c = clock()
  let controller: SpotifyController | null = null
  let started = false
  let destroyed = false
  let lastDuration = 0
  void loadSpotify().then((api) => {
    if (destroyed) return
    api.createController(el, { uri: media.id!, width: '100%', height: '100%' }, (ctrl) => {
      ctrl.addListener('ready', () => {
        controller = ctrl
        ev.ready()
      })
      ctrl.addListener('playback_update', ({ data }) => {
        const wasPaused = c.paused()
        const nearEnd = lastDuration > 0 && c.get() * 1000 >= lastDuration - 1500
        lastDuration = data.duration
        c.set(data.position / 1000, data.isPaused)
        if (wasPaused === data.isPaused) return
        if (!data.isPaused) {
          started = true
          ev.play()
        } else if (nearEnd && data.position === 0) ev.ended()
        else ev.pause()
      })
    })
  })
  return {
    canSeek: true,
    play: () => {
      if (!controller) return
      if (started) controller.resume()
      else controller.play()
      started = true
    },
    pause: () => controller?.pause(),
    seek: (t) => {
      controller?.seek(t)
      c.set(t)
    },
    time: c.get,
    paused: c.paused,
    destroy: () => {
      destroyed = true
      controller?.destroy()
      host.replaceChildren()
    },
  }
}

function twitch(media: MediaInfo, host: HTMLElement, ev: PlayerEvents): PlayerAdapter {
  const el = child(host)
  el.id = `twitch-${Math.random().toString(36).slice(2)}`
  let player: TwitchPlayer | null = null
  let destroyed = false
  void loadScript('https://player.twitch.tv/js/embed/v1.js').then(() => {
    if (destroyed) return
    const T = window.Twitch!.Player
    const p = new T(el.id, {
      width: '100%',
      height: '100%',
      autoplay: false,
      parent: [location.hostname],
      ...(media.id ? { video: media.id } : { channel: media.channel }),
    })
    p.addEventListener(T.READY, () => {
      player = p
      ev.ready()
    })
    p.addEventListener(T.PLAY, () => ev.play())
    p.addEventListener(T.PAUSE, () => ev.pause())
    p.addEventListener(T.ENDED, () => ev.ended())
    p.addEventListener(T.SEEK, () => ev.seek())
  })
  return {
    canSeek: Boolean(media.id),
    play: () => player?.play(),
    pause: () => player?.pause(),
    seek: (t) => player?.seek(t),
    time: () => player?.getCurrentTime() ?? 0,
    paused: () => player?.isPaused() ?? true,
    destroy: () => {
      destroyed = true
      host.replaceChildren()
    },
  }
}

function file(media: MediaInfo, host: HTMLElement, ev: PlayerEvents): PlayerAdapter {
  const el = child(host, media.audioOnly ? 'audio' : 'video') as HTMLMediaElement
  el.src = media.url
  el.controls = true
  el.preload = 'metadata'
  el.setAttribute('playsinline', '')
  el.addEventListener('loadedmetadata', () => ev.ready(), { once: true })
  el.addEventListener('play', () => ev.play())
  el.addEventListener('pause', () => !el.ended && ev.pause())
  el.addEventListener('seeked', () => ev.seek())
  el.addEventListener('ended', () => ev.ended())
  return {
    canSeek: true,
    play: () => void el.play().catch(() => undefined),
    pause: () => el.pause(),
    seek: (t) => {
      el.currentTime = t
    },
    time: () => el.currentTime,
    paused: () => el.paused,
    destroy: () => {
      el.pause()
      el.removeAttribute('src')
      host.replaceChildren()
    },
  }
}

/** Netflix / Disney+ / Max / Prime Video: the video plays in the user's own tab; the extension relays control. */
function external(_media: MediaInfo, _host: HTMLElement, ev: PlayerEvents): PlayerAdapter {
  const c = clock()
  let ready = false
  const unsubscribe = extensionBridge.onPlayback((state) => {
    c.set(state.position + (state.paused ? 0 : (Date.now() - state.at) / 1000), state.paused)
    if (!ready) {
      ready = true
      ev.ready()
      return
    }
    if (state.action === 'play') ev.play()
    else if (state.action === 'pause') ev.pause()
    else if (state.action === 'seek') ev.seek()
    else if (state.action === 'ended') ev.ended()
  })
  return {
    canSeek: true,
    play: () => extensionBridge.send('play'),
    pause: () => extensionBridge.send('pause'),
    seek: (t) => {
      extensionBridge.send('seek', t)
      c.set(t)
    },
    time: c.get,
    paused: c.paused,
    destroy: unsubscribe,
  }
}

const factories = { youtube, soundcloud, vimeo, spotify, twitch, file, external }

export function createAdapter(media: MediaInfo, host: HTMLElement, events: PlayerEvents): PlayerAdapter | null {
  if (media.kind === 'external' && !media.bridge) return null
  return factories[media.kind](media, host, events)
}
