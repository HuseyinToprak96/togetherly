import { TransientError } from './TransientError'
import { useState, type FormEvent } from 'react'
import { searchYouTube, type YouTubeSearchResult } from '../lib/api'

type Props = {
  onAdd: (url: string) => Promise<unknown>
  onPlayNow: (result: YouTubeSearchResult) => Promise<unknown>
  onClose: () => void
  queueOnly?: boolean
}

export function YouTubeSearch({ onAdd, onPlayNow, onClose, queueOnly = false }: Props) {
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<YouTubeSearchResult[]>([])
  const [searching, setSearching] = useState(false)
  const [addingId, setAddingId] = useState<string | null>(null)
  const [playingId, setPlayingId] = useState<string | null>(null)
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

  const playNow = async (result: YouTubeSearchResult) => {
    setPlayingId(result.videoId)
    setError(null)
    try {
      await onPlayNow(result)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Video oynatılamadı.')
    } finally {
      setPlayingId(null)
    }
  }

  return (
    <section className="youtube-search">
      <div className="youtube-search-heading">
        <strong>YouTube'da ara</strong>
        {(searched || results.length > 0 || error) && (
          <button type="button" className="youtube-search-close" onClick={onClose}>Kapat ×</button>
        )}
      </div>
      {queueOnly && <p>En fazla 7 dakikalık YouTube videoları eklenebilir; canlı yayınlar eklenemez.</p>}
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

      {error && <TransientError message={error}><p className="youtube-search-error">{error}</p></TransientError>}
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
              <span className="youtube-result-actions">
                {!queueOnly && <button
                  type="button"
                  className="search-play-button"
                  title="Sıraya eklemeden şimdi oynat"
                  aria-label={`Şimdi oynat: ${result.title}`}
                  disabled={addingId !== null || playingId !== null}
                  onClick={() => void playNow(result)}
                >
                  {playingId === result.videoId ? '…' : '▶ Oynat'}
                </button>}
                <button
                  type="button"
                  className="queue-action"
                  title="Sıraya ekle"
                  aria-label={`Sıraya ekle: ${result.title}`}
                  disabled={addingId !== null || playingId !== null}
                  onClick={() => void add(result)}
                >
                  {addingId === result.videoId ? '…' : '＋'}
                </button>
              </span>
            </article>
          ))}
        </div>
      )}
    </section>
  )
}
