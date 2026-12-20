import type { GameId } from './games'

export type Member = {
  connectionId: string
  displayName: string
  mic: boolean
  cam: boolean
  isHost: boolean
  accountId?: string | null
  canInvite?: boolean
  canKick?: boolean
  canUseCamera?: boolean
  canUseMicrophone?: boolean
  isRoomOwner?: boolean
  isGuest?: boolean
  friendCode?: string | null
  avatarId?: string | null
  about?: string | null
  expiresAt?: number | null
  seatCooldownUntil?: number | null
  extensionsUsedToday?: number
  seatIndex?: number | null
  seatBlocked?: boolean
  inTabooVoice?: boolean
  isMuted?: boolean
  isHiddenFromListeners?: boolean
}

export type QueueItem = {
  id: string
  url: string
  title: string
  author?: string | null
  thumbnailUrl?: string | null
  provider: string
  position: number
  addedBy: string
  addedByAccountId?: string | null
  played: boolean
}

/** `source: 'local'` marks optimistic updates made by this tab so the player does not re-apply them. */
export type Playback = { itemId: string | null; playing: boolean; position: number; updatedAt: number; source?: 'local' }

export type ChatMessage = {
  id: string; connectionId: string; displayName: string; text: string; sentAt: number; system: boolean; avatarId?: string | null
  replyToMessageId?: string | null; replyToDisplayName?: string | null; replyToText?: string | null
}
export type ScreenShare = { connectionId: string; shareId: string }
export type RoomListener = { id: string; displayName: string; avatarId: string }

export type BackgammonMove = { from: number; to: number; die: number }
export type BackgammonState = {
  players: string[]
  board: number[]
  bar: number[]
  off: number[]
  turn: number
  dice: number[]
  lastRoll: number[]
  winner: number | null
  mars: boolean
  message: string
  legalMoves: BackgammonMove[]
}

export type MemoryMatchState = {
  players: string[]
  cards: { value: number | null; matched: boolean }[]
  scores: number[]
  turn: number
  waiting: boolean
  finished: boolean
  winner: number | null
}

export type Okey101Color = 0 | 1 | 2 | 3
export type Okey101Tile = { id: number; color: Okey101Color; number: number; isJoker: boolean; isFalseJoker: boolean }
export type Okey101Placement = { tile: Okey101Tile; color: Okey101Color; number: number }
export type Okey101RoundState = {
  indicator: Okey101Tile
  players: { accountId: string; tileCount: number; opened: boolean }[]
  myTiles: Okey101Tile[]
  melds: { owner: string; isPair: boolean; tiles: Okey101Placement[] }[]
  lastDiscard: Okey101Tile | null
  stockCount: number
  turn: string
  mustDraw: boolean
  finished: boolean
  winner: string | null
  stockExhausted: boolean
  playerScores: number[] | null
  teamScores: number[] | null
}
export type Okey101State = {
  roundNumber: number
  completedRounds: number
  finished: boolean
  playerScores: number[]
  teamScores: number[]
  round: Okey101RoundState
}
export type Okey101PairQueue = {
  roomId: string
  playerIds: string[]
  consentedPlayerIds: string[]
  createdAt: number
  expiresAt: number
}
export type Okey101TablePeer = { accountId: string; connectionId: string }

export type TabooPlayer = { connectionId: string; displayName: string; avatarId: string | null; team: number }
export type TabooState = {
  players: TabooPlayer[]
  scores: number[]
  currentTeam: number
  currentClueGiver: string | null
  currentClueGiverName: string | null
  word: string | null
  forbiddenWords: string[]
  isClueGiver: boolean
  canBuzz: boolean
  turnEndsAt: number
  finished: boolean
  turnNumber: number
  result: string | null
  transitionEndsAt: number | null
  pausedAt: number | null
  waitingForPlayers: boolean
  manuallyPaused: boolean
}

export type RoomSnapshot = {
  roomId: string
  name: string
  joinCode: string
  you: string
  members: Member[]
  additionalListeners: RoomListener[]
  queue: QueueItem[]
  currentItem: QueueItem | null
  playback: Playback
  chat: ChatMessage[]
  serverTime: number
  isPublic: boolean
  canUseYouTube: boolean
  category: string | null
  ownerAccountId: string | null
  canInvite: boolean
  canKick: boolean
  isOneToOne: boolean
  isPairVisible: boolean
  screenShare: ScreenShare | null
  microphoneSeats: number
  seatsRequired: boolean
  listenerOnly: boolean
  cinemaSeats: Record<string, number>
  cinemaSeatCount: number
  cinemaMode: boolean
  canManageCinema: boolean
  microphoneLocked: boolean
  cameraLocked: boolean
  themeId?: string | null
  activeGame: GameId | null
  backgammon: BackgammonState | null
  memoryMatch: MemoryMatchState | null
  okey101: Okey101State | null
  okey101Table: Okey101State | null
  okey101TablePeerConnectionIds: string[]
  okey101TablePeers?: Okey101TablePeer[]
  okey101PairQueue: Okey101PairQueue | null
  taboo: TabooState | null
  tabooSelections: TabooPlayer[]
  tabooBlockedAccounts: string[]
  isLocked: boolean
  voiceEntryError?: string | null
  adminBackgroundEnabled?: boolean
}

export type Countdown = { startsAt: number; by: string }

export type GamePlayerUpdate = {
  x: number
  y: number
  velocityX: number
  velocityY: number
  grounded: boolean
  ready: boolean
  gateUnlocked: boolean
  won: boolean
}

export type GamePlayerState = GamePlayerUpdate & { connectionId: string; updatedAt: number }
