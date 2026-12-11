import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { getSocialFeatures, type SocialFeatures } from '../lib/api'

const SocialFeaturesContext = createContext<{
  features: SocialFeatures | null
  error: string | null
  refresh: () => void
}>({ features: null, error: null, refresh: () => {} })

export function useSocialFeatures() { return useContext(SocialFeaturesContext) }

export function SocialFeaturesProvider({ children }: { children: ReactNode }) {
  const [features, setFeatures] = useState<SocialFeatures | null>(null)
  const [error, setError] = useState<string | null>(null)
  const revision = useRef(0)
  const refresh = useCallback(() => {
    const request = ++revision.current
    void getSocialFeatures().then((result) => {
      if (request === revision.current) { setFeatures(result); setError(null) }
    }).catch((e: unknown) => {
      if (request === revision.current) {
        setFeatures(null)
        setError(e instanceof Error ? e.message : 'Sosyal özellikler alınamadı.')
      }
    })
  }, [])
  useEffect(() => {
    refresh()
    const timer = window.setInterval(refresh, 30000)
    window.addEventListener('togetherly:social-features-changed', refresh)
    window.addEventListener('focus', refresh)
    return () => {
      revision.current++
      window.clearInterval(timer)
      window.removeEventListener('togetherly:social-features-changed', refresh)
      window.removeEventListener('focus', refresh)
    }
  }, [refresh])
  return <SocialFeaturesContext.Provider value={{ features, error, refresh }}>{children}</SocialFeaturesContext.Provider>
}
