import { TransientError } from './TransientError'
import { displayErrorMessage } from '../lib/errorPresentation'
import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent, type RefCallback } from 'react'
import { AUTH_TOKEN_KEY, SocialActionCancelled, errorMessage, getFriends, getGifts, getModerationAccess, getOkey101Flags, getOperationTariffs, getPairRoomDurations, getPublicRooms, getRoomBlockedAccounts, getRoomPollSettings, getRoomRights, getRoomThemePrice, getWallet, giftRoomCard, inviteFriendToRoom, renameRoom as renameRoomRequest, reportMember, requestAdminRoomJoin, selectRoomTheme, sendFriendRequest, setAdminInvisibleMode, setAdminPublicRoomSeats, setPairVisibility, setRoomCameraPermission, setRoomPermissions, unblockRoomAccount, withdrawMemberReport, withdrawOwnerRoomReport, type Friend, type GiftTariff, type ModerationAccess, type OperationTariffs, type PairRoomDurationSettings, type RoomBlockedAccount, type RoomPollSettings, type RoomRights } from '../lib/api'
import { canAccessAdminSection } from '../lib/adminPermissions'
import { recordUiActivity } from '../lib/activityAudit'
import { useCall } from '../lib/useCall'
import { useRoom } from '../lib/useRoom'
import { useReportedAccounts } from '../lib/useReportedAccounts'
import { useLocalVoiceMutes } from '../lib/useLocalVoiceMutes'
import { useGoldCreditEffect } from '../lib/useGoldCreditEffect'
import { GAMES, PRIVATE_TEAM_GAME_IDS, type GameId, type PrivateTeamGameId } from '../lib/games'
import { GameIcon } from './GameIcon'
import { GameFullscreenButton } from './GameFullscreenButton'
import { CallPanel, RoomPeopleGrid } from './CallPanel'
import { ReportDialog } from './ReportDialog'
import { Icon as MemberActionIcon } from './Icons'
import { Backgammon } from './Backgammon'
import { CoopGame } from './CoopGame'
import { MemoryMatch } from './MemoryMatch'
import { ColorTurnScreen, ColorTurnTable } from './ColorTurnTable'
import { GroupTournament } from './GroupTournament'
import { PairGameLobby } from './PairGameLobby'
import { Okey101Game } from './Okey101Game'
import { BatakTable } from './BatakTable'
import { TeamPistiTable } from './TeamPistiTable'
import { DrawGuessTable } from './DrawGuessTable'
import { TeamQuizTable } from './TeamQuizTable'
import { TeamLudoTable } from './TeamLudoTable'
import { WordChainTable } from './WordChainTable'
import { PrivateTeamGameLobby } from './PrivateTeamGameLobby'
import './PrivateTeamGameRoom.css'
import { CountdownOverlay } from './CountdownOverlay'
import { OwnerReturnCountdown } from './OwnerReturnCountdown'
import { Player } from './Player'
import { Queue } from './Queue'
import { RoomThemePicker } from './RoomThemePicker'
import { roomThemeStyle, useRoomThemes } from '../lib/roomThemes'
import { RoomSeats } from './RoomSeats'
import { GoldWheel } from './GoldWheel'
import { GoldWheelSettingsForm } from './GoldWheelSettingsForm'
import { CinemaSeats } from './CinemaSeats'
import { RoomLockIcon } from './RoomLockIcon'
import { ScreenShareControl, ScreenSharePanel } from './ScreenShare'
import { useScreenShare } from '../lib/useScreenShare'
import { RoomChat, type RoomChatHandle } from './RoomChat'
import { RoomPollForm } from './RoomPoll'
import { TabooGame } from './TabooGame'
import { useSocialFeatures } from '../lib/socialFeatures'
import { YouTubeSearch } from './YouTubeSearch'
import { hasActiveCinemaSeat, isVoiceMember, roomPresenceCounts } from '../lib/roomMembers'
import { mergeTablePeers, mutedTableConnections } from '../lib/okey101Audio'
import { mutedVoiceConnections } from '../lib/roomVoiceMute'
import type { Okey101TablePeer } from '../lib/types'
import type { MinimizedRoomMicrophone, MinimizedRoomPlayback, MinimizedRoomSummary } from './MinimizedRoomBar'
import { PlaylistLibrary } from './PlaylistLibrary'
import { AdminControlRoom } from './AdminControlRoom'
import { type Season } from '../lib/season'
import { TruthOrDareGame } from './TruthOrDareGame'
import { observeRoomTitleOverflow } from '../lib/roomTitleOverflow'
import { formatDailyGameTime } from '../lib/dailyGameTime'
import { minimizedPlaybackNavigation } from '../lib/minimizedPlaybackNavigation'
import { canToggleMinimizedMicrophone } from '../lib/minimizedMicrophone'
import { canStartPublicRoomSwipe, publicRoomSwipeDirection, nextPublicRoom } from '../lib/publicRoomSwipe'
import { BI_KAHVE_ROOM_ID, GOLD_PARTY_ROOM_ID, publicRoomTheme } from '../lib/publicRoomThemes'

type Props = {
  code: string
  name: string
  backgrounded?: boolean
  returnToAdmin?: boolean
  returnToAdminRoom?: boolean
  onLeave: () => void
  onEnterRoom: (joinCode: string, returnToAdminRoomCode?: string, isAdminControlRoom?: boolean) => Promise<boolean>
  onSwipePublicRoom: (joinCode: string) => Promise<boolean>
  onSessionReplaced: () => void
  onMinimize: (summary: MinimizedRoomSummary) => void
  onRoomSummaryChange: (summary: MinimizedRoomSummary) => void
  onUnreadChatCountChange: (count: number) => void
  onRegisterCallLeave: (handler: (() => Promise<void>) | null, closesRoom?: boolean) => void
  notificationHostRef: RefCallback<HTMLDivElement>
}

const MEETING_POINT_ROOM_ID = 'c0000000-0000-0000-0000-000000000007'
const MeetingPointRoom = lazy(() => import('./MeetingPointRoom').then((module) => ({ default: module.MeetingPointRoom })))
const AdminPanel = lazy(() => import('./AdminPanel').then((module) => ({ default: module.AdminPanel })))
const meetingPointTableForSeat = (seat: number | null | undefined) =>
  seat == null || seat < 0 || seat > 9 ? -1 : seat < 2 ? 0 : seat < 4 ? 1 : seat < 6 ? 2 : 3

