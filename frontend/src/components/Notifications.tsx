import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { HubConnectionBuilder, HubConnectionState, LogLevel, type HubConnection } from '@microsoft/signalr'
import {
  API_BASE,
  AUTH_TOKEN_KEY,
  acceptFriendRequest,
  getFriends,
  getRoomInvitations,
  type FriendRequest,
  type RoomInvite,
} from '../lib/api'

type Props = { onEnterRoom: (code: string, name: string) => void }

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

export function Notifications({ onEnterRoom }: Props) {
  const [hasSession, setHasSession] = useState(() => Boolean(localStorage.getItem(AUTH_TOKEN_KEY)))
  const [items, setItems] = useState<NotificationItem[]>([])
  const [toasts, setToasts] = useState<NotificationItem[]>([])
  const [open, setOpen] = useState(false)
  const [connected, setConnected] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [actionId, setActionId] = useState<string | null>(null)
  const [position, setPosition] = useState<Position | null>(readSavedPosition)
  const [viewport, setViewport] = useState(() => ({ width: window.innerWidth, height: window.innerHeight }))
  const widgetRef = useRef<HTMLDivElement>(null)
  const activeDrag = useRef<ActiveDrag | null>(null)
  const suppressClick = useRef(false)
  const knownIds = useRef<Set<string> | null>(null)
  const announcedIds = useRef(new Set<string>())
  const refreshRef = useRef<(() => Promise<void>) | null>(null)

  useEffect(() => {
    const syncSession = () => {
      const active = Boolean(localStorage.getItem(AUTH_TOKEN_KEY))
      setHasSession(active)
      if (!active) {
        knownIds.current = null
        announcedIds.current.clear()
        setItems([])
        setToasts([])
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

    const refresh = async () => {
      if (refreshing) {
        refreshRequested = true
        return
      }
      refreshing = true
      try {
        const [overview, invites] = await Promise.all([getFriends(), getRoomInvitations()])
        if (cancelled) return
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
      }, 10000)
    }

    void refresh()
    schedulePoll()

    connection = new HubConnectionBuilder()
      .withUrl(`${API_BASE}/hubs/room`, { accessTokenFactory: () => localStorage.getItem(AUTH_TOKEN_KEY) ?? '' })
      .withAutomaticReconnect([0, 1000, 3000, 5000, 10000, 20000])
      .configureLogging(LogLevel.Error)
      .build()
    connection.on('friendRequestReceived', (accountId: string) => {
      announcedIds.current.add(`friend:${accountId}`)
      void refresh()
    })
    connection.on('roomInvitationReceived', (roomId: string) => {
      announcedIds.current.add(`room:${roomId}`)
      void refresh()
    })
    connection.on('friendshipUpdated', () => void refresh())
    connection.onreconnecting(() => !cancelled && setConnected(false))
    connection.onreconnected(() => {
      if (cancelled) return
      setConnected(true)
      void refresh()
    })
    const startConnection = () => {
      if (cancelled || !connection || connection.state !== HubConnectionState.Disconnected) return
      void connection.start()
        .then(() => {
          if (cancelled) return
          setConnected(true)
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
          {actionId === item.id ? 'Bekle…' : item.kind === 'friend' ? 'Kabul et' : 'Odaya git'}
        </button>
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
              {connected ? 'Anlık bildirimler açık' : 'Yeniden bağlanıyor; bildirimler düzenli kontrol ediliyor'}
            </p>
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
    </>
  )
}
