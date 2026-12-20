import { useEffect, useRef, useState, type ReactNode } from 'react'

const ERROR_DISPLAY_MS = 10000

export function TransientError({ message, children, onDismiss }: {
  message: string | null | undefined
  children: ReactNode
  onDismiss?: () => void
}) {
  if (!message) return null
  return <TimedError key={message} onDismiss={onDismiss}>{children}</TimedError>
}

function TimedError({ children, onDismiss }: { children: ReactNode; onDismiss?: () => void }) {
  const [visible, setVisible] = useState(true)
  const dismissRef = useRef(onDismiss)

  useEffect(() => { dismissRef.current = onDismiss }, [onDismiss])

  useEffect(() => {
    window.dispatchEvent(new Event('togetherly:ui-error'))
    const timer = window.setTimeout(() => {
      setVisible(false)
      dismissRef.current?.()
    }, ERROR_DISPLAY_MS)
    return () => window.clearTimeout(timer)
  }, [])

  return visible ? children : null
}
