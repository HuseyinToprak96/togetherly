import { TransientError } from './TransientError'
import { MobileAppsComingSoon } from './MobileAppsComingSoon'
import { SeatCountSelect } from './SeatCountSelect'
import { Capacitor } from '@capacitor/core'
import { useAppName } from '../lib/appIdentity'
import { directMessageText } from '../lib/roomCardGift'
import { useReportedAccounts } from '../lib/useReportedAccounts'
import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode, type RefCallback, type SyntheticEvent } from 'react'
import {
  AUTH_TOKEN_KEY,
  ApiError,
  SocialActionCancelled,
  acceptFriendRequest,
  blockFriendRequester,
  changeUsername,
  changeAbout,
  changeAvatar,
  createRoom,
  deleteMyRoom,
  getCurrentAccount,
  getDailyTasksStatus,
  getDailyGamesStatus,
  getAdminControlRoom,
  getActivePairGameMatches,
  getCallHistory,
  getDirectConversationSummaries,
  getFriends,
  getFriendRequestBlocks,
  getGroupRooms,
  getGroupMessageSummaries,
  getMessageAccess,
  getModerationAccess,
  getMyLikeCount,
  getMyRooms,
  getOperationTariffs,
  getPairRoomDurations,
  getOwnedAvatars,
  getPublicRooms,
  getVisiblePairRooms,
  getRoom,
  getRoomRights,
  getWallet,
  getWalletHistory,
  getGoogleAuthConfig,
  loginAccountWithGoogle,
  registerAccountWithGoogle,
  loginAccount,
  logoutAccount,
  removeFriend,
  registerAccount,
  recoverAccount,
  recordNewYearWish,
  rejectFriendRequest,
  purchaseAvatar,
  sendFriendPoke,
  setAdminInvisibleMode,
  startGoldCheckout,
  unlockMyRoom,
  unblockFriendRequester,
  type Account,
  type AuthResponse,
  type AdminPublicRoom,
  type Friend,
  type FriendCallHistory,
  type FriendRequest,
  type FriendRequestBlock,
  type DirectMessage,
  type GoldPackage,
  type ModerationAccess,
  type MessageAccess,
  type PairRoomDurationSettings,
  type RoomCreateOptions,
  type RoomInfo,
  type RoomRights,
  type RoomSummary,
  type RoomVoicePreview,
  type WalletOverview,
  type WalletTransaction,
} from '../lib/api'
import { Avatar } from '../lib/Avatar'
import { DEFAULT_AVATAR_ID, avatarIdForDisplay, avatarGroupTabs, groupAvatars, useAvatarSettings } from '../lib/avatars'
import { useGoldCreditEffect } from '../lib/useGoldCreditEffect'
import { useSocialFeatures } from '../lib/socialFeatures'
import { PrivateRoomCard } from './PrivateRoomCard'
import { privateRoomSeatPreview } from '../lib/roomCardSeats'
import { AvatarPackagePreview } from './AvatarPackagePreview'
import { RoomActivityBadge, RoomCardCounts, RoomVoiceCount } from './RoomVoiceCount'
import { RoomMembersCarousel } from './RoomMembersCarousel'
import { RoomCardSelection } from './RoomCardSelection'
import { DailyGames } from './DailyGames'
import { publicRoomLayout, sortRooms } from '../lib/roomSorting'
import { roomThemeStyle, useRoomThemes } from '../lib/roomThemes'
import { GOLD_PARTY_ROOM_ID, publicRoomTheme } from '../lib/publicRoomThemes'
import { NEW_YEAR_WISHES, randomNewYearWishIndex } from '../lib/newYearWishes'
import { ROOM_ICONS, type RoomIconId } from '../lib/roomIcons'
import { containsDisallowedUsernameText, isValidUsername, normalizeUsername, USERNAME_PATTERN, USERNAME_VALIDATION_MESSAGE } from '../lib/usernameValidation'
import { ADMIN_SECTIONS, canAccessAdminSection, canAccessGameRooms } from '../lib/adminPermissions'
import { oneToOneRoomsForAccount } from '../lib/roomLists'
import { messageAccessStatus } from '../lib/messageAccess'
import { GroupMessages } from './GroupMessages'
import { PairGameMatchList, type PairGameMatchListItem } from './PairGameLobby'
import type { ActivePairGame } from '../lib/types'
import { DailyTasks } from './DailyTasks'
import { ProfileLikeCount } from './ProfileLikeCount'
import { loadProfileLikes } from '../lib/roomLikes'
import { clearRoomCreation, reserveRoomCreation, type PendingRoomCreation } from '../lib/roomCreationOperation'

type Props = {
  initialCode: string | null
  roomEntryBlocked: boolean
  onEnter: (code: string, name: string, beforeEnter?: () => Promise<void>, confirmedFrom?: string,
    returnToAdminRoomCode?: string, isAdminControlRoom?: boolean) => Promise<boolean>
  onConfirmRoomCreation: () => string | false
  unreadMessageSenders: string[]
  unreadMessageError: string | null
  unreadRoomChatCount: number
  hasMinimizedRoom: boolean
  onRestoreRoom: () => void
  notificationHostRef: RefCallback<HTMLDivElement>
  displayHostRef: RefCallback<HTMLDivElement>
  appearanceAvailable: boolean
  modernAppearance: boolean
  appearanceError: string | null
  onChooseAppearance: (modern: boolean) => void
}

const NAME_KEY = 'togetherly:name'
type RoomCreationDraft = {
  accountId: string
  hostName: string
  cleanName: string | undefined
  options: RoomCreateOptions
  confirmedFrom: string
  key: string
  storageKey: string
  price: number
}
type RoomCardChoice = RoomCreationDraft & { cards: RoomRights['cards']; goldBalance: number | null; freeCreation: boolean }
const PROFILE_RIGHT_DISPLAY_MS = 3000
const profileRightTimers = new WeakMap<HTMLDetailsElement, number>()

function closeOtherRights(event: SyntheticEvent<HTMLDetailsElement>) {
  const opened = event.currentTarget
  const existingTimer = profileRightTimers.get(opened)
  if (existingTimer !== undefined) {
    window.clearTimeout(existingTimer)
    profileRightTimers.delete(opened)
  }
  if (!opened.open) return

  opened.parentElement?.querySelectorAll<HTMLDetailsElement>('details[open]').forEach((details) => {
    if (details !== opened) {
      const timer = profileRightTimers.get(details)
      if (timer !== undefined) {
        window.clearTimeout(timer)
        profileRightTimers.delete(details)
      }
      details.removeAttribute('open')
    }
  })
  profileRightTimers.set(opened, window.setTimeout(() => {
    opened.open = false
    profileRightTimers.delete(opened)
  }, PROFILE_RIGHT_DISPLAY_MS))
}

function ProfileRightDismiss() {
  return <button type="button" className="profile-right-dismiss" aria-label="Bilgiyi kapat" title="Kapat"
    onClick={(event) => event.currentTarget.closest('details')?.removeAttribute('open')}>×</button>
}

function ActionIcon({ name }: { name: 'save' | 'cancel' | 'message' | 'poke' | 'call' | 'delete' | 'profile' | 'friends' | 'wallet' | 'gold' | 'rooms' | 'tasks' | 'games' | 'versus' | 'admin' | 'eye' | 'eyeOff' | 'edit' | 'blocked' | 'appearance' | 'logout' }) {
  const paths = {
    save: <path d="m5 12 4 4L19 6" />,
    cancel: <path d="M18 6 6 18M6 6l12 12" />,
    message: <path d="M21 11.5a8.5 8.5 0 0 1-8.5 8.5 9 9 0 0 1-4-.9L3 21l1.9-5.5a9 9 0 0 1-.9-4A8.5 8.5 0 0 1 12.5 3a8.5 8.5 0 0 1 8.5 8.5Z" />,
    poke: <><path d="M8 12V5a2 2 0 0 1 4 0v5h3a4 4 0 0 1 4 4v2a5 5 0 0 1-5 5h-2a5 5 0 0 1-4-2l-3-4a2 2 0 0 1 3-3Z" /><path d="M16 3v3M20 6l-2 2" /></>,
    call: <path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6 19.8 19.8 0 0 1-3.1-8.6A2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7l.5 2.7a2 2 0 0 1-.6 1.8L7.7 9.5a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 1.8-.6l2.7.5a2 2 0 0 1 1.5 2.8Z" />,
    delete: <><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" /></>,
    profile: <><circle cx="12" cy="8" r="4" /><path d="M5 21a7 7 0 0 1 14 0" /></>,
    friends: <><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" /></>,
    wallet: <><rect x="3" y="6" width="18" height="15" rx="2" /><path d="M3 9h18M16 15h.01" /><path d="M6 6V4a1 1 0 0 1 1-1h12" /></>,
    gold: <><circle cx="12" cy="12" r="9" /><path d="M12 7v10m3-7.5c0-1.1-1.3-2-3-2s-3 .9-3 2 1.3 2 3 2 3 .9 3 2-1.3 2-3 2-3-.9-3-2" /></>,
    rooms: <><path d="M3 10 12 3l9 7" /><path d="M5 9v11h14V9M9 20v-6h6v6" /></>,
    tasks: <><rect x="4" y="4" width="16" height="18" rx="2" /><path d="M9 4.5V3h6v1.5M8 11l1.5 1.5L12 10m2 2h3M8 17h1m3 0h5" /></>,
    games: <><rect x="3" y="7" width="18" height="12" rx="4" /><path d="M8 10v6m-3-3h6m5-1h.01M18 14h.01" /></>,
    versus: <><path d="m14 5 5-3 3 3-3 5M10 19l-5 3-3-3 3-5M16 8 8 16M8 8l8 8" /><path d="m13 7 4 4m-6 2-4 4" /></>,
    admin: <><path d="M12 22s8-4 8-11V5l-8-3-8 3v6c0 7 8 11 8 11Z" /><path d="m9 12 2 2 4-4" /></>,
    eye: <><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" /><circle cx="12" cy="12" r="3" /></>,
    eyeOff: <><path d="M3 3l18 18" /><path d="M10.6 10.6a2 2 0 0 0 2.8 2.8" /><path d="M9.9 5.2A10.7 10.7 0 0 1 12 5c6.5 0 10 7 10 7a14 14 0 0 1-3 3.8M6.2 6.2C3.5 8 2 12 2 12s3.5 7 10 7a10 10 0 0 0 4-.8" /></>,
    edit: <><path d="m15 5 4 4M4 20l4-.8L19 8a2.1 2.1 0 0 0-3-3L5 16l-1 4Z" /></>,
    blocked: <><path d="M12 22s8-4 8-11V5l-8-3-8 3v6c0 7 8 11 8 11Z" /><path d="m9 9 6 6m0-6-6 6" /></>,
    appearance: <><circle cx="12" cy="12" r="4" /><path d="M12 2v2m0 16v2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M2 12h2m16 0h2M4.93 19.07l1.42-1.42m11.3-11.3 1.42-1.42" /></>,
    logout: <><path d="M10 17l5-5-5-5m5 5H3" /><path d="M12 3h7a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-7" /></>,
  }
  return <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{paths[name]}</svg>
}

function toPairGameMatchListItem(match: ActivePairGame): PairGameMatchListItem {
  return {
    id: match.id,
    game: match.game,
    players: match.players.map((player, index) => ({
      id: `${match.id}-${index}`,
      name: player.displayName,
      avatarId: player.avatarId,
    })),
    roundWins: match.roundWins,
    started: match.started,
    countdown: match.countdown,
    matchFinished: match.matchFinished,
  }
}

function ActionMenu({ label, children }: { label: string; children: ReactNode }) {
  const menuRef = useRef<HTMLDetailsElement>(null)

  useEffect(() => {
    const closeOutside = (event: PointerEvent) => {
      if (event.target instanceof Node && !menuRef.current?.contains(event.target) && menuRef.current)
        menuRef.current.open = false
    }
    document.addEventListener('pointerdown', closeOutside)
    return () => document.removeEventListener('pointerdown', closeOutside)
  }, [])
  return <details className="action-menu" ref={menuRef}
    onKeyDown={(event) => {
      if (event.key === 'Escape' && event.currentTarget.open) {
        event.preventDefault()
        event.currentTarget.open = false
        event.currentTarget.querySelector('summary')?.focus()
      }
    }}
    onClick={(event) => {
      if (event.target instanceof Element && event.target.closest('button:not(:disabled), a'))
        event.currentTarget.open = false
    }}>
    <summary aria-label={label} title={label}><span aria-hidden="true">⋯</span></summary>
    <div className="action-menu-list">{children}</div>
  </details>
}

function VoicePreview({ preview, compactCounts = false, showEmptySeats = true, reserveMemberRow = false, onJoin }: {
  preview: RoomVoicePreview
  compactCounts?: boolean
  showEmptySeats?: boolean
  reserveMemberRow?: boolean
  onJoin?: () => void
}) {
  return (
    <div className="room-voice-preview">
      {compactCounts
        ? <div className="public-room-counts"><RoomCardCounts voiceCount={preview.voiceCount} voiceCapacity={preview.voiceCapacity} listenerCount={preview.listenerCount} cameraCount={preview.cameraCount} activity={preview.activity ? <RoomActivityBadge activity={preview.activity} /> : null} /></div>
        : <small><RoomVoiceCount count={preview.voiceCount} capacity={preview.voiceCapacity} /><span aria-hidden="true"> seste</span> · {preview.listenerCount} dinleyici <RoomActivityBadge activity={preview.activity} /></small>}
      {preview.currentTrackTitle && <div className="room-now-playing" title={preview.currentTrackTitle} aria-label={`Şimdi çalıyor: ${preview.currentTrackTitle}`}>
        <span className="room-now-playing-label" aria-hidden="true">Şimdi çalıyor</span>
        <span className="room-now-playing-window" aria-hidden="true">
          <span className="room-now-playing-track"><span>{preview.currentTrackTitle}</span><span>{preview.currentTrackTitle}</span></span>
        </span>
      </div>}
      {showEmptySeats && preview.voiceCapacity != null && preview.voiceCapacity > 0
        ? <RoomMembersCarousel members={preview.voiceMembers} capacity={preview.voiceCapacity} onJoin={onJoin} />
        : reserveMemberRow || preview.voiceMembers.length > 0
          ? <RoomMembersCarousel members={preview.voiceMembers} onJoin={onJoin} />
          : null}
    </div>
  )
}


