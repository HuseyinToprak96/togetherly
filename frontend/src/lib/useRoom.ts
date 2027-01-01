import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react'
import { HttpError, HubConnectionBuilder, HubConnectionState, LogLevel, type HubConnection } from '@microsoft/signalr'
import { API_BASE, AUTH_TOKEN_KEY, ApiError, deviceHubUrl, errorMessage, getCurrentAccount, getGameVisibility, getPrivateGamesRoomVisibility, getMyLikeCount, getOperationTariffs } from './api'
import { PRIVATE_TEAM_GAME_IDS, type GameVisibility, type PrivateGamesRoomVisibility, type PrivateTeamGameId } from './games'
import type { BackgammonState, ChatMessage, Countdown, GamePlayerState, GamePlayerUpdate, GoldWheelColor, GoldWheelState, Member, MeetingPointView, MemoryMatchState, Okey101Color, Okey101PairQueue, Okey101State, Playback, QueueItem, RoomGiftEffect, RoomLikeEffect, RoomListener, RoomPoll, RoomPollPersonal, RoomSnapshot, ScreenShare, TabooState, TeamGamePairQueue, TeamGameState, TruthOrDareBottleView } from './types'
import { roomChatUnreadReducer } from './roomChatUnread'
import { MEETING_POINT_OWNER_PRICE } from './meetingPoint'
import { goldWheelNextRefreshDelay } from './goldWheel'
import { useTypingState } from './useTyping'
import { applyMemberLikeState, getCachedProfileLikes, getWatchedMemberLikes, hasMemberLikesTransport, loadProfileLikes,
  sendLikeOnce, subscribeProfileLikes, updateProfileLikes, updateWatchedMemberLikes, type MemberLikeState, type WatchedLikes } from './roomLikes'
import { applyRoomGift } from './roomGifts'
import type { ColorTurnMove, ColorTurnView } from './types'

export type ConnectionStatus = 'connecting' | 'online' | 'reconnecting' | 'offline'
export type SignalHandler = (from: string, payload: SignalPayload) => void
export type SignalPayload = { description?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit }
export type ScreenSignalPayload = SignalPayload & { ready?: boolean }
export type ScreenSignalHandler = (from: string, shareId: string, payload: ScreenSignalPayload) => void
export type GamePlayerHandler = (state: GamePlayerState) => void

type RoomState = Omit<RoomSnapshot, 'serverTime'> & { serverOffset: number; memberLikeRevisions: Record<string, number> }
type RoomActivity = Pick<RoomSnapshot, 'canUseYouTube' | 'activeGame' | 'playback' | 'backgammon' | 'memoryMatch' | 'okey101'>

