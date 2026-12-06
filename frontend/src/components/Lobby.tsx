import { useEffect, useState, type FormEvent } from 'react'
import { createRoom, getRoom, type RoomInfo } from '../lib/api'

type Props = { initialCode: string | null; onEnter: (code: string, name: string) => void }

const NAME_KEY = 'togetherly:name'

export function Lobby({ initialCode, onEnter }: Props) {
  const [name, setName] = useState(() => localStorage.getItem(NAME_KEY) ?? '')
  const [code, setCode] = useState(initialCode ?? '')
  const [invited, setInvited] = useState<RoomInfo | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!initialCode) return
    getRoom(initialCode)
      .then(setInvited)
      .catch((e: Error) => setError(e.message))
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
            <p className="lobby-sub">Adını yaz ve odaya katıl. Kayıt yok, indirme yok.</p>
          </>
        ) : (
          <>
            <p className="eyebrow">ÜCRETSİZ · KAYIT YOK</p>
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
