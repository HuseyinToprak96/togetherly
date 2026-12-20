import { TransientError } from './TransientError'
import { useEffect, useState, type FormEvent } from 'react'
import {
  addTrackToMyPlaylist,
  addTrackToRoomPlaylist,
  createMyPlaylist,
  createRoomPlaylist,
  deleteMyPlaylist,
  deleteRoomPlaylist,
  getMyPlaylists,
  getRoomPlaylists,
  removeTrackFromMyPlaylist,
  removeTrackFromRoomPlaylist,
  type Playlist,
  type PlaylistTrack,
} from '../lib/api'
import type { QueueItem } from '../lib/types'

type Props = {
  roomId: string
  roomPlaylistsEnabled: boolean
  canPlayPlaylists: boolean
  current: QueueItem | null
  addCurrentOpen: boolean
  onCloseAddCurrent: () => void
  onClose: () => void
  onQueueTrack: (url: string) => Promise<QueueItem>
  onQueuePlaylistTrack: (url: string, playlistId: string, trackId: string) => Promise<QueueItem>
  onPlayItem: (id: string) => Promise<unknown>
}

type PlaylistScope = 'room' | 'mine'

export function PlaylistLibrary({ roomId, roomPlaylistsEnabled, canPlayPlaylists, current, addCurrentOpen, onCloseAddCurrent, onClose, onQueueTrack, onQueuePlaylistTrack, onPlayItem }: Props) {
  const [scope, setScope] = useState<PlaylistScope>(roomPlaylistsEnabled ? 'room' : 'mine')
  const [roomPlaylists, setRoomPlaylists] = useState<Playlist[]>([])
  const [myPlaylists, setMyPlaylists] = useState<Playlist[]>([])
  const [newName, setNewName] = useState('')
  const [expandedPlaylistId, setExpandedPlaylistId] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const playlists = scope === 'room' ? roomPlaylists : myPlaylists

  useEffect(() => {
    let active = true
    const loadPlaylists = async () => {
      try {
        const [personal, shared] = await Promise.all([
          getMyPlaylists(),
          roomPlaylistsEnabled ? getRoomPlaylists(roomId) : Promise.resolve([]),
        ])
        if (!active) return
        setMyPlaylists(personal)
        setRoomPlaylists(shared)
      } catch (reason) {
        if (active) setError(reason instanceof Error ? reason.message : 'Playlistler yüklenemedi.')
      } finally {
        if (active) setLoading(false)
      }
    }
    void loadPlaylists()
    return () => { active = false }
  }, [roomId, roomPlaylistsEnabled])

  const replacePlaylist = (updated: Playlist) => {
    const update = (items: Playlist[]) => items.map((playlist) => playlist.id === updated.id ? updated : playlist)
    if (scope === 'room') setRoomPlaylists(update)
    else setMyPlaylists(update)
  }

  const createPlaylist = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const name = newName.trim()
    if (!name || busy) return
    setBusy(true)
    setError(null)
    try {
      const created = scope === 'room'
        ? await createRoomPlaylist(roomId, name)
        : await createMyPlaylist(name)
      if (scope === 'room') setRoomPlaylists((items) => [created, ...items])
      else setMyPlaylists((items) => [created, ...items])
      setNewName('')
      setExpandedPlaylistId(created.id)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Playlist oluşturulamadı.')
    } finally {
      setBusy(false)
    }
  }

  const addCurrent = async (playlist: Playlist) => {
    if (!current || busy) return
    setBusy(true)
    setError(null)
    try {
      const track = { url: current.url, title: current.title, author: current.author, provider: current.provider }
      const updated = scope === 'room'
        ? await addTrackToRoomPlaylist(roomId, playlist.id, track)
        : await addTrackToMyPlaylist(playlist.id, track)
      replacePlaylist(updated)
      onCloseAddCurrent()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Şarkı playlist’e eklenemedi.')
    } finally {
      setBusy(false)
    }
  }

  const deletePlaylist = async (playlist: Playlist) => {
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      if (scope === 'room') {
        await deleteRoomPlaylist(roomId, playlist.id)
        setRoomPlaylists((items) => items.filter((item) => item.id !== playlist.id))
      } else {
        await deleteMyPlaylist(playlist.id)
        setMyPlaylists((items) => items.filter((item) => item.id !== playlist.id))
      }
      if (expandedPlaylistId === playlist.id) setExpandedPlaylistId(null)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Playlist silinemedi.')
    } finally {
      setBusy(false)
    }
  }

  const removeTrack = async (playlist: Playlist, track: PlaylistTrack) => {
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      const updated = scope === 'room'
        ? await removeTrackFromRoomPlaylist(roomId, playlist.id, track.id)
        : await removeTrackFromMyPlaylist(playlist.id, track.id)
      replacePlaylist(updated)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Şarkı playlist’ten kaldırılamadı.')
    } finally {
      setBusy(false)
    }
  }

  const queueTrack = async (url: string) => {
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      await onQueueTrack(url)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Şarkı sıraya eklenemedi.')
    } finally {
      setBusy(false)
    }
  }

  const queuePlaylist = async (playlist: Playlist) => {
    if (busy) return
    setBusy(true)
    setError(null)
    let processedCount = 0
    try {
      let firstItem: QueueItem | undefined
      for (const track of playlist.tracks) {
        const item = await onQueuePlaylistTrack(track.url, playlist.id, track.id)
        processedCount++
        firstItem ??= item
      }
      if (firstItem) await onPlayItem(firstItem.id)
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : 'Playlist oynatılamadı.'
      setError(processedCount > 0 ? `${message} ${processedCount} şarkı işlendi; tekrar deneyebilirsin.` : message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="playlist-library" aria-label="Playlistler">
      <header className="playlist-library-heading">
        <div>
          <p className="eyebrow">MÜZİK KÜTÜPHANESİ</p>
          <h2>Playlistler</h2>
        </div>
        <div className="playlist-header-actions">
          {addCurrentOpen && <span className="playlist-add-hint">Şarkıyı eklemek için playlist seç</span>}
          <button type="button" className="playlist-icon-button" aria-label="Playlist panelini kapat" title="Kapat" onClick={onClose}>×</button>
        </div>
      </header>
      <div className="playlist-library-toolbar">
        <div className="playlist-scope-tabs" role="tablist" aria-label="Playlist türü">
          {roomPlaylistsEnabled && <button type="button" role="tab" aria-selected={scope === 'room'} className={scope === 'room' ? 'active' : ''} disabled={busy} onClick={() => setScope('room')}>
            Bu oda
          </button>}
          <button type="button" role="tab" aria-selected={scope === 'mine'} className={scope === 'mine' ? 'active' : ''} disabled={busy} onClick={() => setScope('mine')}>
            Kişisel
          </button>
        </div>
        <form className="playlist-create-form" onSubmit={(event) => void createPlaylist(event)}>
          <input
            aria-label="Yeni playlist adı"
            maxLength={60}
            placeholder="Playlist adı"
            value={newName}
            onChange={(event) => setNewName(event.target.value)}
          />
          <button className="secondary-button" type="submit" disabled={busy || !newName.trim()}>Oluştur</button>
        </form>
      </div>
      {!canPlayPlaylists && <p className="playlist-empty">Bu odada playlist oynatma yetkin yok.</p>}
      {error && <TransientError message={error} onDismiss={() => setError(null)}><p className="form-error playlist-error" role="alert">{error}</p></TransientError>}
      {loading ? <p className="playlist-empty" role="status">Playlistler yükleniyor…</p>
        : playlists.length === 0 ? <p className="playlist-empty">Henüz playlist yok. Bir tane oluştur.</p>
          : (
            <div className="playlist-list">
              {playlists.map((playlist) => {
                const expanded = expandedPlaylistId === playlist.id
                return (
                  <article className={`playlist-card${expanded ? ' expanded' : ''}`} key={playlist.id}>
                    <div className="playlist-card-heading">
                      <button
                        type="button"
                        className="playlist-expand"
                        aria-expanded={expanded}
                        onClick={() => setExpandedPlaylistId(expanded ? null : playlist.id)}
                      >
                        <span className="playlist-expand-icon" aria-hidden="true">{expanded ? '⌄' : '›'}</span>
                        <span className="playlist-name">{playlist.name}<small>{playlist.tracks.length} şarkı · {playlist.createdBy}</small></span>
                      </button>
                      <div className="playlist-actions">
                        {current && addCurrentOpen && (
                          <button type="button" className="playlist-icon-button add-track-to-playlist" title={`${playlist.name} listesine ekle`} aria-label={`${playlist.name} listesine ekle`} disabled={busy} onClick={() => void addCurrent(playlist)}>
                            <span aria-hidden="true">＋</span>
                          </button>
                        )}
                        {canPlayPlaylists && playlist.tracks.length > 0 && (
                          <button type="button" className="playlist-icon-button" title="Playlist'i oynat" aria-label={`${playlist.name} playlist'ini oynat`} disabled={busy} onClick={() => void queuePlaylist(playlist)}>
                            <span aria-hidden="true">▶</span>
                          </button>
                        )}
                        <button type="button" className="playlist-icon-button remove-playlist" title="Playlist'i sil" aria-label={`${playlist.name} playlist'ini sil`} disabled={busy} onClick={() => void deletePlaylist(playlist)}>
                          <span aria-hidden="true">×</span>
                        </button>
                      </div>
                    </div>
                    {expanded && (
                      playlist.tracks.length === 0
                        ? <p className="playlist-empty playlist-empty-nested">Bu playlist henüz boş.</p>
                        : <ul className="playlist-track-list">
                          {playlist.tracks.map((track) => (
                            <li className="playlist-track" key={track.id}>
                              <span className="playlist-track-info">
                                <strong title={track.title}>{track.title}</strong>
                                <small>{track.provider}{track.author ? ` · ${track.author}` : ''}</small>
                              </span>
                              {canPlayPlaylists && <button type="button" className="playlist-icon-button" title="Şarkıyı sıraya ekle" aria-label={`${track.title} şarkısını sıraya ekle`} disabled={busy} onClick={() => void queueTrack(track.url)}>＋</button>}
                              <button type="button" className="playlist-icon-button remove-playlist" title="Şarkıyı playlist'ten kaldır" aria-label={`${track.title} şarkısını playlist'ten kaldır`} disabled={busy} onClick={() => void removeTrack(playlist, track)}>×</button>
                            </li>
                          ))}
                        </ul>
                    )}
                  </article>
                )
              })}
            </div>
          )}
    </section>
  )
}
