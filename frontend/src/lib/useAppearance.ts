import { useEffect, useLayoutEffect, useState } from 'react'

const APPEARANCE_KEY = 'togetherly:appearance'

export function useAppearance(available: boolean) {
  const [appearance, setAppearance] = useState(() => {
    try { return { modern: localStorage.getItem(APPEARANCE_KEY) === 'modern', error: null as string | null } }
    catch { return { modern: false, error: 'Görünüm tercihi okunamadı. Tarayıcı depolama izinlerini kontrol et.' } }
  })

  const choose = (modern: boolean) => {
    try {
      localStorage.setItem(APPEARANCE_KEY, modern ? 'modern' : 'classic')
      setAppearance({ modern, error: null })
    } catch {
      setAppearance((current) => ({ ...current, error: 'Görünüm tercihi kaydedilemedi. Tarayıcı depolama izinlerini kontrol et.' }))
    }
  }

  useLayoutEffect(() => {
    if (available && appearance.modern) document.documentElement.dataset.appearance = 'modern'
    else delete document.documentElement.dataset.appearance
    return () => { delete document.documentElement.dataset.appearance }
  }, [available, appearance.modern])

  useEffect(() => {
    const syncAppearance = (event: StorageEvent) => {
      if (event.key === APPEARANCE_KEY || event.key === null)
        setAppearance({ modern: event.newValue === 'modern', error: null })
    }
    window.addEventListener('storage', syncAppearance)
    return () => window.removeEventListener('storage', syncAppearance)
  }, [])

  return { available, modern: appearance.modern, error: appearance.error, choose }
}
