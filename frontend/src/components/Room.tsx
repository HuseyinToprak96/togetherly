import { useCallback, useEffect, useState } from 'react'
import { useCall } from '../lib/useCall'
import { useRoom } from '../lib/useRoom'
import { CallPanel, PeopleList } from './CallPanel'
import { Chat } from './Chat'
import { CountdownOverlay } from './CountdownOverlay'
import { Player } from './Player'
import { Queue } from './Queue'
import { YouTubeSearch } from './YouTubeSearch'

type Props = { code: string; name: string; onLeave: () => void }

export function Room({ code, name, onLeave }: Props) {
  const room = useRoom(code, name)
  const { room: state, status } = room
  const call = useCall({ me: state?.you, members: state?.members ?? [], signal: room.signal, onSignal: room.onSignal, setMedia: room.setMedia })
  const [copied, setCopied] = useState(false)
  const [tab, setTab] = useState<'chat' | 'people'>('chat')
  const [showYouTubeSearch, setShowYouTubeSearch] = useState(true)

  useEffect(() => {
    if (room.roomDeleted) onLeave()
  }, [room.roomDeleted, onLeave])

  const current = state?.currentItem ?? state?.queue.find((q) => q.id === state.playback.itemId) ?? null
  const inviteUrl = `${location.origin}/?oda=${code}`

  const { addToQueue, playYouTubeNow, next, clearCountdown } = room

  const share = async () => {
    if (navigator.share && matchMedia('(pointer: coarse)').matches) {
      await navigator.share({ title: 'togetherly', text: `${state?.name} odasına katıl`, url: inviteUrl }).catch(() => undefined)
      return
    }
    await navigator.clipboard.writeText(inviteUrl).catch(() => undefined)
    setCopied(true)
    window.setTimeout(() => setCopied(false), 2000)
  }

  const handleEnded = useCallback((itemId: string) => void next(itemId), [next])

  if (!state) {
    return (
      <main className="loading-screen">
        <span className="brand-mark spin">◒</span>
        {status === 'offline' ? (
          <>
            <p>{room.error ?? 'Sunucuya bağlanılamadı.'}</p>
            <button className="secondary-button" onClick={onLeave}>
              Ana sayfaya dön
            </button>
          </>
        ) : (
          <p>Odaya bağlanılıyor…</p>
        )}
      </main>
    )
  }

  return (
    <main className="app-shell">
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark">◒</span>
          <span>togetherly</span>
        </div>
        <div className="room-pill">
          <span className={`live-dot ${status}`} />
          <span>
            {state.name} · <strong>{state.members.length} kişi</strong>
          </span>
        </div>
        <div className="top-actions">
          <button className="share-button" onClick={share}>
            {copied ? '✓ Link kopyalandı' : `🔗 Davet et · ${state.joinCode}`}
          </button>
          <button className="ghost-button" onClick={onLeave}>
            Ayrıl
          </button>
        </div>
      </header>
      {status === 'reconnecting' && <div className="banner">Bağlantı koptu, yeniden bağlanılıyor…</div>}
      {room.error && (
        <div className="banner error" onClick={room.clearError}>
          {room.error} <span>✕</span>
        </div>
      )}

      <div className="workspace">
        <section className="main-column">
          <div className="player-card">
            <Player
              item={current}
              playback={state.playback}
              serverOffset={state.serverOffset}
              onLocalChange={room.updatePlayback}
              onEnded={handleEnded}
              onCountdown={room.startCountdown}
            />
            {room.countdown && <CountdownOverlay countdown={room.countdown} serverOffset={state.serverOffset} onDone={clearCountdown} />}
          </div>
          {current && (
            <div className="now-row">
              <div>
                <p className="eyebrow">ŞİMDİ OYNATILIYOR</p>
                <h2>{current.title}</h2>
              </div>
              <button className="ghost-button" onClick={() => next(current.id)}>
                Sonraki ⏭
              </button>
            </div>
          )}

          {showYouTubeSearch ? (
            <YouTubeSearch
              onAdd={async (url) => await addToQueue(url)}
              onPlayNow={async (result) => await playYouTubeNow(result.videoId, result.title, result.channelTitle)}
              onClose={() => setShowYouTubeSearch(false)}
            />
          ) : (
            <button className="search-open-button" onClick={() => setShowYouTubeSearch(true)}>
              ▶ <span>YouTube'da video ara</span>
            </button>
          )}

          <div className="section-heading">
            <h2>
              Sıra <span>{state.queue.length}</span>
            </h2>
          </div>
          <Queue queue={state.queue} currentId={state.playback.itemId} onPlay={room.playItem} onRemove={room.removeFromQueue} />
        </section>

        <aside className="side-panel">
          <CallPanel call={call} members={state.members} me={state.you} />
          <div className="side-tabs">
            <button className={tab === 'chat' ? 'active' : ''} onClick={() => setTab('chat')}>
              Sohbet
            </button>
            <button className={tab === 'people' ? 'active' : ''} onClick={() => setTab('people')}>
              Kişiler <span className="online-count">{state.members.length}</span>
            </button>
          </div>
          {tab === 'chat' ? <Chat messages={state.chat} me={state.you} onSend={room.sendChat} /> : <PeopleList members={state.members} me={state.you} />}
        </aside>
      </div>
    </main>
  )
}
