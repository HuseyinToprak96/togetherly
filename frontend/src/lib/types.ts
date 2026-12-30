import type { GameId, PrivateTeamGameId } from './games'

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
  isAdminMonitor?: boolean
  communityRestrictedUntil?: number | null
  isRoomReportedByOwner?: boolean
  isAdministrator?: boolean
  lastGift?: RoomGiftEffect | null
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
  accountId?: string | null
  replyToMessageId?: string | null; replyToDisplayName?: string | null; replyToText?: string | null; isDeleted?: boolean
  reactions?: Record<string, string> | null
}
export type ScreenShare = { connectionId: string; shareId: string }
export type RoomLikeEffect = {
  id: string
  targetConnectionId: string
  likeCount: number
  likerConnectionId: string
  likerAccountId: string | null
  isLiked: boolean
  revision: number
}
export type RoomGiftEffect = {
  id: string
  targetConnectionId: string
  giftId: string
  revision: number
}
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
  roundEndsAt?: number | null
  turnEndsAt?: number | null
}
export type GroupTwoPlayerMode = 'pair' | 'league' | 'elimination'
export type TournamentPlayer = { accountId: string; displayName: string; avatarId: string | null }
export type TournamentMatch = {
  id: string | null
  first: TournamentPlayer
  second: TournamentPlayer | null
  wins: number[]
  winner: string | null
  finished: boolean
}
export type TournamentView = {
  game: 'backgammon' | 'memory-match'
  mode: 'league' | 'elimination'
  players: TournamentPlayer[]
  rounds: { number: number; phase: string; matches: TournamentMatch[] }[]
  preparedMatches?: TournamentMatch[] | null
  points: Record<string, number>
  forfeited: string[]
  started: boolean
  finished: boolean
  champion: string | null
  nextRoundAt: number | null
  watchingMatch: string | null
  backgammon: BackgammonState | null
  memoryMatch: MemoryMatchState | null
}
export type RoomPairGamePlayer = { accountId: string; displayName: string; avatarId: string | null }
export type RoomPairGameQueue = {
  roomId: string
  game: 'backgammon' | 'memory-match'
  player: RoomPairGamePlayer
  createdAt: number
  expiresAt: number
  roomMembers: RoomPairGamePlayer[]
}
export type RoomPairGameRoom = { roomId: string; members: RoomPairGamePlayer[] }
export type RoomPairGameView = {
  game: 'backgammon' | 'memory-match'
  id: string
  players: RoomPairGamePlayer[]
  rooms: RoomPairGameRoom[]
  readyPlayerIds: string[]
  countdown: number | null
  rematchAvailableAt: number
  started: boolean
  roundNumber: number
  roundWins: number[]
  matchFinished: boolean
}
export type ActivePairGame = {
  id: string
  game: 'backgammon' | 'memory-match'
  players: { displayName: string; avatarId: string | null }[]
  roundWins: number[]
  started: boolean
  countdown: number | null
  matchFinished: boolean
}