export function Room({ code, name, backgrounded = false, returnToAdmin = false, returnToAdminRoom = false, onLeave, onEnterRoom, onSwipePublicRoom, onSessionReplaced, onMinimize, onRoomSummaryChange, onUnreadChatCountChange, onRegisterCallLeave, notificationHostRef }: Props) {
  const { features: socialFeatures, error: socialFeaturesError, refresh: refreshSocialFeatures } = useSocialFeatures()
  const { catalog: roomThemes, error: roomThemesError, refresh: refreshRoomThemes } = useRoomThemes()
  const room = useRoom(code, name)
  const { leave: leaveFromRoom } = room
  const { room: state, status } = room
  const goldCreditEffect = useGoldCreditEffect(state?.members.find((member) => member.connectionId === state.you)?.accountId, room.walletBalance)
  const isMeetingPoint = state?.roomId.toLowerCase() === MEETING_POINT_ROOM_ID
  const roomTitleViewport = useRef<HTMLSpanElement>(null)
  const roomTitleText = useRef<HTMLSpanElement>(null)
  const swipeStart = useRef<{ x: number; y: number } | null>(null)
  const swipeBusy = useRef(false)
  const swipeContext = useRef<{ enabled: boolean; roomId: string | null }>({ enabled: false, roomId: null })
  useEffect(() => () => { swipeContext.current.enabled = false }, [])
  const [roomTitleOverflow, setRoomTitleOverflow] = useState(0)
  useLayoutEffect(() => {
    if (!roomTitleViewport.current || !roomTitleText.current) return
    return observeRoomTitleOverflow(roomTitleViewport.current, roomTitleText.current, setRoomTitleOverflow)
  }, [state?.name])
  const [pollSettings, setPollSettings] = useState<RoomPollSettings | null>(null)
  const [pollSettingsError, setPollSettingsError] = useState<string | null>(null)
  const [pollSettingsReload, setPollSettingsReload] = useState(0)
  useEffect(() => {
    let active = true
    let request = 0
    const refresh = () => {
      const current = ++request
      void getRoomPollSettings().then((settings) => {
        if (active && current === request) { setPollSettings(settings); setPollSettingsError(null) }
      }).catch((error: unknown) => {
        if (active && current === request) { setPollSettings(null); setPollSettingsError(error instanceof Error ? error.message : 'Anket ayarları alınamadı.') }
      })
    }
    refresh()
    window.addEventListener('togetherly:room-poll-settings-changed', refresh)
    return () => { active = false; window.removeEventListener('togetherly:room-poll-settings-changed', refresh) }
  }, [pollSettingsReload])
  const auditRoomId = state?.roomId
  useEffect(() => {
    if (auditRoomId && !backgrounded) recordUiActivity('room', 'screen', auditRoomId)
  }, [auditRoomId, backgrounded])
  const me = state?.members.find((member) => member.connectionId === state.you)
  const localVoiceMutes = useLocalVoiceMutes(me?.accountId)
  const gamesEnabled = socialFeatures?.['room-games'] !== false
  const youtubeEnabled = socialFeatures?.['room-youtube'] !== false
  const songModeEnabled = socialFeatures?.['room-song-mode'] !== false
  const cinemaModeEnabled = socialFeatures?.['room-cinema-mode'] !== false
  const karaokeModeEnabled = socialFeatures?.['room-karaoke-mode'] !== false
  const cameraEnabled = socialFeatures?.['room-camera'] !== false
  const canUseYouTube = Boolean(state?.canUseYouTube && youtubeEnabled)
  const isGroupRoom = Boolean(state?.isPublic && (state.ownerAccountId || state.cardKind === 0))
  const isGroupTwoPlayerRoom = isGroupRoom && !state?.isOneToOne
  const privateRoom = Boolean(state && (!state.isPublic || isGroupRoom))
  const canPlayTruthOrDare = privateRoom && !state?.isAdminControlRoom
  const privateGameRoomType = state?.isOneToOne ? 'pair' : state?.isPublic ? 'publicGroup' : 'privateGroup'
  const truthOrDareVisible = canPlayTruthOrDare &&
    room.privateGamesRoomVisibility?.['truth-or-dare']?.[privateGameRoomType] === true
  const pairGameLobbyActive = Boolean(state?.isOneToOne &&
    (state.activeGame === 'backgammon' || state.activeGame === 'memory-match') &&
    state.pairGameTable?.started !== true &&
    (state.pairGameTable != null || !state.backgammon && !state.memoryMatch))
  const [pairLobbyHidden, setPairLobbyHidden] = useState(false)
  const [previousPairLobbyGame, setPreviousPairLobbyGame] = useState(state?.activeGame)
  if (previousPairLobbyGame !== state?.activeGame || !pairGameLobbyActive && pairLobbyHidden) {
    setPreviousPairLobbyGame(state?.activeGame)
    setPairLobbyHidden(false)
  }
  const hasCinemaSeat = Boolean(canUseYouTube && (state?.cinemaMode || state?.karaokeMode) && state?.cinemaSeats[state.you] != null)
  const pairManager = Boolean(state?.isOneToOne && me?.canKick)
  const microphoneLockedForMe = Boolean(state?.microphoneLocked && !me?.isRoomOwner && !pairManager && !me?.canUseMicrophone)
  const allowCamera = Boolean(cameraEnabled && (!state?.cameraLocked || me?.isRoomOwner || pairManager) && ((privateRoom && me?.canUseCamera) || (state?.isPublic && !isGroupRoom && hasCinemaSeat)))
  const allowMicrophone = Boolean(state && !state.listenerOnly && !me?.isMuted && !me?.seatBlocked &&
    (!state.microphoneLocked || me?.isRoomOwner || pairManager || me?.canUseMicrophone) &&
    (state.isOneToOne || me?.accountId) &&
    (!state.isPublic || !state.seatsRequired ||
      me?.seatIndex != null || hasCinemaSeat || (state.activeGame === 'taboo' && me?.inTabooVoice)))
  const voicePosition = state?.isPublic && state.seatsRequired
    ? Boolean(me?.seatIndex != null || hasCinemaSeat || (state.activeGame === 'taboo' && me?.inTabooVoice))
    : undefined
  const tablePeerIds = state?.okey101TablePeerConnectionIds
  const teamGameTablePeerIds = state?.teamGameTablePeerConnectionIds
  const pairGameTablePeerIds = state?.pairGameTablePeerConnectionIds
  const tablePeers = state?.okey101TablePeers
  const roomMembers = state?.members
  const signalPeers = useMemo(() => isMeetingPoint ? [] :
    [...room.hiddenPeerConnectionIds, ...(tablePeerIds ?? []), ...(teamGameTablePeerIds ?? []), ...(pairGameTablePeerIds ?? [])],
  [isMeetingPoint, room.hiddenPeerConnectionIds, tablePeerIds, teamGameTablePeerIds, pairGameTablePeerIds])
  const audioOnlyPeers = useMemo(() => [...(tablePeerIds ?? []), ...(teamGameTablePeerIds ?? []), ...(pairGameTablePeerIds ?? [])]
    .filter((id) => !roomMembers?.some((member) => member.connectionId === id)), [tablePeerIds, teamGameTablePeerIds, pairGameTablePeerIds, roomMembers])
  const [mutedOpponents, setMutedOpponents] = useState<string[]>([])
  const [knownTablePeers, setKnownTablePeers] = useState<Okey101TablePeer[]>([])
  const pairTableActive = Boolean(state?.okey101Table)
  const [previousTable, setPreviousTable] = useState<{ active: boolean; peers: typeof tablePeers }>({ active: false, peers: undefined })
  if (previousTable.active !== pairTableActive || previousTable.peers !== tablePeers) {
    setPreviousTable({ active: pairTableActive, peers: tablePeers })
    if (!pairTableActive) {
      setMutedOpponents([])
      setKnownTablePeers([])
    } else if (tablePeers) {
      setKnownTablePeers((known) => mergeTablePeers(known, tablePeers))
    }
  }
  const [optimisticReportedAccountIds, setOptimisticReportedAccountIds] = useState<ReadonlySet<string>>(() => new Set())
  const { reportedAccountIds, error: reportedAccountsError, ready: reportedAccountsReady } = useReportedAccounts(Boolean(localStorage.getItem(AUTH_TOKEN_KEY)))
  useEffect(() => {
    if (!reportedAccountsReady) return
    setOptimisticReportedAccountIds((current) => {
      const next = new Set([...current].filter((id) => !reportedAccountIds.has(id)))
      return next.size === current.size ? current : next
    })
  }, [reportedAccountIds, reportedAccountsReady])
  const mutedIncomingPeerIds = useMemo(() => {
    const peers = [...(roomMembers ?? []), ...mergeTablePeers(knownTablePeers, tablePeers ?? [])]
    return [...new Set(mutedVoiceConnections(peers,
      new Set([...reportedAccountIds, ...optimisticReportedAccountIds]),
      localVoiceMutes.accountIds, state?.isPublic === true))]
  }, [roomMembers, reportedAccountIds, optimisticReportedAccountIds, localVoiceMutes.accountIds,
    state?.isPublic, knownTablePeers, tablePeers])
  const call = useCall({
    me: state?.you,
    members: isMeetingPoint
      ? (state?.members ?? []).filter((member) => member.connectionId === state?.you ||
        (meetingPointTableForSeat(member.seatIndex) >= 0 &&
          meetingPointTableForSeat(member.seatIndex) === meetingPointTableForSeat(me?.seatIndex)))
      : state?.members ?? [],
    signalPeerIds: signalPeers,
    audioOnlyPeerIds: audioOnlyPeers,
    mutedIncomingPeerIds,
    signal: room.signal,
    onSignal: room.onSignal,
    setMedia: room.setMedia,
    allowCamera,
    allowMicrophone,
    voicePosition,
    microphoneMuted: me?.isMuted === true,
    signalingReady: status === 'online',
    karaokeSinger: Boolean(state?.karaokeMode && state.karaokeSingerConnectionId === state.you),
  })
  const screen = useScreenShare({
    enabled: privateRoom && status === 'online' && !room.roomClosed && !room.roomRemoved && !room.roomExpired,
    me: state?.you,
    share: state?.screenShare,
    members: state?.members ?? [],
    getShare: room.getScreenShare,
    startShare: room.startScreenShare,
    stopShare: room.stopScreenShare,
    signal: room.screenSignal,
    onSignal: room.onScreenSignal,
  })
  const { stopAllMedia, stopCamera, stopMicrophone } = call
  const { setAvatar, updateWalletBalance, refreshGameVisibility } = room
  const [showYouTubeSearch, setShowYouTubeSearch] = useState(true)
  const [showPlaylistLibrary, setShowPlaylistLibrary] = useState(false)
  const [showPairOkey, setShowPairOkey] = useState(false)
  const [playlistAddOpen, setPlaylistAddOpen] = useState(false)
  const [showRoomSettings, setShowRoomSettings] = useState(false)
  const pairQueueActive = Boolean(state?.okey101PairQueue)
  const [previousPairActivity, setPreviousPairActivity] = useState({ table: false, queue: false })
  if (previousPairActivity.table !== pairTableActive || previousPairActivity.queue !== pairQueueActive) {
    setPreviousPairActivity({ table: pairTableActive, queue: pairQueueActive })
    if ((!previousPairActivity.table && pairTableActive) || (!previousPairActivity.queue && pairQueueActive))
      setShowPairOkey(true)
  }
  const [roomAdmin, setRoomAdmin] = useState<{ accountId: string; access: ModerationAccess } | null>(null)
  const [adminAccessError, setAdminAccessError] = useState<string | null>(null)
  const [adminAccessReload, setAdminAccessReload] = useState(0)
  const [publicSeatDraft, setPublicSeatDraft] = useState<number | null>(null)
  const [publicSeatBusy, setPublicSeatBusy] = useState(false)
  const [seatAddBusy, setSeatAddBusy] = useState(false)
  const [publicBanTarget, setPublicBanTarget] = useState<{ connectionId: string; name: string } | null>(null)
  const [publicBanDuration, setPublicBanDuration] = useState('1')
  const [publicBanDays, setPublicBanDays] = useState('')
  const [publicBanReason, setPublicBanReason] = useState('')
  const [publicBanError, setPublicBanError] = useState<string | null>(null)
  const [publicBanBusy, setPublicBanBusy] = useState(false)
  const publicBanDialogRef = useRef<HTMLDialogElement>(null)
  const [showGames, setShowGames] = useState(false)
  const [groupGameHidden, setGroupGameHidden] = useState(false)
  const [previousGroupOverlayGame, setPreviousGroupOverlayGame] = useState<string | null>(null)
  const [colorTurnHidden, setColorTurnHidden] = useState(false)
  const [showSeatPrompt, setShowSeatPrompt] = useState(false)
  const [previousSeatPromptKey, setPreviousSeatPromptKey] = useState<string | null>(null)
  const [seatPromptBusy, setSeatPromptBusy] = useState(false)
  const seatPromptRef = useRef<HTMLDialogElement>(null)
  const [previewTheme, setPreviewTheme] = useState<{ id: string | null } | null>(null)
  const [themeApplyBusy, setThemeApplyBusy] = useState(false)
  const [roomNameDraft, setRoomNameDraft] = useState(name)
  const currentRoomName = state?.name ?? name
  const [previousRoomName, setPreviousRoomName] = useState({ open: false, name: currentRoomName })
  if (previousRoomName.open !== showRoomSettings || previousRoomName.name !== currentRoomName) {
    setPreviousRoomName({ open: showRoomSettings, name: currentRoomName })
    if (showRoomSettings) setRoomNameDraft(currentRoomName)
  }
  const [roomNameBusy, setRoomNameBusy] = useState(false)
  const [blockedAccounts, setBlockedAccounts] = useState<RoomBlockedAccount[] | null>(null)
  const [blockedError, setBlockedError] = useState<string | null>(null)
  const [blockedBusy, setBlockedBusy] = useState(false)
  const [activityBusy, setActivityBusy] = useState(false)
  const [karaokeVolume, setKaraokeVolume] = useState(25)
  const iosBrowser = typeof navigator !== 'undefined' &&
    (/iPad|iPhone|iPod/.test(navigator.userAgent) ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1))
  const [adminCallBusy, setAdminCallBusy] = useState(false)
  const [adminVisibilityBusy, setAdminVisibilityBusy] = useState(false)
  const [microphoneLockBusy, setMicrophoneLockBusy] = useState(false)
  const [cameraLockBusy, setCameraLockBusy] = useState(false)
  const [roomLockBusy, setRoomLockBusy] = useState(false)
  const [pairVisibilityBusy, setPairVisibilityBusy] = useState(false)
  const [mutingMemberId, setMutingMemberId] = useState<string | null>(null)
  const settingsDialogRef = useRef<HTMLDialogElement>(null)
  const gamesDialogRef = useRef<HTMLDialogElement>(null)
  const [showInvitePanel, setShowInvitePanel] = useState(false)
  const [showAdminPanel, setShowAdminPanel] = useState(false)
  const [adminSeasonPreview, setAdminSeasonPreview] = useState<Season | null>(null)
  const [friends, setFriends] = useState<Friend[]>([])
  const [friendIds, setFriendIds] = useState<string[]>([])
  const [outgoingFriendIds, setOutgoingFriendIds] = useState<string[]>([])
  const [friendRequestBusy, setFriendRequestBusy] = useState<string | null>(null)
  const [friendsLoaded, setFriendsLoaded] = useState(() => !localStorage.getItem(AUTH_TOKEN_KEY))
  const [invitedFriendIds, setInvitedFriendIds] = useState<string[]>([])
  const [socialError, setSocialError] = useState<string | null>(null)
  const socialMessage = room.socialMessage
  const setSocialMessage = (message: { text: string } | null) => {
    if (message) room.setSocialNotice(message.text)
    else room.dismissSocialNotice()
  }
  const [socialBusy, setSocialBusy] = useState<string | null>(null)
  const [extendingMemberId, setExtendingMemberId] = useState<string | null>(null)
  const [sendingGiftTo, setSendingGiftTo] = useState<string | null>(null)
  const [sendingRoomCardTo, setSendingRoomCardTo] = useState<string | null>(null)
  const [reportTarget, setReportTarget] = useState<{ accountId: string; displayName: string } | null>(null)
  const [reportError, setReportError] = useState<string | null>(null)
  const [reportBusy, setReportBusy] = useState(false)
  const mutedTablePeerIds = mutedTableConnections(
    mergeTablePeers(knownTablePeers, tablePeers ?? []), mutedOpponents, (roomMembers ?? []).map((member) => member.connectionId),
    pairTableActive ? Object.keys(call.streams) : [], room.hiddenPeerConnectionIds,
  )
  const mutedPeerIds = reportedAccountsReady && (!state?.isPublic || localVoiceMutes.ready)
    ? [...new Set([...mutedTablePeerIds, ...mutedIncomingPeerIds])]
    : Object.keys(call.streams)
  const [extendBusy, setExtendBusy] = useState(false)
  const [operationTariffs, setOperationTariffs] = useState<OperationTariffs | null>(null)
  const [roomRights, setRoomRights] = useState<RoomRights | null>(null)
  const [flagStatus, setFlagStatus] = useState<{ roomId: string; game: string; active: boolean; postedBy: string | null } | null>(null)
  const [cinemaFlagBusy, setCinemaFlagBusy] = useState(false)
  const [gifts, setGifts] = useState<GiftTariff[] | null>(null)
  const [giftError, setGiftError] = useState<string | null>(null)
  const [giftRetry, setGiftRetry] = useState(0)
  const [walletError, setWalletError] = useState<string | null>(null)
  const [walletRetry, setWalletRetry] = useState(0)
  const [clockNow, setClockNow] = useState(() => Date.now())
  const [pairRoomDurations, setPairRoomDurations] = useState<PairRoomDurationSettings | null>(null)
  const [pairExpiryPromptDismissed, setPairExpiryPromptDismissed] = useState<number | null>(null)
  const [pairExpiryExtensionBusy, setPairExpiryExtensionBusy] = useState(false)
  const [pairExpiryExtensionError, setPairExpiryExtensionError] = useState<string | null>(null)
  const pairExpiryOperation = useRef<{ optionId: 'short' | 'long'; operationId: string } | null>(null)
  const shouldLoadRoomRights = Boolean(state && !state.isOneToOne && state.cardKind !== 0 &&
    (state.cardKind != null || state.isPublic))
  useEffect(() => {
    if (status !== 'online' || !state?.isOneToOne || state.pairRoomExpiresAt == null) return
    let active = true
    void getPairRoomDurations().then((settings) => {
      if (active) setPairRoomDurations(settings)
    }).catch((error: unknown) => {
      if (active) setPairExpiryExtensionError(error instanceof Error ? error.message : 'Uzatma seçenekleri alınamadı.')
    })
    return () => { active = false }
  }, [status, state?.isOneToOne, state?.pairRoomExpiresAt])
  useEffect(() => {
    if (status !== 'online' || !me?.accountId || !shouldLoadRoomRights) return
    let active = true
    const refresh = () => {
      void getRoomRights().then((rights) => { if (active) setRoomRights(rights) })
        .catch((error: unknown) => {
          if (active) {
            setRoomRights(null)
            setSocialError(error instanceof Error ? error.message : 'Oda hakları alınamadı.')
          }
        })
    }
    refresh()
    const timer = window.setInterval(refresh, 30000)
    return () => { active = false; window.clearInterval(timer) }
  }, [status, me?.accountId, me?.extensionsUsedToday, shouldLoadRoomRights])
  const [selectedMemberId, setSelectedMemberId] = useState<string | null>(null)
  const [showGuests, setShowGuests] = useState(false)
  const [roomElement, setRoomElement] = useState<HTMLElement | null>(null)
  const roomChatRef = useRef<RoomChatHandle>(null)
  const hasTimedMembers = state?.members.some((member) => member.expiresAt != null) ?? false
  const hasPairRoomTimer = Boolean(state?.isOneToOne && state.pairRoomExpiresAt != null)
  const flagGame = state && !state.isOneToOne
    ? state.isPublic && (state.ownerAccountId || state.cardKind === 0) && state.cinemaMode && !state.karaokeMode && state.canUseYouTube ? 'cinema'
      : !state.isPublic && state.ownerAccountId && (state.activeGame === 'okey101' || PRIVATE_TEAM_GAME_IDS.includes(state.activeGame as PrivateTeamGameId)) ? state.activeGame : null
    : null
  const okeyFlagActive = Boolean(flagGame && state?.roomId && state.activeGame &&
    flagStatus?.roomId === state.roomId && flagStatus.game === state.activeGame && flagStatus.active)

  useEffect(() => {
    const roomId = state?.roomId
    const game = flagGame
    if (!roomId || !game) return
    let active = true
    const refresh = () => {
      void getOkey101Flags()
        .then((flags) => {
          const flag = flags.find((item) => item.roomId === roomId && item.game === game)
          if (active) setFlagStatus({ roomId, game, active: Boolean(flag), postedBy: flag?.ownerAccountId ?? null })
        })
        .catch((error: unknown) => { if (active) setSocialError(error instanceof Error ? error.message : 'Bayraklar alınamadı.') })
    }
    refresh()
    const timer = window.setInterval(refresh, 10000)
    window.addEventListener('togetherly:okey101-flags-changed', refresh)
    return () => { active = false; window.clearInterval(timer); window.removeEventListener('togetherly:okey101-flags-changed', refresh) }
  }, [state?.roomId, flagGame])

  useEffect(() => {
    const accountId = me?.accountId
    if (!accountId) return
    let active = true
    void getModerationAccess().then((access) => {
      if (active) { setRoomAdmin({ accountId, access }); setAdminAccessError(null) }
    }).catch((error: unknown) => {
      if (active) {
        setRoomAdmin(null)
        setAdminAccessError(error instanceof Error ? error.message : 'Yönetici yetkileri alınamadı.')
      }
    })
    return () => { active = false }
  }, [me?.accountId, adminAccessReload])

  useLayoutEffect(() => {
    if (publicBanTarget) publicBanDialogRef.current?.showModal()
  }, [publicBanTarget])

  useEffect(() => {
    const leaveForCall = async () => {
      await leaveFromRoom()
      stopAllMedia()
    }
    onRegisterCallLeave(leaveForCall, Boolean(me?.isRoomOwner && isGroupRoom))
    return () => onRegisterCallLeave(null)
  }, [leaveFromRoom, onRegisterCallLeave, stopAllMedia, me?.isRoomOwner, isGroupRoom])

  useEffect(() => {
    let active = true
    const refresh = () => {
      void getOperationTariffs().then((tariffs) => { if (active) setOperationTariffs(tariffs) })
        .catch((e: unknown) => { if (active) { setOperationTariffs(null); setSocialError(e instanceof Error ? e.message : 'Ücretler alınamadı.') } })
    }
    refresh()
    window.addEventListener('togetherly:social-features-changed', refresh)
    return () => { active = false; window.removeEventListener('togetherly:social-features-changed', refresh) }
  }, [])

  useEffect(() => {
    let active = true
    let revision = 0
    const refresh = () => {
      if (!socialFeatures?.gold) return
      const request = ++revision
      setGiftError(null)
      setGifts(null)
      void getGifts().then((items) => { if (active && request === revision) setGifts(items) })
        .catch((e: unknown) => { if (active && request === revision) setGiftError(e instanceof Error ? e.message : 'Hediyeler alınamadı.') })
    }
    if (socialFeatures?.gold) refresh()
    window.addEventListener('togetherly:social-features-changed', refresh)
    return () => { active = false; window.removeEventListener('togetherly:social-features-changed', refresh) }
  }, [socialFeatures?.gold, giftRetry])

  useEffect(() => {
    onUnreadChatCountChange(room.unreadChatCount)
  }, [room.unreadChatCount, onUnreadChatCountChange])

  useEffect(() => () => onUnreadChatCountChange(0), [onUnreadChatCountChange])

  useLayoutEffect(() => {
    if (showRoomSettings) settingsDialogRef.current?.showModal()
  }, [showRoomSettings])

  useLayoutEffect(() => {
    if (showGames) gamesDialogRef.current?.showModal()
  }, [showGames])

  useLayoutEffect(() => {
    if (showSeatPrompt) seatPromptRef.current?.showModal()
  }, [showSeatPrompt])

  const seatPromptKey = state?.isPublic && !state.isOneToOne && state.activeGame &&
    !(isGroupTwoPlayerRoom && state.activeGame === 'backgammon') &&
    !(isGroupTwoPlayerRoom && (state.activeGame === 'backgammon' || state.activeGame === 'memory-match') && state.groupTwoPlayerMode !== 'pair') &&
    state.activeGame !== 'taboo' && state.activeGame !== 'element-parkour' && state.activeGame !== 'renk-sirasi' &&
    (!me?.accountId || !state.publicGameParticipantAccountIds.includes(me.accountId))
    ? JSON.stringify([state.activeGame, state.publicGameParticipantAccountIds, me?.accountId])
    : null
  const seatPromptCapacity = isGroupRoom && (state?.activeGame === 'backgammon' || state?.activeGame === 'memory-match') ? 2 : 4
  if (previousSeatPromptKey !== seatPromptKey) {
    setPreviousSeatPromptKey(seatPromptKey)
    setShowSeatPrompt(seatPromptKey !== null)
  }

  useEffect(() => {
    if (showGames && privateRoom) void refreshGameVisibility()
  }, [showGames, privateRoom, refreshGameVisibility])

  const [previousGamesEnabled, setPreviousGamesEnabled] = useState(gamesEnabled)
  if (previousGamesEnabled !== gamesEnabled) {
    setPreviousGamesEnabled(gamesEnabled)
    if (!gamesEnabled) setShowGames(false)
  }

  useEffect(() => {
    if (room.roomDeleted) onLeave()
  }, [room.roomDeleted, onLeave])

  useEffect(() => {
    if (!room.roomSessionReplaced) return
    stopAllMedia()
    onSessionReplaced()
  }, [room.roomSessionReplaced, onSessionReplaced, stopAllMedia])

  useEffect(() => {
    if (room.roomRemoved || room.roomClosed || room.roomExpired) stopAllMedia()
  }, [room.roomRemoved, room.roomClosed, room.roomExpired, stopAllMedia])

  useEffect(() => {
    if (status === 'reconnecting') stopCamera()
    else if (status === 'offline') stopAllMedia()
  }, [status, stopAllMedia, stopCamera])

  useEffect(() => {
    if (room.voiceExpiryVersion > 0) stopMicrophone()
  }, [room.voiceExpiryVersion, stopMicrophone])

  useEffect(() => {
    if (!hasTimedMembers && !hasPairRoomTimer) return
    const initialTimer = window.setTimeout(() => setClockNow(Date.now()), 0)
    const timer = window.setInterval(() => setClockNow(Date.now()), 1000)
    return () => { window.clearTimeout(initialTimer); window.clearInterval(timer) }
  }, [hasTimedMembers, hasPairRoomTimer])

  useEffect(() => {
    if (!socialFeatures?.gold || !state?.roomId || !localStorage.getItem(AUTH_TOKEN_KEY)) return
    let cancelled = false
    // Starting a new wallet request clears the previous request's error.
    // oxlint-disable-next-line react/set-state-in-effect
    setWalletError(null)
    getWallet()
      .then(({ balance }) => {
        if (!cancelled) updateWalletBalance(balance)
      })
      .catch((e: unknown) => {
        if (!cancelled) {
          const message = e instanceof Error ? e.message : 'Altın bakiyesi alınamadı.'
          setWalletError(message)
          setSocialError(message)
        }
      })
    return () => { cancelled = true }
  }, [state?.roomId, updateWalletBalance, socialFeatures?.gold, walletRetry])

  useEffect(() => {
    if (!state?.roomId || !localStorage.getItem(AUTH_TOKEN_KEY)) return
    let cancelled = false
    getFriends()
      .then((overview) => {
        if (cancelled) return
        setFriends(overview.friends)
        setFriendIds(overview.friends.map((friend) => friend.id))
        setOutgoingFriendIds(overview.outgoingRequests.map((request) => request.accountId))
        setFriendsLoaded(true)
      })
      .catch((e: unknown) => {
        if (!cancelled) setSocialError(e instanceof Error ? e.message : 'Arkadaş listesi alınamadı.')
      })
    return () => { cancelled = true }
  }, [state?.roomId])

  useEffect(() => {
    const handleNotificationsUpdated = (event: Event) => {
      const update = (event as CustomEvent<{ friends: Friend[]; outgoingRequests: { accountId: string }[] }>).detail
      if (!update) return
      setFriends(update.friends)
      setFriendIds(update.friends.map((friend) => friend.id))
      setOutgoingFriendIds(update.outgoingRequests.map((request) => request.accountId))
      setFriendsLoaded(true)
    }
    window.addEventListener('togetherly:notifications-updated', handleNotificationsUpdated)
    return () => window.removeEventListener('togetherly:notifications-updated', handleNotificationsUpdated)
  }, [])

  useEffect(() => {
    const handleAvatarChanged = (event: Event) => {
      const detail = (event as CustomEvent<{ avatarId?: unknown }>).detail
      if (typeof detail?.avatarId === 'string') void setAvatar(detail.avatarId)
    }
    window.addEventListener('togetherly:avatar-changed', handleAvatarChanged)
    return () => window.removeEventListener('togetherly:avatar-changed', handleAvatarChanged)
  }, [setAvatar])

  useEffect(() => {
    const handleBalanceChanged = (event: Event) => {
      const balance = (event as CustomEvent<unknown>).detail
      if (typeof balance === 'number') { updateWalletBalance(balance); setWalletError(null) }
    }
    window.addEventListener('togetherly:wallet-balance-changed', handleBalanceChanged)
    return () => window.removeEventListener('togetherly:wallet-balance-changed', handleBalanceChanged)
  }, [updateWalletBalance])

  const current = state?.currentItem ?? state?.queue.find((q) => q.id === state.playback.itemId) ?? null
  const { updatePlayback, playItem, next: nextRoomTrack, setMedia: setRoomMedia } = room
  const isOwner = me?.isRoomOwner === true
  const canManageRoom = isOwner || me?.canKick === true
  const adminAccess = roomAdmin && me?.accountId && roomAdmin.accountId === me.accountId
    ? { ...roomAdmin.access, isInvisible: me?.isHiddenFromListeners ?? roomAdmin.access.isInvisible }
    : null
  const canControlPlayback = Boolean(state && (state.listenerOnly
    ? adminAccess?.isAdmin
    : !state.isPublic || isOwner || me?.canInvite || me?.canKick || (!state.ownerAccountId && state.canManageCinema)))
  const tabooActive = gamesEnabled && state?.activeGame === 'taboo'
  const serverNow = state ? clockNow + state.serverOffset : clockNow
  const pairRoomSecondsRemaining = state?.isOneToOne && state.pairRoomExpiresAt != null
    ? Math.max(0, Math.ceil((state.pairRoomExpiresAt - serverNow) / 1000))
    : null
  const showPairExpiryPrompt = pairRoomSecondsRemaining !== null && pairRoomSecondsRemaining > 0 &&
    pairRoomSecondsRemaining <= 300 && pairExpiryPromptDismissed !== state?.pairRoomExpiresAt
  const extendPairRoom = async (optionId: 'short' | 'long', option: PairRoomDurationSettings['short']) => {
    if (!state || pairExpiryExtensionBusy) return
    setPairExpiryExtensionBusy(true)
    setPairExpiryExtensionError(null)
    try {
      const price = socialFeatures?.gold ? option.price : 0
      const operationId = pairExpiryOperation.current?.optionId === optionId
        ? pairExpiryOperation.current.operationId : crypto.randomUUID()
      pairExpiryOperation.current = { optionId, operationId }
      const expiry = await room.extendPairRoomTime(operationId, optionId, option.hours, price)
      if (expiry == null) throw new Error('Oda sunucusuyla bağlantı kurulamadı.')
      pairExpiryOperation.current = null
      setPairExpiryPromptDismissed(state.pairRoomExpiresAt ?? null)
    } catch (error) {
      setPairExpiryExtensionError(error instanceof Error ? error.message : 'Oda süresi uzatılamadı.')
    } finally { setPairExpiryExtensionBusy(false) }
  }
  const visibleRoomMembers = state?.members.filter((member) => !member.isHiddenFromListeners)
    .map((member) => !cameraEnabled && member.cam ? { ...member, cam: false } : member) ?? []
  const cameraMembers = state?.members.map((member) => !cameraEnabled && member.cam ? { ...member, cam: false } : member) ?? []
  const listenerMemberIds = state ? [
    ...state.members.filter((member) => {
      if (member.isHiddenFromListeners) return false
      if (state.listenerOnly) return true
      if (member.mic || member.inTabooVoice || hasActiveCinemaSeat(state, member, serverNow))
        return false
      if (state.isOneToOne) return false
      if (state.isPublic && state.seatsRequired) return member.seatIndex == null
      return state.isPublic && (member.expiresAt == null || member.expiresAt <= clockNow + state.serverOffset)
    }).map((member) => member.connectionId),
    ...state.additionalListeners.map((listener) => listener.id),
  ] : []
  const counts = state ? roomPresenceCounts(state, clockNow + state.serverOffset) : null
  const voiceCapacity = state?.isPublic && state.seatsRequired && !state.listenerOnly ? state.microphoneSeats : null
  const roomName = state?.name
  const displayName = me?.displayName ?? name
  const avatarId = me?.avatarId
  const voiceCount = counts?.voiceCount
  const minimizedListenerCount = counts?.listenerCount
  const cameraCount = state?.members.filter((member) => member.cam && !member.isHiddenFromListeners).length ?? 0
  const minimizedThemeId = previewTheme ? previewTheme.id : state?.themeId ?? null
  const minimizedTheme = roomThemes?.themes.find((theme) => theme.id === minimizedThemeId)
  const minimizedThemeTone = minimizedTheme ? minimizedTheme.isDark ? 'dark' : 'light' : undefined
  const minimizedGame = gamesEnabled ? state?.activeGame ?? null : null
  const minimizedYouTube = canUseYouTube
  const minimizedPlayback = useMemo<MinimizedRoomPlayback | null>(() => {
    if (!state || !current || !minimizedYouTube) return null
    const { previousTrackId, hasNextTrack } = minimizedPlaybackNavigation(
      state.queue, current.position, state.listenerOnly,
      Boolean(me?.isRoomOwner || me?.canInvite || me?.canKick || (!state.ownerAccountId && state.canManageCinema)),
      me?.accountId, current.addedByAccountId, state.isPublic)
    const currentPlayback = state.playback
    return {
      playing: currentPlayback.playing,
      canToggle: canControlPlayback,
      canPrevious: previousTrackId !== null,
      canNext: hasNextTrack,
      toggle: () => {
        const position = Math.max(0, currentPlayback.position +
          (currentPlayback.playing ? (Date.now() + state.serverOffset - currentPlayback.updatedAt) / 1000 : 0))
        updatePlayback(!currentPlayback.playing, position)
      },
      previous: () => {
        if (previousTrackId) playItem(previousTrackId)
      },
      next: () => nextRoomTrack(current.id),
    }
  }, [state, current, minimizedYouTube, me?.accountId, me?.isRoomOwner, me?.canInvite, me?.canKick, canControlPlayback, updatePlayback, playItem, nextRoomTrack])
  const minimizedMicrophone = useMemo<MinimizedRoomMicrophone | null>(() => {
    if (!state || !me || state.listenerOnly) return null
    return {
      enabled: me.mic,
      canToggle: canToggleMinimizedMicrophone(me.mic, allowMicrophone, status === 'online'),
      toggle: async () => {
        try {
          await setRoomMedia(!me.mic, me.cam)
        } catch (error) {
          setSocialError(error instanceof Error ? error.message : 'Mikrofon durumu değiştirilemedi.')
        }
      },
    }
  }, [state, me, status, allowMicrophone, setRoomMedia])
  useEffect(() => {
    if (roomName === undefined || voiceCount === undefined || minimizedListenerCount === undefined) return
    onRoomSummaryChange({
      name: roomName, displayName, avatarId, voiceCount, voiceCapacity, listenerCount: minimizedListenerCount, cameraCount,
      activeGame: minimizedGame, canUseYouTube: minimizedYouTube,
      playback: minimizedPlayback, microphone: minimizedMicrophone,
      themeStyle: roomThemeStyle(minimizedThemeId, roomThemes),
      themeTone: minimizedThemeTone,
    })
  }, [roomName, displayName, avatarId, voiceCount, voiceCapacity, minimizedListenerCount, cameraCount, minimizedGame, minimizedYouTube, minimizedPlayback, minimizedMicrophone, minimizedThemeId, minimizedThemeTone, roomThemes, onRoomSummaryChange])

  const { addToQueue, playYouTubeNow, next, trackEnded, clearCountdown } = room
  const canModerate = isOwner || me?.canInvite === true || me?.canKick === true
  const canSearchYouTube = !isGroupRoom || canModerate
  const colorTurnAccountId = me && !me.isGuest && !me.isAdminMonitor && !me.isHiddenFromListeners &&
    (!state?.isOneToOne || canManageRoom) ? me.accountId : null
  const canManageColorTurn = Boolean(colorTurnAccountId && canManageRoom)
  const colorTurnActive = gamesEnabled && state?.activeGame === 'renk-sirasi'
  if (!colorTurnActive && colorTurnHidden) setColorTurnHidden(false)
  const colorTurnOpen = colorTurnActive && !colorTurnHidden && !backgrounded && !showRoomSettings && !showGames &&
    !call.previewOpen && !showGuests && !showPairExpiryPrompt && !reportTarget && !publicBanTarget && !(state.isOneToOne && showPairOkey) &&
    !(state.truthOrDareGameOpen && canPlayTruthOrDare)
  const publicPistiPlayer = Boolean(state?.isPublic && !isGroupRoom && state.activeGame === 'pisti' &&
    me?.accountId && me.seatIndex != null)
  const availableRoomGames = state ? GAMES.filter((game) => {
    if (game.id === 'renk-sirasi') return !state.isAdminControlRoom &&
      Boolean(state.ownerAccountId) && canManageColorTurn
    if (PRIVATE_TEAM_GAME_IDS.includes(game.id as PrivateTeamGameId))
      return game.id === 'pisti' || game.id === 'draw-guess' || game.id === 'team-quiz' || Boolean(state.ownerAccountId)
    return game.id === 'taboo' || game.id === 'backgammon' || game.id === 'memory-match' || state.isOneToOne ||
      game.id === 'okey101' && Boolean(state.ownerAccountId)
  }) : []
  const displayedRoomGames = availableRoomGames.filter((game) =>
    (room.gameVisibility?.[game.id] || state?.testGameIds?.includes(game.id)) &&
    (!privateRoom || state?.isAdminControlRoom || room.privateGamesRoomVisibility?.[game.id]?.[privateGameRoomType] === true))
  const privateTeamGame = state && PRIVATE_TEAM_GAME_IDS.includes(state.activeGame as PrivateTeamGameId)
    ? state.activeGame as PrivateTeamGameId : null
  const drawGuessActive = Boolean(gamesEnabled && state?.teamGame?.game === 'draw-guess')
  const groupOverlayGame = gamesEnabled && isGroupTwoPlayerRoom &&
    (state?.activeGame === 'backgammon' || state?.activeGame === 'memory-match') ? state.activeGame : null
  if (previousGroupOverlayGame !== groupOverlayGame) {
    setPreviousGroupOverlayGame(groupOverlayGame)
    if (groupOverlayGame) setGroupGameHidden(false)
  }
  const roomGameActive = Boolean(gamesEnabled && state && (
    privateTeamGame && (Boolean(state.teamGame) || privateTeamGame === 'pisti' || privateTeamGame === 'batak') ||
    state.activeGame === 'element-parkour' ||
    (state.activeGame === 'backgammon' || state.activeGame === 'memory-match') && !groupOverlayGame ||
    state.activeGame === 'okey101' ||
    pairTableActive
  ))
  const groupTwoPlayerGameActive = Boolean(gamesEnabled && isGroupRoom &&
    (state?.activeGame === 'backgammon' || state?.activeGame === 'memory-match' ||
      state?.activeGame === 'pisti' || state?.activeGame === 'batak'))
  useLayoutEffect(() => {
    if (!drawGuessActive) return
    document.documentElement.dataset.drawguessActive = 'true'
    return () => { delete document.documentElement.dataset.drawguessActive }
  }, [drawGuessActive])
  const seatedPlayerCount = Math.min(4, new Set(state?.members
    .filter((member) => !state.isPublic || !state.seatsRequired || member.seatIndex != null)
    .map((member) => member.accountId).filter(Boolean)).size)
  const privateTeamPlayerCount = state?.isPublic
    && !state.isOneToOne
    ? state.publicGameParticipantAccountIds.length
    : seatedPlayerCount
  const canManageSeats = canManageRoom || me?.canInvite === true
  const publicAdminRoom = Boolean(state?.isPublic && !isGroupRoom)
  const swipeEnabled = Boolean(publicAdminRoom && !state?.isAdminControlRoom && adminAccess?.isAdmin && !backgrounded && status === 'online')
  useLayoutEffect(() => {
    swipeContext.current = { enabled: swipeEnabled, roomId: state?.roomId ?? null }
  }, [swipeEnabled, state?.roomId])
  const startSwipe = (target: EventTarget | null, root: HTMLElement, x: number, y: number) => {
    swipeStart.current = swipeEnabled && !swipeBusy.current && canStartPublicRoomSwipe(target, root) ? { x, y } : null
  }
  const finishSwipe = (x: number, y: number) => {
    const start = swipeStart.current
    swipeStart.current = null
    if (!start || !swipeEnabled || !state || swipeBusy.current) return
    const direction = publicRoomSwipeDirection(start.x, start.y, x, y)
    if (direction === null) return
    const roomId = state.roomId
    swipeBusy.current = true
    void getPublicRooms().then(async (rooms) => {
      if (!swipeContext.current.enabled || swipeContext.current.roomId !== roomId) return
      const next = nextPublicRoom(rooms, roomId, direction)
      if (next) await onSwipePublicRoom(next.joinCode)
      else setSocialError('Geçiş yapılabilecek başka Public oda bulunamadı.')
    }).catch((error: unknown) => {
      if (swipeContext.current.enabled && swipeContext.current.roomId === roomId)
        setSocialError(error instanceof Error ? error.message : 'Odalar arasında geçiş yapılamadı.')
    })
      .finally(() => { swipeBusy.current = false })
  }
  const canAdminSeats = publicAdminRoom && (adminAccess?.isAdmin === true || canAccessAdminSection(adminAccess, 'public-rooms'))
  const canAdminBan = publicAdminRoom && adminAccess?.isAdmin === true && canAccessAdminSection(adminAccess, 'ban')
  const canAdminKick = canAdminSeats || canAdminBan
  const canSendGifts = Boolean(socialFeatures?.gold && me?.accountId && !me.isGuest)
  const toggleAdminVisibility = async () => {
    if (!adminAccess?.isAdmin || adminVisibilityBusy) return
    const invisible = !adminAccess.isInvisible
    setAdminVisibilityBusy(true)
    setSocialError(null)
    try {
      const result = await setAdminInvisibleMode(invisible)
      setRoomAdmin((current) => {
        if (!current || current.accountId !== me?.accountId) return current
        return { accountId: current.accountId, access: { ...current.access, isInvisible: result.isInvisible } }
      })
      setSocialMessage({ text: result.isInvisible
        ? 'Görünmez mod açıldı; dinleyiciler listesinde görünmezsin.'
        : 'Görünmez mod kapatıldı; odalarda görünürsün.' })
    } catch (error) {
      setSocialError(error instanceof Error ? error.message : 'Görünmezlik ayarı değiştirilemedi.')
    } finally {
      setAdminVisibilityBusy(false)
    }
  }
  const savePublicSeats = async (event: FormEvent) => {
    event.preventDefault()
    if (!state || !canAdminSeats || publicSeatBusy || status !== 'online') return
    const count = publicSeatDraft ?? state.microphoneSeats
    setSocialError(null)
    if (!Number.isInteger(count) || count < 1 || count > 20) {
      setSocialError('Koltuk sayısı 1 ile 20 arasında olmalı.')
      return
    }
    setPublicSeatBusy(true)
    try {
      await setAdminPublicRoomSeats(state.roomId, count)
      setPublicSeatDraft(null)
      setSocialMessage({ text: 'Koltuk sayısı güncellendi.' })
    } catch (error) {
      setSocialError(error instanceof Error ? error.message : 'Koltuk sayısı değiştirilemedi.')
    } finally { setPublicSeatBusy(false) }
  }
  const addRoomSeat = async () => {
    if (!state || !isGroupRoom || !canManageSeats || seatAddBusy || status !== 'online' || state.microphoneSeats >= 20) return
    setSeatAddBusy(true)
    try { await room.addSeat() }
    catch { /* useRoom reports the server error. */ }
    finally { setSeatAddBusy(false) }
  }
  const banPublicMember = async (event: FormEvent) => {
    event.preventDefault()
    if (!publicBanTarget || !canAdminBan || publicBanBusy || status !== 'online') return
    setPublicBanError(null)
    const days = publicBanDuration === 'days' ? Number(publicBanDays) : null
    if (days !== null && (!Number.isSafeInteger(days) || days < 1)) {
      setPublicBanError('Pozitif bir tam gün sayısı gir.')
      return
    }
    const reason = publicBanReason.trim()
    if (reason.length < 5 || reason.length > 500) {
      setPublicBanError('Engelleme nedeni 5-500 karakter arasında olmalı.')
      return
    }
    setPublicBanBusy(true)
    try {
      const expiresAt = await room.banPublicMember(publicBanTarget.connectionId,
        days === null ? Number(publicBanDuration) : null, days, reason)
      setPublicBanTarget(null)
      setSelectedMemberId(null)
      setSocialMessage({ text: `Public oda engeli ${new Date(expiresAt).toLocaleString('tr-TR')} tarihine kadar uygulandı.` })
    } catch (error) {
      setPublicBanError(error instanceof Error ? error.message : 'Public oda engeli uygulanamadı.')
    } finally { setPublicBanBusy(false) }
  }
  const remainingSeconds = state && state.cardKind !== 0 && !state.isOneToOne && me?.expiresAt
    ? Math.max(0, Math.ceil((me.expiresAt - (clockNow + state.serverOffset)) / 1000))
    : null
  const freeExtensionsRemaining = roomRights !== null && (roomRights.extensionsUnlimited || roomRights.extensionsRemaining > 0)
  const extensionPrice = roomRights === null ? undefined : freeExtensionsRemaining ? 0 : operationTariffs?.timeExtension
  const canPayForExtension = extensionPrice !== undefined && (room.walletBalance ?? 0) >= extensionPrice
  const leaveRoom = () => {
    if (state?.isOneToOne && !window.confirm('İkili odadan ayrılmak istiyor musun?')) return
    if (isOwner && state?.cardKind === 0 &&
      !window.confirm('30 saniye içinde dönmezsen oda kuruculuğu devredilir. Devam edilsin mi?')) return
    if (isOwner && isGroupRoom && state?.cardKind !== 0) {
      if (!window.confirm('Kurucu ayrılırsa oda kapanacak. Devam edilsin mi?')) return
    }
    void room.leave().then(() => {
      stopAllMedia()
      onLeave()
    }).catch((error: unknown) => setSocialError(error instanceof Error ? error.message : 'Odadan ayrılamadın.'))
  }
  const minimizeRoom = () => {
    if (!state || !counts) return
    setShowRoomSettings(false)
    roomChatRef.current?.closeForMinimize()
    onMinimize({
      name: state.name, displayName, avatarId, voiceCount: counts.voiceCount, voiceCapacity, listenerCount: counts.listenerCount, cameraCount,
      activeGame: gamesEnabled ? state.activeGame : null, canUseYouTube,
      playback: minimizedPlayback, microphone: minimizedMicrophone,
      themeStyle: roomThemeStyle(minimizedThemeId, roomThemes),
      themeTone: minimizedThemeTone,
    })
  }
  const applyRoomTheme = async (themeId: string | null) => {
    if (!state || status !== 'online' || themeApplyBusy) return false
    setThemeApplyBusy(true)
    setSocialError(null)
    try {
      const price = themeId ? (await getRoomThemePrice(state.roomId, themeId)).price : 0
      if (price > 0 && !window.confirm(`Bu tema bu oda için bir kez ${price} altın. Devam edilsin mi?`)) return false
      await selectRoomTheme(state.roomId, themeId, price)
      setPreviewTheme(null)
      return true
    } catch (error) {
      setSocialError(error instanceof Error ? error.message : 'Tema kaydedilemedi.')
      return false
    } finally {
      setThemeApplyBusy(false)
    }
  }
  const extendTime = async () => {
    if (extensionPrice === undefined) return
    setExtendBusy(true)
    try {
      const rights = await getRoomRights()
      setRoomRights(rights)
      const price = rights.extensionsUnlimited || rights.extensionsRemaining > 0 ? 0 : operationTariffs?.timeExtension
      if (price === undefined) throw new Error('Süre uzatma ücreti alınamadı.')
      if (price > 0 && !window.confirm(`Süre uzatma ${price} altın. Devam edilsin mi?`)) return
      await room.extendTime(price)
      try { setRoomRights(await getRoomRights()) }
      catch {
        setRoomRights(null)
        setSocialError('Süre uzatıldı, ancak hakların güncel durumu alınamadı.')
      }
    } catch (error) {
      setSocialError(error instanceof Error ? error.message : 'Oda hakları alınamadı.')
    } finally {
      setExtendBusy(false)
    }
  }

  const timeExtension = state && state.cardKind !== 0 && !state.isOneToOne && me?.expiresAt != null ? {
    disabled: extendBusy || remainingSeconds === 0 || me.accountId == null ||
      !canPayForExtension,
    busy: extendBusy,
    title: freeExtensionsRemaining
      ? 'Süreyi 500 saniye uzat'
      : extensionPrice === undefined ? 'Ücret yükleniyor' : `Süreyi 500 saniye uzat · ${extensionPrice === 0 ? 'ücretsiz' : `${extensionPrice} altın`}`,
    onClick: () => void extendTime(),
  } : undefined

  const setRoomLock = async (locked: boolean) => {
    setRoomLockBusy(true)
    setSocialError(null)
    try { await room.setRoomLocked(locked) }
    catch (error) { setSocialError(error instanceof Error ? error.message : 'Oda kilidi değiştirilemedi.') }
    finally { setRoomLockBusy(false) }
  }

  const togglePairVisibility = async () => {
    if (!state || pairVisibilityBusy) return
    setPairVisibilityBusy(true)
    setSocialError(null)
    try { await setPairVisibility(state.roomId, !state.isPairVisible) }
    catch (error) { setSocialError(error instanceof Error ? error.message : 'Oda görünürlüğü değiştirilemedi.') }
    finally { setPairVisibilityBusy(false) }
  }

  const setMemberMuted = async (connectionId: string, muted: boolean) => {
    setMutingMemberId(connectionId)
    setSocialError(null)
    try { await room.setMemberMuted(connectionId, muted) }
    catch (error) { setSocialError(error instanceof Error ? error.message : 'Mikrofon yetkisi değiştirilemedi.') }
    finally { setMutingMemberId(null) }
  }

  const setLocalVoiceMute = (accountId: string, muted: boolean) => {
    localVoiceMutes.setAccountMuted(accountId, muted)
  }

  const extendMemberTime = async (connectionId: string, displayName: string) => {
    const price = operationTariffs?.memberTimeExtension
    if (price === undefined) { setSocialError('Ücretler henüz yüklenmedi.'); return }
    const extendsRoom = state?.cardKind === 1 &&
      state.members.find((member) => member.connectionId === connectionId)?.isRoomOwner
    const purpose = extendsRoom ? 'odanın süresini' : `${displayName} için ses süresini`
    if (price > 0 && !window.confirm(`${purpose} 500 saniye uzatmak ${price} altın kullanacak. Devam edilsin mi?`)) return
    setExtendingMemberId(connectionId)
    setSocialError(null)
    setSocialMessage(null)
    try {
      const result = await room.extendMemberTime(connectionId, price)
      if (!result) throw new Error('Oda sunucusuyla bağlantı kurulamadı.')
      updateWalletBalance(result.balance)
      setSocialMessage({ text: extendsRoom ? 'Oda süresi 500 saniye uzatıldı.' : `${displayName} için ses süresi 500 saniye uzatıldı.` })
    } catch (e) {
      setSocialError(e instanceof Error ? e.message : 'Oda süresi uzatılamadı.')
    } finally {
      setExtendingMemberId(null)
    }
  }

  const sendGift = async (connectionId: string, gift: GiftTariff, displayName: string) => {
    const { amount } = gift
    if (!window.confirm(`${displayName} kişisine ${amount} altınlık hediye gönderilsin mi?`)) return

    setSendingGiftTo(connectionId)
    setSocialError(null)
    setSocialMessage(null)
    try {
      const result = await room.sendGift(connectionId, gift)
      if (!result) throw new Error('Oda sunucusuyla bağlantı kurulamadı.')
      updateWalletBalance(result.senderBalance)
      setSocialMessage({ text: `${displayName} kişisine ${result.amount} altınlık hediye gönderildi.` })
    } catch (e) {
      setSocialError(e instanceof Error ? e.message : 'Hediye gönderilemedi.')
      setGiftRetry((retry) => retry + 1)
    } finally {
      setSendingGiftTo(null)
    }
  }

  const sendGoldTip = async (connectionId: string) => {
    const target = state?.members.find((member) => member.connectionId === connectionId)
    if (!target?.accountId || target.isGuest) throw new Error('Altın yalnızca üye hesabına gönderilebilir.')
    const operationKey = `togetherly:gold-tip:${state?.roomId}:${target.accountId}`
    const operationId = sessionStorage.getItem(operationKey) ?? crypto.randomUUID()
    sessionStorage.setItem(operationKey, operationId)
    setSocialError(null)
    try {
      const result = await room.sendGoldTip(connectionId, operationId)
      if (!result) throw new Error('Oda sunucusuyla bağlantı kurulamadı.')
      sessionStorage.removeItem(operationKey)
      updateWalletBalance(result.senderBalance)
    } catch (error) {
      setSocialError(errorMessage(error))
      throw error
    }
  }

  const sendRoomCardGift = async (connectionId: string, displayName: string, day: string) => {
    const target = state?.members.find((member) => member.connectionId === connectionId)
    if (!target?.accountId) {
      setSocialError('Bu kart yalnızca üye hesabına gönderilebilir.')
      return
    }
    if (!window.confirm(`${displayName} kişisine oda açma kartı gönderilsin mi?`)) return
    setSendingRoomCardTo(connectionId)
    setSocialError(null)
    setSocialMessage(null)
    try {
      await giftRoomCard(target.accountId, day, crypto.randomUUID())
      const rights = await getRoomRights()
      setRoomRights(rights)
      setSocialMessage({ text: `${displayName} kişisine oda açma kartı gönderildi.` })
    } catch (e) {
      setSocialError(e instanceof Error ? e.message : 'Oda kartı gönderilemedi.')
    } finally {
      setSendingRoomCardTo(null)
    }
  }

  const handleEnded = useCallback((itemId: string) => void trackEnded(itemId), [trackEnded])

  const openInvites = async () => {
    setShowInvitePanel((open) => !open)
    if (showInvitePanel) return
    setSocialError(null)
    setSocialBusy('friends')
    try {
      const overview = await getFriends()
      setFriends(overview.friends)
      setFriendIds(overview.friends.map((friend) => friend.id))
      setOutgoingFriendIds(overview.outgoingRequests.map((request) => request.accountId))
      setFriendsLoaded(true)
    } catch (e) {
      setSocialError(e instanceof Error ? e.message : 'Arkadaş listesi alınamadı.')
    } finally {
      setSocialBusy(null)
    }
  }

  const inviteFriend = async (friend: Friend) => {
    if (!state) return
    setSocialBusy(friend.id)
    setSocialError(null)
    try {
      await inviteFriendToRoom(state.roomId, friend.id)
      setInvitedFriendIds((ids) => [...ids, friend.id])
    } catch (e) {
      setSocialError(e instanceof Error ? e.message : 'Davet gönderilemedi.')
    } finally {
      setSocialBusy(null)
    }
  }

  const changeModerator = async (accountId: string, enabled: boolean) => {
    if (!state) return
    setSocialBusy(accountId)
    setSocialError(null)
    try {
      await setRoomPermissions(state.roomId, accountId, enabled, enabled)
    } catch (e) {
      setSocialError(e instanceof Error ? e.message : 'Yetki değiştirilemedi.')
    } finally {
      setSocialBusy(null)
    }
  }

  const toggleYouTube = async () => {
    if (!state || !canManageRoom || activityBusy) return
    setShowRoomSettings(false)
    setActivityBusy(true)
    setSocialError(null)
    try {
      await room.setYouTubeEnabled(!state.canUseYouTube)
    } catch (e) {
      setSocialError(e instanceof Error ? e.message : 'YouTube ayarı değiştirilemedi.')
    } finally {
      setActivityBusy(false)
    }
  }

  const callAdmins = async () => {
    if (!state || !me?.accountId || adminCallBusy || status !== 'online') return
    setAdminCallBusy(true)
    setSocialError(null)
    try {
      await requestAdminRoomJoin(state.roomId)
      setSocialMessage({ text: 'Yönetici çağrısı gönderildi.' })
    } catch (e) {
      setSocialError(e instanceof Error ? e.message : 'Yöneticiler çağrılamadı.')
    } finally { setAdminCallBusy(false) }
  }

  const toggleCinemaMode = async () => {
    if (!state || activityBusy) return
    setActivityBusy(true)
    try { await room.setCinemaMode(!state.cinemaMode) }
    catch (e) { setSocialError(e instanceof Error ? e.message : 'Film modu değiştirilemedi.') }
    finally { setActivityBusy(false) }
  }

  const changePlayerMode = async (mode: 'song' | 'cinema' | 'karaoke') => {
    if (!state || activityBusy) return
    setActivityBusy(true)
    setSocialError(null)
    try {
      if (mode === 'cinema') await room.setCinemaMode(true)
      else if (mode === 'karaoke') await room.setKaraokeMode(true)
      else if (state.karaokeMode) await room.setKaraokeMode(false)
      else if (state.cinemaMode) await room.setCinemaMode(false)
    } catch (e) {
      setSocialError(e instanceof Error ? e.message : 'Oynatıcı modu değiştirilemedi.')
    } finally { setActivityBusy(false) }
  }

  const changeKaraokeSinger = async (connectionId: string) => {
    if (activityBusy) return
    setActivityBusy(true)
    setSocialError(null)
    try { await room.setKaraokeSinger(connectionId || null) }
    catch (e) { setSocialError(e instanceof Error ? e.message : 'Şarkıcı seçilemedi.') }
    finally { setActivityBusy(false) }
  }

  const toggleMicrophoneLock = async () => {
    if (!state || microphoneLockBusy) return
    setMicrophoneLockBusy(true)
    setSocialError(null)
    try { await room.setMicrophoneLocked(!state.microphoneLocked) }
    catch (e) { setSocialError(e instanceof Error ? e.message : 'Mikrofon ayarı değiştirilemedi.') }
    finally { setMicrophoneLockBusy(false) }
  }

  const toggleCameraLock = async () => {
    if (!state || cameraLockBusy) return
    setCameraLockBusy(true)
    setSocialError(null)
    try { await room.setCameraLocked(!state.cameraLocked) }
    catch (e) { setSocialError(e instanceof Error ? e.message : 'Kamera ayarı değiştirilemedi.') }
    finally { setCameraLockBusy(false) }
  }

  const renameRoom = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!state || !canManageRoom || roomNameBusy) return
    const newName = roomNameDraft.trim()
    if (newName.length < 1 || newName.length > 60) {
      setSocialError('Oda adı 1 ile 60 karakter arasında olmalı.')
      return
    }
    setRoomNameBusy(true)
    setSocialError(null)
    setSocialMessage(null)
    try {
      const result = await renameRoomRequest(state.roomId, newName)
      setRoomNameDraft(result.name)
      setSocialMessage({ text: 'Oda adı güncellendi.' })
    } catch (error) {
      setSocialError(error instanceof Error ? error.message : 'Oda adı değiştirilemedi.')
    } finally {
      setRoomNameBusy(false)
    }
  }

  const selectGame = async (game: GameId | null) => {
    if (!state || activityBusy) return
    setShowGames(false)
    if (state.isOneToOne && game === 'okey101') {
      setShowPairOkey(true)
      return
    }

    if (state.activeGame === game) {
      if (game === 'renk-sirasi') setColorTurnHidden(false)
      return
    }
    setActivityBusy(true)
    setSocialError(null)
    try {
      await room.setActiveGame(game)
      if (game && game !== 'renk-sirasi' && state.isPublic && !state.isOneToOne)
        setShowSeatPrompt(true)
    } catch (e) {
      setSocialError(e instanceof Error ? e.message : 'Oyun değiştirilemedi.')
    } finally {
      setActivityBusy(false)
    }
  }

  const closePairOkey = async () => {
    if (!state?.okey101Table && me?.accountId &&
        state?.okey101PairQueue?.consentedPlayerIds.includes(me.accountId)) {
      if (status !== 'online') {
        setSocialError('Eşleşmeyi iptal etmek için bağlantının kurulmasını bekle.')
        return
      }
      try { await room.setOkey101PairConsent(false) }
      catch { return }
    }
    setShowPairOkey(false)
  }

  const addFriend = async (accountId: string) => {
    if (friendRequestBusy) return
    setSocialError(null)
    setSocialMessage(null)
    if (!localStorage.getItem(AUTH_TOKEN_KEY)) {
      setSocialError('Arkadaş eklemek için misafir profilini oluştur.')
      return
    }
    setFriendRequestBusy(accountId)
    try {
      if (!state) throw new Error('Oda bilgisi bulunamadı.')
      const result = await sendFriendRequest(state.roomId, accountId)
      setSocialMessage({ text: result.accepted ? 'Artık arkadaşsınız.' : 'Arkadaşlık isteği gönderildi.' })
      if (result.accepted) {
        setFriendIds((ids) => ids.includes(accountId) ? ids : [...ids, accountId])
        setOutgoingFriendIds((ids) => ids.filter((id) => id !== accountId))
        try {
          const overview = await getFriends()
          setFriends(overview.friends)
          setFriendIds(overview.friends.map((friend) => friend.id))
          setOutgoingFriendIds(overview.outgoingRequests.map((request) => request.accountId))
          setFriendsLoaded(true)
        } catch (e) {
          setSocialError(e instanceof Error ? `Arkadaş oldunuz ancak liste yenilenemedi: ${e.message}` : 'Arkadaş oldunuz ancak liste yenilenemedi.')
        }
      } else setOutgoingFriendIds((ids) => ids.includes(accountId) ? ids : [...ids, accountId])
    } catch (e) {
      if (!(e instanceof SocialActionCancelled)) setSocialError(e instanceof Error ? e.message : 'Arkadaşlık isteği gönderilemedi.')
    } finally {
      setFriendRequestBusy(null)
    }
  }

  const kickMember = async (connectionId: string) => {
    if (!window.confirm('Bu kişiyi odadan çıkarmak istediğine emin misin?')) return
    setSocialError(null)
    try {
      await room.kickMember(connectionId)
    } catch (e) {
      setSocialError(e instanceof Error ? e.message : 'Kişi odadan çıkarılamadı.')
    }
  }

  const loadBlockedAccounts = async () => {
    if (!state || blockedBusy) return
    setBlockedBusy(true)
    setBlockedError(null)
    try { setBlockedAccounts(await getRoomBlockedAccounts(state.roomId)) }
    catch (error) { setBlockedError(error instanceof Error ? error.message : 'Engellenen kişiler alınamadı.') }
    finally { setBlockedBusy(false) }
  }

  const unblockAccount = async (accountId: string) => {
    if (!state || blockedBusy) return
    setBlockedBusy(true)
    setBlockedError(null)
    try {
      await unblockRoomAccount(state.roomId, accountId)
      setBlockedAccounts((current) => current?.filter((account) => account.accountId !== accountId) ?? null)
    } catch (error) {
      setBlockedError(error instanceof Error ? error.message : 'Engel kaldırılamadı.')
    } finally { setBlockedBusy(false) }
  }

  const submitReport = async (reason: string) => {
    if (!state || !reportTarget || reportBusy) return
    setReportBusy(true)
    setSocialError(null)
    setReportError(null)
    setSocialMessage(null)
    try {
      const result = await reportMember(reportTarget.accountId, state.roomId, reason)
      setOptimisticReportedAccountIds((current) => new Set([...current, reportTarget.accountId]))
      setSocialMessage({ text: result.detail })
      setReportTarget(null)
    } catch (e) {
      setReportError(e instanceof Error ? e.message : 'Rapor gönderilemedi.')
    } finally {
      setReportBusy(false)
    }
  }

  const withdrawReport = async (targetAccountId: string) => {
    if (reportBusy) return
    setReportBusy(true)
    setSocialError(null)
    try {
      await withdrawMemberReport(targetAccountId)
      setOptimisticReportedAccountIds((current) => {
        const next = new Set(current)
        next.delete(targetAccountId)
        return next
      })
    } catch (error) {
      setSocialError(error instanceof Error ? error.message : 'Rapor kaldırılamadı.')
    } finally {
      setReportBusy(false)
    }
  }

  const withdrawOwnerReport = async (targetAccountId: string) => {
    if (!state || reportBusy) return
    setReportBusy(true)
    setSocialError(null)
    try {
      await withdrawOwnerRoomReport(state.roomId, targetAccountId)
      setOptimisticReportedAccountIds((current) => {
        const next = new Set(current)
        next.delete(targetAccountId)
        return next
      })
    } catch (error) {
      setSocialError(error instanceof Error ? error.message : 'Oda raporu kaldırılamadı.')
    } finally {
      setReportBusy(false)
    }
  }

  const returnLabel = returnToAdminRoom ? 'Yönetim odasına dön' : returnToAdmin ? 'Yönetim paneline dön' : 'Ana sayfaya dön'
  const addQueueItem = async (url: string) => {
    if (state?.listenerOnly && socialFeatures?.gold &&
      !window.confirm('Şarkıyı sıraya eklemek 1 altın kullanacak. Devam edilsin mi?')) return null
    return await addToQueue(url)
  }
  if (room.roomRemoved) {
    return (
      <main className="loading-screen">
        <p>Oda yöneticisi seni odadan çıkardı.</p>
        <button className="secondary-button" onClick={onLeave}>{returnLabel}</button>
      </main>
    )
  }

  if (room.roomClosed || room.roomExpired) {
    return (
      <main className="loading-screen">
        <p>{room.roomClosed ? 'Oda kapatıldı.' : 'Bu odadaki süren doldu.'}</p>
        <button className="secondary-button" onClick={onLeave}>{returnLabel}</button>
      </main>
    )
  }

  if (!state) {
    return (
      <main className="loading-screen">
        <span className="brand-mark spin">◒</span>
        {status === 'offline' ? (
          <>
            <TransientError message={room.error ?? 'Sunucuya bağlanılamadı.'}><p role="alert">{room.error ?? 'Sunucuya bağlanılamadı.'}</p></TransientError>
            <button className="secondary-button" onClick={onLeave}>
              {returnLabel}
            </button>
          </>
        ) : status === 'reconnecting' ? (
          <>
            <p role="status" aria-live="polite">Bağlantı kurulamadı, yeniden deneniyor…</p>
            <button className="secondary-button" onClick={onLeave}>{returnLabel}</button>
          </>
        ) : (
          <p>Odaya bağlanılıyor…</p>
        )}
      </main>
    )
  }

  const activeThemeStyle = privateRoom ? roomThemeStyle(previewTheme ? previewTheme.id : state.themeId, roomThemes) : undefined
  const hasAdminRoomBackground = state.adminBackgroundEnabled === true
  const adminRoomBackgroundStyle: CSSProperties | undefined = hasAdminRoomBackground ? {
    backgroundImage: `linear-gradient(rgba(5, 9, 17, ${state.isPublic ? '.12' : '.24'}), rgba(5, 9, 17, ${state.isPublic ? '.22' : '.4'})), url("/admin-room-background.jpg")`,
    backgroundSize: 'cover',
    backgroundPosition: 'center',
    backgroundAttachment: 'fixed',
  } : undefined
  const settingNotice = room.settingNotice && (
    <div className="room-setting-toast" role="status">
      {room.settingNotice.message}
      <button type="button" className="banner-dismiss" aria-label="Bildirimi kapat" title="Kapat" onClick={room.dismissSettingNotice}>×</button>
    </div>
  )
  const socialNotice = socialMessage && (
    <div className="banner" role="status">
      {socialMessage.text}
      <button type="button" className="banner-dismiss" aria-label="Bildirimi kapat" title="Kapat" onClick={() => setSocialMessage(null)}>×</button>
    </div>
  )
  const extensionNotice = room.timeExtensionNotice && (
    <div className="banner" role="status">
      {room.timeExtensionNotice.by} süreni 500 saniye uzattı.
      <button type="button" className="banner-dismiss" aria-label="Bildirimi kapat" title="Kapat" onClick={room.dismissTimeExtensionNotice}>×</button>
    </div>
  )
  const actionNotice = settingNotice || socialNotice || extensionNotice
  const socialErrorNotice = socialError && (
    <TransientError message={socialError} onDismiss={() => setSocialError(null)}>
      <div className="banner error" role="alert">{socialError}</div>
    </TransientError>
  )

  const fitPublicSeats = state.isPublic && state.seatsRequired && !state.listenerOnly && !state.isAdminControlRoom
  const listenerMembers = state.members.filter((member) => !member.isHiddenFromListeners && !isVoiceMember(state, member, serverNow))
  const listenerCount = listenerMembers.length + state.additionalListeners.length
  const voiceSeats = !isMeetingPoint && state.isPublic && state.seatsRequired && !state.listenerOnly && !state.cinemaMode && !state.karaokeMode && (
    <RoomSeats
      seatCount={state.microphoneSeats}
      members={cameraMembers}
      me={state.you}
      currentTime={serverNow}
      hideVoiceTimers={state.cardKind === 0}
      disabled={status !== 'online' || call.micBusy || Boolean(tabooActive)}
      onTakeSeat={room.takeSeat}
      onRemoveSeat={canManageSeats && state.ownerAccountId ? room.removeSeat : undefined}
      onSelectMember={setSelectedMemberId}
      privateRoom={isGroupRoom}
      videoStreams={isGroupRoom && cameraEnabled ? call.streams : undefined}
      localStream={isGroupRoom && cameraEnabled && call.cam ? call.localStream : null}
      speakingMembers={call.speakingMembers}
      roomLikes={room.roomLikes}
      roomGiftEffects={room.roomGiftEffects}
      likeCounts={state.memberLikeCounts}
      likedMemberConnectionIds={state.likedMemberConnectionIds}
      myAccountId={me?.accountId}
      reportedAccountIds={reportedAccountIds}
      communityRestrictionsEnabled={state.isPublic}
      locallyMutedAccountIds={state.isPublic ? localVoiceMutes.accountIds : undefined}
      onLikeMember={(connectionId) => { void room.likeMember(connectionId).catch(() => undefined) }}
      connected={status === 'online'}
    />
  )

  const roomThemeClass = state.isPublic ? publicRoomTheme(state.category, state.roomId)?.className : undefined
  const isMikrofonRoom = roomThemeClass === 'topic-microphone'
  const isListeningRoom = roomThemeClass === 'topic-listening'
  const isSupportRoom = roomThemeClass === 'topic-support-room'
  const isRelationshipsRoom = roomThemeClass === 'topic-relationships-room'

  return (
    <main className={`app-shell${fitPublicSeats ? ' public-seat-room' : ''}${state.roomId.toLowerCase() === GOLD_PARTY_ROOM_ID ? ' gold-party-room' : ''}${state.roomId.toLowerCase() === BI_KAHVE_ROOM_ID ? ' bi-kahve-room' : ''}${isMikrofonRoom ? ' mikrofon-sende-room' : ''}${isListeningRoom ? ' birlikte-dinle-room' : ''}${isSupportRoom ? ' biraz-dertleselim-room' : ''}${isRelationshipsRoom ? ' gonul-isleri-room' : ''}${roomGameActive ? ' room-game-active' : ''}${groupTwoPlayerGameActive ? ' room-group-two-player-game' : ''}${drawGuessActive ? ' room-drawguess-active' : ''}${hasAdminRoomBackground ? ' room-admin-background' : ''}${state.isPublic && hasAdminRoomBackground ? ' public-room-themed' : ''}`}
      ref={setRoomElement} style={adminRoomBackgroundStyle ?? activeThemeStyle} data-room-themed={activeThemeStyle || state.roomId.toLowerCase() === BI_KAHVE_ROOM_ID || isMikrofonRoom || isListeningRoom || isSupportRoom || isRelationshipsRoom ? '' : undefined}
      onTouchStart={(event) => {
        if (event.touches.length !== 1) { swipeStart.current = null; return }
        startSwipe(event.target, event.currentTarget, event.touches[0].clientX, event.touches[0].clientY)
      }}
      onTouchEnd={(event) => {
        if (event.touches.length || event.changedTouches.length !== 1) { swipeStart.current = null; return }
        finishSwipe(event.changedTouches[0].clientX, event.changedTouches[0].clientY)
      }}
      onTouchCancel={() => { swipeStart.current = null }}
      onMouseDown={(event) => { if (event.button === 0) startSwipe(event.target, event.currentTarget, event.clientX, event.clientY) }}
      onMouseUp={(event) => { if (event.button === 0) finishSwipe(event.clientX, event.clientY) }}
      data-room-one-to-one={state.isOneToOne ? '' : undefined} data-audit-room-id={state.roomId}>
      {status === 'online' && state.cardKind === 0 && state.dailyOwnerReturnUntil != null &&
        <OwnerReturnCountdown key={state.dailyOwnerReturnUntil} deadline={state.dailyOwnerReturnUntil} serverOffset={state.serverOffset} />}
      {hasAdminRoomBackground && activeThemeStyle && <div className="room-admin-theme-layer" aria-hidden="true" style={activeThemeStyle} />}
      <div className="room-toast-stack" aria-live="polite">
        {!showRoomSettings && !showGames && !colorTurnOpen && actionNotice}
        {socialFeaturesError && (
          <div>
            <TransientError message={socialFeaturesError}><div className="banner error" role="alert">Sosyal ayarlar alınamadı: {socialFeaturesError}</div></TransientError>
            <button type="button" className="secondary-button" onClick={refreshSocialFeatures}>Tekrar dene</button>
          </div>
        )}
        {!call.previewOpen && (call.error || room.error) && (
          <TransientError message={call.error || room.error} onDismiss={() => { call.clearError(); room.clearError() }}>
            <div className="banner error" role="alert">
              {displayErrorMessage(call.error || room.error || '')}
          </div></TransientError>
        )}
        {!showRoomSettings && !colorTurnOpen && socialErrorNotice}
        {reportedAccountsError && <p className="form-error small" role="alert">Rapor işaretleri yüklenemedi: {reportedAccountsError}</p>}
        {state.isPublic && localVoiceMutes.error && <p className="form-error small" role="alert">{localVoiceMutes.error}</p>}
      </div>
      <header className={`topbar${state.isPublic ? ' public-room-topbar' : ''}`}>
        <div className="brand room-brand">
          {!privateRoom && <span className="brand-mark">◒</span>}
          <span className={`live-dot ${status}`} role="img"
            aria-label={status === 'online' ? 'Bağlı' : status === 'offline' ? 'Bağlantı kesildi' : 'Bağlanıyor'} />
          {hasAdminRoomBackground && (
            <span className="room-admin-presence" role="img" aria-label="Oda yöneticisi odada" title="Oda yöneticisi odada">
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <path d="m3 8 5 4 4-7 4 7 5-4-2 12H5L3 8Z" fill="currentColor" stroke="none" />
                <path d="M5 22h14" />
              </svg>
            </span>
          )}
          <span className="room-header-name" title={state.name}>
            <span className="room-header-name-clip" ref={roomTitleViewport}>
              <span ref={roomTitleText} className={roomTitleOverflow ? 'room-header-name-scroll' : undefined}
                style={roomTitleOverflow ? {
                  '--room-title-distance': `${roomTitleOverflow}px`,
                  '--room-title-duration': `${Math.max(6, roomTitleOverflow / 20 + 3)}s`,
                } as CSSProperties : undefined}>{state.name}</span>
            </span>
            {pairRoomSecondsRemaining !== null && <span
              className={`pair-room-header-timer${pairRoomSecondsRemaining <= 300 ? ' urgent' : ''}`}
              role="timer" aria-label={`Oda süresine kalan ${Math.floor(pairRoomSecondsRemaining / 60)} dakika ${pairRoomSecondsRemaining % 60} saniye`}>
              {formatDailyGameTime(pairRoomSecondsRemaining * 1000)}
            </span>}
          </span>
        </div>
        <div className="top-actions">
          <GameFullscreenButton active={Boolean(gamesEnabled && (state.activeGame || pairTableActive))} onError={setSocialError} />
          {socialFeatures?.gold && room.walletBalance !== null && (
            <div className="room-wallet-balance" role="status" aria-label={goldCreditEffect
              ? `${room.walletBalance} altın bakiyesi. Hesaba ${goldCreditEffect.amount} altın eklendi`
              : `${room.walletBalance} altın bakiyesi`}>
              <span aria-hidden="true">🪙</span>
              <strong>{goldCreditEffect?.shown ?? room.walletBalance}</strong>
              {goldCreditEffect && <span key={goldCreditEffect.id} className="lobby-gold-credit-effect" aria-hidden="true">
                +{goldCreditEffect.remaining}
              </span>}
              <span className="room-wallet-label">altın</span>
            </div>
          )}
          <div className="notification-host" ref={notificationHostRef} />
          {privateRoom && state.canInvite && (
            <button type="button" className="ghost-button room-toolbar-icon" onClick={() => void openInvites()}
              data-audit-action="invite-open"
              aria-label={showInvitePanel ? 'Davet listesini kapat' : 'Arkadaş davet et'}
              title={showInvitePanel ? 'Davet listesini kapat' : 'Arkadaş davet et'} aria-expanded={showInvitePanel}>
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="9" cy="8" r="3" /><path d="M3 20v-1a6 6 0 0 1 12 0v1M18 8v6M15 11h6" />
              </svg>
            </button>
          )}
          {privateRoom && gamesEnabled && (canModerate || canPlayTruthOrDare) && (
            <button type="button" className="ghost-button room-toolbar-icon"
              aria-label="Oyunlar" title="Oyunlar" aria-expanded={showGames}
              aria-haspopup="dialog" aria-controls="room-games-panel" onClick={() => setShowGames(true)}>
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <path d="M7.5 8h9c2.2 0 3.6 1.4 4.1 3.5l.8 3.7c.5 2.2-1.6 3.6-3.3 2.3L15.5 16h-7l-2.6 1.5c-1.7 1.3-3.8-.1-3.3-2.3l.8-3.7C3.9 9.4 5.3 8 7.5 8Z" />
                <path d="M7 11v4m-2-2h4m7-.8h.01M18 14h.01" />
              </svg>
            </button>
          )}
          <button
            type="button"
            data-audit-action="room-settings-open"
            className="ghost-button room-toolbar-icon"
            aria-label="Oda ayarları"
            title="Oda ayarları"
            aria-expanded={showRoomSettings}
            aria-haspopup="dialog"
            aria-controls="room-settings-panel"
            onClick={() => { setPublicSeatDraft(null); setShowRoomSettings((open) => !open) }}
          >
            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="3" />
              <path d="m19.4 15 .1.1 1.4 1.1-1.4 2.4-1.7-.7a8 8 0 0 1-1.5.9l-.3 1.8h-2.8l-.3-1.8a8 8 0 0 1-1.5-.9l-1.7.7-1.4-2.4 1.4-1.1a7 7 0 0 1 0-1.8l-1.4-1.1 1.4-2.4 1.7.7a8 8 0 0 1 1.5-.9l.3-1.8h2.8l.3 1.8a8 8 0 0 1 1.5.9l1.7-.7 1.4 2.4-1.4 1.1a7 7 0 0 1 0 1.7Z" />
            </svg>
          </button>
          <button type="button" className="ghost-button room-toolbar-icon" onClick={leaveRoom}
            aria-label={returnToAdminRoom ? 'Yönetim odasına dön' : returnToAdmin ? 'Yönetim paneline dön' : 'Odadan ayrıl'}
            title={returnToAdminRoom ? 'Yönetim odasına dön' : returnToAdmin ? 'Yönetim paneline dön' : 'Odadan ayrıl'}>
            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <path d="M10 3H4v18h6M14 8l5 4-5 4M19 12H9" />
            </svg>
          </button>
        </div>
      </header>
      {previewTheme && !showRoomSettings && (
        <div className="room-theme-preview-banner" role="status">
          <span><strong>Oda teması önizlemesi</strong><small>Yalnızca sen görüyorsun; henüz kaydedilmedi.</small></span>
          <button type="button" className="secondary-button" onClick={() => setShowRoomSettings(true)}>
            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="m15 18-6-6 6-6" /><path d="M9 12h11" /></svg>
            Ayarlara dön
          </button>
          <button type="button" className="secondary-button" disabled={themeApplyBusy || previewTheme.id === state.themeId} onClick={() => void applyRoomTheme(previewTheme.id)} aria-label="Temayı uygula" title="Temayı uygula">
            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M5 4h12l3 3v13H4V4h1Z" /><path d="M8 4v6h8V4M8 20v-6h8v6" /></svg>
            {themeApplyBusy ? 'Kaydediliyor…' : 'Temayı uygula'}
          </button>
          <button type="button" className="ghost-button" onClick={() => setPreviewTheme(null)}>
            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M18 6 6 18M6 6l12 12" /></svg>
            Vazgeç
          </button>
        </div>
      )}
      {showRoomSettings && (
        <dialog
          ref={settingsDialogRef}
          className="room-settings-panel"
          id="room-settings-panel"
          aria-labelledby="room-settings-title"
          onClose={() => setShowRoomSettings(false)}
          onKeyDown={(event) => {
            if (event.key === 'Escape') setShowRoomSettings(false)
          }}
          onClick={(event) => {
            if (event.target !== event.currentTarget) return
            const bounds = event.currentTarget.getBoundingClientRect()
            if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom)
              setShowRoomSettings(false)
          }}
        >
          {actionNotice}
          <header className="room-settings-heading">
            <div>
              <p className="eyebrow">ODA AYARLARI</p>
              <h2 id="room-settings-title">Oda ayarları</h2>
              <p className="room-settings-description">Odada ne yapmak istediğini seç.</p>
            </div>
            <div className="room-settings-actions">
              {privateRoom && me?.accountId && socialFeatures?.['admin-room-requests'] !== false && (
                <button type="button" className="ghost-button room-toolbar-icon"
                  disabled={adminCallBusy || status !== 'online'} aria-label="Yöneticileri çağır"
                  title="Yöneticileri çağır" onClick={() => void callAdmins()}>
                  <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                    <circle cx="9" cy="8" r="3" /><path d="M3 20v-1a6 6 0 0 1 12 0v1M18 8v8m-4-4h8" />
                  </svg>
                </button>
              )}
              {privateRoom && canModerate && socialFeatures?.['room-lock'] && (
                <button type="button" className="ghost-button room-toolbar-icon"
                  disabled={roomLockBusy || status !== 'online'} aria-pressed={state.isLocked}
                  aria-label={state.isLocked ? 'Odanın kilidini aç' : 'Odayı kilitle'}
                  title={state.isLocked ? 'Odanın kilidini aç' : 'Odayı kilitle'}
                  onClick={() => void setRoomLock(!state.isLocked)}>
                  <RoomLockIcon locked={state.isLocked} />
                </button>
              )}
              {privateRoom && canModerate && socialFeatures?.['screen-share'] && <ScreenShareControl screen={screen} share={state.screenShare} me={state.you} connected={status === 'online'} />}
              <button type="button" className="ghost-button room-toolbar-icon" onClick={minimizeRoom} aria-label="Odayı küçült" title="Odayı küçült" data-audit-action="room-minimize">
                <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <rect x="3" y="4" width="18" height="16" rx="2" />
                  <path d="m8 10 4 4 4-4M12 14V7M8 17h8" />
                </svg>
              </button>
              <button type="button" className="ghost-button room-toolbar-icon" onClick={() => setShowRoomSettings(false)} aria-label="Oda ayarlarını kapat" title="Kapat" autoFocus>
                <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M5 5l14 14M19 5 5 19" />
                </svg>
              </button>
            </div>
          </header>
          {screen.error && <TransientError message={screen.error} onDismiss={screen.clearError}><p className="form-error" role="alert" onClick={screen.clearError}>{screen.error}</p></TransientError>}
          {socialError && <TransientError message={socialError} onDismiss={() => setSocialError(null)}><p className="form-error" role="alert" onClick={() => setSocialError(null)}>{socialError}</p></TransientError>}
          {state.ownerAccountId && canModerate && <>
            {pollSettingsError && <div><p className="form-error" role="alert">Anket ayarları alınamadı: {pollSettingsError}</p>
              <button type="button" className="secondary-button" onClick={() => setPollSettingsReload((value) => value + 1)}>Tekrar dene</button></div>}
            {pollSettings?.enabled && <RoomPollForm connected={status === 'online'} onCreate={async (question, options) => {
              await room.createRoomPoll(question, options)
              setShowRoomSettings(false)
              roomChatRef.current?.openForPoll()
            }} />}
          </>}
          {adminAccess?.isAdmin && (
            <button type="button" className="room-settings-choice"
              onClick={() => { setShowRoomSettings(false); setShowAdminPanel(true) }}>
              <span className="room-choice-icon" aria-hidden="true">⚙</span>
              <span><strong>Admin paneli</strong><small>Oda yönetimi ve diğer yönetici araçları</small></span>
            </button>
          )}
          {adminAccess?.isAdmin && (
            <button type="button" className="room-settings-choice" disabled={adminVisibilityBusy || status !== 'online'}
              aria-pressed={adminAccess.isInvisible === true}
              onClick={() => void toggleAdminVisibility()}>
              <span className="room-choice-icon" aria-hidden="true">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  {adminAccess.isInvisible
                    ? <><path d="M3 3l18 18" /><path d="M10.6 10.6a2 2 0 0 0 2.8 2.8" /><path d="M9.9 5.2A10.7 10.7 0 0 1 12 5c6.5 0 10 7 10 7a14 14 0 0 1-3 3.8M6.2 6.2C3.5 8 2 12 2 12s3.5 7 10 7a10 10 0 0 0 4-.8" /></>
                    : <><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" /><circle cx="12" cy="12" r="3" /></>}
                </svg>
              </span>
              <span><strong>Görünmez mod</strong><small>{adminAccess.isInvisible
                ? 'Açık · dinleyiciler listesinde görünmüyorsun'
                : 'Kapalı · odalarda görünürsün'}</small></span>
            </button>
          )}
          {me?.accountId && adminAccessError && <div><TransientError message={adminAccessError}><p className="form-error" role="alert">
            {adminAccessError}
          </p></TransientError><button type="button" className="secondary-button" onClick={() => setAdminAccessReload((value) => value + 1)}>Tekrar dene</button></div>}
          {state.roomId.toLowerCase() === GOLD_PARTY_ROOM_ID && canAccessAdminSection(adminAccess, 'public-rooms') &&
            <GoldWheelSettingsForm />}
          {canAdminSeats && state.seatsRequired && !state.listenerOnly && (
            <form className="room-settings-name-form" onSubmit={(event) => void savePublicSeats(event)}>
              <label htmlFor="public-room-seat-count">Koltuk sayısı</label>
              <div>
                <input id="public-room-seat-count" type="number" min={1} max={20} step={1} required
                  value={publicSeatDraft ?? state.microphoneSeats} onChange={(event) => setPublicSeatDraft(Number(event.target.value))}
                  disabled={publicSeatBusy || status !== 'online'} />
                <button className="secondary-button" disabled={publicSeatBusy || status !== 'online' || (publicSeatDraft ?? state.microphoneSeats) === state.microphoneSeats}>
                  {publicSeatBusy ? 'Kaydediliyor…' : 'Kaydet'}
                </button>
              </div>
            </form>
          )}
          {isGroupRoom && canManageSeats && state.seatsRequired && !state.listenerOnly && (
            <button type="button" className="room-settings-choice" aria-label="Koltuk ekle"
              disabled={seatAddBusy || status !== 'online' || state.microphoneSeats >= 20}
              onClick={() => void addRoomSeat()}>
              <span><strong>Koltuk ekle ＋</strong><small>{state.microphoneSeats} / 20 koltuk</small></span>
            </button>
          )}
          {canManageRoom && (
            <form className="room-settings-name-form" onSubmit={(event) => void renameRoom(event)}>
              <label htmlFor="room-name-setting">Oda adı</label>
              <div>
                <input id="room-name-setting" value={roomNameDraft} maxLength={60} required
                  onChange={(event) => setRoomNameDraft(event.target.value)} />
                <button className="secondary-button" disabled={roomNameBusy || status !== 'online' || roomNameDraft.trim() === state.name}>
                  {roomNameBusy ? 'Kaydediliyor…' : 'Kaydet'}
                </button>
              </div>
            </form>
          )}
          {state.isOneToOne && isOwner && (
            <button type="button" className="room-settings-choice" disabled={pairVisibilityBusy || status !== 'online'}
              aria-pressed={state.isPairVisible} onClick={() => void togglePairVisibility()}>
              <span className="room-choice-icon" aria-hidden="true">👁️</span>
              <span><strong>Oda görünürlüğü</strong><small>{state.isPairVisible
                ? 'Herkes görebilir; yalnızca iki üye katılabilir'
                : 'Yalnızca iki üye görebilir · herkese göstermek için seç'}</small></span>
            </button>
          )}
          {privateRoom && canModerate && roomThemes?.enabled && (
            <details className="room-theme-accordion">
              <summary>
                <span>Temalar</span>
                <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="m6 9 6 6 6-6" /></svg>
              </summary>
              {roomThemesError ? <div><TransientError message={roomThemesError}><p className="form-error" role="alert">Temalar yüklenemedi: {roomThemesError}</p></TransientError><button type="button" onClick={refreshRoomThemes}>Tekrar dene</button></div>
                : roomThemes ? <RoomThemePicker key={state.themeId ?? 'default'} currentId={state.themeId ?? null}
                  initialId={previewTheme ? previewTheme.id : state.themeId ?? null} catalog={roomThemes} connected={status === 'online'}
                  onPreview={(id) => setPreviewTheme({ id })} onShowRoom={() => setShowRoomSettings(false)} onApply={applyRoomTheme} />
                  : <p className="room-settings-description">Temalar yükleniyor…</p>}
            </details>
          )}
          {privateRoom && canManageRoom && youtubeEnabled && (
            <button className="room-settings-choice" disabled={activityBusy || status !== 'online'} onClick={() => void toggleYouTube()}>
              <span className="room-choice-icon youtube-choice-icon" aria-hidden="true">▶</span>
              <span><strong>YouTube</strong><small>{state.canUseYouTube ? 'Açık · kapatmak için seç' : 'Birlikte video izle'}</small></span>
            </button>
          )}
          {(isOwner || pairManager) && (
            <section className="room-settings-games" aria-labelledby="room-media-settings-title">
              <h3 id="room-media-settings-title">Medya ayarları</h3>
              <p className="room-settings-description">Kişi kartlarından kamera izni verebilir, mikrofon kilitliyken konuşmacılara ayrı ayrı mikrofon izni tanıyabilirsin. Kilidi yeniden açtığında bu izinler sıfırlanır.</p>
              <button type="button" className="room-settings-choice room-media-lock-choice"
                disabled={microphoneLockBusy || status !== 'online'}
                aria-pressed={state.microphoneLocked}
                aria-label={state.microphoneLocked ? 'Mikrofon kilidini aç' : 'Mikrofonları kapat ve kilitle'}
                onClick={() => void toggleMicrophoneLock()}>
                <span className="room-choice-icon media-microphone-icon" aria-hidden="true"><MemberActionIcon name={state.microphoneLocked ? 'microphone-off' : 'microphone'} /></span>
                <span>
                  <strong>Mikrofon kilidi</strong>
                  <small>{state.isOneToOne ? 'İki oda yöneticisi de kilitten etkilenmez' : state.microphoneLocked ? 'Kurucu ve izin verdikleri açabilir · yeniden kilitleyince izinler sıfırlanır' : 'Mikrofonları kilitle; kilitliyken kişilere ayrı ayrı izin verebilirsin'}</small>
                </span>
              </button>
              {cameraEnabled && <button type="button" className="room-settings-choice room-media-lock-choice"
                disabled={cameraLockBusy || status !== 'online'}
                aria-pressed={state.cameraLocked}
                aria-label={state.cameraLocked ? 'Kamera kilidini aç' : 'Kameraları kapat ve kilitle'}
                onClick={() => void toggleCameraLock()}>
                <span className="room-choice-icon media-camera-icon" aria-hidden="true">{state.cameraLocked ? '🔒' : '📹'}</span>
                <span>
                  <strong>Kamera kilidi</strong>
                  <small>{state.isOneToOne ? 'İki oda yöneticisi de kilitten etkilenmez' : state.cameraLocked ? 'Kurucunun kamerası açık kalır; diğer kameralar kapalıdır' : 'Kurucunun kamerası etkilenmeden diğer kameraları kilitle'}</small>
                </span>
              </button>}
            </section>
          )}
          {privateRoom && isOwner && state.isPublic && (
            <section className="room-settings-games" aria-label="Odadan çıkarılan kişiler">
              <button className="secondary-button" disabled={blockedBusy} onClick={() => blockedAccounts ? setBlockedAccounts(null) : void loadBlockedAccounts()}>
                {blockedAccounts ? 'Çıkarılanları gizle' : 'Çıkarılan kişileri göster'}
              </button>
              {blockedError && <TransientError message={blockedError}><p className="form-error">{blockedError}</p></TransientError>}
              {blockedAccounts && (blockedAccounts.length === 0
                ? <p>Odadan çıkarılan kimse yok.</p>
                : blockedAccounts.map((account) => (
                  <p key={account.accountId}>{account.displayName} <button className="secondary-button" disabled={blockedBusy} onClick={() => void unblockAccount(account.accountId)}>Engeli kaldır</button></p>
                )))}
            </section>
          )}
        </dialog>
      )}
      {showGames && privateRoom && gamesEnabled && (canModerate || canPlayTruthOrDare) && (
        <dialog ref={gamesDialogRef} className="room-settings-panel" id="room-games-panel" aria-labelledby="room-games-title"
          onClose={() => setShowGames(false)}
          onClick={(event) => {
            if (event.target !== event.currentTarget) return
            const bounds = event.currentTarget.getBoundingClientRect()
            if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom)
              setShowGames(false)
          }}>
          {actionNotice}
          <header className="room-settings-heading">
            <h2 id="room-games-title">Oyunlar</h2>
            <button type="button" className="ghost-button room-toolbar-icon" onClick={() => setShowGames(false)} aria-label="Oyunları kapat" title="Kapat" autoFocus>
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <path d="M5 5l14 14M19 5 5 19" />
              </svg>
            </button>
          </header>
          {room.gameVisibilityError && <div>
            <TransientError message={room.gameVisibilityError}><p className="form-error" role="alert">{room.gameVisibilityError}</p></TransientError>
            <button className="secondary-button" onClick={() => void refreshGameVisibility()}>Tekrar dene</button>
          </div>}
          {!room.gameVisibility && !room.gameVisibilityError && <p className="room-settings-description">Oyunlar yükleniyor…</p>}
          {room.gameVisibility && (!canModerate || displayedRoomGames.length === 0) &&
            !truthOrDareVisible && !(canPlayTruthOrDare && state.truthOrDareGameOpen) &&
            <p className="room-settings-description">Şu anda gösterilecek oyun yok.</p>}
          {canModerate && displayedRoomGames.map((game) => (
            <button
              key={game.id}
              className="room-settings-choice"
              data-audit-action={`game-${game.id}`}
              disabled={activityBusy || status !== 'online' || (canUseYouTube && !canManageRoom)}
              onClick={() => void selectGame(game.id)}
            >
              <span className="room-choice-icon game-choice-icon" aria-hidden="true"><GameIcon id={game.id} /></span>
              <span><strong>{game.name}</strong><small>{state.activeGame === game.id ? 'Odada oynanıyor' : game.description}</small></span>
            </button>
          ))}
          {(truthOrDareVisible || canPlayTruthOrDare && state.truthOrDareGameOpen) && (
            <button
              type="button"
              className="room-settings-choice"
              data-audit-action="game-truth-or-dare"
              disabled={status !== 'online'}
              onClick={() => {
                setShowGames(false)
                void room.setTruthOrDareGameOpen(!state.truthOrDareGameOpen).catch(() => undefined)
              }}
            >
              <span className="room-choice-icon game-choice-icon" aria-hidden="true">🍾</span>
              <span>
                <strong>Doğruluk Cesaretlik</strong>
                <small>{state.truthOrDareGameOpen ? 'Odada oynanıyor · oyunu kapat' : 'Sesli odadaki herkesle oyna'}</small>
              </span>
            </button>
          )}
          {canModerate && canUseYouTube && !canManageRoom && (
            <p className="room-settings-description">YouTube açıkken oyun seçimini oda yöneticisi veya moderatör yapabilir.</p>
          )}
        </dialog>
      )}
      {showSeatPrompt && state.isPublic && state.activeGame && !state.isOneToOne && (
        <dialog ref={seatPromptRef} className="room-settings-panel public-seat-prompt" id="public-seat-prompt"
          aria-labelledby="public-seat-prompt-title"
          onClose={() => setShowSeatPrompt(false)}
          onClick={(event) => {
            if (event.target !== event.currentTarget) return
            setShowSeatPrompt(false)
          }}>
          <header className="room-settings-heading">
            <h2 id="public-seat-prompt-title">Oyuncu koltuğu</h2>
            <button type="button" className="ghost-button" onClick={() => setShowSeatPrompt(false)} aria-label="Oturumu kapat">Kapat</button>
          </header>
          <p>{GAMES.find((game) => game.id === state.activeGame)?.name ?? 'Oyun'} başladı. {seatPromptCapacity} oyunculuk koltuklardan birine oturabilir veya izleyici olarak kalabilirsin.</p>
          <p className="room-settings-description">
            {state.publicGameParticipantAccountIds.length}/{seatPromptCapacity} koltuk dolu.
            {state.publicGameParticipantAccountIds.length >= seatPromptCapacity ? ' Koltuklar dolu; tüm sesli oyuncular izleyici olarak oyunu takip edebilir.' : ''}
          </p>
          <div className="public-seat-prompt-actions">
            {isGroupRoom && seatPromptCapacity === 2 && !me?.accountId ? (
              <p className="room-settings-description">Oyuna katılmak için üye hesabı gerekli.</p>
            ) : !me?.accountId || state.publicGameParticipantAccountIds.includes(me.accountId) ? (
              <button type="button" className="secondary-button" disabled={seatPromptBusy || status !== 'online'}
                onClick={() => void (async () => {
                  if (!me?.accountId) return
                  setSeatPromptBusy(true)
                  try { await room.setPublicGameParticipation(false); setShowSeatPrompt(false) }
                  finally { setSeatPromptBusy(false) }
                })()}>Koltuktan ayrıl</button>
            ) : (
              <button type="button" className="primary-button"
                disabled={seatPromptBusy || status !== 'online' || state.publicGameParticipantAccountIds.length >= seatPromptCapacity}
                onClick={() => void (async () => {
                  setSeatPromptBusy(true)
                  try { await room.setPublicGameParticipation(true); setShowSeatPrompt(false) }
                  finally { setSeatPromptBusy(false) }
                })()}>{state.publicGameParticipantAccountIds.length >= seatPromptCapacity ? 'Koltuklar dolu' : 'Otur'}</button>
            )}
            <button type="button" className="secondary-button" onClick={() => setShowSeatPrompt(false)}>İzle</button>
          </div>
        </dialog>
      )}
      {status === 'reconnecting' && <div className="banner" role="status" aria-live="polite">Bağlantı koptu, yeniden bağlanılıyor…</div>}
      {showAdminPanel && <div className="room-admin-panel-overlay">
        <Suspense fallback={<p role="status">Yönetim paneli yükleniyor...</p>}>
          <AdminPanel
            notificationHostRef={notificationHostRef}
            seasonPreview={adminSeasonPreview}
            onSeasonPreviewChange={setAdminSeasonPreview}
            onClose={() => { setAdminSeasonPreview(null); setShowAdminPanel(false) }}
            onEnterRoom={async (joinCode, _roomName, returnToAdminRoomCode, isAdminControlRoom) => {
              const entered = await onEnterRoom(
                joinCode, returnToAdminRoomCode ?? state.joinCode, isAdminControlRoom,
              )
              if (entered) setShowAdminPanel(false)
              return entered
            }}
          />
        </Suspense>
      </div>}
      {reportTarget && <ReportDialog name={reportTarget.displayName} busy={reportBusy} error={reportError}
        onSubmit={(reason) => void submitReport(reason)} onCancel={() => { setReportTarget(null); setReportError(null) }} />}
      {publicBanTarget && <dialog ref={publicBanDialogRef} className="room-settings-panel" aria-labelledby="public-ban-title"
        onCancel={(event) => { if (publicBanBusy) event.preventDefault(); else setPublicBanTarget(null) }}>
        <form className="public-ban-form" onSubmit={(event) => void banPublicMember(event)}>
          <h2 id="public-ban-title">Public oda engeli · {publicBanTarget.name}</h2>
          <p>Bu hesap odadan çıkarılır ve süre dolana kadar tüm public odalara giremez. Diğer hesaplar ve özel odalar etkilenmez.</p>
          <label htmlFor="public-ban-duration">Süre</label>
          <select id="public-ban-duration" value={publicBanDuration} disabled={publicBanBusy}
            onChange={(event) => setPublicBanDuration(event.target.value)}>
            {[1, 3, 6, 12].map((hours) => <option key={hours} value={hours}>{hours} saat</option>)}
            <option value="days">Gün olarak belirt</option>
          </select>
          {publicBanDuration === 'days' && <>
            <label htmlFor="public-ban-days">Gün sayısı</label>
            <input id="public-ban-days" type="text" inputMode="numeric" pattern="[0-9]+" required
              value={publicBanDays} disabled={publicBanBusy} onChange={(event) => setPublicBanDays(event.target.value)} />
          </>}
          <label htmlFor="public-ban-reason">Engelleme nedeni</label>
          <textarea id="public-ban-reason" minLength={5} maxLength={500} required value={publicBanReason}
            disabled={publicBanBusy} onChange={(event) => setPublicBanReason(event.target.value)} />
          {publicBanError && <TransientError message={publicBanError} onDismiss={() => setPublicBanError(null)}><p className="form-error" role="alert">{publicBanError}</p></TransientError>}
          <div className="private-call-actions">
            <button type="button" className="secondary-button" disabled={publicBanBusy} onClick={() => setPublicBanTarget(null)}>Vazgeç</button>
            <button type="submit" className="delete-room-button" disabled={publicBanBusy || status !== 'online' || publicBanReason.trim().length < 5}>
              {publicBanBusy ? 'Uygulanıyor…' : 'Çıkar ve engelle'}
            </button>
          </div>
        </form>
      </dialog>}
      {showInvitePanel && (
        <section className="room-invite-panel">
          <div className="room-invite-heading">
            <div>
              <p className="eyebrow">ÖZEL ODA</p>
              <h2>Arkadaşlarını davet et</h2>
            </div>
            <button className="ghost-button" onClick={() => setShowInvitePanel(false)}>Kapat</button>
          </div>
          {socialBusy === 'friends' ? (
            <p className="account-empty">Arkadaş listen yükleniyor…</p>
          ) : friends.length === 0 ? (
            <p className="account-empty">Henüz arkadaşın yok. Lobi bölümünden arkadaş ekleyebilirsin.</p>
          ) : (
            <div className="room-invite-list">
              {friends.map((friend) => (
                <div className="room-invite-row" key={friend.id}>
                  <strong>{friend.displayName}</strong>
                  <button
                    className="secondary-button"
                    disabled={socialBusy !== null || invitedFriendIds.includes(friend.id)}
                    onClick={() => void inviteFriend(friend)}
                  >
                    {invitedFriendIds.includes(friend.id) ? 'Davet edildi' : socialBusy === friend.id ? 'Gönderiliyor…' : 'Davet et'}
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      <div className={`room-main-flow${state.isAdminControlRoom ? ' admin-control-room-flow' : ''}`}>
      {canUseYouTube && (
        <section className="cinema-stage" aria-label={state.karaokeMode ? 'YouTube karaoke' : state.cinemaMode ? 'YouTube sineması' : 'YouTube oynatıcı'}>
          <div className="player-card">
            <Player
              item={current}
              playback={state.playback}
              serverOffset={state.serverOffset}
              onLocalChange={room.updatePlayback}
              onEnded={handleEnded}
              onCountdown={room.startCountdown}
              queueOnly={state.listenerOnly}
              songMode={state.isPublic && state.listenerOnly && !state.karaokeMode}
              karaokeMode={state.karaokeMode}
              karaokeVolume={karaokeVolume}
              canSeekForward={me?.accountId != null && current?.addedByAccountId === me.accountId}
              canRewind={adminAccess?.isAdmin === true}
              canSeek={Boolean(me?.isRoomOwner || me?.canInvite || me?.canKick || (!state.ownerAccountId && state.canManageCinema))}
              canPause={canControlPlayback}
              passiveYouTube={state.isPublic && !state.listenerOnly && !canControlPlayback}
              backgrounded={backgrounded}
            />
            {state.listenerOnly && current && <p className="playback-permissions">
              {adminAccess?.isAdmin
                ? 'Yönetici olarak şarkıyı geri sarabilirsin. İleri sarma şarkıyı listeye ekleyen kişiye açıktır.'
                : me?.accountId != null && current.addedByAccountId === me.accountId
                  ? 'Bu şarkıyı yalnızca ileri sarabilirsin. Geri sarma yalnızca yöneticilere açıktır.'
                  : 'Şarkıyı yalnızca listeye ekleyen kişi ileri, yöneticiler geri sarabilir.'}
            </p>}
            {!state.listenerOnly && current && <p className="playback-permissions">
              İleri ve geri sarmayı yalnızca kurucu ve moderatörler yapabilir.
            </p>}
            {room.countdown && <CountdownOverlay countdown={room.countdown} serverOffset={state.serverOffset} onDone={clearCountdown} />}
          </div>
          {(state.canManageCinema || canManageRoom) && (!privateRoom || state.isAdminControlRoom) && (
            <button type="button" className="secondary-button cinema-mode-toggle" disabled={activityBusy || status !== 'online'} onClick={() => void toggleCinemaMode()}>
              {state.cinemaMode ? 'Şarkı moduna geç' : 'Film moduna geç'}
            </button>
          )}
          {privateRoom && !state.isAdminControlRoom && <div className="karaoke-controls">
            {(state.canManageCinema || canManageRoom) && <label>
              Mod
              <select data-audit-action="player-mode" aria-label="Oynatıcı modu" disabled={activityBusy || status !== 'online'}
                value={state.karaokeMode ? 'karaoke' : state.cinemaMode ? 'cinema' : 'song'}
                onChange={(event) => void changePlayerMode(event.currentTarget.value as 'song' | 'cinema' | 'karaoke')}>
                {(songModeEnabled || (!state.cinemaMode && !state.karaokeMode)) &&
                  <option value="song">Şarkı modu</option>}
                {(cinemaModeEnabled || state.cinemaMode && !state.karaokeMode) &&
                  <option value="cinema">Film modu</option>}
                {(karaokeModeEnabled || state.karaokeMode) &&
                  <option value="karaoke">Karaoke modu</option>}
              </select>
            </label>}
            {state.karaokeMode && <>
              {(state.canManageCinema || canManageRoom) ? <label>
                Şarkıcı
                <select data-audit-action="singer-select" aria-label="Şarkıcı" disabled={activityBusy || status !== 'online'}
                  value={state.karaokeSingerConnectionId ?? ''} onChange={(event) => void changeKaraokeSinger(event.currentTarget.value)}>
                  <option value="">Şarkıcı seç</option>
                  {state.members.filter((member) => !member.isAdminMonitor).map((member) =>
                    <option key={member.connectionId} value={member.connectionId}>{member.displayName}</option>)}
                </select>
              </label> : <span>Şarkıcı: {state.members.find((member) => member.connectionId === state.karaokeSingerConnectionId)?.displayName ?? 'Henüz seçilmedi'}</span>}
              {!iosBrowser && <label>
                Kendi müzik sesin: %{karaokeVolume}
                <input type="range" data-audit-action="music-volume" min="0" max="100" value={karaokeVolume}
                  aria-label="Kendi müzik sesin" onChange={(event) => setKaraokeVolume(Number(event.currentTarget.value))} />
              </label>}
              <p>{iosBrowser
                ? 'iPhone tarayıcısı mikrofon açıkken müziği ahizeye yönlendirebilir. Yankıyı önlemek ve müziği rahat duymak için kulaklık bağla; ses tuşlarını kullan. Tarayıcı ses kaydırıcısı hoparlör yönünü kontrol edemez.'
                : 'Müzik sesi yalnızca senin cihazında değişir. Yankıyı önlemek için kulaklık kullan; şarkıcı mikrofonunda müzik bastırma ve otomatik ses yükseltme kapalıdır.'}</p>
              {state.isPublic && state.seatsRequired && <p>Konuşmak veya şarkı söylemek için bir koltuk seç.</p>}
            </>}
          </div>}
          {state.cinemaMode && flagGame === 'cinema' && (me?.isRoomOwner || me?.canKick) && (
            <button type="button" className="secondary-button cinema-flag-button"
              aria-label={flagStatus?.active && flagStatus.game === 'cinema' ? 'Sinema bayrağını kaldır' : 'Sinema bayrağı gönder'}
              title={flagStatus?.active && flagStatus.game === 'cinema' ? 'Sinema bayrağını kaldır' : 'Sinema bayrağı gönder'}
              disabled={cinemaFlagBusy || status !== 'online' ||
              flagStatus?.roomId !== state.roomId || flagStatus.game !== 'cinema' ||
              (!flagStatus.active && (state.isLocked || !current))}
              onClick={() => {
                const active = flagStatus?.active === true
                setCinemaFlagBusy(true)
                setSocialError(null)
                void (active ? room.cancelCinemaFlag() : room.postCinemaFlag())
                  .then(() => setFlagStatus({ roomId: state.roomId, game: 'cinema', active: !active, postedBy: me?.accountId ?? null }))
                  .catch((error: unknown) => setSocialError(error instanceof Error ? error.message : 'Sinema bayrağı değiştirilemedi.'))
                  .finally(() => setCinemaFlagBusy(false))
              }}>
              <MemberActionIcon name="report" />
            </button>
          )}
          {(state.cinemaMode || state.karaokeMode) && <CinemaSeats members={cameraMembers} seats={state.cinemaSeats} me={state.you} seatCount={state.cinemaSeatCount}
            isOneToOne={state.isOneToOne}
            currentTime={clockNow + state.serverOffset} disabled={status !== 'online'} founderCannotLeave={isOwner}
            hideVoiceTimers={state.cardKind === 0}
            onSelectSeat={room.selectCinemaSeat}
            onAddSeat={canManageSeats && state.ownerAccountId && !state.isOneToOne ? room.addCinemaSeat : undefined}
            onRemoveSeat={canManageSeats && state.ownerAccountId && !state.isOneToOne ? room.removeCinemaSeat : undefined}
            onSelectMember={setSelectedMemberId} videoStreams={cameraEnabled ? call.streams : undefined}
              localStream={cameraEnabled && call.cam ? call.localStream : null} speakingMembers={call.speakingMembers}
              roomGiftEffects={room.roomGiftEffects} reportedAccountIds={reportedAccountIds}
              locallyMutedAccountIds={state.isPublic ? localVoiceMutes.accountIds : undefined} />}
        </section>
      )}
      <ColorTurnScreen open={colorTurnOpen} onDismiss={() => setColorTurnHidden(true)}
        seats={<><RoomPeopleGrid
        members={cameraMembers}
        me={state.you}
        canKick={state.canKick || canAdminKick}
        onPublicBan={canAdminBan ? (connectionId, displayName) => {
          setPublicBanDuration('1'); setPublicBanDays(''); setPublicBanReason(''); setPublicBanError(null)
          setPublicBanTarget({ connectionId, name: displayName })
        } : undefined}
        isOwner={isOwner}
        isOneToOne={state.isOneToOne}
        onKick={(connectionId) => void kickMember(connectionId)}
        onMoveToListener={state.isPublic && state.seatsRequired ? (connectionId) => {
          void room.moveToListener(connectionId).catch((error: unknown) => setSocialError(error instanceof Error ? error.message : 'Kişi dinleyiciye indirilemedi.'))
        } : undefined}
        tabooPlayerIds={tabooActive ? state.tabooSelections.map((player) => player.connectionId) : undefined}
        tabooBlockedAccounts={tabooActive ? state.tabooBlockedAccounts : undefined}
        onRemoveTabooPlayer={tabooActive ? (connectionId, displayName) => {
          const message = isOwner
            ? `${displayName} oyundan çıkarılsın mı? Sen izin verene kadar yeniden katılamaz.`
            : `${displayName} oyundan çıkarılsın mı? Daha sonra tekrar katılabilir.`
          if (window.confirm(message)) void room.removeTabooPlayer(connectionId).catch((error: unknown) => setSocialError(error instanceof Error ? error.message : 'Oyuncu çıkarılamadı.'))
        } : undefined}
        onAllowTabooPlayer={tabooActive ? (connectionId) => {
          void room.allowTabooPlayer(connectionId).catch((error: unknown) => setSocialError(error instanceof Error ? error.message : 'Katılım izni verilemedi.'))
        } : undefined}
        showMicrophoneStatus
        listenerMemberIds={listenerMemberIds}
        canModerate={privateRoom && canModerate}
        onSetMuted={privateRoom ? (connectionId, muted) => void setMemberMuted(connectionId, muted) : undefined}
        mutingMemberId={mutingMemberId}
        onToggleModerator={(accountId, enabled) => void changeModerator(accountId, enabled)}
        onToggleCameraPermission={cameraEnabled ? (accountId, enabled) => {
          void setRoomCameraPermission(state.roomId, accountId, enabled).catch((error: unknown) => setSocialError(error instanceof Error ? error.message : 'Kamera izni değiştirilemedi.'))
        } : undefined}
        microphoneLocked={state.microphoneLocked}
        onToggleMicrophonePermission={(accountId, enabled) => {
          void room.setMicrophonePermission(accountId, enabled).catch((error: unknown) => setSocialError(error instanceof Error ? error.message : 'Mikrofon izni değiştirilemedi.'))
        }}
        videoStreams={privateRoom && cameraEnabled ? call.streams : undefined}
        localStream={privateRoom && cameraEnabled && call.cam ? call.localStream : null}
        speakingMembers={call.speakingMembers}
        onAddFriend={(accountId) => void addFriend(accountId)}
        friendRequestsEnabled={Boolean(socialFeatures?.['friend-requests'])}
        friendIds={friendIds}
        outgoingFriendIds={outgoingFriendIds}
        friendRequestBusy={friendRequestBusy}
        friendsLoaded={friendsLoaded}
        canReport={Boolean(localStorage.getItem(AUTH_TOKEN_KEY))}
        onReport={(accountId, displayName) => setReportTarget({ accountId, displayName })}
        reportedAccountIds={reportedAccountIds}
        communityRestrictionsEnabled={state.isPublic}
        onWithdrawReport={(accountId) => void withdrawReport(accountId)}
        onWithdrawOwnerReport={(accountId) => void withdrawOwnerReport(accountId)}
        reportWithdrawBusy={reportBusy}
        currentTime={clockNow + state.serverOffset}
        hideVoiceTimers={state.cardKind === 0}
        walletBalance={socialFeatures?.gold && !walletError ? room.walletBalance : null}
        memberTimeExtensionPrice={operationTariffs?.memberTimeExtension ?? null}
        myAccountId={me?.accountId}
        onExtendTime={(connectionId, displayName) => void extendMemberTime(connectionId, displayName)}
        extendingMemberId={extendingMemberId}
        canSendGifts={canSendGifts}
        gifts={gifts}
        giftError={giftError}
        walletError={walletError}
        onRetryGifts={() => setGiftRetry((retry) => retry + 1)}
        onRetryWallet={() => setWalletRetry((retry) => retry + 1)}
        onSendGift={(connectionId, gift, displayName) => void sendGift(connectionId, gift, displayName)}
        sendingGiftTo={sendingGiftTo}
        onSendGoldTip={(connectionId) => sendGoldTip(connectionId)}
        roomCards={roomRights?.cards}
        onSendRoomCard={(connectionId, displayName, day) => void sendRoomCardGift(connectionId, displayName, day)}
        sendingRoomCardTo={sendingRoomCardTo}
        visibleMembers={state.isOneToOne ? visibleRoomMembers : tabooActive
          ? visibleRoomMembers.filter((member) => (member.inTabooVoice || member.seatIndex != null) && !state.tabooSelections.some((player) => player.connectionId === member.connectionId))
          : state.isPublic && state.seatsRequired ? visibleRoomMembers.filter((member) => isGroupRoom && member.seatIndex == null && member.cam)
            : visibleRoomMembers.filter((member) => member.mic || member.cam || colorTurnOpen && isVoiceMember(state, member, serverNow))}
        cinemaSeats={canUseYouTube && (state.cinemaMode || state.karaokeMode) ? state.cinemaSeats : undefined}
        guests={listenerMembers}
        additionalGuests={state.additionalListeners}
        publicListenerGuests
        guestsOpen={showGuests}
        onCloseGuests={() => setShowGuests(false)}
        selectedMemberId={selectedMemberId}
        onSelectMember={setSelectedMemberId}
        locallyMutedAccountIds={state.isPublic ? localVoiceMutes.accountIds : undefined}
        onSetLocalMute={state.isPublic ? setLocalVoiceMute : undefined}
        roomLikes={room.roomLikes}
        roomGiftEffects={room.roomGiftEffects}
        likeCounts={state.memberLikeCounts}
        likedMemberConnectionIds={state.likedMemberConnectionIds}
        onLikeMember={(connectionId) => { void room.likeMember(connectionId).catch(() => undefined) }}
        connected={status === 'online'}
      />{colorTurnOpen && voiceSeats}</>}>
        {colorTurnActive && <>
          {colorTurnOpen && socialErrorNotice}
          {state.colorTurn
            ? <ColorTurnTable key={state.colorTurn.id} game={state.colorTurn} me={colorTurnAccountId}
                canManage={canManageColorTurn} connected={status === 'online'} serverOffset={state.serverOffset}
                onAction={room.playColorTurn} showHeading={false} members={visibleRoomMembers} />
            : <p className="account-empty" role="status">Renk Sırası masası yükleniyor…</p>}
          {canManageColorTurn && <button type="button" className="secondary-button color-turn-end-table"
            disabled={status !== 'online' || activityBusy} onClick={() => void selectGame(null)}>Masayı herkes için kapat</button>}
        </>}
      </ColorTurnScreen>
      {isMeetingPoint && <Suspense fallback={<p className="account-empty">Buluşma Noktası yükleniyor…</p>}><MeetingPointRoom
        members={state.members}
        me={state.you}
        meetingPoint={state.meetingPoint}
        currentTime={clockNow + state.serverOffset}
        connected={status === 'online'}
        walletBalance={room.walletBalance}
        onTakeSeat={room.takeSeat}
        onLeaveSeat={room.leaveSeat}
        onAnswerOwnership={room.answerMeetingPointOwnership}
        onOrderCoffee={room.orderMeetingPointCoffee}
        onRemoveMember={room.removeMeetingPointMemberFromTable}
      /></Suspense>}
      {!colorTurnOpen && voiceSeats}
      {state.roomId.toLowerCase() === GOLD_PARTY_ROOM_ID && state.goldWheel && (
        <GoldWheel bets={state.goldWheel.bets} leaderboard={state.goldWheel.leaderboard} participants={state.goldWheel.participants}
          enabled={status === 'online'} phase={state.goldWheel.phase} secondsRemaining={Math.max(0,
            Math.ceil((state.goldWheel.settings.bettingSeconds * 1000 - (Date.now() + state.serverOffset - state.goldWheel.startedAt)) / 1000))}
          rotation={state.goldWheel.rotation} multipliers={state.goldWheel.multipliers}
          winners={state.goldWheel.winners} recentResults={state.goldWheel.recentResultDetails ??
            state.goldWheel.recentResults.map((color) => ({ color, multiplier: null }))}
          settings={state.goldWheel.settings}
          onLoadLeaderboardAvatars={room.getGoldWheelLeaderboardAvatars}
          onLoadParticipantAvatars={room.getGoldWheelParticipantAvatars}
          spinSchedule={state.goldWheel.targetRotation === null ? undefined : {
            baseRotation: state.goldWheel.baseRotation, targetRotation: state.goldWheel.targetRotation,
            startAt: state.goldWheel.startedAt +
              (state.goldWheel.settings.bettingSeconds + state.goldWheel.settings.revealSeconds) * 1000,
            serverOffset: state.serverOffset,
          }}
          onBet={async (operationId, color, amount) => room.placeGoldWheelBet(state.goldWheel!.roundId, operationId, color, amount)} />
      )}

      <div className="room-content">
        <CallPanel call={call} members={cameraMembers} me={state.you} allowCamera={allowCamera} allowMicrophone={allowMicrophone}
          externalError={room.error} onDismissError={room.clearError}
          mutedPeerIds={mutedPeerIds}
          embedVideos={privateRoom && !(tabooActive && isGroupRoom && !canManageSeats) || state.isPublic && canUseYouTube && (state.cinemaMode || state.karaokeMode)}
          listenerMemberIds={listenerMemberIds}
          timeExtension={timeExtension} microphoneHint={microphoneLockedForMe ? 'Mikrofonlar oda kurucusu tarafından kilitlendi.' : state.listenerOnly ? 'Bu odada yalnızca dinleyici olarak bulunabilirsin.' : me?.isMuted ? 'Mikrofonun oda yöneticisi tarafından susturuldu.' : !me?.accountId && !state.isOneToOne ? 'Sese çıkmak için hesap veya misafir profili oluştur.' : undefined}
          leaveSeat={state.isPublic && !state.isOneToOne && state.seatsRequired && !state.listenerOnly && me?.seatIndex != null && !(isGroupRoom && isOwner) && (!tabooActive || !isOwner)
            ? { disabled: status !== 'online' || call.micBusy, onClick: room.leaveSeat }
            : undefined}
          communityControl={<button type="button" className="call-button room-community-toggle"
            aria-label={`Dinleyiciler: ${listenerCount} kişi`}
            aria-expanded={showGuests} aria-controls="room-participants-dialog" title="Dinleyicileri göster"
            onClick={() => setShowGuests((open) => !open)}>
            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="9" cy="8" r="3" /><path d="M3 21v-2a6 6 0 0 1 12 0v2M16 5a3 3 0 0 1 0 6M21 21v-2a6 6 0 0 0-3-5.2" />
            </svg>
            <span className="room-chat-count" aria-hidden="true">{listenerCount}</span>
          </button>}
          chatControl={roomElement ? <RoomChat chatRef={roomChatRef} messages={state.chat} me={state.you} onSend={room.sendChat} onEdit={room.editChat} onDelete={room.deleteChat} onReact={room.reactToChat} onTyping={room.setChatTyping} typingNames={room.typingNames} portalContainer={roomElement} unreadCount={room.unreadChatCount} onOpenChange={room.setChatOpen} onSelectMember={setSelectedMemberId} poll={room.roomPoll} serverOffset={state.serverOffset} connected={status === 'online'} canVote={Boolean(me?.accountId)} onVote={room.voteRoomPoll} canClosePoll={Boolean(canModerate)} onClosePoll={room.closeRoomPoll} reportedAccountIds={reportedAccountIds} reportedAccountsError={reportedAccountsError} reportedAccountsReady={reportedAccountsReady} /> : undefined} />
        {state.isAdminControlRoom && (adminAccess
          ? canAccessAdminSection(adminAccess, 'public-rooms')
            ? <AdminControlRoom isPrimaryAdmin={adminAccess.isPrimaryAdmin}
                canViewReports={canAccessAdminSection(adminAccess, 'reports')} onEnterRoom={onEnterRoom}
                controlRoomCode={state.joinCode} />
            : <p className="form-error" role="alert">Public oda yönetimi yetkin bulunmuyor.</p>
          : adminAccessError
            ? <div><p className="form-error" role="alert">{adminAccessError}</p>
                <button type="button" className="secondary-button" onClick={() => setAdminAccessReload((value) => value + 1)}>Tekrar dene</button></div>
            : <p className="account-empty">Yönetici yetkileri yükleniyor…</p>)}
        {!showRoomSettings && screen.error && <TransientError message={screen.error} onDismiss={screen.clearError}><p className="form-error" role="alert" onClick={screen.clearError}>{screen.error}</p></TransientError>}
        {privateRoom && state.screenShare && <ScreenSharePanel screen={screen} share={state.screenShare} me={state.you}
          name={state.members.find((member) => member.connectionId === state.screenShare?.connectionId)?.displayName ?? 'Bir kişi'}
          canModerate={canModerate} />}
        {colorTurnActive && (
          <button type="button" className="secondary-button" aria-expanded={colorTurnOpen}
            aria-controls="room-color-turn-screen" onClick={() => setColorTurnHidden(false)}>Renk Sırası masasını aç</button>
        )}
        {gamesEnabled && privateTeamGame && (Boolean(state.ownerAccountId) ||
          state.isPublic && privateTeamGame === 'pisti' || state.isOneToOne && privateTeamGame === 'pisti') && (
          <div className="private-team-game-room">
            {canModerate && privateTeamGame !== 'pisti' && <button type="button" className="secondary-button private-team-game-close"
              onClick={() => void selectGame(null)}>Oyunu kapat</button>}
            {!state.teamGame ? (
              <PrivateTeamGameLobby game={privateTeamGame}
                playerCount={state.isOneToOne ? Math.min(2, privateTeamPlayerCount) : privateTeamPlayerCount}
                members={state.members}
                isPublic={state.isPublic && !state.isOneToOne}
                publicGameParticipantAccountIds={state.publicGameParticipantAccountIds}
                onSetPublicGameParticipation={room.setPublicGameParticipation}
                canStart={privateTeamGame === 'pisti' && state.isOneToOne ||
                  !isGroupRoom && (canModerate || publicPistiPlayer) && !state.isOneToOne}
                connected={status === 'online'} onStart={() => void room.startTeamGame()}
                pairMode={state.isOneToOne} allowDirectPairPlay={privateTeamGame === 'pisti' && state.isOneToOne}
                pairQueue={state.teamGamePairQueue} myAccountId={me?.accountId}
                pairTable={state.teamGamePairTable?.game === privateTeamGame ? state.teamGamePairTable : null}
                onPairReady={(ready) => room.setTeamGamePairReady(privateTeamGame, ready)}
                onPairRematch={() => room.rematchTeamGamePairGame(privateTeamGame)}
                serverOffset={state.serverOffset}
                directPairMode={privateTeamGame === 'pisti' && state.isOneToOne ||
                  ['pisti', 'draw-guess', 'team-quiz'].includes(privateTeamGame) && state.isPublic}
                flexiblePisti={privateTeamGame === 'pisti' && state.isPublic && !state.isOneToOne}
                supportsThreePlayers={privateTeamGame === 'pisti' && isGroupRoom}
                autoStartPisti={privateTeamGame === 'pisti' && isGroupRoom}
                pistiStartAt={state.pistiStartAt}
                onPairConsent={(consent) => room.setPrivateTeamGamePairConsent(privateTeamGame, consent)}
                flagActive={okeyFlagActive}
                flagFee={operationTariffs?.okey101Flag ?? null}
                onPostFlag={!state.isPublic && !state.isOneToOne && (me?.isRoomOwner || me?.canKick)
                  ? (fee) => room.postTeamGameFlag(privateTeamGame, fee) : undefined}
                onCancelFlag={!state.isPublic && !state.isOneToOne && (me?.isRoomOwner || me?.canKick) ? room.cancelOkey101Flag : undefined}
                onClose={canModerate ? () => void selectGame(null) : undefined} />
            ) : state.teamGame.game === 'batak' ? (
              <BatakTable game={state.teamGame.state} members={state.members} myAccountId={me?.accountId}
                connected={status === 'online'} onBid={room.bidBatak} onChooseTrump={room.chooseBatakTrump}
                onPlayCard={room.playBatakCard} onAdvance={room.advanceBatakRound} />
            ) : state.teamGame.game === 'pisti' ? (
              <TeamPistiTable game={state.teamGame.state} members={state.members} myAccountId={me?.accountId}
                connected={status === 'online'} canStart={canModerate || publicPistiPlayer ||
                  state.isOneToOne && state.teamGamePairTable?.game !== 'pisti'}
                onPlay={room.playPistiCard}
                onNewGame={() => void room.startTeamGame()} />
            ) : state.teamGame.game === 'draw-guess' ? (
              <DrawGuessTable game={state.teamGame.state} members={state.members} myAccountId={me?.accountId}
                connected={status === 'online'} onStroke={room.addDrawingStroke} onClear={room.clearDrawing}
                onGuess={room.guessDrawing} />
            ) : state.teamGame.game === 'team-quiz' ? (
              <TeamQuizTable game={state.teamGame.state} members={state.members} myAccountId={me?.accountId}
                connected={status === 'online'} canAdvance={state.teamGame.state.turn === me?.accountId}
                onAnswer={room.answerTeamQuiz} onNext={room.advanceTeamQuiz} />
            ) : state.teamGame.game === 'team-ludo' ? (
              <TeamLudoTable game={state.teamGame.state} members={state.members} myAccountId={me?.accountId}
                connected={status === 'online'} onRoll={room.rollTeamLudo} onMove={room.moveTeamLudo} />
            ) : (
              <WordChainTable game={state.teamGame.state} members={state.members} myAccountId={me?.accountId}
                connected={status === 'online'} onSubmit={room.submitWordChain} />
            )}
          </div>
        )}
        {gamesEnabled && state.activeGame === 'element-parkour' && state.isOneToOne && (
          <CoopGame
            members={state.members}
            me={state.you}
            onPlayer={room.onGamePlayer}
            sendPlayer={room.sendGamePlayer}
            onClose={() => void selectGame(null)}
          />
        )}
        {gamesEnabled && pairGameLobbyActive && state.isOneToOne &&
          (state.activeGame === 'backgammon' || state.activeGame === 'memory-match') && (
          <PairGameLobby
            game={state.activeGame}
            members={state.members}
            myAccountId={me?.accountId ?? null}
            participantAccountIds={state.publicGameParticipantAccountIds}
            queue={state.pairGameQueue?.game === state.activeGame ? state.pairGameQueue : null}
            table={state.pairGameTable?.game === state.activeGame ? state.pairGameTable : null}
            waitingPlayers={state.pairGameWaitingPlayers ?? {}}
            availableGames={(['backgammon', 'memory-match'] as const).filter((game) =>
              state.activeGame === game || (room.gameVisibility?.[game] || state.testGameIds?.includes(game)) &&
              room.privateGamesRoomVisibility?.[game]?.pair === true)}
            connected={status === 'online'}
            onSelectGame={async (game) => selectGame(game)}
            onJoinSeat={room.setPublicGameParticipation}
            onStart={state.activeGame === 'backgammon' ? room.startBackgammon : room.startMemoryMatch}
            onStartLocal={state.activeGame === 'backgammon'
              ? () => room.startBackgammon(true) : () => room.startMemoryMatch(true)}
            onCancelQueue={() => room.cancelRoomPairGameQueue(state.activeGame as 'backgammon' | 'memory-match')}
            onReady={(ready) => room.setRoomPairGameReady(state.activeGame as 'backgammon' | 'memory-match', ready)}
            onRematch={() => room.rematchRoomPairGame(state.activeGame as 'backgammon' | 'memory-match')}
            serverOffset={state.serverOffset}
            friendRequestsEnabled={Boolean(socialFeatures?.['friend-requests'])}
            friendIds={friendIds}
            outgoingFriendIds={outgoingFriendIds}
            friendRequestBusy={friendRequestBusy}
            friendsLoaded={friendsLoaded}
            onAddFriend={(accountId) => void addFriend(accountId)}
            hidden={pairLobbyHidden || backgrounded}
            onClose={() => setPairLobbyHidden(true)}
          />
        )}
        {gamesEnabled && pairGameLobbyActive && pairLobbyHidden && (
          <button type="button" className="secondary-button"
            onClick={() => setPairLobbyHidden(false)}>Eşleşme ekranına dön</button>
        )}
        {groupTwoPlayerGameActive && isGroupTwoPlayerRoom && (state.activeGame === 'backgammon' || state.activeGame === 'memory-match') && (
          <GroupTournament game={state.activeGame} mode={state.groupTwoPlayerMode ?? null}
            tournament={state.tournament ?? null} members={state.members} myAccountId={me?.accountId ?? null}
            canManage={canManageRoom} connected={status === 'online'} serverOffset={state.serverOffset}
            inVoiceSeat={me?.seatIndex != null}
            pairInProgress={Boolean(state.backgammon && state.backgammon.winner === null || state.memoryMatch && !state.memoryMatch.finished)}
            onMode={room.setGroupTwoPlayerMode} onJoin={room.joinTournament} onPrepare={room.prepareTournament} onStart={room.startTournament}
            hidden={groupGameHidden}
            onDismiss={() => setGroupGameHidden(true)}
            onWatch={room.watchTournamentMatch} onRoll={room.tournamentRoll}
            onMove={room.tournamentMove} onFlip={room.tournamentFlip} />
        )}
        {gamesEnabled && !pairGameLobbyActive && (!isGroupTwoPlayerRoom || state.groupTwoPlayerMode === 'pair') && state.activeGame === 'backgammon' && (state.isOneToOne || state.isPublic) && (
          <Backgammon
            game={state.backgammon}
            groupOverlay={groupOverlayGame === 'backgammon'}
            hidden={groupOverlayGame === 'backgammon' && groupGameHidden}
            members={state.members}
            myAccountId={me?.accountId}
            isPublic={state.isPublic}
            requireParticipationToStart={isGroupRoom}
            pairMode={state.isOneToOne}
            pairGameQueue={state.pairGameQueue?.game === 'backgammon' ? state.pairGameQueue : null}
            pairGameTable={state.pairGameTable?.game === 'backgammon' ? state.pairGameTable : null}
            publicGameParticipantAccountIds={state.publicGameParticipantAccountIds}
            friendRequestsEnabled={Boolean(socialFeatures?.['friend-requests'])}
            friendIds={friendIds}
            outgoingFriendIds={outgoingFriendIds}
            friendRequestBusy={friendRequestBusy}
            friendsLoaded={friendsLoaded}
            onAddFriend={(accountId) => void addFriend(accountId)}
            connected={status === 'online'}
            onStart={room.startBackgammon}
            onStartLocal={() => room.startBackgammon(true)}
            onSetPublicGameParticipation={room.setPublicGameParticipation}
            onCancelQueue={() => room.cancelRoomPairGameQueue('backgammon')}
            onRoll={room.rollBackgammon}
            onMove={room.moveBackgammon}
            onClose={groupOverlayGame === 'backgammon' ? () => setGroupGameHidden(true) : state.isPublic ? undefined : () => void selectGame(null)}
          />
        )}
        {groupOverlayGame && groupGameHidden && <button type="button" className="secondary-button"
          onClick={() => setGroupGameHidden(false)}>{groupOverlayGame === 'backgammon' ? 'Tavlaya dön' : 'Eşini Bul’a dön'}</button>}
        {gamesEnabled && !pairGameLobbyActive && (!isGroupTwoPlayerRoom || state.groupTwoPlayerMode === 'pair') && state.activeGame === 'memory-match' && (state.isOneToOne || state.isPublic) && (
          <MemoryMatch
            game={state.memoryMatch}
            groupOverlay={groupOverlayGame === 'memory-match'}
            hidden={groupOverlayGame === 'memory-match' && groupGameHidden}
            members={state.members}
            myAccountId={me?.accountId}
            isPublic={state.isPublic}
            requireParticipationToStart={isGroupRoom}
            pairMode={state.isOneToOne}
            pairGameQueue={state.pairGameQueue?.game === 'memory-match' ? state.pairGameQueue : null}
            pairGameTable={state.pairGameTable?.game === 'memory-match' ? state.pairGameTable : null}
            publicGameParticipantAccountIds={state.publicGameParticipantAccountIds}
            friendRequestsEnabled={Boolean(socialFeatures?.['friend-requests'])}
            friendIds={friendIds}
            outgoingFriendIds={outgoingFriendIds}
            friendRequestBusy={friendRequestBusy}
            friendsLoaded={friendsLoaded}
            onAddFriend={(accountId) => void addFriend(accountId)}
            connected={status === 'online'}
            onStart={room.startMemoryMatch}
            onStartLocal={() => room.startMemoryMatch(true)}
            onSetPublicGameParticipation={room.setPublicGameParticipation}
            onCancelQueue={() => room.cancelRoomPairGameQueue('memory-match')}
            onFlip={room.flipMemoryCard}
            onExpire={room.expireMemoryMatchRound}
            serverOffset={state.serverOffset}
            onClose={groupOverlayGame === 'memory-match' ? () => setGroupGameHidden(true) : state.isPublic ? undefined : () => void selectGame(null)}
          />
        )}
        {gamesEnabled && state.activeGame === 'okey101' && Boolean(state.ownerAccountId || state.isPublic) && !state.isOneToOne && (
          <Okey101Game
            game={state.okey101}
            members={state.members}
            myAccountId={me?.accountId}
            isPublic={state.isPublic}
            publicGameParticipantAccountIds={state.publicGameParticipantAccountIds}
            canStart={Boolean(me?.isHost || me?.isRoomOwner || me?.canKick)}
            matchFee={operationTariffs?.okey101Match ?? null}
            connected={status === 'online'}
            onStart={room.startOkey101}
            onSetPublicGameParticipation={room.setPublicGameParticipation}
            onDraw={room.drawOkey101FromStock}
            onTakeDiscard={room.takeOkey101Discard}
            onOpen={room.openOkey101}
            onPlayMeld={room.playOkey101Meld}
            onAddToMeld={room.addOkey101ToMeld}
            onDiscard={room.discardOkey101}
            onAdvance={room.advanceOkey101Round}
            onPostFlag={!state.isPublic && !state.isOneToOne && (me?.isRoomOwner || me?.canKick)
              ? (fee) => room.postTeamGameFlag('okey101', fee) : undefined}
            onCancelFlag={!state.isPublic && !state.isOneToOne && (me?.isRoomOwner || me?.canKick)
              ? room.cancelOkey101Flag : undefined}
            flagFee={operationTariffs?.okey101Flag ?? null}
            flagActive={okeyFlagActive}
            onClose={!state.isPublic && Boolean(me?.isHost || me?.isRoomOwner || me?.canKick) ? () => void selectGame(null) : undefined}
          />
        )}
        {gamesEnabled && state.isOneToOne && showPairOkey && (
          <Okey101Game
            game={state.okey101Table}
            members={state.members}
            myAccountId={me?.accountId}
            isPublic={false}
            canStart={false}
            matchFee={operationTariffs?.okey101Match ?? null}
            pairQueue={state.okey101PairQueue}
            onPairConsent={room.setOkey101PairConsent}
            crossRoom
            connected={status === 'online'}
            onStart={room.startOkey101}
            onDraw={room.drawOkey101TableFromStock}
            onTakeDiscard={room.takeOkey101TableDiscard}
            onOpen={room.openOkey101Table}
            onPlayMeld={room.playOkey101TableMeld}
            onAddToMeld={room.addOkey101TableToMeld}
            onDiscard={room.discardOkey101Table}
            onAdvance={room.advanceOkey101TableRound}
            mutedOpponentIds={mutedOpponents}
            onToggleOpponentMute={tablePeers ? (accountId) => setMutedOpponents((current) =>
              current.includes(accountId) ? current.filter((id) => id !== accountId) : [...current, accountId]) : undefined}
            onClose={() => void closePairOkey()}
            onDismiss={() => { room.dismissOkey101Table(); setShowPairOkey(false) }}
          />
        )}
        {gamesEnabled && state.activeGame === 'taboo' && (
          <TabooGame
            state={state.taboo}
            members={state.members}
            selections={state.tabooSelections}
            me={state.you}
            serverOffset={state.serverOffset}
            isOneToOne={state.isOneToOne}
            blocked={Boolean(me?.accountId && state.tabooBlockedAccounts.includes(me.accountId))}
            connected={status === 'online'}
            canManage={canManageRoom}
            onStart={room.startTaboo}
            onSelectTeam={room.selectTabooTeam}
            onLeaveTaboo={room.leaveTaboo}
            onSelectMember={setSelectedMemberId}
            onCorrect={room.tabooCorrect}
            onSkip={room.tabooSkip}
            onBuzz={room.tabooBuzz}
            onEndTurn={room.tabooEndTurn}
            onEndGame={room.endTaboo}
            onSetPaused={room.setTabooPaused}
            onClose={privateRoom && (state.isOneToOne || canManageRoom || me?.isHost) ? () => void selectGame(null) : undefined}
            speakingMembers={call.speakingMembers}
          />
        )}
        {canUseYouTube && (
          <section className="room-activity" aria-label="YouTube">
            {current && (
              <div className="now-row">
                <div>
                  <p className="eyebrow">ŞİMDİ OYNATILIYOR</p>
                  <h2>{current.title}</h2>
                </div>
                <div className="now-playing-actions">
                  <button
                    type="button"
                    className="playlist-icon-button now-playing-add-button"
                    title="Şarkıyı playlist'e ekle"
                    aria-label="Çalan şarkıyı playlist'e ekle"
                    onClick={() => { setShowPlaylistLibrary(true); setPlaylistAddOpen(true) }}
                  >
                    <span aria-hidden="true">＋</span>
                  </button>
                  {(!state.listenerOnly || (me?.accountId != null && current.addedByAccountId === me.accountId)) && <button className="ghost-button" onClick={() => next(current.id)}>
                    Sonraki ⏭
                  </button>}
                </div>
              </div>
            )}

            {showPlaylistLibrary && (
              <PlaylistLibrary
                roomId={state.roomId}
                roomPlaylistsEnabled={!state.isPublic && state.isOneToOne}
                canPlayPlaylists={state.isOneToOne || (state.isPublic && state.ownerAccountId != null && me?.accountId === state.ownerAccountId)}
                current={current}
                addCurrentOpen={playlistAddOpen}
                onCloseAddCurrent={() => setPlaylistAddOpen(false)}
                onClose={() => { setShowPlaylistLibrary(false); setPlaylistAddOpen(false) }}
                onQueueTrack={async (url) => {
                  const item = await addQueueItem(url)
                  if (!item) throw new Error('Oda sunucusuyla bağlantı kurulamadı.')
                  return item
                }}
                onQueuePlaylistTrack={async (url, playlistId, trackId) => {
                  const item = await room.addPlaylistTrack(url, playlistId, trackId)
                  if (!item) throw new Error('Oda sunucusuyla bağlantı kurulamadı.')
                  return item
                }}
                onPlayItem={room.playPlaylistItem}
              />
            )}

            {canSearchYouTube && (showYouTubeSearch ? (
              <YouTubeSearch
                onAdd={addQueueItem}
                onPlayNow={async (result) => await playYouTubeNow(result.videoId, result.title, result.channelTitle)}
                onClose={() => setShowYouTubeSearch(false)}
                queueOnly={state.listenerOnly}
              />
            ) : (
              <button className="search-open-button" onClick={() => setShowYouTubeSearch(true)}>
                ▶ <span>YouTube'da video ara</span>
              </button>
            ))}

            <div className="section-heading">
              <h2>
                Sıra <span>{state.queue.length}</span>
              </h2>
              <button
                type="button"
                className="ghost-button"
                aria-expanded={showPlaylistLibrary}
                onClick={() => { setShowPlaylistLibrary((visible) => !visible); setPlaylistAddOpen(false) }}
              >
                {showPlaylistLibrary ? 'Playlistleri gizle' : 'Playlistler'}
              </button>
            </div>
            <Queue queue={state.queue} currentId={state.playback.itemId} onPlay={room.playItem} onRemove={room.removeFromQueue} queueOnly={state.listenerOnly} />
          </section>
        )}
      </div>
      </div>
      <TruthOrDareGame
        open={Boolean(state.truthOrDareGameOpen && gamesEnabled && canPlayTruthOrDare && !backgrounded)}
        participants={state.members.filter((member) => !member.isAdminMonitor && isVoiceMember(state, member, serverNow))}
        bottle={state.truthOrDareBottle ?? null}
        connected={status === 'online'}
        onSpin={room.spinTruthOrDareBottle}
        onClose={() => void room.setTruthOrDareGameOpen(false).catch(() => undefined)}
      />
      {showPairExpiryPrompt && state.isOneToOne && state.pairRoomExpiresAt != null && pairRoomSecondsRemaining !== null &&
        pairRoomSecondsRemaining > 0 && (
        <div className="pair-room-expiry-backdrop">
          <section className="pair-room-expiry-prompt" role="alertdialog" aria-modal="true"
            aria-labelledby="pair-room-expiry-title" aria-describedby="pair-room-expiry-description">
            <h2 id="pair-room-expiry-title">İkili oda süresi dolmak üzere</h2>
            <p id="pair-room-expiry-description">
              Odanın kapanmasına {Math.floor(pairRoomSecondsRemaining / 60)} dakika {pairRoomSecondsRemaining % 60} saniye kaldı.
              Devam etmek için süreyi uzatabilirsin.
            </p>
            {pairExpiryExtensionError && <p className="pair-room-expiry-error" role="alert">{pairExpiryExtensionError}</p>}
            {!pairRoomDurations && <p>Uzatma seçenekleri yükleniyor…</p>}
            {pairRoomDurations && (
              <div className="pair-room-expiry-options">
                {(['short', 'long'] as const).map((optionId) => {
                  const option = pairRoomDurations[optionId]
                  const price = socialFeatures?.gold ? option.price : 0
                  return <button key={optionId} type="button" className="primary-button"
                    disabled={status !== 'online' || !me?.accountId || !socialFeatures || pairExpiryExtensionBusy}
                    onClick={() => void extendPairRoom(optionId, option)}>
                    {pairExpiryExtensionBusy ? 'Uzatılıyor…' : `${option.hours} saat · ${price} altın`}
                  </button>
                })}
                {!me?.accountId && <small>Süre uzatmak için hesapla oturum açmalısın.</small>}
              </div>
            )}
            <button type="button" className="secondary-button"
              disabled={pairExpiryExtensionBusy}
              onClick={() => {
                setPairExpiryPromptDismissed(state.pairRoomExpiresAt ?? null)
              }}>
              Şimdilik uzatma
            </button>
          </section>
        </div>
      )}
    </main>
  )
}
