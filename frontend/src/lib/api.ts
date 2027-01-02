import type { GameId, GameVisibility, PrivateGameRoomVisibility, PrivateGamesRoomVisibility, PrivateRoomGameId, PrivateTeamGameTariffs } from './games'
import type { RoomIconId } from './roomIcons'
import type { ActivePairGame, GoldWheelSettings } from './types'

export const API_BASE = (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, '') ?? ''
export const AUTH_TOKEN_KEY = 'togetherly:token'
const DEVICE_KEY = 'togetherly:installation-id'
export function getDeviceId(): string {
  const saved = localStorage.getItem(DEVICE_KEY)
  if (saved && /^[0-9a-f]{64}$/.test(saved)) return saved
  const bytes = crypto.getRandomValues(new Uint8Array(32))
  const id = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
  localStorage.setItem(DEVICE_KEY, id)
  return id
}
export const deviceHubUrl = (url: string) => `${url}?device=${getDeviceId()}`

export const getAppIdentity = () => request<{ name: string }>('/api/app-identity', { cache: 'no-store' })
export const setAppIdentity = (name: string) =>
  request<{ name: string }>('/api/admin/app-identity', { method: 'PUT', body: JSON.stringify({ name }) })

function createCatalogCache<T>(load: () => Promise<T>) {
  let cached: { value: T; expiresAt: number } | undefined
  let pending: Promise<T> | undefined

  return {
    get() {
      if (cached && cached.expiresAt > Date.now()) return Promise.resolve(cached.value)
      if (pending) return pending

      const request = load()
      pending = request
      return request.then((value) => {
        if (pending === request) {
          cached = { value, expiresAt: Date.now() + 15_000 }
          pending = undefined
        }
        return value
      }, (error: unknown) => {
        if (pending === request) pending = undefined
        throw error
      })
    },
    invalidate() {
      cached = undefined
      pending = undefined
    },
  }
}

const roomThemeCatalogCache = createCatalogCache(() =>
  request<RoomThemeCatalog>('/api/room-themes', { cache: 'no-store' }))
const avatarCatalogCache = createCatalogCache(() =>
  request<AvatarCatalog>('/api/avatars/catalog', { cache: 'no-store' }))

export const invalidateRoomThemeCatalogCache = () => roomThemeCatalogCache.invalidate()
export const invalidateAvatarCatalogCache = () => avatarCatalogCache.invalidate()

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
  isLocked?: boolean
  themeId?: string | null
  adminBackgroundEnabled?: boolean
  isAdminControlRoom?: boolean
  cardKind?: 0 | 1 | null
  cardRoomExpiresAt?: number | null
  pairRoomExpiresAt?: number | null
}
export type RoomTheme = { id: string; name: string; uploaded: boolean; price: number; order: number; isDark: boolean }
export type RoomThemeCatalog = { enabled: boolean; themes: RoomTheme[] }
export type PlaylistTrack = { id: string; url: string; title: string; author: string | null; provider: string; addedBy: string; addedAt: number }
export type Playlist = { id: string; name: string; isRoomPlaylist: boolean; createdBy: string; tracks: PlaylistTrack[]; createdAt: number; updatedAt: number }
export type PlaylistTrackInput = { url: string; title: string; author?: string | null; provider?: string | null }
export type RoomVoicePreview = {
  voiceCount: number
  voiceCapacity?: number | null
  listenerCount: number
  cameraCount?: number
  voiceMembers: { displayName: string; avatarId?: string | null }[]
  activity?: string | null
  currentTrackTitle?: string | null
}
export type RoomSummary = RoomInfo & RoomVoicePreview & {
  createdAt: string
  isFeaturedPublicRoom?: boolean
  memberCount?: number
  ownerExpiresAt?: number | null
  isOwner?: boolean
  ownerDisplayName?: string | null
  ownerAvatarId?: string | null
  participants?: { displayName: string; avatarId?: string | null; isOwner: boolean; isInRoom?: boolean }[] | null
  roomIcon?: RoomIconId | null
  isPairVisible?: boolean
  canEnter?: boolean
}
export type RoomCreateOptions = {
  isPublic?: boolean
  isOneToOne?: boolean
  roomIcon?: RoomIconId
  invitedFriendAccountId?: string
  publicSeatCount?: number
  publicSeatsRequired?: boolean
  operationId?: string
  expectedPrice?: number
  roomCardDay?: string
  pairDurationOption?: 'short' | 'long'
  pairDurationHours?: number
}
export type RoomRights = {
  voiceRemaining: number
  extensionsRemaining: number
  voiceUnlimited: boolean
  extensionsUnlimited: boolean
  friendRequestsRemaining: number
  friendRequestsUnlimited: boolean
  cards: { day: string; expiresAt: number | null }[]
}
export type PairGamePlayerStats = {
  played: number
  wins: number
  losses: number
  winPercentage: number
}
export type RoomCardSettings = { enabled: boolean; dailyCount: number; dailyCountWithoutGold: number }
export type MobileAppPlatformSettings = { label: string; status: string | null; url: string | null }
export type MobileAppSettings = {
  eyebrow: string
  heading: string
  description: string
  googlePlay: MobileAppPlatformSettings
  appStore: MobileAppPlatformSettings
}
export const DEFAULT_MOBILE_APP_SETTINGS: MobileAppSettings = {
  eyebrow: 'MOBİL UYGULAMALAR',
  heading: 'Togetherly cebine geliyor',
  description: 'Android ve iOS için Togetherly uygulamaları.',
  googlePlay: { label: 'GOOGLE PLAY', status: 'Yakında', url: null },
  appStore: { label: 'APP STORE', status: 'Yakında', url: null },
}
export const getMobileAppSettings = () =>
  request<MobileAppSettings>('/api/mobile-apps', { cache: 'no-store' })
export const setMobileAppSettings = (settings: MobileAppSettings) =>
  request<MobileAppSettings>('/api/admin/mobile-apps', { method: 'PUT', body: JSON.stringify(settings) })
export const getRoomRights = () => request<RoomRights>('/api/room-rights', { cache: 'no-store' })
export const giftRoomCard = (recipientAccountId: string, day: string, operationId: string) =>
  request<{ day: string; expiresAt: number | null; message: DirectMessage }>('/api/room-cards/gift',
    { method: 'POST', body: JSON.stringify({ recipientAccountId, day, operationId }) })
export const getRoomCardSettings = () => request<RoomCardSettings>('/api/admin/room-cards', { cache: 'no-store' })
export const setRoomCardSettings = (settings: RoomCardSettings) =>
  request<RoomCardSettings>('/api/admin/room-cards', { method: 'PUT', body: JSON.stringify(settings) })
export const getFriendRequestLimit = () => request<{ dailyLimit: number }>('/api/admin/social/friend-request-limit', { cache: 'no-store' })
export const setFriendRequestLimit = (dailyLimit: number) =>
  request<{ dailyLimit: number }>('/api/admin/social/friend-request-limit', { method: 'PUT', body: JSON.stringify({ dailyLimit }) })
export type DailyRoomUsageLimits = { voiceJoins: number; timeExtensions: number }
export type DailyTaskDefinition = { type: string; target: number; reward: string; rewardAmount: number; callMinutes: number }
export type DailyTaskProgress = {
  completed: number; current: number; voiceJoins: number; timeExtensions: number; friendRequests: number; pairMatchRights: number; gold: number
  taskCurrents?: number[]; taskCompleted?: boolean[]; taskRewardClaimed?: boolean[]
}
export type DailyTaskOverview = { definitions: DailyTaskDefinition[]; progress: DailyTaskProgress; resetAt: number; period: string }
export const getDailyTasks = () => request<DailyTaskOverview>('/api/daily-tasks', { cache: 'no-store' })
export type DailyTaskStatus = { enabled: boolean; isNew: boolean; pairMatchRights: number }
export const getDailyTasksStatus = () => request<DailyTaskStatus>('/api/daily-tasks/status', { cache: 'no-store' })
export const getDailyTaskStatus = getDailyTasksStatus
export const markDailyTasksSeen = (period: string) => request<void>('/api/daily-tasks/seen',
  { method: 'POST', body: JSON.stringify({ period }) })
export type DailyGameLeader = { displayName: string; elapsedMilliseconds: number; rank: number }
export type DailyGameHintRules = { cooldownSeconds: number; penaltySeconds: number }
export type DailyGameHintTiming = { hintPenaltyMilliseconds: number; hintAvailableAt: number }
export type DailyGameEntry = DailyGameHintTiming & {
  type: 'zip' | 'sudoku'
  difficulty?: 'easy' | 'medium' | 'hard' | 'custom' | null
  zipCheckpoints: number[] | null
  sudokuPuzzle: string | null
  startedAt: number | null
  elapsedMilliseconds: number | null
  rank: number | null
  leaders: DailyGameLeader[]
  hasMoreLeaders: boolean
  streakDays: number
  hintRules: DailyGameHintRules
}
export type DailyGamesOverview = {
  period: string; resetAt: number; games: DailyGameEntry[]; canReplay: boolean; resetRevision: number
}
export const getDailyGamesStatus = () => request<{ isNew: boolean }>('/api/daily-games/status', { cache: 'no-store' })
export const markDailyGamesSeen = (period: string, resetRevision: number) => request<void>('/api/daily-games/seen',
  { method: 'POST', body: JSON.stringify({ period, resetRevision }) })
export const resetDailyGameResults = () => request<{ period: string; resetRevision: number }>(
  '/api/daily-games/reset', { method: 'POST' })
export const getDailyGames = (limits?: { zip: number; sudoku: number }) => {
  const query = new URLSearchParams({ zipBoardVersion: '2' })
  if (limits) {
    query.set('zipLeaderLimit', String(limits.zip))
    query.set('sudokuLeaderLimit', String(limits.sudoku))
  }
  return request<DailyGamesOverview>(`/api/daily-games?${query}`, { cache: 'no-store' })
}
export const startDailyGame = (game: DailyGameEntry['type']) =>
  request<{ startedAt: number; completed: boolean; elapsedMilliseconds: number | null }>(
    `/api/daily-games/${game}/start`, { method: 'POST' })
