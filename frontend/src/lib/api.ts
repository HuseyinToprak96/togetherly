import type { GameId, GameVisibility } from './games'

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
  isOneToOne?: boolean
}
export type RoomVoicePreview = {
  voiceCount: number
  listenerCount: number
  voiceMembers: { displayName: string; avatarId?: string | null }[]
}
export type RoomSummary = RoomInfo & RoomVoicePreview & {
  createdAt: string
  memberCount?: number
  isOwner?: boolean
}
export type RoomCreateOptions = {
  isPublic?: boolean
  isOneToOne?: boolean
  invitedFriendAccountId?: string
}
export type Account = {
  id: string
  email: string
  displayName: string
  friendCode: string
  isGuest: boolean
  usernameUnique: boolean
  goldBalance: number
  avatarId?: string | null
  about?: string | null
}
export type AuthResponse = { token: string; account: Account }
export type GoldPackage = { id: string; gold: number; price: number }
export type WalletOverview = { balance: number; packages: GoldPackage[] }
export type AvatarOwnership = { owned: Record<string, number>; balance: number }
export type Friend = { id: string; displayName: string; friendCode: string; avatarId?: string | null }
export type FriendPoke = { id: string; fromAccountId: string; fromDisplayName: string; createdAt: number }
export type FriendMissedCall = { id: string; fromAccountId: string; fromDisplayName: string; createdAt: number }
export type FriendRequest = { accountId: string; displayName: string; createdAt: string }
export type FriendsOverview = { friends: Friend[]; incomingRequests: FriendRequest[]; outgoingRequests: FriendRequest[] }
export type RoomInvite = {
  roomId: string
  roomName: string
  joinCode: string
  invitedBy: string
  createdAt: string
  requiresAcceptance: boolean
  voicePreview?: RoomVoicePreview | null
}
export type DirectMessage = {
  id: string
  fromAccountId: string
  toAccountId: string
  fromDisplayName: string
  text: string
  createdAt: number
  seenAt?: number | null
}
export type DirectConversationSummary = { friendId: string; lastMessage: DirectMessage; hasUnread: boolean }
export type DirectMessagesRead = {
  readerAccountId: string
  friendId: string
  receipts: { messageId: string; seenAt: number }[]
}
export type ModerationAccess = { isAdmin: boolean; canBan: boolean; maximumBanMinutes: number }
export type ModerationReport = {
  id: string
  reporterDisplayName: string
  targetAccountId: string
  targetDisplayName: string
  roomId: string | null
  reason: string
  createdAt: number
  status: string
}
export type ModerationBan = { accountId: string; displayName: string; reason: string; createdAt: number; expiresAt: number }
export type BanModerator = { accountId: string; displayName: string; email: string; createdAt: number }
export type AdminMember = { id: string; displayName: string; email: string; isGuest: boolean; createdAt: number }
export type AdminMembersPage = { members: AdminMember[]; total: number; page: number; pageSize: number }
export type AdminPublicRoom = { id: string; name: string; joinCode: string; isClosed: boolean; memberCount: number; seatCount: number; occupiedSeats: number; seatsRequired: boolean; activeGame?: string | null; canUseYouTube?: boolean }
export type AdminTabooCard = { id: string; word: string; forbiddenWords: string[] }
export type AvatarCatalog = {
  removed: Record<string, boolean>
  customAvatars: { id: `upload-${string}`; name: string }[]
}
export type AdminAnalytics = {
  generatedAt: number
  registeredMembers: number
  guestProfiles: number
  publicRooms: number
  privateRooms: number
  roomOccupants: number
  publicOccupants: number
  privateOccupants: number
  walletCount: number
  goldBalance: number
  purchased: number
  granted: number
  welcome: number
  spent: number
  daily: { date: string; members: number; guests: number; goldAdded: number; goldSpent: number }[]
  topics: { name: string; rooms: number; occupants: number }[]
}

export class ApiError extends Error {
  readonly status: number

