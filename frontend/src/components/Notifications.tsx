import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent, type PointerEvent } from 'react'
import { HubConnectionBuilder, HubConnectionState, LogLevel, type HubConnection } from '@microsoft/signalr'
import {
  API_BASE,
  AUTH_TOKEN_KEY,
  acceptFriendRequest,
  acceptRoomInvitation,
  declineRoomInvitation,
  getDirectConversationSummaries,
  getDirectMessages,
  getFriends,
  getRoomInvitations,
  markDirectMessagesRead,
  sendDirectMessage,
  type DirectMessage,
  type DirectMessagesRead,
  type FriendRequest,
  type RoomInvite,
} from '../lib/api'
import { browserNotificationsAvailable, notifyMessageIfBackground, registerMessageNotifications } from '../lib/deviceNotifications'
import { Avatar } from '../lib/avatars'

type Props = {
  onEnterRoom: (code: string, name: string) => void
  onUnreadSendersChanged: (senders: string[]) => void
  onUnreadErrorChanged: (error: string | null) => void
}

type NotificationItem =
  | { id: string; kind: 'friend'; title: string; detail: string; request: FriendRequest }
  | { id: string; kind: 'room'; title: string; detail: string; invite: RoomInvite }

type SocialUpdate = {
  friends: Awaited<ReturnType<typeof getFriends>>['friends']
  incomingRequests: FriendRequest[]
  outgoingRequests: FriendRequest[]
  roomInvitations: RoomInvite[]
}

const SESSION_CHANGED_EVENT = 'togetherly:session-changed'
const SOCIAL_UPDATED_EVENT = 'togetherly:notifications-updated'
const DISPLAY_NAME_KEY = 'togetherly:name'
const POSITION_KEY = 'togetherly:notification-position'

type Position = { x: number; y: number }
type ActiveDrag = Position & { pointerId: number; startX: number; startY: number; moved: boolean }
type Conversation = { friendId: string; friendName: string }

function mergeMessages(current: DirectMessage[], incoming: DirectMessage[]): DirectMessage[] {
  const messages = new Map(current.map((message) => [message.id, message]))
  incoming.forEach((message) => {
    const previous = messages.get(message.id)
    messages.set(message.id, previous?.seenAt && !message.seenAt ? { ...message, seenAt: previous.seenAt } : message)
  })
  return [...messages.values()].sort((left, right) => left.createdAt - right.createdAt)
}

function readSavedPosition(): Position | null {
  try {
    const saved = localStorage.getItem(POSITION_KEY)
    if (!saved) return null
    const position: unknown = JSON.parse(saved)
    if (
      typeof position === 'object' &&
      position !== null &&
      'x' in position &&
      'y' in position &&
      typeof position.x === 'number' &&
      Number.isFinite(position.x) &&
      typeof position.y === 'number' &&
      Number.isFinite(position.y)
    ) {
      return { x: position.x, y: position.y }
    }
  } catch {
    return null
  }
  return null
}

function clampPosition(position: Position, width: number, height: number): Position {
  return {
    x: Math.min(Math.max(0, position.x), Math.max(0, window.innerWidth - width)),
    y: Math.min(Math.max(0, position.y), Math.max(0, window.innerHeight - height)),
  }
}

function createItems(incomingRequests: FriendRequest[], invites: RoomInvite[]): NotificationItem[] {
  return [
    ...incomingRequests.map((request): NotificationItem => ({
      id: `friend:${request.accountId}`,
      kind: 'friend',
      title: 'Yeni arkadaşlık isteği',
      detail: `${request.displayName} seninle arkadaş olmak istiyor.`,
      request,
    })),
    ...invites.map((invite): NotificationItem => ({
      id: `room:${invite.roomId}`,
      kind: 'room',
      title: 'Oda daveti',
      detail: `${invite.invitedBy}, seni “${invite.roomName}” odasına çağırıyor.`,
      invite,
    })),
  ]
}

