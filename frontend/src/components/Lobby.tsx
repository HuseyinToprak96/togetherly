import { useEffect, useState, type FormEvent } from 'react'
import {
  AUTH_TOKEN_KEY,
  ApiError,
  acceptFriendRequest,
  createRoom,
  deleteMyRoom,
  getCurrentAccount,
  getFriends,
  getMyRooms,
  getPublicRooms,
  getRoom,
  getRoomInvitations,
  loginAccount,
  logoutAccount,
  removeFriend,
  registerAccount,
  sendFriendRequest,
  type Account,
  type Friend,
  type FriendRequest,
  type RoomInfo,
  type RoomInvite,
  type RoomSummary,
} from '../lib/api'

type Props = { initialCode: string | null; onEnter: (code: string, name: string) => void }

const NAME_KEY = 'togetherly:name'

export function Lobby({ initialCode, onEnter }: Props) {
  const [name, setName] = useState(() => localStorage.getItem(NAME_KEY) ?? '')
  const [code, setCode] = useState(initialCode ?? '')
  const [invited, setInvited] = useState<RoomInfo | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [account, setAccount] = useState<Account | null>(null)
  const [accountLoading, setAccountLoading] = useState(() => Boolean(localStorage.getItem(AUTH_TOKEN_KEY)))
  const [accountMode, setAccountMode] = useState<'login' | 'register'>('register')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [accountName, setAccountName] = useState('')
  const [roomName, setRoomName] = useState('')
  const [authError, setAuthError] = useState<string | null>(null)
  const [authBusy, setAuthBusy] = useState(false)
  const [ownedRooms, setOwnedRooms] = useState<RoomSummary[]>([])
  const [roomAction, setRoomAction] = useState<string | null>(null)
  const [publicRooms, setPublicRooms] = useState<RoomSummary[]>([])
  const [roomInvitations, setRoomInvitations] = useState<RoomInvite[]>([])
  const [friends, setFriends] = useState<Friend[]>([])
  const [incomingRequests, setIncomingRequests] = useState<FriendRequest[]>([])
  const [outgoingRequests, setOutgoingRequests] = useState<FriendRequest[]>([])
  const [friendCode, setFriendCode] = useState('')
  const [socialError, setSocialError] = useState<string | null>(null)
  const [socialMessage, setSocialMessage] = useState<string | null>(null)
  const [socialBusy, setSocialBusy] = useState<string | null>(null)
  const [friendCodeCopied, setFriendCodeCopied] = useState(false)

  useEffect(() => {
    let cancelled = false
    const token = localStorage.getItem(AUTH_TOKEN_KEY)
    if (token) {
      getCurrentAccount()
        .then(async (currentAccount) => {
          if (cancelled) return
          setAccount(currentAccount)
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
            if (e instanceof ApiError && e.status === 401) localStorage.removeItem(AUTH_TOKEN_KEY)
            setAccount(null)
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
    getPublicRooms()
      .then((rooms) => !cancelled && setPublicRooms(rooms))
      .catch((e: Error) => !cancelled && setError(e.message))
    return () => { cancelled = true }
  }, [])

  useEffect(() => {
    if (!account?.id) return
    let cancelled = false
    const refreshInvitations = () => {
      Promise.all([getFriends(), getRoomInvitations()])
        .then(([overview, invites]) => {
          if (cancelled) return
          setFriends(overview.friends)
          setIncomingRequests(overview.incomingRequests)
          setOutgoingRequests(overview.outgoingRequests)
          setRoomInvitations(invites)
        })
        .catch((e: Error) => { if (!cancelled) setAuthError(e.message) })
    }
    const timer = window.setInterval(refreshInvitations, 20000)
    return () => {
      cancelled = true
      window.clearInterval(timer)
    }
  }, [account?.id])

  const remember = () => {
    const clean = name.trim()
    localStorage.setItem(NAME_KEY, clean)
    return clean
  }

  const run = async (action: () => Promise<void>) => {
    setError(null)
    if (!name.trim()) return setError('Önce adını yaz — arkadaşların seni böyle görecek.')
    setBusy(true)
    try {
      await action()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  const create = (e?: FormEvent) => {
    e?.preventDefault()
    void run(async () => {
      const room = await createRoom(remember(), roomName.trim() || undefined)
      onEnter(room.joinCode, name.trim())
    })
  }

  const join = (e?: FormEvent) => {
    e?.preventDefault()
    void run(async () => {
      const clean = code.trim().replace(/[^a-zA-Z0-9]/g, '').toUpperCase()
      if (clean.length < 6 || clean.length > 8) throw new Error('Davet kodu 6-8 karakter olmalı.')
      const room = await getRoom(clean)
      onEnter(room.joinCode, remember())
    })
  }

  const authenticate = (e: FormEvent) => {
    e.preventDefault()
    setAuthError(null)
    setAuthBusy(true)
    const action = accountMode === 'register'
      ? registerAccount(email, password, accountName)
      : loginAccount(email, password)
    void action
      .then(async (result) => {
        localStorage.setItem(AUTH_TOKEN_KEY, result.token)
        setAccount(result.account)
        setName(result.account.displayName)
        setPassword('')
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

  const signOut = () => {
    setAuthError(null)
    void logoutAccount()
      .catch((e: unknown) => setAuthError(e instanceof Error ? e.message : 'Çıkış yapılamadı.'))
      .finally(() => {
        localStorage.removeItem(AUTH_TOKEN_KEY)
        setAccount(null)
        setOwnedRooms([])
        setFriends([])
        setIncomingRequests([])
        setOutgoingRequests([])
        setRoomInvitations([])
      })
  }

  const refreshSocial = async () => {
    const [friendOverview, invites] = await Promise.all([getFriends(), getRoomInvitations()])
    setFriends(friendOverview.friends)
    setIncomingRequests(friendOverview.incomingRequests)
    setOutgoingRequests(friendOverview.outgoingRequests)
    setRoomInvitations(invites)
  }

  const addFriend = (e: FormEvent) => {
    e.preventDefault()
    setSocialError(null)
    setSocialMessage(null)
    setSocialBusy('friend')
    void sendFriendRequest(friendCode)
      .then(async (result) => {
        setFriendCode('')
        setSocialMessage(result.accepted ? 'Arkadaşlık isteği karşılıklıydı; artık arkadaşsınız.' : 'Arkadaşlık isteği gönderildi.')
        await refreshSocial()
      })
      .catch((e: unknown) => setSocialError(e instanceof Error ? e.message : 'İstek gönderilemedi.'))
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
    if (!window.confirm(`${friend.displayName} arkadaş listesinden çıkarılsın mı?`)) return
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

  const copyFriendCode = async () => {
    if (!account) return
    try {
      await navigator.clipboard.writeText(account.friendCode)
      setFriendCodeCopied(true)
      window.setTimeout(() => setFriendCodeCopied(false), 2000)
    } catch {
      setSocialError('Arkadaş kodu kopyalanamadı. Kodu seçip elle kopyala.')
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

  return (
    <main className="lobby">
      <header className="lobby-brand">
        <span className="brand-mark">◒</span> togetherly
      </header>
      <section className="lobby-card">
        {invited ? (
          <>
            <p className="eyebrow">DAVET EDİLDİN</p>
            <h1>{invited.name}</h1>
            <p className="lobby-sub">Adını yaz ve odaya katıl.</p>
          </>
        ) : (
          <>
            <p className="eyebrow">PUBLIC ODALAR · ÖZEL ODALAR</p>
            <h1>Birlikte izle, dinle ve sohbet et.</h1>
            <p className="lobby-sub">Public odalara hemen katıl. Arkadaşlarınla özel oda açmak için ücretsiz üye ol.</p>
          </>
        )}

        <form onSubmit={invited ? join : create} className="lobby-form">
          <label>
            Adın
            <input autoFocus value={name} maxLength={30} onChange={(e) => setName(e.target.value)} placeholder="ör. Ayşe" />
          </label>
          {!invited && account && (
            <label>
              Özel oda adı (isteğe bağlı)
              <input value={roomName} maxLength={60} onChange={(e) => setRoomName(e.target.value)} placeholder="ör. Cuma film gecesi" />
            </label>
          )}
          <button className="primary-button big" disabled={busy || (!invited && !account)}>
            {busy ? 'Bekle…' : invited ? 'Odaya katıl →' : account ? 'Özel oda oluştur →' : 'Özel oda için üye ol'}
          </button>
        </form>
        {!invited && !account && <p className="account-empty">Üye girişi yaptığında özel oda açabilir, arkadaş ekleyebilir ve davet alabilirsin.</p>}

        {!invited && (
          <form onSubmit={join} className="join-row">
            <span>veya public oda / davet kodu ile katıl</span>
            <div>
              <input value={code} autoCapitalize="characters" maxLength={8} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="PUB001 veya kod" />
              <button className="secondary-button" disabled={busy}>
                Katıl
              </button>
            </div>
          </form>
        )}
        {invited && (
          <button className="link-button" onClick={() => { setInvited(null); history.replaceState(null, '', '/') }}>
            Bunun yerine yeni oda oluştur
          </button>
        )}
        {error && <p className="form-error">{error}</p>}
      </section>

      <section className="public-rooms-card">
        <div className="public-rooms-heading">
          <div>
            <p className="eyebrow">HERKESE AÇIK</p>
            <h2>Public odalar</h2>
          </div>
          <span>{publicRooms.length}</span>
        </div>
        <p className="account-empty">İsmini yazıp herhangi bir odaya katıl. Mikrofon ve kamera isteğe bağlıdır.</p>
        {publicRooms.length === 0 ? (
          <p className="account-empty">Public odalar yükleniyor…</p>
        ) : (
          <div className="public-room-list">
            {publicRooms.map((room) => (
              <article className="public-room" key={room.id}>
                <div className="public-room-icon">{room.category === 'Müzik' ? '♫' : '☻'}</div>
                <div className="public-room-info">
                  <strong>{room.name}</strong>
                  <small>{room.category}</small>
                </div>
                <button
                  className="secondary-button"
                  disabled={busy}
                  onClick={() => void run(async () => {
                    const publicRoom = await getRoom(room.joinCode)
                    onEnter(publicRoom.joinCode, remember())
                  })}
                >
                  Katıl
                </button>
              </article>
            ))}
          </div>
        )}
      </section>

      <section className="account-card">
        {accountLoading ? (
          <p className="lobby-sub">Hesap kontrol ediliyor…</p>
        ) : account ? (
          <>
            <div className="account-heading">
              <div>
                <p className="eyebrow">ÜYELİĞİN</p>
                <h2>Merhaba, {account.displayName}</h2>
                <p className="account-email">{account.email}</p>
              </div>
              <button className="ghost-button" onClick={signOut}>Çıkış yap</button>
            </div>
            <div className="friend-code-row">
              <div>
                <small>Arkadaş kodun</small>
                <strong>{account.friendCode}</strong>
              </div>
              <button className="secondary-button" onClick={() => void copyFriendCode()}>
                {friendCodeCopied ? 'Kopyalandı' : 'Kodu kopyala'}
              </button>
            </div>

            {roomInvitations.length > 0 && (
              <>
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
                      </div>
                      <button className="secondary-button" onClick={() => onEnter(invite.joinCode, account.displayName)}>
                        Katıl
                      </button>
                    </article>
                  ))}
                </div>
              </>
            )}

            <div className="account-room-heading">
              <h3>Arkadaşların</h3>
              <span>{friends.length}</span>
            </div>
            <form className="friend-add-form" onSubmit={addFriend}>
              <input
                value={friendCode}
                maxLength={8}
                onChange={(e) => setFriendCode(e.target.value.toUpperCase())}
                placeholder="Arkadaş kodu (8 karakter)"
                aria-label="Arkadaş kodu"
              />
              <button className="secondary-button" disabled={socialBusy !== null || friendCode.trim().length !== 8}>
                {socialBusy === 'friend' ? 'Gönderiliyor…' : 'Arkadaş ekle'}
              </button>
            </form>

            {incomingRequests.length > 0 && (
              <div className="friend-request-list">
                <p className="account-list-label">Gelen istekler</p>
                {incomingRequests.map((request) => (
                  <article className="owned-room" key={request.accountId}>
                    <div className="owned-room-info"><strong>{request.displayName}</strong><small>Arkadaş olmak istiyor</small></div>
                    <button className="secondary-button" disabled={socialBusy !== null} onClick={() => void acceptRequest(request)}>
                      {socialBusy === request.accountId ? '…' : 'Kabul et'}
                    </button>
                  </article>
                ))}
              </div>
            )}
            {friends.length > 0 && (
              <div className="friend-list">
                {friends.map((friend) => (
                  <article className="owned-room" key={friend.id}>
                    <div className="owned-room-info"><strong>{friend.displayName}</strong><small>Kod · {friend.friendCode}</small></div>
                    <button className="delete-room-button" disabled={socialBusy !== null} onClick={() => void unfriend(friend)}>
                      Kaldır
                    </button>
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

            <div className="account-room-heading">
              <h3>Oluşturduğun odalar</h3>
              <span>{ownedRooms.length}</span>
            </div>
            {ownedRooms.length === 0 ? (
              <p className="account-empty">Henüz odan yok. Yukarıdan yeni oda oluştur; burada listelensin.</p>
            ) : (
              <div className="owned-room-list">
                {ownedRooms.map((room) => (
                  <article className="owned-room" key={room.id}>
                    <div className="owned-room-info">
                      <strong>{room.name}</strong>
                      <small>Davet kodu · {room.joinCode}</small>
                    </div>
                    <button className="secondary-button" disabled={roomAction !== null} onClick={() => onEnter(room.joinCode, account.displayName)}>
                      Gir
                    </button>
                    <button
                      className="delete-room-button"
                      disabled={roomAction !== null}
                      aria-label={`${room.name} odasını sil`}
                      title="Odayı sil"
                      onClick={() => void removeRoom(room)}
                    >
                      {roomAction === room.id ? '…' : 'Sil'}
                    </button>
                  </article>
                ))}
              </div>
            )}
            {authError && <p className="form-error">{authError}</p>}
          </>
        ) : (
          <>
            <div className="account-heading">
              <div>
                <p className="eyebrow">ODALARINI KAYDET</p>
                <h2>{accountMode === 'register' ? 'Üye ol' : 'Üye girişi'}</h2>
                <p className="account-email">Özel oda oluştur, arkadaş ekle ve gelen oda davetlerini burada gör.</p>
              </div>
            </div>
            <form className="account-form" onSubmit={authenticate}>
              {accountMode === 'register' && (
                <label>
                  Görünecek adın
                  <input value={accountName} maxLength={30} minLength={2} required onChange={(e) => setAccountName(e.target.value)} placeholder="ör. Ayşe" />
                </label>
              )}
              <label>
                E-posta
                <input type="email" autoComplete="email" value={email} required onChange={(e) => setEmail(e.target.value)} placeholder="ornek@mail.com" />
              </label>
              <label>
                Şifre
                <input type="password" autoComplete={accountMode === 'register' ? 'new-password' : 'current-password'} value={password} minLength={accountMode === 'register' ? 10 : undefined} maxLength={128} required onChange={(e) => setPassword(e.target.value)} placeholder={accountMode === 'register' ? 'En az 10 karakter' : 'Şifren'} />
              </label>
              <button className="primary-button" disabled={authBusy}>
                {authBusy ? 'Bekle…' : accountMode === 'register' ? 'Ücretsiz üye ol' : 'Giriş yap'}
              </button>
            </form>
            <button className="link-button" onClick={() => { setAccountMode(accountMode === 'register' ? 'login' : 'register'); setAuthError(null) }}>
              {accountMode === 'register' ? 'Zaten üye misin? Giriş yap' : 'Hesabın yok mu? Üye ol'}
            </button>
            {authError && <p className="form-error">{authError}</p>}
          </>
        )}
      </section>

      <section className="lobby-features">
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
      </section>
    </main>
  )
}