  constructor(message: string, status: number) {
    super(message)
    this.status = status
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers)
  const isFormData = typeof FormData !== 'undefined' && init?.body instanceof FormData
  if (!headers.has('Content-Type') && !isFormData) headers.set('Content-Type', 'application/json')
  const token = localStorage.getItem(AUTH_TOKEN_KEY)
  if (token) headers.set('Authorization', `Bearer ${token}`)
  const response = await fetch(`${API_BASE}${path}`, { ...init, headers })
  const contentType = response.headers.get('Content-Type')?.toLowerCase() ?? ''
  const isJson = contentType.includes('application/json') || contentType.includes('+json')
  if (!response.ok) {
    const body: unknown = isJson ? await response.json().catch(() => null) : null
    const detail = typeof body === 'object' && body !== null && 'detail' in body && typeof body.detail === 'string' ? body.detail : null
    const fallback = response.status === 401
      ? 'Bu işlem için üye girişi yapmalısın.'
      : response.status === 403
        ? 'Bu işlem için yetkin yok veya arkadaşlık koşulu karşılanmadı.'
        : response.status === 404
          ? 'Oda kodu bulunamadı veya oda artık mevcut değil.'
          : 'Sunucuya ulaşılamadı. Biraz sonra tekrar dene.'
    throw new ApiError(detail ?? fallback, response.status)
  }
  if (response.status === 204) return undefined as T
  if (!isJson) {
    throw new ApiError('Sunucudan beklenmeyen yanıt alındı. API servisi eski olabilir veya yanlış adrese yönleniyor.', response.status)
  }
  return response.json() as Promise<T>
}

export const createRoom = (hostName: string, name?: string, options: RoomCreateOptions = {}) =>
  request<RoomInfo>('/api/rooms', {
    method: 'POST',
    body: JSON.stringify({ hostName, name: name || null, ...options }),
  })

export const getRoom = (code: string) => request<RoomInfo>(`/api/rooms/by-code/${encodeURIComponent(code)}`)
export const getRemovedAvatars = () => request<Record<string, boolean>>('/api/avatars/removed')
export const getAvatarCatalog = () => request<AvatarCatalog>('/api/avatars/catalog', { cache: 'no-store' })
export const removeAdminAvatar = (avatarId: string) =>
  request<Record<string, boolean>>(`/api/admin/avatars/${encodeURIComponent(avatarId)}`, { method: 'DELETE' })
export const uploadAdminAvatar = (name: string, image: File) => {
  const form = new FormData()
  form.append('name', name)
  form.append('image', image)
  return request<{ id: `upload-${string}`; name: string }>('/api/admin/avatars', { method: 'POST', body: form })
}
export const getCurrentAccount = () => request<Account>('/api/auth/me')
export const getWallet = () => request<WalletOverview>('/api/wallet')
export const startGoldCheckout = (details: {
  packageId: string
  firstName: string
  lastName: string
  identityNumber: string
  phone: string
  address: string
  city: string
}) => request<{ paymentUrl: string }>('/api/payments/checkout', {
  method: 'POST',
  body: JSON.stringify(details),
})
export const getMyRooms = () => request<RoomSummary[]>('/api/rooms/mine')
export const getPublicRooms = () => request<RoomSummary[]>('/api/rooms/public')
export const getRoomInvitations = () => request<RoomInvite[]>('/api/rooms/invitations')
export const acceptRoomInvitation = (roomId: string) =>
  request<void>(`/api/rooms/invitations/${encodeURIComponent(roomId)}/accept`, { method: 'POST' })
export const declineRoomInvitation = (roomId: string) =>
  request<void>(`/api/rooms/invitations/${encodeURIComponent(roomId)}/decline`, { method: 'POST' })
export const deleteMyRoom = (roomId: string) => request<void>(`/api/rooms/${encodeURIComponent(roomId)}`, { method: 'DELETE' })
export const logoutAccount = () => request<void>('/api/auth/logout', { method: 'POST' })
export const getFriends = () => request<FriendsOverview>('/api/friends')
export const sendFriendRequest = (username: string, friendCode?: string) =>
  request<{ accepted?: boolean; detail?: string }>('/api/friends/requests', {
    method: 'POST',
    body: JSON.stringify({ username, friendCode }),
  })
export const acceptFriendRequest = (accountId: string) =>
  request<void>(`/api/friends/requests/${encodeURIComponent(accountId)}/accept`, { method: 'POST' })