export type Okey101Color = 0 | 1 | 2 | 3
export type Okey101Tile = { id: number; color: Okey101Color; number: number; isJoker: boolean; isFalseJoker: boolean }
export type Okey101Placement = { tile: Okey101Tile; color: Okey101Color; number: number }
export type Okey101Discard = { owner: string; tile: Okey101Tile }
export type Okey101RoundState = {
  indicator: Okey101Tile
  players: { accountId: string; tileCount: number; opened: boolean }[]
  myTiles: Okey101Tile[]
  melds: { owner: string; isPair: boolean; tiles: Okey101Placement[] }[]
  lastDiscard: Okey101Tile | null
  discardHistory: Okey101Discard[]
  stockCount: number
  turn: string
  mustDraw: boolean
  finished: boolean
  winner: string | null
  stockExhausted: boolean
  playerScores: number[] | null
  teamScores: number[] | null
  openingPoints: number
  openingPairs: number
}
export type Okey101State = {
  roundNumber: number
  completedRounds: number
  finished: boolean
  playerScores: number[]
  teamScores: number[]
  round: Okey101RoundState
  teamWins?: number[] | null
  bestOfThree?: boolean
}
export type Okey101PairQueue = {
  roomId: string
  playerIds: string[]
  consentedPlayerIds: string[]
  createdAt: number
  expiresAt: number
}
export type TeamGamePairQueue = Okey101PairQueue & { game: PrivateTeamGameId }
export type TeamGamePairTableRoom = { roomId: string; members: RoomPairGamePlayer[] }
export type TeamGamePairTable = {
  game: PrivateTeamGameId
  id: string
  players: RoomPairGamePlayer[]
  rooms: TeamGamePairTableRoom[]
  readyPlayerIds: string[]
  countdown: number | null
  rematchAvailableAt: number
  started: boolean
  roundNumber: number
  roundWins: number[]
  matchFinished: boolean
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

export type TeamGameState =
  | { game: 'batak'; state: {
      round: number; phase: 'auction' | 'trump' | 'playing' | 'roundFinished' | 'finished'
      players: { accountId: string; cardCount: number; tricks: number }[]; turn: string
      teamScores: [number, number]; teamTricks: [number, number]; highestBid: number | null; bidder: string | null
      trump: 'clubs' | 'diamonds' | 'hearts' | 'spades' | null
      trick: { player: string; card: { id: string; suit: 'clubs' | 'diamonds' | 'hearts' | 'spades'; rank: number } }[]
      hand: { id: string; suit: 'clubs' | 'diamonds' | 'hearts' | 'spades'; rank: number }[]; legalCardIds: string[]
    } }
  | { game: 'pisti'; state: {
      round: number; phase: 'playing' | 'finished'; players: { accountId: string; cardCount: number }[]; turn: string
      teamScores: [number, number]; captured: [number, number]; stockCount: number
      playerScores?: number[]; playerCaptured?: number[]
      pile: ({ id: string; suit: 'clubs' | 'diamonds' | 'hearts' | 'spades'; rank: number } | null)[]
      hand: { id: string; suit: 'clubs' | 'diamonds' | 'hearts' | 'spades'; rank: number }[]
      lastCapture: { team: number; points: number; pisti: boolean } | null
    } }
  | { game: 'draw-guess'; state: {
      round: number; phase: 'drawing' | 'guessing' | 'finished'; players: { accountId: string; score: number }[]
      currentArtist: string; currentTeam: number; teamScores: [number, number]; prompt: string | null
      strokes: { points: { x: number; y: number }[]; color: string; width: number }[]
      guessedBy: string[]; remainingSeconds: number
    } }
  | { game: 'team-quiz'; state: {
      round: number; phase: 'answering' | 'revealed' | 'finished'
      players: { accountId: string; score: number; answered: boolean }[]; turn: string; teamScores: [number, number]
      category: string; question: string; options: string[]
      answeredOption: number | null; correctOption: number | null; remainingSeconds: number
    } }
  | { game: 'team-ludo'; state: {
      players: { accountId: string; color: 'coral' | 'blue' | 'green' | 'gold'; tokensHome: number; tokensFinished: number; tokens: number[] }[]
      turn: string; teamScores: [number, number]; die: number | null
      phase: 'rolling' | 'moving' | 'finished'; legalTokens: number[]; lastMove: string | null
    } }
  | { game: 'word-chain'; state: {
      players: { accountId: string; score: number; wordsPlayed: number }[]; turn: string; teamScores: [number, number]
      currentWord: string; requiredLetter: string; remainingSeconds: number
      recentWords: { word: string; accountId: string; valid: boolean }[]; phase: 'playing' | 'finished'
    } }

export type RoomPoll = { id: string; question: string; options: string[]; counts: number[]; endsAt: number; revision: number }
export type RoomPollPersonal = { poll: RoomPoll | null; myVote: number | null }
export type TruthOrDareBottleView = { targetConnectionId: string; spinId: number }
export type MeetingPointView = {
  owners: Record<string, string>
  offers: Record<string, { table: number; accountId: string; expiresAt: number; operationId?: string }>
  coffees: { accountId: string; coffeeId: string; expiresAt: number }[]
  serverTime: number
}

export type GoldWheelColor = 'red' | 'orange' | 'yellow' | 'green' | 'blue' | 'purple' | 'pink' | 'cyan'
export type GoldWheelRecentResult = { color: GoldWheelColor; multiplier: number | null }
export type GoldWheelSettings = {
  bettingSeconds: number
  revealSeconds: number
  resultSeconds: number
  maximumBet: number
  maximumColors: number
}
export type GoldWheelState = {
  roundId: string
  startedAt: number
  phase: 'betting' | 'revealing' | 'spinning' | 'result' | 'finished'
  serverTime: number
  rotation: number
  baseRotation: number
  targetRotation: number | null
  multipliers: Partial<Record<GoldWheelColor, 3 | 5 | 6 | 7 | 8 | 9 | 10 | 15>>
  bets: Partial<Record<GoldWheelColor, number>>
  recentResults: GoldWheelColor[]
  recentResultDetails?: GoldWheelRecentResult[]
  leaderboard: { accountId: string; name: string; winnings: number }[]
  participants: { accountId: string; name: string; amount: number }[]
  winners: { accountId: string; name: string; amount: number }[]
  settings: GoldWheelSettings
}

export type RoomSnapshot = {
  roomId: string
  isAdminControlRoom: boolean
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
  cardKind?: 0 | 1 | null
  cardRoomExpiresAt?: number | null
  pairRoomExpiresAt?: number | null
  dailyOwnerReturnUntil?: number | null
  pairGameTable?: RoomPairGameView | null
  pairGameQueue?: RoomPairGameQueue | null
  pairGameTablePeerConnectionIds?: string[]
  pairGameTablePeers?: Okey101TablePeer[]
  pairGameWaitingPlayers?: Record<string, number>
  groupTwoPlayerMode: GroupTwoPlayerMode | null
  tournament: TournamentView | null
  meetingPoint?: MeetingPointView | null
  goldWheel?: GoldWheelState | null
  truthOrDareBottle?: TruthOrDareBottleView | null
  truthOrDareGameOpen?: boolean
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
  karaokeMode: boolean
  karaokeSingerConnectionId: string | null
  canManageCinema: boolean
  microphoneLocked: boolean
  cameraLocked: boolean
  themeId?: string | null
  activeGame: GameId | null
  pistiStartAt?: number | null
  testGameIds?: GameId[]
  publicGameParticipantAccountIds: string[]
  memberLikeCounts: Record<string, number>
  likedMemberConnectionIds: string[]
  backgammon: BackgammonState | null
  memoryMatch: MemoryMatchState | null
  okey101: Okey101State | null
  okey101Table: Okey101State | null
  okey101TablePeerConnectionIds: string[]
  okey101TablePeers?: Okey101TablePeer[]
  okey101PairQueue: Okey101PairQueue | null
  taboo: TabooState | null
  teamGame: TeamGameState | null
  colorTurn?: ColorTurnView | null
  teamGamePairQueue: TeamGamePairQueue | null
  teamGamePairTable: TeamGamePairTable | null
  teamGameTablePeerConnectionIds: string[]
  teamGameTablePeers?: Okey101TablePeer[]
  tabooSelections: TabooPlayer[]
  tabooBlockedAccounts: string[]
  isLocked: boolean
  voiceEntryError?: string | null
  adminBackgroundEnabled?: boolean
}

export type ColorTurnColor = 'red' | 'yellow' | 'green' | 'blue'
export type ColorTurnCard = {
  id: number
  color: ColorTurnColor | null
  kind: 'number' | 'skip' | 'reverse' | 'draw-two' | 'wild' | 'wild-four'
  number?: number | null
}
export type ColorTurnView = {
  id: string
  version: number
  phase: 'lobby' | 'opening-color' | 'turn' | 'drawn' | 'draw-two' | 'challenge' | 'round-over' | 'match-over' | 'abandoned'
  round: number
  capacity: number
  players: { accountId: string; name: string; cardCount: number; score: number; reconnectUntil?: number | null }[]
  turnAccountId?: string | null
  deadline?: number | null
  direction: number
  stockCount: number
  topCard?: ColorTurnCard | null
  color?: ColorTurnColor | null
  hand: ColorTurnCard[]
  playableCardIds: number[]
  uncalledAccountId?: string | null
  winnerAccountId?: string | null
  roundPoints: number
  pendingDrawTwo: number
  message: string
  drawEffect?: { version: number; accountId: string; count: number; startedAt: number; endsAt: number } | null
  drawTwoCards?: ColorTurnCard[]
}
export type ColorTurnMove = Pick<ColorTurnView, 'id' | 'version'> & {
  action: 'join' | 'leave' | 'start' | 'reset' | 'play' | 'draw' | 'pass' | 'call' | 'catch' | 'color' | 'accept' | 'challenge' | 'accept-draw'
  cardId?: number
  color?: ColorTurnColor
  callLastCard?: boolean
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
