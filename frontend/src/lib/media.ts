export type MediaKind = 'youtube' | 'spotify' | 'soundcloud' | 'vimeo' | 'twitch' | 'file' | 'external'

export type MediaInfo = {
  kind: MediaKind
  url: string
  service: string
  color: string
  id?: string
  /** Twitch live channel (not seekable). */
  channel?: string
  audioOnly?: boolean
  /** External sites the browser extension can synchronise. */
  bridge?: boolean
}

export const services = [
  { name: 'YouTube', color: '#ff3d3d', icon: '▶' },
  { name: 'Spotify', color: '#1ed760', icon: '◉' },
  { name: 'Netflix', color: '#e50914', icon: 'N' },
  { name: 'Disney+', color: '#4777ff', icon: '✦' },
  { name: 'Max', color: '#8b5cf6', icon: 'M' },
  { name: 'Prime Video', color: '#00a8e1', icon: 'P' },
  { name: 'SoundCloud', color: '#ff7a00', icon: '☁' },
  { name: 'Vimeo', color: '#1ab7ea', icon: 'V' },
  { name: 'Twitch', color: '#9146ff', icon: '▰' },
]

const colorOf = (service: string) => services.find((s) => s.name === service)?.color ?? '#9a99a1'

const hostIs = (host: string, ...domains: string[]) => domains.some((d) => host === d || host.endsWith(`.${d}`))

export function youTubeId(url: URL): string | null {
  if (url.hostname === 'youtu.be') return url.pathname.slice(1).split('/')[0] || null
  const v = url.searchParams.get('v')
  if (v) return v
  const match = url.pathname.match(/^\/(?:shorts|embed|live|v)\/([\w-]{6,})/)
  return match?.[1] ?? null
}

export function detectMedia(raw: string): MediaInfo | null {
  let url: URL
  try {
    url = new URL(raw.trim())
  } catch {
    return null
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null
  const host = url.hostname.toLowerCase()
  const base = { url: url.toString() }

  if (hostIs(host, 'youtube.com', 'youtu.be', 'youtube-nocookie.com')) {
    const id = youTubeId(url)
    if (id) return { ...base, kind: 'youtube', id, service: 'YouTube', color: colorOf('YouTube') }
  }
  if (hostIs(host, 'spotify.com')) {
    const match = url.pathname.match(/(track|episode|album|playlist|show|artist)\/([A-Za-z0-9]+)/)
    if (match) return { ...base, kind: 'spotify', id: `spotify:${match[1]}:${match[2]}`, service: 'Spotify', color: colorOf('Spotify') }
  }
  if (hostIs(host, 'soundcloud.com')) return { ...base, kind: 'soundcloud', service: 'SoundCloud', color: colorOf('SoundCloud') }
  if (hostIs(host, 'vimeo.com')) return { ...base, kind: 'vimeo', service: 'Vimeo', color: colorOf('Vimeo') }
  if (hostIs(host, 'twitch.tv')) {
    const video = url.pathname.match(/\/videos\/(\d+)/)?.[1]
    const channel = url.pathname.split('/').filter(Boolean)[0]
    if (video || channel) return { ...base, kind: 'twitch', id: video, channel: video ? undefined : channel, service: 'Twitch', color: colorOf('Twitch') }
  }
  if (/\.(mp4|webm|ogv|mov|m4v)$/i.test(url.pathname)) return { ...base, kind: 'file', service: 'Video dosyası', color: '#6e8be6' }
  if (/\.(mp3|m4a|aac|wav|ogg|oga|flac|opus)$/i.test(url.pathname)) return { ...base, kind: 'file', audioOnly: true, service: 'Ses dosyası', color: '#6e8be6' }
  if (hostIs(host, 'netflix.com')) return { ...base, kind: 'external', bridge: true, service: 'Netflix', color: colorOf('Netflix') }
  if (hostIs(host, 'disneyplus.com')) return { ...base, kind: 'external', bridge: true, service: 'Disney+', color: colorOf('Disney+') }
  if (hostIs(host, 'max.com', 'hbomax.com')) return { ...base, kind: 'external', bridge: true, service: 'Max', color: colorOf('Max') }
  if (hostIs(host, 'primevideo.com')) return { ...base, kind: 'external', bridge: true, service: 'Prime Video', color: colorOf('Prime Video') }
  return { ...base, kind: 'external', service: host.replace(/^www\./, ''), color: '#9a99a1' }
}