export function Notifications({ onEnterRoom, onUnreadSendersChanged, onUnreadErrorChanged }: Props) {
  const [hasSession, setHasSession] = useState(() => Boolean(localStorage.getItem(AUTH_TOKEN_KEY)))
  const [items, setItems] = useState<NotificationItem[]>([])
  const [toasts, setToasts] = useState<NotificationItem[]>([])
  const [open, setOpen] = useState(false)
  const [connected, setConnected] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notificationPermission, setNotificationPermission] = useState<NotificationPermission | 'unsupported'>(
    () => browserNotificationsAvailable() ? Notification.permission : 'unsupported',
  )
  const [notificationError, setNotificationError] = useState<string | null>(null)
  const [actionId, setActionId] = useState<string | null>(null)
  const [messageToast, setMessageToast] = useState<DirectMessage | null>(null)
  const [conversation, setConversation] = useState<Conversation | null>(null)
  const [friendAvatars, setFriendAvatars] = useState<Record<string, string | null | undefined>>({})
  const [messageDraft, setMessageDraft] = useState('')
  const [messageError, setMessageError] = useState<string | null>(null)
  const [messageBusy, setMessageBusy] = useState(false)
  const [messagesLoading, setMessagesLoading] = useState(false)
  const [readError, setReadError] = useState<string | null>(null)
  const [readRetry, setReadRetry] = useState(0)
  const [pageVisible, setPageVisible] = useState(() => document.visibilityState === 'visible' && document.hasFocus())
  const [messageHistory, setMessageHistory] = useState<{ friendId: string; messages: DirectMessage[] }>({
    friendId: '',
    messages: [],
  })
  const [unreadSenders, setUnreadSenders] = useState<Set<string>>(() => new Set())
  const [unreadError, setUnreadError] = useState<string | null>(null)
  const [position, setPosition] = useState<Position | null>(readSavedPosition)
  const [viewport, setViewport] = useState(() => ({ width: window.innerWidth, height: window.innerHeight }))
  const widgetRef = useRef<HTMLDivElement>(null)
  const activeDrag = useRef<ActiveDrag | null>(null)
  const suppressClick = useRef(false)
  const knownIds = useRef<Set<string> | null>(null)
  const announcedIds = useRef(new Set<string>())
  const refreshRef = useRef<(() => Promise<void>) | null>(null)
  const refreshUnreadRef = useRef<(() => Promise<void>) | null>(null)
  const unreadRevision = useRef(0)
  const readsInFlight = useRef(new Set<string>())
  const conversationRef = useRef<Conversation | null>(null)
  const messageToastTimer = useRef<number | null>(null)
  const messageListRef = useRef<HTMLDivElement>(null)
  const messages = useMemo(
    () => conversation?.friendId === messageHistory.friendId ? messageHistory.messages : [],
    [conversation?.friendId, messageHistory],
  )

  const openConversation = useCallback((friendId: string, friendName: string) => {
    setMessageToast(null)
    if (messageToastTimer.current !== null) window.clearTimeout(messageToastTimer.current)
    const nextConversation = { friendId, friendName }
    conversationRef.current = nextConversation
    setConversation(nextConversation)
    setMessageError(null)
    setReadError(null)
    setMessageDraft('')
    setMessagesLoading(true)
  }, [])

  const closeConversation = useCallback(() => {
    conversationRef.current = null
    setConversation(null)
    setFriendAvatars({})
  }, [])

  useEffect(() => {
    onUnreadSendersChanged([...unreadSenders])
  }, [onUnreadSendersChanged, unreadSenders])
  useEffect(() => {
    onUnreadErrorChanged(unreadError)
  }, [onUnreadErrorChanged, unreadError])

  useEffect(() => {
    const handleOpenConversation = (event: Event) => {
      const detail = (event as CustomEvent<Conversation>).detail
      if (detail?.friendId && detail?.friendName) openConversation(detail.friendId, detail.friendName)
    }
    window.addEventListener('togetherly:open-direct-message', handleOpenConversation)
    return () => window.removeEventListener('togetherly:open-direct-message', handleOpenConversation)
  }, [openConversation])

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
    }
    navigator.serviceWorker.addEventListener('message', handleNotificationClick)
    return () => navigator.serviceWorker.removeEventListener('message', handleNotificationClick)
  }, [openConversation])

  useEffect(() => {
    const syncPermission = () => {
      setNotificationPermission(browserNotificationsAvailable() ? Notification.permission : 'unsupported')
    }
    window.addEventListener('focus', syncPermission)
    return () => window.removeEventListener('focus', syncPermission)
  }, [])

  useEffect(() => {
    conversationRef.current = conversation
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
      .then((history) => {
        if (!cancelled) {
          setMessageHistory((current) => ({
            friendId: conversation.friendId,
            messages: mergeMessages(current.friendId === conversation.friendId ? current.messages : [], history),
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
    messageListRef.current?.scrollTo({ top: messageListRef.current.scrollHeight })
  }, [messages])

  useEffect(() => () => {
    if (messageToastTimer.current !== null) window.clearTimeout(messageToastTimer.current)
  }, [])

  useEffect(() => {
    const syncSession = () => {
      const active = Boolean(localStorage.getItem(AUTH_TOKEN_KEY))
      setHasSession(active)
      if (!active) {
        knownIds.current = null
        announcedIds.current.clear()
        setItems([])
        setToasts([])
        setMessageToast(null)
        setConversation(null)
        conversationRef.current = null
        setUnreadSenders(new Set())
        setUnreadError(null)
        unreadRevision.current++
        setMessageHistory({ friendId: '', messages: [] })
        setReadError(null)
        setMessagesLoading(false)
        if (messageToastTimer.current !== null) window.clearTimeout(messageToastTimer.current)
        setConnected(false)
        setError(null)
      }
    }
    window.addEventListener(SESSION_CHANGED_EVENT, syncSession)
    window.addEventListener('storage', syncSession)
    return () => {
      window.removeEventListener(SESSION_CHANGED_EVENT, syncSession)
      window.removeEventListener('storage', syncSession)
    }
  }, [])

  useEffect(() => {
    if (!hasSession) {
      knownIds.current = null
      return
    }

    let cancelled = false
    let refreshing = false
    let refreshRequested = false
    let pollTimer = 0
    let reconnectTimer = 0
    let connection: HubConnection | null = null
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
        const [overview, invites] = await Promise.all([getFriends(), getRoomInvitations()])
        if (cancelled) return
        setFriendAvatars(Object.fromEntries(overview.friends.map((friend) => [friend.id, friend.avatarId])))
        const nextItems = createItems(overview.incomingRequests, invites)
        const previousIds = knownIds.current
        const received = nextItems.filter((item) =>
          previousIds ? !previousIds.has(item.id) || announcedIds.current.has(item.id) : announcedIds.current.has(item.id))
        if (received.length > 0) {
          setToasts((current) => [...received, ...current.filter((item) => !received.some((newItem) => newItem.id === item.id))].slice(0, 4))
        }
        received.forEach((item) => announcedIds.current.delete(item.id))
        knownIds.current = new Set(nextItems.map((item) => item.id))
        setItems(nextItems)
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
      .withUrl(`${API_BASE}/hubs/room`, { accessTokenFactory: () => localStorage.getItem(AUTH_TOKEN_KEY) ?? '' })
      .withAutomaticReconnect([0, 1000, 3000, 5000, 10000, 20000])
      .configureLogging(LogLevel.Error)
      .build()
    connection.on('avatarRemoved', (avatarId: string) =>
      window.dispatchEvent(new CustomEvent('togetherly:avatar-removed', { detail: avatarId })))
    connection.on('friendRequestReceived', (accountId: string) => {
      announcedIds.current.add(`friend:${accountId}`)
      void refresh()
    })
    connection.on('roomInvitationReceived', (roomId: string) => {
      announcedIds.current.add(`room:${roomId}`)
      void refresh()
    })
    connection.on('directMessageReceived', (message: DirectMessage) => {
      unreadRevision.current++
      setUnreadSenders((current) => new Set(current).add(message.fromAccountId))
      window.dispatchEvent(new CustomEvent<DirectMessage>('togetherly:direct-message', { detail: message }))
      void notifyMessageIfBackground(message).catch((e: unknown) => {
        console.error('Cihaz bildirimi gösterilemedi.', e)
        setNotificationError('Cihaz bildirimi gösterilemedi. Tarayıcı ve cihaz bildirim ayarlarını kontrol et.')
      })
      setMessageToast(message)
      if (messageToastTimer.current !== null) window.clearTimeout(messageToastTimer.current)
      messageToastTimer.current = window.setTimeout(() => {
        setMessageToast((current) => current?.id === message.id ? null : current)
        messageToastTimer.current = null
      }, 5000)
      const activeConversation = conversationRef.current
      if (activeConversation?.friendId === message.fromAccountId)
        setMessageHistory((current) => ({
          friendId: activeConversation.friendId,
          messages: mergeMessages(current.friendId === activeConversation.friendId ? current.messages : [], [message]),
        }))
    })
    connection.on('directMessageSent', (message: DirectMessage) => {
      window.dispatchEvent(new CustomEvent<DirectMessage>('togetherly:direct-message', { detail: message }))
      const active = conversationRef.current
      if (active?.friendId === message.toAccountId)
        setMessageHistory((current) => ({
          friendId: active.friendId,
          messages: mergeMessages(current.friendId === active.friendId ? current.messages : [], [message]),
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
    connection.onreconnecting(() => !cancelled && setConnected(false))
    connection.onreconnected(() => {
      if (cancelled) return
      setConnected(true)
      window.dispatchEvent(new Event('togetherly:avatar-settings-refresh'))
      void refresh()
      void refreshUnread()
      window.dispatchEvent(new Event('togetherly:direct-messages-refresh'))
    })
    const startConnection = () => {
      if (cancelled || !connection || connection.state !== HubConnectionState.Disconnected) return
      void connection.start()
        .then(() => {
          if (cancelled) return
          setConnected(true)
          window.dispatchEvent(new Event('togetherly:avatar-settings-refresh'))
          void refresh()
        })
        .catch(() => {
          if (!cancelled) {
            setConnected(false)
            reconnectTimer = window.setTimeout(startConnection, 5000)
          }
        })
    }
    connection.onclose(() => {
      if (cancelled) return
      setConnected(false)
      reconnectTimer = window.setTimeout(startConnection, 5000)
    })
    startConnection()

    refreshRef.current = refresh
    return () => {
      refreshUnreadRef.current = null
      cancelled = true
      window.clearTimeout(pollTimer)
      window.clearTimeout(reconnectTimer)
      refreshRef.current = null
      if (connection) void connection.stop()
    }
  }, [hasSession])

  const dismissToast = (id: string) => setToasts((current) => current.filter((item) => item.id !== id))

  useEffect(() => {
    const updateViewport = () => setViewport({ width: window.innerWidth, height: window.innerHeight })
    window.addEventListener('resize', updateViewport)
    return () => window.removeEventListener('resize', updateViewport)
  }, [])

  useEffect(() => {
    if (!position) return
    const keepInBounds = () => {
      const widget = widgetRef.current
      if (!widget) return
      const next = clampPosition(position, widget.offsetWidth, widget.offsetHeight)
      if (next.x !== position.x || next.y !== position.y) {
        setPosition(next)
        localStorage.setItem(POSITION_KEY, JSON.stringify(next))
      }
    }
    keepInBounds()
    window.addEventListener('resize', keepInBounds)
    return () => window.removeEventListener('resize', keepInBounds)
  }, [position])

  const startDrag = (event: PointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0 || !widgetRef.current) return
    suppressClick.current = false
    const bounds = widgetRef.current.getBoundingClientRect()
    activeDrag.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      x: bounds.left,
      y: bounds.top,
      moved: false,
    }
    event.currentTarget.setPointerCapture(event.pointerId)
  }

  const moveDrag = (event: PointerEvent<HTMLButtonElement>) => {
    const drag = activeDrag.current
    const widget = widgetRef.current
    if (!drag || drag.pointerId !== event.pointerId || !widget) return
    const distance = Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY)
    if (!drag.moved && distance < 4) return
    drag.moved = true
    event.preventDefault()
    setPosition(clampPosition({
      x: drag.x + event.clientX - drag.startX,
      y: drag.y + event.clientY - drag.startY,
    }, widget.offsetWidth, widget.offsetHeight))
  }

  const endDrag = (event: PointerEvent<HTMLButtonElement>) => {
    const drag = activeDrag.current
    const widget = widgetRef.current
    if (!drag || drag.pointerId !== event.pointerId || !widget) return
    if (drag.moved) {
      const next = clampPosition({
        x: drag.x + event.clientX - drag.startX,
        y: drag.y + event.clientY - drag.startY,
      }, widget.offsetWidth, widget.offsetHeight)
      setPosition(next)
      localStorage.setItem(POSITION_KEY, JSON.stringify(next))
      suppressClick.current = true
      window.setTimeout(() => { suppressClick.current = false }, 500)
    }
    activeDrag.current = null
  }

  const nudgeWidget = (event: KeyboardEvent<HTMLButtonElement>) => {
    const offsets: Record<string, Position> = {
      ArrowLeft: { x: -20, y: 0 },
      ArrowRight: { x: 20, y: 0 },
      ArrowUp: { x: 0, y: -20 },
      ArrowDown: { x: 0, y: 20 },
    }
    const offset = offsets[event.key]
    const widget = widgetRef.current
    if (!offset || !widget) return
    event.preventDefault()
    const bounds = widget.getBoundingClientRect()
    const next = clampPosition({ x: bounds.left + offset.x, y: bounds.top + offset.y }, widget.offsetWidth, widget.offsetHeight)
    setPosition(next)
    localStorage.setItem(POSITION_KEY, JSON.stringify(next))
  }

  const handleAction = async (item: NotificationItem) => {
    if (item.kind === 'room') {
      if (item.invite.requiresAcceptance) {
        setActionId(item.id)
        setError(null)
        try {
          await acceptRoomInvitation(item.invite.roomId)
          await refreshRef.current?.()
        } catch (e) {
          setError(e instanceof Error ? e.message : 'Oda daveti kabul edilemedi.')
          setActionId(null)
          return
        }
        setActionId(null)
      }
      setOpen(false)
      setToasts([])
      onEnterRoom(item.invite.joinCode, localStorage.getItem(DISPLAY_NAME_KEY)?.trim() || 'Misafir')
      return
    }

    setActionId(item.id)
    setError(null)
    try {
      await acceptFriendRequest(item.request.accountId)
      dismissToast(item.id)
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
      dismissToast(item.id)
      await refreshRef.current?.()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Oda daveti reddedilemedi.')
    } finally {
      setActionId(null)
    }
  }

  const sendMessage = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!conversation || !messageDraft.trim() || messageBusy) return
    setMessageBusy(true)
    setMessageError(null)
    try {
      const message = await sendDirectMessage(conversation.friendId, messageDraft.trim())
      window.dispatchEvent(new CustomEvent<DirectMessage>('togetherly:direct-message', { detail: message }))
      setMessageHistory((current) => ({
        friendId: conversation.friendId,
        messages: mergeMessages(current.friendId === conversation.friendId ? current.messages : [], [message]),
      }))
      setMessageDraft('')
    } catch (e) {
      setMessageError(e instanceof Error ? e.message : 'Mesaj gönderilemedi.')
    } finally {
      setMessageBusy(false)
    }
  }

  const enableBrowserNotifications = async () => {
    if (!browserNotificationsAvailable()) {
      setNotificationPermission('unsupported')
      return
    }
    setNotificationError(null)
    try {
      const permission = await Notification.requestPermission()
      setNotificationPermission(permission)
      if (permission === 'granted') await registerMessageNotifications()
    } catch (e) {
      console.error('Cihaz bildirimleri etkinleştirilemedi.', e)
      setNotificationError('Cihaz bildirimleri etkinleştirilemedi. Tarayıcı ayarlarını kontrol edip tekrar dene.')
    }
  }

  if (!hasSession) return null

  const showPopupsBelow = position ? position.y < viewport.height * 0.4 : false
  const widgetY = position?.y ?? viewport.height - 68
  const popupSpace = showPopupsBelow ? viewport.height - widgetY - 72 : widgetY - 72
  const popupMaxHeight = Math.max(120, Math.min(560, viewport.height * 0.7, popupSpace))

  const renderItem = (item: NotificationItem, dismissible = false) => (
    <article className="notification-item" key={item.id}>
      <div className="notification-item-copy">
        <strong>{item.title}</strong>
        <span>{item.detail}</span>
      </div>
      <div className="notification-item-actions">
        <button className="secondary-button" disabled={actionId !== null} onClick={() => void handleAction(item)}>
          {actionId === item.id ? 'Bekle…' : item.kind === 'friend' || item.invite.requiresAcceptance ? 'Kabul et' : 'Odaya git'}
        </button>
        {item.kind === 'room' && item.invite.requiresAcceptance && (
          <button className="ghost-button" disabled={actionId !== null} onClick={() => void declineRoom(item)}>
            Reddet
          </button>
        )}
        {dismissible && (
          <button className="notification-dismiss" aria-label="Bildirimi kapat" onClick={() => dismissToast(item.id)}>
            ×
          </button>
        )}
      </div>
    </article>
  )

  return (
    <>
      <div
        className={`notification-widget${showPopupsBelow ? ' notification-below' : ''}${position && position.x < viewport.width / 2 ? ' notification-align-left' : ''}`}
        ref={widgetRef}
        style={position ? { left: position.x, top: position.y, right: 'auto', bottom: 'auto' } : undefined}
      >
        <button
          className="notification-drag-handle"
          aria-label="Bildirimlerin konumunu değiştirmek için sürükleyin veya ok tuşlarını kullanın"
          title="Taşımak için sürükle veya ok tuşlarını kullan"
          onKeyDown={nudgeWidget}
          onPointerDown={startDrag}
          onPointerMove={moveDrag}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
        >
          <span aria-hidden="true">⠿</span>
        </button>
        <button
          className="notification-bell"
          aria-label={`Bildirimler, ${items.length} bekleyen`}
          aria-expanded={open}
          aria-controls="notification-panel"
          onClick={(event) => {
            if (suppressClick.current) {
              event.preventDefault()
              suppressClick.current = false
              return
            }
            setOpen((value) => !value)
          }}
        >
          <span aria-hidden="true">♢</span>
          <span>Bildirimler</span>
          {items.length > 0 && <span className="notification-count">{items.length}</span>}
        </button>
        {open && (
          <section className="notification-panel" id="notification-panel" aria-label="Bildirimler" style={{ maxHeight: popupMaxHeight }}>
            <header className="notification-heading">
              <div>
                <p className="eyebrow">GELENLER</p>
                <h2>Bildirimler</h2>
              </div>
              <button className="notification-dismiss" aria-label="Bildirimleri kapat" onClick={() => setOpen(false)}>
                ×
              </button>
            </header>
            <p className={`notification-connection${connected ? ' online' : ''}`}>
              {connected ? 'Anlık bildirimler açık' : 'Yeniden bağlanıyor; bu sırada yeni mesaj bildirimleri gelmeyebilir'}
            </p>
            <div className="notification-device">
              <p>Site açıkken başka bir sekmedeysen yeni mesajları cihaz bildirimi olarak al.</p>
              {notificationPermission === 'granted' && !notificationError ? (
                <span>Cihaz bildirimlerine izin verildi.</span>
              ) : notificationPermission === 'denied' ? (
                <span>Cihaz bildirimleri engelli. Açmak için tarayıcının site izinlerini değiştir.</span>
              ) : notificationPermission === 'unsupported' ? (
                <span>Bu tarayıcı veya bağlantı cihaz bildirimlerini desteklemiyor.</span>
              ) : (
                <button className="secondary-button" onClick={() => void enableBrowserNotifications()}>
                  {notificationError ? 'Tekrar dene' : 'Cihaz bildirimlerini aç'}
                </button>
              )}
              {notificationError && <p className="form-error">{notificationError}</p>}
            </div>
            {items.length === 0 ? (
              <p className="account-empty">Şimdilik yeni bildirimin yok.</p>
            ) : (
              <div className="notification-list">{items.map((item) => renderItem(item))}</div>
            )}
            {error && <p className="form-error">{error}</p>}
          </section>
        )}
        {toasts.length > 0 && !open && (
          <div className="notification-toasts" aria-live="polite" aria-label="Yeni bildirimler" style={{ maxHeight: popupMaxHeight }}>
            {toasts.map((item) => renderItem(item, true))}
          </div>
        )}
      </div>
      {messageToast && (
        <button
          className="direct-message-toast"
          onClick={() => openConversation(messageToast.fromAccountId, messageToast.fromDisplayName)}
          aria-label={`Yeni mesaj: ${messageToast.fromDisplayName}. Mesajı aç`}
        >
          <Avatar avatarId={friendAvatars[messageToast.fromAccountId]} name={messageToast.fromDisplayName} />
          <strong>Yeni mesaj · {messageToast.fromDisplayName}</strong>
          <span>{messageToast.text}</span>
          <small>Açmak için dokun</small>
        </button>
      )}
      {conversation && (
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
                <h2>{conversation.friendName}</h2>
              </div>
              <button className="notification-dismiss" aria-label="Mesaj penceresini kapat" onClick={closeConversation}>×</button>
            </header>
            <div className="direct-message-list" ref={messageListRef} aria-live="polite">
              {messagesLoading && <p className="account-empty">Mesajlar yükleniyor…</p>}
              {!messagesLoading && messages.length === 0 && <p className="account-empty">Henüz mesaj yok. Sohbeti başlat.</p>}
              {messages.map((message) => {
                const ownMessage = message.fromAccountId !== conversation.friendId
                return (
                  <article className={`direct-message${ownMessage ? ' own' : ''}`} key={message.id}>
                    <strong className="direct-message-sender">{ownMessage ? 'Sen' : message.fromDisplayName}</strong>
                    <p>{message.text}</p>
                    <time>{new Date(message.createdAt).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}</time>
                    {ownMessage && message.seenAt != null && <small className="direct-message-seen">Görüldü</small>}
                  </article>
                )
              })}
            </div>
            {messageError && <p className="form-error small">{messageError}</p>}
            {readError && <div><p className="form-error small">{readError}</p><button className="secondary-button" onClick={() => setReadRetry((value) => value + 1)}>Tekrar dene</button></div>}
            <form className="direct-message-form" onSubmit={(event) => void sendMessage(event)}>
              <input
                value={messageDraft}
                maxLength={2000}
                onChange={(event) => setMessageDraft(event.target.value)}
                placeholder="Mesaj yaz…"
                aria-label="Mesaj yaz"
                autoComplete="off"
              />
              <button className="primary-button" disabled={messageBusy || !messageDraft.trim()}>
                {messageBusy ? '…' : 'Gönder'}
              </button>
            </form>
          </section>
        </div>
      )}
    </>
  )
}
