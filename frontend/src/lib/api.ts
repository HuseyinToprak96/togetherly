export const API_BASE = (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, '') ?? ''
export const AUTH_TOKEN_KEY = 'togetherly:token'

export type RoomInfo = {
  id: string
  name: string
  joinCode: string
  isPublic?: boolean
  category?: string | null
  ownerAccountId?: string | null
  canInvite?: boolean
  canKick?: boolean
}
export type RoomSummary = RoomInfo & { createdAt: string }
export type Account = { id: string; email: string; displayName: string; friendCode: string }
export type AuthResponse = { token: string; account: Account }
export type Friend = { id: string; displayName: string; friendCode: string }
export type FriendRequest = { accountId: string; displayName: string; createdAt: string }
export type FriendsOverview = { friends: Friend[]; incomingRequests: FriendRequest[]; outgoingRequests: FriendRequest[] }
export type RoomInvite = { roomId: string; roomName: string; joinCode: string; invitedBy: string; createdAt: string }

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
    const fallback = response.status === 401
      ? 'Bu işlem için üye girişi yapmalısın.'
      : response.status === 403
        ? 'Bu işlem için yetkin yok veya arkadaşlık koşulu karşılanmadı.'
        : response.status === 404
          ? 'Oda bulunamadı veya özel odaya erişim davetin yok; giriş yapıp tekrar dene.'
          : 'Sunucuya ulaşılamadı. Biraz sonra tekrar dene.'
    throw new ApiError(detail ?? fallback, response.status)
  }
  if (response.status === 204) return undefined as T
  return response.json() as Promise<T>
}

export const createRoom = (hostName: string, name?: string) =>
  request<RoomInfo>('/api/rooms', { method: 'POST', body: JSON.stringify({ hostName, name: name || null }) })

export const getRoom = (code: string) => request<RoomInfo>(`/api/rooms/by-code/${encodeURIComponent(code)}`)
export const getCurrentAccount = () => request<Account>('/api/auth/me')
export const getMyRooms = () => request<RoomSummary[]>('/api/rooms/mine')
export const getPublicRooms = () => request<RoomSummary[]>('/api/rooms/public')
export const getRoomInvitations = () => request<RoomInvite[]>('/api/rooms/invitations')
export const deleteMyRoom = (roomId: string) => request<void>(`/api/rooms/${encodeURIComponent(roomId)}`, { method: 'DELETE' })
export const logoutAccount = () => request<void>('/api/auth/logout', { method: 'POST' })
export const getFriends = () => request<FriendsOverview>('/api/friends')
export const sendFriendRequest = (friendCode: string) =>
  request<{ accepted?: boolean; detail?: string }>('/api/friends/requests', { method: 'POST', body: JSON.stringify({ friendCode }) })
export const acceptFriendRequest = (accountId: string) =>
  request<void>(`/api/friends/requests/${encodeURIComponent(accountId)}/accept`, { method: 'POST' })
export const removeFriend = (accountId: string) =>
  request<void>(`/api/friends/${encodeURIComponent(accountId)}`, { method: 'DELETE' })
export const inviteFriendToRoom = (roomId: string, accountId: string) =>
  request<void>(`/api/rooms/${encodeURIComponent(roomId)}/invitations`, { method: 'POST', body: JSON.stringify({ accountId }) })
export const setRoomPermissions = (roomId: string, accountId: string, canInvite: boolean, canKick: boolean) =>
  request<void>(`/api/rooms/${encodeURIComponent(roomId)}/permissions`, {
    method: 'PUT',
    body: JSON.stringify({ accountId, canInvite, canKick }),
  })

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
