import { useEffect, useState, type ReactNode } from 'react'
import { getAppIdentity } from '../lib/api'
import { AppNameContext } from '../lib/appIdentity'

export function AppIdentityProvider({ children }: { children: ReactNode }) {
  const [name, setName] = useState('MIMO')
  useEffect(() => {
    let active = true
    let revision = 0
    const refresh = () => {
      const current = ++revision
      void getAppIdentity().then((identity) => {
        if (active && current === revision) setName(identity.name)
      }).catch((error: unknown) => {
        console.error('Uygulama adı alınamadı.', error)
      })
    }
    refresh()
    const timer = window.setInterval(refresh, 30000)
    window.addEventListener('focus', refresh)
    window.addEventListener('togetherly:app-identity-changed', refresh)
    return () => {
      active = false
      window.clearInterval(timer)
      window.removeEventListener('focus', refresh)
      window.removeEventListener('togetherly:app-identity-changed', refresh)
    }
  }, [])
  useEffect(() => {
    document.title = `${name} | Arkadaşlarınla Birlikte İzle ve Sohbet Et`
    document.querySelector('meta[name="apple-mobile-web-app-title"]')?.setAttribute('content', name)
    document.querySelector('meta[property="og:site_name"]')?.setAttribute('content', name)
    for (const selector of ['meta[property="og:title"]', 'meta[name="twitter:title"]'])
      document.querySelector(selector)?.setAttribute('content', document.title)
  }, [name])
  return <AppNameContext.Provider value={name}>{children}</AppNameContext.Provider>
}
