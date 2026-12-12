import { useEffect, useRef, useState, type FormEvent, type RefCallback } from 'react'
import {
  AUTH_TOKEN_KEY,
  ApiError,
  SocialActionCancelled,
  acceptFriendRequest,
  acceptRoomInvitation,
  changeUsername,
  changeAbout,
  changeAvatar,
  createGuestProfile,
  createRoom,
  deleteMyRoom,
  declineRoomInvitation,
  getCurrentAccount,
  getCallHistory,
  getDirectConversationSummaries,
  getFriends,
  getGroupRooms,
  getModerationAccess,
  getMyRooms,
  getOperationTariffs,
  getOwnedAvatars,
  getPublicRooms,
  getRoom,
  getRoomInvitations,
  getWallet,
  getWalletHistory,
  loginAccount,
  logoutAccount,
  removeFriend,
  registerAccount,
  recoverAccount,
  purchaseAvatar,
  sendFriendRequest,
  sendFriendPoke,
  startGoldCheckout,
  type Account,
  type Friend,
  type FriendCallHistory,
  type FriendRequest,
  type DirectMessage,
  type GoldPackage,
  type ModerationAccess,
  type RoomInfo,
  type RoomInvite,
  type RoomSummary,
  type RoomVoicePreview,
  type WalletOverview,
  type WalletTransaction,
} from '../lib/api'
import { AVATAR_OPTIONS, Avatar, DEFAULT_AVATAR_ID, avatarIdForDisplay, groupAvatars, useAvatarSettings } from '../lib/avatars'
import { useSocialFeatures } from './SocialFeaturesProvider'

type Props = {
  initialCode: string | null
  roomEntryBlocked: boolean
  onEnter: (code: string, name: string) => void
  unreadMessageSenders: string[]
  unreadMessageError: string | null
  unreadRoomChatCount: number
  onRestoreRoom: () => void
  notificationHostRef: RefCallback<HTMLDivElement>
}

const NAME_KEY = 'togetherly:name'
const PUBLIC_ROOM_THEMES: Record<string, { className: string; icon: string }> = {
  Dertleşme: { className: 'topic-support', icon: '☁' },
  İlişkiler: { className: 'topic-relationships', icon: '♡' },
  Müzik: { className: 'topic-music', icon: '♫' },
}

function ActionIcon({ name }: { name: 'edit' | 'save' | 'cancel' | 'logout' | 'message' | 'poke' | 'call' | 'delete' | 'mic' | 'headphones' | 'profile' | 'friends' | 'wallet' | 'gold' | 'rooms' }) {
  const paths = {
    edit: <><path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L8 18l-4 1 1-4Z" /></>,
    save: <path d="m5 12 4 4L19 6" />,
    cancel: <path d="M18 6 6 18M6 6l12 12" />,
    logout: <><path d="M10 17v2H5V5h5v2" /><path d="M14 8l4 4-4 4M8 12h10" /></>,
    message: <path d="M21 11.5a8.5 8.5 0 0 1-8.5 8.5 9 9 0 0 1-4-.9L3 21l1.9-5.5a9 9 0 0 1-.9-4A8.5 8.5 0 0 1 12.5 3a8.5 8.5 0 0 1 8.5 8.5Z" />,
    poke: <><path d="M8 12V5a2 2 0 0 1 4 0v5h3a4 4 0 0 1 4 4v2a5 5 0 0 1-5 5h-2a5 5 0 0 1-4-2l-3-4a2 2 0 0 1 3-3Z" /><path d="M16 3v3M20 6l-2 2" /></>,
    call: <path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6 19.8 19.8 0 0 1-3.1-8.6A2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7l.5 2.7a2 2 0 0 1-.6 1.8L7.7 9.5a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 1.8-.6l2.7.5a2 2 0 0 1 1.5 2.8Z" />,
    delete: <><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" /></>,
    mic: <><rect x="9" y="2" width="6" height="12" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v4M8 22h8" /></>,
    headphones: <><path d="M4 14v-2a8 8 0 0 1 16 0v2" /><rect x="3" y="13" width="4" height="7" rx="2" /><rect x="17" y="13" width="4" height="7" rx="2" /></>,
    profile: <><circle cx="12" cy="8" r="4" /><path d="M5 21a7 7 0 0 1 14 0" /></>,
    friends: <><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" /></>,
    wallet: <><rect x="3" y="6" width="18" height="15" rx="2" /><path d="M3 9h18M16 15h.01" /><path d="M6 6V4a1 1 0 0 1 1-1h12" /></>,
    gold: <><circle cx="12" cy="12" r="9" /><path d="M12 7v10m3-7.5c0-1.1-1.3-2-3-2s-3 .9-3 2 1.3 2 3 2 3 .9 3 2-1.3 2-3 2-3-.9-3-2" /></>,
    rooms: <><path d="M3 10 12 3l9 7" /><path d="M5 9v11h14V9M9 20v-6h6v6" /></>,
  }
  return <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{paths[name]}</svg>
}

function VoicePreview({ preview }: { preview: RoomVoicePreview }) {
  return (
    <div className="room-voice-preview">
      <small>{preview.voiceCount} seste · {preview.listenerCount} dinleyici</small>
      {preview.voiceMembers.length > 0 && (
        <div className="room-voice-members" aria-label="Sesteki kişiler">
          {preview.voiceMembers.map((member, index) => (
            <span className="room-voice-member" key={`${member.displayName}-${index}`}>
              <Avatar avatarId={member.avatarId} name={member.displayName} />
              <span>{member.displayName}</span>
            </span>
          ))}
        </div>
      )}
    </div>
  )
}