export const requestDailyGameHint = (game: DailyGameEntry['type'], payload: {
  startedAt: number; practice: boolean; sudokuCell?: number; zipPath?: number[]
}) =>
  request<DailyGameHintTiming & { sudokuDigit: string | null; zipCells: number[] | null; hintRules: DailyGameHintRules }>(
    `/api/daily-games/${game}/hint`, {
      method: 'POST', body: JSON.stringify(payload),
    })
export const getAdminDailyGameHintRules = () =>
  request<Record<DailyGameEntry['type'], DailyGameHintRules>>('/api/admin/daily-games/hint-rules', { cache: 'no-store' })
export const updateAdminDailyGameHintRules = (game: DailyGameEntry['type'], rules: DailyGameHintRules) =>
  request<DailyGameHintRules>(`/api/admin/daily-games/${game}/hint-rules`, {
    method: 'PUT', body: JSON.stringify(rules),
  })
export const completeDailyGame = (game: DailyGameEntry['type'], result: {
  zipPath?: number[]
  sudokuSolution?: string
}) => request<{ elapsedMilliseconds: number }>(`/api/daily-games/${game}/complete`, {
  method: 'POST', body: JSON.stringify(result),
})
export type AdminDailyGamePuzzle = { type: 'zip' | 'sudoku'; zipCheckpoints: number[] | null; sudokuPuzzle: string | null; sudokuSolution: string | null }
export type AdminDailyGameDraft = { puzzle: AdminDailyGamePuzzle; difficulty: 'easy' | 'medium' | 'hard' | 'custom'; approved: boolean; frozen: boolean; revision: number }
export type AdminDailyGameReview = { period: string; games: Record<'zip' | 'sudoku', AdminDailyGameDraft> }
export const getAdminDailyGames = (period?: string) => request<{ review: AdminDailyGameReview; nextPeriod: string }>(
  `/api/admin/daily-games${period ? `?${new URLSearchParams({ period })}` : ''}`, { cache: 'no-store' })
export const updateAdminDailyGame = (game: 'zip' | 'sudoku', body: {
  period: string; revision: number; puzzle?: AdminDailyGamePuzzle; difficulty?: 'easy' | 'medium' | 'hard'; approve?: boolean
}) => request<AdminDailyGameDraft>(`/api/admin/daily-games/${game}`, { method: 'PUT', body: JSON.stringify(body) })
export type AdminDailyTasks = { current: DailyTaskDefinition[]; next: DailyTaskDefinition[]; nextAt: number; enabled: boolean }
export type AdminDailyTaskProgress = {
  users: { accountId: string; displayName: string; progress: DailyTaskProgress }[]
  nextBefore: string | null
}
export const getAdminDailyTasks = () => request<AdminDailyTasks>('/api/admin/daily-tasks', { cache: 'no-store' })
export const setAdminDailyTasks = (tasks: DailyTaskDefinition[]) =>
  request<{ next: DailyTaskDefinition[]; nextAt: number }>('/api/admin/daily-tasks',
    { method: 'PUT', body: JSON.stringify(tasks) })
export const setAdminDailyTasksStatus = (enabled: boolean) => request<{ enabled: boolean }>('/api/admin/daily-tasks/status',
  { method: 'PUT', body: JSON.stringify({ enabled }) })
export const getAdminDailyTaskProgress = (before?: string) =>
  request<AdminDailyTaskProgress>(`/api/admin/daily-tasks/progress${before ? `?before=${encodeURIComponent(before)}` : ''}`, { cache: 'no-store' })
export const getDailyRoomUsageLimits = () =>
  request<DailyRoomUsageLimits>('/api/admin/social/room-usage-limits', { cache: 'no-store' })
export const setDailyRoomUsageLimits = (limits: DailyRoomUsageLimits) =>
  request<DailyRoomUsageLimits>('/api/admin/social/room-usage-limits', { method: 'PUT', body: JSON.stringify(limits) })
export const grantRoomCard = (accountId: string, operationId: string, unlimited: boolean) =>
  request<{ detail: string }>('/api/admin/room-cards/grant', { method: 'POST', body: JSON.stringify({ accountId, operationId, unlimited }) })
export type BulkRightsAmounts = {
  dailyCards: number; unlimitedCards: number; voiceJoins: number; timeExtensions: number; friendRequests: number; gold: number
}
export type RoomPollSettings = { enabled: boolean; durationSeconds: number }
export type PairRoomDurationSettings = { short: { hours: number; price: number }; long: { hours: number; price: number } }
export const getPairRoomDurations = () => request<PairRoomDurationSettings>('/api/social/pair-room-durations', { cache: 'no-store' })
export const setPairRoomDurations = (settings: PairRoomDurationSettings) =>
  request<PairRoomDurationSettings>('/api/admin/social/pair-room-durations', { method: 'PUT', body: JSON.stringify(settings) })
export const getRoomPollSettings = () => request<RoomPollSettings>('/api/social/room-poll', { cache: 'no-store' })
export const setRoomPollSettings = (settings: RoomPollSettings) =>
  request<RoomPollSettings>('/api/admin/social/room-poll', { method: 'PUT', body: JSON.stringify(settings) })
export type BulkRightsProgress = {
  operationId: string; amounts: BulkRightsAmounts; day: string; total: number; completed: number; dailyRightsExpired: boolean
}
export const createBulkRights = (operationId: string, amounts: BulkRightsAmounts) =>
  request<BulkRightsProgress>('/api/admin/bulk-rights', { method: 'POST', body: JSON.stringify({ operationId, amounts }) })
export const advanceBulkRights = (operationId: string) =>
  request<BulkRightsProgress>(`/api/admin/bulk-rights/${encodeURIComponent(operationId)}/advance`, { method: 'POST' })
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
export type GiftTariff = { id: string; name: string; amount: number; fee: number }
export type WalletOverview = {
  balance: number
  packages: GoldPackage[]
  referralCode: string
  referralCount: number
  referralReward: number
}
export type WalletTransaction = { type: string; amount: number; description: string; createdAt: number }
export type AvatarOwnership = { owned: Record<string, number>; balance: number }
export type Friend = { id: string; displayName: string; friendCode: string; avatarId?: string | null; isOnline: boolean; canPoke?: boolean }
export type SocialFeatureId = 'private-calls' | 'pokes' | 'direct-messages' | 'group-messages' | 'friend-requests'
export type RoomFeatureId = 'room-lock' | 'screen-share'
export type RoomCreationFeatureId = 'public-room-creation' | 'pair-room-creation'
export type ButtonFeatureId =
  | 'admin-room-requests' | 'room-games' | 'room-youtube' | 'room-camera' | 'vs-rooms-tab'
  | 'room-song-mode' | 'room-cinema-mode' | 'room-karaoke-mode'
export type NotificationFeatureId =
  | 'notify-friend-requests' | 'notify-room-invites' | 'notify-room-arrivals'
  | 'notify-friend-pokes' | 'notify-missed-calls' | 'notify-direct-messages' | 'notify-friend-public-rooms'
