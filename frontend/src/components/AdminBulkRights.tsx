import { useEffect, useRef, useState, type FormEvent } from 'react'
import { advanceBulkRights, createBulkRights, type BulkRightsAmounts, type BulkRightsProgress } from '../lib/api'

type Pending = { operationId: string; amounts: BulkRightsAmounts }
const initial: BulkRightsAmounts = { dailyCards: 20, unlimitedCards: 20, voiceJoins: 0, timeExtensions: 0, friendRequests: 0, gold: 0 }
const fields: { key: keyof BulkRightsAmounts; label: string; max: number }[] = [
  { key: 'dailyCards', label: '24 saatlik oda kartı', max: 100 },
  { key: 'unlimitedCards', label: 'Süresiz oda kartı', max: 100 },
  { key: 'voiceJoins', label: 'Günlük sese çıkma', max: 10000 },
  { key: 'timeExtensions', label: 'Günlük süre uzatma', max: 10000 },
  { key: 'friendRequests', label: 'Günlük arkadaş isteği', max: 10000 },
  { key: 'gold', label: 'Altın', max: 1000000 },
]

export function AdminBulkRights({ accountId, canGrantGold }: { accountId: string; canGrantGold: boolean }) {
  const storageKey = `togetherly:bulk-rights:${accountId}`
  const [amounts, setAmounts] = useState(initial)
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [restored] = useState((): { pending: Pending | null; error: string | null } => {
    try {
      const saved = localStorage.getItem(storageKey)
      if (!saved) return { pending: null, error: null }
      const item: unknown = JSON.parse(saved)
      if (typeof item !== 'object' || item === null || !('operationId' in item) || typeof item.operationId !== 'string' ||
        !('amounts' in item) || typeof item.amounts !== 'object' || item.amounts === null) throw new Error('invalid')
      const savedAmounts = item.amounts as Record<string, unknown>
      if (!fields.every(({ key, max }) => typeof savedAmounts[key] === 'number' &&
        Number.isSafeInteger(savedAmounts[key]) && savedAmounts[key] >= 0 && savedAmounts[key] <= max)) throw new Error('invalid')
      return { pending: item as Pending, error: null }
    } catch { return { pending: null, error: 'Kaydedilmiş toplu işlem okunamadı. Yeni işlem başlatılmadı.' } }
  })
  const [pending, setPending] = useState<Pending | null>(restored.pending)
  const [error, setError] = useState<string | null>(restored.error)
  const [progress, setProgress] = useState<BulkRightsProgress | null>(null)
  const mounted = useRef(true)
  const running = useRef(false)
  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])

  const run = async (item: Pending) => {
    if (running.current) return
    running.current = true
    setBusy(true)
    setError(null)
    try {
      let state = await createBulkRights(item.operationId, item.amounts)
      let expiryAccepted = false
      while (mounted.current) {
        setProgress(state)
        if (state.completed >= state.total) {
          localStorage.removeItem(storageKey)
          setPending(null)
          return
        }
        if (state.dailyRightsExpired && !expiryAccepted) {
          if (!window.confirm('İşlemin başladığı gün sona erdi. Günlük haklar eski güne yazılacağı için artık kullanılamaz; oda kartları ve altın tanımlanmaya devam eder. Devam edilsin mi?')) return
          expiryAccepted = true
        }
        state = await advanceBulkRights(item.operationId)
      }
    } catch (e) {
      if (mounted.current) setError(e instanceof Error ? e.message : 'Toplu işlem tamamlanamadı.')
    } finally {
      running.current = false
      if (mounted.current) setBusy(false)
    }
  }

  const start = (event: FormEvent) => {
    event.preventDefault()
    if (pending || busy || running.current || restored.error) return
    if (!fields.every(({ key, max }) => Number.isSafeInteger(amounts[key]) && amounts[key] >= 0 && amounts[key] <= max) ||
      !Object.values(amounts).some((value) => value > 0) || (!canGrantGold && amounts.gold > 0)) {
      setError('En az bir geçerli hak miktarı gir.')
      return
    }
    if (!globalThis.crypto?.randomUUID) { setError('Toplu işlem için HTTPS gerekli.'); return }
    if (!window.confirm('Belirtilen miktarlar her kayıtlı üyeye ayrı ayrı eklenecek. Misafirler ve botlar dahil edilmeyecek. Onaylıyor musun?')) return
    const item = { operationId: globalThis.crypto.randomUUID(), amounts }
    try { localStorage.setItem(storageKey, JSON.stringify(item)) }
    catch { setError('İşlem güvenli şekilde kaydedilemedi; tarayıcı depolamasını etkinleştir.'); return }
    setPending(item)
    setProgress(null)
    void run(item)
  }

  return <div className="account-form">
    <button type="button" className="secondary-button" onClick={() => setOpen(!open)} aria-expanded={open}>
      Toplu hak tanımlama
    </button>
    {open && <>
      <p className="account-empty">Miktarlar her kayıtlı üyeye eklenir; misafirler ve botlar hariçtir. 24 saatlik kartlar verildiği andan itibaren geçerlidir. Sese çıkma, süre uzatma ve arkadaşlık hakları yalnızca işlemin başladığı Türkiye gününde geçerlidir.</p>
      {!pending && !restored.error && <form className="account-form" onSubmit={start}>
        {fields.filter(({ key }) => key !== 'gold' || canGrantGold).map(({ key, label, max }) =>
          <label key={key}>{label}
            <input type="number" min={0} max={max} step={1} required value={amounts[key]}
              onChange={(event) => setAmounts((current) => ({ ...current, [key]: event.target.value === '' ? -1 : Number(event.target.value) }))} />
          </label>)}
        <button className="primary-button" disabled={busy}>Tüm üyelere tanımla</button>
      </form>}
      {pending && <button type="button" className="primary-button" disabled={busy} onClick={() => void run(pending)}>
        {busy ? 'İşleniyor…' : 'Kalan işleme devam et'}
      </button>}
      {progress && <p role="status">{progress.completed} / {progress.total} üye tamamlandı.
        {progress.dailyRightsExpired && ' Günlük hakların geçerlilik günü sona erdi.'}</p>}
      {pending && <p className="account-empty">İşlem kimliği: {pending.operationId}. Sayfayı kapatırsan aynı tarayıcıdan devam edebilirsin.</p>}
      {error && <p className="form-error" role="alert">{error}</p>}
    </>}
  </div>
}
