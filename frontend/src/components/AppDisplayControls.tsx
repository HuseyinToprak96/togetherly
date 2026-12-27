import { TransientError } from './TransientError'
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Capacitor } from '@capacitor/core'
import { useAppName } from '../lib/appIdentity'

type InstallPrompt = Event & {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

export function AppDisplayControls({ host }: { host: HTMLElement | null }) {
  const appName = useAppName()
  const dialogRef = useRef<HTMLDialogElement>(null)
  const installPrompt = useRef<InstallPrompt | null>(null)
  const [canInstall, setCanInstall] = useState(false)
  const [installing, setInstalling] = useState(false)
  const [fullscreen, setFullscreen] = useState(false)
  const [standalone, setStandalone] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const native = Capacitor.isNativePlatform()

  useEffect(() => {
    if (native) return
    const displayMode = window.matchMedia('(display-mode: standalone), (display-mode: fullscreen)')
    const updateDisplayMode = () => {
      setFullscreen(Boolean(document.fullscreenElement))
      setStandalone(displayMode.matches || ('standalone' in navigator && navigator.standalone === true))
    }
    const beforeInstall = (event: Event) => {
      event.preventDefault()
      installPrompt.current = event as InstallPrompt
      setCanInstall(true)
    }
    const installed = () => {
      installPrompt.current = null
      setCanInstall(false)
      updateDisplayMode()
    }
    updateDisplayMode()
    displayMode.addEventListener('change', updateDisplayMode)
    document.addEventListener('fullscreenchange', updateDisplayMode)
    window.addEventListener('beforeinstallprompt', beforeInstall)
    window.addEventListener('appinstalled', installed)
    if ('serviceWorker' in navigator && window.isSecureContext) {
      // Share the existing notification worker; never cache accounts, API calls or room state.
      void navigator.serviceWorker.register('/message-notifications-sw.js').catch((cause: unknown) => {
        console.error('Uygulama modu hazırlanamadı.', cause)
        setError('Uygulama modu hazırlanamadı. Bağlantını kontrol edip sayfayı yenile.')
      })
    }
    return () => {
      displayMode.removeEventListener('change', updateDisplayMode)
      document.removeEventListener('fullscreenchange', updateDisplayMode)
      window.removeEventListener('beforeinstallprompt', beforeInstall)
      window.removeEventListener('appinstalled', installed)
    }
  }, [native])

  const toggleFullscreen = async () => {
    setError(null)
    dialogRef.current?.close()
    try {
      if (document.fullscreenElement) await document.exitFullscreen()
      else await document.documentElement.requestFullscreen()
    } catch (cause) {
      console.error('Tam ekran modu açılamadı.', cause)
      setError('Tarayıcı tam ekran değişikliğine izin vermedi. Ana ekrana ekleyerek uygulama görünümünü kullanabilirsin.')
      dialogRef.current?.showModal()
    }
  }

  const install = async () => {
    const prompt = installPrompt.current
    if (!prompt || installing) return
    installPrompt.current = null
    setCanInstall(false)
    setInstalling(true)
    setError(null)
    try {
      await prompt.prompt()
      await prompt.userChoice
    } catch (cause) {
      console.error('Uygulama yükleme penceresi açılamadı.', cause)
      setError('Yükleme penceresi açılamadı. Tarayıcı menüsünden ana ekrana eklemeyi dene.')
    } finally {
      setInstalling(false)
    }
  }

  if (!host || native) return null
  return createPortal(
    <>
      <button type="button" className="app-display-button" aria-label="Uygulama ve tam ekran" title="Uygulama ve tam ekran"
        onClick={() => dialogRef.current?.showModal()}>
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <path d="M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5" />
          <rect x="9" y="7" width="6" height="10" rx="1" />
        </svg>
      </button>
      <dialog ref={dialogRef} className="app-display-dialog" aria-labelledby="app-display-title">
        <header className="app-display-heading">
          <h2 id="app-display-title">Uygulama görünümü</h2>
          <button type="button" className="ghost-button" onClick={() => dialogRef.current?.close()}>Kapat</button>
        </header>
        {standalone
          ? <p>{`${appName} uygulama görünümünde açık.`}</p>
          : <p>Tarayıcı çubukları olmadan kullanmak için {appName} uygulamasını ana ekranına ekle ve oradaki simgeden aç.</p>}
        {(fullscreen || document.fullscreenEnabled) && (
          <button type="button" className="secondary-button" onClick={() => void toggleFullscreen()}>
            {fullscreen ? 'Tam ekrandan çık' : 'Tam ekranı aç'}
          </button>
        )}
        {!standalone && (
          <>
            {canInstall && <button type="button" className="primary-button" disabled={installing} onClick={() => void install()}>Uygulamayı yükle</button>}
            <p>iPhone / iPad: Safari menüsünden <strong>Paylaş → Ana Ekrana Ekle</strong>.</p>
            <p>Android: Tarayıcı menüsünden <strong>Uygulamayı yükle</strong> veya <strong>Ana ekrana ekle</strong>.</p>
          </>
        )}
        {error && <TransientError message={error} onDismiss={() => setError(null)}><p className="form-error" role="alert">{error}</p></TransientError>}
      </dialog>
    </>,
    host,
  )
}