export const removeFriend = (accountId: string) =>
  request<void>(`/api/friends/${encodeURIComponent(accountId)}`, { method: 'DELETE' })
export const getFriendPokes = () => request<FriendPoke[]>('/api/friends/pokes', { cache: 'no-store' })
export const sendFriendPoke = (accountId: string) =>
  request<void>(`/api/friends/${encodeURIComponent(accountId)}/poke`, { method: 'POST' })
export const dismissFriendPoke = (id: string) =>
  request<void>(`/api/friends/pokes/${encodeURIComponent(id)}`, { method: 'DELETE' })
export const getMissedCalls = () => request<FriendMissedCall[]>('/api/friends/missed-calls', { cache: 'no-store' })
export const dismissMissedCall = (id: string) =>
  request<void>(`/api/friends/missed-calls/${encodeURIComponent(id)}`, { method: 'DELETE' })
export const getDirectConversationSummaries = () =>
  request<DirectConversationSummary[]>('/api/messages', { cache: 'no-store' })
export const getDirectMessages = (friendId: string) =>
  request<DirectMessage[]>(`/api/messages/${encodeURIComponent(friendId)}`)
export const markDirectMessagesRead = (friendId: string, throughMessageId: string) =>
  request<DirectMessagesRead>(`/api/messages/${encodeURIComponent(friendId)}/read`, {
    method: 'POST',
    body: JSON.stringify({ throughMessageId }),
  })
export const sendDirectMessage = (friendId: string, text: string) =>
  request<DirectMessage>(`/api/messages/${encodeURIComponent(friendId)}`, {
    method: 'POST',
    body: JSON.stringify({ text }),
  })
export const inviteFriendToRoom = (roomId: string, accountId: string) =>
  request<void>(`/api/rooms/${encodeURIComponent(roomId)}/invitations`, { method: 'POST', body: JSON.stringify({ accountId }) })
export const setRoomPermissions = (roomId: string, accountId: string, canInvite: boolean, canKick: boolean) =>
  request<void>(`/api/rooms/${encodeURIComponent(roomId)}/permissions`, {
    method: 'PUT',
    body: JSON.stringify({ accountId, canInvite, canKick }),
  })
export const getModerationAccess = () => request<ModerationAccess>('/api/moderation/me')
export const getAdminMembers = (search: string, page: number) =>
  request<AdminMembersPage>(`/api/admin/members?search=${encodeURIComponent(search)}&page=${page}`)
export const getAdminAnalytics = () => request<AdminAnalytics>('/api/admin/analytics')
export const getAdminPublicRooms = () => request<AdminPublicRoom[]>('/api/admin/public-rooms', { cache: 'no-store' })
export const createAdminPublicRoom = (name: string, seatCount: number, seatsRequired: boolean, activity: 'chat' | 'game' | 'youtube', game?: string) =>
  request<AdminPublicRoom>('/api/admin/public-rooms', { method: 'POST', body: JSON.stringify({ name, seatCount, seatsRequired, activity, game }) })
export const setAdminPublicRoomMicrophoneMode = (id: string, seatsRequired: boolean) =>
  request<void>(`/api/admin/public-rooms/${encodeURIComponent(id)}/microphone-mode`, { method: 'PUT', body: JSON.stringify({ seatsRequired }) })
export const setAdminPublicRoomSeats = (id: string, seatCount: number) =>
  request<void>(`/api/admin/public-rooms/${encodeURIComponent(id)}/seats`, { method: 'PUT', body: JSON.stringify({ seatCount }) })
export const setAdminPublicRoomClosed = (id: string, closed: boolean) =>
  request<void>(`/api/admin/public-rooms/${encodeURIComponent(id)}/closed`, { method: 'PUT', body: JSON.stringify({ closed }) })
export const getGameVisibility = () => request<GameVisibility>('/api/games/visibility', { cache: 'no-store' })
export const setGameVisibility = (game: GameId, visible: boolean) =>
  request<GameVisibility>(`/api/admin/games/${encodeURIComponent(game)}/visibility`, {
    method: 'PUT',
    body: JSON.stringify({ visible }),
  })