export type SocialFeatures = Record<SocialFeatureId | RoomFeatureId | RoomCreationFeatureId | ButtonFeatureId | NotificationFeatureId | 'gold' | 'gold-purchase' | 'modern-appearance' | 'seasonal-weather' | 'new-year-mode', boolean>
export type AdminRoomJoinRequest = {
  id: string
  roomId: string
  roomName: string
  requesterName: string
  createdAt: number
  expiresAt: number
}
export type AdminRoomJoinAccess = { joinCode: string; expiresAt: number }
export type SocialTariff = { price: number; durationMinutes: number | null }
export type SocialTariffs = Record<SocialFeatureId, SocialTariff>
export type WelcomePopupSettings = { enabled: boolean; title: string; message: string; revision: number }
export type OperationTariffs = {
  camera: number
  callInvitation: number
  voiceEntry: number
  timeExtension: number
  memberTimeExtension: number
  roomCreation: number
  privateRoomCreation: number
  privateYouTube: number
  privateElementParkour: number
  privateBackgammon: number
  privateMemoryMatch: number
  privateTaboo: number
  privateOkey101: number
  okey101Flag: number
  okey101Match: number
  privateBatak: number
  privatePisti: number
  privateDrawGuess: number
  privateTeamQuiz: number
  privateTeamLudo: number
  privateWordChain: number
}
export type UsernameChangePolicy = { cooldownHours: number; inappropriatePrice: number }
export type Okey101Ruleset = {
  openingPoints: number
  openingPairs: number
  allowPairOpening: boolean
  unopenedPenalty: number
  winnerBonus: number
  rounds: number
}
export type MemoryMatchSettings = { roundDurationSeconds: number }
export type Okey101Flag = {
  id: string
  roomId: string
  roomName: string
  joinCode: string
  ownerAccountId: string
  ownerName: string
  pairRoom: boolean
  createdAt: number
  expiresAt: number
  game: string
  videoTitle?: string | null
  videoAuthor?: string | null
  players?: { displayName: string; avatarId: string | null; seatIndex: number }[] | null
}
export type Okey101PairQueue = {
  roomId: string
  playerIds: string[]
  consentedPlayerIds: string[]
  createdAt: number
  expiresAt: number
}
export type Okey101PairQueueStats = { waitingRooms: number; waitingPlayers: number; pendingRooms: number }
export type MessageAccess = SocialTariff & { active: boolean; expiresAt: number | null }
export type FriendPoke = { id: string; fromAccountId: string; fromDisplayName: string; createdAt: number }
export type FriendMissedCall = { id: string; fromAccountId: string; fromDisplayName: string; createdAt: number }
export type FriendCallHistory = { id: string; friendId: string; friendName: string; createdAt: number }
export type FriendRequest = { accountId: string; displayName: string; createdAt: string; avatarId?: string | null }
export type FriendRequestBlock = { accountId: string; displayName: string; avatarId: string | null }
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
export type RoomArrivalNotification = {
  id: string
  roomId: string
  roomName: string
  joinCode: string
  participantName: string
  createdAt: number
}
export type FriendRoomOpenedNotification = {
  roomId: string
  ownerAccountId: string
  ownerDisplayName: string
  roomName: string
  joinCode: string
  createdAt: number
}
export type DirectMessage = {
  id: string
  fromAccountId: string
  toAccountId: string
  fromDisplayName: string
  text: string
  createdAt: number
  seenAt?: number | null
  replyToMessageId?: string | null
  replyToDisplayName?: string | null
  replyToText?: string | null
  isDeleted?: boolean
  reactions?: Record<string, string> | null
  type?: 'room-card-gift' | null
}
export type DirectMessagesPage = { messages: DirectMessage[]; hasMore: boolean }
export type DirectConversationSummary = { friendId: string; lastMessage: DirectMessage; hasUnread: boolean }
export type GroupMessage = { id: string; fromAccountId: string; fromDisplayName: string; text: string; createdAt: number; reactions?: Record<string, string> | null }
export type GroupMemberProfile = { id: string; displayName: string; avatarId: string | null; about: string | null }
export type GroupMessageSummary = {
  id: string
  name: string
  ownerAccountId: string
  memberIds: string[]
  members: GroupMemberProfile[]
  lastMessage: GroupMessage | null
  unreadCount: number
  access: MessageAccess
}
export type GroupMessagesPage = { messages: GroupMessage[]; hasMore: boolean }
export type DirectMessagesRead = {
  readerAccountId: string
  friendId: string
  receipts: { messageId: string; seenAt: number }[]
}
export type ModerationAccess = { isAdmin: boolean; isPrimaryAdmin: boolean; menus: string[]; canBan: boolean; maximumBanMinutes: number; isInvisible?: boolean; canViewGameRooms?: boolean }
export type DelegatedAdmin = { accountId: string; displayName: string; email: string; createdAt: number; menus: string[] }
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
export type UsernameChange = { id: string; accountId: string; previousName: string; newName: string; createdAt: number }
export type AdminMember = { id: string; displayName: string; email: string; isGuest: boolean; createdAt: number; avatarId: string | null; roles: CustomRole[] }
export type AdminMembersPage = { members: AdminMember[]; total: number; page: number; pageSize: number }
export type AdminPublicRoomParticipant = {
  displayName: string
  avatarId?: string | null
  mic: boolean
  cam: boolean
  seatIndex?: number | null
  isInVoice: boolean
}
export type AdminPublicRoom = {
  id: string; name: string; joinCode: string; isClosed: boolean; memberCount: number; seatCount: number
  occupiedSeats: number; seatsRequired: boolean; activeGame?: string | null; canUseYouTube?: boolean
  listenerOnly?: boolean; category?: string | null; isAdminControlRoom?: boolean; canManage?: boolean
  isPublic?: boolean; isOneToOne?: boolean
  testGameIds?: GameId[]
  ownerAccountId?: string | null; participants?: AdminPublicRoomParticipant[] | null
  isMeetingPoint?: boolean
  isFeaturedPublicRoom?: boolean
  voiceCount?: number; voiceCapacity?: number | null; listenerCount?: number; cameraCount?: number
  voiceMembers?: { displayName: string; avatarId?: string | null }[] | null
  activity?: string | null; currentTrackTitle?: string | null
}
export type MeetingPointAccessMember = { id: string; displayName: string; email: string; allowed: boolean }
export type MeetingPointAccessSettings = { allUsers: boolean }
export type GameRoomAccessMember = { id: string; displayName: string; email: string; allowed: boolean }
export type PublicRoomReportSummary = {
  roomId: string
  participantCount: number
  targets: { accountId: string; displayName: string; reporterCount: number }[]
}
export type AdminManagedRoom = {
  id: string
  name: string
  joinCode: string
  roomType: 'public' | 'group' | 'bot' | 'private' | 'pair'
  isPublic: boolean
  isOneToOne: boolean
  isLocked: boolean
  memberCount: number
  ownerDisplayName: string | null
  ownerIsBot: boolean
  createdAt: string
}
export type PublicRoomBotOverview = { enabled: boolean; count: number; bots: { id: string; displayName: string; avatarId: string }[] }
export type PrivateBotRoomSettings = { enabled: boolean; maxRooms: number; minIntervalMinutes: number; maxIntervalMinutes: number; minDurationMinutes: number; maxDurationMinutes: number }
export type PrivateBotRoom = { id: string; name: string; joinCode: string; openedAt: number; closesAt: number; speakers: string[]; listeners: string[] }
export type PrivateBotRoomOverview = { settings: PrivateBotRoomSettings; state: { nextOpenAt: number; rooms: PrivateBotRoom[] } }
export type AdminTabooCard = { id: string; word: string; forbiddenWords: string[] }
export type AvatarCatalog = {
  removed: Record<string, boolean>
  customAvatars: { id: `upload-${string}`; name: string }[]
  groups: AvatarGroup[]
  options: Record<string, AvatarPresentationOptions>
}
export type AvatarGroup = { id: string; name: string; hidden?: boolean }
export type AvatarPresentationOptions = { groupId: string; price: number; themeId: string | null }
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
  daily: {
    date: string; members: number; guests: number; goldAdded: number; goldSpent: number
    roomJoins: number; roomUsers: number
    averageOccupants: number; peakOccupants: number; averageRooms: number; peakRooms: number
  }[]
  topics: { name: string; rooms: number; occupants: number }[]
  dailyPuzzles: {
    game: 'zip' | 'sudoku'; attempts: number; completions: number; uniquePlayers: number
    averageCompletionMilliseconds: number
  }[]
}
export type AdminDailyActivityUser = {
  accountId: string
  displayName: string
  isGuest: boolean
  lastActiveAt: number | null
}
export type AdminDailyActivity = {
  date: string
  activeUsers: AdminDailyActivityUser[]
  inactiveUsers: AdminDailyActivityUser[]
}
export type AdminDailyLoginNotification = { accountId: string; displayName: string; timestamp: number }
export type AdminDailyLoginNotificationPage = {
  window: string
  unreadCount: number
  notifications: AdminDailyLoginNotification[]
}
export type AdminNewMemberNotificationPage = {
  unreadCount: number
  notifications: AdminDailyLoginNotification[]
}
export type IpBanRecord = { address: string; targetAccountId: string; createdBy: string; reason: string; createdAt: number }
export type IpAccountBanRecord = { accountId: string; address: string; reason: string; createdAt: number; fromBannedIp: boolean }
export type IpBanList = { ips: IpBanRecord[]; accounts: IpAccountBanRecord[] }

export class ApiError extends Error {
  readonly status: number

  constructor(message: string, status: number) {
    super(message)
    this.status = status
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers)
  headers.set('X-Device-Id', getDeviceId())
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
    if (typeof body === 'object' && body !== null && 'code' in body && body.code === 'access_blocked')
      window.dispatchEvent(new CustomEvent('togetherly:access-blocked', { detail }))
    const fallback = response.status === 401
      ? 'Bu işlem için üye girişi yapmalısın.'
      : response.status === 403
        ? 'Bu işlem için yetkin yok veya arkadaşlık koşulu karşılanmadı.'
        : response.status === 404
          ? 'Oda kodu bulunamadı veya oda artık mevcut değil.'
          : response.status === 429
            ? 'Çok sık istek gönderildi. Biraz sonra tekrar dene.'
            : response.status >= 500
              ? 'Sunucuda geçici bir hata oluştu. Lütfen tekrar dene.'
              : 'İstek tamamlanamadı. Lütfen tekrar dene.'
    throw new ApiError(detail ?? fallback, response.status)
  }
  if (response.status === 204) return undefined as T
  if (!isJson) {
    throw new ApiError('Sunucudan beklenmeyen yanıt alındı. API servisi eski olabilir veya yanlış adrese yönleniyor.', response.status)
  }
  return response.json() as Promise<T>
}

export const getIpBans = () => request<IpBanList>('/api/admin/ip-bans', { cache: 'no-store' })
export const getMemberIpAddresses = (accountId: string) =>
  request<string[]>(`/api/admin/ip-bans/accounts/${encodeURIComponent(accountId)}/addresses`, { cache: 'no-store' })
export type DeviceBanList = {
  devices: { deviceHash: string; targetAccountId: string; reason: string; createdAt: number }[]
  accounts: { accountId: string; reason: string; fromBannedDevice: boolean }[]
}
export const getDeviceBans = () => request<DeviceBanList>('/api/admin/device-bans', { cache: 'no-store' })
export const getMemberLastDevice = (accountId: string) =>
  request<{ session: { sessionId: string; createdAt: number } | null }>(`/api/admin/device-bans/accounts/${encodeURIComponent(accountId)}/last-device`)
export const createDeviceBan = (targetAccountId: string, sessionId: string, reason: string) =>
  request<void>('/api/admin/device-bans', { method: 'POST', body: JSON.stringify({ targetAccountId, sessionId, reason }) })
export const removeDeviceBan = (hash: string) =>
  request<void>(`/api/admin/device-bans/devices/${encodeURIComponent(hash)}`, { method: 'DELETE' })
export const removeDeviceAccountBan = (account: string) =>
  request<void>(`/api/admin/device-bans/accounts/${encodeURIComponent(account)}`, { method: 'DELETE' })
export const createIpBan = (targetAccountId: string, address: string, reason: string) =>
  request<void>('/api/admin/ip-bans', { method: 'POST', body: JSON.stringify({ targetAccountId, address, reason }) })
export const removeIpBan = (address: string) =>
  request<void>(`/api/admin/ip-bans/addresses/${encodeURIComponent(address)}`, { method: 'DELETE' })
export const removeIpAccountBan = (accountId: string) =>
  request<void>(`/api/admin/ip-bans/accounts/${encodeURIComponent(accountId)}`, { method: 'DELETE' })

export const createRoom = (hostName: string, name?: string, options: RoomCreateOptions = {}) =>
  request<RoomInfo>('/api/rooms', {
    method: 'POST',
    body: JSON.stringify({ hostName, name: name || null, ...options }),
  })

export const getMyPlaylists = () => request<Playlist[]>('/api/playlists/mine', { cache: 'no-store' })
export const createMyPlaylist = (name: string) =>
  request<Playlist>('/api/playlists/mine', { method: 'POST', body: JSON.stringify({ name }) })
