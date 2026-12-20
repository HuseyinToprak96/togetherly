import { useEffect, useRef, useState } from 'react'
import { getWelcomePopup, type WelcomePopupSettings } from '../lib/api'

const DISMISSED_DATE_KEY = 'togetherly:welcome-popup-dismissed-date'

const localDate = (date: Date) => [
  date.getFullYear(),
  String(date.getMonth() + 1).padStart(2, '0'),
  String(date.getDate()).padStart(2, '0'),
].join('-')

const dismissedToday = () => {
  try {
    return window.localStorage.getItem(DISMISSED_DATE_KEY) === localDate(new Date())
  } catch {
    return false
  }
}

export function WelcomePopup({ onVisibilityChange }: { onVisibilityChange: (visible: boolean) => void }) {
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
        if (active) onVisibilityChange(Boolean(dialogRef.current?.open))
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
  }, [onVisibilityChange])

  useEffect(() => {
    if (!settings) return
    const shouldShow = settings.enabled && !dismissedToday()
    onVisibilityChange(shouldShow)
    if (!shouldShow) {
      if (dialogRef.current?.open) dialogRef.current.close()
      return
    }
    if (dialogRef.current && !dialogRef.current.open) {
      dialogRef.current.showModal()
    }
  }, [settings, onVisibilityChange])

  const dismiss = () => {
    dialogRef.current?.close()
    onVisibilityChange(false)
    try {
      window.localStorage.setItem(DISMISSED_DATE_KEY, localDate(new Date()))
    } catch {
      // The notice can still be dismissed when browser storage is unavailable.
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
