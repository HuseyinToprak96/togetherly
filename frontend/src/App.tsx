import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Notifications } from './components/Notifications'
import { AppDisplayControls } from './components/AppDisplayControls'
import { SocialFeaturesProvider } from './components/SocialFeaturesProvider'
import { AppIdentityProvider } from './components/AppIdentityProvider'
import { useSocialFeatures } from './lib/socialFeatures'
import { AvatarSettingsProvider } from './components/AvatarSettingsProvider'
import { WelcomePopup } from './components/WelcomePopup'
import { UpdateNotesPopup } from './components/UpdateNotesPopup'
import { MinimizedRoomBar, type MinimizedRoomSummary } from './components/MinimizedRoomBar'
import { TransientError } from './components/TransientError'
import { activityAction, recordUiActivity } from './lib/activityAudit'
import { AUTH_TOKEN_KEY } from './lib/api'
import { observeAppViewportHeight } from './lib/appViewport'
import { getSeason, SEASONS, SEASON_LABELS, type Season } from './lib/season'
import { useAppearance } from './lib/useAppearance'
import './App.css'
import './modernAppearance.css'
import './themeText.css'

const Lobby = lazy(() => import('./components/Lobby').then(({ Lobby }) => ({ default: Lobby })))
const Room = lazy(() => import('./components/Room').then(({ Room }) => ({ default: Room })))
const AdminPanel = lazy(() => import('./components/AdminPanel').then(({ AdminPanel }) => ({ default: AdminPanel })))
const PrivateCall = lazy(() => import('./components/PrivateCall').then(({ PrivateCall }) => ({ default: PrivateCall })))

type Session = { code: string; name: string; isAdminControlRoom?: boolean }

const codeFromUrl = () => new URLSearchParams(location.search).get('oda')
const appThemeForTime = (date: Date): 'day' | 'night' =>
  date.getHours() >= 7 && date.getHours() < 19 ? 'day' : 'night'
const localTheme = import.meta.env.DEV
  ? SEASONS.find((value) => value === new URLSearchParams(location.search).get('theme'))
  : undefined
const weatherParticles = Array.from({ length: 48 }, (_, index) => index)

