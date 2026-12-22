import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ownerReturnSeconds } from '../lib/ownerReturnCountdown'

export function OwnerReturnCountdown({ deadline, serverOffset }: { deadline: number; serverOffset: number }) {
  const [now, setNow] = useState(() => Date.now())
  const dialogRef = useRef<HTMLDialogElement>(null)
  const seconds = ownerReturnSeconds(deadline, now + serverOffset)
  const visible = seconds !== null && seconds > 0

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 100)
    return () => window.clearInterval(timer)
  }, [])

  useLayoutEffect(() => {
    const dialog = dialogRef.current
    if (!dialog || !visible) return
    dialog.showModal()
    const observer = new MutationObserver((mutations) => {
      if (mutations.some(({ target }) => target !== dialog && target instanceof HTMLDialogElement && target.open && target.matches(':modal'))) {
        dialog.close()
        dialog.showModal()
      }
    })
    observer.observe(document.body, { subtree: true, attributes: true, attributeFilter: ['open'] })
    return () => { observer.disconnect(); dialog.close() }
  }, [visible])

  if (seconds === null) return null

  if (seconds === 0) return createPortal(
    <div className="owner-return-pending" role="status">Kuruculuk aktarılıyor…</div>,
    document.body,
  )

  return createPortal(
    <dialog ref={dialogRef} className="owner-return-countdown" aria-label="Kurucunun dönmesi bekleniyor" onCancel={(event) => event.preventDefault()}>
      <div role="status" aria-live="polite">
        <p>Kurucunun dönmesi bekleniyor</p>
        <strong>{seconds}</strong>
        <small>Süre dolunca kuruculuk yeniden belirlenir.</small>
      </div>
    </dialog>,
    document.body,
  )
}