function WalletHistory({ id, labelledBy }: { id: string; labelledBy: string }) {
  const [history, setHistory] = useState<WalletTransaction[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    let cancelled = false
    getWalletHistory()
      .then((transactions) => { if (!cancelled) setHistory(transactions) })
      .catch((e: unknown) => { if (!cancelled) setError(e instanceof Error ? e.message : 'Altın geçmişi alınamadı.') })
    return () => { cancelled = true }
  }, [])
  return (
    <section id={id} role="tabpanel" aria-labelledby={labelledBy} className="wallet-history">
      <h3>Altın geçmişi</h3>
      {error ? <p className="form-error">{error}</p> : history === null ? (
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
  useEffect(() => {
    let cancelled = false
    getCallHistory()
      .then((records) => { if (!cancelled) setHistory(records) })
      .catch((e: unknown) => { if (!cancelled) setError(e instanceof Error ? e.message : 'Arama geçmişi alınamadı.') })
    return () => { cancelled = true }
  }, [])
  return (
    <section id="account-calls-panel" role="tabpanel" aria-labelledby="account-calls-tab">
      <div className="account-room-heading"><h3>Arama geçmişi</h3></div>
      {error ? <p className="form-error">{error}</p> : history === null ? (
        <p className="account-empty">Yükleniyor…</p>
      ) : history.length === 0 ? (
        <p className="account-empty">Henüz arama geçmişi yok.</p>
      ) : (
        <ul className="wallet-history-list">
          {history.map((item) => (
            <li key={item.id}>
              <span>{item.friendName}<small>{new Date(item.createdAt).toLocaleString('tr-TR')}</small></span>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

export function Lobby({ initialCode, roomEntryBlocked, onEnter, unreadMessageSenders, unreadMessageError, unreadRoomChatCount, onRestoreRoom, notificationHostRef }: Props) {
  const { features: socialFeatures, error: socialFeaturesError, refresh: refreshSocialFeatures } = useSocialFeatures()
  const { removed: removedAvatars, customAvatars, error: avatarSettingsError } = useAvatarSettings()
  const [activeTab, setActiveTab] = useState<'rooms' | 'messages' | 'profile'>('rooms')
  const [profileSubtab, setProfileSubtab] = useState<'profile' | 'friends' | 'wallet' | 'calls' | 'gold-history'>('profile')
  const [roomSection, setRoomSection] = useState<'public' | 'private'>('public')
  const [name, setName] = useState(() => localStorage.getItem(NAME_KEY) ?? '')
  const [code, setCode] = useState(initialCode ?? '')
  const [invited, setInvited] = useState<RoomInfo | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [account, setAccount] = useState<Account | null>(null)
  const [moderationAccess, setModerationAccess] = useState<ModerationAccess | null>(null)
  const [accountLoading, setAccountLoading] = useState(() => Boolean(localStorage.getItem(AUTH_TOKEN_KEY)))
  const [accountMode, setAccountMode] = useState<'login' | 'register' | 'recover'>('register')
  const [authDialogOpen, setAuthDialogOpen] = useState(false)
  const [pendingPublicRoom, setPendingPublicRoom] = useState<RoomSummary | null>(null)
  const pendingPublicRoomRef = useRef<RoomSummary | null>(null)
  const [focusGoldWallet, setFocusGoldWallet] = useState(false)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [recoveryCode, setRecoveryCode] = useState('')
  const [authMessage, setAuthMessage] = useState<string | null>(null)
  const [accountName, setAccountName] = useState('')
  const [newUsername, setNewUsername] = useState('')
  const [editingUsername, setEditingUsername] = useState(false)
  const [roomName, setRoomName] = useState('')
  const [createType, setCreateType] = useState<'open' | 'oneToOne'>('open')
  const [publicSeatCount, setPublicSeatCount] = useState(10)
  const [selectedFriendId, setSelectedFriendId] = useState('')
  const [showCreateForm, setShowCreateForm] = useState(false)
  const [authError, setAuthError] = useState<string | null>(null)
  const [authBusy, setAuthBusy] = useState(false)
  const [ownedRooms, setOwnedRooms] = useState<RoomSummary[]>([])
  const [roomAction, setRoomAction] = useState<string | null>(null)
  const [publicRooms, setPublicRooms] = useState<RoomSummary[]>([])
  const [groupRooms, setGroupRooms] = useState<RoomSummary[]>([])
  const [roomInvitations, setRoomInvitations] = useState<RoomInvite[]>([])
  const [friends, setFriends] = useState<Friend[]>([])
  const [messageSummaries, setMessageSummaries] = useState<{ accountId: string; messages: Record<string, DirectMessage> } | null>(null)
  const [messageListError, setMessageListError] = useState<string | null>(null)
  const [incomingRequests, setIncomingRequests] = useState<FriendRequest[]>([])
  const [outgoingRequests, setOutgoingRequests] = useState<FriendRequest[]>([])
  const [friendUsername, setFriendUsername] = useState('')
  const [socialError, setSocialError] = useState<string | null>(null)
  const [socialMessage, setSocialMessage] = useState<string | null>(null)
  const [socialBusy, setSocialBusy] = useState<string | null>(null)
  const [avatarBusy, setAvatarBusy] = useState(false)
  const [avatarError, setAvatarError] = useState<string | null>(null)
  const [avatarDialogOpen, setAvatarDialogOpen] = useState(false)
  const [ownedAvatars, setOwnedAvatars] = useState<Record<string, number> | null>(null)
  const avatarDialogRef = useRef<HTMLDialogElement>(null)
  const [aboutDraft, setAboutDraft] = useState('')
  const [editingAbout, setEditingAbout] = useState(false)
  const [aboutBusy, setAboutBusy] = useState(false)
  const [aboutError, setAboutError] = useState<string | null>(null)
  const [walletOverview, setWalletOverview] = useState<WalletOverview | null>(null)
  const [walletAccountId, setWalletAccountId] = useState<string | null>(null)
  const [walletError, setWalletError] = useState<string | null>(null)
  const [selectedGoldPackage, setSelectedGoldPackage] = useState<GoldPackage | null>(null)
  const [checkoutBusy, setCheckoutBusy] = useState(false)
  const [buyer, setBuyer] = useState({ firstName: '', lastName: '', identityNumber: '', phone: '', address: '', city: '' })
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
          setName((currentName) => currentName || currentAccount.displayName)
          try {
            const [rooms, friendOverview, invites] = await Promise.all([getMyRooms(), getFriends(), getRoomInvitations()])
            if (cancelled) return
            setOwnedRooms(rooms)
            setFriends(friendOverview.friends)
            setIncomingRequests(friendOverview.incomingRequests)
            setOutgoingRequests(friendOverview.outgoingRequests)
            setRoomInvitations(invites)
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
            setAboutDraft('')
            setOwnedRooms([])
            setFriends([])
            setIncomingRequests([])
            setOutgoingRequests([])
            setRoomInvitations([])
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
    if (new URLSearchParams(location.search).has('odeme'))
      history.replaceState(null, '', location.pathname)
  }, [])

  const accountId = account?.id
  const isGuestAccount = account?.isGuest ?? false
  const unreadMessageCount = unreadMessageSenders.length
  const latestMessages = messageSummaries && messageSummaries.accountId === accountId ? messageSummaries.messages : {}
  useEffect(() => {
    const dialog = avatarDialogRef.current
    if (!dialog) return
    if (avatarDialogOpen && !dialog.open) dialog.showModal()
    if (!avatarDialogOpen && dialog.open) dialog.close()
  }, [avatarDialogOpen, activeTab, profileSubtab, accountId])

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
    let cancelled = false
    if (!accountId || isGuestAccount) return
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
  }, [accountId, isGuestAccount])
  useEffect(() => {
    const handleBalance = (event: Event) => {
      const balance = (event as CustomEvent<unknown>).detail
      if (typeof balance !== 'number') return
      setAccount((current) => current ? { ...current, goldBalance: balance } : current)
      setWalletOverview((current) => current ? { ...current, balance } : current)
    }
    window.addEventListener('togetherly:wallet-balance-changed', handleBalance)
    return () => window.removeEventListener('togetherly:wallet-balance-changed', handleBalance)
  }, [])

  useEffect(() => {
    if (!focusGoldWallet || activeTab !== 'profile') return
    const frame = window.requestAnimationFrame(() => {
      document.getElementById('gold-wallet-card')?.scrollIntoView({ behavior: 'smooth', block: 'center' })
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
  }, [])

  useEffect(() => {
    let cancelled = false
    let timer = 0
    const refresh = () => {
      getGroupRooms()
        .then((rooms) => { if (!cancelled) setGroupRooms(rooms) })
        .catch((error: unknown) => { if (!cancelled) setError(error instanceof Error ? error.message : 'Odalar alınamadı.') })
        .finally(() => { if (!cancelled) timer = window.setTimeout(refresh, 10000) })
    }
    void refresh()
    return () => { cancelled = true; window.clearTimeout(timer) }
  }, [])

  useEffect(() => {
    if (!accountId) return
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
  }, [accountId])

  useEffect(() => {
    const handleNotificationsUpdated = (event: Event) => {
      const update = (event as CustomEvent<{
        friends: Friend[]
        incomingRequests: FriendRequest[]
        outgoingRequests: FriendRequest[]
        roomInvitations: RoomInvite[]
      }>).detail
      if (!update) return
      setFriends(update.friends)
      setIncomingRequests(update.incomingRequests)
      setOutgoingRequests(update.outgoingRequests)
      setRoomInvitations(update.roomInvitations)
    }
    window.addEventListener('togetherly:notifications-updated', handleNotificationsUpdated)
    return () => window.removeEventListener('togetherly:notifications-updated', handleNotificationsUpdated)
  }, [])

  const remember = () => {
    const clean = name.trim()
    localStorage.setItem(NAME_KEY, clean)
    return clean
  }

  const refreshSocial = async () => {
    const [friendOverview, invites] = await Promise.all([getFriends(), getRoomInvitations()])
    setFriends(friendOverview.friends)
    setIncomingRequests(friendOverview.incomingRequests)
    setOutgoingRequests(friendOverview.outgoingRequests)
    setRoomInvitations(invites)
  }

  const acceptRoomInvite = async (invite: RoomInvite) => {
    if (!account) return
    if (roomEntryBlocked) { setSocialError('Arama devam ederken odalara katılamazsın.'); return }
    setRoomAction(invite.roomId)
    setSocialError(null)
    try {
      if (invite.requiresAcceptance) await acceptRoomInvitation(invite.roomId)
      onEnter(invite.joinCode, account.displayName)
    } catch (e) {
      setSocialError(e instanceof Error ? e.message : 'Oda daveti kabul edilemedi.')
    } finally {
      setRoomAction(null)
    }
  }

  const declineRoomInvite = async (invite: RoomInvite) => {
    setRoomAction(invite.roomId)
    setSocialError(null)
    try {
      await declineRoomInvitation(invite.roomId)
      await refreshSocial()
    } catch (e) {
      setSocialError(e instanceof Error ? e.message : 'Oda daveti reddedilemedi.')
    } finally {
      setRoomAction(null)
    }
  }

  const ensureGuestProfile = async (displayName: string): Promise<Account> => {
    if (account) {
      if (!account.usernameUnique) throw new Error('Kullanıcı adını değiştirip tekrar dene.')
      return account
    }
    const result = await createGuestProfile(displayName)
    localStorage.setItem(AUTH_TOKEN_KEY, result.token)
    window.dispatchEvent(new Event('togetherly:session-changed'))
    localStorage.setItem(NAME_KEY, result.account.displayName)
    setAccount(result.account)
    setAboutDraft(result.account.about ?? '')
    setName(result.account.displayName)
    setOwnedRooms([])
    try {
      await refreshSocial()
    } catch (e) {
      setSocialError(e instanceof Error ? e.message : 'Arkadaş bilgileri alınamadı.')
    }
    return result.account
  }

  const run = async (action: () => Promise<void>) => {
    setError(null)
    if (roomEntryBlocked) return setError('Arama devam ederken odalara katılamazsın.')
    if (!name.trim()) return setError('Önce kullanıcı adını yaz.')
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
    pendingPublicRoomRef.current = null
    setPendingPublicRoom(null)
    setAccountMode(mode)
    setPassword('')
    setRecoveryCode('')
    setAuthError(null)
    setAuthMessage(null)
    setAuthDialogOpen(true)
  }

  const openGoldWallet = () => {
    setActiveTab('profile')
    setFocusGoldWallet(true)
  }

  const requestPublicRoomJoin = (room: RoomSummary) => {
    if (roomEntryBlocked) { setError('Arama devam ederken odalara katılamazsın.'); return }
    if (!account || account.isGuest) {
      pendingPublicRoomRef.current = room
      setPendingPublicRoom(room)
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
      .then((publicRoom) => onEnter(publicRoom.joinCode, account.displayName))
      .catch((e: unknown) => setError(e instanceof Error ? e.message : 'Public odaya katılınamadı.'))
      .finally(() => setBusy(false))
  }

  const requestGroupRoomJoin = (room: RoomSummary) => {
    void run(async () => {
      const profile = await ensureGuestProfile(account?.displayName ?? remember())
      const target = await getRoom(room.joinCode)
      onEnter(target.joinCode, profile.displayName)
    })
  }

  const create = (e?: FormEvent) => {
    e?.preventDefault()
    void run(async () => {
      if (createType === 'oneToOne' && !selectedFriendId) throw new Error('Özel oda için arkadaşlarından birini seç.')
      if (createType === 'open' && (!Number.isInteger(publicSeatCount) || publicSeatCount < 2 || publicSeatCount > 20))
        throw new Error('Ses koltuğu sayısı 2 ile 20 arasında olmalı.')
      const options = createType === 'open'
        ? { isPublic: true, publicSeatCount, publicSeatsRequired: true }
        : { isOneToOne: true, invitedFriendAccountId: selectedFriendId }
      const hostName = remember()
      const cleanName = roomName.trim() || undefined
      const key = JSON.stringify({ hostName, cleanName, options })
      const storageKey = `togetherly:room-creation:${account?.id ?? 'anonymous'}`
      const saved = localStorage.getItem(storageKey)
      const pending: { key: string; id: string; price: number } | null = saved ? JSON.parse(saved) : null
      if (pending && pending.key !== key)
        throw new Error('Önce sonucu belirsiz önceki oda oluşturma işlemini aynı bilgilerle tekrar dene.')
      const { roomCreation } = await getOperationTariffs()
      const price = pending?.price ?? roomCreation
      if (price > 0 && !window.confirm(`Oda oluşturmak ${price} altın. Devam edilsin mi?`)) return
      let operation = pending
      if (price > 0 && !operation) {
        if (!globalThis.crypto?.randomUUID) throw new Error('Oda oluşturmak için HTTPS gerekli.')
        operation = { key, id: crypto.randomUUID(), price }
        localStorage.setItem(storageKey, JSON.stringify(operation))
      }
      let room
      try {
        room = await createRoom(hostName, cleanName, { ...options, expectedPrice: price, operationId: operation?.id })
      } catch (error) {
        if (error instanceof ApiError && [400, 403, 409].includes(error.status)) localStorage.removeItem(storageKey)
        throw error
      }
      localStorage.removeItem(storageKey)
      void getWallet().then(({ balance }) => window.dispatchEvent(new CustomEvent('togetherly:wallet-balance-changed', { detail: balance })))
        .catch((e: unknown) => setSocialError(e instanceof Error ? e.message : 'Bakiye güncellenemedi.'))
      onEnter(room.joinCode, name.trim())
    })
  }

  const join = (e?: FormEvent) => {
    e?.preventDefault()
    void run(async () => {
      const clean = code.trim().replace(/[^a-zA-Z0-9]/g, '').toUpperCase()
      if (clean.length < 6 || clean.length > 8) throw new Error('Davet kodu 6-8 karakter olmalı.')
      const room = await getRoom(clean)
      const profile = await ensureGuestProfile(remember())
      onEnter(room.joinCode, profile.displayName)
    })
  }

  const startGuestProfile = () => {
    setAuthError(null)
    setAuthBusy(true)
    void ensureGuestProfile(remember())
      .catch((e: unknown) => setAuthError(e instanceof Error ? e.message : 'Misafir profili oluşturulamadı.'))
      .finally(() => setAuthBusy(false))
  }

  const updateUsername = (e: FormEvent) => {
    e.preventDefault()
    setSocialError(null)
    setSocialMessage(null)
    setSocialBusy('username')
    void changeUsername(newUsername)
      .then((updated) => {
        setAccount(updated)
        setName(updated.displayName)
        localStorage.setItem(NAME_KEY, updated.displayName)
        setNewUsername(updated.displayName)
        setEditingUsername(false)
        setSocialMessage('Kullanıcı adın güncellendi.')
      })
      .catch((e: unknown) => setSocialError(e instanceof Error ? e.message : 'Kullanıcı adı değiştirilemedi.'))
      .finally(() => setSocialBusy(null))
  }

  const selectAvatar = async (avatarId: string) => {
    if (!account || avatarBusy || account.avatarId === avatarId) return
    setAvatarBusy(true)
    setAvatarError(null)
    try {
      const option = AVATAR_OPTIONS.find((item) => item.id === avatarId)
      if (option?.shape === 'featured' && !(avatarId in (ownedAvatars ?? {}))) {
        if (account.isGuest) throw new Error('Avatar satın almak için üye olmalısın.')
        if (!window.confirm(`${option.name} avatarını 10 altına almak istiyor musun?`)) return
        const result = await purchaseAvatar(avatarId)
        setOwnedAvatars(result.owned ?? {})
        setAccount((current) => current?.id === account.id ? { ...current, goldBalance: result.balance } : current)
        setWalletOverview((current) => current ? { ...current, balance: result.balance } : current)
        window.dispatchEvent(new CustomEvent('togetherly:wallet-balance-changed', { detail: result.balance }))
      }
      const updated = await changeAvatar(avatarId)
      setAccount(updated)
      window.dispatchEvent(new CustomEvent('togetherly:avatar-changed', {
        detail: { avatarId: updated.avatarId },
      }))
      const ownership = await getOwnedAvatars()
      setOwnedAvatars(ownership.owned ?? {})
    } catch (e) {
      setAvatarError(e instanceof Error ? e.message : 'Avatar kaydedilemedi.')
    } finally {
      setAvatarBusy(false)
    }
  }

  const renderAvatarChoice = (option: { id: string; name: string; shape?: string }, selectedAvatarId: string | null | undefined) => {
    const selected = avatarIdForDisplay(selectedAvatarId, account?.displayName ?? '') === option.id
    const paid = option.shape === 'featured' && !(option.id in (ownedAvatars ?? {}))
    return (
      <button
        key={option.id}
        type="button"
        aria-pressed={selected}
        aria-label={`${option.name} avatarı${paid ? ', 10 altın' : ''}`}
        className={`avatar-choice${selected ? ' selected' : ''}${option.shape === 'featured' ? ' featured-avatar-choice' : ''}`}
        disabled={avatarBusy || !!avatarSettingsError || !ownedAvatars}
        onClick={() => void selectAvatar(option.id)}
      >
        <Avatar avatarId={option.id} name={option.name} />
        <span>{option.name}</span>
        {paid && <strong>10 altın</strong>}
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
    if (!selectedGoldPackage) return
    setWalletError(null)
    setCheckoutBusy(true)
    void startGoldCheckout({ packageId: selectedGoldPackage.id, ...buyer })
      .then(({ paymentUrl }) => { window.location.assign(paymentUrl) })
      .catch((e: unknown) => setWalletError(e instanceof Error ? e.message : 'Ödeme başlatılamadı.'))
      .finally(() => setCheckoutBusy(false))
  }

  const authenticate = (e: FormEvent) => {
    e.preventDefault()
    setAuthError(null)
    setAuthMessage(null)
    setAuthBusy(true)
    if (accountMode === 'recover') {
      void recoverAccount(recoveryCode.trim(), password)
        .then(({ email: accountEmail }) => {
          setEmail(accountEmail)
          setRecoveryCode('')
          setPassword('')
          setAccountMode('login')
          setAuthMessage('Şifren güncellendi. Yeni şifrenle giriş yapabilirsin.')
        })
        .catch((e: unknown) => setAuthError(e instanceof Error ? e.message : 'Hesap kurtarılamadı.'))
        .finally(() => setAuthBusy(false))
      return
    }
    const action = accountMode === 'register'
      ? registerAccount(email, password, accountName)
      : loginAccount(email, password)
    void action
      .then(async (result) => {
        localStorage.setItem(AUTH_TOKEN_KEY, result.token)
        window.dispatchEvent(new Event('togetherly:session-changed'))
        localStorage.setItem(NAME_KEY, result.account.displayName)
        setAccount(result.account)
        setAboutDraft(result.account.about ?? '')
        setNewUsername(result.account.usernameUnique ? '' : result.account.displayName)
        setName(result.account.displayName)
        setPassword('')
        const targetRoom = pendingPublicRoomRef.current
        if (targetRoom) {
          try {
            const publicRoom = await getRoom(targetRoom.joinCode)
            pendingPublicRoomRef.current = null
            setPendingPublicRoom(null)
            setAuthDialogOpen(false)
            onEnter(publicRoom.joinCode, result.account.displayName)
            return
          } catch (e) {
            pendingPublicRoomRef.current = null
            setError(e instanceof Error ? e.message : 'Public odaya katılınamadı.')
            setPendingPublicRoom(null)
            setAuthDialogOpen(false)
          }
        }
        setAuthDialogOpen(false)
        try {
          setOwnedRooms(await getMyRooms())
          await refreshSocial()
        } catch (e) {
          setSocialError(e instanceof Error ? e.message : 'Hesap bilgileri alınamadı.')
        }
      })
      .catch((e: unknown) => setAuthError(e instanceof Error ? e.message : 'Hesap işlemi başarısız oldu.'))
      .finally(() => setAuthBusy(false))
  }

  const closeAuthDialog = () => {
    pendingPublicRoomRef.current = null
    setAuthDialogOpen(false)
    setPendingPublicRoom(null)
    setAuthError(null)
    setAuthMessage(null)
  }

  useEffect(() => {
    if (!authDialogOpen) return
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        pendingPublicRoomRef.current = null
        setAuthDialogOpen(false)
        setPendingPublicRoom(null)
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
        setAboutDraft('')
        setEditingUsername(false)
        setEditingAbout(false)
        setModerationAccess(null)
        setOwnedRooms([])
        setFriends([])
        setIncomingRequests([])
        setOutgoingRequests([])
        setRoomInvitations([])
      })
  }

  const addFriend = (e: FormEvent) => {
    e.preventDefault()
    setSocialError(null)
    setSocialMessage(null)
    setSocialBusy('friend')
    void sendFriendRequest(friendUsername)
      .then(async (result) => {
        setFriendUsername('')
        setSocialMessage(result.accepted ? 'Arkadaşlık isteği karşılıklıydı; artık arkadaşsınız.' : 'Arkadaşlık isteği gönderildi.')
        await refreshSocial()
      })
      .catch((e: unknown) => { if (!(e instanceof SocialActionCancelled)) setSocialError(e instanceof Error ? e.message : 'İstek gönderilemedi.') })
      .finally(() => setSocialBusy(null))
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
      setSocialMessage(`${friend.displayName} dürtüldü.`)
    } catch (e) {
      if (!(e instanceof SocialActionCancelled)) setSocialError(e instanceof Error ? e.message : 'Dürtme gönderilemedi.')
    } finally {
      setSocialBusy(null)
    }
  }

  const removeRoom = async (room: RoomSummary) => {
    if (!window.confirm(`“${room.name}” odası ve oda sırası silinsin mi?`)) return
    setRoomAction(room.id)
    setAuthError(null)
    try {
      await deleteMyRoom(room.id)
      setOwnedRooms((rooms) => rooms.filter((item) => item.id !== room.id))
    } catch (e) {
      setAuthError(e instanceof Error ? e.message : 'Oda silinemedi.')
    } finally {
      setRoomAction(null)
    }
  }

  const authForm = (
    <>
      <form className="account-form" onSubmit={authenticate}>
        {accountMode === 'register' && (
          <label>
            Kullanıcı adın (benzersiz)
            <input value={accountName} maxLength={30} minLength={2} required onChange={(e) => setAccountName(e.target.value)} placeholder="ör. Ayşe" />
          </label>
        )}
        {accountMode === 'recover' ? (
          <label>Kurtarma kodu          <input autoFocus={authDialogOpen} autoComplete="off" value={recoveryCode} required onChange={(e) => setRecoveryCode(e.target.value)} /></label>
        ) : (
          <label>
            E-posta
            <input autoFocus={authDialogOpen} type="email" autoComplete="email" value={email} required onChange={(e) => setEmail(e.target.value)} placeholder="ornek@mail.com" />
          </label>
        )}
        <label>
          {accountMode === 'recover' ? 'Yeni şifre' : 'Şifre'}
          <input type="password" autoComplete={accountMode === 'login' ? 'current-password' : 'new-password'} value={password} minLength={accountMode === 'login' ? undefined : 10} maxLength={128} required onChange={(e) => setPassword(e.target.value)} placeholder={accountMode === 'login' ? 'Şifren' : 'En az 10 karakter'} />
        </label>
        <button className="primary-button" disabled={authBusy}>
          {authBusy ? 'Bekle…' : accountMode === 'register' ? 'Ücretsiz üye ol' : accountMode === 'recover' ? 'Şifreyi yenile' : 'Giriş yap'}
        </button>
      </form>
      <button className="link-button" onClick={() => { setAccountMode(accountMode === 'register' ? 'login' : 'register'); setAuthError(null); setAuthMessage(null); setPassword(''); setRecoveryCode('') }}>
        {accountMode === 'register' ? 'Zaten üye misin? Giriş yap' : 'Hesabın yok mu? Üye ol'}
      </button>
      {accountMode !== 'recover' && <button className="link-button" onClick={() => { setAccountMode('recover'); setAuthError(null); setAuthMessage(null); setPassword('') }}>Kurtarma kodum var</button>}
      {accountMode === 'recover' && <button className="link-button" onClick={() => { setAccountMode('login'); setAuthError(null); setPassword(''); setRecoveryCode('') }}>Girişe dön</button>}
      {authMessage && <p className="social-message">{authMessage}</p>}
      {authError && <p className="form-error">{authError}</p>}
    </>
  )

  const currentAvatarId = account ? avatarIdForDisplay(account.avatarId, account.displayName) : DEFAULT_AVATAR_ID
  const avatarGroups = groupAvatars(currentAvatarId, ownedAvatars ?? {}, removedAvatars ?? {}, customAvatars)

  return (
    <main className="lobby">
      <header className="lobby-topbar">
        <div className="lobby-brand">
          <span className="brand-mark">◒</span> GatherMates
        </div>
        <div className="lobby-topbar-actions">
          <div className="notification-host" ref={notificationHostRef} />
          <div className={`lobby-gold-chip${account && !account.isGuest ? '' : ' lobby-gold-chip-guest'}`} aria-live="polite">
            <span aria-hidden="true">🪙</span>
            {accountLoading ? (
              <span>Yükleniyor…</span>
            ) : account && !account.isGuest ? (
              <>
                <strong>{walletAccountId === account.id ? walletOverview?.balance ?? account.goldBalance ?? 0 : account.goldBalance ?? 0}</strong>
                <span>altın</span>
              </>
            ) : (
              <span>Altın bakiyesi üyeler için</span>
            )}
            {accountLoading ? (
              <button type="button" className="secondary-button lobby-gold-action" disabled>…</button>
            ) : account && !account.isGuest ? (
              <button type="button" className="secondary-button lobby-gold-action" onClick={openGoldWallet}>Altın al</button>
            ) : (
              <button type="button" className="secondary-button lobby-gold-action" onClick={() => openAuthDialog(account?.isGuest ? 'register' : 'login')}>
                {account?.isGuest ? 'Üye ol' : 'Giriş / Üye ol'}
              </button>
            )}
          </div>
        </div>
      </header>
      <nav className="lobby-tabs" role="tablist" aria-label="Ana gezinme">
        <button
          id="rooms-tab"
          className={`lobby-tab${activeTab === 'rooms' ? ' active' : ''}`}
          role="tab"
          aria-selected={activeTab === 'rooms'}
          aria-controls="rooms-panel"
          aria-label="Odalar"
          title="Odalar"
          onClick={() => setActiveTab('rooms')}
        >
          <ActionIcon name="rooms" />
        </button>
        <button
          id="messages-tab"
          className={`lobby-tab${activeTab === 'messages' ? ' active' : ''}`}
          role="tab"
          aria-selected={activeTab === 'messages'}
          aria-controls="messages-panel"
          aria-label={`Mesajlar${unreadMessageCount > 0 ? `, ${unreadMessageCount} farklı kişiden yeni mesaj` : ''}${unreadRoomChatCount > 0 ? `, odada ${unreadRoomChatCount} yeni mesaj` : ''}`}
          title="Mesajlar"
          onClick={() => setActiveTab('messages')}
        >
          <ActionIcon name="message" />
          {(unreadMessageCount > 0 || unreadRoomChatCount > 0) && (
            <span className="lobby-tab-count">{unreadRoomChatCount > 0
              ? `${unreadRoomChatCount} oda${unreadMessageCount > 0 ? ` · ${unreadMessageCount} kişi` : ''}`
              : unreadMessageCount}</span>
          )}
        </button>
        <button
          id="profile-tab"
          className={`lobby-tab${activeTab === 'profile' ? ' active' : ''}`}
          role="tab"
          aria-selected={activeTab === 'profile'}
          aria-controls="profile-panel"
          aria-label="Profilim"
          title="Profilim"
          onClick={() => setActiveTab('profile')}
        >
          <ActionIcon name="profile" />
        </button>
      </nav>
      <div className={`lobby-content${activeTab === 'rooms' && roomSection === 'private' ? ' private-rooms-content' : ''}`}>
      {activeTab === 'rooms' ? (
      <div id="rooms-panel" role="tabpanel" aria-labelledby="rooms-tab">
      <nav className="room-section-tabs" role="tablist" aria-label="Oda türü">
        <button
          className={roomSection === 'public' ? 'active' : ''}
          role="tab"
          aria-selected={roomSection === 'public'}
          onClick={() => setRoomSection('public')}
        >
          Public Odalar
        </button>
        <button
          className={roomSection === 'private' ? 'active' : ''}
          role="tab"
          aria-selected={roomSection === 'private'}
          onClick={() => setRoomSection('private')}
        >
          Özel Odalar
        </button>
      </nav>

      {invited && (
        <section className="lobby-card room-invitation-card">
          <p className="eyebrow">DAVET EDİLDİN</p>
          <h1>{invited.name}</h1>
          <p className="lobby-sub">Odaya katılmak için davet bağlantısını kullan.</p>
          {!account && (
            <label className="room-guest-name">
              Kullanıcı adın
              <input value={name} maxLength={30} onChange={(e) => setName(e.target.value)} placeholder="ör. Ayşe" />
            </label>
          )}
          <button className="primary-button big" disabled={busy || accountLoading || Boolean(account && !account.usernameUnique)} onClick={() => void join()}>
            {busy ? 'Bekle…' : 'Odaya katıl →'}
          </button>
          <button className="link-button" onClick={() => { setInvited(null); history.replaceState(null, '', '/') }}>
            Daveti kapat
          </button>
        </section>
      )}

      {roomSection === 'public' ? (
        <>
          <section className="public-rooms-card">
            <div className="public-rooms-heading">
              <div>
                <p className="eyebrow">HERKESE AÇIK</p>
                <h2>Public odalar</h2>
              </div>
              <span>{publicRooms.length}</span>
            </div>
            {publicRooms.length === 0 ? (
              <p className="account-empty">Public odalar yükleniyor…</p>
            ) : (
              <div className="public-room-list">
                {publicRooms.map((room) => (
                  <article className={`public-room ${PUBLIC_ROOM_THEMES[room.category ?? '']?.className ?? 'topic-default'}`} key={room.id}>
                    <div className="public-room-icon" aria-hidden="true">
                      {PUBLIC_ROOM_THEMES[room.category ?? '']?.icon ?? '☻'}
                    </div>
                    <div className="public-room-info">
                      <small className="public-room-category">{room.category ?? 'Topluluk'}</small>
                      <strong>{room.name}</strong>
                      <span className="public-room-count">
                        <i aria-hidden="true" />
                        {room.memberCount ?? 0} kişi içeride
                      </span>
                      <VoicePreview preview={room} />
                    </div>
                    <button
                      className="secondary-button public-room-join"
                      disabled={busy || accountLoading || Boolean(account && !account.isGuest && !account.usernameUnique)}
                      onClick={() => requestPublicRoomJoin(room)}
                    >
                      Katıl
                    </button>
                  </article>
                ))}
              </div>
            )}
          </section>
          {!account && !accountLoading && (
            <label className="room-guest-name">
              Kullanıcı adın
              <input value={name} maxLength={30} onChange={(e) => setName(e.target.value)} placeholder="ör. Ayşe" />
            </label>
          )}
          <form onSubmit={join} className="join-row lobby-join-row">
            <span>Davet koduyla katıl</span>
            <div>
              <input value={code} autoCapitalize="characters" maxLength={8} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="Oda kodu" />
              <button className="secondary-button" disabled={busy || accountLoading || Boolean(account && !account.usernameUnique)}>
                Katıl
              </button>
            </div>
          </form>
          {error && <p className="form-error">{error}</p>}
        </>
      ) : (
        <>
          <section className="room-actions-card" aria-label="Özel oda oluştur">
            <button
              type="button"
              className="room-create-trigger"
              aria-expanded={showCreateForm}
              onClick={() => {
                setShowCreateForm((open) => !open)
                setError(null)
              }}
            >
              <span className="room-create-plus" aria-hidden="true">+</span>
              <span>Oda Oluştur</span>
            </button>
            {showCreateForm && (
              <div className="room-create-form">
                {account && !account.isGuest && account.usernameUnique ? (
                  <form onSubmit={create} className="room-create-fields room-create-fields-stacked">
                    <label>
                      Oda türü
                      <select value={createType} onChange={(event) => setCreateType(event.target.value as 'open' | 'oneToOne')}>
                        <option value="open">Herkese açık oda</option>
                        <option value="oneToOne">Tek arkadaşla özel oda</option>
                      </select>
                    </label>
                    {createType === 'oneToOne' && (
                      <label>
                        Davet edilecek arkadaş
                        <select value={selectedFriendId} onChange={(event) => setSelectedFriendId(event.target.value)} required>
                          <option value="">Arkadaş seç</option>
                          {friends.map((friend) => <option key={friend.id} value={friend.id}>{friend.displayName}</option>)}
                        </select>
                      </label>
                    )}
                    {createType === 'open' && (
                      <label>
                        Ses koltuğu sayısı
                        <input
                          type="number"
                          min="2"
                          max="20"
                          required
                          value={publicSeatCount}
                          onChange={(event) => setPublicSeatCount(Number(event.target.value))}
                        />
                      </label>
                    )}
                    <label>
                      Oda adı <span>(isteğe bağlı)</span>
                      <input value={roomName} maxLength={60} onChange={(e) => setRoomName(e.target.value)} placeholder="ör. Cuma film gecesi" />
                    </label>
                    <p className="room-create-note">
                      {createType === 'open'
                        ? 'Herkes Özel Odalar sekmesinden katılabilir. Günlük ücretsiz haklardan sonraki ücretler yönetim tarafından belirlenir.'
                        : 'Yalnızca sen ve seçtiğin arkadaşın katılabilir; başka davetler ve oda bağlantıları kabul edilmez.'}
                    </p>
                    <button className="primary-button" disabled={busy || accountLoading || (createType === 'oneToOne' && friends.length === 0)}>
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
              </div>
            )}
          </section>
          {account && roomInvitations.length > 0 && (
            <section className="account-card">
              <div className="account-room-heading">
                <h3>Oda davetlerin</h3>
                <span>{roomInvitations.length}</span>
              </div>
              <div className="owned-room-list">
                {roomInvitations.map((invite) => (
                  <article className="owned-room" key={invite.roomId}>
                    <div className="owned-room-info">
                      <strong>{invite.roomName}</strong>
                      <small>{invite.invitedBy} davet etti</small>
                      {invite.voicePreview && <VoicePreview preview={invite.voicePreview} />}
                    </div>
                    <button className="secondary-button" disabled={!account.usernameUnique || roomAction !== null} onClick={() => void acceptRoomInvite(invite)}>
                      {roomAction === invite.roomId ? 'Bekle…' : invite.requiresAcceptance ? 'Kabul et' : 'Katıl'}
                    </button>
                    {invite.requiresAcceptance && (
                      <button className="ghost-button" disabled={roomAction !== null} onClick={() => void declineRoomInvite(invite)}>
                        Reddet
                      </button>
                    )}
                  </article>
                ))}
              </div>
            </section>
          )}
          {!account && !accountLoading && (
            <label className="room-guest-name">Kullanıcı adın
              <input value={name} maxLength={30} onChange={(event) => setName(event.target.value)} placeholder="ör. Ayşe" />
            </label>
          )}
          {(
            <section className="private-rooms-section">
              <div className="account-room-heading">
                <h3>Özel odalar</h3>
                <span>{ownedRooms.filter((room) => !room.isPublic).length + groupRooms.length}</span>
              </div>
              {ownedRooms.filter((room) => !room.isPublic).length === 0 && groupRooms.length === 0 ? (
                <p className="account-empty">
                  {account?.isGuest ? 'Davet edildiğin özel odalar burada görünür.' : 'Henüz açık oda yok.'}
                </p>
              ) : (
                <div className="private-room-list">
                  {[...groupRooms, ...ownedRooms.filter((room) => !room.isPublic)].map((room) => {
                    const participants = room.participants ?? []
                    const owner = participants.find((member) => member.isOwner)
                    const others = participants.filter((member) => !member.isOwner)
                    return <article className="private-room-card" key={room.id}>
                      <div className="private-room-heading">
                        <h3>{room.name}</h3>
                        <div className="private-room-counts">
                          <span title="Seste" aria-label={`${room.voiceCount} seste`}><ActionIcon name="mic" />{room.voiceCount}</span>
                          <span title="Dinleyici" aria-label={`${room.listenerCount} dinleyici`}><ActionIcon name="headphones" />{room.listenerCount}</span>
                        </div>
                      </div>
                      {owner && <div className="private-room-owner" aria-label={`Oda kurucusu: ${owner.displayName}`}>
                        <Avatar avatarId={owner.avatarId} name={owner.displayName} />
                        <strong>{owner.displayName}</strong>
                      </div>}
                      {others.length > 0 && <div className="private-room-members" aria-label="Sesteki diğer kişiler">
                        {others.map((member, index) => <div className="private-room-member" key={`${member.displayName}-${index}`}>
                          <Avatar avatarId={member.avatarId} name={member.displayName} />
                          <span title={member.displayName}>{member.displayName}</span>
                        </div>)}
                      </div>}
                      <div className="private-room-actions">
                        <button className="secondary-button" disabled={Boolean(account && !account.usernameUnique) || roomAction !== null || accountLoading || busy} onClick={() => room.isPublic ? requestGroupRoomJoin(room) : account && onEnter(room.joinCode, account.displayName)}>
                          Odaya gir
                        </button>
                        {room.isOwner && (
                          <button
                            className="delete-room-button"
                            disabled={roomAction !== null}
                            aria-label={`${room.name} odasını sil`}
                            title="Odayı sil"
                            onClick={() => void removeRoom(room)}
                          >
                            {roomAction === room.id ? '…' : 'Sil'}
                          </button>
                        )}
                      </div>
                    </article>
                  })}
                </div>
              )}
              {authError && <p className="form-error">{authError}</p>}
            </section>
          )}
          {error && <p className="form-error">{error}</p>}
        </>
      )}
      </div>
      ) : activeTab === 'messages' ? (
      <div id="messages-panel" role="tabpanel" aria-labelledby="messages-tab">
        <section className="account-card">
          <div className="account-heading">
            <div>
              <p className="eyebrow">SOHBETLER</p>
              <h2>Mesajlar</h2>
            </div>
          </div>
          <p className="account-empty">
            {unreadMessageCount > 0
              ? `${unreadMessageCount} farklı kişiden yeni mesajın var.`
              : 'Sohbetler son mesaja göre sıralanır.'}
          </p>
          {messageListError && <div><p className="form-error">{messageListError}</p><button className="secondary-button" onClick={() => window.dispatchEvent(new Event('togetherly:direct-messages-refresh'))}>Tekrar dene</button></div>}
          {unreadMessageError && <p className="form-error">{unreadMessageError}</p>}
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
          ) : friends.length === 0 ? (
            <p className="account-empty">Mesajlaşmak için önce arkadaş ekle.</p>
          ) : (
            <div className="friend-list">
              {[...friends].sort((a, b) => (latestMessages[b.id]?.createdAt ?? 0) - (latestMessages[a.id]?.createdAt ?? 0)).map((friend) => (
                <article className={`owned-room${unreadMessageSenders.includes(friend.id) ? ' message-unread' : ''}`} key={friend.id}>
                  <Avatar avatarId={friend.avatarId} name={friend.displayName} />
                  <div className="owned-room-info">
                    <strong>{friend.displayName}{unreadMessageSenders.includes(friend.id) ? ' · Yeni mesaj' : ''}</strong>
                    <small className="message-list-preview">{latestMessages[friend.id]
                      ? `${latestMessages[friend.id].fromAccountId === accountId ? 'Sen' : friend.displayName}: ${latestMessages[friend.id].text}`
                      : 'Henüz mesaj yok'}</small>
                  </div>
                  <button
                    className="secondary-button friend-message-button"
                    onClick={() => window.dispatchEvent(new CustomEvent('togetherly:open-direct-message', {
                      detail: { friendId: friend.id, friendName: friend.displayName },
                    }))}
                  >
                    Mesajı aç
                  </button>
                </article>
              ))}
            </div>
          )}
        </section>
      </div>
      ) : (
      <div id="profile-panel" role="tabpanel" aria-labelledby="profile-tab">

      <section className="account-card">
        {accountLoading ? (
          <p className="lobby-sub">Hesap kontrol ediliyor…</p>
        ) : account ? (
          <>
            <nav className="profile-section-tabs" role="tablist" aria-label="Profil bölümleri">
              <button
                id="account-profile-tab"
                role="tab"
                aria-selected={profileSubtab === 'profile'}
                aria-controls="account-profile-panel"
                aria-label="Profil"
                title="Profil"
                className={profileSubtab === 'profile' ? 'active' : ''}
                onClick={() => setProfileSubtab('profile')}
              >
                <ActionIcon name="profile" />
              </button>
              <button
                id="account-friends-tab"
                role="tab"
                aria-selected={profileSubtab === 'friends'}
                aria-controls="account-friends-panel"
                aria-label={`Arkadaşlar (${friends.length})`}
                title="Arkadaşlar"
                className={profileSubtab === 'friends' ? 'active' : ''}
                onClick={() => setProfileSubtab('friends')}
              >
                <ActionIcon name="friends" /> <span>{friends.length}</span>
              </button>
              <button
                id="account-wallet-tab"
                role="tab"
                aria-selected={profileSubtab === 'wallet'}
                aria-controls="account-wallet-panel"
                aria-label="Cüzdan"
                title="Cüzdan"
                className={profileSubtab === 'wallet' ? 'active' : ''}
                onClick={() => setProfileSubtab('wallet')}
              >
                <ActionIcon name="wallet" />
              </button>
              <button
                id="account-calls-tab"
                role="tab"
                aria-selected={profileSubtab === 'calls'}
                aria-controls="account-calls-panel"
                aria-label="Aramalar"
                title="Aramalar"
                className={profileSubtab === 'calls' ? 'active' : ''}
                onClick={() => setProfileSubtab('calls')}
              >
                <ActionIcon name="call" />
              </button>
              {!account.isGuest && <button
                id="account-gold-history-tab"
                role="tab"
                aria-selected={profileSubtab === 'gold-history'}
                aria-controls="account-gold-history-panel"
                aria-label="Altın geçmişi"
                title="Altın geçmişi"
                className={profileSubtab === 'gold-history' ? 'active' : ''}
                onClick={() => setProfileSubtab('gold-history')}
              >
                <ActionIcon name="gold" />
              </button>}
            </nav>
            {profileSubtab === 'calls' && <CallHistory key={account.id} />}
            {profileSubtab === 'gold-history' && <WalletHistory key={account.id} id="account-gold-history-panel" labelledBy="account-gold-history-tab" />}
            {profileSubtab === 'profile' && (
            <div id="account-profile-panel" role="tabpanel" aria-labelledby="account-profile-tab">
            <div className={`account-heading${editingUsername ? ' is-editing' : ''}`}>
              <button type="button" className="profile-avatar-button" aria-label="Avatar seç"
                onClick={() => { setAvatarError(null); setOwnedAvatars(null); setAvatarDialogOpen(true) }}>
                <Avatar avatarId={account.avatarId} name={account.displayName} />
              </button>
              <div className="profile-username">
                {editingUsername ? (
                  <form className="profile-username-form" onSubmit={updateUsername}>
                    <input value={newUsername} maxLength={30} minLength={2} required autoFocus
                      onChange={(e) => setNewUsername(e.target.value)} aria-label="Kullanıcı adı" />
                    <button className="profile-icon-button" type="submit" aria-label="Kullanıcı adını kaydet" title="Kaydet"
                      disabled={socialBusy !== null || newUsername.trim().length < 2}><ActionIcon name="save" /></button>
                    <button className="profile-icon-button" type="button" aria-label="Kullanıcı adı düzenlemesini iptal et" title="İptal"
                      disabled={socialBusy === 'username'} onClick={() => { setEditingUsername(false); setSocialError(null) }}><ActionIcon name="cancel" /></button>
                  </form>
                ) : (
                  <>
                    <h2>{account.displayName}</h2>
                    <button type="button" className="profile-icon-button" aria-label="Kullanıcı adını düzenle" title="Kullanıcı adını düzenle"
                      onClick={() => { setNewUsername(account.displayName); setSocialError(null); setSocialMessage(null); setEditingUsername(true) }}>
                      <ActionIcon name="edit" />
                    </button>
                  </>
                )}
              </div>
              <div className="account-header-actions">
                {moderationAccess?.canBan && <a className="secondary-button" href="/admin">Yönetim paneli</a>}
                <button type="button" className="profile-icon-button" aria-label="Çıkış yap" title="Çıkış yap" onClick={signOut}><ActionIcon name="logout" /></button>
              </div>
            </div>
            {!account.usernameUnique && <p className="form-error">Odaya katılmak için benzersiz bir kullanıcı adı seç.</p>}
            {socialMessage && <p className="social-message">{socialMessage}</p>}
            {socialError && <p className="form-error">{socialError}</p>}
            <dialog ref={avatarDialogRef} className="avatar-dialog" aria-labelledby="avatar-dialog-title"
              onClose={() => setAvatarDialogOpen(false)}>
              <header className="avatar-dialog-heading">
                <h3 id="avatar-dialog-title">Avatarlar</h3>
                <button type="button" className="ghost-button" onClick={() => setAvatarDialogOpen(false)}>Kapat</button>
              </header>
              {!removedAvatars && <p className="account-empty">{avatarSettingsError ? 'Avatar seçenekleri alınamadı.' : 'Avatarlar yükleniyor…'}</p>}
              {removedAvatars && !ownedAvatars && !avatarError && <p className="account-empty">Avatarlar yükleniyor…</p>}
              {removedAvatars && ownedAvatars && <>
                <h4 className="avatar-options-heading">Sahip olunan</h4>
                <div className="avatar-options">{avatarGroups.owned.map((option) => renderAvatarChoice(option, account.avatarId))}</div>
                <h4 className="avatar-options-heading">Ücretsiz</h4>
                <div className="avatar-options">{avatarGroups.free.map((option) => renderAvatarChoice(option, account.avatarId))}</div>
                <h4 className="avatar-options-heading">Ücretli</h4>
                <div className="avatar-options">{avatarGroups.paid.map((option) => renderAvatarChoice(option, account.avatarId))}</div>
              </>}
              {avatarBusy && <p className="account-empty">Avatar kaydediliyor…</p>}
              {avatarError && <p className="form-error">{avatarError}</p>}
            </dialog>
            <form className="account-about-form" onSubmit={saveAbout}>
              <div className="account-about-heading">
                <strong>Hakkında</strong>
                {!editingAbout && <button type="button" className="profile-icon-button" aria-label="Hakkında bilgisini düzenle" title="Hakkında bilgisini düzenle"
                  onClick={() => { setAboutDraft(account.about ?? ''); setAboutError(null); setEditingAbout(true) }}><ActionIcon name="edit" /></button>}
              </div>
              {editingAbout ? <>
                <textarea
                  id="account-about"
                  aria-label="Hakkında"
                  value={aboutDraft}
                  maxLength={100}
                  rows={3}
                  autoFocus
                  placeholder="Kendinden kısaca bahset"
                  onChange={(event) => setAboutDraft(event.target.value)}
                />
                <div className="account-about-footer">
                  <small>{aboutDraft.length}/100</small>
                  <div className="profile-edit-actions">
                    <button className="profile-icon-button" type="submit" aria-label="Hakkında bilgisini kaydet" title="Kaydet"
                      disabled={aboutBusy || aboutDraft === (account.about ?? '')}><ActionIcon name="save" /></button>
                    <button className="profile-icon-button" type="button" aria-label="Hakkında düzenlemesini iptal et" title="İptal"
                      disabled={aboutBusy} onClick={() => { setEditingAbout(false); setAboutDraft(account.about ?? ''); setAboutError(null) }}><ActionIcon name="cancel" /></button>
                  </div>
                </div>
                {aboutError && <p className="form-error">{aboutError}</p>}
              </> : <p className="account-about-text">{account.about?.trim() || 'Henüz eklenmedi.'}</p>}
            </form>
            </div>
            )}
            {profileSubtab === 'wallet' && (
            <section className="gold-wallet-card" id="account-wallet-panel" role="tabpanel" aria-labelledby="account-wallet-tab" aria-label="Altın bakiyesi">
              <div className="gold-wallet-heading">
                <div>
                  <p className="eyebrow">CÜZDAN</p>
                  <h3>{account.isGuest ? 'Altın cüzdanı üyeler için' : 'Altın bakiyen'}</h3>
                </div>
                {!account.isGuest && <strong>{walletAccountId === account.id ? walletOverview?.balance ?? account.goldBalance ?? 0 : account.goldBalance ?? 0} <span>altın</span></strong>}
              </div>
              <p className="gold-wallet-copy">
                Üyelikte 100 altın hediye edilir. İşlem ücretleri yönetim tarafından belirlenir.
              </p>
              {account.isGuest ? (
                <p className="account-empty">Altın kazanmak ve satın almak için ücretsiz üyelik oluştur.</p>
              ) : (
                <>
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
                      <p className="gold-checkout-disclosure">Bu bilgiler ödeme için iyzico’ya iletilir. Ödeme iyzico’nun güvenli sayfasında tamamlanır; kimlik numaran GatherMates’te saklanmaz.</p>
                      <button className="primary-button" disabled={checkoutBusy}>
                        {checkoutBusy ? 'Ödeme sayfası açılıyor…' : 'iyzico ile güvenli öde'}
                      </button>
                    </form>
                  )}
                  {paymentNotice && <p className="social-message">{paymentNotice}</p>}
                  {walletError && <p className="form-error">{walletError}</p>}
                </>
              )}
            </section>
            )}
            {profileSubtab === 'friends' && (
            <div id="account-friends-panel" role="tabpanel" aria-labelledby="account-friends-tab">
            <div className="account-room-heading">
              <h3>Arkadaşların</h3>
              <span>{friends.length}</span>
            </div>
            {socialFeaturesError && <div><p className="form-error">Sosyal ayarlar alınamadı: {socialFeaturesError}</p><button className="secondary-button" onClick={refreshSocialFeatures}>Tekrar dene</button></div>}
            {socialFeatures && !socialFeatures['friend-requests'] && <p className="account-empty">Arkadaşlık istekleri yönetici tarafından kapatıldı.</p>}
            <form className="friend-add-form" onSubmit={addFriend}>
              <input
                value={friendUsername}
                maxLength={30}
                onChange={(e) => setFriendUsername(e.target.value)}
                placeholder="Kullanıcı adı"
                aria-label="Kullanıcı adı"
              />
              <button className="secondary-button" disabled={!socialFeatures?.['friend-requests'] || !account.usernameUnique || socialBusy !== null || friendUsername.trim().length < 2}>
                {socialBusy === 'friend' ? 'Gönderiliyor…' : 'Arkadaş ekle'}
              </button>
            </form>

            {incomingRequests.length > 0 && (
              <div className="friend-request-list">
                <p className="account-list-label">Gelen istekler</p>
                {incomingRequests.map((request) => (
                  <article className="owned-room" key={request.accountId}>
                    <div className="owned-room-info"><strong>{request.displayName}</strong><small>Arkadaş olmak istiyor</small></div>
                    <button className="secondary-button" disabled={!socialFeatures?.['friend-requests'] || socialBusy !== null} onClick={() => void acceptRequest(request)}>
                      {socialBusy === request.accountId ? '…' : 'Kabul et'}
                    </button>
                  </article>
                ))}
              </div>
            )}
            {friends.length > 0 && (
              <div className="friend-list">
                {friends.map((friend) => (
                  <article className="owned-room friend-row" key={friend.id}>
                    <Avatar avatarId={friend.avatarId} name={friend.displayName} />
                    <div className="owned-room-info"><strong>{friend.displayName}</strong>{friend.isOnline && <small className="friend-online">● Çevrim içi</small>}</div>
                    <div className="friend-actions">
                    <button
                      className="profile-icon-button"
                      aria-label={`${friend.displayName} kişisine mesaj yaz`}
                      title="Mesaj yaz"
                      onClick={() => window.dispatchEvent(new CustomEvent('togetherly:open-direct-message', {
                        detail: { friendId: friend.id, friendName: friend.displayName },
                      }))}
                    >
                      <ActionIcon name="message" />
                    </button>
                    <button className="profile-icon-button" aria-label={`${friend.displayName} kişisini dürt`} disabled={!socialFeatures?.pokes || socialBusy !== null} title={!socialFeatures?.pokes ? 'Dürtme şu anda kapalı.' : 'Dürt'} onClick={() => void poke(friend)}>
                      <ActionIcon name="poke" />
                    </button>
                    <button className="profile-icon-button" aria-label={`${friend.displayName} kişisini ara`} disabled={!socialFeatures?.['private-calls']} title={!socialFeatures?.['private-calls'] ? 'Bire bir arama şu anda kapalı.' : 'Ara'} onClick={() => window.dispatchEvent(new CustomEvent('togetherly:start-private-call', { detail: friend }))}>
                      <ActionIcon name="call" />
                    </button>
                    <button className="profile-icon-button danger" aria-label={`${friend.displayName} kişisini arkadaşlardan sil`} title="Arkadaşı sil" disabled={socialBusy !== null} onClick={() => void unfriend(friend)}>
                      <ActionIcon name="delete" />
                    </button>
                    </div>
                  </article>
                ))}
              </div>
            )}
            {outgoingRequests.length > 0 && (
              <p className="account-empty">
                Bekleyen istekler: {outgoingRequests.map((request) => request.displayName).join(', ')}
              </p>
            )}
            {socialMessage && <p className="social-message">{socialMessage}</p>}
            {socialError && <p className="form-error">{socialError}</p>}
            </div>
            )}
          </>
        ) : (
          <>
            <div className="account-heading">
              <div>
                <p className="eyebrow">ODALARINI KAYDET</p>
                <h2>{accountMode === 'register' ? 'Üye ol' : accountMode === 'recover' ? 'Hesap kurtarma' : 'Üye girişi'}</h2>
                <p className="account-email">Özel oda oluştur ve odalarını kaydet. Arkadaş eklemek için misafir profili de kullanabilirsin.</p>
              </div>
              <button className="secondary-button" disabled={authBusy || name.trim().length < 2} onClick={startGuestProfile}>
                {authBusy ? 'Bekle…' : 'Misafir profili oluştur ve arkadaş ekle'}
              </button>
            </div>
            {authForm}
          </>
        )}
      </section>
      </div>
      )}
      </div>

      {activeTab === 'rooms' && <section className="lobby-features">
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
      {authDialogOpen && (
        <div
          className="public-room-auth-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) closeAuthDialog()
          }}
        >
          <section className="public-room-auth-dialog" role="dialog" aria-modal="true" aria-labelledby="public-room-auth-title" aria-describedby="public-room-auth-description">
            <header className="direct-message-heading">
              <div>
                <p className="eyebrow">{pendingPublicRoom ? 'PUBLIC ODAYA KATIL' : 'ALTIN CÜZDANI'}</p>
                <h2 id="public-room-auth-title">{pendingPublicRoom ? 'Üyelik gerekli' : 'Üye hesabına giriş yap'}</h2>
              </div>
              <button type="button" className="ghost-button" onClick={closeAuthDialog}>Kapat</button>
            </header>
            <p className="public-room-auth-description" id="public-room-auth-description">
              {pendingPublicRoom ? (
                <>
                  <strong>{pendingPublicRoom.name}</strong> odasına katılmak için üye hesabınla giriş yap. Hesabın yoksa ücretsiz üye olabilir veya kurtarma kodunla şifreni yenileyebilirsin.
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