export function useRoom(code: string, displayName: string, forceVisibleAdmin = false) {
  const { names: typingNames, update: updateTyping, clear: clearTyping } = useTypingState()
  const [room, setRoom] = useState<RoomState | null>(null)
  const [roomLikes, setRoomLikes] = useState<RoomLikeEffect[]>([])
  const [roomGiftEffects, setRoomGiftEffects] = useState<RoomGiftEffect[]>([])
  const [roomPoll, setRoomPoll] = useState<RoomPollPersonal | null>(null)
  const [hiddenPeerConnectionIds, setHiddenPeerConnectionIds] = useState<string[]>([])
  const [walletBalance, setWalletBalance] = useState<number | null>(null)
  const [gameVisibility, setGameVisibility] = useState<GameVisibility | null>(null)
  const [privateGamesRoomVisibility, setPrivateGamesRoomVisibility] = useState<PrivateGamesRoomVisibility | null>(null)
  const [gameVisibilityError, setGameVisibilityError] = useState<string | null>(null)
  const [status, setStatus] = useState<ConnectionStatus>('connecting')
  const [error, setError] = useState<string | null>(null)
  const [countdown, setCountdown] = useState<Countdown | null>(null)
  const [roomDeleted, setRoomDeleted] = useState(false)
  const [roomRemoved, setRoomRemoved] = useState(false)
  const [roomSessionReplaced, setRoomSessionReplaced] = useState(false)
  const [roomClosed, setRoomClosed] = useState(false)
  const [roomExpired, setRoomExpired] = useState(false)
  const [voiceExpiryVersion, setVoiceExpiryVersion] = useState(0)
  const [notice, setNotice] = useState<
    { kind: 'setting'; message: string } | { kind: 'extension'; by: string } | { kind: 'social'; text: string } | null
  >(null)
  const settingNotice = notice?.kind === 'setting' ? notice : undefined
  const timeExtensionNotice = notice?.kind === 'extension' ? notice : null
  const socialMessage = notice?.kind === 'social' ? notice : null
  const [unreadChatCount, updateUnreadChatCount] = useReducer(roomChatUnreadReducer, 0)
  const chatOpen = useRef(false)
  const connectionRef = useRef<HubConnection | null>(null)
  const leavingRef = useRef(false)
  const timeExtensionOperation = useRef<string | null>(null)
  const memberTimeExtensionOperations = useRef(new Map<string, string>())
  const pendingMemberLikes = useRef(new Set<string>())
  const signalHandlers = useRef(new Set<SignalHandler>())
  const screenSignalHandlers = useRef(new Set<ScreenSignalHandler>())
  const screenShareRef = useRef<ScreenShare | null>(null)
  const gamePlayerHandlers = useRef(new Set<GamePlayerHandler>())
  const roomRef = useRef<RoomState | null>(null)
  const visibilityRequest = useRef(0)

  const refreshGameVisibility = useCallback(async () => {
    const requestId = ++visibilityRequest.current
    setGameVisibility(null)
    setPrivateGamesRoomVisibility(null)
    setGameVisibilityError(null)
    try {
      const [visibility, roomVisibility] = await Promise.all([getGameVisibility(), getPrivateGamesRoomVisibility()])
      if (requestId === visibilityRequest.current) {
        setGameVisibility(visibility)
        setPrivateGamesRoomVisibility(roomVisibility)
      }
    } catch (e) {
      if (requestId === visibilityRequest.current)
        setGameVisibilityError(e instanceof Error ? e.message : 'Oyun ayarları alınamadı.')
    }
  }, [])

  useEffect(() => {
    roomRef.current = room
  }, [room])

  useEffect(() => {
    let cancelled = false
    let terminal = false
    let hasJoined = false
    let joining = false
    let restarting = false
    let restartTimer: number | undefined
    let meetingPointTimer: number | undefined
    let goldWheelTimer: number | undefined
    let goldWheelGeneration = 0
    const sessionToken = localStorage.getItem(AUTH_TOKEN_KEY)
    const canReconnect = () => !cancelled && !terminal && !leavingRef.current &&
      localStorage.getItem(AUTH_TOKEN_KEY) === sessionToken
    let listenersDuringJoin: RoomListener[] | null = null
    let hiddenPeersDuringJoin = new Set<string>()
    let cinemaSeatsDuringJoin: Record<string, number> | null = null
    let cinemaSeatCountDuringJoin: number | null = null
    let cinemaModeDuringJoin: boolean | null = null
    let karaokeDuringJoin: { karaokeMode: boolean; karaokeSingerConnectionId: string | null } | null = null
    const getKaraokeDuringJoin = () => karaokeDuringJoin
    let microphoneLockDuringJoin: boolean | null = null
    let cameraLockDuringJoin: boolean | null = null
    let ownerReturnDuringJoin: number | null | undefined
    let giftsDuringJoin: RoomGiftEffect[] = []
    const colorTurnDuringJoin: { activity?: RoomActivity; view?: ColorTurnView } = {}
    const getColorTurnDuringJoin = () => colorTurnDuringJoin
    const memberAccounts = new Map<string, string>()
    let myConnectionId: string | null = null
    let pollVersion = 0
    const visibilityRef = visibilityRequest
    const connection = new HubConnectionBuilder()
      .withUrl(deviceHubUrl(`${API_BASE}/hubs/room`), { accessTokenFactory: () => localStorage.getItem(AUTH_TOKEN_KEY) ?? '' })
      .withAutomaticReconnect([0, 1000, 3000, 5000, 10000, 20000])
      .configureLogging(LogLevel.Warning)
      .build()
    connection.on('accessBlocked', (detail: string) =>
      window.dispatchEvent(new CustomEvent('togetherly:access-blocked', { detail })))
    connectionRef.current = connection

    const update = (fn: (r: RoomState) => RoomState) => setRoom((r) => (r ? fn(r) : r))
    connection.on('roomPollChanged', (poll: RoomPoll | null) => {
      pollVersion++
      setRoomPoll((current) => poll
        ? { poll, myVote: current?.poll?.id === poll.id ? current.myVote : null }
        : null)
    })
    connection.on('roomPollSettingsChanged', () => window.dispatchEvent(new Event('togetherly:room-poll-settings-changed')))
    connection.on('truthOrDareBottleSpun', (spin: TruthOrDareBottleView) =>
      update((r) => ({ ...r, truthOrDareBottle: spin })))
    connection.on('truthOrDareGameOpenChanged', (open: boolean) =>
      update((r) => ({ ...r, truthOrDareGameOpen: open })))
    const refreshLikes = async (targetConnectionId: string | null = null) => {
      try {
        let states: MemberLikeState[]
        if (sessionToken && hasMemberLikesTransport(sessionToken)) {
          const results = await Promise.allSettled([...memberAccounts.entries()]
            .filter(([id]) => id !== myConnectionId && (targetConnectionId === null || id === targetConnectionId))
            .map(async ([connectionId, accountId]) => {
              const state = await getWatchedMemberLikes(accountId, sessionToken)
              return state ? { ...state, connectionId } : null
            }))
          const failed = results.find((result): result is PromiseRejectedResult => result.status === 'rejected')
          if (failed && canReconnect()) setError(errorMessage(failed.reason))
          states = results.flatMap((result) => result.status === 'fulfilled' && result.value ? [result.value] : [])
        } else {
          states = await connection.invoke<MemberLikeState[]>('GetMemberLikeStates', targetConnectionId)
        }
        if (!canReconnect()) return
        if (sessionToken) for (const state of states) {
          const accountId = memberAccounts.get(state.connectionId)
          if (accountId) updateProfileLikes(accountId, sessionToken, state.likeCount, state.revision)
        }
        update((room) => states.reduce(applyMemberLikeState, room))
      } catch (e) {
        if (canReconnect()) setError(errorMessage(e))
      }
    }
    const applyMyProfileLikes = () => {
      if (!sessionToken || !myConnectionId) return
      const accountId = memberAccounts.get(myConnectionId)
      const cached = accountId ? getCachedProfileLikes(accountId, sessionToken) : null
      if (cached?.count == null) return
      const count = cached.count
      const connectionId = myConnectionId
      update((room) => applyMemberLikeState(room, {
        connectionId, likeCount: count, revision: cached.revision, isLiked: false,
      }))
    }
    const unsubscribeProfileLikes = subscribeProfileLikes(applyMyProfileLikes)
    const onLikesReady = () => { if (hasJoined && !joining) void refreshLikes() }
    const onWatchedLikes = (event: Event) => {
      const { accountId, ...state } = (event as CustomEvent<WatchedLikes & { accountId: string }>).detail
      update((room) => room.members.filter((member) => member.accountId?.toLowerCase() === accountId.toLowerCase())
        .reduce((current, member) => applyMemberLikeState(current, {
          ...state, connectionId: member.connectionId,
          isLiked: state.isLiked || current.likedMemberConnectionIds.includes(member.connectionId),
        }), room))
    }
    window.addEventListener('togetherly:member-likes-ready', onLikesReady)
    window.addEventListener('togetherly:member-likes-changed', onWatchedLikes)
    const announceSetting = (message: string) => setNotice({ kind: 'setting', message })
    connection.on('roomSettingChanged', (message: string) => announceSetting(message))
    connection.on('memberJoined', (m: Member) => {
      if (m.accountId) memberAccounts.set(m.connectionId, m.accountId)
      update((r) => ({ ...r, members: [...r.members.filter((x) => x.connectionId !== m.connectionId), m] }))
      if (hasJoined && !joining) void refreshLikes(m.connectionId)
    })
    connection.on('signalPeerJoined', (id: string) => {
      hiddenPeersDuringJoin.add(id)
      setHiddenPeerConnectionIds((ids) => ids.includes(id) ? ids : [...ids, id])
    })
    connection.on('roomNameChanged', (name: string) => {
      update((r) => ({ ...r, name }))
      announceSetting(`Oda adı ${name} olarak değiştirildi.`)
    })
    connection.on('roomThemeChanged', (themeId: string | null) => {
      update((r) => ({ ...r, themeId }))
      announceSetting('Oda teması değiştirildi.')
    })
    connection.on('roomAdminBackgroundChanged', (enabled: boolean) => update((r) => ({ ...r, adminBackgroundEnabled: enabled })))
    connection.on('roomVisibilityChanged', (isPairVisible: boolean) => {
      update((r) => ({ ...r, isPairVisible }))
      announceSetting(isPairVisible ? 'İkili oda herkesin görmesine açıldı.' : 'İkili oda herkesin görmesine kapatıldı.')
    })
    connection.on('roomThemeCatalogChanged', () => window.dispatchEvent(new Event('togetherly:room-themes-changed')))
    connection.on('roomOwnerChanged', (ownerAccountId: string | null) => {
      if (joining) ownerReturnDuringJoin = null
      update((r) => ({ ...r, ownerAccountId, dailyOwnerReturnUntil: null }))
    })
    connection.on('dailyOwnerReturnChanged', (dailyOwnerReturnUntil: number | null) => {
      if (joining) ownerReturnDuringJoin = dailyOwnerReturnUntil
      update((r) => ({ ...r, dailyOwnerReturnUntil }))
    })
    connection.on('cardRoomExpiryChanged', (cardRoomExpiresAt: number) => update((r) => ({ ...r, cardRoomExpiresAt })))
    connection.on('memberUpdated', (m: Member) => update((r) => ({
      ...r,
      members: r.members.map((x) => (x.connectionId === m.connectionId ? m : x)),
      ...(r.cardKind === 0 && m.connectionId === r.you ? { canInvite: Boolean(m.canInvite), canKick: Boolean(m.canKick) } : {}),
    })))
    connection.on('memberLeft', (id: string) => {
      memberAccounts.delete(id)
      hiddenPeersDuringJoin.delete(id)
      giftsDuringJoin = giftsDuringJoin.filter((gift) => gift.targetConnectionId !== id)
      setRoomGiftEffects((gifts) => gifts.filter((gift) => gift.targetConnectionId !== id))
      setHiddenPeerConnectionIds((ids) => ids.filter((peerId) => peerId !== id))
      update((r) => ({ ...r, members: r.members.filter((x) => x.connectionId !== id) }))
    })
    connection.on('roomListenersChanged', (additionalListeners: RoomListener[]) => {
      listenersDuringJoin = additionalListeners
      update((r) => ({ ...r, additionalListeners }))
    })
    connection.on('cinemaSeatsChanged', (cinemaSeats: Record<string, number>) => {
      cinemaSeatsDuringJoin = cinemaSeats
      update((r) => ({ ...r, cinemaSeats }))
    })
    connection.on('cinemaSeatCountChanged', (cinemaSeatCount: number) => {
      cinemaSeatCountDuringJoin = cinemaSeatCount
      update((r) => ({ ...r, cinemaSeatCount }))
      announceSetting('Sinema koltukları değiştirildi.')
    })
    connection.on('cinemaModeChanged', (cinemaMode: boolean) => {
      cinemaModeDuringJoin = cinemaMode
      update((r) => ({ ...r, cinemaMode }))
      announceSetting(cinemaMode ? 'Film modu açıldı.' : 'Film modu kapatıldı.')
    })
    connection.on('karaokeChanged', (karaokeMode: boolean, karaokeSingerConnectionId: string | null) => {
      karaokeDuringJoin = { karaokeMode, karaokeSingerConnectionId }
      update((r) => ({ ...r, karaokeMode, karaokeSingerConnectionId, cinemaMode: karaokeMode || r.cinemaMode }))
    })
    connection.on('microphoneLockChanged', (microphoneLocked: boolean) => {
      microphoneLockDuringJoin = microphoneLocked
      update((r) => ({ ...r, microphoneLocked }))
      announceSetting(microphoneLocked ? 'Mikrofonlar kilitlendi.' : 'Mikrofon kilidi açıldı.')
    })
    connection.on('cameraLockChanged', (cameraLocked: boolean) => {
      cameraLockDuringJoin = cameraLocked
      update((r) => ({ ...r, cameraLocked }))
      announceSetting(cameraLocked ? 'Kameralar kilitlendi.' : 'Kamera kilidi açıldı.')
    })
    connection.on('queue', (queue: QueueItem[]) => update((r) => ({ ...r, queue })))
    connection.on('currentItem', (currentItem: QueueItem | null) => update((r) => ({ ...r, currentItem })))
    connection.on('playback', (playback: Playback) => update((r) => ({ ...r, playback })))
    connection.on('chat', (message: ChatMessage) => {
      update((r) => ({ ...r, chat: [...r.chat.slice(-199), message] }))
      updateUnreadChatCount({
        type: 'message', message, ownConnectionId: connection.connectionId,
        visible: chatOpen.current && document.visibilityState === 'visible' && document.hasFocus(),
      })
    })
    connection.on('chatEdited', (message: ChatMessage) => {
      update((r) => ({ ...r, chat: r.chat.map((item) => item.id === message.id
        ? message
        : item.replyToMessageId === message.id && message.isDeleted
          ? { ...item, replyToText: message.text || 'Mesaj silindi' }
          : item) }))
    })
    connection.on('chatDeleted', (messageId: string) => {
      update((r) => ({ ...r, chat: r.chat.map((item) => item.id === messageId
        ? { ...item, isDeleted: true, text: '' }
        : item.replyToMessageId === messageId
          ? { ...item, replyToText: 'Mesaj silindi' }
          : item) }))
    })
    connection.on('chatReactions', (messageId: string, reactions: Record<string, string> | null) => {
      update((r) => ({ ...r, chat: r.chat.map((item) => item.id === messageId ? { ...item, reactions } : item) }))
    })
    connection.on('roomTyping', (id: string, name: string, active: boolean) => updateTyping(id, name, active))
    connection.on('walletBalanceChanged', (balance: number) => setWalletBalance(balance))
    connection.on('countdown', (c: Countdown) => setCountdown(c))
    connection.on('signal', (from: string, payload: SignalPayload) => signalHandlers.current.forEach((h) => h(from, payload)))
    connection.on('screenSignal', (from: string, shareId: string, payload: ScreenSignalPayload) =>
      screenSignalHandlers.current.forEach((handler) => handler(from, shareId, payload)))
    connection.on('screenShareChanged', (screenShare: ScreenShare | null) => {
      screenShareRef.current = screenShare
      update((r) => ({ ...r, screenShare }))
      announceSetting(screenShare ? 'Ekran paylaşımı başlatıldı.' : 'Ekran paylaşımı sona erdi.')
    })
    connection.on('gamePlayer', (player: GamePlayerState) => gamePlayerHandlers.current.forEach((handler) => handler(player)))
    connection.on('roomDeleted', () => { terminal = true; setRoomDeleted(true) })
    connection.on('roomClosed', () => {
      terminal = true
      setRoomClosed(true)
      updateUnreadChatCount({ type: 'read' })
      if (!leavingRef.current) void connection.stop()
    })
    connection.on('memberExpired', () => {
      terminal = true
      setRoomExpired(true)
      updateUnreadChatCount({ type: 'read' })
      void connection.stop()
    })
    connection.on('voiceExpired', () => setVoiceExpiryVersion((version) => version + 1))
    connection.on('memberTimeExtended', (by: string) => setNotice({ kind: 'extension', by }))
    connection.on('removedFromRoom', () => {
      terminal = true
      setRoomRemoved(true)
      updateUnreadChatCount({ type: 'read' })
      void connection.stop()
    })
    connection.on('roomSessionReplaced', () => {
      terminal = true
      setRoomSessionReplaced(true)
      updateUnreadChatCount({ type: 'read' })
      void connection.stop()
    })
    connection.on('permissionsChanged', (accountId: string, canInvite: boolean, canKick: boolean) => {
      update((r) => {
        const members = r.members.map((member) => member.accountId === accountId ? { ...member, canInvite, canKick } : member)
        const me = members.find((member) => member.connectionId === r.you)
        return { ...r, members, canInvite: me?.canInvite ?? r.canInvite, canKick: me?.canKick ?? r.canKick }
      })
      announceSetting('Oda yönetici yetkileri değiştirildi.')
    })
    connection.on('roomActivityChanged', (activity: RoomActivity) => {
      if (joining) {
        colorTurnDuringJoin.activity = activity
        if (activity.activeGame !== 'renk-sirasi') colorTurnDuringJoin.view = undefined
      }
      update((r) => ({ ...r, ...activity,
        colorTurn: activity.activeGame === 'renk-sirasi' ? r.colorTurn : null,
        pistiStartAt: r.activeGame === activity.activeGame ? r.pistiStartAt : null,
        publicGameParticipantAccountIds: r.activeGame === activity.activeGame ? r.publicGameParticipantAccountIds : [],
        groupTwoPlayerMode: r.activeGame === activity.activeGame ? r.groupTwoPlayerMode : null,
        tournament: r.activeGame === activity.activeGame ? r.tournament : null,
        teamGame: r.activeGame === activity.activeGame ? r.teamGame : null,
        teamGamePairQueue: r.activeGame === activity.activeGame ? r.teamGamePairQueue : null,
        teamGameTablePeerConnectionIds: r.activeGame === activity.activeGame ? r.teamGameTablePeerConnectionIds : [],
        teamGameTablePeers: r.activeGame === activity.activeGame ? r.teamGameTablePeers : [],
        pairGameQueue: r.activeGame === activity.activeGame ? r.pairGameQueue : null,
        pairGameTable: r.activeGame === activity.activeGame ? r.pairGameTable : null,
        pairGameTablePeerConnectionIds: r.activeGame === activity.activeGame ? r.pairGameTablePeerConnectionIds : [],
        pairGameTablePeers: r.activeGame === activity.activeGame ? r.pairGameTablePeers : [],
      }))
      announceSetting(activity.canUseYouTube ? 'YouTube açıldı.' : activity.activeGame ? 'Oda oyunu değiştirildi.' : 'Oda etkinliği kapatıldı.')
    })
    connection.on('roomTestGamesChanged', (testGameIds: RoomSnapshot['testGameIds']) =>
      update((r) => ({ ...r, testGameIds: testGameIds ?? [] })))
    connection.on('pairRoomExpiryChanged', (pairRoomExpiresAt: number) =>
      update((r) => ({ ...r, pairRoomExpiresAt })))
    connection.on('roomLockChanged', (isLocked: boolean) => {
      update((r) => ({ ...r, isLocked }))
      announceSetting(isLocked ? 'Oda kilitlendi.' : 'Oda kilidi açıldı.')
    })
    connection.on('backgammonChanged', (backgammon: BackgammonState) => update((r) => ({ ...r, backgammon })))
    connection.on('groupTwoPlayerModeChanged', (mode: RoomSnapshot['groupTwoPlayerMode']) =>
      update((r) => ({ ...r, groupTwoPlayerMode: mode, tournament: null, backgammon: null, memoryMatch: null })))
    connection.on('tournamentChanged', (tournament: RoomSnapshot['tournament']) =>
      update((r) => ({ ...r, tournament })))
    connection.on('roomLike', (like: RoomLikeEffect) => {
      const targetAccountId = memberAccounts.get(like.targetConnectionId)
      if (targetAccountId && sessionToken) {
        updateProfileLikes(targetAccountId, sessionToken, like.likeCount, like.revision)
        const myAccountId = myConnectionId ? memberAccounts.get(myConnectionId) : undefined
        updateWatchedMemberLikes(targetAccountId, sessionToken, like.likeCount, like.revision,
          Boolean(myAccountId && myAccountId.toLowerCase() === like.likerAccountId?.toLowerCase()))
      }
      setRoomLikes((current) => [...current, like])
      update((r) => {
        const liker = r.members.find((member) => member.connectionId === r.you)
        const isCurrentMember = liker?.accountId
          ? liker.accountId.toLowerCase() === like.likerAccountId?.toLowerCase()
          : like.likerConnectionId === r.you
        return applyMemberLikeState(r, {
          connectionId: like.targetConnectionId, likeCount: like.likeCount, revision: like.revision,
          isLiked: isCurrentMember ? like.isLiked : r.likedMemberConnectionIds.includes(like.targetConnectionId),
        })
      })
      if (hasJoined && !joining && (!sessionToken || !hasMemberLikesTransport(sessionToken))) void refreshLikes(like.targetConnectionId)
      window.setTimeout(() => setRoomLikes((current) => current.filter((item) => item.id !== like.id)), 2000)
    })
    connection.on('roomGiftReceived', (gift: RoomGiftEffect) => {
      if (joining) giftsDuringJoin = applyRoomGift(giftsDuringJoin, gift)
      setRoomGiftEffects((current) => applyRoomGift(current, gift))
    })
    connection.on('publicGameParticipantsChanged', (publicGameParticipantAccountIds: string[]) =>
      update((r) => ({ ...r, publicGameParticipantAccountIds })))
    connection.on('pistiStartAtChanged', (pistiStartAt: number | null) =>
      update((r) => ({ ...r, pistiStartAt })))
    connection.on('memoryMatchChanged', (memoryMatch: MemoryMatchState) => update((r) => ({ ...r, memoryMatch })))
    connection.on('okey101Changed', (okey101: Okey101State) => update((r) => ({ ...r, okey101 })))
    connection.on('okey101TableChanged', (okey101: Okey101State, peerConnectionIds: string[] = [], peers?: RoomSnapshot['okey101TablePeers']) => {
      update((r) => ({ ...r, okey101Table: okey101, okey101PairQueue: null, okey101TablePeerConnectionIds: peerConnectionIds, okey101TablePeers: peers }))
    })
    connection.on('okey101FlagsChanged', () => window.dispatchEvent(new Event('togetherly:okey101-flags-changed')))
    connection.on('okey101PairConsentChanged', (okey101PairQueue: Okey101PairQueue | null) =>
      update((r) => ({ ...r, okey101PairQueue })))
    connection.on('tabooChanged', (taboo: TabooState | null) => update((r) => ({ ...r, taboo })))
    connection.on('colorTurnChanged', (colorTurn: ColorTurnView) => {
      if (joining) colorTurnDuringJoin.view = colorTurn
      update((r) => r.activeGame === 'renk-sirasi' ? { ...r, colorTurn } : r)
    })
    connection.on('teamGameChanged', (teamGame: TeamGameState | null, peerConnectionIds: string[] = [], peers?: RoomSnapshot['teamGameTablePeers']) =>
      update((r) => ({ ...r, teamGame, teamGameTablePeerConnectionIds: peerConnectionIds, teamGameTablePeers: peers })))
    connection.on('teamGamePairConsentChanged', (teamGamePairQueue: TeamGamePairQueue | null) =>
      update((r) => ({ ...r, teamGamePairQueue })))
    connection.on('teamGamePairTableChanged', (
      teamGamePairTable: RoomSnapshot['teamGamePairTable'],
      peerConnectionIds: string[] = [],
      peers: RoomSnapshot['teamGameTablePeers'] = [],
    ) => update((r) => ({ ...r, teamGamePairTable, teamGameTablePeerConnectionIds: peerConnectionIds,
      teamGameTablePeers: peers })))
    connection.on('pairGameQueueChanged', (pairGameQueue: RoomSnapshot['pairGameQueue']) =>
      update((r) => ({ ...r, pairGameQueue })))
    connection.on('pairGameTableChanged', (
      pairGameTable: RoomSnapshot['pairGameTable'],
      peerConnectionIds: string[] = [],
      peers: RoomSnapshot['pairGameTablePeers'] = [],
    ) => update((r) => ({ ...r, pairGameTable, pairGameTablePeerConnectionIds: peerConnectionIds,
      pairGameTablePeers: peers })))
    connection.on('pairGameWaitingPlayersChanged', (pairGameWaitingPlayers: RoomSnapshot['pairGameWaitingPlayers']) =>
      update((r) => ({ ...r, pairGameWaitingPlayers })))
    connection.on('tabooSelectionsChanged', (tabooSelections: RoomSnapshot['tabooSelections']) => update((r) => ({ ...r, tabooSelections })))
    connection.on('tabooBlockedAccountsChanged', (tabooBlockedAccounts: string[]) => update((r) => ({ ...r, tabooBlockedAccounts })))
    connection.on('gameVisibilityChanged', () => void refreshGameVisibility())
    connection.on('avatarRemoved', (avatarId: string) =>
      window.dispatchEvent(new CustomEvent('togetherly:avatar-removed', { detail: avatarId })))
    connection.on('avatarSettingsChanged', () => window.dispatchEvent(new Event('togetherly:avatar-settings-refresh')))
    connection.on('seatCountChanged', (microphoneSeats: number) => {
      update((r) => ({ ...r, microphoneSeats }))
      announceSetting('Ses koltukları değiştirildi.')
    })
    connection.on('microphoneModeChanged', (seatsRequired: boolean, members: Member[]) =>
      update((r) => ({ ...r, seatsRequired, members })))
    connection.on('meetingPointChanged', (meetingPoint: MeetingPointView) =>
      update((r) => ({ ...r, meetingPoint })))
    connection.on('goldWheelUpdated', () => {
      if (connection.state === HubConnectionState.Connected)
        void connection.invoke<GoldWheelState>('GetGoldWheelState')
          .then((goldWheel) => update((r) => r.goldWheel && r.goldWheel.serverTime > goldWheel.serverTime ? r : { ...r, goldWheel }))
          .catch((e: unknown) => { if (canReconnect()) setError(errorMessage(e)) })
    })

    const join = async () => {
      if (!canReconnect()) {
        if (!cancelled) void connection.stop()
        return
      }
      hiddenPeersDuringJoin = new Set()
      setHiddenPeerConnectionIds([])
      clearTyping()
      listenersDuringJoin = null
      cinemaSeatsDuringJoin = null
      cinemaSeatCountDuringJoin = null
      cinemaModeDuringJoin = null
      karaokeDuringJoin = null
      microphoneLockDuringJoin = null
      cameraLockDuringJoin = null
      ownerReturnDuringJoin = undefined
      giftsDuringJoin = []
      colorTurnDuringJoin.activity = colorTurnDuringJoin.view = undefined
      setRoomGiftEffects([])
      joining = true
      setRoomPoll(null)
      const snapshot = await connection.invoke<RoomSnapshot>('JoinRoom', code, displayName, null, forceVisibleAdmin)
      if (!canReconnect()) return
      window.clearTimeout(goldWheelTimer)
      const wheelGeneration = ++goldWheelGeneration
      if (snapshot.roomId === 'c0000000-0000-0000-0000-000000000008') {
        snapshot.goldWheel = await connection.invoke<GoldWheelState>('GetGoldWheelState')
        const scheduleGoldWheel = (goldWheel: GoldWheelState) => {
          if (!canReconnect() || wheelGeneration !== goldWheelGeneration) return
          goldWheelTimer = window.setTimeout(() => void refreshGoldWheel(),
            goldWheelNextRefreshDelay(goldWheel, goldWheel.serverTime))
        }
        const refreshGoldWheel = async () => {
          if (!canReconnect() || wheelGeneration !== goldWheelGeneration) return
          if (connection.state !== HubConnectionState.Connected) {
            goldWheelTimer = window.setTimeout(() => void refreshGoldWheel(), 1000)
            return
          }
          try {
            const goldWheel = await connection.invoke<GoldWheelState>('GetGoldWheelState')
            if (!canReconnect() || wheelGeneration !== goldWheelGeneration) return
            update((r) => r.goldWheel && r.goldWheel.serverTime > goldWheel.serverTime ? r : { ...r, goldWheel })
            scheduleGoldWheel(goldWheel)
          } catch (e: unknown) {
            if (canReconnect() && wheelGeneration === goldWheelGeneration) {
              setError(errorMessage(e))
              goldWheelTimer = window.setTimeout(() => void refreshGoldWheel(), 1000)
            }
          }
        }
        scheduleGoldWheel(snapshot.goldWheel)
      }
      if (snapshot.roomId === 'c0000000-0000-0000-0000-000000000007') {
        window.clearTimeout(meetingPointTimer)
        snapshot.meetingPoint = await connection.invoke<MeetingPointView>('GetMeetingPointState')
      }
      memberAccounts.clear()
      for (const member of snapshot.members) if (member.accountId) memberAccounts.set(member.connectionId, member.accountId)
      myConnectionId = snapshot.you
      const myAccountId = memberAccounts.get(snapshot.you)
      if (myAccountId && sessionToken) void loadProfileLikes(myAccountId, sessionToken, getMyLikeCount)
      hasJoined = true
      if (snapshot.roomId === 'c0000000-0000-0000-0000-000000000007') {
        const refreshMeetingPoint = () => {
          meetingPointTimer = window.setTimeout(() => {
            if (!canReconnect()) return
            if (connection.state === HubConnectionState.Connected)
              void connection.invoke<MeetingPointView>('GetMeetingPointState').catch((e: unknown) => {
                if (connection.state === HubConnectionState.Connected && canReconnect()) setError(errorMessage(e))
              })
            refreshMeetingPoint()
          }, 5000)
        }
        refreshMeetingPoint()
      }
      const memberIds = new Set(snapshot.members.map((member) => member.connectionId))
      const snapshotGifts = snapshot.members.flatMap((member) => member.lastGift ? [member.lastGift] : [])
      setRoomGiftEffects([...snapshotGifts, ...giftsDuringJoin]
        .filter((gift) => memberIds.has(gift.targetConnectionId))
        .reduce(applyRoomGift, [] as RoomGiftEffect[]))
      const hiddenPeers = new Set(snapshot.members
        .filter((member) => member.isHiddenFromListeners)
        .map((member) => member.connectionId))
      for (const id of hiddenPeersDuringJoin) hiddenPeers.add(id)
      setHiddenPeerConnectionIds([...hiddenPeers])
      screenShareRef.current = snapshot.screenShare
      const { serverTime, ...rest } = snapshot
      const joinedKaraoke = getKaraokeDuringJoin()
      const { activity, view: joinedColorTurn } = getColorTurnDuringJoin()
      const joinedActivity = snapshot.activeGame === 'renk-sirasi' || activity?.activeGame === 'renk-sirasi'
        ? activity : undefined
      const joinedGame = joinedActivity ? joinedActivity.activeGame : snapshot.activeGame
      const newestColorTurn = joinedColorTurn && (joinedColorTurn.id !== snapshot.colorTurn?.id ||
        joinedColorTurn.version > (snapshot.colorTurn?.version ?? -1)) ? joinedColorTurn : snapshot.colorTurn
      setRoom({
        ...rest,
        ...joinedActivity,
        colorTurn: joinedGame === 'renk-sirasi' ? newestColorTurn : null,
        memberLikeCounts: snapshot.memberLikeCounts ?? {},
        likedMemberConnectionIds: snapshot.likedMemberConnectionIds ?? [],
        memberLikeRevisions: {},
        teamGame: snapshot.teamGame ?? null,
        additionalListeners: listenersDuringJoin ?? snapshot.additionalListeners,
        cinemaSeats: cinemaSeatsDuringJoin ?? snapshot.cinemaSeats,
        cinemaSeatCount: cinemaSeatCountDuringJoin ?? snapshot.cinemaSeatCount,
        cinemaMode: joinedKaraoke?.karaokeMode || (cinemaModeDuringJoin ?? snapshot.cinemaMode),
        karaokeMode: joinedKaraoke?.karaokeMode ?? snapshot.karaokeMode ?? false,
        karaokeSingerConnectionId: joinedKaraoke ? joinedKaraoke.karaokeSingerConnectionId : snapshot.karaokeSingerConnectionId ?? null,
        microphoneLocked: microphoneLockDuringJoin ?? snapshot.microphoneLocked,
        cameraLocked: cameraLockDuringJoin ?? snapshot.cameraLocked,
        dailyOwnerReturnUntil: ownerReturnDuringJoin !== undefined ? ownerReturnDuringJoin : snapshot.dailyOwnerReturnUntil ?? null,
        serverOffset: serverTime - Date.now(),
      })
      setStatus('online')
      setError(snapshot.voiceEntryError ?? null)
      joining = false
      applyMyProfileLikes()
      window.dispatchEvent(new Event('togetherly:room-poll-settings-changed'))
      const loadPoll = async () => {
        const version = pollVersion
        try {
          const poll = await connection.invoke<RoomPollPersonal>('GetRoomPoll')
          if (!canReconnect()) return
          if (version !== pollVersion) { void loadPoll(); return }
          setRoomPoll(poll)
        } catch (e) {
          if (canReconnect()) setError(errorMessage(e))
        }
      }
      void loadPoll()
      void refreshLikes()
    }

    const scheduleRestart = () => {
      window.clearTimeout(restartTimer)
      if (canReconnect()) restartTimer = window.setTimeout(restart, 5000)
    }
    const connectionFailed = (reason: unknown) => {
      if (cancelled || terminal) return
      setError(errorMessage(reason))
      const sessionRejected = reason instanceof ApiError && (reason.status === 401 || reason.status === 403) ||
        reason instanceof HttpError && (reason.statusCode === 401 || reason.statusCode === 403)
      if (canReconnect() && !sessionRejected && connection.state !== HubConnectionState.Connected) {
        setStatus('reconnecting')
        scheduleRestart()
      } else {
        terminal = true
        setRoom(null)
        setStatus('offline')
        void connection.stop()
      }
    }
    function restart() {
      if (restarting || !canReconnect() || connection.state !== HubConnectionState.Disconnected) return
      window.clearTimeout(restartTimer)
      restarting = true
      setStatus('reconnecting')
      void getCurrentAccount().then(() => {
        if (!canReconnect()) {
          if (!cancelled && !terminal) {
            terminal = true
            setRoom(null)
            setStatus('offline')
          }
          return
        }
        return connection.start().then(join)
      }).catch(connectionFailed).finally(() => { restarting = false })
    }
    const resume = () => {
      if (document.visibilityState === 'visible') restart()
    }

    connection.onreconnecting(() => {
      screenShareRef.current = null
      setStatus('reconnecting')
    })
    connection.onreconnected(() => {
      window.dispatchEvent(new Event('togetherly:avatar-settings-refresh'))
      void join().catch(connectionFailed)
    })
    connection.onclose(() => {
      screenShareRef.current = null
      if (cancelled) return
      if (canReconnect()) {
        setStatus('reconnecting')
        scheduleRestart()
      } else setStatus('offline')
    })

    connection
      .start()
      .then(() => {
        if (cancelled) return undefined
        window.dispatchEvent(new Event('togetherly:avatar-settings-refresh'))
        return join()
      })
      .catch(connectionFailed)

    document.addEventListener('visibilitychange', resume)
    window.addEventListener('pageshow', resume)
    window.addEventListener('online', restart)

    return () => {
      cancelled = true
      goldWheelGeneration++
      window.clearTimeout(restartTimer)
      window.clearTimeout(meetingPointTimer)
      window.clearTimeout(goldWheelTimer)
      document.removeEventListener('visibilitychange', resume)
      window.removeEventListener('pageshow', resume)
      window.removeEventListener('online', restart)
      window.removeEventListener('togetherly:member-likes-ready', onLikesReady)
      window.removeEventListener('togetherly:member-likes-changed', onWatchedLikes)
      unsubscribeProfileLikes()
      visibilityRef.current++
      connectionRef.current = null
      void connection.stop()
    }
  }, [code, displayName, forceVisibleAdmin, refreshGameVisibility, updateTyping, clearTyping])

  useEffect(() => {
    const markVisibleChatRead = () => {
      if (chatOpen.current && document.visibilityState === 'visible' && document.hasFocus()) updateUnreadChatCount({ type: 'read' })
    }
    document.addEventListener('visibilitychange', markVisibleChatRead)
    window.addEventListener('focus', markVisibleChatRead)
    return () => {
      document.removeEventListener('visibilitychange', markVisibleChatRead)
      window.removeEventListener('focus', markVisibleChatRead)
    }
  }, [])

  useEffect(() => {
    if (!notice) return
    const timer = window.setTimeout(() => setNotice((current) => current === notice ? null : current), 3000)
    return () => window.clearTimeout(timer)
  }, [notice])

  const setChatOpen = useCallback((open: boolean) => {
    chatOpen.current = open
    if (open && document.visibilityState === 'visible' && document.hasFocus()) updateUnreadChatCount({ type: 'read' })
  }, [])

  const invoke = useCallback(async <T = void,>(method: string, ...args: unknown[]): Promise<T | undefined> => {
    const connection = connectionRef.current
    if (!connection) return undefined
    try {
      return await connection.invoke<T>(method, ...args)
    } catch (e) {
      if (method !== 'SendGoldTip' && method !== 'PlaceGoldWheelBet') setError(errorMessage(e))
      throw e
    }
  }, [])

  const invokeCinema = useCallback(async (method: string, ...args: unknown[]) => {
    if (connectionRef.current?.state !== HubConnectionState.Connected) {
      const message = 'Oda sunucusuyla bağlantı kurulamadı.'
      setError(message)
      throw new Error(message)
    }
    await invoke(method, ...args)
  }, [invoke])

  const confirmVoicePrice = useCallback(async () => {
    const { voiceEntry } = await getOperationTariffs()
    if (voiceEntry > 0 && !window.confirm(`Günlük ücretsiz sese çıkış hakkın bittiyse bu işlem ${voiceEntry} altın. Devam edilsin mi?`))
      throw new Error('Sese çıkış iptal edildi.')
    return voiceEntry
  }, [])

  const confirmActivityPrice = useCallback(async (activity: string) => {
    const price = await invoke<number>('GetActivityPrice', activity)
    if (price === undefined) throw new Error('Oda sunucusuyla bağlantı kurulamadı.')
    if (price > 0 && !window.confirm(`Bu özellik bu oda için bir kez ${price} altın. Devam edilsin mi?`)) return null
    return price
  }, [invoke])

  const actions = useMemo(
    () => ({
      sendChat: (text: string, replyToMessageId?: string) => invoke('SendChat', text, replyToMessageId ?? null).catch(() => undefined),
      createRoomPoll: (question: string, options: string[]) => invokeCinema('CreateRoomPoll', question, options),
      closeRoomPoll: (id: string) => invokeCinema('CloseRoomPoll', id),
      voteRoomPoll: async (id: string, option: number) => {
        if (connectionRef.current?.state !== HubConnectionState.Connected) throw new Error('Oda sunucusuyla bağlantı kurulamadı.')
        await invoke('VoteRoomPoll', id, option)
        setRoomPoll((current) => current?.poll?.id === id ? { ...current, myVote: option } : current)
      },
      editChat: (messageId: string, text: string) => invoke('EditChat', messageId, text).catch(() => undefined),
      deleteChat: (messageId: string) => invoke('DeleteChat', messageId).catch(() => undefined),
      reactToChat: (messageId: string, emoji: string) => invokeCinema('ReactToChat', messageId, emoji),
      setChatTyping: async (typing: boolean) => {
        const connection = connectionRef.current
        if (!connection || connection.state !== HubConnectionState.Connected) throw new Error('Oda sunucusuyla bağlantı kurulamadı.')
        await connection.invoke('SetChatTyping', typing)
      },
      addToQueue: (url: string) => invoke<QueueItem>('AddToQueue', url),
      addPlaylistTrack: (url: string, playlistId: string, trackId: string) => invoke<QueueItem>('AddPlaylistTrack', url, playlistId, trackId),
      playYouTubeNow: (videoId: string, title: string, author: string) => invoke('PlayYouTubeNow', videoId, title, author),
      playPlaylistItem: async (id: string) => {
        const connection = connectionRef.current
        if (!connection || connection.state !== HubConnectionState.Connected) throw new Error('Oda sunucusuyla bağlantı kurulamadı.')
        await invoke('PlayItem', id)
      },
      removeFromQueue: (id: string) => invoke('RemoveFromQueue', id).catch(() => undefined),
      playItem: (id: string) => invoke('PlayItem', id).catch(() => undefined),
      next: (currentItemId: string) => invoke('Next', currentItemId).catch(() => undefined),
      trackEnded: (currentItemId: string) => invoke('TrackEnded', currentItemId).catch(() => undefined),
      startCountdown: () => invoke('StartCountdown').catch(() => undefined),
      extendPairRoomTime: (operationId: string, optionId: string, hours: number, price: number) =>
        invoke<number>('ExtendPairRoomTime', operationId, optionId, hours, price),
      setMedia: async (mic: boolean, cam: boolean) => {
        const connection = connectionRef.current
        if (!connection) throw new Error('Oda sunucusuyla bağlantı kurulamadı.')
        const current = roomRef.current
        const me = current?.members.find((member) => member.connectionId === current.you)
        const needsVoice = mic && current && current.cardKind !== 0 && !current.isOneToOne && !(current.isPublic && current.seatsRequired) && me?.expiresAt == null
        const price = needsVoice ? await confirmVoicePrice() : null
        await invoke('SetMedia', mic, cam, price)
      },
      takeSeat: async (index: number) => {
        const current = roomRef.current
        if (current?.roomId.toLowerCase() === 'c0000000-0000-0000-0000-000000000008') {
          if (!window.confirm('Altın Partisi koltuğuna oturmak 2 altın. Devam edilsin mi?'))
            throw new Error('Koltuk ücreti iptal edildi.')
          return invoke('TakeSeat', index, 2, crypto.randomUUID())
        }
        return invoke('TakeSeat', index, current?.cardKind === 0 ? null : await confirmVoicePrice(), null)
      },
      placeGoldWheelBet: async (roundId: string, operationId: string, color: GoldWheelColor, amount: number) => {
        const result = await invoke<GoldWheelState>('PlaceGoldWheelBet', roundId, operationId, color, amount)
        setRoom((current) => current && result && (!current.goldWheel || current.goldWheel.serverTime <= result.serverTime)
          ? { ...current, goldWheel: result } : current)
      },
      getGoldWheelLeaderboardAvatars: async () => {
        const connection = connectionRef.current
        if (!connection) throw new Error('Oda sunucusuyla bağlantı kurulamadı.')
        return connection.invoke<{ accountId: string; avatarId: string | null }[]>('GetGoldWheelLeaderboardAvatars')
      },
      getGoldWheelParticipantAvatars: async () => {
        const connection = connectionRef.current
        if (!connection) throw new Error('Oda sunucusuyla bağlantı kurulamadı.')
        return connection.invoke<{ accountId: string; avatarId: string | null }[]>('GetGoldWheelParticipantAvatars')
      },
      getMeetingPointState: () => invoke<MeetingPointView>('GetMeetingPointState'),
      answerMeetingPointOwnership: (accept: boolean) => invoke<MeetingPointView>('AnswerMeetingPointOwnership', accept, accept ? MEETING_POINT_OWNER_PRICE : null),
      orderMeetingPointCoffee: (recipientAccountId: string, coffeeId: string, operationId: string) =>
        invoke<MeetingPointView>('OrderMeetingPointCoffee', recipientAccountId, coffeeId, operationId),
      removeMeetingPointMemberFromTable: (connectionId: string) =>
        invoke<void>('RemoveMeetingPointMemberFromTable', connectionId),
      selectCinemaSeat: async (index: number | null) => {
        const current = roomRef.current
        const me = current?.members.find((member) => member.connectionId === current.you)
        const needsVoice = index !== null && current?.cardKind !== 0 && current?.isPublic && current.seatsRequired && !current.listenerOnly &&
          (me?.expiresAt == null || me.expiresAt <= Date.now() + current.serverOffset)
        const price = needsVoice ? await confirmVoicePrice() : null
        await invokeCinema('SelectCinemaSeat', index, price)
      },
      addCinemaSeat: () => invokeCinema('AddCinemaSeat'),
      removeCinemaSeat: (index: number) => invokeCinema('RemoveCinemaSeat', index),
      setCinemaMode: (enabled: boolean) => invokeCinema('SetCinemaMode', enabled),
      setKaraokeMode: (enabled: boolean) => invokeCinema('SetKaraokeMode', enabled),
      setKaraokeSinger: (connectionId: string | null) => invokeCinema('SetKaraokeSinger', connectionId),
      postCinemaFlag: () => invokeCinema('PostTeamGameFlag', 'cinema', 0),
      cancelCinemaFlag: () => invokeCinema('CancelOkey101Flag'),
      setMicrophoneLocked: (locked: boolean) => invoke('SetMicrophoneLocked', locked),
      setMicrophonePermission: (accountId: string, allowed: boolean) => invoke('SetMicrophonePermission', accountId, allowed),
      setCameraLocked: (locked: boolean) => invoke('SetCameraLocked', locked),
      leaveSeat: () => invoke('LeaveSeat'),
      addSeat: () => invoke('AddSeat'),
      removeSeat: (index: number) => invoke('RemoveSeat', index),
      moveToListener: (connectionId: string) => invoke('MoveToListener', connectionId),
      setRoomLocked: (locked: boolean) => invoke('SetRoomLocked', locked),
      setMemberMuted: (connectionId: string, muted: boolean) => invoke('SetMemberMuted', connectionId, muted),
      startScreenShare: async () => {
        const share = await invoke<ScreenShare>('StartScreenShare')
        if (!share) throw new Error('Oda sunucusuyla bağlantı kurulamadı.')
        return share
      },
      stopScreenShare: async (shareId: string) => {
        if (!connectionRef.current) throw new Error('Oda sunucusuyla bağlantı kurulamadı.')
        await invoke('StopScreenShare', shareId)
      },
      screenSignal: async (to: string, shareId: string, payload: ScreenSignalPayload) => {
        if (!connectionRef.current) throw new Error('Oda sunucusuyla bağlantı kurulamadı.')
        await invoke('ScreenSignal', to, shareId, payload)
      },
      onScreenSignal: (handler: ScreenSignalHandler) => {
        screenSignalHandlers.current.add(handler)
        return () => void screenSignalHandlers.current.delete(handler)
      },
      getScreenShare: () => screenShareRef.current,
      setAvatar: (avatarId: string) => invoke('SetAvatar', avatarId).catch(() => undefined),
      setYouTubeEnabled: async (enabled: boolean) => {
        const price = enabled && roomRef.current?.isOneToOne ? await confirmActivityPrice('youtube') : 0
        if (price !== null) await invoke('SetYouTubeEnabledWithPrice', enabled, price)
      },
      setActiveGame: async (game: RoomSnapshot['activeGame']) => {
        const current = roomRef.current
        const privateTeamGame = PRIVATE_TEAM_GAME_IDS.includes(game as PrivateTeamGameId) &&
          current !== null && !current.isOneToOne && Boolean(current.ownerAccountId)
        const price = game && game !== 'renk-sirasi' && (current?.isOneToOne || game === 'okey101' || privateTeamGame)
          ? await confirmActivityPrice(game) : 0
        if (price !== null) await invoke('SetActiveGameWithPrice', game, price)
      },
      setTruthOrDareGameOpen: async (open: boolean) => { await invoke('SetTruthOrDareGameOpen', open) },
      spinTruthOrDareBottle: async () => { await invoke('SpinTruthOrDareBottle') },
      playColorTurn: async (move: ColorTurnMove) => {
        const connection = connectionRef.current
        if (connection?.state !== HubConnectionState.Connected)
          throw new Error('Oda sunucusuyla bağlantı kurulamadı.')
        await connection.invoke('PlayColorTurn', move)
      },
      setPublicGameParticipation: (participate: boolean) => invoke('SetPublicGameParticipation', participate),
      setGroupTwoPlayerMode: (mode: NonNullable<RoomSnapshot['groupTwoPlayerMode']>) => invoke('SetGroupTwoPlayerMode', mode),
      joinTournament: (join: boolean) => invoke('JoinTournament', join),
      prepareTournament: () => invoke('PrepareTournament'),
      startTournament: () => invoke('StartTournament'),
      watchTournamentMatch: (id: string) => invoke('WatchTournamentMatch', id),
      tournamentRoll: (id: string) => invoke('TournamentRoll', id),
      tournamentMove: (id: string, from: number, to: number, die: number) => invoke('TournamentMove', id, from, to, die),
      tournamentFlip: (id: string, index: number) => invoke('TournamentFlip', id, index),
      cancelRoomPairGameQueue: (game: 'backgammon' | 'memory-match') => invoke('CancelRoomPairGameQueue', game),
      setRoomPairGameReady: (game: 'backgammon' | 'memory-match', ready: boolean) =>
        invoke('SetRoomPairGameReady', game, ready),
      rematchRoomPairGame: (game: 'backgammon' | 'memory-match') =>
        invoke('RematchRoomPairGame', game),
      likeMember: async (targetConnectionId: string) => {
        const current = roomRef.current
        if (!current || current.likedMemberConnectionIds.includes(targetConnectionId)) return
        const target = current.members.find((member) => member.connectionId === targetConnectionId)
        const key = target?.accountId?.toLowerCase() ?? targetConnectionId
        await sendLikeOnce(pendingMemberLikes.current, key, async () => {
          if (connectionRef.current?.state !== HubConnectionState.Connected) {
            const message = 'Oda sunucusuyla bağlantı kurulamadı.'
            setError(message)
            throw new Error(message)
          }
          const result = await invoke<MemberLikeState>('LikeMember', targetConnectionId)
          if (result) setRoom((room) => room?.roomId === current.roomId ? applyMemberLikeState(room, result) : room)
        })
      },
      startBackgammon: (playInRoom = false) => invoke('StartBackgammon', playInRoom),
      rollBackgammon: () => invoke('RollBackgammon'),
      moveBackgammon: (from: number, to: number, die: number) => invoke('MoveBackgammon', from, to, die),
      startMemoryMatch: (playInRoom = false) => invoke('StartMemoryMatch', playInRoom),
      expireMemoryMatchRound: () => invoke('ExpireMemoryMatchRound'),
      flipMemoryCard: (index: number) => invoke('FlipMemoryCard', index),
      startOkey101: (expectedMatchFee: number, expectedOwnCharge: number) => invoke('StartOkey101', expectedMatchFee, expectedOwnCharge),
      drawOkey101FromStock: () => invoke('DrawOkey101FromStock'),
      takeOkey101Discard: () => invoke('TakeOkey101Discard'),
      openOkey101: (pairs: boolean, groups: { tileId: number; color: Okey101Color; number: number }[][]) => invoke('OpenOkey101', pairs, groups),
      playOkey101Meld: (tiles: { tileId: number; color: Okey101Color; number: number }[]) => invoke('PlayOkey101Meld', tiles),
      addOkey101ToMeld: (meldIndex: number, tiles: { tileId: number; color: Okey101Color; number: number }[]) => invoke('AddOkey101ToMeld', meldIndex, tiles),
      discardOkey101: (tileId: number) => invoke('DiscardOkey101', tileId),
      advanceOkey101Round: () => invoke('AdvanceOkey101Round'),
      postOkey101Flag: (expectedPrice: number) => invoke('PostOkey101Flag', expectedPrice),
      postTeamGameFlag: (game: string, expectedPrice: number) => invoke('PostTeamGameFlag', game, expectedPrice),
      cancelOkey101Flag: () => invoke('CancelOkey101Flag'),
      setOkey101PairConsent: (consent: boolean, approvedMaximum: number | null = null) =>
        invoke('SetOkey101PairConsent', consent, approvedMaximum),
      setPrivateTeamGamePairConsent: (game: PrivateTeamGameId, consent: boolean) =>
        invoke('SetPrivateTeamGamePairConsent', game, consent),
      setTeamGamePairReady: (game: PrivateTeamGameId, ready: boolean) =>
        invoke('SetTeamGamePairReady', game, ready),
      rematchTeamGamePairGame: (game: PrivateTeamGameId) =>
        invoke('RematchTeamGamePairGame', game),
      drawOkey101TableFromStock: () => invoke('DrawOkey101TableFromStock'),
      takeOkey101TableDiscard: () => invoke('TakeOkey101TableDiscard'),
      openOkey101Table: (pairs: boolean, groups: { tileId: number; color: Okey101Color; number: number }[][]) => invoke('OpenOkey101Table', pairs, groups),
      playOkey101TableMeld: (tiles: { tileId: number; color: Okey101Color; number: number }[]) => invoke('PlayOkey101TableMeld', tiles),
      addOkey101TableToMeld: (meldIndex: number, tiles: { tileId: number; color: Okey101Color; number: number }[]) => invoke('AddOkey101TableToMeld', meldIndex, tiles),
      discardOkey101Table: (tileId: number) => invoke('DiscardOkey101Table', tileId),
      advanceOkey101TableRound: () => invoke('AdvanceOkey101TableRound'),
      dismissOkey101Table: () => setRoom((r) => r ? { ...r, okey101Table: null, okey101TablePeerConnectionIds: [], okey101TablePeers: [] } : r),
      startTaboo: () => invoke('StartTaboo'),
      startTeamGame: () => invoke('StartPrivateTeamGame'),
      bidBatak: (bid: number | null) => invoke('BidPrivateTeamGame', bid),
      chooseBatakTrump: (suit: string) => invoke('ChoosePrivateTeamGameTrump', suit),
      playBatakCard: (cardId: string) => invoke('PlayPrivateTeamGameCard', cardId),
      advanceBatakRound: () => invoke('AdvancePrivateTeamGameRound'),
      playPistiCard: (cardId: string) => invoke('PlayPrivateTeamPistiCard', cardId),
      addDrawingStroke: (stroke: { points: { x: number; y: number }[]; color: string; width: number }) => invoke('AddPrivateTeamDrawingStroke', stroke),
      clearDrawing: () => invoke('ClearPrivateTeamDrawing'),
      guessDrawing: (guess: string) => invoke('GuessPrivateTeamDrawing', guess),
      answerTeamQuiz: (option: number) => invoke('AnswerPrivateTeamQuiz', option),
      advanceTeamQuiz: () => invoke('AdvancePrivateTeamQuiz'),
      rollTeamLudo: () => invoke('RollPrivateTeamLudo'),
      moveTeamLudo: (token: number) => invoke('MovePrivateTeamLudo', token),
      submitWordChain: (word: string) => invoke('SubmitPrivateWordChain', word),
      selectTabooTeam: async (team: number) => {
        try {
          const current = roomRef.current
          if (!current) throw new Error('Oda sunucusuyla bağlantı kurulamadı.')
          const me = current.members.find((member) => member.connectionId === current.you)
          const needsVoice = current.cardKind !== 0 && !current.isOneToOne && (me?.expiresAt == null ||
            (current.isPublic && current.seatsRequired && me.seatIndex == null && !me.inTabooVoice))
          const price = needsVoice ? await confirmVoicePrice() : null
          return await invoke('SelectTabooTeam', team, price)
        } catch (error) {
          setError(errorMessage(error))
          throw error
        }
      },
      removeTabooPlayer: (connectionId: string) => invoke('RemoveTabooPlayer', connectionId),
      allowTabooPlayer: (connectionId: string) => invoke('AllowTabooPlayer', connectionId),
      leaveTaboo: () => invoke('LeaveTaboo'),
      tabooCorrect: () => invoke('TabooCorrect'),
      tabooSkip: () => invoke('TabooSkip'),
      tabooBuzz: () => invoke('TabooBuzz'),
      tabooEndTurn: () => invoke('TabooEndTurn'),
      setTabooPaused: (paused: boolean) => invoke('SetTabooPaused', paused),
      endTaboo: () => invoke('EndTaboo'),
      kickMember: (connectionId: string) => invoke('KickMember', connectionId),
      banPublicMember: async (connectionId: string, hours: number | null, days: number | null, reason: string) => {
        const expiresAt = await invoke<number>('BanPublicMember', connectionId, hours, days, reason)
        if (expiresAt == null || !Number.isSafeInteger(expiresAt) || expiresAt <= 0)
          throw new Error('Public oda engeli uygulanamadı; sunucu yanıtını ve oda bağlantısını kontrol et.')
        return expiresAt
      },
      leave: async () => {
        const connection = connectionRef.current
        if (!connection || connection.state !== HubConnectionState.Connected)
          throw new Error('Odadan ayrılmak için bağlantının yeniden kurulmasını bekle.')
        leavingRef.current = true
        try {
          await connection.invoke('LeaveRoom')
        } finally {
          leavingRef.current = false
        }
      },
      extendTime: async (price: number) => {
        const isCardRoomOwner = roomRef.current?.cardKind === 1 &&
          roomRef.current.members.find((member) => member.connectionId === roomRef.current?.you)?.isRoomOwner
        if (isCardRoomOwner && !timeExtensionOperation.current)
          timeExtensionOperation.current = crypto.randomUUID()
        const result = await invoke<{ expiresAt: number; extensionsUsedToday: number; balance: number }>(
          'ExtendMyTime', price, isCardRoomOwner ? timeExtensionOperation.current : null)
        if (isCardRoomOwner) timeExtensionOperation.current = null
        return result
      },
      extendMemberTime: async (targetConnectionId: string, expectedPrice: number) => {
        const target = roomRef.current?.members.find((member) => member.connectionId === targetConnectionId)
        const isCardRoomOwner = roomRef.current?.cardKind === 1 && target?.isRoomOwner
        let operationId: string | null = null
        let operationKey: string | null = null
        if (isCardRoomOwner) {
          operationKey = `togetherly:card-room-extension:${roomRef.current?.roomId}:${target?.accountId ?? targetConnectionId}`
          operationId = memberTimeExtensionOperations.current.get(operationKey) ??
            sessionStorage.getItem(operationKey) ?? crypto.randomUUID()
          memberTimeExtensionOperations.current.set(operationKey, operationId)
          sessionStorage.setItem(operationKey, operationId)
        }
        const result = await invoke<{ targetConnectionId: string; expiresAt: number; balance: number }>(
          'ExtendMemberTime', targetConnectionId, expectedPrice, operationId)
        if (isCardRoomOwner && operationKey && memberTimeExtensionOperations.current.get(operationKey) === operationId) {
          memberTimeExtensionOperations.current.delete(operationKey)
          sessionStorage.removeItem(operationKey)
        }
        return result
      },
      sendGift: (targetConnectionId: string, gift: { id: string; amount: number; fee: number }) =>
        invoke<{ senderBalance: number; recipientBalance: number; amount: number; fee: number; recipientAmount: number }>(
          'SendGift',
          targetConnectionId,
          gift.id,
          gift.amount,
          gift.fee,
        ),
      sendGoldTip: (targetConnectionId: string, operationId: string) =>
        invoke<{ senderBalance: number; recipientBalance: number }>(
          'SendGoldTip', targetConnectionId, operationId),
      updateWalletBalance: (balance: number) => setWalletBalance(balance),
      signal: async (to: string, payload: SignalPayload) => {
        const connection = connectionRef.current
        if (!connection || connection.state !== HubConnectionState.Connected)
          throw new Error('Oda sunucusuyla bağlantı kurulamadı.')
        await invoke('Signal', to, payload)
      },
      sendGamePlayer: (player: GamePlayerUpdate) => invoke('SendGamePlayer', player),
      onGamePlayer: (handler: GamePlayerHandler) => {
        gamePlayerHandlers.current.add(handler)
        return () => void gamePlayerHandlers.current.delete(handler)
      },
      updatePlayback: (playing: boolean, position: number) => {
        const current = roomRef.current
        if (!current?.playback.itemId) return
        const playback: Playback = { itemId: current.playback.itemId, playing, position, updatedAt: Date.now() + current.serverOffset, source: 'local' }
        setRoom((r) => (r ? { ...r, playback } : r))
        void invoke('UpdatePlayback', { itemId: playback.itemId, playing, position }).catch(() => {
          setRoom((r) => r?.playback === playback ? { ...r, playback: { ...current.playback, source: undefined } } : r)
        })
      },
      onSignal: (handler: SignalHandler) => {
        signalHandlers.current.add(handler)
        return () => void signalHandlers.current.delete(handler)
      },
      clearError: () => setError(null),
      dismissTimeExtensionNotice: () => setNotice((current) => current?.kind === 'extension' ? null : current),
      dismissSettingNotice: () => setNotice((current) => current?.kind === 'setting' ? null : current),
      setSocialNotice: (text: string) => setNotice({ kind: 'social', text }),
      dismissSocialNotice: () => setNotice((current) => current?.kind === 'social' ? null : current),
      clearCountdown: () => setCountdown(null),
    }),
    [invoke, invokeCinema, confirmVoicePrice, confirmActivityPrice],
  )

  return { room, roomLikes, roomGiftEffects, roomPoll, hiddenPeerConnectionIds, status, error, countdown, roomDeleted, roomRemoved, roomSessionReplaced, roomClosed, roomExpired, voiceExpiryVersion, timeExtensionNotice, settingNotice, socialMessage, walletBalance, gameVisibility, privateGamesRoomVisibility, gameVisibilityError, refreshGameVisibility, unreadChatCount, setChatOpen, typingNames, ...actions }
}

export type RoomApi = ReturnType<typeof useRoom>
