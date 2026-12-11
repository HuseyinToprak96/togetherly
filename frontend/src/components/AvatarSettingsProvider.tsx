import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { getRemovedAvatars } from '../lib/api'
import { AvatarSettingsContext } from '../lib/avatars'

export function AvatarSettingsProvider({ children }: { children: ReactNode }) {
  const [removed, setRemoved] = useState<Record<string, boolean> | null>(null)
  const [error, setError] = useState<string | null>(null)
  const request = useRef(0)

  const refresh = useCallback(async () => {
    const id = ++request.current
    try {
      const result = await getRemovedAvatars()
      if (id === request.current) { setRemoved(result); setError(null) }
    } catch (e) {
      if (id === request.current) setError(e instanceof Error ? e.message : 'Avatar ayarları alınamadı.')
    }
  }, [])

  useEffect(() => {
    const activeRequest = request
    void refresh()
    const onRemoved = (event: Event) => {
      const id: unknown = (event as CustomEvent<unknown>).detail
      if (typeof id === 'string') setRemoved((current) => current ? { ...current, [id]: true } : current)
      void refresh()
    }
    const onRefresh = () => { void refresh() }
    window.addEventListener('togetherly:avatar-removed', onRemoved)
    window.addEventListener('togetherly:avatar-settings-refresh', onRefresh)
    window.addEventListener('focus', onRefresh)
    return () => {
      activeRequest.current++
      window.removeEventListener('togetherly:avatar-removed', onRemoved)
      window.removeEventListener('togetherly:avatar-settings-refresh', onRefresh)
      window.removeEventListener('focus', onRefresh)
    }
  }, [refresh])

  return (
    <AvatarSettingsContext.Provider value={{ removed, error }}>
      {error && <div role="alert"><p className="form-error">Avatar ayarları alınamadı: {error}</p><button className="secondary-button" onClick={() => void refresh()}>Tekrar dene</button></div>}
      {children}
    </AvatarSettingsContext.Provider>
  )
}