export const deleteMyPlaylist = (playlistId: string) =>
  request<void>(`/api/playlists/mine/${encodeURIComponent(playlistId)}`, { method: 'DELETE' })
export const addTrackToMyPlaylist = (playlistId: string, track: PlaylistTrackInput) =>
  request<Playlist>(`/api/playlists/mine/${encodeURIComponent(playlistId)}/tracks`, { method: 'POST', body: JSON.stringify(track) })
export const removeTrackFromMyPlaylist = (playlistId: string, trackId: string) =>
  request<Playlist>(`/api/playlists/mine/${encodeURIComponent(playlistId)}/tracks/${encodeURIComponent(trackId)}`, { method: 'DELETE' })
export const getRoomPlaylists = (roomId: string) =>
  request<Playlist[]>(`/api/playlists/rooms/${encodeURIComponent(roomId)}`, { cache: 'no-store' })
export const createRoomPlaylist = (roomId: string, name: string) =>
  request<Playlist>(`/api/playlists/rooms/${encodeURIComponent(roomId)}`, { method: 'POST', body: JSON.stringify({ name }) })
export const deleteRoomPlaylist = (roomId: string, playlistId: string) =>
  request<void>(`/api/playlists/rooms/${encodeURIComponent(roomId)}/${encodeURIComponent(playlistId)}`, { method: 'DELETE' })
export const addTrackToRoomPlaylist = (roomId: string, playlistId: string, track: PlaylistTrackInput) =>
  request<Playlist>(`/api/playlists/rooms/${encodeURIComponent(roomId)}/${encodeURIComponent(playlistId)}/tracks`, { method: 'POST', body: JSON.stringify(track) })
export const removeTrackFromRoomPlaylist = (roomId: string, playlistId: string, trackId: string) =>
  request<Playlist>(`/api/playlists/rooms/${encodeURIComponent(roomId)}/${encodeURIComponent(playlistId)}/tracks/${encodeURIComponent(trackId)}`, { method: 'DELETE' })

export const getRoom = (code: string) => request<RoomInfo>(`/api/rooms/by-code/${encodeURIComponent(code)}`)
export const getRoomThemes = () => roomThemeCatalogCache.get()
export const getRoomThemePrice = (roomId: string, themeId: string) =>
  request<{ price: number }>(`/api/rooms/${encodeURIComponent(roomId)}/theme-price/${encodeURIComponent(themeId)}`, { cache: 'no-store' })
export const selectRoomTheme = (roomId: string, themeId: string | null, expectedPrice: number) =>
  request<{ themeId: string | null }>(`/api/rooms/${encodeURIComponent(roomId)}/theme`, { method: 'PUT', body: JSON.stringify({ themeId, expectedPrice }) })
export const setRoomThemesEnabled = async (enabled: boolean) => {
  const result = await request<RoomThemeCatalog>('/api/admin/room-themes/enabled', { method: 'PUT', body: JSON.stringify({ enabled }) })
  invalidateRoomThemeCatalogCache()
  return result
}
export const removeRoomTheme = async (id: string) => {
  await request<void>(`/api/admin/room-themes/${encodeURIComponent(id)}`, { method: 'DELETE' })
  invalidateRoomThemeCatalogCache()
}
export const setRoomThemeOptions = async (id: string, price: number, order: number, isDark: boolean) => {
  const result = await request<RoomThemeCatalog>(`/api/admin/room-themes/${encodeURIComponent(id)}/settings`, { method: 'PUT', body: JSON.stringify({ price, order, isDark }) })
  invalidateRoomThemeCatalogCache()
  return result
}
export const uploadRoomTheme = async (name: string, image: File) => {
  const form = new FormData()
  form.append('name', name)
  form.append('image', image)
  const result = await request<RoomTheme>('/api/admin/room-themes', { method: 'POST', body: form })
  invalidateRoomThemeCatalogCache()
  return result
}
export const getRemovedAvatars = () => request<Record<string, boolean>>('/api/avatars/removed')
export const getAvatarCatalog = () => avatarCatalogCache.get()
export const saveAvatarGroup = async (name: string, id?: string, hidden = false) => {
  const result = await request<AvatarGroup>(id ? `/api/admin/avatar-groups/${encodeURIComponent(id)}` : '/api/admin/avatar-groups',
    { method: id ? 'PUT' : 'POST', body: JSON.stringify({ name, hidden }) })
  invalidateAvatarCatalogCache()
  return result
}
export const setAvatarGroupOrder = async (ids: string[]) => {
  await request<void>('/api/admin/avatar-groups/order', { method: 'PUT', body: JSON.stringify({ ids }) })
  invalidateAvatarCatalogCache()
}
export const setAvatarOptions = async (avatarId: string, groupId: string, price: number, themeId: string | null) => {
  const result = await request<AvatarPresentationOptions>(`/api/admin/avatars/${encodeURIComponent(avatarId)}/settings`,
    { method: 'PUT', body: JSON.stringify({ groupId, price, themeId }) })
  invalidateAvatarCatalogCache()
  return result
}
export const removeAdminAvatar = async (avatarId: string) => {
  const result = await request<Record<string, boolean>>(`/api/admin/avatars/${encodeURIComponent(avatarId)}`, { method: 'DELETE' })
  invalidateAvatarCatalogCache()
  return result
}
export const renameAdminAvatar = async (avatarId: string, name: string) => {
  const result = await request<{ id: `upload-${string}`; name: string }>(
    `/api/admin/avatars/${encodeURIComponent(avatarId)}/name`,
    { method: 'PUT', body: JSON.stringify({ name }) })
  invalidateAvatarCatalogCache()
  return result
}
export const uploadAdminAvatar = async (name: string, image: File) => {
  const form = new FormData()
  form.append('name', name)
  form.append('image', image)
  const result = await request<{ id: `upload-${string}`; name: string }>('/api/admin/avatars', { method: 'POST', body: form })
  invalidateAvatarCatalogCache()
  return result
}
export const getCurrentAccount = (signal?: AbortSignal) => request<Account>('/api/auth/me', { signal })
export const getMyLikeCount = (signal?: AbortSignal) =>
  request<{ count: number }>('/api/member-likes/me', { signal, cache: 'no-store' })
export const getUpdateNotesSeen = (version: string) =>
  request<{ seen: boolean }>(`/api/auth/update-notes/seen?version=${encodeURIComponent(version)}`, { cache: 'no-store' })
export const markUpdateNotesSeen = (version: string) =>
  request<{ seen: boolean }>('/api/auth/update-notes/seen', { method: 'PUT', body: JSON.stringify({ version }) })
export const getWallet = () => request<WalletOverview>('/api/wallet')
export const getWalletHistory = () => request<WalletTransaction[]>('/api/wallet/history')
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
export const getGroupRooms = () => request<RoomSummary[]>('/api/rooms/groups')
export const getVisiblePairRooms = () => request<RoomSummary[]>('/api/rooms/visible-pairs', { cache: 'no-store' })
export const getActivePairGameMatches = () => request<ActivePairGame[]>('/api/rooms/active-pair-games', { cache: 'no-store' })
export const getRoomInvitations = () => request<RoomInvite[]>('/api/rooms/invitations')
export const getNotifications = () =>
  request<{ seenIds: string[]; arrivals: RoomArrivalNotification[]; friendRooms: FriendRoomOpenedNotification[]; adminRoomRequests: AdminRoomJoinRequest[] }>('/api/notifications', { cache: 'no-store' })
export const requestAdminRoomJoin = (roomId: string) =>
  request<AdminRoomJoinRequest>(`/api/rooms/${encodeURIComponent(roomId)}/admin-join-requests`, { method: 'POST' })
export const getAdminRoomJoinRequests = () =>
  request<AdminRoomJoinRequest[]>('/api/admin/room-join-requests', { cache: 'no-store' })
export const createAdminRoomJoinAccess = (requestId: string) =>
  request<AdminRoomJoinAccess>(`/api/admin/room-join-requests/${encodeURIComponent(requestId)}/access`, { method: 'POST' })
export const deleteAdminRoomJoinRequest = (requestId: string) =>
  request<void>(`/api/admin/room-join-requests/${encodeURIComponent(requestId)}`, { method: 'DELETE' })
export const getPushConfiguration = () =>
  request<{ enabled: boolean; publicKey: string | null }>('/api/notifications/push', { cache: 'no-store' })
export const savePushSubscription = (subscription: PushSubscriptionJSON) =>
  request<void>('/api/notifications/push', { method: 'PUT', body: JSON.stringify(subscription) })
export const deletePushSubscription = (endpoint: string) =>
  request<void>('/api/notifications/push', { method: 'DELETE', body: JSON.stringify({ endpoint }) })
export const markNotificationsSeen = (ids: string[]) =>
  request<void>('/api/notifications/seen', { method: 'POST', body: JSON.stringify({ ids }) })
export const deleteRoomArrivalNotification = (id: string) =>
  request<void>(`/api/notifications/arrivals/${encodeURIComponent(id)}`, { method: 'DELETE' })
export const deleteFriendRoomOpenedNotification = (roomId: string) =>
  request<void>(`/api/notifications/friend-rooms/${encodeURIComponent(roomId)}`, { method: 'DELETE' })
export const acceptRoomInvitation = (roomId: string) =>
  request<void>(`/api/rooms/invitations/${encodeURIComponent(roomId)}/accept`, { method: 'POST' })
export const declineRoomInvitation = (roomId: string) =>
  request<void>(`/api/rooms/invitations/${encodeURIComponent(roomId)}/decline`, { method: 'POST' })
export const deleteMyRoom = (roomId: string) => request<void>(`/api/rooms/${encodeURIComponent(roomId)}`, { method: 'DELETE' })
export const logoutAccount = () => request<void>('/api/auth/logout', { method: 'POST' })
export const getFriends = () => request<FriendsOverview>('/api/friends')
export const getPairGamePlayerStats = (game: 'backgammon' | 'memory-match', playerId: string, signal?: AbortSignal) =>
  request<PairGamePlayerStats>(`/api/pair-games/${game}/players/${encodeURIComponent(playerId)}/stats`,
    { cache: 'no-store', signal })
