export const API_BASE = (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, '') ?? ''

export type RoomInfo = { id: string; name: string; joinCode: string }

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API_BASE}${path}`, { headers: { 'Content-Type': 'application/json' }, ...init })
  if (!response.ok) throw new Error(response.status === 404 ? 'Oda bulunamadı. Davet kodunu kontrol et.' : 'Sunucuya ulaşılamadı. Biraz sonra tekrar dene.')
  return response.json() as Promise<T>
}

export const createRoom = (hostName: string, name?: string) =>
  request<RoomInfo>('/api/rooms', { method: 'POST', body: JSON.stringify({ hostName, name: name || null }) })

export const getRoom = (code: string) => request<RoomInfo>(`/api/rooms/by-code/${encodeURIComponent(code)}`)

export type YouTubeSearchResult = {
  videoId: string
  title: string
  channelTitle: string
  thumbnailUrl: string | null
}

export async function searchYouTube(query: string): Promise<YouTubeSearchResult[]> {
  const response = await fetch(`${API_BASE}/api/youtube/search?q=${encodeURIComponent(query)}`)
  const body: unknown = await response.json()
  if (!response.ok) {
    const detail =
      typeof body === 'object' && body !== null && 'detail' in body && typeof body.detail === 'string'
        ? body.detail
        : response.status === 429
          ? 'Çok sık arama yaptın. Biraz bekleyip tekrar dene.'
          : 'YouTube araması başarısız oldu.'
    throw new Error(detail)
  }
  return body as YouTubeSearchResult[]
}

const fallbackIce: RTCIceServer[] = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }]

export async function getIceServers(): Promise<RTCIceServer[]> {
  try {
    const servers = await request<{ urls: string[]; username?: string | null; credential?: string | null }[]>('/api/config/ice')
    return servers.map((s) => ({ urls: s.urls, ...(s.username ? { username: s.username, credential: s.credential ?? undefined } : {}) }))
  } catch {
    return fallbackIce
  }
}

/** Extracts the readable part of a SignalR HubException message. */
export function errorMessage(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error)
  const hub = text.split('HubException: ')[1]
  return hub ?? (text.includes('Failed to fetch') || text.includes('connection') ? 'Sunucuya bağlanılamadı.' : text)
}
