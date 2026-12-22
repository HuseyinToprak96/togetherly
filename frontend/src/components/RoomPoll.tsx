import { useEffect, useState, type FormEvent } from 'react'
import type { RoomPollPersonal } from '../lib/types'

export function RoomPollForm({ connected, onCreate }: {
  connected: boolean
  onCreate: (question: string, options: string[]) => Promise<unknown>
}) {
  const [open, setOpen] = useState(false)
  const [question, setQuestion] = useState('')
  const [options, setOptions] = useState(['', ''])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    const trimmed = options.map((option) => option.trim())
    if (!question.trim() || trimmed.some((option) => !option) ||
      new Set(trimmed.map((option) => option.toLocaleLowerCase('tr-TR'))).size !== trimmed.length) {
      setError('Soru ve birbirinden farklı seçenekler gir.')
      return
    }
    setBusy(true); setError(null)
    try {
      await onCreate(question.trim(), trimmed)
      setQuestion(''); setOptions(['', '']); setOpen(false)
    } catch (e) { setError(e instanceof Error ? e.message : 'Anket oluşturulamadı.') }
    finally { setBusy(false) }
  }
  return <section className="room-poll-creator">
    <button type="button" className="room-settings-choice" aria-expanded={open} onClick={() => setOpen(!open)}>
      <span><strong>Anket oluştur</strong><small>Odadaki herkes anonim oy kullanabilir</small></span>
    </button>
    {open && <form onSubmit={(event) => void submit(event)} className="room-poll-form">
      <label>Soru<input value={question} maxLength={120} required onChange={(event) => setQuestion(event.target.value)} /></label>
      {options.map((option, index) => <label key={index}>{index + 1}. seçenek
        <input value={option} maxLength={80} required onChange={(event) =>
          setOptions((current) => current.map((item, i) => i === index ? event.target.value : item))} />
      </label>)}
      <div className="room-poll-actions">
        <button type="button" className="secondary-button" disabled={busy || options.length >= 6} onClick={() => setOptions([...options, ''])}>Seçenek ekle</button>
        {options.length > 2 && <button type="button" className="secondary-button" disabled={busy} onClick={() => setOptions(options.slice(0, -1))}>Son seçeneği kaldır</button>}
        <button className="primary-button" disabled={!connected || busy}>{busy ? 'Başlatılıyor…' : 'Anketi başlat'}</button>
      </div>
      {error && <p className="form-error" role="alert">{error}</p>}
    </form>}
  </section>
}

export function RoomPollCard({ state, serverOffset, connected, canVote, onVote, canClose = false, onClose }: {
  state: RoomPollPersonal | null
  serverOffset: number
  connected: boolean
  canVote: boolean
  onVote: (id: string, option: number) => Promise<unknown>
  canClose?: boolean
  onClose?: (id: string) => Promise<unknown>
}) {
  const [now, setNow] = useState(() => Date.now())
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [closing, setClosing] = useState(false)
  const poll = state?.poll
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [])
  if (!poll) return null
  const seconds = Math.max(0, Math.ceil((poll.endsAt - (now + serverOffset)) / 1000))
  const total = poll.counts.reduce((sum, count) => sum + count, 0)
  const vote = async (index: number) => {
    setBusy(true); setError(null)
    try { await onVote(poll.id, index) }
    catch (e) { setError(e instanceof Error ? e.message : 'Oy kaydedilemedi.') }
    finally { setBusy(false) }
  }
  const close = async () => {
    if (!onClose) return
    setClosing(true); setError(null)
    try { await onClose(poll.id) }
    catch (e) { setError(e instanceof Error ? e.message : 'Anket kapatılamadı.') }
    finally { setClosing(false) }
  }
  return <section className="room-poll-card" aria-label="Oda anketi">
    <header><strong>Anket</strong><span>{seconds > 0 ? `${seconds} saniye` : 'Anket sona erdi'}</span></header>
    <p>{poll.question}</p><small>Anonim oylama · Oyunu değiştirebilirsin</small>
    <div className="room-poll-options">
      {poll.options.map((option, index) => <button key={index} type="button"
        aria-pressed={state.myVote === index} disabled={!connected || !canVote || busy || seconds === 0}
        onClick={() => void vote(index)}>
        <span>{option}</span><b>{poll.counts[index] ?? 0} oy</b>
      </button>)}
    </div>
    <small>{total} oy · Yalnızca toplamlar görünür</small>
    {seconds === 0 && canClose && <button type="button" className="secondary-button" disabled={!connected || closing}
      onClick={() => void close()}>{closing ? 'Kapatılıyor…' : 'Anketi kapat'}</button>}
    {error && <p className="form-error" role="alert">{error}</p>}
  </section>
}