export const getCallHistory = (skip = 0, take = 10) =>
  request<FriendCallHistory[]>(`/api/calls/history?skip=${skip}&take=${take}`, { cache: 'no-store' })
export const getSocialFeatures = () => request<SocialFeatures>('/api/social/features', { cache: 'no-store' })
export const getWelcomePopup = () => request<WelcomePopupSettings>('/api/welcome-popup', { cache: 'no-store' })
export const setWelcomePopup = (settings: Omit<WelcomePopupSettings, 'revision'>) =>
  request<WelcomePopupSettings>('/api/admin/welcome-popup', {
    method: 'PUT',
    body: JSON.stringify(settings),
  })
export const getSocialTariffs = () => request<SocialTariffs>('/api/social/tariffs', { cache: 'no-store' })
export const getTargetSocialTariffs = (targetId: string, roomId?: string, groupId?: string) =>
  request<{ friendRequests: SocialTariff; pokes: SocialTariff; calls: SocialTariff; callInvitation: number }>(
    `/api/friends/${encodeURIComponent(targetId)}/tariffs${roomId ? `?roomId=${encodeURIComponent(roomId)}` : groupId ? `?groupId=${encodeURIComponent(groupId)}` : ''}`, { cache: 'no-store' })
export const getAdminSocialTariffs = () => request<SocialTariffs>('/api/admin/social/tariffs', { cache: 'no-store' })
export const getOperationTariffs = () => request<OperationTariffs>('/api/operation-tariffs', { cache: 'no-store' })
export const getGifts = () => request<GiftTariff[]>('/api/gifts', { cache: 'no-store' })
export const setGifts = (gifts: GiftTariff[]) =>
  request<GiftTariff[]>('/api/admin/gifts', { method: 'PUT', body: JSON.stringify(gifts) })
export const getAdminOperationTariffs = () => request<OperationTariffs>('/api/admin/operation-tariffs', { cache: 'no-store' })
export const setOperationTariffs = (tariffs: OperationTariffs) =>
  request<OperationTariffs>('/api/admin/operation-tariffs', { method: 'PUT', body: JSON.stringify(tariffs) })
export const getUsernameChangePolicy = () =>
  request<UsernameChangePolicy>('/api/admin/username-change-policy', { cache: 'no-store' })
export const setUsernameChangePolicy = (policy: UsernameChangePolicy) =>
  request<UsernameChangePolicy>('/api/admin/username-change-policy', { method: 'PUT', body: JSON.stringify(policy) })
export const setSocialTariff = (feature: SocialFeatureId, tariff: SocialTariff) =>
  request<SocialTariffs>(`/api/admin/social/tariffs/${encodeURIComponent(feature)}`, {
    method: 'PUT',
    body: JSON.stringify(tariff),
  })
export const getCallDuration = () =>
  request<{ durationMinutes: number | null }>('/api/social/call-duration', { cache: 'no-store' })
export const setCallDuration = (durationMinutes: number | null) =>
  request<{ durationMinutes: number | null }>('/api/admin/social/call-duration', {
    method: 'PUT',
    body: JSON.stringify({ durationMinutes }),
  })
export const setSocialFeature = (feature: SocialFeatureId | RoomFeatureId | RoomCreationFeatureId | ButtonFeatureId | NotificationFeatureId | 'gold' | 'gold-purchase' | 'modern-appearance' | 'seasonal-weather' | 'new-year-mode', enabled: boolean) =>
  request<SocialFeatures>(`/api/admin/social/features/${encodeURIComponent(feature)}`, {
    method: 'PUT',
    body: JSON.stringify({ enabled }),
  })
export class SocialActionCancelled extends Error {}

type SocialTerms = { operationId?: string; expectedPrice: number; expectedDurationMinutes: number | null; confirmStart: boolean }
type PendingSocialTerms = SocialTerms & { operationId: string; fingerprint: string }

async function socialAction<T>(
  feature: SocialFeatureId,
  identity: string,
  payload: string,
  tariff: SocialTariff,
  confirmStart: boolean,
  run: (terms: SocialTerms) => Promise<T>,
): Promise<T> {
  const basic = { expectedPrice: tariff.price, expectedDurationMinutes: tariff.durationMinutes, confirmStart }
  if ((!globalThis.crypto?.randomUUID || !globalThis.crypto.subtle) && tariff.price === 0 && feature !== 'friend-requests') return run(basic)
  if (!globalThis.crypto?.randomUUID || !globalThis.crypto.subtle)
    throw new Error('Bu işlem için güvenli bağlantı gerekli.')
  const sessionToken = localStorage.getItem(AUTH_TOKEN_KEY)
  const account = await getCurrentAccount()
  if (localStorage.getItem(AUTH_TOKEN_KEY) !== sessionToken) throw new Error('Oturum değişti; işlemi yeniden başlat.')
  const hash = async (value: string) => {
    const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))
    return Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, '0')).join('')
  }
  const legacyKey = `togetherly:social-operation:${account.id}:${feature}:${await hash(identity)}`
  const fingerprint = await hash(payload)
  const isMessage = feature === 'direct-messages' || feature === 'group-messages'
  const key = isMessage ? `${legacyKey}:${fingerprint}` : legacyKey
  const currentStored = localStorage.getItem(key)
  const stored = currentStored ?? (feature === 'direct-messages' ? localStorage.getItem(legacyKey) : null)
  let terms: PendingSocialTerms | undefined
  if (stored) {
    let parsed: unknown
    try { parsed = JSON.parse(stored) } catch { throw new Error('Bekleyen işlem bilgisi okunamadı.') }
    if (typeof parsed !== 'object' || parsed === null || !('operationId' in parsed) ||
        typeof parsed.operationId !== 'string' || !('fingerprint' in parsed) || typeof parsed.fingerprint !== 'string' ||
        !('expectedPrice' in parsed) || typeof parsed.expectedPrice !== 'number' ||
        !('expectedDurationMinutes' in parsed) ||
        !(parsed.expectedDurationMinutes === null || typeof parsed.expectedDurationMinutes === 'number') ||
        !('confirmStart' in parsed) || typeof parsed.confirmStart !== 'boolean')
      throw new Error('Bekleyen işlem bilgisi geçersiz.')
    if (parsed.fingerprint === fingerprint) {
      terms = {
        operationId: parsed.operationId,
        fingerprint: parsed.fingerprint,
        expectedPrice: parsed.expectedPrice,
        expectedDurationMinutes: parsed.expectedDurationMinutes,
        confirmStart: parsed.confirmStart,
      }
      if (key !== legacyKey && !currentStored) {
        localStorage.setItem(key, JSON.stringify(terms))
        localStorage.removeItem(legacyKey)
      }
    } else if (currentStored || feature !== 'direct-messages') {
      throw new Error('Önce bekleyen işlemi aynı içerikle tekrar dene.')
    }
  }
  if (!terms) {
    if (tariff.price === 0 && !isMessage && feature !== 'friend-requests') return run(basic)
    if (confirmStart) {
      const duration = tariff.durationMinutes === null ? '' : `, ${tariff.durationMinutes} dakika`
      if (!window.confirm(`Ücret: ${tariff.price} altın${duration}. Devam edilsin mi?`)) throw new SocialActionCancelled()
    }
    terms = { ...basic, operationId: crypto.randomUUID(), fingerprint }
    localStorage.setItem(key, JSON.stringify(terms))
  }
  try {
    if (localStorage.getItem(AUTH_TOKEN_KEY) !== sessionToken) throw new Error('Oturum değişti; işlemi yeniden başlat.')
    const result = await run(terms)
    localStorage.removeItem(key)
    void getWallet().then(({ balance }) => {
      if (localStorage.getItem(AUTH_TOKEN_KEY) === sessionToken)
        window.dispatchEvent(new CustomEvent('togetherly:wallet-balance-changed', { detail: balance }))
    })
      .catch((error: unknown) => console.error('Altın bakiyesi yenilenemedi.', error))
    return result
  } catch (error) {
    if (error instanceof ApiError && (error.status === 402 || error.status === 409)) localStorage.removeItem(key)
    throw error
  }
}

export async function sendFriendRequest(roomId: string, targetAccountId: string) {
  const tariff = (await getTargetSocialTariffs(targetAccountId, roomId)).friendRequests
  return socialAction('friend-requests', targetAccountId, targetAccountId, tariff, tariff.price > 0,
    (terms) => request<{ accepted?: boolean; detail?: string }>('/api/friends/requests', {
      method: 'POST',
      body: JSON.stringify({ roomId, targetAccountId, ...terms }),
    }))
}
export async function sendGroupMemberFriendRequest(groupId: string, targetAccountId: string) {
  const tariff = (await getTargetSocialTariffs(targetAccountId, undefined, groupId)).friendRequests
  return socialAction('friend-requests', targetAccountId, targetAccountId, tariff, tariff.price > 0,
    (terms) => request<{ accepted?: boolean; detail?: string }>('/api/friends/requests', {
      method: 'POST',
      body: JSON.stringify({ groupId, targetAccountId, ...terms }),
    }))
}
export const acceptFriendRequest = (accountId: string) =>
  request<void>(`/api/friends/requests/${encodeURIComponent(accountId)}/accept`, { method: 'POST' })
export const rejectFriendRequest = (accountId: string) =>
  request<void>(`/api/friends/requests/${encodeURIComponent(accountId)}/reject`, { method: 'POST' })
export const blockFriendRequester = (accountId: string) =>
  request<void>(`/api/friends/requests/${encodeURIComponent(accountId)}/block`, { method: 'POST' })
export const getFriendRequestBlocks = () => request<FriendRequestBlock[]>('/api/friends/request-blocks', { cache: 'no-store' })
export const unblockFriendRequester = (accountId: string) =>
  request<void>(`/api/friends/request-blocks/${encodeURIComponent(accountId)}`, { method: 'DELETE' })
export const removeFriend = (accountId: string) =>
  request<void>(`/api/friends/${encodeURIComponent(accountId)}`, { method: 'DELETE' })
