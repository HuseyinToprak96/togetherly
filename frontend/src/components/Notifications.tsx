import { TransientError } from './TransientError'
import { directMessageText } from '../lib/roomCardGift'
import { MessageContent } from './Stickers'
import { MessageReactionCounts, MessageReactionPicker } from './MessageReactions'
import { useCallback, useEffect, useMemo, useRef, useState, type Dispatch, type FormEvent, type SetStateAction } from 'react'
import { HubConnectionBuilder, HubConnectionState, LogLevel, type HubConnection } from '@microsoft/signalr'
import { createPortal } from 'react-dom'
import {
  API_BASE,
  AUTH_TOKEN_KEY,
  deviceHubUrl,
  acceptFriendRequest,
  acceptRoomInvitation,
  createAdminRoomJoinAccess,
  deleteAdminRoomJoinRequest,
  deleteFriendRoomOpenedNotification,
  declineRoomInvitation,
  deleteRoomArrivalNotification,
  dismissFriendPoke,
  dismissMissedCall,
  getDirectConversationSummaries,
  getDirectMessages,
  getCurrentAccount,
  getFriends,
  getFriendPokes,
  getMissedCalls,
  getMessageAccess,
  getWallet,
  getModerationAccess,
  getMyLikeCount,
  getNotifications,
  getRoomRights,
  getOkey101Flags,
  getRoom,
  getRoomInvitations,
  withdrawMemberReport,
  joinOkey101Flag,
  markDirectMessagesRead,
  markNotificationsSeen,
  editDirectMessage,
  deleteDirectMessage,
  reactToDirectMessage,
  setDirectTyping,
  giftRoomCard,
  type DirectMessage,
  type DirectMessagesRead,
  type QueuedMessageTerms,
  type FriendRequest,
  type FriendPoke,
  type FriendMissedCall,
  type FriendRoomOpenedNotification,
  type AdminRoomJoinRequest,
  type MessageAccess,
  type RoomInvite,
  type RoomArrivalNotification,
  type Okey101Flag,
  type RoomRights,
} from '../lib/api'
import { PushNotificationSettings } from './PushNotificationSettings'
import { latestNotifications, notificationTime, unreadFlagNotificationIds, unreadNotificationIds } from '../lib/notificationStatus'
import { Avatar } from '../lib/Avatar'
import { useSocialFeatures } from '../lib/socialFeatures'
import { useTypingSender, useTypingState } from '../lib/useTyping'
import { MessageActionIcons } from './MessageActionIcons'
import { MessageReplyQuote } from './MessageReplyQuote'
import { GAMES } from '../lib/games'
import { DeletedMessageMarker } from './DeletedMessageMarker'
import { CinemaFlagCard } from './CinemaFlagCard'
import { messageAccessStatus } from '../lib/messageAccess'
import { useMessageOutbox } from '../lib/useMessageOutbox'
import { useReportedAccounts } from '../lib/useReportedAccounts'
import { refreshProfileLikesForSession, setMemberLikesTransport, updateProfileLikes, updateWatchedMemberLikes, type WatchedLikes } from '../lib/roomLikes'

type Props = {
  host: HTMLElement | null
  onEnterRoom: (code: string, name: string, beforeEnter?: () => Promise<void>) => Promise<boolean>
  onUnreadSendersChanged: (senders: string[]) => void
  onUnreadErrorChanged: (error: string | null) => void
  showFlagNotifications: boolean
}

type NotificationItem = { createdAt: number } & (
  | { id: string; kind: 'friend'; title: string; detail: string; request: FriendRequest }
  | { id: string; kind: 'room'; title: string; detail: string; invite: RoomInvite }
  | { id: string; kind: 'friend-room'; title: string; detail: string; friendRoom: FriendRoomOpenedNotification }
  | { id: string; kind: 'room-arrival'; title: string; detail: string; arrival: RoomArrivalNotification }
  | { id: string; kind: 'poke'; title: string; detail: string; poke: FriendPoke }
  | { id: string; kind: 'missed-call'; title: string; detail: string; missedCall: FriendMissedCall }
  | { id: string; kind: 'admin-room'; title: string; detail: string; adminRoomRequest: AdminRoomJoinRequest }
)

type SocialUpdate = {
  friends: Awaited<ReturnType<typeof getFriends>>['friends']
  incomingRequests: FriendRequest[]
  outgoingRequests: FriendRequest[]
  roomInvitations: RoomInvite[]
}

const SESSION_CHANGED_EVENT = 'togetherly:session-changed'
const SOCIAL_UPDATED_EVENT = 'togetherly:notifications-updated'
const DISPLAY_NAME_KEY = 'togetherly:name'
type Conversation = { friendId: string; friendName: string; avatarId?: string | null }

function mergeMessages(current: DirectMessage[], incoming: DirectMessage[]): DirectMessage[] {
  const messages = new Map(current.map((message) => [message.id, message]))
  incoming.forEach((message) => {
    const previous = messages.get(message.id)
    messages.set(message.id, previous?.seenAt && !message.seenAt ? { ...message, seenAt: previous.seenAt } : message)
  })
  return [...messages.values()].sort((left, right) => left.createdAt - right.createdAt)
}

async function ensureRoomJoinable(joinCode: string) {
  const room = await getRoom(joinCode)
  if (!room.isLocked) return
  if (room.isPublic || !(await getModerationAccess()).isPrimaryAdmin)
    throw new Error('Bu oda kilitli. Oda sahibi kilidi açana kadar katılamazsın.')
}

function createItems(incomingRequests: FriendRequest[], invites: RoomInvite[], pokes: FriendPoke[], missedCalls: FriendMissedCall[]): NotificationItem[] {
  return [
    ...missedCalls.map((missedCall): NotificationItem => ({
      id: `missed-call:${missedCall.id}`, kind: 'missed-call', title: 'Cevapsız arama',
      createdAt: notificationTime(missedCall.createdAt),
      detail: `${missedCall.fromDisplayName} seni aradı.`, missedCall,
    })),
    ...pokes.map((poke): NotificationItem => ({
      id: `poke:${poke.id}`, kind: 'poke', title: 'Dürtme', detail: `${poke.fromDisplayName} seni dürttü.`, poke,
      createdAt: notificationTime(poke.createdAt),
    })),
    ...incomingRequests.map((request): NotificationItem => ({
      id: `friend:${request.accountId}:${request.createdAt}`,
      createdAt: notificationTime(request.createdAt),
      kind: 'friend',
      title: 'Yeni arkadaşlık isteği',
      detail: `${request.displayName} seninle arkadaş olmak istiyor.`,
      request,
    })),
    ...invites.map((invite): NotificationItem => ({
      id: `room:${invite.roomId}:${invite.createdAt}`,
      createdAt: notificationTime(invite.createdAt),
      kind: 'room',
      title: invite.requiresAcceptance ? 'Arkadaşın oda açtı' : 'Oda daveti',
      detail: invite.requiresAcceptance
        ? `${invite.invitedBy} “${invite.roomName}” odasını açtı, hadi katıl.`
        : `${invite.invitedBy}, seni “${invite.roomName}” odasına çağırıyor.`,
      invite,
    })),
  ]
}

function createFriendRoomItems(friendRooms: FriendRoomOpenedNotification[]): NotificationItem[] {
  return friendRooms.map((friendRoom) => ({
    id: `friend-room:${friendRoom.roomId}`,
    kind: 'friend-room',
    title: 'Arkadaşın oda açtı',
    detail: `${friendRoom.ownerDisplayName} “${friendRoom.roomName}” odasını açtı, hadi katıl.`,
    createdAt: notificationTime(friendRoom.createdAt),
    friendRoom,
  }))
}

function createArrivalItems(arrivals: RoomArrivalNotification[]): NotificationItem[] {
  return arrivals.map((arrival) => ({
    id: `arrival:${arrival.id}`,
    createdAt: notificationTime(arrival.createdAt),
    kind: 'room-arrival',
    title: 'Özel odaya katılım',
    detail: `${arrival.participantName}, “${arrival.roomName}” odasına girdi.`,
    arrival,
  }))
}

function createAdminRoomItems(requests: AdminRoomJoinRequest[]): NotificationItem[] {
  return requests.map((adminRoomRequest) => ({
    id: `admin-room:${adminRoomRequest.id}`,
    kind: 'admin-room',
    title: 'Yönetici çağrısı',
    detail: `${adminRoomRequest.requesterName}, “${adminRoomRequest.roomName}” odasına katılmanı istiyor.`,
    createdAt: notificationTime(adminRoomRequest.createdAt),
    adminRoomRequest,
  }))
}

