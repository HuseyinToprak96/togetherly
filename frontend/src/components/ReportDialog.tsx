import { useEffect, useRef, useState } from 'react'
import { Icon } from './Icons'

const reasons = ['Uygunsuz davranış', 'Uygunsuz kullanıcı adı', '18 yaşından küçük olabileceğini düşünüyorum', 'Spam veya reklam', 'Diğer']

type Props = {
  name: string
  busy: boolean
  error: string | null
  onSubmit: (reason: string) => void
  onCancel: () => void
}

export function ReportDialog({ name, busy, error, onSubmit, onCancel }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [selected, setSelected] = useState('')
  const [other, setOther] = useState('')
  const reason = selected === 'Diğer' ? other.trim() : selected
  useEffect(() => { dialog.current?.showModal() }, [])
  return <dialog ref={dialog} className="room-report-dialog" aria-labelledby="room-report-title"
    onCancel={(event) => { event.preventDefault(); if (!busy) onCancel() }}>
    <form onSubmit={(event) => { event.preventDefault(); if (reason.length >= 5) onSubmit(reason) }}>
      <header>
        <span className="room-report-icon" aria-hidden="true"><Icon name="blocked" /></span>
        <div><h2 id="room-report-title">{name} kişisini raporla</h2></div>
        <button type="button" className="ghost-button room-report-close" aria-label="Kapat" disabled={busy} onClick={onCancel}>×</button>
      </header>
      <p>Bir neden seç. Raporunu kaldırana kadar bu kişinin mesajları gizlenir.</p>
      <fieldset>
        <legend>Rapor nedeni</legend>
        {reasons.map((item) => <label className="room-report-option" key={item}>
          <input type="radio" name="report-reason" value={item} checked={selected === item}
            onChange={() => setSelected(item)} /> <span>{item}</span>
        </label>)}
      </fieldset>
      {selected === 'Diğer' && <>
        <label htmlFor="room-report-other">Açıklama</label>
        <textarea id="room-report-other" required minLength={5} maxLength={500} value={other}
          onChange={(event) => setOther(event.target.value)} />
        <small>{other.length}/500 · En az 5 karakter</small>
      </>}
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="room-report-actions">
        <button type="button" className="secondary-button" disabled={busy} onClick={onCancel}>İptal</button>
        <button type="submit" className="primary-button" disabled={busy || reason.length < 5}>Rapor gönder</button>
      </div>
    </form>
  </dialog>
}
