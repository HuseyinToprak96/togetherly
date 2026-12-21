import { useEffect, useRef, useState, type ReactNode } from 'react'

const ERROR_DISPLAY_MS = 3000

export function TransientError({ message, children, onDismiss, showDismissButton = true }: {
  message: string | null | undefined
  children: ReactNode
  onDismiss?: () => void
  showDismissButton?: boolean
}) {
  if (!message) return null
  return <TimedError key={message} onDismiss={onDismiss} showDismissButton={showDismissButton}>{children}</TimedError>
}

function TimedError({ children, onDismiss, showDismissButton }: {
  children: ReactNode
  onDismiss?: () => void
  showDismissButton: boolean
}) {
  const [visible, setVisible] = useState(true)
  const dismissRef = useRef(onDismiss)
  const timerRef = useRef<number | null>(null)

  useEffect(() => { dismissRef.current = onDismiss }, [onDismiss])

  const dismiss = () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current)
      timerRef.current = null
    }
    setVisible(false)
    dismissRef.current?.()
  }

  useEffect(() => {
    window.dispatchEvent(new Event('togetherly:ui-error'))
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null
      dismiss()
    }, ERROR_DISPLAY_MS)
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current)
    }
  }, [])

  return visible ? (
    <div className="transient-error">
      {children}
      {showDismissButton && (
        <button
          type="button"
          className="transient-error-dismiss"
          aria-label="Bildirimi kapat"
          title="Kapat"
          onClick={(event) => {
            event.stopPropagation()
            dismiss()
          }}
        >×</button>
      )}
    </div>
  ) : null
}
