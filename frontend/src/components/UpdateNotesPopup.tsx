import { useEffect, useRef, useState } from 'react'
import { AUTH_TOKEN_KEY, getUpdateNotesSeen, markUpdateNotesSeen } from '../lib/api'
import { UPDATE_NOTES, UPDATE_NOTES_VERSION } from '../lib/updateNotes'

type UpdateNotesStatus = { token: string; seen: boolean; error?: string }

const isCurrentSession = (token: string) => {
  try {
    return window.localStorage.getItem(AUTH_TOKEN_KEY) === token
  } catch {
    return false
  }
}

export function UpdateNotesPopup({ blocked }: { blocked: boolean }) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const [sessionToken, setSessionToken] = useState(() => {
    try {
      return window.localStorage.getItem(AUTH_TOKEN_KEY)
    } catch {
      return null
    }
  })
  const [status, setStatus] = useState<UpdateNotesStatus | null>(null)
  const [persistError, setPersistError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [retry, setRetry] = useState(0)

  useEffect(() => {
    const syncSession = () => {
      try {
        setSessionToken(window.localStorage.getItem(AUTH_TOKEN_KEY))
      } catch {
        setSessionToken(null)
      }
      setPersistError(null)
    }
    window.addEventListener('togetherly:session-changed', syncSession)
    window.addEventListener('storage', syncSession)
    return () => {
      window.removeEventListener('togetherly:session-changed', syncSession)
      window.removeEventListener('storage', syncSession)
    }
  }, [])

  useEffect(() => {
    if (!sessionToken) return
    let active = true
    void getUpdateNotesSeen(UPDATE_NOTES_VERSION)
      .then(({ seen }) => {
        if (active && isCurrentSession(sessionToken))
          setStatus({ token: sessionToken, seen })
      })
      .catch((error: unknown) => {
        if (active && isCurrentSession(sessionToken)) {
          setStatus({
            token: sessionToken,
            seen: false,
            error: error instanceof Error ? error.message : 'Güncelleme notu durumu yüklenemedi.',
          })
        }
      })
    return () => { active = false }
  }, [retry, sessionToken])

  const currentStatus = sessionToken && status?.token === sessionToken ? status : null
  const visible = Boolean(currentStatus && !currentStatus.error && !currentStatus.seen)

  useEffect(() => {
    const dialog = dialogRef.current
    if (visible && !blocked && dialog && !dialog.open) dialog.showModal()
    else if ((!visible || blocked) && dialog?.open) dialog.close()
  }, [blocked, visible])

  const dismiss = async () => {
    if (!sessionToken || busy) return
    if (!isCurrentSession(sessionToken)) return
    setBusy(true)
    setPersistError(null)
    try {
      const { seen } = await markUpdateNotesSeen(UPDATE_NOTES_VERSION)
      if (!seen) throw new Error('Güncelleme notu görüldü olarak kaydedilmedi.')
      if (isCurrentSession(sessionToken))
        setStatus({ token: sessionToken, seen })
    } catch (error) {
      setPersistError(error instanceof Error ? error.message : 'Güncelleme notları kaydedilemedi.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      {currentStatus?.error && (
        <div className="update-notes-error" role="alert">
          <span>Güncelleme notu durumu yüklenemedi: {currentStatus.error}</span>
          <button type="button" className="secondary-button" onClick={() => setRetry((value) => value + 1)}>Tekrar dene</button>
        </div>
      )}
      <dialog ref={dialogRef} className="update-notes-popup" aria-labelledby="update-notes-title"
        onCancel={(event) => { event.preventDefault(); void dismiss() }}>
        <div className="update-notes-header">
          <div className="welcome-popup-icon" aria-hidden="true">✦</div>
          <small>YENİ GÜNCELLEME</small>
          <h2 id="update-notes-title">Yenilikler</h2>
        </div>
        <div className="update-notes-list">
          {UPDATE_NOTES.map((note) => (
            <article key={note.title}>
              <h3>{note.title}</h3>
              <p>{note.detail}</p>
            </article>
          ))}
        </div>
        {persistError && <p className="form-error" role="alert">Not kaydedilemedi: {persistError}</p>}
        <button type="button" className="primary-button" disabled={busy} onClick={() => void dismiss()}>
          {busy ? 'Kaydediliyor…' : 'Anladım'}
        </button>
      </dialog>
    </>
  )
}