export const getFriendPokes = () => request<FriendPoke[]>('/api/friends/pokes', { cache: 'no-store' })
export async function sendFriendPoke(accountId: string) {
  const tariff = (await getTargetSocialTariffs(accountId)).pokes
  return socialAction('pokes', accountId, accountId, tariff, tariff.price > 0,
    (terms) => request<void>(`/api/friends/${encodeURIComponent(accountId)}/poke`, { method: 'POST', body: JSON.stringify(terms) }))
}
export const dismissFriendPoke = (id: string) =>
  request<void>(`/api/friends/pokes/${encodeURIComponent(id)}`, { method: 'DELETE' })
export const getMissedCalls = () => request<FriendMissedCall[]>('/api/friends/missed-calls', { cache: 'no-store' })
export const dismissMissedCall = (id: string) =>
  request<void>(`/api/friends/missed-calls/${encodeURIComponent(id)}`, { method: 'DELETE' })
export const getDirectConversationSummaries = () =>
  request<DirectConversationSummary[]>('/api/messages', { cache: 'no-store' })
export const getDirectMessages = (friendId: string, beforeMessageId?: string, signal?: AbortSignal) =>
  request<DirectMessagesPage>(`/api/messages/${encodeURIComponent(friendId)}${beforeMessageId ? `?beforeMessageId=${encodeURIComponent(beforeMessageId)}` : ''}`, { signal })
export const setDirectTyping = (friendId: string, typing: boolean) =>
  request<void>(`/api/messages/${encodeURIComponent(friendId)}/typing`, { method: 'POST', body: JSON.stringify({ typing }) })
export const markDirectMessagesRead = (friendId: string, throughMessageId: string) =>
  request<DirectMessagesRead>(`/api/messages/${encodeURIComponent(friendId)}/read`, {
    method: 'POST',
    body: JSON.stringify({ throughMessageId }),
  })
export const getMessageAccess = (friendId: string, signal?: AbortSignal) =>
  request<MessageAccess>(`/api/messages/${encodeURIComponent(friendId)}/access`, { cache: 'no-store', signal })
export type QueuedMessageTerms = {
  operationId: string
  expectedPrice: number
  expectedDurationMinutes: number | null
  confirmStart: boolean
}
export function sendQueuedDirectMessage(
  friendId: string, text: string, replyToMessageId: string | undefined,
  terms: QueuedMessageTerms, sessionToken: string, signal?: AbortSignal,
) {
  if (localStorage.getItem(AUTH_TOKEN_KEY) !== sessionToken) throw new Error('Oturum değişti; mesaj beklemede tutuluyor.')
  return request<DirectMessage>(`/api/messages/${encodeURIComponent(friendId)}`, {
    method: 'POST',
    body: JSON.stringify({ text, ...terms, replyToMessageId }),
    signal,
  })
}
export async function sendDirectMessage(friendId: string, text: string, replyToMessageId?: string) {
  const access = await getMessageAccess(friendId)
  return socialAction('direct-messages', friendId, text, access, !access.active && access.price > 0,
    (terms) => request<DirectMessage>(`/api/messages/${encodeURIComponent(friendId)}`, {
      method: 'POST',
      body: JSON.stringify({ text, ...terms, replyToMessageId }),
    }))
}
export const getGroupMessageSummaries = () =>
  request<GroupMessageSummary[]>('/api/group-messages', { cache: 'no-store' })
export const getGroupMessages = (groupId: string, beforeMessageId?: string) =>
  request<GroupMessagesPage>(`/api/group-messages/${encodeURIComponent(groupId)}/messages${beforeMessageId ? `?beforeMessageId=${encodeURIComponent(beforeMessageId)}` : ''}`, { cache: 'no-store' })
export const getGroupMessageAccess = (groupId: string) =>
  request<MessageAccess>(`/api/group-messages/${encodeURIComponent(groupId)}/access`, { cache: 'no-store' })
export const createMessageGroup = (id: string, name: string, memberIds: string[]) =>
  request<GroupMessageSummary>('/api/group-messages', { method: 'POST', body: JSON.stringify({ id, name, memberIds }) })
export const addMessageGroupMember = (groupId: string, accountId: string) =>
  request<GroupMessageSummary>(`/api/group-messages/${encodeURIComponent(groupId)}/members`, { method: 'POST', body: JSON.stringify({ accountId }) })
export const removeMessageGroupMember = (groupId: string, accountId: string) =>
  request<void>(`/api/group-messages/${encodeURIComponent(groupId)}/members/${encodeURIComponent(accountId)}`, { method: 'DELETE' })
export const leaveMessageGroup = (groupId: string) =>
  request<void>(`/api/group-messages/${encodeURIComponent(groupId)}/leave`, { method: 'POST' })
export const transferMessageGroupOwner = (groupId: string, accountId: string) =>
  request<void>(`/api/group-messages/${encodeURIComponent(groupId)}/owner`, { method: 'PUT', body: JSON.stringify({ accountId }) })
export const sendGroupMessage = async (groupId: string, text: string) => {
  const access = await getGroupMessageAccess(groupId)
  return socialAction('group-messages', groupId, text, access, !access.active && access.price > 0,
    (terms) => request<GroupMessage>(`/api/group-messages/${encodeURIComponent(groupId)}/messages`, {
      method: 'POST', body: JSON.stringify({ text, ...terms }),
    }))
}
export const editDirectMessage = (friendId: string, messageId: string, text: string) =>
  request<DirectMessage>(`/api/messages/${encodeURIComponent(friendId)}/${encodeURIComponent(messageId)}`, {
    method: 'PUT',
    body: JSON.stringify({ text }),
  })
export const reactToDirectMessage = (friendId: string, messageId: string, emoji: string) =>
  request<Record<string, string>>(`/api/messages/${encodeURIComponent(friendId)}/${encodeURIComponent(messageId)}/reaction`, {
    method: 'PUT', body: JSON.stringify({ emoji }),
  })
export const reactToGroupMessage = (groupId: string, messageId: string, emoji: string) =>
  request<Record<string, string>>(`/api/group-messages/${encodeURIComponent(groupId)}/messages/${encodeURIComponent(messageId)}/reaction`, {
    method: 'PUT', body: JSON.stringify({ emoji }),
  })
export const deleteDirectMessage = (friendId: string, messageId: string) =>
  request<void>(`/api/messages/${encodeURIComponent(friendId)}/${encodeURIComponent(messageId)}`, {
    method: 'DELETE',
  })
export const inviteFriendToRoom = (roomId: string, accountId: string) =>
  request<void>(`/api/rooms/${encodeURIComponent(roomId)}/invitations`, { method: 'POST', body: JSON.stringify({ accountId }) })
export const renameRoom = (roomId: string, name: string) =>
  request<{ name: string }>(`/api/rooms/${encodeURIComponent(roomId)}/name`, {
    method: 'PUT',
    body: JSON.stringify({ name }),
  })
export const setPairVisibility = (roomId: string, visible: boolean) =>
  request<void>(`/api/rooms/${encodeURIComponent(roomId)}/pair-visibility`, {
    method: 'PUT',
    body: JSON.stringify({ visible }),
  })
export const setRoomPermissions = (roomId: string, accountId: string, canInvite: boolean, canKick: boolean) =>
  request<void>(`/api/rooms/${encodeURIComponent(roomId)}/permissions`, {
    method: 'PUT',
    body: JSON.stringify({ accountId, canInvite, canKick }),
  })
export const unlockMyRoom = (roomId: string) =>
  request<void>(`/api/rooms/${encodeURIComponent(roomId)}/unlock`, { method: 'POST' })
export const setRoomCameraPermission = (roomId: string, accountId: string, allowed: boolean) =>
  request<void>(`/api/rooms/${encodeURIComponent(roomId)}/camera-permissions`, {
    method: 'PUT',
    body: JSON.stringify({ accountId, allowed }),
  })
export type RoomBlockedAccount = { accountId: string; displayName: string; avatarId: string | null }
export const getRoomBlockedAccounts = (roomId: string) =>
  request<RoomBlockedAccount[]>(`/api/rooms/${encodeURIComponent(roomId)}/blocked`, { cache: 'no-store' })
export const unblockRoomAccount = (roomId: string, accountId: string) =>
  request<void>(`/api/rooms/${encodeURIComponent(roomId)}/blocked/${encodeURIComponent(accountId)}`, { method: 'DELETE' })
export const getModerationAccess = () => request<ModerationAccess>('/api/moderation/me')
export const setAdminInvisibleMode = async (invisible: boolean) => {
  const result = await request<{ isInvisible: boolean }>('/api/moderation/invisible-mode', {
    method: 'PUT',
    body: JSON.stringify({ invisible }),
  })
  window.dispatchEvent(new CustomEvent<boolean>('togetherly:admin-invisible-mode-changed', { detail: result.isInvisible }))
  return result
}
export const getAdministrators = () => request<DelegatedAdmin[]>('/api/moderation/admins', { cache: 'no-store' })
export const setAdministrator = (email: string, menus: string[]) =>
  request<void>('/api/moderation/admins', { method: 'PUT', body: JSON.stringify({ email, menus }) })
export const removeAdministrator = (accountId: string) =>
  request<void>(`/api/moderation/admins/${encodeURIComponent(accountId)}`, { method: 'DELETE' })
export type CustomRole = { id: string; name: string; color: string; menus?: string[] | null; isSystem?: boolean }
export const getCustomRoles = () => request<CustomRole[]>('/api/admin/custom-roles', { cache: 'no-store' })
export const createCustomRole = (name: string, color: string) =>
  request<CustomRole>('/api/admin/custom-roles', { method: 'POST', body: JSON.stringify({ name, color }) })
export const setCustomRoleMenus = (roleId: string, menus: string[]) =>
  request<CustomRole>(`/api/admin/custom-roles/${encodeURIComponent(roleId)}/menus`, { method: 'PUT', body: JSON.stringify({ menus }) })
export const getAccountCustomRoles = (accountId: string) =>
  request<string[]>(`/api/admin/custom-roles/accounts/${encodeURIComponent(accountId)}`, { cache: 'no-store' })
