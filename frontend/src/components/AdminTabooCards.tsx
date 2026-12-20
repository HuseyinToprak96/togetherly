import { TransientError } from './TransientError'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { deleteAdminTabooCard, getAdminTabooCards, saveAdminTabooCard, type AdminTabooCard } from '../lib/api'

export function AdminTabooCards() {
  const [cards, setCards] = useState<AdminTabooCard[] | null>(null)
  const [editing, setEditing] = useState<string | null>(null)
  const [word, setWord] = useState('')
  const [forbidden, setForbidden] = useState(['', '', '', '', ''])
  const [search, setSearch] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const wordInput = useRef<HTMLInputElement>(null)

  const load = async () => {
    setError(null)
    try { setCards(await getAdminTabooCards()) }
    catch (e) { setError(e instanceof Error ? e.message : 'Tabu kartları alınamadı.') }
  }

  useEffect(() => {
    let active = true
    getAdminTabooCards().then((result) => { if (active) setCards(result) })
      .catch((e: unknown) => { if (active) setError(e instanceof Error ? e.message : 'Tabu kartları alınamadı.') })
    return () => { active = false }
  }, [])

  const reset = () => {
    setEditing(null)
    setWord('')
    setForbidden(['', '', '', '', ''])
  }

  const save = async (event: FormEvent) => {
    event.preventDefault()
    setBusy(true)
    setError(null)
    setMessage(null)
    try {
      await saveAdminTabooCard(editing, word, forbidden)
      reset()
      setMessage(editing ? 'Kart güncellendi.' : 'Kart eklendi.')
      await load()
    } catch (e) { setError(e instanceof Error ? e.message : 'Kart kaydedilemedi.') }
    finally { setBusy(false) }
  }

  const remove = async (card: AdminTabooCard) => {
    if (!window.confirm(`“${card.word}” kartı silinsin mi?`)) return
    setBusy(true)
    setError(null)
    setMessage(null)
    try {
      await deleteAdminTabooCard(card.id)
      if (editing === card.id) reset()
      setMessage('Kart silindi.')
      await load()
    } catch (e) { setError(e instanceof Error ? e.message : 'Kart silinemedi.') }
    finally { setBusy(false) }
  }

  const filtered = cards?.filter((card) => card.word.toLocaleLowerCase('tr').includes(search.trim().toLocaleLowerCase('tr')))

  return (
    <section className="admin-taboo-cards" aria-labelledby="admin-taboo-heading">
      <h3 id="admin-taboo-heading">Tabu kartları</h3>
      <p className="account-empty">Kartlar yeni başlayan oyunlarda kullanılır; devam eden oyunlar etkilenmez.</p>
      <form className="account-form" onSubmit={(event) => void save(event)}>
        <label>Hedef kelime<input ref={wordInput} value={word} onChange={(event) => setWord(event.target.value)} maxLength={80} required /></label>
        {forbidden.map((value, index) => (
          <label key={index}>Yasaklı kelime {index + 1}
            <input value={value} maxLength={80} required onChange={(event) => {
              const next = [...forbidden]
              next[index] = event.target.value
              setForbidden(next)
            }} />
          </label>
        ))}
        <div className="admin-item-actions">
          <button className="primary-button" disabled={busy || !cards}>{editing ? 'Değişiklikleri kaydet' : 'Kart ekle'}</button>
          {editing && <button type="button" className="secondary-button" disabled={busy} onClick={reset}>Vazgeç</button>}
        </div>
      </form>
      {error && <TransientError message={error}><p className="form-error" role="alert">{error}</p></TransientError>}
      {message && <p className="account-empty" role="status">{message}</p>}
      {!cards ? (
        error ? <button className="secondary-button" onClick={() => void load()}>Tekrar dene</button> : <p className="account-empty">Kartlar yükleniyor…</p>
      ) : (
        <>
          <label className="taboo-card-search">Kart ara<input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Hedef kelime" /></label>
          <p className="account-empty">{filtered?.length} / {cards.length} kart</p>
          {filtered?.map((card) => (
            <article className="admin-item" key={card.id}>
              <div className="owned-room-info"><strong>{card.word}</strong><small>{card.forbiddenWords.join(' · ')}</small></div>
              <div className="admin-item-actions">
                <button type="button" className="secondary-button" disabled={busy} aria-label={`${card.word} kartını düzenle`} onClick={() => {
                  setEditing(card.id)
                  setWord(card.word)
                  setForbidden([...card.forbiddenWords])
                  setError(null)
                  setMessage(null)
                  wordInput.current?.focus()
                }}>Düzenle</button>
                <button type="button" className="secondary-button" disabled={busy} aria-label={`${card.word} kartını sil`} onClick={() => void remove(card)}>Sil</button>
              </div>
            </article>
          ))}
        </>
      )}
    </section>
  )
}
