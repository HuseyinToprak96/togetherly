export const API_BASE = (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, '') ?? ''
export const AUTH_TOKEN_KEY = 'togetherly:token'

export type RoomInfo = { id: string; name: string; joinCode: string }
export type RoomSummary = RoomInfo & { createdAt: string }
export type Account = { id: string; email: string; displayName: string }
export type AuthResponse = { token: string; account: Account }

export class ApiError extends Error {
  readonly status: number

  constructor(message: string, status: number) {
    super(message)
    this.status = status
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers)
  if (!headers.has('Content-Type')) headers.set('Content-Type', 'application/json')
  const token = localStorage.getItem(AUTH_TOKEN_KEY)
  if (token) headers.set('Authorization', `Bearer ${token}`)
  const response = await fetch(`${API_BASE}${path}`, { ...init, headers })
  if (!response.ok) {
    const body: unknown = await response.json().catch(() => null)
    const detail = typeof body === 'object' && body !== null && 'detail' in body && typeof body.detail === 'string' ? body.detail : null
    throw new ApiError(detail ?? (response.status === 404 ? 'Oda bulunamadı. Davet kodunu kontrol et.' : 'Sunucuya ulaşılamadı. Biraz sonra tekrar dene.'), response.status)
  }
  if (response.status === 204) return undefined as T
  return response.json() as Promise<T>
}

export const createRoom = (hostName: string, name?: string) =>
  request<RoomInfo>('/api/rooms', { method: 'POST', body: JSON.stringify({ hostName, name: name || null }) })

export const getRoom = (code: string) => request<RoomInfo>(`/api/rooms/by-code/${encodeURIComponent(code)}`)
export const getCurrentAccount = () => request<Account>('/api/auth/me')
export const getMyRooms = () => request<RoomSummary[]>('/api/rooms/mine')
export const deleteMyRoom = (roomId: string) => request<void>(`/api/rooms/${encodeURIComponent(roomId)}`, { method: 'DELETE' })
export const logoutAccount = () => request<void>('/api/auth/logout', { method: 'POST' })

export const registerAccount = (email: string, password: string, displayName: string) =>
  request<AuthResponse>('/api/auth/register', { method: 'POST', body: JSON.stringify({ email, password, displayName }) })

export const loginAccount = (email: string, password: string) =>
  request<AuthResponse>('/api/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) })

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