export const getAdminTabooCards = () => request<AdminTabooCard[]>('/api/admin/taboo-cards', { cache: 'no-store' })
export const saveAdminTabooCard = (id: string | null, word: string, forbiddenWords: string[]) =>
  request<void>(id ? `/api/admin/taboo-cards/${encodeURIComponent(id)}` : '/api/admin/taboo-cards', {
    method: id ? 'PUT' : 'POST',
    body: JSON.stringify({ word, forbiddenWords }),
  })
export const deleteAdminTabooCard = (id: string) =>
  request<void>(`/api/admin/taboo-cards/${encodeURIComponent(id)}`, { method: 'DELETE' })
export const createRecoveryCode = (username: string) =>
  request<{ code: string; expiresAt: number; displayName: string }>('/api/moderation/admin/recovery-code', {
    method: 'POST',
    body: JSON.stringify({ username }),
  })
export const grantGold = (target: { targetUsername?: string; targetEmail?: string; targetAccountId?: string }, amount: number, operationId: string) =>
  request<{ detail: string; balance: number }>('/api/moderation/admin/gold', {
    method: 'POST',
    body: JSON.stringify({ ...target, amount, operationId }),
  })
export const reportMember = (targetAccountId: string, roomId: string, reason: string) =>
  request<{ detail: string }>('/api/moderation/reports', {
    method: 'POST',
    body: JSON.stringify({ targetAccountId, roomId, reason }),
  })
export const getModerationReports = () => request<ModerationReport[]>('/api/moderation/reports')
export const createAdminReport = (targetEmail: string, reason: string) =>
  request<{ detail: string }>('/api/moderation/admin/reports', {
    method: 'POST',
    body: JSON.stringify({ targetEmail, reason }),
  })
export const reviewModerationReport = (reportId: string) =>
  request<void>(`/api/moderation/reports/${encodeURIComponent(reportId)}`, { method: 'PATCH' })
export const getModerationBans = () => request<ModerationBan[]>('/api/moderation/bans')
export const banAccount = (targetEmail: string, durationMinutes: number, reason: string, targetAccountId?: string) =>
  request<{ detail: string; expiresAt: number }>('/api/moderation/bans', {
    method: 'POST',
    body: JSON.stringify({ targetEmail, targetAccountId, durationMinutes, reason }),
  })
export const revokeBan = (accountId: string) =>
  request<void>(`/api/moderation/bans/${encodeURIComponent(accountId)}`, { method: 'DELETE' })
export const getBanModerators = () => request<BanModerator[]>('/api/moderation/moderators')
export const setBanModerator = (email: string, enabled: boolean) =>
  request<void>('/api/moderation/moderators', {
    method: 'PUT',
    body: JSON.stringify({ email, enabled }),
  })

export const registerAccount = (email: string, password: string, displayName: string) =>
  request<AuthResponse>('/api/auth/register', { method: 'POST', body: JSON.stringify({ email, password, displayName }) })

export const createGuestProfile = (displayName: string) =>
  request<AuthResponse>('/api/auth/guest', { method: 'POST', body: JSON.stringify({ displayName }) })

export const changeUsername = (displayName: string) =>
  request<Account>('/api/auth/username', { method: 'PUT', body: JSON.stringify({ displayName }) })
export const changeAvatar = (avatarId: string) =>
  request<Account>('/api/auth/avatar', { method: 'PUT', body: JSON.stringify({ avatarId }) })
export const getOwnedAvatars = () => request<AvatarOwnership>('/api/auth/avatars/owned')
export const purchaseAvatar = (avatarId: string) =>
  request<AvatarOwnership>(`/api/auth/avatars/${encodeURIComponent(avatarId)}/purchase`, { method: 'POST' })
export const changeAbout = (about: string) =>
  request<Account>('/api/auth/about', { method: 'PUT', body: JSON.stringify({ about }) })

export const loginAccount = (email: string, password: string) =>
  request<AuthResponse>('/api/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) })

export const recoverAccount = (code: string, password: string) =>
  request<{ email: string }>('/api/auth/recover', { method: 'POST', body: JSON.stringify({ code, password }) })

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