export function Notifications({ host, onEnterRoom, onUnreadSendersChanged, onUnreadErrorChanged, showFlagNotifications }: Props) {
  const { features } = useSocialFeatures()
  const featuresRef = useRef(features)
  const [sessionToken, setSessionToken] = useState(() => localStorage.getItem(AUTH_TOKEN_KEY))
  const hasSession = Boolean(sessionToken)
  const { reportedAccountIds, error: reportedAccountsError, ready: reportedAccountsReady } = useReportedAccounts(hasSession)
  const [items, setItems] = useState<NotificationItem[]>([])
  const [friendRooms, setFriendRooms] = useState<FriendRoomOpenedNotification[]>([])
  const [roomArrivals, setRoomArrivals] = useState<NotificationItem[]>([])
  const [adminRoomRequests, setAdminRoomRequests] = useState<NotificationItem[]>([])
  const [open, setOpen] = useState(() => new URLSearchParams(location.search).get('notifications') === '1')
  const [seenNotificationIds, setSeenNotificationIds] = useState<Set<string>>(() => new Set())
  const [seenLoaded, setSeenLoaded] = useState(false)
  const [highlightedIds, setHighlightedIds] = useState<Set<string>>(() => new Set())
  const [seenError, setSeenError] = useState<string | null>(null)
  const [flags, setFlags] = useState<Okey101Flag[]>([])
  const [flagsOpen, setFlagsOpen] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [actionId, setActionId] = useState<string | null>(null)
  const [messageToast, setMessageToast] = useState<DirectMessage | null>(null)
  const [conversation, setConversation] = useState<Conversation | null>(null)
  const [friendAvatars, setFriendAvatars] = useState<Record<string, string | null | undefined>>({})
  const [friendPresence, setFriendPresence] = useState<Record<string, boolean>>({})
  const [friendPresenceLoaded, setFriendPresenceLoaded] = useState(false)
  const [messageDraft, setMessageDraft] = useState('')
  const [directMessageMenuId, setDirectMessageMenuId] = useState<string | null>(null)
  const [editingDirectMessageId, setEditingDirectMessageId] = useState<string | null>(null)
  const [directReplyTarget, setDirectReplyTarget] = useState<DirectMessage | null>(null)
  const [messageError, setMessageError] = useState<string | null>(null)
  const [messageBusy, setMessageBusy] = useState(false)
  const [reportWithdrawBusy, setReportWithdrawBusy] = useState(false)
  const [roomRights, setRoomRights] = useState<RoomRights | null>(null)
  const [roomCardGiftOpen, setRoomCardGiftOpen] = useState(false)
  const [roomCardGiftBusy, setRoomCardGiftBusy] = useState(false)
  const pendingCardGift = useRef<{ friendId: string; day: string; operationId: string } | null>(null)
  const [roomCardGiftNotice, setRoomCardGiftNotice] = useState<string | null>(null)
  const [messageAccess, setMessageAccess] = useState<MessageAccess | null>(null)
  const [messageClock, setMessageClock] = useState(() => Date.now())
  const [messagesLoading, setMessagesLoading] = useState(false)
  const [olderMessagesLoading, setOlderMessagesLoading] = useState(false)
  const [olderMessageError, setOlderMessageError] = useState<string | null>(null)
  const [readError, setReadError] = useState<string | null>(null)
  const [readRetry, setReadRetry] = useState(0)
  const [pageVisible, setPageVisible] = useState(() => document.visibilityState === 'visible' && document.hasFocus())
  const [messageHistory, setMessageHistory] = useState<{ friendId: string; messages: DirectMessage[]; hasMore: boolean }>({
    friendId: '',
    messages: [],
    hasMore: false,
  })
  const [unreadSenders, setUnreadSenders] = useState<Set<string>>(() => new Set())
  const [unreadError, setUnreadError] = useState<string | null>(null)
  const refreshRef = useRef<(() => Promise<void>) | null>(null)
  const refreshUnreadRef = useRef<(() => Promise<void>) | null>(null)
  const unreadRevision = useRef(0)
  const seenRevision = useRef(0)
  const markingSeen = useRef<symbol | null>(null)
  const readsInFlight = useRef(new Set<string>())
  const olderMessagesInFlight = useRef(new Set<string>())
  const conversationRef = useRef<Conversation | null>(null)
  const { names: typingNames, update: updateTyping, clear: clearTyping } = useTypingState()
  const { change: changeTyping, stop: stopTyping } = useTypingSender(
    (active) => {
      const friendId = conversation?.friendId
      return friendId ? setDirectTyping(friendId, active) : Promise.resolve()
    },
    (error) => setMessageError(error instanceof Error ? error.message : 'Yazma durumu gönderilemedi.'),
  )
  const messageToastTimer = useRef<number | null>(null)
  const directMessageLongPressTimer = useRef<number | null>(null)
  const directReactionBusy = useRef(false)
  const messageListRef = useRef<HTMLDivElement>(null)
  const scrollPositionAfterPrepend = useRef<{ friendId: string; scrollHeight: number; scrollTop: number } | null>(null)
  const lastMessageId = useRef<string | null>(null)
  const messages = useMemo(
    () => conversation?.friendId === messageHistory.friendId ? messageHistory.messages : [],
    [conversation?.friendId, messageHistory],
  )
  const outbox = useMessageOutbox(sessionToken, (message) => {
    window.dispatchEvent(new CustomEvent<DirectMessage>('togetherly:direct-message', { detail: message }))
    if (conversationRef.current?.friendId === message.toAccountId) {
      setMessageHistory((current) => ({
        friendId: message.toAccountId,
        messages: mergeMessages(current.friendId === message.toAccountId ? current.messages : [], [message]),
        hasMore: current.friendId === message.toAccountId ? current.hasMore : false,
      }))
    }
    void getWallet().then(({ balance }) => {
      if (localStorage.getItem(AUTH_TOKEN_KEY) === sessionToken)
        window.dispatchEvent(new CustomEvent('togetherly:wallet-balance-changed', { detail: balance }))
    }).catch((cause: unknown) => console.error('Altın bakiyesi yenilenemedi.', cause))
  })
  const pendingMessages = outbox.messages.filter((message) => message.friendId === conversation?.friendId)
  const lastPendingMessageId = pendingMessages.at(-1)?.id ?? null
  useEffect(() => () => {
    if (directMessageLongPressTimer.current !== null) window.clearTimeout(directMessageLongPressTimer.current)
  }, [])
  const friendRoomItems = useMemo(() => createFriendRoomItems(friendRooms), [friendRooms])
  const visibleItems = useMemo(() => latestNotifications([...items, ...roomArrivals, ...friendRoomItems, ...adminRoomRequests].filter((item) => {
    if (item.kind === 'admin-room') return features?.['admin-room-requests'] !== false
    const settingByKind = {
      friend: 'notify-friend-requests',
      room: 'notify-room-invites',
      'friend-room': 'notify-friend-public-rooms',
      'room-arrival': 'notify-room-arrivals',
      poke: 'notify-friend-pokes',
      'missed-call': 'notify-missed-calls',
    } as const
    return features?.[settingByKind[item.kind]] !== false
  })), [adminRoomRequests, features, friendRoomItems, items, roomArrivals])

  useEffect(() => {
    featuresRef.current = features
  }, [features])

  useEffect(() => {
    if (!seenLoaded || seenError || markingSeen.current) return
    const ids = [
      ...(open ? unreadNotificationIds(visibleItems, seenNotificationIds) : []),
      ...(showFlagNotifications && flagsOpen && pageVisible
        ? unreadFlagNotificationIds(flags, seenNotificationIds)
        : []),
    ].slice(0, 1000)
    if (ids.length === 0) return
    const operation = Symbol()
    markingSeen.current = operation
    seenRevision.current++
    void markNotificationsSeen(ids).then(() => {
      if (markingSeen.current !== operation) return
      seenRevision.current++
      markingSeen.current = null
      if (localStorage.getItem(AUTH_TOKEN_KEY) !== sessionToken) return
      setHighlightedIds((current) => new Set([...current, ...ids]))
      setSeenNotificationIds((current) => new Set([...current, ...ids]))
      void refreshRef.current?.()
    }).catch((e: unknown) => {
      if (markingSeen.current !== operation) return
      seenRevision.current++
      markingSeen.current = null
      if (localStorage.getItem(AUTH_TOKEN_KEY) === sessionToken)
        setSeenError(e instanceof Error ? `Bildirimler görüldü olarak kaydedilemedi: ${e.message}` : 'Bildirimler görüldü olarak kaydedilemedi.')
    })
  }, [open, visibleItems, flags, flagsOpen, pageVisible, showFlagNotifications, seenNotificationIds, seenLoaded, seenError, sessionToken])

  const openConversation = useCallback((friendId: string, friendName: string, avatarId?: string | null) => {
    stopTyping()
    clearTyping()
    setMessageToast(null)
    if (messageToastTimer.current !== null) window.clearTimeout(messageToastTimer.current)
    const nextConversation = { friendId, friendName }
    if (avatarId !== undefined) setFriendAvatars((current) => ({ ...current, [friendId]: avatarId }))
    conversationRef.current = nextConversation
    setConversation(nextConversation)
    setMessageError(null)
    setReadError(null)
    setMessageDraft('')
    setDirectReplyTarget(null)
    setEditingDirectMessageId(null)
    setMessageAccess(null)
    setRoomCardGiftOpen(false)
    setRoomCardGiftNotice(null)
    setMessageHistory({ friendId, messages: [], hasMore: false })
    setOlderMessagesLoading(false)
    setOlderMessageError(null)
    scrollPositionAfterPrepend.current = null
    setMessagesLoading(true)
  }, [stopTyping, clearTyping])

  const closeConversation = useCallback(() => {
    stopTyping()
    clearTyping()
    conversationRef.current = null
    setConversation(null)
    setRoomCardGiftOpen(false)
    setRoomCardGiftNotice(null)
    setOlderMessagesLoading(false)
    setOlderMessageError(null)
    scrollPositionAfterPrepend.current = null
  }, [stopTyping, clearTyping])

  useEffect(() => {
    if (!conversation) return
    let active = true
    let revision = 0
    const refresh = () => {
      const request = ++revision
      void getMessageAccess(conversation.friendId).then((result) => {
        if (active && request === revision) setMessageAccess(result)
      }).catch((e: unknown) => {
        if (active && request === revision) setMessageError(e instanceof Error ? e.message : 'Mesajlaşma koşulları alınamadı.')
      })
    }
    const onMessage = (event: Event) => {
      const message = (event as CustomEvent<DirectMessage>).detail
      if (message && (message.fromAccountId === conversation.friendId || message.toAccountId === conversation.friendId)) refresh()
    }
    refresh()
    const timer = window.setInterval(refresh, 30000)
    window.addEventListener('togetherly:social-features-changed', refresh)
    window.addEventListener('togetherly:direct-message', onMessage)
    return () => {
      active = false
      window.clearInterval(timer)
      window.removeEventListener('togetherly:social-features-changed', refresh)
      window.removeEventListener('togetherly:direct-message', onMessage)
    }
  }, [conversation])

  useEffect(() => {
    const friendId = conversation?.friendId
    if (!friendId || !messageAccess?.active || messageAccess.expiresAt === null) return
    const updateClock = () => setMessageClock(Date.now())
    updateClock()
    const timer = window.setInterval(updateClock, 1000)
    return () => window.clearInterval(timer)
  }, [conversation?.friendId, messageAccess?.active, messageAccess?.expiresAt])

  useEffect(() => {
    onUnreadSendersChanged([...unreadSenders])
  }, [onUnreadSendersChanged, unreadSenders])
  useEffect(() => {
    onUnreadErrorChanged(unreadError)
  }, [onUnreadErrorChanged, unreadError])

  useEffect(() => {
    const handleOpenConversation = (event: Event) => {
      const detail = (event as CustomEvent<Conversation>).detail
      if (detail?.friendId && detail?.friendName) openConversation(detail.friendId, detail.friendName, detail.avatarId)
    }
    window.addEventListener('togetherly:open-direct-message', handleOpenConversation)
    return () => window.removeEventListener('togetherly:open-direct-message', handleOpenConversation)
  }, [openConversation])

  useEffect(() => {
    const handleMissedCall = () => { void refreshRef.current?.() }
    window.addEventListener('togetherly:missed-call', handleMissedCall)
    return () => window.removeEventListener('togetherly:missed-call', handleMissedCall)
  }, [])

  useEffect(() => {
    if (!('serviceWorker' in navigator)) return
    const handleNotificationClick = (event: MessageEvent<unknown>) => {
      const data = event.data
      if (
        typeof data === 'object' && data !== null &&
        'type' in data && data.type === 'open-direct-message' &&
        'friendId' in data && typeof data.friendId === 'string' &&
        'friendName' in data && typeof data.friendName === 'string'
      ) openConversation(data.friendId, data.friendName)
      else if (typeof data === 'object' && data !== null && 'type' in data && data.type === 'open-notifications')
        setOpen(true)
    }
    navigator.serviceWorker.addEventListener('message', handleNotificationClick)
    return () => navigator.serviceWorker.removeEventListener('message', handleNotificationClick)
  }, [openConversation])

  useEffect(() => {
    if (!hasSession) return
    const url = new URL(location.href)
    const friendId = url.searchParams.get('messageFrom')
    const friendName = url.searchParams.get('senderName')
    // Open a notification deep link when its authenticated session becomes available.
    // oxlint-disable-next-line react/set-state-in-effect
    if (friendId && friendName) openConversation(friendId, friendName)
    else if (url.searchParams.get('notifications') !== '1') return
    for (const key of ['messageFrom', 'senderName', 'notifications']) url.searchParams.delete(key)
    history.replaceState(history.state, '', `${url.pathname}${url.search}${url.hash}`)
  }, [hasSession, openConversation])

  useEffect(() => {
    conversationRef.current = conversation
  }, [conversation])

  useEffect(() => {
    if (!conversation) return
    let active = true
    void getRoomRights()
      .then((rights) => { if (active) setRoomRights(rights) })
      .catch(() => { if (active) setRoomRights(null) })
    return () => { active = false }
  }, [conversation])

  useEffect(() => {
    const syncVisibility = () => setPageVisible(document.visibilityState === 'visible' && document.hasFocus())
    document.addEventListener('visibilitychange', syncVisibility)
    window.addEventListener('focus', syncVisibility)
    window.addEventListener('blur', syncVisibility)
    return () => {
      document.removeEventListener('visibilitychange', syncVisibility)
      window.removeEventListener('focus', syncVisibility)
      window.removeEventListener('blur', syncVisibility)
    }
  }, [])

  useEffect(() => {
    if (!conversation) {
      return
    }
    let cancelled = false
    getDirectMessages(conversation.friendId)
      .then((page) => {
        if (!cancelled) {
          setMessageHistory((current) => ({
            friendId: conversation.friendId,
            messages: mergeMessages(current.friendId === conversation.friendId ? current.messages : [], page.messages),
            hasMore: page.hasMore,
          }))
        }
      })
      .catch((e: unknown) => {
        if (!cancelled) setMessageError(e instanceof Error ? e.message : 'Mesajlar yüklenemedi.')
      })
      .finally(() => {
        if (!cancelled) setMessagesLoading(false)
      })
    return () => { cancelled = true }
  }, [conversation])

  const loadOlderMessages = useCallback(async () => {
    const activeConversation = conversationRef.current
    const oldestMessage = messages[0]
    if (!activeConversation || !oldestMessage || !messageHistory.hasMore || messagesLoading ||
      olderMessagesInFlight.current.has(activeConversation.friendId)) return

    const friendId = activeConversation.friendId
    olderMessagesInFlight.current.add(friendId)
    setOlderMessagesLoading(true)
    setOlderMessageError(null)
    try {
      const page = await getDirectMessages(friendId, oldestMessage.id)
      if (conversationRef.current?.friendId !== friendId) return
      const list = messageListRef.current
      scrollPositionAfterPrepend.current = page.messages.length > 0 && list
        ? { friendId, scrollHeight: list.scrollHeight, scrollTop: list.scrollTop }
        : null
      setMessageHistory((current) => current.friendId !== friendId ? current : {
        ...current,
        messages: mergeMessages(page.messages, current.messages),
        hasMore: page.hasMore,
      })
    } catch (e) {
      if (conversationRef.current?.friendId === friendId)
        setOlderMessageError(e instanceof Error ? e.message : 'Önceki mesajlar yüklenemedi.')
    } finally {
      olderMessagesInFlight.current.delete(friendId)
      if (conversationRef.current?.friendId === friendId) setOlderMessagesLoading(false)
    }
  }, [messageHistory.hasMore, messages, messagesLoading])

  useEffect(() => {
    if (!conversation || !pageVisible || messagesLoading) return
    const lastUnread = messages.filter((message) => message.fromAccountId === conversation.friendId && !message.seenAt).at(-1)
    if (!lastUnread) return
    const key = `${conversation.friendId}:${lastUnread.id}`
    if (readsInFlight.current.has(key)) return
    readsInFlight.current.add(key)
    void markDirectMessagesRead(conversation.friendId, lastUnread.id)
      .then((result) => {
        const receipts = new Map(result.receipts.map((receipt) => [receipt.messageId, receipt.seenAt]))
        setMessageHistory((current) => current.friendId !== conversation.friendId ? current : {
          ...current,
          messages: current.messages.map((message) => receipts.has(message.id) ? { ...message, seenAt: receipts.get(message.id) } : message),
        })
        if (conversationRef.current?.friendId === conversation.friendId) setReadError(null)
        unreadRevision.current++
        void refreshUnreadRef.current?.()
      })
      .catch((e: unknown) => {
        if (conversationRef.current?.friendId === conversation.friendId)
          setReadError(e instanceof Error ? `Görüldü bilgisi kaydedilemedi: ${e.message}` : 'Görüldü bilgisi kaydedilemedi.')
      })
      .finally(() => { readsInFlight.current.delete(key) })
  }, [conversation, pageVisible, messagesLoading, messages, readRetry])

  useEffect(() => {
    const list = messageListRef.current
    if (!list) return
    const anchor = scrollPositionAfterPrepend.current
    const latestMessageId = lastPendingMessageId ?? messages.at(-1)?.id ?? null
    if (anchor && anchor.friendId === conversation?.friendId) {
      list.scrollTop = anchor.scrollTop + list.scrollHeight - anchor.scrollHeight
      scrollPositionAfterPrepend.current = null
    } else if (latestMessageId !== lastMessageId.current) {
      list.scrollTo({ top: list.scrollHeight })
    }
    lastMessageId.current = latestMessageId
  }, [conversation?.friendId, messages, lastPendingMessageId])

  useEffect(() => () => {
    if (messageToastTimer.current !== null) window.clearTimeout(messageToastTimer.current)
  }, [])

  useEffect(() => {
    const syncSession = () => {
      const token = localStorage.getItem(AUTH_TOKEN_KEY)
      setSessionToken(token)
      if (token !== sessionToken) {
        setItems([])
        setFriendRooms([])
        setRoomArrivals([])
        setAdminRoomRequests([])
        setSeenNotificationIds(new Set())
        setSeenLoaded(false)
        setHighlightedIds(new Set())
        setSeenError(null)
        setFlags([])
        setFlagsOpen(false)
        setOpen(false)
        seenRevision.current++
        markingSeen.current = null
        setMessageToast(null)
        setConversation(null)
        conversationRef.current = null
        setFriendAvatars({})
        setFriendPresence({})
        setFriendPresenceLoaded(false)
        setUnreadSenders(new Set())
        setUnreadError(null)
        unreadRevision.current++
        setMessageHistory({ friendId: '', messages: [], hasMore: false })
        setReadError(null)
        setMessagesLoading(false)
        setOlderMessagesLoading(false)
        setOlderMessageError(null)
        scrollPositionAfterPrepend.current = null
        if (messageToastTimer.current !== null) window.clearTimeout(messageToastTimer.current)
        setError(null)
      }
    }
    window.addEventListener(SESSION_CHANGED_EVENT, syncSession)
    window.addEventListener('storage', syncSession)
    return () => {
      window.removeEventListener(SESSION_CHANGED_EVENT, syncSession)
      window.removeEventListener('storage', syncSession)
    }
  }, [sessionToken])

  useEffect(() => {
    if (!hasSession || !sessionToken) {
      return
    }

    let cancelled = false
    let refreshing = false
    let refreshRequested = false
    let pollTimer = 0
    let reconnectTimer = 0
    let connection: HubConnection | null = null
    let hasConnected = false
    let unreadRefreshing = false
    let unreadRefreshRequested = false

    const refreshUnread = async () => {
      if (unreadRefreshing) {
        unreadRefreshRequested = true
        return
      }
      unreadRefreshing = true
      try {
        const revision = unreadRevision.current
        const summaries = await getDirectConversationSummaries()
        if (cancelled) return
        if (revision !== unreadRevision.current) {
          unreadRefreshRequested = true
          return
        }
        setUnreadSenders(new Set(summaries.filter((summary) => summary.hasUnread).map((summary) => summary.friendId)))
        setUnreadError(null)
      } catch (e) {
        if (!cancelled) setUnreadError(e instanceof Error ? `Mesaj durumu alınamadı: ${e.message}` : 'Mesaj durumu alınamadı.')
      } finally {
        unreadRefreshing = false
        if (unreadRefreshRequested && !cancelled) {
          unreadRefreshRequested = false
          void refreshUnread()
        }
      }
    }
    refreshUnreadRef.current = refreshUnread

    const refresh = async () => {
      if (refreshing) {
        refreshRequested = true
        return
      }
      refreshing = true
      try {
        const revision = seenRevision.current
        const [overview, invites, pokes, missedCalls, notifications] = await Promise.all([
          getFriends(), getRoomInvitations(), getFriendPokes(), getMissedCalls(), getNotifications(),
        ])
        if (cancelled) return
        const nextArrivals = createArrivalItems(notifications.arrivals)
        const nextAdminRoomRequests = createAdminRoomItems(notifications.adminRoomRequests)
        const nextFriendRooms = notifications.friendRooms
        const nextItems = createItems(overview.incomingRequests, invites, pokes, missedCalls)
        if (revision !== seenRevision.current && !markingSeen.current) {
          refreshRequested = true
        } else if (!markingSeen.current) {
          setSeenNotificationIds(new Set(notifications.seenIds))
          setSeenLoaded(true)
        }
        setRoomArrivals(nextArrivals)
        setFriendRooms(nextFriendRooms)
        setFriendAvatars(Object.fromEntries(overview.friends.map((friend) => [friend.id, friend.avatarId])))
        setFriendPresence(Object.fromEntries(overview.friends.map((friend) => [friend.id, friend.isOnline])))
        setFriendPresenceLoaded(true)
        setItems(nextItems)
        setAdminRoomRequests(nextAdminRoomRequests)
        setError(null)
        window.dispatchEvent(new CustomEvent<SocialUpdate>(SOCIAL_UPDATED_EVENT, {
          detail: {
            friends: overview.friends,
            incomingRequests: overview.incomingRequests,
            outgoingRequests: overview.outgoingRequests,
            roomInvitations: invites,
          },
        }))
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : 'Bildirimler alınamadı.')
      } finally {
        refreshing = false
        if (refreshRequested && !cancelled) {
          refreshRequested = false
          void refresh()
        }
      }
    }

    const schedulePoll = () => {
      if (cancelled) return
      pollTimer = window.setTimeout(() => {
        void refresh().finally(schedulePoll)
        void refreshUnread()
      }, 10000)
    }

    void refresh()
    void refreshUnread()
    schedulePoll()

    connection = new HubConnectionBuilder()
      .withUrl(deviceHubUrl(`${API_BASE}/hubs/room`), { accessTokenFactory: () => localStorage.getItem(AUTH_TOKEN_KEY) ?? '' })
      .withAutomaticReconnect([0, 1000, 3000, 5000, 10000, 20000])
      .configureLogging(LogLevel.Error)
      .build()
    connection.on('accessBlocked', (detail: string) =>
      window.dispatchEvent(new CustomEvent('togetherly:access-blocked', { detail })))
    const likeConnection = connection
    const likeTransport = {
      token: sessionToken,
      load: (accountId: string) => likeConnection.invoke<WatchedLikes>('WatchMemberLikes', accountId),
    }
    connection.on('avatarRemoved', (avatarId: string) =>
      window.dispatchEvent(new CustomEvent('togetherly:avatar-removed', { detail: avatarId })))
    connection.on('walletBalanceChanged', (balance: number) =>
      window.dispatchEvent(new CustomEvent('togetherly:wallet-balance-changed', { detail: balance })))
    connection.on('memberLikeCountChanged', (accountId: string, count: number, revision: number) => {
      updateProfileLikes(accountId, sessionToken, count, revision)
    })
    connection.on('watchedMemberLikesChanged', (accountId: string, count: number, revision: number) =>
      updateWatchedMemberLikes(accountId, sessionToken, count, revision))
    connection.on('memberLikedByYou', (accountId: string, count: number, revision: number) =>
      updateWatchedMemberLikes(accountId, sessionToken, count, revision, true))
    connection.on('avatarSettingsChanged', () => window.dispatchEvent(new Event('togetherly:avatar-settings-refresh')))
    connection.on('friendRequestReceived', () => { void refresh() })
    connection.on('friendPokeReceived', () => { void refresh() })
    connection.on('roomInvitationReceived', () => { void refresh() })
    connection.on('friendRoomOpened', () => { void refresh() })
    connection.on('okey101FlagsChanged', () => window.dispatchEvent(new Event('togetherly:okey101-flags-changed')))
    connection.on('adminRoomJoinRequestReceived', () => {
      void refresh()
      window.dispatchEvent(new Event('togetherly:admin-room-requests-changed'))
    })
    connection.on('adminInvisibleModeChanged', (invisible: boolean) => {
      window.dispatchEvent(new CustomEvent<boolean>('togetherly:admin-invisible-mode-changed', { detail: invisible }))
    })
    connection.on('privateRoomParticipantJoined', () => { void refresh() })
    connection.on('notificationsSeen', () => { void refresh() })
    connection.on('directMessageReceived', (message: DirectMessage) => {
      unreadRevision.current++
      setUnreadSenders((current) => new Set(current).add(message.fromAccountId))
      window.dispatchEvent(new CustomEvent<DirectMessage>('togetherly:direct-message', { detail: message }))
      if (featuresRef.current?.['notify-direct-messages'] !== false) {
        setMessageToast(message)
        if (messageToastTimer.current !== null) window.clearTimeout(messageToastTimer.current)
        messageToastTimer.current = window.setTimeout(() => {
          setMessageToast((current) => current?.id === message.id ? null : current)
          messageToastTimer.current = null
        }, 3000)
      }
      const activeConversation = conversationRef.current
      if (activeConversation?.friendId === message.fromAccountId)
        setMessageHistory((current) => ({
          friendId: activeConversation.friendId,
          messages: mergeMessages(current.friendId === activeConversation.friendId ? current.messages : [], [message]),
          hasMore: current.friendId === activeConversation.friendId ? current.hasMore : false,
        }))
    })
    connection.on('groupMessage', () => window.dispatchEvent(new Event('togetherly:group-message')))
    connection.on('groupMembershipChanged', () => window.dispatchEvent(new Event('togetherly:group-membership-changed')))
    connection.on('directTyping', (accountId: string, id: string, name: string, active: boolean) => {
      if (conversationRef.current?.friendId === accountId) updateTyping(id, name, active)
    })
    connection.on('directMessageSent', (message: DirectMessage) => {
      window.dispatchEvent(new CustomEvent<DirectMessage>('togetherly:direct-message', { detail: message }))
      const active = conversationRef.current
      if (active?.friendId === message.toAccountId)
        setMessageHistory((current) => ({
          friendId: active.friendId,
          messages: mergeMessages(current.friendId === active.friendId ? current.messages : [], [message]),
          hasMore: current.friendId === active.friendId ? current.hasMore : false,
        }))
    })
    connection.on('directMessageEdited', (message: DirectMessage) => {
      setMessageHistory((current) => ({
        ...current,
        messages: current.messages.map((item) => item.id === message.id
          ? message
          : item.replyToMessageId === message.id && message.isDeleted
            ? { ...item, replyToText: message.text || 'Mesaj silindi' }
            : item),
      }))
    })
    connection.on('directMessageReactions', (messageId: string, reactions: Record<string, string> | null) => {
      setMessageHistory((current) => ({
        ...current,
        messages: current.messages.map((item) => item.id === messageId ? { ...item, reactions } : item),
      }))
    })
    connection.on('directMessageDeleted', (detail: { messageId: string }) => {
      setMessageHistory((current) => ({
        ...current,
        messages: current.messages.map((item) => item.id === detail.messageId
          ? { ...item, isDeleted: true, text: '' }
          : item.replyToMessageId === detail.messageId
            ? { ...item, replyToText: 'Mesaj silindi' }
            : item),
      }))
    })
    connection.on('directMessagesRead', (result: DirectMessagesRead) => {
      const receipts = new Map(result.receipts.map((receipt) => [receipt.messageId, receipt.seenAt]))
      const active = conversationRef.current
      if (active && (active.friendId === result.readerAccountId || active.friendId === result.friendId))
        setMessageHistory((current) => current.friendId !== active.friendId ? current : {
          ...current,
          messages: current.messages.map((message) => receipts.has(message.id) ? { ...message, seenAt: receipts.get(message.id) } : message),
        })
      unreadRevision.current++
      void refreshUnread()
    })
    connection.on('friendshipUpdated', () => { void refresh(); void refreshUnread() })
    connection.on('socialFeaturesChanged', () => { window.dispatchEvent(new Event('togetherly:social-features-changed')) })
    connection.onreconnecting(() => setMemberLikesTransport(null))
    connection.onreconnected(() => {
      if (cancelled) return
      refreshProfileLikesForSession(sessionToken, getMyLikeCount)
      setMemberLikesTransport(likeTransport)
      window.dispatchEvent(new Event('togetherly:avatar-settings-refresh'))
      window.dispatchEvent(new Event('togetherly:okey101-flags-changed'))
      void refresh()
      void refreshUnread()
      window.dispatchEvent(new Event('togetherly:direct-messages-refresh'))
    })
    const startConnection = () => {
      if (cancelled || !connection || connection.state !== HubConnectionState.Disconnected) return
      void connection.start()
        .then(() => {
          if (cancelled) return
          if (hasConnected) refreshProfileLikesForSession(sessionToken, getMyLikeCount)
          hasConnected = true
          setMemberLikesTransport(likeTransport)
          window.dispatchEvent(new Event('togetherly:avatar-settings-refresh'))
          void refresh()
        })
        .catch(() => {
          if (!cancelled) {
            reconnectTimer = window.setTimeout(startConnection, 5000)
          }
        })
    }
    connection.onclose(() => {
      if (cancelled) return
      setMemberLikesTransport(null)
      reconnectTimer = window.setTimeout(startConnection, 5000)
    })
    startConnection()

    refreshRef.current = refresh
    return () => {
      refreshUnreadRef.current = null
      cancelled = true
      setMemberLikesTransport(null)
      window.clearTimeout(pollTimer)
      window.clearTimeout(reconnectTimer)
      refreshRef.current = null
      if (connection) void connection.stop()
    }
  }, [hasSession, sessionToken, updateTyping])

  const handleAction = async (item: NotificationItem) => {
    if (item.kind === 'admin-room') {
      setActionId(item.id)
      setError(null)
      try {
        const access = await createAdminRoomJoinAccess(item.adminRoomRequest.id)
        if (!await onEnterRoom(access.joinCode, localStorage.getItem(DISPLAY_NAME_KEY)?.trim() || 'Admin')) return
        setOpen(false)
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Odaya katılma çağrısı işlenemedi.')
      } finally { setActionId(null) }
      return
    }
    if (item.kind === 'poke' || item.kind === 'missed-call') {
      setActionId(item.id)
      setError(null)
      try {
        if (item.kind === 'poke') await dismissFriendPoke(item.poke.id)
        else await dismissMissedCall(item.missedCall.id)
        await refreshRef.current?.()
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Bildirim kapatılamadı.')
      } finally {
        setActionId(null)
      }
      return
    }
    if (item.kind === 'room-arrival') {
      setActionId(item.id)
      setError(null)
      try {
        if (!await onEnterRoom(item.arrival.joinCode, localStorage.getItem(DISPLAY_NAME_KEY)?.trim() || 'Misafir',
          () => ensureRoomJoinable(item.arrival.joinCode))) return
        await deleteRoomArrivalNotification(item.arrival.id)
        setRoomArrivals((current) => current.filter((arrival) => arrival.id !== item.id))
        setOpen(false)
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Bildirim güncellenemedi.')
      } finally {
        setActionId(null)
      }
      return
    }

    if (item.kind === 'friend-room') {
      setActionId(item.id)
      setError(null)
      try {
        if (!await onEnterRoom(item.friendRoom.joinCode, localStorage.getItem(DISPLAY_NAME_KEY)?.trim() || 'Misafir',
          () => ensureRoomJoinable(item.friendRoom.joinCode))) return
        await deleteFriendRoomOpenedNotification(item.friendRoom.roomId)
        setFriendRooms((current) => current.filter((friendRoom) => friendRoom.roomId !== item.friendRoom.roomId))
        setOpen(false)
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Odaya katılma bildirimi işlenemedi.')
      } finally {
        setActionId(null)
      }
      return
    }

    if (item.kind === 'room') {
      setActionId(item.id)
      setError(null)
      try {
        const beforeEnter = async () => {
          if (item.invite.requiresAcceptance) {
            await acceptRoomInvitation(item.invite.roomId)
            await refreshRef.current?.()
          }
          await ensureRoomJoinable(item.invite.joinCode)
        }
        if (await onEnterRoom(item.invite.joinCode, localStorage.getItem(DISPLAY_NAME_KEY)?.trim() || 'Misafir', beforeEnter))
          setOpen(false)
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Oda daveti kabul edilemedi.')
      } finally {
        setActionId(null)
      }
      return
    }

    setActionId(item.id)
    setError(null)
    try {
      await acceptFriendRequest(item.request.accountId)
      await refreshRef.current?.()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Arkadaşlık isteği kabul edilemedi.')
    } finally {
      setActionId(null)
    }
  }

  const declineRoom = async (item: NotificationItem) => {
    if (item.kind !== 'room') return
    setActionId(item.id)
    setError(null)
    try {
      await declineRoomInvitation(item.invite.roomId)
      await refreshRef.current?.()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Oda daveti reddedilemedi.')
    } finally {
      setActionId(null)
    }
  }

  const dismissAdminRoomRequest = async (item: NotificationItem) => {
    if (item.kind !== 'admin-room') return
    setActionId(item.id)
    setError(null)
    try {
      await deleteAdminRoomJoinRequest(item.adminRoomRequest.id)
      setAdminRoomRequests((current) => current.filter((request) => request.id !== item.id))
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Yönetici çağrısı kapatılamadı.')
    } finally { setActionId(null) }
  }

  const sendRoomCardGift = async (day: string) => {
    if (!conversation || roomCardGiftBusy) return
    if (!window.confirm(`${conversation.friendName} kişisine oda açma kartı gönderilsin mi?`)) return
    setRoomCardGiftBusy(true)
    setMessageError(null)
    const friendId = conversation.friendId
    const pending = pendingCardGift.current
    const operationId = pending?.friendId === friendId && pending.day === day ? pending.operationId : crypto.randomUUID()
    pendingCardGift.current = { friendId, day, operationId }
    try {
      const { message } = await giftRoomCard(friendId, day, operationId)
      pendingCardGift.current = null
      if (conversationRef.current?.friendId === friendId) {
        setMessageHistory((current) => ({
          friendId, messages: mergeMessages(current.friendId === friendId ? current.messages : [], [message]),
          hasMore: current.friendId === friendId ? current.hasMore : false,
        }))
      }
      window.dispatchEvent(new CustomEvent<DirectMessage>('togetherly:direct-message', { detail: message }))
      setRoomCardGiftOpen(false)
      setRoomCardGiftNotice(`${conversation.friendName} kişisine oda açma kartı gönderildi.`)
      setMessageToast(null)
      window.dispatchEvent(new CustomEvent('togetherly:room-card-gifted', {
        detail: { friendId: conversation.friendId, friendName: conversation.friendName },
      }))
      try {
        setRoomRights(await getRoomRights())
      } catch (e) {
        setRoomRights(null)
        setMessageError(e instanceof Error ? `Kart gönderildi ancak kartların güncellenemedi: ${e.message}` : 'Kart gönderildi ancak kartların güncellenemedi.')
      }
    } catch (e) {
      setMessageError(e instanceof Error ? e.message : 'Oda kartı gönderilemedi.')
    } finally {
      setRoomCardGiftBusy(false)
    }
  }

  const queueMessage = (
    draft: string, clearDraft: boolean, terms?: Omit<QueuedMessageTerms, 'operationId'>,
  ) => {
    if (!conversation) return
    try {
      outbox.enqueue(conversation.friendId, conversation.friendName, draft.trim(), directReplyTarget?.id, terms)
      if (clearDraft) setMessageDraft('')
      setDirectReplyTarget(null)
      stopTyping()
    } catch (e) {
      setMessageError(e instanceof Error ? `Mesaj kaydedilemedi: ${e.message}` : 'Mesaj kaydedilemedi.')
    }

  }

  const reactToMessage = async (messageId: string, emoji: string) => {
    if (!conversation || directReactionBusy.current) return
    directReactionBusy.current = true
    setDirectMessageMenuId(null)
    setMessageError(null)
    try {
      const reactions = await reactToDirectMessage(conversation.friendId, messageId, emoji)
      if (conversationRef.current?.friendId === conversation.friendId)
        setMessageHistory((current) => ({ ...current, messages: current.messages.map((message) =>
          message.id === messageId ? { ...message, reactions } : message) }))
    } catch (e) {
      if (conversationRef.current?.friendId === conversation.friendId)
        setMessageError(e instanceof Error ? e.message : 'Tepki gönderilemedi.')
    } finally { directReactionBusy.current = false }
  }

  const withdrawConversationReport = async () => {
    if (!conversation || reportWithdrawBusy) return
    setReportWithdrawBusy(true)
    setMessageError(null)
    try {
      await withdrawMemberReport(conversation.friendId)
    } catch (failure) {
      setMessageError(failure instanceof Error ? failure.message : 'Rapor kaldırılamadı.')
    } finally {
      setReportWithdrawBusy(false)
    }
  }

  const sendMessage = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!conversation) return
    if (!messageDraft.trim()) {
      setMessageError('Önce bir mesaj yaz.')
      return
    }
    const submittedDraft = messageDraft
    setMessageError(null)
    if (!editingDirectMessageId) {
      if (messageBusy) return
      const target = conversation
      setMessageBusy(true)
      try {
        if (!navigator.onLine) {
          queueMessage(submittedDraft, true)
          return
        }
        const access = await getMessageAccess(target.friendId)
        if (conversationRef.current?.friendId !== target.friendId) return
        const confirmStart = !access.active && access.price > 0
        if (confirmStart) {
          const duration = access.durationMinutes === null ? '' : ` · ${access.durationMinutes} dakika`
          if (!window.confirm(`Mesajlaşma süresi dolmuş. ${access.price} altın${duration} karşılığında süreyi uzatıp mesajı göndermek istiyor musun?`))
            return
        }
        if (conversationRef.current?.friendId !== target.friendId) return
        queueMessage(submittedDraft, true, {
          expectedPrice: access.price,
          expectedDurationMinutes: access.durationMinutes,
          confirmStart,
        })
      } catch (e) {
        if (conversationRef.current?.friendId === target.friendId)
          setMessageError(e instanceof Error ? `Mesajlaşma süresi kontrol edilemedi: ${e.message}` : 'Mesajlaşma süresi kontrol edilemedi.')
      } finally {
        setMessageBusy(false)
      }
      return
    }
    if (messageBusy) {
      setMessageError('Mesaj düzenlemesi devam ediyor.')
      return
    }
    setMessageBusy(true)
    stopTyping()
    try {
      const message = await editDirectMessage(conversation.friendId, editingDirectMessageId, messageDraft.trim())
      if (conversationRef.current?.friendId === conversation.friendId) {
        setMessageHistory((current) => ({
          ...current,
          messages: current.messages.map((item) => item.id === message.id ? message : item),
        }))
        setEditingDirectMessageId(null)
        setMessageDraft((current) => current === submittedDraft ? '' : current)
      }
    } catch (e) {
      if (conversationRef.current?.friendId === conversation.friendId)
        setMessageError(e instanceof Error ? e.message : 'Mesaj düzenlenemedi.')
    } finally {
      setMessageBusy(false)
    }
  }

  if (!hasSession || !host) return null

  const unreadNotificationCount = seenLoaded
    ? unreadNotificationIds(visibleItems, seenNotificationIds).length
    : 0

  const renderItem = (item: NotificationItem) => (
    <article className={`notification-item${seenLoaded && (!seenNotificationIds.has(item.id) || highlightedIds.has(item.id)) ? ' unread' : ''}`} key={item.id}>
      <div className="notification-item-copy">
        <strong>{item.title}</strong>
        <span>{item.detail}</span>
      </div>
      <div className="notification-item-actions">
        <button className="secondary-button" disabled={actionId !== null || (item.kind === 'friend' && !features?.['friend-requests'])} onClick={() => void handleAction(item)}>
          {actionId === item.id ? 'Bekle…' : item.kind === 'poke' || item.kind === 'missed-call' ? 'Kapat' : item.kind === 'friend' ? 'Kabul et' : item.kind === 'room' && item.invite.requiresAcceptance ? 'Kabul et' : item.kind === 'admin-room' ? 'Odaya katıl' : 'Odaya git'}
        </button>
        {item.kind === 'admin-room' && (
          <button className="ghost-button" disabled={actionId !== null} onClick={() => void dismissAdminRoomRequest(item)}>Kapat</button>
        )}
        {item.kind === 'room' && item.invite.requiresAcceptance && (
          <button className="ghost-button" disabled={actionId !== null} onClick={() => void declineRoom(item)}>
            Reddet
          </button>
        )}
      </div>
    </article>
  )

  return createPortal((
    <>
      <div className="notification-widget">
        <button
          className={`notification-bell${unreadNotificationCount > 0 ? ' has-unread' : ''}`}
          aria-label={unreadNotificationCount > 0 ? `Bildirimler, ${unreadNotificationCount} yeni bildirim` : 'Bildirimler'}
          aria-expanded={open}
          aria-controls="notification-panel"
          onClick={() => {
            if (!open) {
              setHighlightedIds(new Set())
              setSeenError(null)
            }
            setOpen(!open)
          }}
        >
          <svg aria-hidden="true" viewBox="0 0 24 24">
            <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4" />
          </svg>
          {unreadNotificationCount > 0 && (
            <span className="notification-count">{unreadNotificationCount > 99 ? '99+' : unreadNotificationCount}</span>
          )}
        </button>
          <section className="notification-panel" id="notification-panel" aria-label="Bildirimler" hidden={!open}>
            <header className="notification-heading">
              <h2>Bildirimler</h2>
              <button className="notification-dismiss" aria-label="Bildirimleri kapat" onClick={() => setOpen(false)}>
                ×
              </button>
            </header>
            {sessionToken && <PushNotificationSettings key={sessionToken} sessionToken={sessionToken} />}
            {outbox.error && <p className="form-error small" role="alert">{outbox.error}</p>}
            {outbox.messages.length > 0 && (
              <div className="notification-list">
                {outbox.messages.filter((message) => message.blocked).map((message) => (
                  <button className="secondary-button" data-audit-action="message-open-conversation" key={message.id} onClick={() => openConversation(message.friendId, message.friendName)}>
                    {message.friendName}: Mesaj gönderilemedi
                  </button>
                ))}
                <p className="account-empty">{outbox.messages.length} mesaj bekliyor.</p>
              </div>
            )}
            {visibleItems.length === 0 ? (
              <p className="account-empty">Şimdilik yeni bildirimin yok.</p>
            ) : (
              <div className="notification-list">
                {visibleItems.map((item) => renderItem(item))}
              </div>
            )}
            {error && <TransientError message={error} onDismiss={() => setError(null)}><p className="form-error">{error}</p></TransientError>}
            {seenError && <TransientError message={seenError}><p className="form-error">{seenError}</p></TransientError>}
          </section>
      </div>
      {showFlagNotifications && <FlagNotifications key={sessionToken} onEnterRoom={onEnterRoom}
        flags={flags} setFlags={setFlags} open={flagsOpen} setOpen={setFlagsOpen}
        seenIds={seenNotificationIds} seenLoaded={seenLoaded} seenError={seenError}
        retrySeen={() => setSeenError(null)} />}
      {messageToast && features?.['notify-direct-messages'] !== false && createPortal(
        <div className="direct-message-toast" role="status">
          <Avatar avatarId={friendAvatars[messageToast.fromAccountId]} name={messageToast.fromDisplayName} />
          <strong>Yeni mesaj · {messageToast.fromDisplayName}
            {reportedAccountIds.has(messageToast.fromAccountId) && <small className="reported-message-mark">🚫 Raporlu kişi</small>}
          </strong>
          <span>{!reportedAccountsReady ? 'Mesaj önizlemesi yükleniyor…' : reportedAccountIds.has(messageToast.fromAccountId) ? 'Raporlu kişinin mesajı gizlendi.' : directMessageText(messageToast)}</span>
          <button
            type="button"
            className="direct-message-toast-open"
            data-audit-action="message-open-conversation"
            onClick={() => openConversation(messageToast.fromAccountId, messageToast.fromDisplayName)}
          >Mesajı aç</button>
          <button
            type="button"
            className="direct-message-toast-dismiss"
            aria-label="Bildirimi kapat"
            title="Kapat"
            onClick={() => {
              if (messageToastTimer.current !== null) window.clearTimeout(messageToastTimer.current)
              messageToastTimer.current = null
              setMessageToast(null)
            }}
          >×</button>
        </div>,
        document.body,
      )}
      {conversation && createPortal(
        <div
          className="direct-message-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) closeConversation()
          }}
        >
          <section className="direct-message-dialog" role="dialog" aria-modal="true" aria-label={`${conversation.friendName} ile mesajlaşma`}>
            <header className="direct-message-heading">
              <Avatar avatarId={friendAvatars[conversation.friendId]} name={conversation.friendName} />
              <div>
                <p className="eyebrow">ÖZEL MESAJ</p>
                <h2 title={conversation.friendName}>{conversation.friendName}
                  {reportedAccountIds.has(conversation.friendId) && <span className="reported-account-label">🚫 Raporlu kişi</span>}
                </h2>
                <small className={`message-presence${friendPresence[conversation.friendId] === true ? ' is-online' : friendPresence[conversation.friendId] === false ? ' is-offline' : ''}`}>
                  <span className="message-presence-dot" aria-hidden="true" />
                  {!friendPresenceLoaded ? 'Çevrim içi durumu yükleniyor…'
                    : friendPresence[conversation.friendId] === true ? 'Çevrim içi'
                      : friendPresence[conversation.friendId] === false ? 'Çevrim dışı' : 'Durum bilinmiyor'}
                </small>
                {reportedAccountIds.has(conversation.friendId) && <button type="button" className="report-withdraw-button"
                  disabled={reportWithdrawBusy} onClick={() => void withdrawConversationReport()}>
                  {reportWithdrawBusy ? 'Kaldırılıyor…' : 'Raporu kaldır'}
                </button>}
                {reportedAccountsError && <small className="form-error" role="alert">Rapor işareti yüklenemedi: {reportedAccountsError}</small>}
              </div>
              {roomRights?.cards.length ? <button type="button" className="direct-room-card-gift-button"
                aria-expanded={roomCardGiftOpen} onClick={() => {
                  setRoomCardGiftOpen((open) => !open)
                  setRoomCardGiftNotice(null)
                }}>
                <span aria-hidden="true">🎟️</span><span>Oda kartı</span>
              </button> : null}
              <button className="notification-dismiss" aria-label="Mesaj penceresini kapat" onClick={closeConversation}>×</button>
            </header>
            {features?.gold && messageAccess && (() => {
              const status = messageAccessStatus(messageAccess, messageClock)
              if (!status) return null
              return <small className="direct-message-access-status">{status.active
                ? `Kalan sohbet süresi: ${status.remaining}`
                : `Sohbet süresi aktif değil · ${messageAccess.price} altın · ${messageAccess.durationMinutes === null ? 'sınırsız' : `${messageAccess.durationMinutes} dakika`}`}</small>
            })()}
            {roomCardGiftOpen && (
              <div className="direct-room-card-gift-panel" aria-label="Oda kartı hediye gönder">
                <header><strong>Oda kartı gönder</strong>
                  <button type="button" className="ghost-button" aria-label="Oda kartı seçimini kapat"
                    onClick={() => setRoomCardGiftOpen(false)}>×</button></header>
                {roomCardGiftNotice && <p className="social-message">{roomCardGiftNotice}</p>}
                <div className="direct-room-card-options">
                  {[...new Map((roomRights?.cards ?? []).map((card) => [card.expiresAt === null ? 'unlimited' : 'daily', card])).values()].map((card) => (
                    <button type="button" key={card.day}
                      disabled={roomCardGiftBusy}
                      onClick={() => void sendRoomCardGift(card.day)}>
                      <span aria-hidden="true">{card.expiresAt === null ? '🎫' : '🎟️'}</span>
                      <span>{roomCardGiftBusy ? 'Gönderiliyor…' : card.expiresAt === null ? 'Kalıcı kartı gönder' : '24 saatlik kartı gönder'}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
            <div
              className="direct-message-list"
              ref={messageListRef}
              aria-live="polite"
              onScroll={(event) => {
                if (event.currentTarget.scrollTop <= 24) void loadOlderMessages()
              }}
            >
              {messagesLoading && <p className="account-empty">Mesajlar yükleniyor…</p>}
              {messageHistory.friendId === conversation.friendId && messageHistory.hasMore && (
                <button
                  type="button"
                  className="direct-message-load-older"
                  disabled={olderMessagesLoading || messagesLoading}
                  onClick={() => void loadOlderMessages()}
                >
                  {olderMessagesLoading ? 'Önceki mesajlar yükleniyor…' : 'Önceki mesajları yükle'}
                </button>
              )}
              {olderMessageError && <TransientError message={olderMessageError}><p className="form-error small" role="alert">{olderMessageError}</p></TransientError>}
              {!messagesLoading && messages.length === 0 && pendingMessages.length === 0 && <p className="account-empty">Henüz mesaj yok. Sohbeti başlat.</p>}
              {reportedAccountsReady && messages.map((message) => {
                const ownMessage = message.fromAccountId !== conversation.friendId
                const reportedSender = !ownMessage && reportedAccountIds.has(message.fromAccountId)
                const pending = pendingMessages.find((item) => (item.terms?.operationId ?? item.id) === message.id)
                const canInteract = !reportedSender && !message.isDeleted && !pending && message.type !== 'room-card-gift'
                const replyMessage = messages.find((item) => item.id === message.replyToMessageId)
                const hiddenReply = Boolean(message.replyToMessageId && reportedAccountIds.has(conversation.friendId) &&
                  (!replyMessage || replyMessage.fromAccountId === conversation.friendId))
                return (
                  <article className={`direct-message${ownMessage ? ' own' : ''}${directMessageMenuId === message.id ? ' actions-open' : ''}`} key={message.id}
                    onPointerDown={() => {
                      if (directMessageLongPressTimer.current !== null) window.clearTimeout(directMessageLongPressTimer.current)
                      setDirectMessageMenuId(null)
                      if (!canInteract) return
                      directMessageLongPressTimer.current = window.setTimeout(() => setDirectMessageMenuId(message.id), 500)
                    }}
                    onPointerUp={() => {
                      if (directMessageLongPressTimer.current !== null) window.clearTimeout(directMessageLongPressTimer.current)
                      directMessageLongPressTimer.current = null
                    }}
                    onPointerLeave={() => {
                      if (directMessageLongPressTimer.current !== null) window.clearTimeout(directMessageLongPressTimer.current)
                      directMessageLongPressTimer.current = null
                    }}
                    onPointerCancel={() => {
                      if (directMessageLongPressTimer.current !== null) window.clearTimeout(directMessageLongPressTimer.current)
                      directMessageLongPressTimer.current = null
                    }}
                    tabIndex={canInteract ? 0 : undefined}
                    onKeyDown={(event) => { if (event.target === event.currentTarget && canInteract && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); setDirectMessageMenuId(message.id) } }}
                    onContextMenu={(event) => { event.preventDefault(); if (canInteract) setDirectMessageMenuId(message.id) }}>
                    <strong className="direct-message-sender">{ownMessage ? 'Sen' : message.fromDisplayName}</strong>
                    {reportedSender && <small className="reported-message-mark">🚫 Raporlu kişi</small>}
                    {!reportedSender && message.replyToMessageId && message.replyToDisplayName && message.replyToText && (
                      <MessageReplyQuote author={message.replyToDisplayName} text={hiddenReply ? 'Raporlu kişinin mesajı gizlendi' : message.replyToText} />
                    )}
                    {reportedSender ? <p className="reported-message-placeholder">Raporlu kişinin mesajı gizlendi.</p> : message.isDeleted ? message.text
                      ? <p><MessageContent text={message.text} /><DeletedMessageMarker /></p>
                      : <p className="message-deleted-placeholder">Mesaj silindi</p>
                      : message.type === 'room-card-gift' ? <div className="direct-message-card-gift">
                      <span aria-hidden="true">{message.text.includes('Kalıcı') ? '🎫' : '🎟️'}</span>
                      <strong>{directMessageText(message, ownMessage)}</strong>
                    </div>
                      : <p><MessageContent text={message.text} /></p>}
                    {canInteract && <MessageReactionPicker
                      open={directMessageMenuId === message.id} onReact={(emoji) => { void reactToMessage(message.id, emoji) }} />}
                    <div className="direct-message-meta">
                      {canInteract && <MessageReactionCounts reactions={message.reactions}
                        onReact={(emoji) => { void reactToMessage(message.id, emoji) }} />}
                      <div className="direct-message-status">
                        <time>{new Date(message.createdAt).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}</time>
                        {pending ? <small className="direct-message-seen">{pending.error ?? 'Bekliyor'}</small>
                          : ownMessage && message.seenAt != null && <small className="direct-message-seen">Görüldü</small>}
                      </div>
                    </div>
                    {pending?.blocked && <button type="button" className="secondary-button" onClick={() => outbox.retry(pending)}>Tekrar dene</button>}
                    {canInteract && directMessageMenuId === message.id && (
                      <MessageActionIcons own={ownMessage}
                        onReply={() => { setEditingDirectMessageId(null); setDirectReplyTarget(message); setDirectMessageMenuId(null) }}
                        onEdit={() => { setDirectReplyTarget(null); setEditingDirectMessageId(message.id); setMessageDraft(message.text); setDirectMessageMenuId(null) }}
                        onDelete={() => {
                          if (!window.confirm('Mesaj herkesten silinsin mi?')) return
                          void deleteDirectMessage(conversation.friendId, message.id)
                            .catch((e: unknown) => setMessageError(e instanceof Error ? e.message : 'Mesaj silinemedi.'))
                          setDirectMessageMenuId(null)
                        }} />
                    )}
                  </article>
                )
              })}
              {pendingMessages.filter((pending) => !messages.some((message) => message.id === (pending.terms?.operationId ?? pending.id))).map((pending) => (
                <article className="direct-message own" key={pending.id}>
                  <strong className="direct-message-sender">Sen</strong>
                  <p><MessageContent text={pending.text} /></p>
                  <div className="direct-message-meta"><div className="direct-message-status">
                    <time>{new Date(pending.createdAt).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}</time>
                    <small className="direct-message-seen">{pending.error ?? 'Bekliyor'}</small>
                  </div></div>
                  {pending.blocked && <button type="button" className="secondary-button" onClick={() => outbox.retry(pending)}>Tekrar dene</button>}
                </article>
              ))}
            </div>
            {typingNames.length > 0 && <p className="chat-typing" role="status">{typingNames.join(', ')} yazıyor…</p>}
            {messageError && <TransientError message={messageError} onDismiss={() => setMessageError(null)}><p className="form-error small">{messageError}</p></TransientError>}
            {outbox.error && <p className="form-error small" role="alert">{outbox.error}</p>}
            {readError && <div><TransientError message={readError}><p className="form-error small">{readError}</p></TransientError><button className="secondary-button" onClick={() => setReadRetry((value) => value + 1)}>Tekrar dene</button></div>}
            {features?.['direct-messages'] === false && <p className="account-empty">Mesaj gönderme yönetici tarafından kapatıldı.</p>}
            <form className="direct-message-form" onSubmit={(event) => void sendMessage(event)}>
              {reportedAccountsReady && directReplyTarget && <div className="message-reply-composer">
                <MessageReplyQuote author={directReplyTarget.fromDisplayName} text={reportedAccountIds.has(directReplyTarget.fromAccountId) ? 'Raporlu kişinin mesajı gizlendi' : directReplyTarget.text} />
                <button type="button" aria-label="Yanıtı iptal et" onClick={() => setDirectReplyTarget(null)}>×</button>
              </div>}
              {editingDirectMessageId && <div className="message-reply-composer"><span>Mesaj düzenleniyor</span>
                <button type="button" aria-label="Düzenlemeyi iptal et" onClick={() => { setEditingDirectMessageId(null); setMessageDraft('') }}>×</button>
              </div>}
              <input
                value={messageDraft}
                maxLength={2000}
                onChange={(event) => { setMessageDraft(event.target.value); changeTyping(Boolean(event.target.value.trim())) }}
                onBlur={stopTyping}
                placeholder="Mesaj yaz…"
                aria-label="Mesaj yaz"
                autoComplete="off"
                disabled={features?.['direct-messages'] === false || messageBusy}
              />
              {editingDirectMessageId && <button type="button" className="secondary-button" disabled={messageBusy} onClick={() => { setEditingDirectMessageId(null); setMessageDraft(''); }}>İptal</button>}
              <button className="primary-button" data-audit-action="message-send" disabled={features?.['direct-messages'] === false || messageBusy}>
                {messageBusy ? 'Kontrol ediliyor…' : editingDirectMessageId ? 'Kaydet' : 'Gönder'}
              </button>
            </form>
          </section>
        </div>,
        document.body,
      )}
    </>
  ), host)
}

function FlagNotifications({ onEnterRoom, flags, setFlags, open, setOpen, seenIds, seenLoaded, seenError, retrySeen }: Pick<Props, 'onEnterRoom'> & {
  flags: Okey101Flag[]
  setFlags: (flags: Okey101Flag[]) => void
  open: boolean
  setOpen: Dispatch<SetStateAction<boolean>>
  seenIds: ReadonlySet<string>
  seenLoaded: boolean
  seenError: string | null
  retrySeen: () => void
}) {
  const [loading, setLoading] = useState(true)
  const [hasLoaded, setHasLoaded] = useState(false)
  const [fetchError, setFetchError] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [joining, setJoining] = useState<string | null>(null)
  const unreadCount = seenLoaded
    ? unreadFlagNotificationIds(flags, seenIds).length
    : 0

  useEffect(() => {
    let active = true
    let revision = 0
    const refresh = () => {
      const request = ++revision
      void getOkey101Flags().then((items) => {
        if (active && request === revision) { setFlags(items); setFetchError(null); setHasLoaded(true); setLoading(false) }
      }).catch((e: unknown) => {
        if (active && request === revision) {
          setFetchError(e instanceof Error ? e.message : 'Bayraklar alınamadı.')
          setLoading(false)
        }
      })
    }
    refresh()
    const timer = window.setInterval(refresh, 10000)
    window.addEventListener('togetherly:okey101-flags-changed', refresh)
    return () => {
      active = false
      window.clearInterval(timer)
      window.removeEventListener('togetherly:okey101-flags-changed', refresh)
    }
  }, [setFlags])

  const join = async (flag: Okey101Flag) => {
    if (joining) return
    setJoining(flag.id)
    setActionError(null)
    try {
      const account = await getCurrentAccount()
      if (account.isGuest) throw new Error('Bayrağa katılmak için üye hesabı gerekli.')
      if (!account.usernameUnique) throw new Error('Odaya katılmak için benzersiz bir kullanıcı adı seç.')
      const room = await joinOkey101Flag(flag.id)
      const entered = await onEnterRoom(room.joinCode, account.displayName, async () => {
        const current = await joinOkey101Flag(flag.id)
        if (current.roomId !== room.roomId || current.joinCode !== room.joinCode)
          throw new Error('Bayrak değişti. Güncel bayrakları kontrol et.')
        await ensureRoomJoinable(current.joinCode)
      })
      if (entered) setOpen(false)
    } catch (e) {
      setActionError(e instanceof Error ? e.message : 'Bayrak odasına katılınamadı.')
      window.dispatchEvent(new Event('togetherly:okey101-flags-changed'))
    } finally { setJoining(null) }
  }

  return (
    <div className="notification-widget flag-notification">
      <button type="button" className={`notification-bell${unreadCount > 0 ? ' has-unread' : ''}`}
        aria-label={loading ? 'Bayraklar yükleniyor' : !hasLoaded ? 'Bayraklar alınamadı' : `Bayraklar, ${flags.length} aktif bayrak${seenLoaded ? `, ${unreadCount} yeni` : ''}${fetchError ? ', güncellenemedi' : ''}`} aria-expanded={open}
        aria-controls="flag-notification-panel" onClick={() => {
          if (!open) window.dispatchEvent(new Event('togetherly:okey101-flags-changed'))
          setOpen((value) => !value)
        }}>
        <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M5 22V3m0 1c5-3 9 3 14 0v11c-5 3-9-3-14 0" /></svg>
        {unreadCount > 0 && <span className="notification-count">{unreadCount > 99 ? '99+' : unreadCount}</span>}
      </button>
      <section className="notification-panel" id="flag-notification-panel" aria-label="Bayraklar" hidden={!open}
        onKeyDown={(event) => { if (event.key === 'Escape') setOpen(false) }}>
        <header className="notification-heading">
          <h2>Bayraklar</h2>
          <button type="button" className="notification-dismiss" aria-label="Bayrakları kapat" onClick={() => setOpen(false)}>×</button>
        </header>
        {hasLoaded && <p className="account-empty" aria-live="polite">{flags.length} aktif bayrak{fetchError ? ' (son alınan)' : ''}</p>}
        {fetchError && <TransientError message={fetchError}><p className="form-error" role="alert">Bayraklar güncellenemedi: {fetchError}</p></TransientError>}
        {seenError && <div><TransientError message={seenError}><p className="form-error" role="alert">{seenError}</p></TransientError>
          <button type="button" className="secondary-button" onClick={retrySeen}>Tekrar dene</button></div>}
        {actionError && <TransientError message={actionError} onDismiss={() => setActionError(null)}><p className="form-error" role="alert">{actionError}</p></TransientError>}
        {loading ? <p className="account-empty">Bayraklar yükleniyor…</p> : flags.length === 0 ? (
          !fetchError && <p className="account-empty">Şu anda aktif bayrak yok.</p>
        ) : (
          <div className="notification-list">
            {flags.map((flag) => {
              if (flag.game === 'cinema') return <CinemaFlagCard key={flag.id} flag={flag}
                joining={joining === flag.id} disabled={joining !== null} onJoin={() => void join(flag)} />
              const seatedCount = flag.players?.length ?? 0
              const tableCount = Math.min(seatedCount, 4)
              const game = GAMES.find((item) => item.id === flag.game)
              const gameName = game?.name ?? flag.game
              return (
              <article className="notification-item" key={flag.id}>
                <div className="notification-item-copy">
                  <strong>{flag.roomName}</strong>
                  <span>{flag.ownerName} · {gameName}</span>
                  <span className="flag-okey-queue-count" role="status" aria-live="polite">
                    {flag.game === 'pisti' ? `${tableCount} oyuncu odada · 2 veya 4 kişiyle oynanır` : tableCount === 4
                      ? 'Oyun masası dolu · 4/4 oyuncu'
                      : `Kuyrukta ${tableCount}/4 oyuncu · ${4 - tableCount} boş koltuk`}
                  </span>
                  <div className="flag-okey-table" role="img"
                    aria-label={`${flag.roomName} ${gameName} masası: ${(flag.players ?? []).slice(0, 4)
                      .map((player, index) => `Koltuk ${index + 1}, ${player.displayName}`).join('; ') || 'oyuncu bekleniyor'}`}>
                    <span className="flag-okey-table-center">{game?.icon ?? gameName}</span>
                    {Array.from({ length: 4 }, (_, index) => {
                      const player = flag.players?.[index]
                      return (
                        <span className={`flag-okey-seat flag-okey-seat-${index + 1}`} key={index}>
                          {player
                            ? <><Avatar avatarId={player.avatarId} name={player.displayName} /><small>{player.displayName}</small></>
                            : <><span className="flag-okey-seat-empty">{index + 1}</span><small>Boş</small></>}
                        </span>
                      )
                    })}
                  </div>
                  {(flag.players?.length ?? 0) > 4 && (
                    <div className="flag-okey-extra-players">
                      <span>Diğer oturan oyuncular</span>
                      <div>{flag.players!.slice(4).map((player) => (
                        <span className="flag-okey-extra-player" key={`${player.seatIndex}:${player.displayName}`}>
                          <Avatar avatarId={player.avatarId} name={player.displayName} />
                          <small>Koltuk {player.seatIndex + 1} · {player.displayName}</small>
                        </span>
                      ))}</div>
                    </div>
                  )}
                </div>
                <div className="notification-item-actions">
                  <button type="button" className="secondary-button" disabled={joining !== null}
                    onClick={() => void join(flag)}>{joining === flag.id ? 'Bekle…' : 'Katıl'}</button>
                </div>
              </article>
              )
            })}
          </div>
        )}
      </section>
    </div>
  )
}