function App() {
  const { appearanceEnabled, features } = useSocialFeatures()
  const appearance = useAppearance(appearanceEnabled)
  useEffect(() => observeAppViewportHeight(document.documentElement, window), [])
  const [welcomePopupActive, setWelcomePopupActive] = useState(true)
  const [accessBlocked, setAccessBlocked] = useState<string | null>(null)
  useEffect(() => {
    const handleBlocked = (event: Event) => {
      const detail: unknown = event instanceof CustomEvent ? event.detail : null
      setAccessBlocked(typeof detail === 'string' && detail ? detail : 'Uygulamaya erişimin engellendi.')
    }
    window.addEventListener('togetherly:access-blocked', handleBlocked)
    return () => window.removeEventListener('togetherly:access-blocked', handleBlocked)
  }, [])
  const [session, setSession] = useState<Session | null>(null)
  const [inviteCode, setInviteCode] = useState(codeFromUrl)
  const [adminPage, setAdminPage] = useState(() => location.pathname === '/admin')
  const [returnToAdmin, setReturnToAdmin] = useState(false)
  const [returnToAdminRoom, setReturnToAdminRoom] = useState<Session | null>(null)
  const [unreadMessageSenders, setUnreadMessageSenders] = useState<string[]>([])
  const [unreadMessageError, setUnreadMessageError] = useState<string | null>(null)
  const [unreadRoomChatCount, setUnreadRoomChatCount] = useState(0)
  const [roomMinimized, setRoomMinimized] = useState(false)
  const [callActive, setCallActive] = useState(false)
  const [roomEntryError, setRoomEntryError] = useState<string | null>(null)
  const callActiveRef = useRef(false)
  const leaveRoomForCallRef = useRef<(() => Promise<void>) | null>(null)
  const leavingClosesRoomRef = useRef(false)
  const roomTransitionRef = useRef(false)
  const [minimizedRoom, setMinimizedRoom] = useState<MinimizedRoomSummary | null>(null)
  const [season, setSeason] = useState(() => getSeason(new Date()))
  const [appTheme, setAppTheme] = useState(() => appThemeForTime(new Date()))
  const [seasonPreview, setSeasonPreview] = useState<Season | null>(null)
  const [notificationHost, setNotificationHost] = useState<HTMLDivElement | null>(null)
  const [displayHost, setDisplayHost] = useState<HTMLDivElement | null>(null)
  const displayedSeason = seasonPreview ?? localTheme ?? season
  const seasonWeatherEnabled = features?.['seasonal-weather'] !== false
  const restoreRoomButtonRef = useRef<HTMLButtonElement>(null)
  const handleCallStatusChange = useCallback((active: boolean) => {
    callActiveRef.current = active
    setCallActive(active)
  }, [])
  const registerRoomCallLeave = useCallback((handler: (() => Promise<void>) | null, closesRoom = false) => {
    leaveRoomForCallRef.current = handler
    leavingClosesRoomRef.current = closesRoom
  }, [])
  const leaveRoom = useCallback(() => {
    if (returnToAdminRoom) {
      history.pushState(null, '', `/?oda=${encodeURIComponent(returnToAdminRoom.code)}`)
      setInviteCode(returnToAdminRoom.code)
      setSession(returnToAdminRoom)
      setRoomMinimized(false)
      setMinimizedRoom(null)
      setAdminPage(false)
      setReturnToAdminRoom(null)
      setReturnToAdmin(false)
      return
    }
    history.pushState(null, '', returnToAdmin ? '/admin?section=public-rooms' : '/')
    setInviteCode(null)
    setRoomMinimized(false)
    setMinimizedRoom(null)
    setSession(null)
    setAdminPage(returnToAdmin)
    setReturnToAdmin(false)
  }, [returnToAdmin, returnToAdminRoom])
  const leaveRoomBeforeCall = useCallback(async () => {
    if (!leaveRoomForCallRef.current) return
    await leaveRoomForCallRef.current()
    leaveRoom()
  }, [leaveRoom])
  const handleRoomSessionReplaced = useCallback(() => {
    history.pushState(null, '', '/')
    setInviteCode(null)
    setRoomMinimized(false)
    setMinimizedRoom(null)
    setSession(null)
    setAdminPage(false)
    setReturnToAdminRoom(null)
    setReturnToAdmin(false)
    setRoomEntryError('Hesabınla başka bir oda oturumu açıldığı için bu odadan ayrıldın.')
  }, [])
  const notificationHosts = useRef<{ lobby: HTMLDivElement | null; room: HTMLDivElement | null; admin: HTMLDivElement | null }>({
    lobby: null,
    room: null,
    admin: null,
  })
  const activeNotificationHost = adminPage ? 'admin' : session && !roomMinimized ? 'room' : 'lobby'
  useEffect(() => {
    const screen = activeNotificationHost
    const roomId = () => document.querySelector<HTMLElement>('[data-audit-room-id]')?.dataset.auditRoomId ?? null
    if (screen !== 'room') recordUiActivity(screen, 'screen')
    const recordInteraction = (event: Event) => {
      if (!event.isTrusted || !(event.target instanceof Element)) return
      const action = activityAction(event.target)
      const isField = event.target.closest('select, input, textarea') !== null
      if (event.type === 'click' && isField) return
      if (event.type === 'change' && !isField) return
      if (action) recordUiActivity(screen, action, roomId())
    }
    const recordError = () => recordUiActivity(screen, 'error', roomId())
    document.addEventListener('click', recordInteraction)
    document.addEventListener('change', recordInteraction)
    window.addEventListener('error', recordError)
    window.addEventListener('unhandledrejection', recordError)
    window.addEventListener('togetherly:ui-error', recordError)
    return () => {
      document.removeEventListener('click', recordInteraction)
      document.removeEventListener('change', recordInteraction)
      window.removeEventListener('error', recordError)
      window.removeEventListener('unhandledrejection', recordError)
      window.removeEventListener('togetherly:ui-error', recordError)
    }
  }, [activeNotificationHost])
  const activeNotificationHostRef = useRef(activeNotificationHost)
  const registerNotificationHost = useCallback((key: 'lobby' | 'room' | 'admin', element: HTMLDivElement | null) => {
    notificationHosts.current[key] = element
    if (activeNotificationHostRef.current === key) setNotificationHost(element)
  }, [])
  const registerLobbyNotificationHost = useCallback((element: HTMLDivElement | null) => {
    registerNotificationHost('lobby', element)
  }, [registerNotificationHost])
  const registerRoomNotificationHost = useCallback((element: HTMLDivElement | null) => {
    registerNotificationHost('room', element)
  }, [registerNotificationHost])
  const registerAdminNotificationHost = useCallback((element: HTMLDivElement | null) => {
    registerNotificationHost('admin', element)
  }, [registerNotificationHost])

  useLayoutEffect(() => {
    document.documentElement.dataset.season = displayedSeason
    return () => { delete document.documentElement.dataset.season }
  }, [displayedSeason])

  useLayoutEffect(() => {
    document.documentElement.dataset.appTheme = appTheme
    return () => { delete document.documentElement.dataset.appTheme }
  }, [appTheme])

  useLayoutEffect(() => {
    activeNotificationHostRef.current = activeNotificationHost
    setNotificationHost(notificationHosts.current[activeNotificationHost])
  }, [activeNotificationHost])

  useEffect(() => {
    const updateTimeBasedThemes = () => {
      const now = new Date()
      setSeason(getSeason(now))
      setAppTheme(appThemeForTime(now))
    }
    const timer = window.setInterval(updateTimeBasedThemes, 60_000)
    window.addEventListener('focus', updateTimeBasedThemes)
    document.addEventListener('visibilitychange', updateTimeBasedThemes)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('focus', updateTimeBasedThemes)
      document.removeEventListener('visibilitychange', updateTimeBasedThemes)
    }
  }, [])

  useEffect(() => {
    const clearPreview = () => setSeasonPreview(null)
    const handleStorage = (event: StorageEvent) => {
      if (event.key === AUTH_TOKEN_KEY || event.key === null) clearPreview()
    }
    window.addEventListener('togetherly:session-changed', clearPreview)
    window.addEventListener('storage', handleStorage)
    return () => {
      window.removeEventListener('togetherly:session-changed', clearPreview)
      window.removeEventListener('storage', handleStorage)
    }
  }, [])

  useEffect(() => {
    const onPop = () => {
      setSession(null)
      setRoomMinimized(false)
      setMinimizedRoom(null)
      setInviteCode(codeFromUrl())
      setAdminPage(location.pathname === '/admin')
      setReturnToAdminRoom(null)
    }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])

  useEffect(() => {
    if (roomMinimized) restoreRoomButtonRef.current?.focus()
  }, [roomMinimized])

  const confirmRoomTransition = (): string | false => {
    if (!session) return ''
    const warning = leavingClosesRoomRef.current
      ? 'Farklı bir odaya girmek için ayrılırsan kurucusu olduğun oda kapanacak. Emin misin?'
      : 'Farklı bir odaya girmek için mevcut odadan ayrılacaksın. Emin misin?'
    return window.confirm(warning) ? session.code : false
  }

  const enterRoom = async (code: string, name: string, beforeEnter?: () => Promise<void>, confirmedFrom?: string,
    returnToAdminRoomCode?: string, isAdminControlRoom = false, preserveReturn = false): Promise<boolean> => {
    if (callActiveRef.current) {
      setRoomEntryError('Arama devam ederken odalara katılamazsın.')
      return false
    }
    if (roomTransitionRef.current) return false
    const sameRoom = session?.code === code
    if (session && !sameRoom && confirmedFrom !== session.code && confirmRoomTransition() === false) return false
    roomTransitionRef.current = true
    try {
      await beforeEnter?.()
      if (sameRoom) {
        if (codeFromUrl() !== code) history.pushState(null, '', `/?oda=${code}`)
        setAdminPage(false)
        setRoomMinimized(false)
        return true
      }
      if (session) {
        try {
          if (!leaveRoomForCallRef.current) throw new Error('Mevcut odadan ayrılamadın. Tekrar dene.')
          await leaveRoomForCallRef.current()
        } catch (error) {
          setRoomEntryError(error instanceof Error ? error.message : 'Mevcut odadan ayrılamadın.')
          return false
        }
      }
      if (codeFromUrl() !== code) history.pushState(null, '', `/?oda=${code}`)
      setAdminPage(false)
      setRoomMinimized(false)
      setMinimizedRoom(null)
      setInviteCode(code)
      setReturnToAdmin(preserveReturn ? returnToAdmin : adminPage)
      const returnRoom = returnToAdminRoomCode
        ? { code: returnToAdminRoomCode, name: 'Yönetim odası', isAdminControlRoom: true }
        : session?.isAdminControlRoom && !isAdminControlRoom ? session : preserveReturn ? returnToAdminRoom : null
      setReturnToAdminRoom(returnRoom)
      setSession({ code, name, isAdminControlRoom })
      return true
    } finally {
      roomTransitionRef.current = false
    }
  }

  if (accessBlocked) return <main className="account-form">
    <h1>Erişim engellendi</h1>
    <p role="alert">{accessBlocked}</p>
    <button className="secondary-button" onClick={() => location.reload()}>Tekrar dene</button>
  </main>
  return (
    <>
      <WelcomePopup onVisibilityChange={setWelcomePopupActive} />
      <UpdateNotesPopup blocked={welcomePopupActive} />
      {seasonWeatherEnabled && (displayedSeason === 'winter' || displayedSeason === 'autumn') && (
        <div className={`season-weather season-weather-${displayedSeason}`} aria-hidden="true">
          {weatherParticles.map((particle) => (
            <span
              key={particle}
              style={{
                left: `${(particle * 37 + 3) % 100}%`,
                animationDuration: `${displayedSeason === 'winter' ? 7 + particle % 6 : 0.8 + (particle % 5) * 0.18}s`,
                animationDelay: `${-((particle * 1.37) % 12)}s`,
                opacity: 0.25 + (particle % 5) * 0.13,
              }}
            />
          ))}
        </div>
      )}
      <AppDisplayControls host={displayHost} />
      <Notifications
        host={notificationHost}
        onEnterRoom={enterRoom}
        onUnreadSendersChanged={setUnreadMessageSenders}
        onUnreadErrorChanged={setUnreadMessageError}
        showFlagNotifications={!session && !adminPage}
      />
      <Suspense fallback={null}><PrivateCall onCallStatusChange={handleCallStatusChange} onBeforeAccept={leaveRoomBeforeCall} /></Suspense>
      {roomEntryError && <TransientError message={roomEntryError} onDismiss={() => setRoomEntryError(null)}><div className="private-call-message" role="alert">{roomEntryError}<button onClick={() => setRoomEntryError(null)} aria-label="Kapat">×</button></div></TransientError>}
      {adminPage ? (
        <Suspense fallback={<p role="status">Yönetim paneli yükleniyor...</p>}>
        <AdminPanel
          notificationHostRef={registerAdminNotificationHost}
          onEnterRoom={(code, name, returnToAdminRoomCode, isAdminControlRoom) =>
            enterRoom(code, name, undefined, undefined, returnToAdminRoomCode, isAdminControlRoom)}
          seasonPreview={seasonPreview}
          onSeasonPreviewChange={setSeasonPreview}
          onClose={() => {
            history.pushState(null, '', '/')
            setAdminPage(false)
            setInviteCode(null)
          }}
        />
        </Suspense>
      ) : (
        <>
          {session && (
            <div className={`room-stage${roomMinimized ? ' room-stage-minimized' : ''}`} aria-hidden={roomMinimized}>
              <Suspense fallback={<p role="status">Oda yükleniyor...</p>}>
              <Room
                key={session.code}
                code={session.code}
                name={session.name}
                backgrounded={roomMinimized}
                returnToAdmin={returnToAdmin}
                returnToAdminRoom={Boolean(returnToAdminRoom)}
                notificationHostRef={registerRoomNotificationHost}
                onUnreadChatCountChange={setUnreadRoomChatCount}
                onRoomSummaryChange={setMinimizedRoom}
                onRegisterCallLeave={registerRoomCallLeave}
                onMinimize={(summary) => {
                  setMinimizedRoom(summary)
                  setRoomMinimized(true)
                }}
                onLeave={leaveRoom}
                onEnterRoom={(code, returnToAdminRoomCode, isAdminControlRoom) =>
                  enterRoom(code, session.name, undefined, undefined, returnToAdminRoomCode, isAdminControlRoom)}
                onSwipePublicRoom={(code) => enterRoom(code, session.name, undefined, session.code, undefined, false, true)}
                onSessionReplaced={handleRoomSessionReplaced}
              />
              </Suspense>
            </div>
          )}
          {(!session || roomMinimized) && (
            <Suspense fallback={<p role="status">Lobi yükleniyor...</p>}>
            <Lobby
              key={inviteCode ?? 'new'}
              initialCode={roomMinimized ? null : inviteCode}
              roomEntryBlocked={callActive}
              onEnter={enterRoom}
              onConfirmRoomCreation={confirmRoomTransition}
              unreadMessageSenders={unreadMessageSenders}
              unreadMessageError={unreadMessageError}
              unreadRoomChatCount={roomMinimized ? unreadRoomChatCount : 0}
              hasMinimizedRoom={Boolean(session && roomMinimized && minimizedRoom)}
              onRestoreRoom={() => setRoomMinimized(false)}
              notificationHostRef={registerLobbyNotificationHost}
              displayHostRef={setDisplayHost}
              appearanceAvailable={appearance.available}
              modernAppearance={appearance.modern}
              appearanceError={appearance.error}
              onChooseAppearance={appearance.choose}
            />
            </Suspense>
          )}
          {session && roomMinimized && minimizedRoom && (
            <MinimizedRoomBar summary={minimizedRoom} unreadCount={unreadRoomChatCount}
              buttonRef={restoreRoomButtonRef} onRestore={() => setRoomMinimized(false)} />
          )}
        </>
      )}
      {!adminPage && seasonPreview && (
        <aside className="season-preview-bar" aria-label="Yönetici tema önizlemesi">
          <span>{SEASON_LABELS[seasonPreview].name} önizlemesi</span>
          <button type="button" className="secondary-button" onClick={() => setSeasonPreview(null)}>Otomatik temaya dön</button>
          {!session && <button type="button" className="ghost-button" onClick={() => {
            history.pushState(null, '', '/admin?section=themes')
            setAdminPage(true)
          }}>Yönetim</button>}
        </aside>
      )}
    </>
  )
}

export default function AppWithAvatarSettings() {
  return <AppIdentityProvider><AvatarSettingsProvider><SocialFeaturesProvider><App /></SocialFeaturesProvider></AvatarSettingsProvider></AppIdentityProvider>
}