function WalletHistory({ id, labelledBy }: { id: string; labelledBy: string }) {
  const [history, setHistory] = useState<WalletTransaction[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [revision, setRevision] = useState(0)
  useEffect(() => {
    let cancelled = false
    getWalletHistory()
      .then((transactions) => { if (!cancelled) setHistory(transactions) })
      .catch((e: unknown) => { if (!cancelled) setError(e instanceof Error ? e.message : 'Altın geçmişi alınamadı.') })
    return () => { cancelled = true }
  }, [revision])
  return (
    <section id={id} role="tabpanel" aria-labelledby={labelledBy} className="wallet-history">
      <h3>Altın geçmişi</h3>
      {error ? <><TransientError message={error}><p className="form-error">{error}</p></TransientError><button className="secondary-button" onClick={() => { setError(null); setRevision((value) => value + 1) }}>Tekrar dene</button></> : history === null ? (
        <p className="account-empty">Yükleniyor…</p>
      ) : history.length === 0 ? (
        <p className="account-empty">Henüz altın hareketi yok.</p>
      ) : (
        <ul className="wallet-history-list">
          {history.map((transaction, index) => (
            <li key={`${transaction.createdAt}-${index}`}>
              <span>{transaction.description}<small>{new Date(transaction.createdAt).toLocaleString('tr-TR')}</small></span>
              <strong>{transaction.amount > 0 ? '+' : ''}{transaction.amount} altın</strong>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

function CallHistory() {
  const [history, setHistory] = useState<FriendCallHistory[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [revision, setRevision] = useState(0)
  const [loadingMore, setLoadingMore] = useState(false)
  const [hasMore, setHasMore] = useState(true)
  const loaderRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    let cancelled = false
    getCallHistory(0, 10)
      .then((records) => {
        if (!cancelled) {
          setHistory(records)
          setHasMore(records.length === 10)
        }
      })
      .catch((e: unknown) => { if (!cancelled) setError(e instanceof Error ? e.message : 'Arama geçmişi alınamadı.') })
    return () => { cancelled = true }
  }, [revision])

  useEffect(() => {
    if (!hasMore || loadingMore || history === null) return
    const loader = loaderRef.current
    if (!loader) return
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return
      setLoadingMore(true)
      getCallHistory(history.length, 10)
        .then((records) => {
          setHistory((current) => current ? [...current, ...records] : records)
          setHasMore(records.length === 10)
        })
        .catch((e: unknown) => setError(e instanceof Error ? e.message : 'Arama geçmişi alınamadı.'))
        .finally(() => setLoadingMore(false))
    }, { rootMargin: '120px 0px' })
    observer.observe(loader)
    return () => observer.disconnect()
  }, [hasMore, loadingMore, history])
  return (
    <section id="account-calls-panel" aria-labelledby="account-calls-title">
      <div className="account-room-heading"><h3 id="account-calls-title">Arama geçmişi</h3></div>
      {error ? <><TransientError message={error}><p className="form-error">{error}</p></TransientError><button className="secondary-button" onClick={() => { setError(null); setRevision((value) => value + 1) }}>Tekrar dene</button></> : history === null ? (
        <p className="account-empty">Yükleniyor…</p>
      ) : history.length === 0 ? (
        <p className="account-empty">Henüz arama geçmişi yok.</p>
      ) : (
        <>
          <ul className="wallet-history-list">
            {history.map((item) => (
              <li key={item.id}>
                <span>{item.friendName}<small>{new Date(item.createdAt).toLocaleString('tr-TR')}</small></span>
              </li>
            ))}
          </ul>
          {hasMore && <div ref={loaderRef} className="history-load-more" aria-label="Daha fazla arama geçmişi yükleniyor">
            {loadingMore && <p className="account-empty">Yükleniyor…</p>}
          </div>}
        </>
      )}
    </section>
  )
}

function GoogleAuthButton({ clientId, text, onCredential }: {
  clientId: string
  text: 'continue_with'
  onCredential: (credential: string) => void
}) {
  const buttonRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    let cancelled = false
    let attempts = 0
    const initialize = () => {
      if (cancelled) return
      if (!window.google?.accounts?.id) {
        if (++attempts < 40) window.setTimeout(initialize, 100)
        return
      }
      buttonRef.current?.replaceChildren()
      window.google.accounts.id.initialize({
        client_id: clientId,
        callback: (response) => onCredential(response.credential),
      })
      if (buttonRef.current) {
        window.google.accounts.id.renderButton(buttonRef.current, {
          theme: 'outline',
          size: 'large',
          text,
          shape: 'pill',
          width: 260,
          locale: 'tr',
        })
      }
    }
    initialize()
    return () => { cancelled = true }
  }, [clientId, text, onCredential])
  return <div ref={buttonRef} />
}

export function Lobby({ initialCode, roomEntryBlocked, onEnter, onConfirmRoomCreation, unreadMessageSenders, unreadMessageError, unreadRoomChatCount, hasMinimizedRoom, onRestoreRoom, notificationHostRef, displayHostRef, appearanceAvailable, modernAppearance, appearanceError, onChooseAppearance }: Props) {
  const appName = useAppName()
  const { reportedAccountIds, error: reportedAccountsError, ready: reportedAccountsReady } = useReportedAccounts(Boolean(localStorage.getItem(AUTH_TOKEN_KEY)))
  const nativeStoreBuild = Capacitor.isNativePlatform()
  const { catalog: roomThemes, error: roomThemesError, refresh: refreshRoomThemes } = useRoomThemes()
  const { features: socialFeatures, error: socialFeaturesError, refresh: refreshSocialFeatures } = useSocialFeatures()
  const goldEnabled = socialFeatures?.gold === true
  const goldPurchaseEnabled = socialFeatures?.['gold-purchase'] === true
  const newYearModeEnabled = socialFeatures?.['new-year-mode'] !== false
  const vsTabEnabled = socialFeatures?.['vs-rooms-tab'] === true
  const { removed: removedAvatars, customAvatars, groups: avatarCatalogGroups, options: avatarOptions, error: avatarSettingsError } = useAvatarSettings()
  const [activeTab, setActiveTab] = useState<'rooms' | 'messages' | 'tasks' | 'games' | 'profile'>(
    () => localStorage.getItem(AUTH_TOKEN_KEY) ? 'rooms' : 'profile',
  )
  const [messageCategory, setMessageCategory] = useState<'direct' | 'groups'>('direct')
  const [profileSubtab, setProfileSubtab] = useState<'friends' | 'wallet' | 'calls' | 'rooms' | 'gold-history'>('friends')
  const [friendSearch, setFriendSearch] = useState('')
  const visibleProfileSubtab = !goldEnabled && (profileSubtab === 'wallet' || profileSubtab === 'gold-history') ? 'friends' : profileSubtab
  const [roomSection, setRoomSection] = useState<'public' | 'private' | 'vs'>('public')
  const visibleRoomSection = roomSection === 'vs' && !vsTabEnabled ? 'public' : roomSection
  const [vsMatches, setVsMatches] = useState<PairGameMatchListItem[]>([])
  const [vsMatchesLoading, setVsMatchesLoading] = useState(true)
  const [vsMatchesError, setVsMatchesError] = useState<string | null>(null)
  const [vsMatchesRefresh, setVsMatchesRefresh] = useState(0)
  const [privateRoomSection, setPrivateRoomSection] = useState<'open' | 'oneToOne'>('open')
  const [invited, setInvited] = useState<RoomInfo | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [account, setAccount] = useState<Account | null>(null)
  useEffect(() => {
    const token = localStorage.getItem(AUTH_TOKEN_KEY)
    if (account?.id && token) void loadProfileLikes(account.id, token, getMyLikeCount)
  }, [account?.id])
  const [taskStatus, setTaskStatus] = useState<{ accountId: string; enabled: boolean; isNew: boolean } | null>(null)
  const [gameStatus, setGameStatus] = useState<{ accountId: string; isNew: boolean } | null>(null)
  const [gameStatusError, setGameStatusError] = useState<string | null>(null)
  const [roomRightsState, setRoomRightsState] = useState<{ accountId: string; rights: RoomRights | null; error: string | null } | null>(null)
  const roomRightsRequest = useRef(0)
  const roomRights = roomRightsState && roomRightsState.accountId === account?.id ? roomRightsState.rights : null
  const roomRightsError = roomRightsState && roomRightsState.accountId === account?.id ? roomRightsState.error : null
  const [moderationAccess, setModerationAccess] = useState<ModerationAccess | null>(null)
  const [accountLoading, setAccountLoading] = useState(() => Boolean(localStorage.getItem(AUTH_TOKEN_KEY)))
  const [accountMode, setAccountMode] = useState<'login' | 'register' | 'recover'>('login')
  const profileAvatarCardStyle = (() => {
    if (!account) return undefined
    const resolvedId = avatarIdForDisplay(account.avatarId, account.displayName)
    const displayId = removedAvatars?.[resolvedId] ? DEFAULT_AVATAR_ID : resolvedId
    const themeId = avatarOptions[displayId]?.themeId ?? null
    return roomThemeStyle(themeId, roomThemes)
  })()
  const [authDialogOpen, setAuthDialogOpen] = useState(false)
  const [pendingRoom, setPendingRoom] = useState<RoomInfo | null>(null)
  const pendingRoomRef = useRef<RoomInfo | null>(null)
  const [focusGoldWallet, setFocusGoldWallet] = useState(false)
  const [email, setEmail] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [password, setPassword] = useState('')
  const [referralCode, setReferralCode] = useState('')
  const [recoveryCode, setRecoveryCode] = useState('')
  const [authMessage, setAuthMessage] = useState<string | null>(null)
  const [accountName, setAccountName] = useState('')
  const [googleClientId, setGoogleClientId] = useState('')
  const [googleCredential, setGoogleCredential] = useState('')
  const [isAdultConfirmed, setIsAdultConfirmed] = useState(false)
  const [newUsername, setNewUsername] = useState('')
  const [editingUsername, setEditingUsername] = useState(false)
  const [roomName, setRoomName] = useState('')
  const [createType, setCreateType] = useState<'open' | 'oneToOne'>('open')
  const [pairDurations, setPairDurations] = useState<PairRoomDurationSettings | null>(null)
  const [pairDurationOption, setPairDurationOption] = useState<'short' | 'long'>('short')
  const [pairDurationError, setPairDurationError] = useState<string | null>(null)
  const [roomIcon, setRoomIcon] = useState<RoomIconId>('friends')
  const [publicSeatCount, setPublicSeatCount] = useState(4)
  const [selectedFriendId, setSelectedFriendId] = useState('')
  const [showCreateForm, setShowCreateForm] = useState(false)
  const loadPairDurations = useCallback(async () => {
    try { setPairDurations(await getPairRoomDurations()); setPairDurationError(null) }
    catch (e) { setPairDurationError(e instanceof Error ? e.message : 'İkili oda süreleri alınamadı.') }
  }, [])
  useEffect(() => { if (showCreateForm) void loadPairDurations() }, [showCreateForm, loadPairDurations])
  const [roomCardChoice, setRoomCardChoice] = useState<RoomCardChoice | null>(null)
  const createDialogRef = useRef<HTMLDialogElement>(null)
  const newYearWishDialogRef = useRef<HTMLDialogElement>(null)
  const [newYearWishIndex, setNewYearWishIndex] = useState(0)
  const newYearWishIndexRef = useRef(0)
  const wishRequestRef = useRef(0)
  const [failedWishViews, setFailedWishViews] = useState<{ id: number; index: number; accountId: string | null }[]>([])
  const [wishRetryBusy, setWishRetryBusy] = useState(false)
  const creationRequestRef = useRef(false)
  const [authError, setAuthError] = useState<string | null>(null)
  const [authBusy, setAuthBusy] = useState(false)
  const [ownedRooms, setOwnedRooms] = useState<RoomSummary[]>([])
  const [visiblePairRooms, setVisiblePairRooms] = useState<RoomSummary[]>([])
  const [roomAction, setRoomAction] = useState<string | null>(null)
  const [publicRooms, setPublicRooms] = useState<RoomSummary[]>([])
  const [adminControlRoom, setAdminControlRoom] = useState<AdminPublicRoom | null>(null)
  const [groupRooms, setGroupRooms] = useState<RoomSummary[]>([])
  const [friends, setFriends] = useState<Friend[]>([])
  const [groupMessageState, setGroupMessageState] = useState<{ accountId: string; count: number; error: string | null } | null>(null)
  const [messageSummaries, setMessageSummaries] = useState<{ accountId: string; messages: Record<string, DirectMessage> } | null>(null)
  const [messageListError, setMessageListError] = useState<string | null>(null)
  const [messageAccesses, setMessageAccesses] = useState<{
    accountId: string
    entries: Record<string, { access: MessageAccess | null; error: string | null }>
  } | null>(null)
  const [messageAccessClock, setMessageAccessClock] = useState(() => Date.now())
  const [incomingRequests, setIncomingRequests] = useState<FriendRequest[]>([])
  const [outgoingRequests, setOutgoingRequests] = useState<FriendRequest[]>([])
  const [socialError, setSocialError] = useState<string | null>(null)
  const [socialMessage, setSocialMessage] = useState<string | null>(null)
  const [socialBusy, setSocialBusy] = useState<string | null>(null)
  const [avatarBusy, setAvatarBusy] = useState(false)
  const [avatarError, setAvatarError] = useState<string | null>(null)
  const [avatarDialogOpen, setAvatarDialogOpen] = useState(false)
  const [avatarPreviewId, setAvatarPreviewId] = useState<string | null>(null)
  const avatarPreviewCloseRef = useRef<HTMLButtonElement>(null)
  const [signOutDialogOpen, setSignOutDialogOpen] = useState(false)
  const [blockedDialogOpen, setBlockedDialogOpen] = useState(false)
  const [blockedAccounts, setBlockedAccounts] = useState<FriendRequestBlock[] | null>(null)
  const [blockedError, setBlockedError] = useState<string | null>(null)
  const [blockedBusy, setBlockedBusy] = useState<string | null>(null)
  const [blockedRevision, setBlockedRevision] = useState(0)
  const [avatarGroup, setAvatarGroup] = useState('')
  const [ownedAvatars, setOwnedAvatars] = useState<Record<string, number> | null>(null)
  const avatarDialogRef = useRef<HTMLDialogElement>(null)
  const signOutDialogRef = useRef<HTMLDialogElement>(null)
  const blockedDialogRef = useRef<HTMLDialogElement>(null)
  const [aboutDraft, setAboutDraft] = useState('')
  const [editingAbout, setEditingAbout] = useState(false)
  const [aboutBusy, setAboutBusy] = useState(false)
  const [aboutError, setAboutError] = useState<string | null>(null)
  const [walletOverview, setWalletOverview] = useState<WalletOverview | null>(null)
  const [walletAccountId, setWalletAccountId] = useState<string | null>(null)
  const [walletError, setWalletError] = useState<string | null>(null)
  const [referralCopyStatus, setReferralCopyStatus] = useState('')
  const goldCreditEffect = useGoldCreditEffect(walletAccountId,
    walletAccountId === account?.id ? walletOverview?.balance : null)
  const [selectedGoldPackage, setSelectedGoldPackage] = useState<GoldPackage | null>(null)
  const [checkoutBusy, setCheckoutBusy] = useState(false)
  const [buyer, setBuyer] = useState({ firstName: '', lastName: '', identityNumber: '', phone: '', address: '', city: '' })
  const logNewYearWish = (index: number) => {
    if (!account || account.isGuest) return
    const requestId = ++wishRequestRef.current
    const accountId = account?.id ?? null
    void recordNewYearWish(index, NEW_YEAR_WISHES[index].text, accountId).catch((error: unknown) => {
      console.error('Dilek görüntüleme günlüğe kaydedilemedi:', error)
      setFailedWishViews((current) => [...current, { id: requestId, index, accountId }])
    })
  }
  const retryWishViews = async () => {
    if (wishRetryBusy) return
    setWishRetryBusy(true)
    try {
      for (const wish of failedWishViews) {
        try {
          await recordNewYearWish(wish.index, NEW_YEAR_WISHES[wish.index].text, wish.accountId)
          setFailedWishViews((current) => current.filter((entry) => entry.id !== wish.id))
        } catch (error) {
          console.error('Dilek görüntüleme kaydı yeniden gönderilemedi:', error)
        }
      }
    } finally {
      setWishRetryBusy(false)
    }
  }
  const chooseNewYearWish = () => {
    if (!account || account.isGuest) return
    const index = randomNewYearWishIndex(newYearWishIndexRef.current)
    newYearWishIndexRef.current = index
    setNewYearWishIndex(index)
    logNewYearWish(index)
  }
  const showNewYearWish = () => {
    if (!account || account.isGuest) {
      openAuthDialog('login')
      return
    }
    const dialog = newYearWishDialogRef.current
    if (dialog && !dialog.open) {
      dialog.showModal()
      chooseNewYearWish()
    }
  }
  const loadRoomRights = useCallback((accountId: string, revision: number) =>
    getRoomRights().then((rights) => {
      if (revision === roomRightsRequest.current) setRoomRightsState({ accountId, rights, error: null })
    }).catch((error: unknown) => {
      if (revision === roomRightsRequest.current)
        setRoomRightsState({ accountId, rights: null,
          error: error instanceof Error ? error.message : 'Günlük haklar alınamadı.' })
    }), [])
  const refreshRoomRights = useCallback(() => {
    if (account) return loadRoomRights(account.id, ++roomRightsRequest.current)
  }, [account, loadRoomRights])
  useEffect(() => {
    if (!account || activeTab !== 'profile') return
    void loadRoomRights(account.id, ++roomRightsRequest.current)
    const timer = window.setInterval(() => void refreshRoomRights(), 30000)
    return () => window.clearInterval(timer)
  }, [account, activeTab, loadRoomRights, refreshRoomRights, socialFeatures?.gold])
  const [paymentNotice] = useState<string | null>(() => {
    const paymentResult = new URLSearchParams(location.search).get('odeme')
    const notices: Record<string, string> = {
      basarili: 'Ödeme tamamlandı. Altın bakiyen güncellendi.',
      basarisiz: 'Ödeme tamamlanamadı. Kartından ücret çekilmediyse tekrar deneyebilirsin.',
      beklemede: 'Ödeme iyzico tarafından inceleniyor. Onaylanırsa altınların bakiyene eklenecek.',
    }
    return paymentResult ? notices[paymentResult] ?? 'Ödeme sonucu alınamadı.' : null
  })

  useEffect(() => {
    let cancelled = false
    const token = localStorage.getItem(AUTH_TOKEN_KEY)
    if (token) {
      getCurrentAccount()
        .then(async (currentAccount) => {
          if (cancelled) return
          setAccount(currentAccount)
          setAboutDraft(currentAccount.about ?? '')
          if (!currentAccount.usernameUnique) setNewUsername(currentAccount.displayName)
          localStorage.setItem(NAME_KEY, currentAccount.displayName)
          try {
            const [rooms, friendOverview] = await Promise.all([getMyRooms(), getFriends()])
            if (cancelled) return
            setOwnedRooms(rooms)
            setFriends(friendOverview.friends)
            setIncomingRequests(friendOverview.incomingRequests)
            setOutgoingRequests(friendOverview.outgoingRequests)
          } catch (e) {
            if (!cancelled) setSocialError(e instanceof Error ? e.message : 'Hesap bilgileri alınamadı.')
          }
        })
        .catch((e: unknown) => {
          if (!cancelled) {
            if (e instanceof ApiError && e.status === 401) {
              localStorage.removeItem(AUTH_TOKEN_KEY)
              window.dispatchEvent(new Event('togetherly:session-changed'))
            }
            setAccount(null)
            setActiveTab('profile')
            setAccountMode('login')
            setAboutDraft('')
            setOwnedRooms([])
            setFriends([])
            setIncomingRequests([])
            setOutgoingRequests([])
            setAuthError(e instanceof Error ? e.message : 'Hesap bilgileri alınamadı.')
          }
        })
        .finally(() => {
          if (!cancelled) setAccountLoading(false)
        })
    }

    return () => { cancelled = true }
  }, [])

  useEffect(() => {
    let cancelled = false
    if (!account) return
    getModerationAccess()
      .then((access) => { if (!cancelled) setModerationAccess(access) })
      .catch((e: unknown) => { if (!cancelled) setAuthError(e instanceof Error ? e.message : 'Yetkiler alınamadı.') })
    return () => { cancelled = true }
  }, [account])

  useEffect(() => {
    const updateAdminVisibility = (event: Event) => {
      const invisible = (event as CustomEvent<unknown>).detail
      if (typeof invisible !== 'boolean') return
      setModerationAccess((current) => current ? { ...current, isInvisible: invisible } : current)
    }
    window.addEventListener('togetherly:admin-invisible-mode-changed', updateAdminVisibility)
    return () => window.removeEventListener('togetherly:admin-invisible-mode-changed', updateAdminVisibility)
  }, [])

  useEffect(() => {
    if (new URLSearchParams(location.search).has('odeme'))
      history.replaceState(null, '', location.pathname)
  }, [])

  const accountId = account?.id
  const isGuestAccount = account?.isGuest ?? false
  const hasMemberSession = Boolean(account && !isGuestAccount)
  const visibleTab = hasMemberSession ? activeTab : 'profile'
  const visibleTaskStatus = taskStatus?.accountId === accountId ? taskStatus : null
  const visibleGameStatus = gameStatus?.accountId === accountId ? gameStatus : null
  useEffect(() => {
    if (!accountId || isGuestAccount) return
    let active = true
    let request = 0
    const refresh = () => {
      const currentRequest = ++request
      void getDailyTasksStatus().then((status) => {
        if (active && currentRequest === request) {
          setTaskStatus({ accountId, ...status })
        }
      }).catch((failure: unknown) => console.error('Günlük görev durumu alınamadı.', failure))
    }
    window.addEventListener('togetherly:daily-tasks-opened', refresh)
    const markSeen = () => {
      request++
      setTaskStatus((current) =>
        current?.accountId === accountId ? { ...current, isNew: false } : current)
    }
    window.addEventListener('togetherly:daily-tasks-seen', markSeen)
    return () => {
      active = false
      window.removeEventListener('togetherly:daily-tasks-opened', refresh)
      window.removeEventListener('togetherly:daily-tasks-seen', markSeen)
    }
  }, [accountId, isGuestAccount])
  useEffect(() => {
    if (!accountId || isGuestAccount) return
    let active = true
    let request = 0
    const refresh = () => {
      const currentRequest = ++request
      void getDailyGamesStatus().then((status) => {
        if (active && currentRequest === request) { setGameStatus({ accountId, ...status }); setGameStatusError(null) }
      }).catch((failure: unknown) => {
        if (active && currentRequest === request) setGameStatusError(failure instanceof Error ? failure.message : 'Oyun durumu alınamadı.')
      })
    }
    refresh()
    const timer = window.setInterval(refresh, 15_000)
    window.addEventListener('togetherly:daily-games-seen', refresh)
    window.addEventListener('togetherly:daily-games-reset', refresh)
    return () => {
      active = false
      window.clearInterval(timer)
      window.removeEventListener('togetherly:daily-games-seen', refresh)
      window.removeEventListener('togetherly:daily-games-reset', refresh)
    }
  }, [accountId, isGuestAccount])
  useEffect(() => {
    if (accountLoading) return
    if (!hasMemberSession && activeTab !== 'profile') {
      setActiveTab('profile')
      return
    }
  }, [activeTab, accountLoading, hasMemberSession])
  const [previousBlockedRequest, setPreviousBlockedRequest] = useState({
    open: blockedDialogOpen, tab: activeTab, accountId, revision: blockedRevision,
  })
  if (previousBlockedRequest.open !== blockedDialogOpen || previousBlockedRequest.tab !== activeTab ||
      previousBlockedRequest.accountId !== accountId || previousBlockedRequest.revision !== blockedRevision) {
    setPreviousBlockedRequest({ open: blockedDialogOpen, tab: activeTab, accountId, revision: blockedRevision })
    if (blockedDialogOpen && activeTab === 'profile' && accountId) {
      setBlockedAccounts(null)
      setBlockedError(null)
    }
  }
  const canManageAdminRoom = Boolean(account && moderationAccess?.isAdmin && canAccessAdminSection(moderationAccess, 'public-rooms'))
  const canViewGameRooms = canAccessGameRooms(moderationAccess)
  const adminRoomAccountId = canManageAdminRoom ? accountId ?? null : null
  const [previousAdminRoomAccountId, setPreviousAdminRoomAccountId] = useState(adminRoomAccountId)
  if (previousAdminRoomAccountId !== adminRoomAccountId) {
    setPreviousAdminRoomAccountId(adminRoomAccountId)
    setAdminControlRoom(null)
  }
  const groupAccountId = !isGuestAccount ? accountId ?? null : null
  const [previousGroupAccountId, setPreviousGroupAccountId] = useState(groupAccountId)
  if (previousGroupAccountId !== groupAccountId) {
    setPreviousGroupAccountId(groupAccountId)
    setGroupMessageState(null)
  }
  const activeGroupMessageState = accountId && !isGuestAccount && groupMessageState?.accountId === accountId ? groupMessageState : null
  const unreadGroupMessageCount = activeGroupMessageState?.count ?? 0
  const groupMessageListError = activeGroupMessageState?.error ?? null
  const setUnreadGroupMessageCount = useCallback((count: number) => {
    if (accountId && !isGuestAccount)
      setGroupMessageState((current) => current?.accountId === accountId && current.count === count
        ? current : { accountId, count, error: current?.accountId === accountId ? current.error : null })
  }, [accountId, isGuestAccount])
  const openPrivateRooms = sortRooms([...groupRooms, ...ownedRooms.filter((room) => !room.isPublic && !room.isOneToOne)])
  const ownPairs = ownedRooms.filter((room) => room.isOneToOne)
  const oneToOneRooms = sortRooms(oneToOneRoomsForAccount(visiblePairRooms, ownPairs))
  const privateRooms = [...openPrivateRooms, ...oneToOneRooms]
  const visiblePrivateRoomSection = oneToOneRooms.length > 0 ? privateRoomSection : 'open'
  const visiblePrivateRooms = visiblePrivateRoomSection === 'oneToOne' ? oneToOneRooms : openPrivateRooms
  const publicRoomLayoutResult = publicRoomLayout(publicRooms, goldEnabled)
  const publicRoomsForGrid = [...publicRoomLayoutResult.featured.slice(1), ...publicRoomLayoutResult.remaining]
  const publicActiveCount = publicRooms.reduce((total, room) => total + room.voiceCount + room.listenerCount, 0)
  const unreadMessageCount = unreadMessageSenders.length + unreadGroupMessageCount
  const latestMessages = messageSummaries && messageSummaries.accountId === accountId ? messageSummaries.messages : {}
  const messageAccessEntries = messageAccesses && messageAccesses.accountId === accountId ? messageAccesses.entries : {}
  const friendIds = friends.map((friend) => friend.id).sort().join(',')
  useEffect(() => {
    const dialog = createDialogRef.current
    if (!dialog) return
    if (showCreateForm && !dialog.open) dialog.showModal()
    if (!showCreateForm && dialog.open) dialog.close()
  }, [showCreateForm, activeTab, roomSection])

  useEffect(() => {
    const dialog = avatarDialogRef.current
    if (!dialog) return
    if (avatarDialogOpen && !dialog.open) dialog.showModal()
    if (!avatarDialogOpen && dialog.open) dialog.close()
  }, [avatarDialogOpen, activeTab, profileSubtab, accountId])

  useEffect(() => {
    if (avatarPreviewId) avatarPreviewCloseRef.current?.focus()
  }, [avatarPreviewId])

  useEffect(() => {
    const dialog = signOutDialogRef.current
    if (!dialog) return
    if (signOutDialogOpen && activeTab === 'profile' && accountId && !dialog.open) dialog.showModal()
    if ((!signOutDialogOpen || activeTab !== 'profile' || !accountId) && dialog.open) dialog.close()
  }, [signOutDialogOpen, activeTab, accountId])

  useEffect(() => {
    const dialog = blockedDialogRef.current
    if (!dialog) return
    if (blockedDialogOpen && activeTab === 'profile' && accountId && !dialog.open) dialog.showModal()
    if ((!blockedDialogOpen || activeTab !== 'profile' || !accountId) && dialog.open) dialog.close()
  }, [blockedDialogOpen, activeTab, accountId])

  useEffect(() => {
    if (!blockedDialogOpen || activeTab !== 'profile' || !accountId) return
    let cancelled = false
    void getFriendRequestBlocks().then((items) => {
      if (!cancelled) setBlockedAccounts(items)
    }).catch((e: unknown) => {
      if (!cancelled) setBlockedError(e instanceof Error ? e.message : 'Engellenenler alınamadı.')
    })
    return () => { cancelled = true }
  }, [blockedDialogOpen, activeTab, accountId, blockedRevision])

  useEffect(() => {
    if (!avatarDialogOpen || !accountId) return
    let cancelled = false
    getOwnedAvatars()
      .then(({ owned }) => { if (!cancelled) setOwnedAvatars(owned ?? {}) })
      .catch((e: unknown) => {
        if (!cancelled) setAvatarError(e instanceof Error ? e.message : 'Avatarlar yüklenemedi.')
      })
    return () => { cancelled = true }
  }, [avatarDialogOpen, accountId])

  useEffect(() => {
    if (!accountId) return
    let cancelled = false
    const refresh = async () => {
      try {
        const summaries = await getDirectConversationSummaries()
        if (cancelled) return
        setMessageSummaries((current) => {
          const messages = current?.accountId === accountId ? { ...current.messages } : {}
          for (const { friendId, lastMessage } of summaries) {
            if (!messages[friendId] || lastMessage.createdAt > messages[friendId].createdAt)
              messages[friendId] = lastMessage
          }
          return { accountId, messages }
        })
        setMessageListError(null)
      } catch (e) {
        if (!cancelled) setMessageListError(e instanceof Error ? e.message : 'Sohbetler alınamadı.')
      }
    }
    const onMessage = (event: Event) => {
      const message = (event as CustomEvent<DirectMessage>).detail
      if (!message || (message.fromAccountId !== accountId && message.toAccountId !== accountId)) return
      const friendId = message.fromAccountId === accountId ? message.toAccountId : message.fromAccountId
      setMessageSummaries((current) => {
        const messages = current?.accountId === accountId ? { ...current.messages } : {}
        if (!messages[friendId] || message.createdAt >= messages[friendId].createdAt) messages[friendId] = message
        return { accountId, messages }
      })
    }
    const onRefresh = () => void refresh()
    window.addEventListener('togetherly:direct-message', onMessage)
    window.addEventListener('togetherly:direct-messages-refresh', onRefresh)
    void refresh()
    return () => {
      cancelled = true
      window.removeEventListener('togetherly:direct-message', onMessage)
      window.removeEventListener('togetherly:direct-messages-refresh', onRefresh)
    }
  }, [accountId])
  useEffect(() => {
    if (!accountId || isGuestAccount) return
    let cancelled = false
    let timer = 0
    const refresh = async () => {
      try {
        const summaries = await getGroupMessageSummaries()
        if (cancelled) return
        setGroupMessageState({ accountId, count: summaries.reduce((total, group) => total + group.unreadCount, 0), error: null })
      } catch (error) {
        if (!cancelled) setGroupMessageState((current) => ({
          accountId,
          count: current?.accountId === accountId ? current.count : 0,
          error: error instanceof Error ? error.message : 'Mesaj grupları alınamadı.',
        }))
      } finally {
        if (!cancelled) timer = window.setTimeout(() => void refresh(), 10000)
      }
    }
    const onGroupUpdate = () => { void refresh() }
    window.addEventListener('togetherly:group-message', onGroupUpdate)
    window.addEventListener('togetherly:group-membership-changed', onGroupUpdate)
    void refresh()
    return () => {
      cancelled = true
      window.clearTimeout(timer)
      window.removeEventListener('togetherly:group-message', onGroupUpdate)
      window.removeEventListener('togetherly:group-membership-changed', onGroupUpdate)
    }
  }, [accountId, isGuestAccount])
  useEffect(() => {
    if (!accountId || activeTab !== 'messages' || !goldEnabled || !friendIds) return
    let active = true
    const revisions = new Map<string, number>()
    const ids = friendIds.split(',')
    const refresh = (friendId: string) => {
      const request = (revisions.get(friendId) ?? 0) + 1
      revisions.set(friendId, request)
      void getMessageAccess(friendId).then((access) => {
        if (!active || revisions.get(friendId) !== request) return
        setMessageAccessClock(Date.now())
        setMessageAccesses((current) => ({
          accountId,
          entries: {
            ...(current?.accountId === accountId ? current.entries : {}),
            [friendId]: { access, error: null },
          },
        }))
      }).catch((error: unknown) => {
        if (!active || revisions.get(friendId) !== request) return
        setMessageAccesses((current) => ({
          accountId,
          entries: {
            ...(current?.accountId === accountId ? current.entries : {}),
            [friendId]: { access: null, error: error instanceof Error ? error.message : 'Sohbet süresi alınamadı.' },
          },
        }))
      })
    }
    const refreshAll = () => ids.forEach(refresh)
    const onMessage = (event: Event) => {
      const message = (event as CustomEvent<DirectMessage>).detail
      if (!message) return
      const friendId = message.fromAccountId === accountId ? message.toAccountId
        : message.toAccountId === accountId ? message.fromAccountId : null
      if (friendId && ids.includes(friendId)) refresh(friendId)
    }
    refreshAll()
    const clockTimer = window.setInterval(() => setMessageAccessClock(Date.now()), 1000)
    window.addEventListener('togetherly:direct-message', onMessage)
    window.addEventListener('togetherly:direct-messages-refresh', refreshAll)
    window.addEventListener('togetherly:social-features-changed', refreshAll)
    window.addEventListener('togetherly:message-access-refresh', refreshAll)
    window.addEventListener('focus', refreshAll)
    return () => {
      active = false
      window.clearInterval(clockTimer)
      window.removeEventListener('togetherly:direct-message', onMessage)
      window.removeEventListener('togetherly:direct-messages-refresh', refreshAll)
      window.removeEventListener('togetherly:social-features-changed', refreshAll)
      window.removeEventListener('togetherly:message-access-refresh', refreshAll)
      window.removeEventListener('focus', refreshAll)
    }
  }, [accountId, activeTab, friendIds, goldEnabled])
  useEffect(() => {
    let cancelled = false
    if (!accountId || isGuestAccount || !goldEnabled) return
    getWallet()
      .then((overview) => {
        if (cancelled) return
        setWalletOverview(overview)
        setWalletAccountId(accountId)
        setAccount((current) => current?.id === accountId ? { ...current, goldBalance: overview.balance } : current)
      })
      .catch((e: unknown) => {
        if (!cancelled) setWalletError(e instanceof Error ? e.message : 'Altın bakiyesi alınamadı.')
      })
    return () => { cancelled = true }
  }, [accountId, isGuestAccount, goldEnabled])
  useEffect(() => {
    if (!goldEnabled || !accountId) return
    let cancelled = false
    getCurrentAccount().then((updated) => {
      if (!cancelled) setAccount((current) => current?.id === accountId ? updated : current)
    }).catch((e: unknown) => {
      if (!cancelled) setSocialError(e instanceof Error ? e.message : 'Profil güncellenemedi.')
    })
    return () => { cancelled = true }
  }, [goldEnabled, accountId])
  useEffect(() => {
    const handleBalance = (event: Event) => {
      const balance = (event as CustomEvent<unknown>).detail
      if (typeof balance !== 'number') return
      setAccount((current) => current ? { ...current, goldBalance: balance } : current)
      setWalletOverview((current) => current ? { ...current, balance } : current)
    }
    window.addEventListener('togetherly:wallet-balance-changed', handleBalance)
    return () => {
      window.removeEventListener('togetherly:wallet-balance-changed', handleBalance)
    }
  }, [])

  useEffect(() => {
    if (!focusGoldWallet || activeTab !== 'profile') return
    const frame = window.requestAnimationFrame(() => {
      document.getElementById('account-wallet-panel')?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      setFocusGoldWallet(false)
    })
    return () => window.cancelAnimationFrame(frame)
  }, [activeTab, focusGoldWallet])

  useEffect(() => {
    let cancelled = false
    if (initialCode) {
      getRoom(initialCode)
        .then((room) => {
          if (cancelled) return
          setInvited(room)
          setError(null)
        })
        .catch((e: Error) => !cancelled && setError(e.message))
    }
    return () => { cancelled = true }
  }, [initialCode, account?.id])

  useEffect(() => {
    let cancelled = false
    let timer = 0
    if (!hasMemberSession) {
      setPublicRooms([])
      return
    }
    const refresh = () => {
      getPublicRooms()
        .then((rooms) => { if (!cancelled) setPublicRooms(rooms) })
        .catch((e: Error) => !cancelled && setError(e.message))
        .finally(() => {
          if (!cancelled) timer = window.setTimeout(refresh, 10000)
        })
    }
    void refresh()
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [hasMemberSession])

  useEffect(() => {
    let cancelled = false
    let timer = 0
    if (!adminRoomAccountId) return
    const refresh = () => {
      getAdminControlRoom()
        .then((room) => { if (!cancelled) setAdminControlRoom(room) })
        .catch((reason: unknown) => {
          if (!cancelled) setError(reason instanceof Error ? reason.message : 'Yönetim odası alınamadı.')
        })
        .finally(() => { if (!cancelled) timer = window.setTimeout(refresh, 10000) })
    }
    void refresh()
    return () => { cancelled = true; window.clearTimeout(timer) }
  }, [adminRoomAccountId])

  useEffect(() => {
    let cancelled = false
    let timer = 0
    if (!hasMemberSession) {
      setGroupRooms([])
      return
    }
    const refresh = () => {
      getGroupRooms()
        .then((rooms) => { if (!cancelled) setGroupRooms(rooms) })
        .catch((error: unknown) => { if (!cancelled) setError(error instanceof Error ? error.message : 'Odalar alınamadı.') })
        .finally(() => { if (!cancelled) timer = window.setTimeout(refresh, 10000) })
    }
    void refresh()
    return () => { cancelled = true; window.clearTimeout(timer) }
  }, [hasMemberSession])

  useEffect(() => {
    if (!vsTabEnabled) setRoomSection((section) => section === 'vs' ? 'public' : section)
  }, [vsTabEnabled])

  useEffect(() => {
    if (!hasMemberSession) {
      setVsMatches([])
      setVsMatchesLoading(false)
      return
    }
    if (!vsTabEnabled) return
    let cancelled = false
    let timer = 0
    const refresh = async () => {
      try {
        const matches = await getActivePairGameMatches()
        if (!cancelled) {
          setVsMatches(matches.map(toPairGameMatchListItem))
          setVsMatchesError(null)
        }
      } catch (error) {
        if (!cancelled) setVsMatchesError(error instanceof Error ? error.message : 'VS maçları alınamadı.')
      } finally {
        if (!cancelled) {
          setVsMatchesLoading(false)
          timer = window.setTimeout(() => void refresh(), 10000)
        }
      }
    }
    void refresh()
    return () => { cancelled = true; window.clearTimeout(timer) }
  }, [hasMemberSession, vsMatchesRefresh, vsTabEnabled])

  useEffect(() => {
    let cancelled = false
    let timer = 0
    if (!hasMemberSession) {
      setVisiblePairRooms([])
      return
    }
    const refresh = () => {
      getVisiblePairRooms()
        .then((rooms) => { if (!cancelled) setVisiblePairRooms(rooms) })
        .catch((error: unknown) => { if (!cancelled) setError(error instanceof Error ? error.message : 'İkili odalar alınamadı.') })
        .finally(() => { if (!cancelled) timer = window.setTimeout(refresh, 10000) })
    }
    void refresh()
    return () => { cancelled = true; window.clearTimeout(timer) }
  }, [hasMemberSession])

  useEffect(() => {
    if (!hasMemberSession || !accountId) {
      setOwnedRooms([])
      return
    }
    let cancelled = false
    let timer = 0
    const refresh = async () => {
      try {
        const rooms = await getMyRooms()
        if (!cancelled) setOwnedRooms(rooms)
      } catch (e) {
        if (!cancelled) setAuthError(e instanceof Error ? e.message : 'Odalar alınamadı.')
      } finally {
        if (!cancelled) timer = window.setTimeout(() => void refresh(), 10000)
      }
    }
    void refresh()
    return () => { cancelled = true; window.clearTimeout(timer) }
  }, [accountId, hasMemberSession])

  useEffect(() => {
    const handleNotificationsUpdated = (event: Event) => {
      const update = (event as CustomEvent<{
        friends: Friend[]
        incomingRequests: FriendRequest[]
        outgoingRequests: FriendRequest[]
      }>).detail
      if (!update) return
      setFriends(update.friends)
      setIncomingRequests(update.incomingRequests)
      setOutgoingRequests(update.outgoingRequests)
    }
    window.addEventListener('togetherly:notifications-updated', handleNotificationsUpdated)
    return () => window.removeEventListener('togetherly:notifications-updated', handleNotificationsUpdated)
  }, [])

  const refreshSocial = useCallback(async () => {
    const friendOverview = await getFriends()
    setFriends(friendOverview.friends)
    setIncomingRequests(friendOverview.incomingRequests)
    setOutgoingRequests(friendOverview.outgoingRequests)
  }, [])

  const run = async (action: () => Promise<void>) => {
    setError(null)
    if (roomEntryBlocked) return setError('Arama devam ederken odalara katılamazsın.')
    if (!account || account.isGuest) return setError('Bu işlem için üye ol veya giriş yap.')
    setBusy(true)
    try {
      await action()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  const openAuthDialog = (mode: 'login' | 'register' = 'login') => {
    pendingRoomRef.current = null
    setPendingRoom(null)
    setAccountMode(mode)
    setPassword('')
    setRecoveryCode('')
    setAuthError(null)
    setAuthMessage(null)
    setAuthDialogOpen(true)
  }

  const openGoldWallet = () => {
    setActiveTab('profile')
    setProfileSubtab('wallet')
    setFocusGoldWallet(true)
    if (!account || account.isGuest) return
    const activeAccountId = account.id
    void getWallet()
      .then((overview) => {
        setWalletOverview(overview)
        setWalletAccountId(activeAccountId)
        setAccount((current) => current?.id === activeAccountId
          ? { ...current, goldBalance: overview.balance }
          : current)
      })
      .catch((error: unknown) => setWalletError(error instanceof Error ? error.message : 'Cüzdan yenilenemedi.'))
  }

  const requestRoomJoin = (room: RoomInfo) => {
    if (roomEntryBlocked) { setError('Arama devam ederken odalara katılamazsın.'); return }
    if (!account || account.isGuest) {
      pendingRoomRef.current = room
      setPendingRoom(room)
      setAccountMode('login')
      setPassword('')
      setRecoveryCode('')
      setAuthError(null)
      setAuthMessage(null)
      setAuthDialogOpen(true)
      return
    }

    setBusy(true)
    setError(null)
    void getRoom(room.joinCode)
      .then((publicRoom) => onEnter(publicRoom.joinCode, account.displayName, undefined, undefined,
        undefined, publicRoom.isAdminControlRoom))
      .catch((e: unknown) => setError(e instanceof Error ? e.message : 'Odaya katılınamadı.'))
      .finally(() => setBusy(false))
  }

  const runRoomCreation = (action: () => Promise<void>) => {
    if (creationRequestRef.current) return
    creationRequestRef.current = true
    void run(action).finally(() => { creationRequestRef.current = false })
  }

  const finishRoomCreation = async (draft: RoomCreationDraft, roomCardDay?: string, pending?: PendingRoomCreation | null) => {
    if (account?.id !== draft.accountId) throw new Error('Oda oluşturmak için tekrar giriş yap.')
    const operation = await reserveRoomCreation(draft.storageKey, draft.key, draft.price, roomCardDay, pending)
    let room
    try {
      room = await createRoom(draft.hostName, draft.cleanName, {
        ...draft.options, expectedPrice: draft.price, operationId: operation?.id, roomCardDay,
      })
    } catch (error) {
      if (operation && error instanceof ApiError && [400, 403, 409].includes(error.status))
        await clearRoomCreation(draft.storageKey, operation.id)
      throw error
    }
    if (operation) await clearRoomCreation(draft.storageKey, operation.id)
    void refreshRoomRights()
    if (goldEnabled)
      void getWallet().then(({ balance }) => window.dispatchEvent(new CustomEvent('togetherly:wallet-balance-changed', { detail: balance })))
        .catch((e: unknown) => setSocialError(e instanceof Error ? e.message : 'Bakiye güncellenemedi.'))
    await onEnter(room.joinCode, draft.hostName, undefined, draft.confirmedFrom)
  }

  const create = (e?: FormEvent) => {
    e?.preventDefault()
    runRoomCreation(async () => {
      if (!socialFeatures) throw new Error('Oda oluşturma ayarları yüklenemedi.')
      if (!socialFeatures[createType === 'open' ? 'public-room-creation' : 'pair-room-creation'])
        throw new Error('Bu oda türünü oluşturma yönetici tarafından kapatıldı.')
      const access = moderationAccess ?? await getModerationAccess()
      if (createType === 'oneToOne' && !selectedFriendId) throw new Error('Özel oda için arkadaşlarından birini seç.')
      if (createType === 'oneToOne' && !access.isAdmin && !pairDurations) throw new Error('İkili oda süreleri alınamadı.')
      if (createType === 'open' && (!Number.isInteger(publicSeatCount) || publicSeatCount < 1 || publicSeatCount > 20))
        throw new Error('Koltuk sayısı 1 ile 20 arasında olmalı.')
      const confirmedFrom = onConfirmRoomCreation()
      if (confirmedFrom === false) return
      const options = createType === 'open'
        ? { isPublic: true, publicSeatCount, publicSeatsRequired: true }
        : { isOneToOne: true, invitedFriendAccountId: selectedFriendId, roomIcon,
          pairDurationOption, pairDurationHours: pairDurations?.[pairDurationOption].hours ?? 12 }
      if (!account) throw new Error('Oda oluşturmak için giriş yap.')
      const hostName = account.displayName
      const cleanName = roomName.trim() || undefined
      const key = JSON.stringify({ hostName, cleanName, options })
      const storageKey = `togetherly:room-creation:${account?.id ?? 'anonymous'}`
      const saved = localStorage.getItem(storageKey)
      const pending: PendingRoomCreation | null = saved ? JSON.parse(saved) : null
      if (pending && pending.key !== key)
        throw new Error('Önce sonucu belirsiz önceki oda oluşturma işlemini aynı bilgilerle tekrar dene.')
      if (!pending && createType === 'open' && (await getMyRooms()).some((room) => room.isPublic && room.isOwner))
        throw new Error('Aynı anda yalnızca bir herkese açık oda oluşturabilirsin.')
      const tariffs = await getOperationTariffs()
      const price = pending?.price ?? (access.isAdmin ? 0 :
        createType === 'oneToOne' ? (goldEnabled ? pairDurations![pairDurationOption].price : 0) : tariffs.roomCreation)
      const draft: RoomCreationDraft = { accountId: account.id, hostName, cleanName, options, confirmedFrom, key, storageKey, price }
      if (pending) {
        await finishRoomCreation(draft, pending.roomCardDay, pending)
        return
      }
      if (createType === 'open' && !access.isAdmin) {
        const [rights, wallet] = await Promise.all([getRoomRights(), goldEnabled && price > 0 ? getWallet() : Promise.resolve(null)])
        if (rights.cards.length) {
          setRoomCardChoice({ ...draft, cards: rights.cards, goldBalance: wallet?.balance ?? null, freeCreation: false })
          return
        }
        if (price === 0) throw new Error('Herkese açık oda oluşturmak için oda kartın olmalı.')
      }
      if (price > 0 && !window.confirm(`Oda oluşturmak ${price} altın. Devam edilsin mi?`)) return
      await finishRoomCreation(draft)
    })
  }

  const joinInvitedRoom = () => {
    if (!invited) return
    requestRoomJoin(invited)
  }

  const updateUsername = (e: FormEvent) => {
    e.preventDefault()
    setSocialError(null)
    setSocialMessage(null)
    const normalized = normalizeUsername(newUsername)
    if (!isValidUsername(normalized) || containsDisallowedUsernameText(normalized)) {
      setSocialError(USERNAME_VALIDATION_MESSAGE)
      return
    }
    setSocialBusy('username')
    void changeUsername(normalized)
      .then((updated) => {
        setAccount(updated)
        localStorage.setItem(NAME_KEY, updated.displayName)
        setNewUsername(updated.displayName)
        setEditingUsername(false)
        setSocialMessage('Kullanıcı adın güncellendi ve admin onayı bekleniyor.')
      })
      .catch((e: unknown) => setSocialError(e instanceof Error ? e.message : 'Kullanıcı adı değiştirilemedi.'))
      .finally(() => setSocialBusy(null))
  }

  const toggleAdminInvisibleMode = async () => {
    if (!moderationAccess?.isAdmin || socialBusy !== null) return
    const invisible = moderationAccess.isInvisible !== true
    setSocialBusy('invisible-mode')
    setSocialError(null)
    try {
      const result = await setAdminInvisibleMode(invisible)
      setModerationAccess((current) => current ? { ...current, isInvisible: result.isInvisible } : current)
      setSocialMessage(result.isInvisible
        ? 'Görünmez mod açıldı; dinleyiciler listesinde görünmezsin.'
        : 'Görünmez mod kapatıldı; odalarda görünürsün.')
    } catch (e) {
      setSocialError(e instanceof Error ? e.message : 'Görünmezlik ayarı değiştirilemedi.')
    } finally {
      setSocialBusy(null)
    }
  }

  const selectAvatar = async (avatarId: string) => {
    if (!account || avatarBusy || account.avatarId === avatarId) return
    setAvatarBusy(true)
    setAvatarError(null)
    try {
      const option = Object.values(avatarGroups).flat().find((item) => item.id === avatarId)
      if (!option) throw new Error('Bu avatar artık seçilemiyor.')
      if (!moderationAccess?.isAdmin && goldEnabled && option.price > 0 && !(avatarId in (ownedAvatars ?? {}))) {
        if (account.isGuest) throw new Error('Avatar satın almak için üye olmalısın.')
        if (!window.confirm(`Emin misin? ${option.name} avatarı için ${option.price} altın harcanacak. Satın almak istiyor musun?`)) return
        const result = await purchaseAvatar(avatarId, option.price)
        setOwnedAvatars(result.owned ?? {})
        setAccount((current) => current?.id === account.id ? { ...current, goldBalance: result.balance } : current)
        setWalletOverview((current) => current ? { ...current, balance: result.balance } : current)
        window.dispatchEvent(new CustomEvent('togetherly:wallet-balance-changed', { detail: result.balance }))
      }
      const updated = await changeAvatar(avatarId)
      setAccount(updated)
      setAvatarPreviewId(null)
      setAvatarDialogOpen(false)
      window.dispatchEvent(new CustomEvent('togetherly:avatar-changed', {
        detail: { avatarId: updated.avatarId },
      }))
      const ownership = await getOwnedAvatars()
      setOwnedAvatars(ownership.owned ?? {})
    } catch (e) {
      setAvatarError(e instanceof Error ? e.message : 'Avatar kaydedilemedi.')
      window.dispatchEvent(new Event('togetherly:avatar-settings-refresh'))
    } finally {
      setAvatarBusy(false)
    }
  }

  const renderAvatarChoice = (option: { id: string; name: string; shape?: string; price: number; themeId: string | null }, selectedAvatarId: string | null | undefined) => {
    const selected = avatarIdForDisplay(selectedAvatarId, account?.displayName ?? '') === option.id
    const paid = !moderationAccess?.isAdmin && goldEnabled && option.price > 0 &&
      !(option.id in (ownedAvatars ?? {}))
    const packageTheme = roomThemes?.themes.find((theme) => theme.id === option.themeId)
    return (
      <button
        key={option.id}
        type="button"
        aria-pressed={selected}
        aria-label={`${option.name} avatarını önizle${packageTheme ? `, ${packageTheme.name} oda arka planı dahil` : ''}${paid ? `, ${option.price} altın` : ''}`}
        className={`avatar-choice${selected ? ' selected' : ''}${option.shape === 'featured' ? ' featured-avatar-choice' : ''}`}
        disabled={avatarBusy || !!avatarSettingsError || !ownedAvatars ||
          (!moderationAccess?.isAdmin && option.price > 0 && !socialFeatures)}
        onClick={() => setAvatarPreviewId(option.id)}
      >
        <Avatar avatarId={option.id} name={option.name} />
        <span>{option.name}</span>
        {packageTheme && <><span className="avatar-package-preview" style={roomThemeStyle(packageTheme.id, roomThemes)} /><small>Paket · {packageTheme.name}</small></>}
        {paid && <strong>{option.price} altın</strong>}
      </button>
    )
  }

  const saveAbout = (event: FormEvent) => {
    event.preventDefault()
    if (!account || aboutBusy) return
    setAboutError(null)
    setAboutBusy(true)
    void changeAbout(aboutDraft.trim())
      .then((updated) => {
        setAccount(updated)
        setAboutDraft(updated.about ?? '')
        setEditingAbout(false)
      })
      .catch((e: unknown) => setAboutError(e instanceof Error ? e.message : 'Hakkında bilgisi kaydedilemedi.'))
      .finally(() => setAboutBusy(false))
  }

  const purchaseGold = (e: FormEvent) => {
    e.preventDefault()
    if (nativeStoreBuild || !selectedGoldPackage) return
    setWalletError(null)
    setCheckoutBusy(true)
    void startGoldCheckout({ packageId: selectedGoldPackage.id, ...buyer })
      .then(({ paymentUrl }) => { window.location.assign(paymentUrl) })
      .catch((e: unknown) => setWalletError(e instanceof Error ? e.message : 'Ödeme başlatılamadı.'))
      .finally(() => setCheckoutBusy(false))
  }

  const copyReferralCode = async () => {
    const code = walletOverview?.referralCode || account?.friendCode
    if (!code) {
      setReferralCopyStatus('Referans kodun yüklenemedi.')
      return
    }
    try {
      await navigator.clipboard.writeText(code)
      setReferralCopyStatus('Referans kodu kopyalandı.')
    } catch (error) {
      console.error('Referans kodu panoya kopyalanamadı.', error)
      setReferralCopyStatus('Kopyalanamadı; kodu seçip kendin kopyalayabilirsin.')
    }
  }

  const finishAuthSession = useCallback(async (result: AuthResponse) => {
    localStorage.setItem(AUTH_TOKEN_KEY, result.token)
    window.dispatchEvent(new Event('togetherly:session-changed'))
    localStorage.setItem(NAME_KEY, result.account.displayName)
    setAccount(result.account)
    setAboutDraft(result.account.about ?? '')
    setNewUsername(result.account.usernameUnique ? '' : result.account.displayName)
    setGoogleCredential('')
    setPassword('')
    setConfirmPassword('')
    const targetRoom = pendingRoomRef.current
    if (targetRoom) {
      try {
        const room = await getRoom(targetRoom.joinCode)
        pendingRoomRef.current = null
        setPendingRoom(null)
        setAuthDialogOpen(false)
        await onEnter(room.joinCode, result.account.displayName)
        return
      } catch (e) {
        pendingRoomRef.current = null
        setError(e instanceof Error ? e.message : 'Odaya katılınamadı.')
        setPendingRoom(null)
        setAuthDialogOpen(false)
      }
    }
    setAuthDialogOpen(false)
    if (!authDialogOpen) setActiveTab('rooms')
    try {
      setOwnedRooms(await getMyRooms())
      await refreshSocial()
    } catch (e) {
      setSocialError(e instanceof Error ? e.message : 'Hesap bilgileri alınamadı.')
    }
  }, [authDialogOpen, onEnter, refreshSocial])

  useEffect(() => {
    let cancelled = false
    void getGoogleAuthConfig()
      .then(({ clientId }) => {
        if (!cancelled) setGoogleClientId(clientId)
      })
      .catch(() => {
        if (!cancelled) setGoogleClientId('')
      })
    return () => { cancelled = true }
  }, [])

  const handleGoogleCredential = useCallback((credential: string) => {
    setGoogleCredential(credential)
    setAuthError(null)
    setAuthMessage(null)
    setAuthBusy(true)
    void loginAccountWithGoogle(credential)
      .then(finishAuthSession)
      .catch((error: unknown) => {
        if (error instanceof ApiError && error.status === 404) {
          setAccountMode('register')
          setAuthMessage('Bu Google hesabıyla henüz üye değilsin. Kullanıcı adını belirleyip üyeliği tamamlayabilirsin.')
          return
        }
        setGoogleCredential('')
        setAuthError(error instanceof Error ? error.message : 'Google ile giriş yapılamadı.')
      })
      .finally(() => setAuthBusy(false))
  }, [finishAuthSession])

  const authenticate = (e: FormEvent) => {
    e.preventDefault()
    setAuthError(null)
    setAuthMessage(null)
    if (accountMode === 'register' && (!isValidUsername(normalizeUsername(accountName)) || containsDisallowedUsernameText(normalizeUsername(accountName)))) {
      setAuthError(USERNAME_VALIDATION_MESSAGE)
      return
    }
    if (accountMode === 'register' && !isAdultConfirmed) {
      setAuthError('Üye olmak için 18 yaşında veya daha büyük olduğunu onaylamalısın.')
      return
    }
    if (accountMode === 'register' && !googleCredential && password !== confirmPassword) {
      setAuthError('Şifre tekrarı eşleşmiyor.')
      return
    }
    setAuthBusy(true)
    if (accountMode === 'recover') {
      void recoverAccount(recoveryCode.trim(), password)
        .then(({ email: accountEmail, displayName }) => {
          setEmail(accountEmail || displayName)
          setRecoveryCode('')
          setPassword('')
          setConfirmPassword('')
          setAccountMode('login')
          setAuthMessage('Şifren güncellendi. Yeni şifrenle giriş yapabilirsin.')
        })
        .catch((e: unknown) => setAuthError(e instanceof Error ? e.message : 'Hesap kurtarılamadı.'))
        .finally(() => setAuthBusy(false))
      return
    }
    const action = accountMode === 'register'
      ? googleCredential
        ? registerAccountWithGoogle(googleCredential, normalizeUsername(accountName), isAdultConfirmed, referralCode.trim())
        : registerAccount(password, normalizeUsername(accountName), confirmPassword, isAdultConfirmed, referralCode.trim())
      : loginAccount(email, password)
    void action
      .then(finishAuthSession)
      .catch((e: unknown) => setAuthError(e instanceof Error ? e.message : 'Hesap işlemi başarısız oldu.'))
      .finally(() => setAuthBusy(false))
  }

  const closeAuthDialog = () => {
    pendingRoomRef.current = null
    setAuthDialogOpen(false)
    setPendingRoom(null)
    setGoogleCredential('')
    setAuthError(null)
    setAuthMessage(null)
  }

  useEffect(() => {
    if (!authDialogOpen) return
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        pendingRoomRef.current = null
        setAuthDialogOpen(false)
        setPendingRoom(null)
        setAuthError(null)
        setAuthMessage(null)
      }
    }
    window.addEventListener('keydown', closeOnEscape)
    return () => window.removeEventListener('keydown', closeOnEscape)
  }, [authDialogOpen])

  const signOut = () => {
    setAuthError(null)
    void logoutAccount()
      .catch((e: unknown) => setAuthError(e instanceof Error ? e.message : 'Çıkış yapılamadı.'))
      .finally(() => {
        localStorage.removeItem(AUTH_TOKEN_KEY)
        window.dispatchEvent(new Event('togetherly:session-changed'))
        setAccount(null)
        setAccountMode('login')
        setAboutDraft('')
        setEditingUsername(false)
        setEditingAbout(false)
        setModerationAccess(null)
        setOwnedRooms([])
        setFriends([])
        setIncomingRequests([])
        setOutgoingRequests([])
      })
  }

  const acceptRequest = async (request: FriendRequest) => {
    setSocialBusy(request.accountId)
    setSocialError(null)
    try {
      await acceptFriendRequest(request.accountId)
      await refreshSocial()
    } catch (e) {
      setSocialError(e instanceof Error ? e.message : 'İstek kabul edilemedi.')
    } finally {
      setSocialBusy(null)
    }
  }

  const rejectRequest = async (request: FriendRequest) => {
    setSocialBusy(request.accountId)
    setSocialError(null)
    try {
      await rejectFriendRequest(request.accountId)
      await refreshSocial()
    } catch (e) {
      setSocialError(e instanceof Error ? e.message : 'İstek reddedilemedi.')
    } finally {
      setSocialBusy(null)
    }
  }

  const blockRequest = async (request: FriendRequest) => {
    if (!window.confirm(`${request.displayName} engellensin mi? Bu kişi sana arkadaşlık isteği gönderemez.`)) return
    setSocialBusy(request.accountId)
    setSocialError(null)
    try {
      await blockFriendRequester(request.accountId)
      await refreshSocial()
    } catch (e) {
      setSocialError(e instanceof Error ? e.message : 'Kişi engellenemedi.')
    } finally {
      setSocialBusy(null)
    }
  }

  const unblockRequest = async (blocked: FriendRequestBlock) => {
    setBlockedBusy(blocked.accountId)
    setBlockedError(null)
    try {
      await unblockFriendRequester(blocked.accountId)
      setBlockedAccounts((current) => current?.filter((item) => item.accountId !== blocked.accountId) ?? null)
    } catch (e) {
      setBlockedError(e instanceof Error ? e.message : 'Engel kaldırılamadı.')
    } finally {
      setBlockedBusy(null)
    }
  }

  const unfriend = async (friend: Friend) => {
    if (!window.confirm(`${friend.displayName} arkadaş listesinden çıkarılsın mı? Aranızdaki 1'e 1 özel odalar silinir.`)) return
    setSocialBusy(friend.id)
    setSocialError(null)
    try {
      await removeFriend(friend.id)
      await refreshSocial()
    } catch (e) {
      setSocialError(e instanceof Error ? e.message : 'Arkadaş kaldırılamadı.')
    } finally {
      setSocialBusy(null)
    }
  }

  const poke = async (friend: Friend) => {
    setSocialBusy(friend.id)
    setSocialError(null)
    setSocialMessage(null)
    try {
      await sendFriendPoke(friend.id)
      setFriends((current) => current.map((item) => item.id === friend.id ? { ...item, canPoke: false } : item))
      setSocialMessage(`${friend.displayName} dürtüldü.`)
    } catch (e) {
      if (!(e instanceof SocialActionCancelled)) setSocialError(e instanceof Error ? e.message : 'Dürtme gönderilemedi.')
    } finally {
      setSocialBusy(null)
    }
  }

  const removeRoom = async (room: RoomSummary, beforeRemove?: () => Promise<void>) => {
    if (!window.confirm(`“${room.name}” odası ve oda sırası silinsin mi?`)) return
    setRoomAction(room.id)
    setAuthError(null)
    try {
      await deleteMyRoom(room.id)
      if (beforeRemove) await beforeRemove()
      setOwnedRooms((rooms) => rooms.filter((item) => item.id !== room.id))
    } catch (e) {
      setAuthError(e instanceof Error ? e.message : 'Oda silinemedi.')
    } finally {
      setRoomAction(null)
    }
  }

  const unlockRoom = async (room: RoomSummary) => {
    setRoomAction(room.id)
    setAuthError(null)
    try {
      await unlockMyRoom(room.id)
      setOwnedRooms((rooms) => rooms.map((item) => item.id === room.id ? { ...item, isLocked: false } : item))
      setGroupRooms((rooms) => rooms.map((item) => item.id === room.id ? { ...item, isLocked: false } : item))
    } catch (error) {
      setAuthError(error instanceof Error ? error.message : 'Oda kilidi açılamadı.')
    } finally {
      setRoomAction(null)
    }
  }

  const authForm = (
    <>
      {googleClientId && (
        <div className="google-auth">
          <GoogleAuthButton
            clientId={googleClientId}
            text="continue_with"
            onCredential={handleGoogleCredential}
          />
          <div className="google-auth-divider"><span>veya</span></div>
        </div>
      )}
      <form className="account-form" onSubmit={authenticate}>
        {accountMode === 'register' && (
          <label>
            Kullanıcı adın (benzersiz)
            <input value={accountName} maxLength={15} minLength={2} pattern={USERNAME_PATTERN}
              title={USERNAME_VALIDATION_MESSAGE} required onChange={(e) => setAccountName(normalizeUsername(e.target.value))} placeholder="ör. Ayşe123" />
          </label>
        )}
        {accountMode === 'register' && (
          <label>
            Referans kodu (isteğe bağlı)
            <input value={referralCode} maxLength={8} autoCapitalize="characters" autoComplete="off"
              onChange={(event) => setReferralCode(event.target.value.toUpperCase())} placeholder="8 karakterli kod" />
          </label>
        )}
        {accountMode === 'login' && (
          <label>
            Kullanıcı adı veya e-posta
            <input autoFocus={authDialogOpen} autoComplete="username" value={email} required
              onChange={(e) => setEmail(e.target.value)} placeholder="Kullanıcı adın veya e-posta" />
          </label>
        )}
        {accountMode === 'recover' && (
          <label>Kurtarma kodu
            <input autoFocus={authDialogOpen} autoComplete="off" value={recoveryCode} required onChange={(e) => setRecoveryCode(e.target.value)} />
          </label>
        )}
        {accountMode !== 'recover' && !googleCredential && (
          <label>
            Şifre
            <input type="password" autoComplete={accountMode === 'login' ? 'current-password' : 'new-password'} value={password} minLength={accountMode === 'login' ? undefined : 10} maxLength={128} required onChange={(e) => setPassword(e.target.value)} placeholder={accountMode === 'login' ? 'Şifren' : 'En az 10 karakter'} />
          </label>
        )}
        {accountMode === 'recover' && <label>Yeni şifre
          <input type="password" autoComplete="new-password" value={password} minLength={10} maxLength={128} required onChange={(e) => setPassword(e.target.value)} placeholder="En az 10 karakter" />
        </label>}
        {accountMode === 'register' && !googleCredential && <label>Şifre tekrarı
          <input type="password" autoComplete="new-password" value={confirmPassword} minLength={10} maxLength={128} required
            onChange={(e) => setConfirmPassword(e.target.value)} placeholder="Şifreni tekrar yaz" />
        </label>}
        {accountMode === 'register' && (
          <label className="account-age-confirmation">
            <input type="checkbox" checked={isAdultConfirmed} required
              onChange={(event) => setIsAdultConfirmed(event.target.checked)} />
            <span>18 yaşından büyük olduğumu onaylıyorum.</span>
          </label>
        )}
        <button className="primary-button" disabled={authBusy}>
          {authBusy ? 'Bekle…' : accountMode === 'register' ? googleCredential ? 'Google ile üye ol' : 'Ücretsiz üye ol' : accountMode === 'recover' ? 'Şifreyi yenile' : 'Giriş yap'}
        </button>
      </form>
      <div className="account-auth-links">
        <button type="button" className="link-button" onClick={() => { setAccountMode(accountMode === 'register' ? 'login' : 'register'); setGoogleCredential(''); setIsAdultConfirmed(false); setAuthError(null); setAuthMessage(null); setPassword(''); setConfirmPassword(''); setRecoveryCode(''); setReferralCode('') }}>
          {accountMode === 'register' ? 'Zaten üye misin? Giriş yap' : 'Hesabın yok mu? Üye ol'}
        </button>
        {accountMode !== 'recover' && <button type="button" className="link-button" onClick={() => { setAccountMode('recover'); setAuthError(null); setAuthMessage(null); setPassword('') }}>Kurtarma kodum var</button>}
        {accountMode === 'recover' && <button type="button" className="link-button" onClick={() => { setAccountMode('login'); setAuthError(null); setPassword(''); setRecoveryCode('') }}>Girişe dön</button>}
      </div>
      {authMessage && <p className="social-message">{authMessage}</p>}
      {authError && <TransientError message={authError}><p className="form-error">{authError}</p></TransientError>}
      {accountMode === 'login' && <MobileAppsComingSoon />}
    </>
  )

  const currentAvatarId = account ? avatarIdForDisplay(account.avatarId, account.displayName) : DEFAULT_AVATAR_ID
  const avatarGroups = groupAvatars(currentAvatarId, ownedAvatars ?? {}, removedAvatars ?? {}, customAvatars,
    moderationAccess?.isAdmin === true, moderationAccess?.isPrimaryAdmin === true, avatarOptions)
  const avatarTabs = avatarGroupTabs(avatarCatalogGroups, Object.values(avatarGroups).flat(), moderationAccess?.isAdmin === true)
  const selectedAvatarTab = avatarTabs.find((group) => group.id === avatarGroup) ?? avatarTabs[0]
  const avatarPreview = avatarPreviewId
    ? Object.values(avatarGroups).flat().find((option) => option.id === avatarPreviewId)
    : undefined
  const avatarPreviewSelected = avatarPreview?.id === currentAvatarId
  const avatarPreviewPaid = Boolean(!moderationAccess?.isAdmin && avatarPreview && goldEnabled && avatarPreview.price > 0 &&
    !(avatarPreview.id in (ownedAvatars ?? {})))
  const avatarPreviewTheme = avatarPreview?.themeId
    ? roomThemes?.themes.find((theme) => theme.id === avatarPreview.themeId)
    : undefined

  return (
    <main className={`lobby${visibleTab === 'profile' ? ' profile-lobby' : ''}`}>
      <header className="lobby-topbar">
        <div className="lobby-brand"><span className="brand-mark">◒</span> {appName}</div>
        <div className="lobby-topbar-actions">
          {!account && appearanceAvailable && <button type="button" className="app-display-button"
            aria-label={modernAppearance ? 'Klasik görünüme geç' : 'Yeni görünüme geç'}
            title={modernAppearance ? 'Klasik görünüme geç' : 'Yeni görünüme geç'}
            onClick={() => onChooseAppearance(!modernAppearance)}><span aria-hidden="true">◐</span></button>}
          {visibleTab === 'rooms' && <div className="notification-host" ref={displayHostRef} />}
          <div className="notification-host" ref={notificationHostRef} />
          {goldEnabled && visibleTab !== 'profile' && <div className={`lobby-gold-chip${account && !account.isGuest ? '' : ' lobby-gold-chip-guest'}`} aria-live="polite">
            <span aria-hidden="true">🪙</span>
            {accountLoading ? (
              <span>Yükleniyor…</span>
            ) : account && !account.isGuest ? (
              <>
                <strong aria-hidden={!!goldCreditEffect}>{goldCreditEffect?.shown ?? (walletAccountId === account.id ? walletOverview?.balance ?? account.goldBalance ?? 0 : account.goldBalance ?? 0)}</strong>
                {goldCreditEffect && <span key={goldCreditEffect.id} className="lobby-gold-credit-effect" role="status"
                  aria-label={`Hesaba ${goldCreditEffect.amount} altın eklendi`}>
                  +{goldCreditEffect.remaining}
                </span>}
                <span>altın</span>
              </>
            ) : (
              <span>Altın bakiyesi üyeler için</span>
            )}
            {accountLoading ? (
              <button type="button" className="secondary-button lobby-gold-action" disabled>…</button>
            ) : account && !account.isGuest ? (
              goldPurchaseEnabled ? <button type="button" className="secondary-button lobby-gold-action" onClick={openGoldWallet}>Altın al</button> : null
            ) : (
              <button type="button" className="secondary-button lobby-gold-action" onClick={() => openAuthDialog(account?.isGuest ? 'register' : 'login')}>
                {account?.isGuest ? 'Üye ol' : 'Giriş / Üye ol'}
              </button>
            )}
          </div>}
        </div>
      </header>
      {appearanceError && <p className="form-error" role="alert">{appearanceError}</p>}
      {accountId && !isGuestAccount && gameStatusError && <p className="form-error" role="alert">{gameStatusError}</p>}
      {hasMemberSession && <nav className="lobby-tabs" role="tablist" aria-label="Ana gezinme">
        <button
          id="tasks-tab"
          data-audit-action="nav-tasks"
          className={`lobby-tab${visibleTab === 'tasks' ? ' active' : ''}`}
          role="tab"
          aria-selected={visibleTab === 'tasks'}
          aria-controls="tasks-panel"
          aria-label={`Günlük görevler${visibleTaskStatus?.isNew ? ', yeni görevler' : ''}`}
          title="Günlük görevler"
          onClick={() => {
            const opening = visibleTab !== 'tasks'
            if (opening) window.dispatchEvent(new Event('togetherly:daily-tasks-opened'))
            setActiveTab(opening ? 'tasks' : 'rooms')
          }}
        >
          <ActionIcon name="tasks" />
          <span className="lobby-tab-label">Görevler</span>
          {visibleTaskStatus?.isNew && <span className="lobby-task-new" aria-hidden="true">Yeni</span>}
        </button>
        <button
          id="games-tab"
          data-audit-action="nav-games"
          className={`lobby-tab${visibleTab === 'games' ? ' active' : ''}`}
          role="tab"
          aria-selected={visibleTab === 'games'}
          aria-controls="games-panel"
          aria-label={`Günlük oyunlar${visibleGameStatus?.isNew ? ', yeni oyunlar' : ''}`}
          title="Günlük oyunlar"
          onClick={() => setActiveTab('games')}
        >
          <ActionIcon name="games" />
          <span className="lobby-tab-label">Oyunlar</span>
          {visibleGameStatus?.isNew && <span className="lobby-task-new" aria-hidden="true">Yeni</span>}
        </button>
        <button
          id="rooms-tab"
          data-audit-action="nav-rooms"
          className={`lobby-tab lobby-rooms-tab${visibleTab === 'rooms' ? ' active' : ''}`}
          role="tab"
          aria-selected={visibleTab === 'rooms'}
          aria-controls="rooms-panel"
          aria-label="Odalar"
          title="Odalar"
          onClick={() => { setRoomSection('public'); setActiveTab('rooms') }}
        >
          <span className="lobby-rooms-orb"><ActionIcon name="rooms" /></span>
          <span className="lobby-tab-label">Odalar</span>
        </button>
        <button
          id="messages-tab"
          data-audit-action="nav-messages"
          className={`lobby-tab${visibleTab === 'messages' ? ' active' : ''}`}
          role="tab"
          aria-selected={visibleTab === 'messages'}
          aria-controls="messages-panel"
          aria-label={`Mesajlar${unreadMessageCount > 0 ? `, ${unreadMessageCount} farklı kişiden yeni mesaj` : ''}${unreadRoomChatCount > 0 ? `, odada ${unreadRoomChatCount} yeni mesaj` : ''}`}
          title="Mesajlar"
          onClick={() => { setMessageCategory('direct'); setActiveTab('messages') }}
        >
          <ActionIcon name="message" />
          <span className="lobby-tab-label">Mesajlar</span>
          {(unreadMessageCount > 0 || unreadRoomChatCount > 0) && (
            <span className="lobby-tab-count">{unreadRoomChatCount > 0
              ? `${unreadRoomChatCount} oda${unreadMessageCount > 0 ? ` · ${unreadMessageCount} kişi` : ''}`
              : unreadMessageCount}</span>
          )}
        </button>
        <button
          id="profile-tab"
          data-audit-action="nav-profile"
          className={`lobby-tab${visibleTab === 'profile' ? ' active' : ''}`}
          role="tab"
          aria-selected={visibleTab === 'profile'}
          aria-controls="profile-panel"
          aria-label="Profilim"
          title="Profilim"
          onClick={() => { setProfileSubtab('friends'); setActiveTab('profile') }}
        >
          <ActionIcon name="profile" />
          <span className="lobby-tab-label">Profilim</span>
        </button>
      </nav>}
      <div className={`lobby-content${visibleTab === 'rooms' && roomSection === 'private' ? ' private-rooms-content' : ''}`}>
      {visibleTab === 'rooms' ? (
      <div id="rooms-panel" role="tabpanel" aria-labelledby="rooms-tab">
      <nav className="room-section-tabs" role="tablist" aria-label="Oda türü">
        <button
          data-audit-action="nav-public-rooms"
          className={visibleRoomSection === 'public' ? 'active' : ''}
          role="tab"
          aria-selected={visibleRoomSection === 'public'}
          aria-label={`Public Odalar, ${publicRooms.length} oda`}
          onClick={() => setRoomSection('public')}
        >
          Public Odalar <span className="room-section-count" aria-hidden="true">{publicRooms.length}</span>
        </button>
        <button
          data-audit-action="nav-private-rooms"
          className={roomSection === 'private' ? 'active' : ''}
          role="tab"
          aria-selected={roomSection === 'private'}
          aria-label={`Özel Odalar, ${privateRooms.length} oda`}
          onClick={() => setRoomSection('private')}
        >
          Özel Odalar <span className="room-section-count" aria-hidden="true">{privateRooms.length}</span>
        </button>
        {vsTabEnabled && <button
          data-audit-action="nav-vs"
          type="button"
          className={roomSection === 'vs' ? 'active' : ''}
          role="tab"
          id="vs-rooms-tab"
          aria-selected={roomSection === 'vs'}
          aria-controls="vs-rooms-panel"
          aria-label="VS maçları"
          title="VS maçları"
          onClick={() => setRoomSection('vs')}
        >
          <ActionIcon name="versus" /> <span>VS</span>
          {vsMatches.length > 0 && <span className="room-section-count" aria-hidden="true">{vsMatches.length}</span>}
        </button>}
      </nav>

      {invited && (
        <section className="lobby-card room-invitation-card">
          <p className="eyebrow">DAVET EDİLDİN</p>
          <h1>{invited.name}</h1>
          <p className="lobby-sub">Odaya katılmak için davet bağlantısını kullan.</p>
          <button className="primary-button big" disabled={busy || accountLoading || Boolean(account && !account.usernameUnique)} onClick={joinInvitedRoom}>
            {busy ? 'Bekle…' : 'Odaya katıl →'}
          </button>
          <button className="link-button" onClick={() => { setInvited(null); history.replaceState(null, '', '/') }}>
            Daveti kapat
          </button>
        </section>
      )}

          <div className={`room-create-position${hasMinimizedRoom ? ' with-minimized-room' : ''}`}>
            <button
              type="button"
              className="room-create-trigger"
              aria-label="Oda oluştur"
              title="Oda oluştur"
              aria-haspopup="dialog"
              aria-controls="room-create-dialog"
              aria-expanded={showCreateForm}
              onClick={() => {
                setRoomCardChoice(null)
                setShowCreateForm(true)
                setError(null)
              }}
            >
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M12 5v14M5 12h14" /></svg>
            </button>
          </div>
            <dialog ref={createDialogRef} id="room-create-dialog" className="room-create-form"
              aria-labelledby="room-create-title" onCancel={() => setShowCreateForm(false)} onClose={() => { setShowCreateForm(false); setRoomCardChoice(null) }}>
                <header className="room-create-heading">
                  <h2 id="room-create-title">{roomCardChoice ? 'Oda kartı seç' : 'Oda oluştur'}</h2>
                  <button type="button" className="ghost-button room-create-close" aria-label="Oda oluşturmayı kapat" onClick={() => setShowCreateForm(false)}>
                    <ActionIcon name="cancel" />
                  </button>
                </header>
                {roomCardChoice ? (
                  <RoomCardSelection cards={roomCardChoice.cards} price={roomCardChoice.price} goldBalance={roomCardChoice.goldBalance} goldEnabled={goldEnabled} freeCreation={roomCardChoice.freeCreation} busy={busy}
                    onSelect={(day) => {
                      const choice = roomCardChoice
                      setRoomCardChoice(null)
                      runRoomCreation(() => finishRoomCreation(choice, day))
                    }}
                    onBack={() => { setRoomCardChoice(null); setError(null) }} />
                ) : account && !account.isGuest && account.usernameUnique ? (
                  <form onSubmit={create} className="room-create-fields room-create-fields-stacked">
                    <label>
                      Oda türü
                      <select value={createType} onChange={(event) => setCreateType(event.target.value as 'open' | 'oneToOne')}>
                        <option value="open" disabled={!socialFeatures?.['public-room-creation']}>Herkese açık oda{socialFeatures && !socialFeatures['public-room-creation'] ? ' · Kapalı' : ''}</option>
                        <option value="oneToOne" disabled={!socialFeatures?.['pair-room-creation']}>Tek arkadaşla özel oda{socialFeatures && !socialFeatures['pair-room-creation'] ? ' · Kapalı' : ''}</option>
                      </select>
                    </label>
                    {socialFeaturesError && <div><p className="form-error" role="alert">Oda oluşturma ayarları alınamadı: {socialFeaturesError}</p><button type="button" className="secondary-button" onClick={refreshSocialFeatures}>Tekrar dene</button></div>}
                    {socialFeatures && !socialFeatures[createType === 'open' ? 'public-room-creation' : 'pair-room-creation'] &&
                      <p className="account-empty">Bu oda türünü oluşturma yönetici tarafından kapatıldı.</p>}
                    {createType === 'open' && moderationAccess?.isAdmin &&
                      <p className="account-empty">Adminlerin açtığı herkese açık odalar süresizdir ve admin odadan ayrılınca kapanır.</p>}
                    {createType === 'oneToOne' && (
                      <>
                        {moderationAccess?.isAdmin ? <p className="account-empty">Admin tarafından açılan ikili odalar süresizdir.</p> : (
                          <fieldset className="room-icon-options">
                            <legend>Oda süresi</legend>
                            {pairDurationError && <p className="form-error" role="alert">{pairDurationError} <button type="button" onClick={() => void loadPairDurations()}>Tekrar dene</button></p>}
                            {pairDurations && (['short', 'long'] as const).map((option) => <label key={option}>
                              <input type="radio" name="pair-duration" checked={pairDurationOption === option}
                                onChange={() => setPairDurationOption(option)} />
                              <span>{pairDurations[option].hours} saat · {goldEnabled ? pairDurations[option].price : 0} altın</span>
                            </label>)}
                          </fieldset>
                        )}
                        <label>
                          Davet edilecek arkadaş
                          <select value={selectedFriendId} onChange={(event) => setSelectedFriendId(event.target.value)} required>
                            <option value="">Arkadaş seç</option>
                            {friends.map((friend) => <option key={friend.id} value={friend.id}>{friend.displayName}</option>)}
                          </select>
                        </label>
                        <fieldset className="room-icon-options">
                          <legend>Oda ikonu</legend>
                          {ROOM_ICONS.map((icon) => (
                            <label key={icon.id}>
                              <input type="radio" name="room-icon" value={icon.id} checked={roomIcon === icon.id}
                                onChange={() => setRoomIcon(icon.id)} />
                              <span><span aria-hidden="true">{icon.icon}</span> {icon.label}</span>
                            </label>
                          ))}
                        </fieldset>
                      </>
                    )}
                    {createType === 'open' && (
                      <label>
                        Koltuk sayısı
                        <SeatCountSelect value={publicSeatCount} onChange={setPublicSeatCount} />
                      </label>
                    )}
                    <label>
                      Oda adı <span>(isteğe bağlı)</span>
                      <input value={roomName} maxLength={60} onChange={(e) => setRoomName(e.target.value)} placeholder="ör. Cuma film gecesi" />
                    </label>
                    <AvatarPackagePreview account={account} friend={friends.find((friend) => friend.id === selectedFriendId)}
                      name={roomName} isOneToOne={createType === 'oneToOne'} roomIcon={roomIcon} seatCount={publicSeatCount}
                      themeId={account.avatarId ? avatarOptions[account.avatarId]?.themeId ?? null : null} catalog={roomThemes} />
                    {createType === 'open' ? (
                      <p className="room-create-note">
                        Herkes Özel Odalar sekmesinden katılabilir. Günlük ücretsiz haklardan sonraki ücretler yönetim tarafından belirlenir.
                      </p>
                    ) : (
                      <aside className="room-create-info" aria-label="Özel oda hakkında bilgi">
                        <strong><span aria-hidden="true">ⓘ</span> Özel oda hakkında</strong>
                        <ul>
                          <li>Yalnızca sen ve seçtiğin arkadaşın katılabilir; üçüncü kişiler ve oda bağlantısıyla katılım kabul edilmez.</li>
                          <li>Arkadaşını arkadaş listesinden çıkarırsan ikili özel odalarınız silinir.</li>
                        </ul>
                      </aside>
                    )}
                    <button className="primary-button" disabled={busy || accountLoading ||
                      !socialFeatures?.[createType === 'open' ? 'public-room-creation' : 'pair-room-creation'] ||
                      (createType === 'oneToOne' && (friends.length === 0 || !pairDurations && !moderationAccess?.isAdmin))}>
                      {busy ? 'Bekle…' : 'Oda oluştur'}
                    </button>
                  </form>
                ) : (
                  <div className="room-create-guidance">
                    <p>
                      {account?.isGuest
                        ? 'Oda oluşturmak için ücretsiz üye hesabı gerekli.'
                        : account
                          ? 'Oda oluşturmadan önce benzersiz bir kullanıcı adı seç.'
                          : 'Oda oluşturmak için ücretsiz üyelik gerekli.'}
                    </p>
                    <button className="ghost-button" onClick={() => { setActiveTab('profile'); setShowCreateForm(false) }}>
                      Profilim'e git
                    </button>
                  </div>
                )}
                {showCreateForm && error && <TransientError message={error} onDismiss={() => setError(null)}><p className="form-error" role="alert">{error}</p></TransientError>}
            </dialog>
      {visibleRoomSection === 'vs' ? (
        <section className="room-section-vs" id="vs-rooms-panel" role="tabpanel" aria-labelledby="vs-rooms-tab">
          {vsMatchesError && <div role="alert" className="form-error">
            VS maçları güncellenemedi: {vsMatchesError}
            <button type="button" onClick={() => { setVsMatchesLoading(true); setVsMatchesRefresh((refresh) => refresh + 1) }}>Yeniden dene</button>
          </div>}
          {vsMatchesLoading && vsMatches.length === 0
            ? <p className="account-empty">Aktif VS maçları yükleniyor…</p>
            : vsMatches.length > 0
              ? <PairGameMatchList matches={vsMatches} />
              : !vsMatchesError && <p className="account-empty">Şu anda aktif VS maçı yok.</p>}
        </section>
      ) : visibleRoomSection === 'public' ? (
        <>
          <section className="public-rooms-card">
            {newYearModeEnabled && (
              <header className="public-rooms-intro public-rooms-festive">
                <div className="public-rooms-intro-copy">
                  <span className="public-rooms-eyebrow">HOŞ GELDİN 2027</span>
                  <h1>Yeni yılda da birlikte</h1>
                  <p>Sohbet, müzik ve oyun için bir oda seç.</p>
                </div>
                <div className="public-rooms-tools">
                  <div className="public-rooms-live-group">
                    {publicRooms.length > 0 && <span className="public-rooms-live"><i aria-hidden="true" />{publicActiveCount} kişi aktif</span>}
                    <button type="button" className="new-year-wish-trigger" disabled={accountLoading} onClick={showNewYearWish}>
                      <span className="new-year-wish-trigger-icon" aria-hidden="true">✦</span>
                      <span><strong>{account && !account.isGuest ? 'Yeni yıl dileğin' : 'Giriş yap, dileğini gör'}</strong><small>{account && !account.isGuest ? 'Sana özel güzel bir dilek aç' : 'Dileğini görmek için hesabına giriş yap'}</small></span>
                      <span className="new-year-wish-trigger-arrow" aria-hidden="true">↗</span>
                    </button>
                  </div>
                </div>
                <span className="public-rooms-festive-art" aria-hidden="true">
                  <span>🦌</span><span>🦌</span><span>🦌</span><b>🎅</b><i>🛷</i>
                </span>
              </header>
            )}
            {newYearModeEnabled && (
              <dialog ref={newYearWishDialogRef} className="new-year-wish-dialog" aria-labelledby="new-year-wish-title"
                onClick={(event) => { if (event.target === event.currentTarget) event.currentTarget.close() }}>
                <div className="new-year-wish-card">
                  <button type="button" className="new-year-wish-close" aria-label="Dilek penceresini kapat"
                    onClick={() => newYearWishDialogRef.current?.close()}>×</button>
                  <span className="new-year-wish-kicker">MIMO'DAN SANA · 2027</span>
                  <span className="new-year-wish-icon" aria-hidden="true">{NEW_YEAR_WISHES[newYearWishIndex].icon}</span>
                  <h2 id="new-year-wish-title">Yeni yıl dileğin</h2>
                  <p className="new-year-wish-message" aria-live="polite">{NEW_YEAR_WISHES[newYearWishIndex].text}</p>
                  {failedWishViews.length > 0 && <p role="status">{failedWishViews.length} dilek görüntüleme kaydı gönderilemedi. Tekrar denemek için aynı hesap açık olmalı. <button type="button" disabled={wishRetryBusy} onClick={() => void retryWishViews()}>Tekrar dene</button></p>}
                  <div className="new-year-wish-actions">
                    <button type="button" className="new-year-wish-again" onClick={chooseNewYearWish}>
                      Başka bir dilek
                    </button>
                    <button type="button" className="new-year-wish-done" onClick={() => newYearWishDialogRef.current?.close()}>
                      Teşekkürler ✨
                    </button>
                  </div>
                </div>
              </dialog>
            )}
            <div className="public-room-list">
                {publicRoomLayoutResult.featured.slice(0, 1).map((room) => (
                  <article className={`public-room public-room-featured public-room-hero ${publicRoomTheme(room.category, room.id)?.className ?? 'topic-default'}`}
                    data-admin-background={room.adminBackgroundEnabled ? 'true' : undefined} key={room.id}>
                    {room.adminBackgroundEnabled && <span className="admin-room-background-mark" role="img"
                      aria-label="Asıl Admin bu odaya girdi" title="Asıl Admin bu odaya girdi">Admin girdi</span>}
                    <button
                      type="button"
                      className="public-room-entry"
                      aria-label={`${room.name} odasına gir`}
                      disabled={busy || accountLoading || Boolean(account && !account.isGuest && !account.usernameUnique)}
                      onClick={() => requestRoomJoin(room)}
                    />
                    <div className="public-room-icon" aria-hidden="true">
                      {room.id.toLowerCase() === GOLD_PARTY_ROOM_ID ? (
                        <span className="public-room-gold-wheel">
                          <span className="public-room-gold-wheel-disc" />
                          <span className="public-room-gold-wheel-pointer" />
                          <span className="public-room-gold-wheel-hub" />
                        </span>
                      ) : publicRoomTheme(room.category, room.id)?.icon ?? '☻'}
                    </div>
                    <div className="public-room-info">
                      <span className="public-room-featured-label">✦ ÖNE ÇIKAN ODA</span>
                      <small className="public-room-category">{room.category ?? 'Topluluk'}</small>
                      <strong>{room.name}</strong>
                      <VoicePreview preview={room} compactCounts showEmptySeats={false} reserveMemberRow onJoin={busy || accountLoading || Boolean(account && !account.isGuest && !account.usernameUnique) ? undefined : () => requestRoomJoin(room)} />
                    </div>
                    <span className="public-room-featured-arrow" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M7 17 17 7M7 7h10v10" /></svg></span>
                  </article>
                ))}
            </div>
            {publicRoomsForGrid.length > 0 && (
              <>
                <div className="public-room-section-heading">
                  <h2>Senin için odalar</h2>
                  <span>{publicRoomsForGrid.length} oda · herkese açık</span>
                </div>
                <div className="public-room-list public-room-list-remaining">
                  {publicRoomsForGrid.map((room) => (
                    <article className={`public-room public-room-compact ${publicRoomTheme(room.category, room.id)?.className ?? 'topic-default'}`}
                      data-admin-background={room.adminBackgroundEnabled ? 'true' : undefined} key={room.id}>
                      {room.adminBackgroundEnabled && <span className="admin-room-background-mark" role="img"
                        aria-label="Asıl Admin bu odaya girdi" title="Asıl Admin bu odaya girdi">Admin girdi</span>}
                      <button type="button" className="public-room-entry" aria-label={`${room.name} odasına gir`}
                        disabled={busy || accountLoading || Boolean(account && !account.isGuest && !account.usernameUnique)}
                        onClick={() => requestRoomJoin(room)} />
                      <div className="public-room-icon" aria-hidden="true">{publicRoomTheme(room.category, room.id)?.icon ?? '☻'}</div>
                      <div className="public-room-info">
                        <small className="public-room-category">{room.category ?? 'Topluluk'}</small>
                        <strong>{room.name}</strong>
                        <VoicePreview preview={room} compactCounts showEmptySeats={false} onJoin={busy || accountLoading || Boolean(account && !account.isGuest && !account.usernameUnique) ? undefined : () => requestRoomJoin(room)} />
                      </div>
                    </article>
                  ))}
                </div>
              </>
            )}
            {goldEnabled && canViewGameRooms && publicRoomLayoutResult.games.length > 0 && (
              <section className="public-game-strip" aria-labelledby="public-game-strip-title">
                <div className="public-game-strip-heading">
                  <div className="public-game-strip-title">
                    <span aria-hidden="true">🎮</span>
                    <strong id="public-game-strip-title">Oyun Odaları</strong>
                  </div>
                  <button type="button" onClick={() => setRoomSection('vs')}>
                    Eğlenmeye hazır mı?
                    <span aria-hidden="true">›</span>
                  </button>
                </div>
                <div className="public-game-strip-list">
                  {publicRoomLayoutResult.games.map((room) => (
                    <article
                      className={`public-game-card ${room.id.toLowerCase() === GOLD_PARTY_ROOM_ID ? 'public-game-card-gold' : ''}`}
                      key={room.id}
                    >
                      <button
                        type="button"
                        className="public-game-card-entry"
                        aria-label={`${room.name} odasına gir`}
                        disabled={busy || accountLoading || Boolean(account && !account.isGuest && !account.usernameUnique)}
                        onClick={() => requestRoomJoin(room)}
                      />
                      <span className="public-game-card-art" aria-hidden="true">
                        {room.id.toLowerCase() === GOLD_PARTY_ROOM_ID ? (
                          <>
                            <span className="public-game-wheel">
                              <span className="public-game-wheel-disc" />
                              <span className="public-game-result public-game-result-15">15x</span>
                              <span className="public-game-result public-game-result-8">8x</span>
                              <span className="public-game-result public-game-result-3">3x</span>
                            </span>
                            <span className="public-game-stars">✦ ✦ ✦</span>
                          </>
                        ) : <span>🎮</span>}
                      </span>
                      <VoicePreview preview={{ ...room, voiceCapacity: null }} />
                      <strong>{room.name}</strong>
                    </article>
                  ))}
                </div>
              </section>
            )}
            {adminControlRoom && (
              <div className="public-room-list public-room-list-remaining">
                <article className="public-room public-room-compact admin-control-room-card">
                  <button type="button" className="public-room-entry" disabled={busy || accountLoading || !account}
                    aria-label="Yönetim odasına gir" onClick={() => {
                      if (!account) return
                      setBusy(true)
                      setError(null)
                      void onEnter(adminControlRoom.joinCode, adminControlRoom.name, undefined, undefined, undefined, true)
                        .catch((reason: unknown) => setError(reason instanceof Error ? reason.message : 'Yönetim odasına katılınamadı.'))
                        .finally(() => setBusy(false))
                    }} />
                  <div className="public-room-icon" aria-hidden="true"><ActionIcon name="admin" /></div>
                  <div className="public-room-info">
                    <small className="public-room-category">Yalnızca yetkili adminler</small>
                    <strong>Yönetim odası</strong>
                    <small>{adminControlRoom.memberCount} admin · Ortak sohbet ve oda yönetimi</small>
                  </div>
                </article>
              </div>
            )}
            {publicRooms.length === 0 && <p className="account-empty">Public odalar yükleniyor…</p>}
          </section>
          {!showCreateForm && error && <TransientError message={error} onDismiss={() => setError(null)}><p className="form-error" role="alert">{error}</p></TransientError>}
        </>
      ) : (
        <>
          {oneToOneRooms.length > 0 && (
            <nav className="private-room-subtabs" role="tablist" aria-label="Özel oda türü">
              <button id="private-open-tab" type="button" role="tab"
                aria-selected={visiblePrivateRoomSection === 'open'} aria-controls="private-rooms-panel"
                className={visiblePrivateRoomSection === 'open' ? 'active' : ''}
                onClick={() => setPrivateRoomSection('open')}>
                Herkese Açık <span>{openPrivateRooms.length}</span>
              </button>
              <button id="private-one-to-one-tab" type="button" role="tab"
                aria-selected={visiblePrivateRoomSection === 'oneToOne'} aria-controls="private-rooms-panel"
                className={visiblePrivateRoomSection === 'oneToOne' ? 'active' : ''}
                onClick={() => setPrivateRoomSection('oneToOne')}>
                İkili Odalar <span>{oneToOneRooms.length}</span>
              </button>
            </nav>
          )}
          {(
            <section className="private-rooms-section" id="private-rooms-panel"
              role={oneToOneRooms.length > 0 ? 'tabpanel' : undefined}
              aria-labelledby={oneToOneRooms.length > 0 ? (visiblePrivateRoomSection === 'open' ? 'private-open-tab' : 'private-one-to-one-tab') : undefined}>
              {roomThemesError && <div><TransientError message={roomThemesError}><p className="form-error" role="alert">Oda temaları yüklenemedi: {roomThemesError}</p></TransientError><button type="button" onClick={refreshRoomThemes}>Tekrar dene</button></div>}
              {visiblePrivateRooms.length === 0 ? (
                <p className="account-empty">
                  {visiblePrivateRoomSection === 'oneToOne' ? 'Henüz ikili oda yok.' : 'Henüz açık oda yok.'}
                </p>
              ) : (
                <div className="private-room-list">
                  {visiblePrivateRooms.map((room) => {
                    const { members: seatMembers, capacity: seatCapacity } = privateRoomSeatPreview(room)
                    const canJoin = room.canEnter !== false && !room.isLocked && (!account || account.usernameUnique) && roomAction === null && !accountLoading && !busy
                    const themeIsDark = roomThemes?.themes.find((theme) => theme.id === room.themeId)?.isDark ?? true
                    const join = () => requestRoomJoin(room)
                    return <PrivateRoomCard key={room.id} room={room} canJoin={canJoin} roomAction={roomAction}
                      style={roomThemeStyle(room.themeId, roomThemes)} themeIsDark={themeIsDark} onJoin={join}
                      onUnlock={() => void unlockRoom(room)} onRemove={(beforeRemove) => void removeRoom(room, beforeRemove)}>
                      {!room.isOneToOne && (seatMembers.length > 0 || (seatCapacity ?? 0) > 0) &&
                        <RoomMembersCarousel members={seatMembers} capacity={seatCapacity} onJoin={canJoin ? join : undefined} />}
                    </PrivateRoomCard>
                  })}
                </div>
              )}
              {authError && <TransientError message={authError}><p className="form-error">{authError}</p></TransientError>}
            </section>
          )}
          {!showCreateForm && error && <TransientError message={error} onDismiss={() => setError(null)}><p className="form-error" role="alert">{error}</p></TransientError>}
        </>
      )}
      </div>
      ) : visibleTab === 'messages' ? (
      <div id="messages-panel" role="tabpanel" aria-labelledby="messages-tab">
        {account && <div className="message-category-tabs" role="tablist" aria-label="Sohbet türü">
          <button type="button" role="tab" id="direct-messages-tab" aria-selected={messageCategory === 'direct'}
            aria-controls="direct-messages-panel" onClick={() => setMessageCategory('direct')}>
            Bire bir sohbet{unreadMessageSenders.length > 0 && <span className="message-category-count">{unreadMessageSenders.length}</span>}
          </button>
          <button type="button" role="tab" id="group-messages-tab" aria-selected={messageCategory === 'groups'}
            aria-controls="group-messages-panel" onClick={() => setMessageCategory('groups')}>
            Grup sohbetleri{unreadGroupMessageCount > 0 && <span className="message-category-count">{unreadGroupMessageCount}</span>}
          </button>
        </div>}
        <section id="direct-messages-panel" className="account-card" role={account ? 'tabpanel' : undefined}
          aria-labelledby={account ? 'direct-messages-tab' : undefined}
          hidden={Boolean(account && messageCategory !== 'direct')}>
          {messageCategory === 'direct' && messageListError && <div><TransientError message={messageListError}><p className="form-error">{messageListError}</p></TransientError><button className="secondary-button" onClick={() => window.dispatchEvent(new Event('togetherly:direct-messages-refresh'))}>Tekrar dene</button></div>}
          {messageCategory === 'groups' && groupMessageListError && <div><TransientError message={groupMessageListError}><p className="form-error">{groupMessageListError}</p></TransientError></div>}
          {messageCategory === 'direct' && unreadMessageError && <TransientError message={unreadMessageError}><p className="form-error">{unreadMessageError}</p></TransientError>}
          {messageCategory === 'direct' && reportedAccountsError && <p className="form-error" role="alert">Raporlanan kişiler alınamadı: {reportedAccountsError}</p>}
          {goldEnabled && friends.some((friend) => messageAccessEntries[friend.id]?.error) && <div>
            <p className="form-error" role="alert">Bazı sohbet süreleri alınamadı.</p>
            <button type="button" className="secondary-button" onClick={() => window.dispatchEvent(new Event('togetherly:message-access-refresh'))}>Tekrar dene</button>
          </div>}
          {unreadRoomChatCount > 0 && (
            <article className="owned-room message-unread">
              <div className="owned-room-info"><strong>Oda mesajları</strong><small>{unreadRoomChatCount} yeni mesaj</small></div>
              <button className="secondary-button" onClick={onRestoreRoom}>Odaya dön</button>
            </article>
          )}
          {accountLoading ? (
            <p className="lobby-sub">Hesap kontrol ediliyor…</p>
          ) : !account ? (
            <p className="account-empty">Mesajlaşmak için üye hesabına giriş yap veya ücretsiz üye ol.</p>
          ) : messageCategory === 'direct' && friends.length === 0 ? (
            <p className="account-empty">Mesajlaşmak için önce arkadaş ekle.</p>
          ) : messageCategory === 'direct' ? (
            <div className="friend-list">
              {[...friends].sort((a, b) => (latestMessages[b.id]?.createdAt ?? 0) - (latestMessages[a.id]?.createdAt ?? 0)).map((friend) => (
                <article className={`owned-room${unreadMessageSenders.includes(friend.id) ? ' message-unread' : ''}`} key={friend.id}>
                  <div className="friend-avatar">
                    <Avatar avatarId={friend.avatarId} name={friend.displayName} />
                    <span className={`friend-presence-dot${friend.isOnline ? ' is-online' : ''}`} aria-hidden="true" />
                  </div>
                  <div className="owned-room-info">
                    <strong>{friend.displayName}{unreadMessageSenders.includes(friend.id) ? ' · Yeni mesaj' : ''}</strong>
                    <small className={`message-presence${friend.isOnline ? ' is-online' : ' is-offline'}`}>
                      {friend.isOnline ? 'Çevrim içi' : 'Çevrim dışı'}
                    </small>
                    <small className="message-list-preview">{!reportedAccountsReady ? 'Mesaj önizlemesi yükleniyor…' : latestMessages[friend.id]
                      ? reportedAccountIds.has(latestMessages[friend.id].fromAccountId)
                        ? '🚫 Raporlu kişinin mesajı gizlendi'
                        : `${latestMessages[friend.id].fromAccountId === accountId ? 'Sen' : friend.displayName}: ${directMessageText(latestMessages[friend.id], latestMessages[friend.id].fromAccountId === accountId)}`
                      : 'Henüz mesaj yok'}</small>
                    {goldEnabled && (() => {
                      const entry = messageAccessEntries[friend.id]
                      if (entry?.error) return <small className="message-access-status is-error">Süre alınamadı</small>
                      if (!entry?.access) return null
                      const status = messageAccessStatus(entry.access, messageAccessClock)
                      if (!status) return null
                      return <small className={`message-access-status ${status.active ? 'is-active' : 'is-inactive'}`}>
                        {status.active ? `Aktif · ${status.remaining}` : 'Süre aktif değil'}
                      </small>
                    })()}
                  </div>
                  <button
                    className="secondary-button friend-message-button"
                    onClick={() => window.dispatchEvent(new CustomEvent('togetherly:open-direct-message', {
                      detail: { friendId: friend.id, friendName: friend.displayName, avatarId: friend.avatarId },
                    }))}
                  >
                    Mesajı aç
                  </button>
                </article>
              ))}
            </div>
          ) : null}
        </section>
        {account && <div id="group-messages-panel" role="tabpanel" aria-labelledby="group-messages-tab"
          hidden={messageCategory !== 'groups'}>
          {account.isGuest
            ? <p className="account-empty">Grup sohbetleri için üye hesabı gerekli.</p>
            : <GroupMessages accountId={account.id} friends={friends} outgoingRequests={outgoingRequests}
                friendRequestsEnabled={socialFeatures?.['friend-requests'] === true} onFriendsChange={refreshSocial}
                enabled={socialFeatures?.['group-messages'] === true} onUnreadCountChange={setUnreadGroupMessageCount} />}
        </div>}
      </div>
      ) : visibleTab === 'tasks' ? (
      <div id="tasks-panel" role="tabpanel" aria-labelledby="tasks-tab"><DailyTasks /></div>
      ) : visibleTab === 'games' ? (
      <div id="games-panel" role="tabpanel" aria-labelledby="games-tab">
        <DailyGames accountId={account && !account.isGuest ? account.id : null}
          isMember={Boolean(account && !account.isGuest)} onSignIn={() => setActiveTab('profile')} />
      </div>
      ) : (
      <div id="profile-panel" role="tabpanel" aria-labelledby="profile-tab">

      <section className="account-card">
        {accountLoading ? (
          <p className="lobby-sub">Hesap kontrol ediliyor…</p>
        ) : account && hasMemberSession ? (
          <>
            <section className={`profile-hero${profileAvatarCardStyle ? ' has-avatar-theme' : ''}`}
              style={profileAvatarCardStyle} aria-label="Profil bilgileri">
                {goldEnabled && !account.isGuest && <button type="button" className="profile-balance-chip"
                  aria-label="Altın cüzdanını aç" onClick={openGoldWallet}>
                  <span aria-hidden="true">🪙</span>
                  <strong aria-hidden={!!goldCreditEffect}>{goldCreditEffect?.shown ?? (walletAccountId === account.id ? walletOverview?.balance ?? account.goldBalance ?? 0 : account.goldBalance ?? 0)}</strong>
                  {goldCreditEffect && <span key={goldCreditEffect.id} className="lobby-gold-credit-effect" role="status"
                    aria-label={`Hesaba ${goldCreditEffect.amount} altın eklendi`}>
                    +{goldCreditEffect.remaining}
                  </span>}
                </button>}
              <div className={`profile-hero-body${editingUsername ? ' is-editing' : ''}`}>
                <button type="button" className="profile-avatar-button profile-hero-avatar" data-audit-action="profile-avatar" aria-label="Avatar seç"
                  onClick={() => { setAvatarError(null); setOwnedAvatars(null); setAvatarPreviewId(null); setAvatarDialogOpen(true) }}>
                  <Avatar avatarId={account.avatarId} name={account.displayName} />
                </button>
                <div className="profile-hero-info">
                  <div className="profile-hero-identity">
                    {editingUsername ? (
                      <form className="profile-username-form" onSubmit={updateUsername}>
                        <input value={newUsername} maxLength={15} minLength={2} pattern={USERNAME_PATTERN}
                          title={USERNAME_VALIDATION_MESSAGE} required autoFocus
                          onChange={(e) => setNewUsername(normalizeUsername(e.target.value))} aria-label="Kullanıcı adı" />
                        <button className="profile-icon-button" type="submit" data-audit-action="profile-save-name" aria-label="Kullanıcı adını kaydet" title="Kaydet"
                          disabled={socialBusy !== null || newUsername.trim().length < 2}><ActionIcon name="save" /></button>
                        <button className="profile-icon-button" type="button" aria-label="Kullanıcı adı düzenlemesini iptal et" title="İptal"
                          disabled={socialBusy === 'username'} onClick={() => { setEditingUsername(false); setSocialError(null) }}><ActionIcon name="cancel" /></button>
                      </form>
                    ) : (
                      <>
                        <h2>{account.displayName}</h2>
                        <ActionMenu label="Profil işlemleri">
                          <button type="button"
                            data-audit-action="profile-edit-name"
                            onClick={() => { setNewUsername(account.displayName); setSocialError(null); setSocialMessage(null); setEditingUsername(true) }}>
                            <ActionIcon name="edit" /><span>Kullanıcı adını düzenle</span>
                          </button>
                          <button type="button"
                            data-audit-action="profile-edit-about"
                            onClick={() => { setAboutDraft(account.about ?? ''); setAboutError(null); setEditingAbout(true) }}>
                            <ActionIcon name="edit" /><span>Hakkında bilgisini düzenle</span>
                          </button>
                          {goldEnabled && <button
                            id="account-gold-history-tab"
                            type="button"
                            data-audit-action="profile-gold-history"
                            aria-controls="account-gold-history-panel"
                            onClick={() => setProfileSubtab('gold-history')}>
                            <ActionIcon name="gold" /><span>Altın geçmişi</span>
                          </button>}
                          <button type="button" onClick={() => setBlockedDialogOpen(true)}>
                            <ActionIcon name="blocked" /><span>Engellediklerim</span>
                          </button>
                          <button type="button" data-audit-action="profile-calls" onClick={() => setProfileSubtab('calls')}>
                            <ActionIcon name="call" /><span>Aramalar</span>
                          </button>
                          {appearanceAvailable && <button type="button" onClick={() => onChooseAppearance(!modernAppearance)}>
                            <ActionIcon name="appearance" /><span>{modernAppearance ? 'Klasik görünüme geç' : 'Yeni görünüme geç'}</span>
                          </button>}
                          {moderationAccess?.isAdmin && <button type="button"
                            aria-pressed={moderationAccess.isInvisible === true} disabled={socialBusy !== null}
                            onClick={() => void toggleAdminInvisibleMode()}>
                            <ActionIcon name={moderationAccess.isInvisible ? 'eye' : 'eyeOff'} />
                            <span>{moderationAccess.isInvisible ? 'Görünmez modu kapat' : 'Görünmez modu aç'}</span>
                          </button>}
                          {ADMIN_SECTIONS.some(([key]) => canAccessAdminSection(moderationAccess, key)) && <a href="/admin">
                            <ActionIcon name="admin" /><span>Yönetim paneli</span>
                          </a>}
                          <button type="button" onClick={() => setSignOutDialogOpen(true)}>
                            <ActionIcon name="logout" /><span>Çıkış yap</span>
                          </button>
                        </ActionMenu>
                      </>
                    )}
                  </div>
                  <ProfileLikeCount accountId={account.id} />
                  <form className="account-about-form profile-hero-about-form" onSubmit={saveAbout}>
                    {editingAbout ? <>
                      <textarea id="account-about" aria-label="Hakkında" value={aboutDraft} maxLength={100} rows={2}
                        autoFocus placeholder="Kendinden kısaca bahset" onChange={(event) => setAboutDraft(event.target.value)} />
                      <div className="account-about-footer">
                        <small>{aboutDraft.length}/100</small>
                        <div className="profile-edit-actions">
                          <button className="profile-icon-button" type="submit" data-audit-action="profile-save-about" aria-label="Hakkında bilgisini kaydet" title="Kaydet"
                            disabled={aboutBusy || aboutDraft === (account.about ?? '')}><ActionIcon name="save" /></button>
                          <button className="profile-icon-button" type="button" aria-label="Hakkında düzenlemesini iptal et" title="İptal"
                            disabled={aboutBusy} onClick={() => { setEditingAbout(false); setAboutDraft(account.about ?? ''); setAboutError(null) }}><ActionIcon name="cancel" /></button>
                        </div>
                      </div>
                      {aboutError && <TransientError message={aboutError}><p className="form-error">{aboutError}</p></TransientError>}
                    </> : <p className="profile-hero-about-display">{account.about?.trim() || 'Hakkında bilgisi eklenmedi.'}</p>}
                  </form>
                </div>
              </div>
              <section className="profile-room-rights" aria-label="Günlük haklar">
                {roomRightsError && <div><p className="form-error" role="alert">{roomRightsError}</p>
                  <button type="button" className="secondary-button" onClick={() => void refreshRoomRights()}>Tekrar dene</button></div>}
                <div className="profile-room-rights-grid">
                  {!roomRights && !roomRightsError && <small>Haklar yükleniyor…</small>}
                  {roomRights && <>
                      <details name="profile-room-rights" onToggle={closeOtherRights}><summary aria-label={`Sese çıkma hakkı: ${roomRights.voiceUnlimited ? 'sınırsız' : roomRights.voiceRemaining}`} title="Sese çıkma">
                        <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="9" cy="8" r="4" /><path d="M2.5 21v-2a6.5 6.5 0 0 1 13 0v2M19 5v8m-4-4h8" /></svg>
                        <strong aria-hidden="true">{roomRights.voiceUnlimited ? '∞' : roomRights.voiceRemaining}</strong></summary>
                        <div>Public odada koltuğa çıkarak konuşabilirsin. Ücretsizken bu hak sınırsızdır.
                          <ProfileRightDismiss />
                        </div></details>
                      <details name="profile-room-rights" onToggle={closeOtherRights}><summary aria-label={`Süre uzatma hakkı: ${roomRights.extensionsUnlimited ? 'sınırsız' : roomRights.extensionsRemaining}`} title="Süre uzatma">
                        <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>
                        <strong aria-hidden="true">{roomRights.extensionsUnlimited ? '∞' : roomRights.extensionsRemaining}</strong></summary>
                        <div>Odadaki süreni uzatmak için süre uzatma düğmesini kullan. Ücretsizken bu hak sınırsızdır.
                          <ProfileRightDismiss />
                        </div></details>
                      <details name="profile-room-rights" onToggle={closeOtherRights}><summary aria-label={`Arkadaş ekleme hakkı: ${roomRights.friendRequestsUnlimited ? 'sınırsız' : roomRights.friendRequestsRemaining}`} title="Arkadaş ekleme">
                        <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="9" cy="8" r="3.5" /><path d="M2 20v-1a7 7 0 0 1 14 0v1M16 5.2a3.5 3.5 0 0 1 0 6.6M18 14a5.5 5.5 0 0 1 4 5.3V20" /></svg>
                        <strong aria-hidden="true">{roomRights.friendRequestsUnlimited ? '∞' : roomRights.friendRequestsRemaining}</strong></summary>
                        <div>Günlük ücretsiz arkadaşlık isteklerin bittiğinde mevcut ücret uygulanır.
                          <ProfileRightDismiss />
                        </div></details>
                      {roomRights.cards.some((card) => card.expiresAt !== null) && <details name="profile-room-rights" onToggle={closeOtherRights}>
                        <summary aria-label="Süreli oda kartı: 1" title="Süreli oda kartı">
                          <span aria-hidden="true">🎟️</span><strong aria-hidden="true">1</strong></summary>
                        <div>Herkese açık grup odası açarken kartını kullanabilirsin. Bir kart bir oda için geçerlidir.
                          {[...roomRights.cards
                            .filter((card) => card.expiresAt !== null)
                            .sort((a, b) => (b.expiresAt ?? 0) - (a.expiresAt ?? 0))]
                            .slice(0, 1)
                            .map((card) => <p key={card.day}>Son kullanım: {new Date(card.expiresAt!).toLocaleString('tr-TR')}</p>)}
                          <ProfileRightDismiss />
                        </div>
                      </details>}
                      {roomRights.cards.some((card) => card.expiresAt === null) && <details name="profile-room-rights" onToggle={closeOtherRights}>
                        <summary aria-label={`Süresiz oda kartı: ${roomRights.cards.filter((card) => card.expiresAt === null).length}`} title="Süresiz oda kartı">
                          <span aria-hidden="true">🎫</span><strong aria-hidden="true">{roomRights.cards.filter((card) => card.expiresAt === null).length}</strong></summary>
                        <div>Herkese açık grup odası açarken bu kartı kullanabilirsin. Kartın son kullanma tarihi yoktur.
                          <ProfileRightDismiss />
                        </div>
                      </details>}
                  </>}
                </div>
              </section>
              {!account.usernameUnique && <p className="form-error">Odaya katılmak için benzersiz bir kullanıcı adı seç.</p>}
              {socialMessage && <p className="social-message">{socialMessage}</p>}
              {socialError && <TransientError message={socialError}><p className="form-error">{socialError}</p></TransientError>}
              <dialog ref={blockedDialogRef} className="avatar-dialog" aria-labelledby="blocked-dialog-title"
                onClose={() => setBlockedDialogOpen(false)}>
                <header className="avatar-dialog-heading">
                  <h3 id="blocked-dialog-title">Engellediklerim</h3>
                  <button type="button" className="ghost-button" onClick={() => setBlockedDialogOpen(false)}>Kapat</button>
                </header>
                <details className="blocked-info">
                  <summary><span aria-hidden="true">ⓘ</span> Engelleme ne yapar?</summary>
                  <p>Engellediğin kişiler sana arkadaşlık isteği gönderemez. Mevcut istekleri kaldırılır.
                    Engel yalnızca arkadaşlık isteklerini kapsar; odalara katılmalarını veya diğer etkileşimleri engellemez.
                    Engeli kaldırdığında yeniden istek gönderebilirler.</p>
                </details>
                {blockedError && <div><p className="form-error" role="alert">{blockedError}</p>
                  {!blockedAccounts && <button type="button" className="secondary-button" onClick={() => setBlockedRevision((value) => value + 1)}>Tekrar dene</button>}</div>}
                {!blockedAccounts && !blockedError && <p className="account-empty">Engellenenler yükleniyor…</p>}
                {blockedAccounts?.length === 0 && <p className="account-empty">Engellediğin kişi yok.</p>}
                {blockedAccounts?.map((blocked) => <article className="owned-room" key={blocked.accountId}>
                  <div className="friend-avatar"><Avatar avatarId={blocked.avatarId} name={blocked.displayName} /></div>
                  <div className="owned-room-info"><strong>{blocked.displayName}</strong></div>
                  <button type="button" className="secondary-button" disabled={blockedBusy !== null}
                    onClick={() => void unblockRequest(blocked)}>{blockedBusy === blocked.accountId ? '…' : 'Engeli kaldır'}</button>
                </article>)}
              </dialog>
              <dialog ref={signOutDialogRef} className="logout-confirm-dialog" aria-labelledby="logout-confirm-title"
                aria-describedby="logout-confirm-description" onClose={() => setSignOutDialogOpen(false)}>
                <h2 id="logout-confirm-title">Çıkış yapmak istiyor musun?</h2>
                <p id="logout-confirm-description">Hesabından çıkış yapacaksın.</p>
                <div className="logout-confirm-actions">
                  <button type="button" className="secondary-button" onClick={() => setSignOutDialogOpen(false)}>Vazgeç</button>
                  <button type="button" className="primary-button" onClick={() => { setSignOutDialogOpen(false); signOut() }}>Çıkış yap</button>
                </div>
              </dialog>
              <dialog ref={avatarDialogRef} className="avatar-dialog" aria-labelledby="avatar-dialog-title"
                onCancel={(event) => {
                  if (avatarPreviewId) {
                    event.preventDefault()
                    setAvatarPreviewId(null)
                  } else {
                    setAvatarDialogOpen(false)
                  }
                }}
                onClose={() => { setAvatarDialogOpen(false); setAvatarPreviewId(null) }}>
                <header className="avatar-dialog-heading">
                  <h3 id="avatar-dialog-title">Avatarlar</h3>
                  <button type="button" className="ghost-button" onClick={() => setAvatarDialogOpen(false)}>Kapat</button>
                </header>
                {!removedAvatars && <p className="account-empty">{avatarSettingsError ? 'Avatar seçenekleri alınamadı.' : 'Avatarlar yükleniyor…'}</p>}
                {removedAvatars && !ownedAvatars && !avatarError && <p className="account-empty">Avatarlar yükleniyor…</p>}
                {!moderationAccess && <p className={authError ? 'form-error' : 'account-empty'}>{authError ?? 'Avatar yetkileri kontrol ediliyor…'}</p>}
                {removedAvatars && ownedAvatars && moderationAccess && <>
                  <div className="avatar-group-tabs" role="tablist" aria-label="Avatar grupları">
                    {avatarTabs.map((group) => <button key={group.id} type="button" role="tab"
                      id={`avatar-tab-${group.id}`} aria-controls="avatar-group-panel"
                      aria-selected={selectedAvatarTab?.id === group.id} onClick={() => { setAvatarPreviewId(null); setAvatarGroup(group.id) }}>{group.name}</button>)}
                  </div>
                  {selectedAvatarTab ? <div id="avatar-group-panel" role="tabpanel" aria-labelledby={`avatar-tab-${selectedAvatarTab.id}`}>
                    <div className="avatar-options">{selectedAvatarTab.avatars.map((option) => renderAvatarChoice(option, account.avatarId))}</div>
                  </div> : <p className="account-empty">Seçilebilir avatar yok.</p>}
                </>}
                {avatarPreview && <div className="avatar-preview-overlay"
                  onMouseDown={(event) => { if (event.target === event.currentTarget) setAvatarPreviewId(null) }}>
                  <section className="avatar-preview-card" role="dialog" aria-modal="true"
                    aria-labelledby="avatar-preview-title" onKeyDown={(event) => {
                      if (event.key === 'Escape') { event.preventDefault(); setAvatarPreviewId(null); return }
                      if (event.key !== 'Tab') return
                      const focusable = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')]
                      const first = focusable[0]
                      const last = focusable.at(-1)
                      if (event.shiftKey && document.activeElement === first) {
                        event.preventDefault()
                        last?.focus()
                      } else if (!event.shiftKey && document.activeElement === last) {
                        event.preventDefault()
                        first?.focus()
                      }
                    }}>
                    <button ref={avatarPreviewCloseRef} type="button" className="ghost-button avatar-preview-close" aria-label="Önizlemeyi kapat"
                      onClick={() => setAvatarPreviewId(null)}>×</button>
                    <Avatar avatarId={avatarPreview.id} name={avatarPreview.name} className="avatar-preview-large" />
                    <h4 id="avatar-preview-title">{avatarPreview.name}</h4>
                    {avatarPreviewTheme && <p>{avatarPreviewTheme.name} oda teması pakete dahildir.</p>}
                    {avatarPreviewPaid && <p className="avatar-preview-price">{avatarPreview.price} altın</p>}
                    <div className="avatar-preview-actions">
                      <button type="button" className="secondary-button" onClick={() => setAvatarPreviewId(null)}>Geri</button>
                      <button type="button" className="primary-button"
                        disabled={avatarBusy || !!avatarSettingsError || !ownedAvatars || avatarPreviewSelected ||
                          (avatarPreviewPaid && account.isGuest)}
                        onClick={() => void selectAvatar(avatarPreview.id)}>
                        {avatarPreviewSelected ? 'Kullanılıyor' : avatarPreviewPaid
                          ? account.isGuest ? 'Üyelik gerekli' : `Satın Al · ${avatarPreview.price} altın`
                          : 'Avatarı seç'}
                      </button>
                    </div>
                  </section>
                </div>}
                {avatarBusy && <p className="account-empty">Avatar kaydediliyor…</p>}
                {avatarError && <TransientError message={avatarError}><p className="form-error">{avatarError}</p></TransientError>}
              </dialog>
            </section>
            <nav className="profile-section-tabs" role="tablist" aria-label="Profil bölümleri">
              <button
                id="account-friends-tab"
                data-audit-action="profile-friends"
                role="tab"
                aria-selected={visibleProfileSubtab === 'friends'}
                aria-controls="account-friends-panel"
                aria-label={`Arkadaşlar (${friends.length})`}
                title="Arkadaşlar"
                className={visibleProfileSubtab === 'friends' ? 'active' : ''}
                onClick={() => setProfileSubtab('friends')}
              >
                <ActionIcon name="friends" /> <b>Arkadaşlar</b> <span>{friends.length}</span>
              </button>
              {goldEnabled && <button
                id="account-wallet-tab"
                data-audit-action="profile-wallet"
                role="tab"
                aria-selected={visibleProfileSubtab === 'wallet'}
                aria-controls="account-wallet-panel"
                aria-label="Cüzdan"
                title="Cüzdan"
                className={visibleProfileSubtab === 'wallet' ? 'active' : ''}
                onClick={() => setProfileSubtab('wallet')}
              >
                <ActionIcon name="wallet" /> <b>Cüzdan</b>
              </button>}
              <button id="account-rooms-tab" data-audit-action="profile-rooms" role="tab" aria-selected={visibleProfileSubtab === 'rooms'}
                aria-controls="account-rooms-panel" className={visibleProfileSubtab === 'rooms' ? 'active' : ''}
                onClick={() => setProfileSubtab('rooms')}>
                <ActionIcon name="rooms" /> <b>Odalarım</b>
              </button>
            </nav>
            {visibleProfileSubtab === 'calls' && <CallHistory key={account.id} />}
            {goldEnabled && visibleProfileSubtab === 'gold-history' && <WalletHistory key={account.id} id="account-gold-history-panel" labelledBy="account-gold-history-tab" />}
            {visibleProfileSubtab === 'rooms' && (
            <div id="account-rooms-panel" role="tabpanel" aria-labelledby="account-rooms-tab">
            <section className="profile-own-pair-rooms" aria-labelledby="profile-own-pair-rooms-title">
              <div className="account-room-heading">
                <h3 id="profile-own-pair-rooms-title">İkili odalarım</h3>
                <span>{ownPairs.length}</span>
              </div>
              {ownPairs.length === 0 ? <p className="account-empty">Henüz ikili odan yok.</p> : (
                <div className="private-room-list">
                  {sortRooms(ownPairs).map((room) => {
                    const canJoin = room.canEnter !== false && !room.isLocked && account.usernameUnique &&
                      roomAction === null && !accountLoading && !busy
                    const themeIsDark = roomThemes?.themes.find((theme) => theme.id === room.themeId)?.isDark ?? true
                    return <PrivateRoomCard key={room.id} room={room} canJoin={canJoin} roomAction={roomAction}
                      style={roomThemeStyle(room.themeId, roomThemes)} themeIsDark={themeIsDark}
                      onJoin={() => requestRoomJoin(room)} onUnlock={() => void unlockRoom(room)}
                      onRemove={(beforeRemove) => void removeRoom(room, beforeRemove)} />
                  })}
                </div>
              )}
            </section>
            </div>
            )}
            {goldEnabled && visibleProfileSubtab === 'wallet' && (
            <section className="gold-wallet-card" id="account-wallet-panel" role="tabpanel" aria-labelledby="account-wallet-tab" aria-label="Altın bakiyesi">
              <div className="gold-wallet-heading">
                <div>
                  <p className="eyebrow">CÜZDANIN</p>
                  <h3>{account.isGuest ? 'Altın üyeler için' : 'Altın bakiyen'}</h3>
                </div>
                {!account.isGuest && <strong>{walletAccountId === account.id ? walletOverview?.balance ?? account.goldBalance ?? 0 : account.goldBalance ?? 0} <span>altın</span></strong>}
              </div>
              {account.isGuest ? (
                <p className="account-empty">Altın kazanmak ve satın almak için ücretsiz üyelik oluştur.</p>
              ) : (
                <>
                  <section className="wallet-referral-card" aria-labelledby="wallet-referral-title">
                    <div className="wallet-referral-heading">
                      <div><p className="eyebrow">DAVET ET · KAZAN</p><h4 id="wallet-referral-title">Arkadaşını davet et</h4></div>
                      <strong>+{walletOverview?.referralReward ?? 25} altın</strong>
                    </div>
                    <p>Arkadaşın kayıt olurken kodunu kullanınca hesabına altın eklenir.</p>
                    <div className="wallet-referral-code">
                      <div><small>REFERANS KODUN</small><code>{walletOverview?.referralCode || account.friendCode || 'Yükleniyor…'}</code></div>
                      <button type="button" className="secondary-button" onClick={() => void copyReferralCode()}>Kodu kopyala</button>
                    </div>
                    <div className="wallet-referral-footer">
                      <span>{walletAccountId === account.id ? walletOverview?.referralCount ?? 0 : 0} kişi kodunla üye oldu</span>
                      {referralCopyStatus && <span role="status">{referralCopyStatus}</span>}
                    </div>
                  </section>
                  <section className="wallet-earning-methods" aria-labelledby="wallet-earning-title">
                    <h4 id="wallet-earning-title">Altın kazanma yolları</h4>
                    <ol>
                      <li><span>Arkadaşlarını davet et</span><strong>Her yeni üyeye +25 altın</strong></li>
                      <li><span>Günlük görevleri tamamla</span><strong>Görev ödüllerini kazan</strong></li>
                      <li><span>Günlük oyunlarda birinci ol</span><strong>Birincilik başına +50 altın</strong></li>
                    </ol>
                  </section>
                  {nativeStoreBuild ? (
                    <p className="account-empty">Mobil uygulamada altın satın alma şu anda kullanılamıyor. Mevcut bakiyeni kullanabilirsin.</p>
                  ) : (
                    <>
                      {!goldPurchaseEnabled && <p className="account-empty">Altın satın alma şu anda kapalı. Mevcut bakiyeni kullanabilirsin.</p>}
                      {goldPurchaseEnabled && <>
                        <div className="gold-package-list">
                          {(walletOverview?.packages ?? []).map((pack) => (
                            <button
                              key={pack.id}
                              className={`gold-package${selectedGoldPackage?.id === pack.id ? ' selected' : ''}`}
                              type="button"
                              onClick={() => setSelectedGoldPackage((current) => current?.id === pack.id ? null : pack)}
                            >
                              <strong>{pack.gold.toLocaleString('tr-TR')} altın</strong>
                              <span>₺{pack.price.toLocaleString('tr-TR')}</span>
                            </button>
                          ))}
                        </div>
                        {selectedGoldPackage && (
                          <form className="gold-checkout-form" onSubmit={purchaseGold}>
                            <p className="gold-checkout-title">
                              {selectedGoldPackage.gold.toLocaleString('tr-TR')} altın · ₺{selectedGoldPackage.price.toLocaleString('tr-TR')}
                            </p>
                            <div className="gold-checkout-fields">
                              <label>Ad<input value={buyer.firstName} maxLength={50} required onChange={(e) => setBuyer({ ...buyer, firstName: e.target.value })} /></label>
                              <label>Soyad<input value={buyer.lastName} maxLength={50} required onChange={(e) => setBuyer({ ...buyer, lastName: e.target.value })} /></label>
                              <label>T.C. kimlik no<input value={buyer.identityNumber} inputMode="numeric" maxLength={11} minLength={11} pattern="[0-9]{11}" required onChange={(e) => setBuyer({ ...buyer, identityNumber: e.target.value.replace(/\D/g, '') })} /></label>
                              <label>Telefon<input value={buyer.phone} type="tel" maxLength={20} required onChange={(e) => setBuyer({ ...buyer, phone: e.target.value })} placeholder="+90 5xx xxx xx xx" /></label>
                              <label className="gold-checkout-wide">Fatura adresi<input value={buyer.address} maxLength={200} minLength={10} required onChange={(e) => setBuyer({ ...buyer, address: e.target.value })} /></label>
                              <label>Şehir<input value={buyer.city} maxLength={50} required onChange={(e) => setBuyer({ ...buyer, city: e.target.value })} /></label>
                            </div>
                            <p className="gold-checkout-disclosure">Bu bilgiler ödeme için iyzico’ya iletilir. Ödeme iyzico’nun güvenli sayfasında tamamlanır; kimlik numaran uygulamada saklanmaz.</p>
                            <button className="primary-button" disabled={checkoutBusy}>
                              {checkoutBusy ? 'Ödeme sayfası açılıyor…' : 'iyzico ile güvenli öde'}
                            </button>
                          </form>
                        )}
                        {paymentNotice && <p className="social-message">{paymentNotice}</p>}
                      </>}
                    </>
                  )}
                  {walletError && <TransientError message={walletError}><p className="form-error">{walletError}</p></TransientError>}
                </>
              )}
            </section>
            )}
            {visibleProfileSubtab === 'friends' && (
            <div id="account-friends-panel" role="tabpanel" aria-labelledby="account-friends-tab">
            {socialFeaturesError && <div><TransientError message={socialFeaturesError}><p className="form-error">Sosyal ayarlar alınamadı: {socialFeaturesError}</p></TransientError><button className="secondary-button" onClick={refreshSocialFeatures}>Tekrar dene</button></div>}
            {socialFeatures && !socialFeatures['friend-requests'] && <p className="account-empty">Arkadaşlık istekleri yönetici tarafından kapatıldı.</p>}
            {(incomingRequests.length > 0 || outgoingRequests.length > 0) && (
            <section className="friend-request-inbox" aria-labelledby="friend-request-inbox-title">
              <div className="friend-request-inbox-heading">
                <h3 id="friend-request-inbox-title">Arkadaşlık istekleri</h3>
                <span>{incomingRequests.length + outgoingRequests.length}</span>
              </div>
            {incomingRequests.length > 0 && (
              <div className="friend-request-group">
                <p className="account-list-label">Gelen istekler</p>
                {incomingRequests.map((request) => (
                  <article className="owned-room" key={request.accountId}>
                    <div className="friend-avatar"><Avatar avatarId={request.avatarId} name={request.displayName} /></div>
                    <div className="owned-room-info"><strong>{request.displayName}</strong><small>Arkadaş olmak istiyor</small></div>
                    <div className="friend-request-actions">
                      <button type="button" className="friend-request-action accept" aria-label={`${request.displayName} arkadaşlık isteğini kabul et`}
                        title="Kabul et" disabled={!socialFeatures?.['friend-requests'] || socialBusy !== null} onClick={() => void acceptRequest(request)}>
                        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <path d="m5 12 4 4L19 6" />
                        </svg>
                      </button>
                      <button type="button" className="friend-request-action reject" aria-label={`${request.displayName} arkadaşlık isteğini reddet`}
                        title="Reddet" disabled={socialBusy !== null} onClick={() => void rejectRequest(request)}>
                        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M18 6 6 18M6 6l12 12" />
                        </svg>
                      </button>
                      <button type="button" className="friend-request-action reject" aria-label={`${request.displayName} kişisini engelle`}
                        title="Engelle" disabled={socialBusy !== null} onClick={() => void blockRequest(request)}>
                        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <circle cx="12" cy="12" r="9" /><path d="m5.6 5.6 12.8 12.8" />
                        </svg>
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            )}
            {outgoingRequests.length > 0 && (
              <div className="friend-request-group">
                <p className="account-list-label">Gönderilen istekler</p>
                {outgoingRequests.map((request) => (
                  <article className="owned-room" key={request.accountId}>
                    <div className="owned-room-info"><strong>{request.displayName}</strong><small>Yanıt bekleniyor</small></div>
                  </article>
                ))}
              </div>
            )}
            </section>
            )}
            <label className="profile-friend-search">
              <span aria-hidden="true">⌕</span>
              <input value={friendSearch} onChange={(event) => setFriendSearch(event.target.value)} placeholder="Arkadaş ara"
                aria-label="Arkadaş ara" />
            </label>
            {friends.length > 0 && (
              <div className="friend-list">
                {friends.filter((friend) => friend.displayName.toLocaleLowerCase('tr').includes(friendSearch.trim().toLocaleLowerCase('tr'))).map((friend) => (
                  <article className="owned-room friend-row profile-friend-card" key={friend.id}>
                    <div className="friend-avatar">
                      <Avatar avatarId={friend.avatarId} name={friend.displayName} />
                      <span className={`friend-presence-dot${friend.isOnline ? ' is-online' : ''}`} aria-hidden="true" />
                    </div>
                    <div className="owned-room-info">
                      <strong>{friend.displayName}</strong>
                      <small className={friend.isOnline ? 'friend-online' : 'friend-offline'}>{friend.isOnline ? 'Çevrim içi' : 'Çevrim dışı'}</small>
                    </div>
                    <ActionMenu label={`${friend.displayName} için işlemler`}>
                    <div className="friend-actions">
                    <button
                      aria-label={`${friend.displayName} kişisine mesaj yaz`}
                      title="Mesaj yaz"
                      onClick={() => window.dispatchEvent(new CustomEvent('togetherly:open-direct-message', {
                        detail: { friendId: friend.id, friendName: friend.displayName, avatarId: friend.avatarId },
                      }))}
                    >
                      <ActionIcon name="message" />
                    </button>
                    <button aria-label={`${friend.displayName} kişisini dürt`} disabled={!socialFeatures?.pokes || friend.canPoke === false || socialBusy !== null} title={!socialFeatures?.pokes ? 'Dürtme şu anda kapalı.' : friend.canPoke === false ? 'Tekrar dürtmek için geri dürtmesini veya 24 saat geçmesini bekle.' : 'Dürt'} onClick={() => void poke(friend)}>
                      <ActionIcon name="poke" />
                    </button>
                    <button aria-label={`${friend.displayName} kişisini ara`} disabled={!socialFeatures?.['private-calls'] || !friend.isOnline} title={!socialFeatures?.['private-calls'] ? 'Bire bir arama şu anda kapalı.' : !friend.isOnline ? 'Çevrim dışı kişileri arayamazsın.' : 'Ara'} onClick={() => window.dispatchEvent(new CustomEvent('togetherly:start-private-call', { detail: friend }))}>
                      <ActionIcon name="call" />
                    </button>
                    <button className="danger" aria-label={`${friend.displayName} kişisini arkadaşlardan sil`} title="Arkadaşı sil" disabled={socialBusy !== null} onClick={() => void unfriend(friend)}>
                      <ActionIcon name="delete" />
                    </button>
                    </div>
                    </ActionMenu>
                  </article>
                ))}
              </div>
            )}
            {friends.length > 0 && friendSearch.trim() &&
              !friends.some((friend) => friend.displayName.toLocaleLowerCase('tr').includes(friendSearch.trim().toLocaleLowerCase('tr'))) && (
              <p className="account-empty">Aramanla eşleşen arkadaş yok.</p>
            )}
            {friends.length === 0 && <p className="account-empty">Henüz arkadaşın yok.</p>}
            </div>
            )}
          </>
        ) : (
          <>
            <div className="account-heading">
              <div>
                <p className="eyebrow">ODALARINI KAYDET</p>
                <h2>{accountMode === 'register' ? 'Üye ol' : accountMode === 'recover' ? 'Hesap kurtarma' : 'Üye girişi'}</h2>
                <p className="account-email">Odalara katılmak ve arkadaş eklemek için üye ol veya giriş yap.</p>
              </div>
            </div>
            {authForm}
          </>
        )}
      </section>
      </div>
      )}
      </div>

      {visibleTab === 'rooms' && <section className="lobby-features">
        <div>
          <strong>🎬 Senkron YouTube</strong>
          <span>YouTube'dan bulduğun videolar herkesin ekranında aynı anda oynar.</span>
        </div>
        <div>
          <strong>🎙️ Sesli & görüntülü</strong>
          <span>Tek tıkla mikrofon ya da kamera; tamamen tarayıcıda.</span>
        </div>
        <div>
          <strong>💬 Sohbet & sıra</strong>
          <span>Videoları sıraya ekleyin; sıradaki otomatik başlar.</span>
        </div>
      </section>}
      {authDialogOpen && (pendingRoom || goldEnabled) && (
        <div
          className="public-room-auth-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) closeAuthDialog()
          }}
        >
          <section className="public-room-auth-dialog" role="dialog" aria-modal="true" aria-labelledby="public-room-auth-title" aria-describedby="public-room-auth-description">
            <header className="direct-message-heading">
              <div>
                <p className="eyebrow">{pendingRoom ? 'ODAYA KATIL' : 'ALTIN CÜZDANI'}</p>
                <h2 id="public-room-auth-title">{pendingRoom ? 'Üyelik gerekli' : 'Üye hesabına giriş yap'}</h2>
              </div>
              <button type="button" className="ghost-button" onClick={closeAuthDialog}>Kapat</button>
            </header>
            <p className="public-room-auth-description" id="public-room-auth-description">
              {pendingRoom ? (
                <>
                  <strong>{pendingRoom.name}</strong> odasına katılmak için üye hesabınla giriş yap. Hesabın yoksa ücretsiz üye olabilir veya kurtarma kodunla şifreni yenileyebilirsin.
                </>
              ) : (
                <>Altın bakiyeni görmek ve altın almak için giriş yap. Hesabın yoksa ücretsiz üye olabilir veya kurtarma kodunla şifreni yenileyebilirsin.</>
              )}
            </p>
            {authForm}
          </section>
        </div>
      )}
    </main>
  )
}