export const setAccountCustomRoles = (accountId: string, roleIds: string[]) =>
  request<void>(`/api/admin/custom-roles/accounts/${encodeURIComponent(accountId)}`, { method: 'PUT', body: JSON.stringify({ roleIds }) })
export const getAdminMembers = (search: string, page: number) =>
  request<AdminMembersPage>(`/api/admin/members?search=${encodeURIComponent(search)}&page=${page}`)
export const getAdminAnalytics = () => request<AdminAnalytics>('/api/admin/analytics')
export const getAdminDailyActivity = (date: string) =>
  request<AdminDailyActivity>(`/api/admin/analytics/daily-activity?${new URLSearchParams({ date })}`, { cache: 'no-store' })
export const getAdminDailyLoginNotifications = () =>
  request<AdminDailyLoginNotificationPage>('/api/admin/members/daily-logins', { cache: 'no-store' })
export const markAdminDailyLoginNotificationsSeen = () =>
  request<void>('/api/admin/members/daily-logins/seen', { method: 'POST' })
export const getAdminNewMemberNotifications = () =>
  request<AdminNewMemberNotificationPage>('/api/admin/members/new-members', { cache: 'no-store' })
export const markAdminNewMemberNotificationsSeen = (accountIds: string[]) =>
  request<void>('/api/admin/members/new-members/seen', {
    method: 'POST', body: JSON.stringify(accountIds),
  })
export type GameAnalyticsMatch = {
  id: string
  startedAt: number
  game: string
  matchType: string
  roomId: string
  roomName: string
  isPublic: boolean
  endedAt: number | null
  result: string | null
  endReason: 'completed' | 'abandoned' | null
  players: { accountId: string; displayName: string; roomId: string; team: number | null }[]
}
export type GameAnalyticsPage = {
  summary: {
    totalMatches: number
    uniquePlayers: number
    games: { game: string; matches: number; uniquePlayers: number }[]
    mostActivePlayers: { accountId: string; displayName: string; matches: number }[]
    matchTypes: Record<string, number>
  }
  matches: GameAnalyticsMatch[]
  nextCursor: string | null
}
export const getGameAnalytics = (
  from: string, to: string, game: string, matchType: string, playerId: string, cursor?: string,
) => {
  const query = new URLSearchParams({ from, to })
  if (game) query.set('game', game)
  if (matchType) query.set('matchType', matchType)
  if (playerId) query.set('playerId', playerId)
  if (cursor) query.set('cursor', cursor)
  return request<GameAnalyticsPage>(`/api/admin/analytics/game-matches?${query}`, { cache: 'no-store' })
}
export type ActivityAuditEntry = {
  id: string; timestamp: number; accountId: string | null; accountName: string | null
  roomId: string | null; roomName: string | null; source: string; action: string; description: string
  outcome: string; statusCode: number | null; wishText?: string | null
}
export const recordNewYearWish = (index: number, text: string, accountId: string | null) =>
  request<void>('/api/activity/ui/new-year-wish', { method: 'POST', body: JSON.stringify({ index, text, accountId }), keepalive: true })
export type ServiceRequestEntry = {
  id: string; timestamp: number; direction: 'inbound' | 'outbound'; service: string; operation: string; description: string
  outcome: 'success' | 'error' | 'redirect'; statusCode: number | null; reason: string | null; durationMs: number
  requestId: string | null; accountId: string | null; roomId: string | null
}
export type ServiceRequestPage = { entries: ServiceRequestEntry[]; nextCursor: string | null; dropped: number }
export const getServiceRequests = (date: string, outcome: string, cursor?: string, direction = '', service = '', accountId = '', roomId = '') => {
  const query = new URLSearchParams({ date, errorsOnly: String(outcome === 'error'), successOnly: String(outcome === 'success') })
  if (cursor) query.set('cursor', cursor)
  if (direction) query.set('direction', direction)
  if (service) query.set('service', service)
  if (accountId) query.set('accountId', accountId)
  if (roomId) query.set('roomId', roomId)
  return request<ServiceRequestPage>(`/api/admin/service-requests?${query}`, { cache: 'no-store' })
}
export type ActivityAuditPage = { entries: ActivityAuditEntry[]; nextCursor: string | null; writeFailures: number }
export type ActivityAuditFilters = { users: Record<string, string>; rooms: Record<string, string> }
export const getActivityFilters = (date: string) =>
  request<ActivityAuditFilters>(`/api/admin/activity/filters?date=${encodeURIComponent(date)}`, { cache: 'no-store' })
export const getActivityAudit = (
  date: string, accountId: string, roomId: string, errorsOnly: boolean, cursor?: string,
  source = '', action = '',
) => {
  const query = new URLSearchParams({ date, errorsOnly: String(errorsOnly) })
  if (accountId) query.set('accountId', accountId)
  if (roomId) query.set('roomId', roomId)
  if (cursor) query.set('cursor', cursor)
  if (source) query.set('source', source)
  if (action) query.set('action', action)
  return request<ActivityAuditPage>(`/api/admin/activity?${query}`, { cache: 'no-store' })
}
export const getAdminPublicRooms = () => request<AdminPublicRoom[]>('/api/admin/public-rooms', { cache: 'no-store' })
export const getAdminPrivateRooms = () => request<AdminPublicRoom[]>('/api/admin/public-rooms/private-rooms', { cache: 'no-store' })
export const getAdminControlRoom = () => request<AdminPublicRoom>('/api/admin/public-rooms/control-room', { cache: 'no-store' })
export const getPublicRoomReportAlerts = () => request<PublicRoomReportSummary[]>('/api/admin/public-rooms/report-alerts', { cache: 'no-store' })
export const getAdminRooms = () => request<AdminManagedRoom[]>('/api/admin/rooms', { cache: 'no-store' })
export const closeAdminRoom = (id: string) =>
  request<void>(`/api/admin/rooms/${encodeURIComponent(id)}`, { method: 'DELETE' })
export const markAdminRoomInappropriate = (id: string) =>
  request<void>(`/api/admin/rooms/${encodeURIComponent(id)}/inappropriate-name`, { method: 'PUT' })
export const createAdminPublicRoom = (name: string, seatCount: number, seatsRequired: boolean, activity: 'chat' | 'game' | 'youtube', game?: string, category?: string | null) =>
  request<AdminPublicRoom>('/api/admin/public-rooms', { method: 'POST', body: JSON.stringify({ name, seatCount, seatsRequired, activity, game, category }) })
export const setAdminPublicRoomDetails = (id: string, name: string, category: string | null) =>
  request<void>(`/api/admin/public-rooms/${encodeURIComponent(id)}/details`, { method: 'PUT', body: JSON.stringify({ name, category }) })
export const setAdminPublicRoomFeatured = (id: string, featured: boolean) =>
  request<void>(`/api/admin/public-rooms/${encodeURIComponent(id)}/featured`, { method: 'PUT', body: JSON.stringify({ featured }) })
export const setAdminPublicRoomMicrophoneMode = (id: string, seatsRequired: boolean) =>
  request<void>(`/api/admin/public-rooms/${encodeURIComponent(id)}/microphone-mode`, { method: 'PUT', body: JSON.stringify({ seatsRequired }) })
export const setAdminPublicRoomSeats = (id: string, seatCount: number) =>
  request<void>(`/api/admin/public-rooms/${encodeURIComponent(id)}/seats`, { method: 'PUT', body: JSON.stringify({ seatCount }) })
export const setAdminPublicRoomClosed = (id: string, closed: boolean) =>
  request<void>(`/api/admin/public-rooms/${encodeURIComponent(id)}/closed`, { method: 'PUT', body: JSON.stringify({ closed }) })
export const getMeetingPointMembers = (search = '') =>
  request<MeetingPointAccessMember[]>(`/api/admin/meeting-point/members?search=${encodeURIComponent(search)}`, { cache: 'no-store' })
export const setMeetingPointAccess = (id: string, allowed: boolean) =>
  request<void>(`/api/admin/meeting-point/members/${encodeURIComponent(id)}`, { method: 'PUT', body: JSON.stringify({ allowed }) })
export const getMeetingPointAccessSettings = () =>
  request<MeetingPointAccessSettings>('/api/admin/meeting-point/access', { cache: 'no-store' })
export const setMeetingPointAllUsersAccess = (enabled: boolean) =>
  request<MeetingPointAccessSettings>('/api/admin/meeting-point/access', {
    method: 'PUT', body: JSON.stringify({ enabled }),
  })
export const getGameRoomAccessMembers = (search = '') =>
  request<GameRoomAccessMember[]>(`/api/admin/game-rooms/members?search=${encodeURIComponent(search)}`, { cache: 'no-store' })
export const setGameRoomAccess = (id: string, allowed: boolean) =>
  request<void>(`/api/admin/game-rooms/members/${encodeURIComponent(id)}`, { method: 'PUT', body: JSON.stringify({ allowed }) })
export const getGoldPartyPublicAccess = () =>
  request<{ enabled: boolean }>('/api/admin/gold-party/public-access', { cache: 'no-store' })
export const setGoldPartyPublicAccess = (enabled: boolean) =>
  request<{ enabled: boolean }>('/api/admin/gold-party/public-access', { method: 'PUT', body: JSON.stringify({ enabled }) })
export const getGoldWheelSettings = () =>
  request<GoldWheelSettings>('/api/admin/gold-wheel/settings', { cache: 'no-store' })
export const setGoldWheelSettings = (settings: GoldWheelSettings) =>
  request<GoldWheelSettings>('/api/admin/gold-wheel/settings', { method: 'PUT', body: JSON.stringify(settings) })
export const setAdminPublicRoomActiveGame = (id: string, activeGame: string | null) =>
  request<void>(`/api/admin/public-rooms/${encodeURIComponent(id)}/active-game`, { method: 'PUT', body: JSON.stringify({ activeGame }) })
export const setAdminPrivateRoomTestGames = (id: string, gameIds: GameId[]) =>
  request<void>(`/api/admin/public-rooms/${encodeURIComponent(id)}/test-games`, { method: 'PUT', body: JSON.stringify({ gameIds }) })
