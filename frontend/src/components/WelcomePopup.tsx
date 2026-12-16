import { useEffect, useRef, useState } from 'react'
import { getWelcomePopup, type WelcomePopupSettings } from '../lib/api'

const DISMISSED_REVISION_KEY = 'togetherly:welcome-popup-dismissed-revision'

export function WelcomePopup() {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const [settings, setSettings] = useState<WelcomePopupSettings | null>(null)

  useEffect(() => {
    let active = true
    const load = async () => {
      try {
        const next = await getWelcomePopup()
        if (!active) return
        setSettings(next)
      } catch {
        // The application remains usable if the optional notice cannot be loaded.
      }
    }
    void load()
    const refresh = () => void load()
    window.addEventListener('togetherly:welcome-popup-changed', refresh)
    window.addEventListener('focus', refresh)
    return () => {
      active = false
      window.removeEventListener('togetherly:welcome-popup-changed', refresh)
      window.removeEventListener('focus', refresh)
    }
  }, [])

  useEffect(() => {
    if (!settings?.enabled) {
      if (dialogRef.current?.open) dialogRef.current.close()
      return
    }
    const dismissed = window.localStorage.getItem(DISMISSED_REVISION_KEY)
    if (dismissed !== String(settings.revision) && dialogRef.current && !dialogRef.current.open) {
      dialogRef.current.showModal()
    }
  }, [settings])

  const dismiss = () => {
    dialogRef.current?.close()
    if (settings) {
      try {
        window.localStorage.setItem(DISMISSED_REVISION_KEY, String(settings.revision))
      } catch {
        // The notice can still be dismissed when browser storage is unavailable.
      }
    }
  }

  if (!settings?.enabled) return null

  return (
    <dialog ref={dialogRef} className="welcome-popup" aria-labelledby="welcome-popup-title"
      onCancel={(event) => { event.preventDefault(); dismiss() }}>
      <div className="welcome-popup-icon" aria-hidden="true">i</div>
      <h2 id="welcome-popup-title">{settings.title}</h2>
      <p>{settings.message}</p>
      <button type="button" className="primary-button" onClick={dismiss}>Anladım</button>
    </dialog>
  )
}
