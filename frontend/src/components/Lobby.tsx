import { useEffect, useState, type FormEvent } from 'react'
import {
  AUTH_TOKEN_KEY,
  ApiError,
  createRoom,
  deleteMyRoom,
  getCurrentAccount,
  getMyRooms,
  getRoom,
  loginAccount,
  logoutAccount,
  registerAccount,
  type Account,
  type RoomInfo,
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
  const [authError, setAuthError] = useState<string | null>(null)
  const [authBusy, setAuthBusy] = useState(false)
  const [ownedRooms, setOwnedRooms] = useState<RoomSummary[]>([])
  const [roomAction, setRoomAction] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    const token = localStorage.getItem(AUTH_TOKEN_KEY)
    if (token) {
      getCurrentAccount()
        .then(async (currentAccount) => {
          if (cancelled) return
          const rooms = await getMyRooms()
          if (cancelled) return
          setAccount(currentAccount)
          setName((currentName) => currentName || currentAccount.displayName)
          setOwnedRooms(rooms)
        })
        .catch((e: unknown) => {
          if (!cancelled) {
            if (e instanceof ApiError && e.status === 401) localStorage.removeItem(AUTH_TOKEN_KEY)
            setAccount(null)
            setOwnedRooms([])
            setAuthError(e instanceof Error ? e.message : 'Hesap bilgileri alınamadı.')
          }
        })
        .finally(() => {
          if (!cancelled) setAccountLoading(false)
        })
    }

    if (initialCode) {
      getRoom(initialCode)
        .then((room) => !cancelled && setInvited(room))
        .catch((e: Error) => !cancelled && setError(e.message))
    }
    return () => { cancelled = true }
  }, [initialCode])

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
      const room = await createRoom(remember())
      onEnter(room.joinCode, name.trim())
    })
  }

  const join = (e?: FormEvent) => {
    e?.preventDefault()
    void run(async () => {
      const clean = code.replace(/\D/g, '')
      if (clean.length !== 6) throw new Error('Davet kodu 6 haneli olmalı.')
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
        setOwnedRooms(await getMyRooms())
        setPassword('')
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
      })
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
            <p className="eyebrow">ÜCRETSİZ · İSTEĞE BAĞLI ÜYELİK</p>
            <h1>YouTube'u birlikte izle.</h1>
            <p className="lobby-sub">Bir oda aç, arkadaşlarını davet et ve YouTube'dan video arayıp birlikte izle. İstersen sesli ya da görüntülü konuş.</p>
          </>
        )}

        <form onSubmit={invited ? join : create} className="lobby-form">
          <label>
            Adın
            <input autoFocus value={name} maxLength={30} onChange={(e) => setName(e.target.value)} placeholder="ör. Ayşe" />
          </label>
          <button className="primary-button big" disabled={busy}>
            {busy ? 'Bekle…' : invited ? 'Odaya katıl →' : 'Yeni oda oluştur →'}
          </button>
        </form>

        {!invited && (
          <form onSubmit={join} className="join-row">
            <span>veya davet kodu ile katıl</span>
            <div>
              <input value={code} inputMode="numeric" maxLength={7} onChange={(e) => setCode(e.target.value)} placeholder="123456" />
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
                <p className="account-email">Üyelikle oluşturduğun odaları bu cihazdan tekrar bulabilirsin.</p>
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