export const getPublicRoomBots = () => request<PublicRoomBotOverview>('/api/admin/public-room-bots', { cache: 'no-store' })
export const setPublicRoomBots = (enabled: boolean, count: number) =>
  request<PublicRoomBotOverview>('/api/admin/public-room-bots', { method: 'PUT', body: JSON.stringify({ enabled, count }) })
export const refreshPublicRoomBotAvatars = () =>
  request<PublicRoomBotOverview>('/api/admin/public-room-bots/avatars', { method: 'POST' })
export const getPrivateBotRooms = () => request<PrivateBotRoomOverview>('/api/admin/private-room-bots', { cache: 'no-store' })
export const setPrivateBotRoomSettings = (settings: PrivateBotRoomSettings) =>
  request<PrivateBotRoomOverview>('/api/admin/private-room-bots', { method: 'PUT', body: JSON.stringify(settings) })
export const refreshPrivateBotAvatars = () =>
  request<PrivateBotRoomOverview>('/api/admin/private-room-bots/avatars', { method: 'POST' })
export const openPrivateBotRoom = (speakers: number, listeners: number) =>
  request<PrivateBotRoom>('/api/admin/private-room-bots/rooms', { method: 'POST', body: JSON.stringify({ speakers, listeners }) })
export const updatePrivateBotRoom = (id: string, speakers: number, listeners: number) =>
  request<void>(`/api/admin/private-room-bots/rooms/${encodeURIComponent(id)}`, { method: 'PUT', body: JSON.stringify({ speakers, listeners }) })
export const closePrivateBotRoom = (id: string) =>
  request<void>(`/api/admin/private-room-bots/rooms/${encodeURIComponent(id)}`, { method: 'DELETE' })
export const getGameVisibility = () => request<GameVisibility>('/api/games/visibility', { cache: 'no-store' })
export const getPrivateGamesRoomVisibility = () =>
  request<PrivateGamesRoomVisibility>('/api/games/room-visibility', { cache: 'no-store' })
export const setPrivateGameRoomVisibility = (game: PrivateRoomGameId, visibility: PrivateGameRoomVisibility) =>
  request<PrivateGameRoomVisibility>(`/api/admin/games/${encodeURIComponent(game)}/room-visibility`, {
    method: 'PUT', body: JSON.stringify(visibility),
  })
export const setGameVisibility = (game: GameId, visible: boolean) =>
  request<GameVisibility>(`/api/admin/games/${encodeURIComponent(game)}/visibility`, {
    method: 'PUT',
    body: JSON.stringify({ visible }),
  })
type TeamGameTariffResponse = {
  batak: number; pisti: number; drawGuess: number; teamQuiz: number; teamLudo: number; wordChain: number
}
const mapTeamGameTariffs = (value: TeamGameTariffResponse): PrivateTeamGameTariffs => ({
  batak: value.batak, pisti: value.pisti, 'draw-guess': value.drawGuess,
  'team-quiz': value.teamQuiz, 'team-ludo': value.teamLudo, 'word-chain': value.wordChain,
})
export const getPrivateTeamGameTariffs = async () =>
  mapTeamGameTariffs(await request<TeamGameTariffResponse>('/api/admin/games/tariffs', { cache: 'no-store' }))
export const setPrivateTeamGameTariffs = async (tariffs: PrivateTeamGameTariffs) =>
  mapTeamGameTariffs(await request<TeamGameTariffResponse>('/api/admin/games/tariffs', {
    method: 'PUT',
    body: JSON.stringify({ batak: tariffs.batak, pisti: tariffs.pisti, drawGuess: tariffs['draw-guess'],
      teamQuiz: tariffs['team-quiz'], teamLudo: tariffs['team-ludo'], wordChain: tariffs['word-chain'] }),
  }))
export const getOkey101Settings = () => request<Okey101Ruleset>('/api/games/okey101/settings', { cache: 'no-store' })
export const setOkey101Settings = (settings: Okey101Ruleset) =>
  request<Okey101Ruleset>('/api/admin/games/okey101/settings', { method: 'PUT', body: JSON.stringify(settings) })
export const getMemoryMatchSettings = () =>
  request<MemoryMatchSettings>('/api/games/memory-match/settings', { cache: 'no-store' })
export const setMemoryMatchSettings = (settings: MemoryMatchSettings) =>
  request<MemoryMatchSettings>('/api/admin/games/memory-match/settings', { method: 'PUT', body: JSON.stringify(settings) })
export const getOkey101Flags = () => request<Okey101Flag[]>('/api/okey101/flags', { cache: 'no-store' })
export const getOkey101PairQueueStats = () => request<Okey101PairQueueStats>('/api/okey101/pair-queue', { cache: 'no-store' })
export const postOkey101Flag = (roomId: string, expectedPrice: number, game = 'okey101') =>
  request<Okey101Flag>('/api/okey101/flags', { method: 'POST', body: JSON.stringify({ roomId, expectedPrice, game }) })
export const cancelOkey101Flag = (flagId: string) =>
  request<void>(`/api/okey101/flags/${encodeURIComponent(flagId)}`, { method: 'DELETE' })
export const joinOkey101Flag = (flagId: string) =>
  request<{ flagId: string; roomId: string; roomName: string; joinCode: string }>(`/api/okey101/flags/${encodeURIComponent(flagId)}/join`, { method: 'POST' })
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
export const reportMember = async (targetAccountId: string, roomId: string, reason: string) => {
  const result = await request<{ detail: string }>('/api/moderation/reports', {
    method: 'POST',
    body: JSON.stringify({ targetAccountId, roomId, reason }),
  })
  window.dispatchEvent(new Event('togetherly:member-report-changed'))
  return result
}
export const getMyReportedAccounts = () =>
  request<{ accountId: string; displayName: string }[]>('/api/moderation/reports/mine')
export const withdrawMemberReport = async (targetAccountId: string) => {
  await request<void>(`/api/moderation/reports/mine/${encodeURIComponent(targetAccountId)}`, { method: 'DELETE' })
  window.dispatchEvent(new Event('togetherly:member-report-changed'))
}
export const withdrawOwnerRoomReport = async (roomId: string, targetAccountId: string) => {
  await request<void>(
    `/api/moderation/reports/rooms/${encodeURIComponent(roomId)}/members/${encodeURIComponent(targetAccountId)}`,
    { method: 'DELETE' },
  )
  window.dispatchEvent(new Event('togetherly:member-report-changed'))
}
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

export const getUsernameChanges = () =>
  request<UsernameChange[]>('/api/moderation/username-changes', { cache: 'no-store' })
export const approveUsernameChange = (accountId: string, changeId: string) =>
  request<void>(`/api/moderation/username-changes/${encodeURIComponent(accountId)}/${encodeURIComponent(changeId)}/approve`, { method: 'PUT' })
export const markUsernameChangeInappropriate = (accountId: string, changeId: string) =>
  request<void>(`/api/moderation/username-changes/${encodeURIComponent(accountId)}/${encodeURIComponent(changeId)}/inappropriate`, { method: 'PUT' })

export const registerAccount = (
  password: string, displayName: string, confirmPassword: string, isAdultConfirmed: boolean, referralCode?: string,
) =>
  request<AuthResponse>('/api/auth/register', {
    method: 'POST', body: JSON.stringify({ password, displayName, confirmPassword, isAdultConfirmed, referralCode }),
  })

export const changeUsername = (displayName: string) =>
  request<Account>('/api/auth/username', { method: 'PUT', body: JSON.stringify({ displayName }) })
export const changeAvatar = (avatarId: string) =>
  request<Account>('/api/auth/avatar', { method: 'PUT', body: JSON.stringify({ avatarId }) })
export const getOwnedAvatars = () => request<AvatarOwnership>('/api/auth/avatars/owned')
export const purchaseAvatar = (avatarId: string, expectedPrice: number) =>
  request<AvatarOwnership>(`/api/auth/avatars/${encodeURIComponent(avatarId)}/purchase?expectedPrice=${expectedPrice}`, { method: 'POST' })
export const changeAbout = (about: string) =>
  request<Account>('/api/auth/about', { method: 'PUT', body: JSON.stringify({ about }) })

export const loginAccount = (identifier: string, password: string) =>
  request<AuthResponse>('/api/auth/login', { method: 'POST', body: JSON.stringify({ email: identifier, password }) })

export const getGoogleAuthConfig = () =>
  request<{ clientId: string }>('/api/auth/google/config', { cache: 'no-store' })

export const loginAccountWithGoogle = (credential: string) =>
  request<AuthResponse>('/api/auth/google/login', {
    method: 'POST',
    body: JSON.stringify({ credential }),
  })

export const linkAccountWithGoogle = (credential: string) =>
  request<void>('/api/auth/google/link', {
    method: 'POST',
    body: JSON.stringify({ credential }),
  })

export const registerAccountWithGoogle = (
  credential: string,
  displayName: string,
  isAdultConfirmed: boolean,
  referralCode?: string,
) =>
  request<AuthResponse>('/api/auth/google/register', {
    method: 'POST',
    body: JSON.stringify({ credential, displayName, isAdultConfirmed, referralCode }),
  })

export const recoverAccount = (code: string, password: string) =>
  request<{ email: string; displayName: string }>('/api/auth/recover', { method: 'POST', body: JSON.stringify({ code, password }) })

export type YouTubeSearchResult = {
  videoId: string
  title: string
  channelTitle: string
  thumbnailUrl: string | null
}

export async function searchYouTube(query: string): Promise<YouTubeSearchResult[]> {
  const response = await fetch(`${API_BASE}/api/youtube/search?q=${encodeURIComponent(query)}`, {
    headers: { 'X-Device-Id': getDeviceId() },
  })
  const body: unknown = await response.json()
  if (!response.ok) {
    const detail =
      typeof body === 'object' && body !== null && 'detail' in body && typeof body.detail === 'string'
        ? body.detail
        : response.status === 429
          ? 'Çok sık arama yaptın. Biraz bekleyip tekrar dene.'
          : 'YouTube araması başarısız oldu.'
    if (typeof body === 'object' && body !== null && 'code' in body && body.code === 'access_blocked')
      window.dispatchEvent(new CustomEvent('togetherly:access-blocked', { detail }))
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
