import { TransientError } from './TransientError'
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { API_BASE, getAvatarCatalog, type AvatarGroup, type AvatarPresentationOptions } from '../lib/api'
import { AvatarSettingsContext, type UploadedAvatar } from '../lib/avatars'

export function AvatarSettingsProvider({ children }: { children: ReactNode }) {
  const [removed, setRemoved] = useState<Record<string, boolean> | null>(null)
  const [customAvatars, setCustomAvatars] = useState<UploadedAvatar[]>([])
  const [error, setError] = useState<string | null>(null)
  const [groups, setGroups] = useState<AvatarGroup[]>([])
  const [options, setOptions] = useState<Record<string, AvatarPresentationOptions>>({})
  const request = useRef(0)

  const refresh = useCallback(async () => {
    const id = ++request.current
    try {
      const result = await getAvatarCatalog()
      if (id === request.current) {
        setRemoved(result.removed)
        setGroups(result.groups)
        setOptions(result.options)
        setCustomAvatars(result.customAvatars.map((avatar) => ({
          ...avatar,
          imageUrl: `${API_BASE}/api/avatars/custom/${encodeURIComponent(avatar.id)}/image`,
        })))
        setError(null)
      }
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
    <AvatarSettingsContext.Provider value={{ removed, customAvatars, error, groups, options, refresh }}>
      {error && <div role="alert"><TransientError message={error}><p className="form-error">Avatar ayarları alınamadı: {error}</p></TransientError><button className="secondary-button" onClick={() => void refresh()}>Tekrar dene</button></div>}
      {children}
    </AvatarSettingsContext.Provider>
  )
}
