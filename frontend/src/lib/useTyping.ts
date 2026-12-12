import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'

export function useTypingState() {
  const [entries, setEntries] = useState<Record<string, { name: string; expiresAt: number }>>({})
  const update = useCallback((id: string, name: string, active: boolean) => {
    setEntries((current) => {
      if (active) return { ...current, [id]: { name, expiresAt: Date.now() + 6500 } }
      const next = { ...current }
      delete next[id]
      return next
    })
  }, [])
  const clear = useCallback(() => setEntries({}), [])
  useEffect(() => {
    const timer = window.setInterval(() => {
      const now = Date.now()
      setEntries((current) => {
        if (Object.values(current).every((entry) => entry.expiresAt > now)) return current
        return Object.fromEntries(Object.entries(current).filter(([, entry]) => entry.expiresAt > now))
      })
    }, 500)
    return () => window.clearInterval(timer)
  }, [])
  return { names: [...new Set(Object.values(entries).map((entry) => entry.name))], update, clear }
}

export function useTypingSender(send: (active: boolean) => Promise<unknown>, onError: (error: unknown) => void) {
  const sendRef = useRef(send)
  const errorRef = useRef(onError)
  const active = useRef(false)
  const lastSent = useRef(0)
  const timer = useRef<number | null>(null)
  const mounted = useRef(true)
  const pending = useRef<Promise<void>>(Promise.resolve())
  useLayoutEffect(() => {
    sendRef.current = send
    errorRef.current = onError
  }, [send, onError])
  const notify = useCallback((value: boolean) => {
    const send = sendRef.current
    pending.current = pending.current.then(() => send(value)).then(() => undefined).catch((error: unknown) => {
      if (mounted.current) errorRef.current(error)
      else console.error('Yazma durumu gönderilemedi.', error)
    })
  }, [])
  const stop = useCallback(() => {
    if (timer.current !== null) window.clearTimeout(timer.current)
    timer.current = null
    if (active.current) {
      active.current = false
      notify(false)
    }
  }, [notify])
  const change = useCallback((hasText: boolean) => {
    if (!hasText) { stop(); return }
    const now = Date.now()
    if (!active.current || now - lastSent.current >= 1000) {
      active.current = true
      lastSent.current = now
      notify(true)
    }
    if (timer.current !== null) window.clearTimeout(timer.current)
    timer.current = window.setTimeout(stop, 2000)
  }, [notify, stop])
  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false; stop() }
  }, [stop])
  return { change, stop }
}
