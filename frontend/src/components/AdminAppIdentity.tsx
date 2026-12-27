import { useEffect, useState, type FormEvent } from 'react'
import { getAppIdentity, setAppIdentity } from '../lib/api'

export function AdminAppIdentity() {
  const [name, setName] = useState('')
  const [loaded, setLoaded] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)
  const [revision, setRevision] = useState(0)
  useEffect(() => {
    let active = true
    void getAppIdentity().then((identity) => {
      if (active) { setName(identity.name); setLoaded(true); setError(null) }
    }).catch((failure: unknown) => {
      if (active) setError(failure instanceof Error ? failure.message : 'Uygulama adı alınamadı.')
    })
    return () => { active = false }
  }, [revision])
  const save = async (event: FormEvent) => {
    event.preventDefault()
    setBusy(true)
    setError(null)
    setSaved(false)
    try {
      const result = await setAppIdentity(name.trim())
      setName(result.name)
      setSaved(true)
      window.dispatchEvent(new Event('togetherly:app-identity-changed'))
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Uygulama adı kaydedilemedi.')
    } finally { setBusy(false) }
  }
  return <section className="admin-section" aria-labelledby="admin-app-identity-title">
    <h2 id="admin-app-identity-title">Uygulama adı</h2>
    <p className="account-empty">Uygulamada ve bildirimlerde görünen adı değiştir.</p>
    {error && <p className="form-error" role="alert">{error}</p>}
    {!loaded && error && <button type="button" className="secondary-button" onClick={() => { setError(null); setRevision((value) => value + 1) }}>Tekrar dene</button>}
    <form className="account-form" onSubmit={(event) => void save(event)}>
      <label>Uygulama adı<input value={name} onChange={(event) => { setName(event.target.value); setSaved(false) }}
        maxLength={40} required disabled={!loaded || busy} /></label>
      <button className="primary-button" disabled={!loaded || busy || !name.trim()}>{busy ? 'Kaydediliyor…' : 'Uygulama adını kaydet'}</button>
    </form>
    {saved && <p className="social-message" role="status">Uygulama adı kaydedildi.</p>}
  </section>
}
