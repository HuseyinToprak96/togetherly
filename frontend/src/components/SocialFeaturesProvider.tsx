import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { getSocialFeatures, type SocialFeatures } from '../lib/api'
import { SocialFeaturesContext } from '../lib/socialFeatures'

export function SocialFeaturesProvider({ children }: { children: ReactNode }) {
  const [features, setFeatures] = useState<SocialFeatures | null>(null)
  const [appearanceEnabled, setAppearanceEnabled] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const revision = useRef(0)
  const refresh = useCallback(() => {
    const request = ++revision.current
    void getSocialFeatures().then((result) => {
      if (request === revision.current) {
        setFeatures(result)
        setAppearanceEnabled(result['modern-appearance'] === true)
        setError(null)
      }
    }).catch((e: unknown) => {
      if (request === revision.current) {
        setFeatures(null)
        setError(e instanceof Error ? e.message : 'Sosyal özellikler alınamadı.')
      }
    })
  }, [])
  useEffect(() => {
    const activeRevision = revision
    refresh()
    const timer = window.setInterval(refresh, 30000)
    window.addEventListener('togetherly:social-features-changed', refresh)
    window.addEventListener('focus', refresh)
    return () => {
      activeRevision.current++
      window.clearInterval(timer)
      window.removeEventListener('togetherly:social-features-changed', refresh)
      window.removeEventListener('focus', refresh)
    }
  }, [refresh])
  return <SocialFeaturesContext.Provider value={{ features, appearanceEnabled, error, refresh }}>{children}</SocialFeaturesContext.Provider>
}
