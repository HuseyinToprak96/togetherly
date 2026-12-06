import { useState, type FormEvent } from 'react'
import { searchYouTube, type YouTubeSearchResult } from '../lib/api'

type Props = { onAdd: (url: string) => Promise<unknown> }

export function YouTubeSearch({ onAdd }: Props) {
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<YouTubeSearchResult[]>([])
  const [searching, setSearching] = useState(false)
  const [addingId, setAddingId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [searched, setSearched] = useState(false)

  const search = async (event: FormEvent) => {
    event.preventDefault()
    if (query.trim().length < 2) {
      setError('Arama için en az 2 karakter yaz.')
      return
    }

    setSearching(true)
    setError(null)
    setSearched(true)
    try {
      setResults(await searchYouTube(query.trim()))
    } catch (e) {
      setResults([])
      setError(e instanceof Error ? e.message : 'YouTube araması başarısız oldu.')
    } finally {
      setSearching(false)
    }
  }

  const add = async (result: YouTubeSearchResult) => {
    setAddingId(result.videoId)
    setError(null)
    try {
      await onAdd(`https://www.youtube.com/watch?v=${result.videoId}`)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Video sıraya eklenemedi.')
    } finally {
      setAddingId(null)
    }
  }

  return (
    <section className="youtube-search">
      <form className="youtube-search-form" onSubmit={search}>
        <span className="youtube-search-icon" aria-hidden="true">▶</span>
        <input
          aria-label="YouTube'da ara"
          value={query}
          maxLength={100}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="YouTube'da video ara…"
        />
        <button className="secondary-button" disabled={searching || query.trim().length < 2}>
          {searching ? 'Aranıyor…' : 'Ara'}
        </button>
      </form>

      {error && <p className="youtube-search-error">{error}</p>}
      {searched && !searching && !error && results.length === 0 && <p className="youtube-search-empty">Sonuç bulunamadı.</p>}

      {results.length > 0 && (
        <div className="youtube-results">
          {results.map((result) => (
            <article className="youtube-result" key={result.videoId}>
              {result.thumbnailUrl ? (
                <img src={result.thumbnailUrl} alt="" loading="lazy" />
              ) : (
                <span className="youtube-result-placeholder">▶</span>
              )}
              <span className="youtube-result-info">
                <strong title={result.title}>{result.title}</strong>
                <small>{result.channelTitle}</small>
              </span>
              <button
                className="queue-action"
                title="Odaya ekle"
                aria-label={`Odaya ekle: ${result.title}`}
                disabled={addingId !== null}
                onClick={() => void add(result)}
              >
                {addingId === result.videoId ? '…' : '＋'}
              </button>
            </article>
          ))}
        </div>
      )}
    </section>
  )
}
