import type { CSSProperties, Ref } from 'react'
import { Avatar } from '../lib/Avatar'
import { useMinimizedBarPosition } from '../lib/useMinimizedBarPosition'
import { RoomActivityBadge, RoomCardCounts } from './RoomVoiceCount'
import type { GameId } from '../lib/games'

export type MinimizedRoomPlayback = {
  playing: boolean
  canToggle: boolean
  canPrevious: boolean
  canNext: boolean
  toggle: () => void
  previous: () => void
  next: () => void
}

export type MinimizedRoomMicrophone = {
  enabled: boolean
  canToggle: boolean
  toggle: () => Promise<void>
}

export type MinimizedRoomSummary = {
  name: string
  displayName: string
  avatarId?: string | null
  voiceCount: number
  voiceCapacity: number | null
  listenerCount: number
  cameraCount?: number
  activeGame: GameId | null
  canUseYouTube: boolean
  playback?: MinimizedRoomPlayback | null
  microphone?: MinimizedRoomMicrophone | null
  themeStyle?: CSSProperties
  themeTone?: 'dark' | 'light'
}

export function MinimizedRoomBar({ summary, unreadCount, onRestore, buttonRef }: {
  summary: MinimizedRoomSummary
  unreadCount: number
  onRestore: () => void
  buttonRef?: Ref<HTMLButtonElement>
}) {
  const { barRef, style, dragHandlers } = useMinimizedBarPosition()
  return <aside ref={barRef} className="minimized-room-bar" aria-label="Küçültülmüş oda"
    data-room-theme-tone={summary.themeTone}
    style={{ ...summary.themeStyle, ...style }}>
    <button type="button" className="minimized-room-drag" aria-label="Oda penceresini yukarı veya aşağı taşı"
      title="Yukarı veya aşağı sürükle" {...dragHandlers}>
      <span aria-hidden="true">⋮⋮</span>
    </button>
    <Avatar avatarId={summary.avatarId} name={summary.displayName} className="minimized-room-avatar" />
    <div className="minimized-room-info">
      <div className="minimized-room-heading">
        <strong>{summary.name}</strong>
      </div>
      <div className="minimized-room-counts">
        <RoomCardCounts voiceCount={summary.voiceCount} voiceCapacity={summary.voiceCapacity} listenerCount={summary.listenerCount} cameraCount={summary.cameraCount}
          afterListeners={<span className="minimized-room-unread" aria-label={`${unreadCount} okunmamış mesaj`} title="Okunmamış mesaj">
            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <path d="M21 11.5a8.5 8.5 0 0 1-8.5 8.5 9 9 0 0 1-4-.9L3 21l1.9-5.5a9 9 0 0 1-.9-4A8.5 8.5 0 0 1 12.5 3a8.5 8.5 0 0 1 8.5 8.5Z" />
            </svg>
            {unreadCount}
          </span>}
          activity={summary.activeGame || summary.canUseYouTube ? <>
            {summary.activeGame && <RoomActivityBadge activity={summary.activeGame} />}
            {summary.canUseYouTube && <RoomActivityBadge activity="youtube" />}
          </> : null} />
      </div>
    </div>
    {summary.canUseYouTube && summary.playback && (
      <div className="minimized-room-playback" aria-label="YouTube oynatma kontrolleri">
        {summary.playback.canPrevious && <button type="button" className="minimized-room-playback-button"
          aria-label="Önceki şarkı" title="Önceki şarkı" onClick={summary.playback.previous}>
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor"><path d="M6 5h2v14H6zm13 0v14L9 12z" /></svg>
        </button>}
        <button type="button" className="minimized-room-playback-button minimized-room-playback-toggle"
          disabled={!summary.playback.canToggle} aria-label={summary.playback.playing ? 'Duraklat' : 'Oynat'}
          title={summary.playback.playing ? 'Duraklat' : 'Oynat'} onClick={summary.playback.toggle}>
          {summary.playback.playing
            ? <svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor"><path d="M7 5h4v14H7zm6 0h4v14h-4z" /></svg>
            : <svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor"><path d="M7 4v16l13-8z" /></svg>}
        </button>
        {summary.playback.canNext && <button type="button" className="minimized-room-playback-button"
          aria-label="Sonraki şarkı" title="Sonraki şarkı" onClick={summary.playback.next}>
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor"><path d="M16 5h2v14h-2zM5 5v14l10-7z" /></svg>
        </button>}
      </div>
    )}
    {summary.microphone && (
      <button type="button" className={`minimized-room-playback-button minimized-room-microphone${summary.microphone.enabled ? ' is-on' : ''}`}
        disabled={!summary.microphone.canToggle}
        aria-label={summary.microphone.enabled ? 'Mikrofonu kapat' : 'Mikrofonu aç'}
        aria-pressed={summary.microphone.enabled} title={summary.microphone.enabled ? 'Mikrofonu kapat' : 'Mikrofonu aç'}
        onClick={() => void summary.microphone?.toggle()}>
        {summary.microphone.enabled
          ? <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="9" y="2" width="6" height="13" rx="3" /><path d="M5 10v2a7 7 0 0 0 14 0v-2M12 19v3m-4 0h8" /></svg>
          : <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M9 9v3a3 3 0 0 0 5.12 2.12M15 9V5a3 3 0 0 0-5.83-.91M5 10v2a7 7 0 0 0 11.95 4.95M19 10v2a7 7 0 0 1-.6 2.85M12 19v3m-4 0h8M3 3l18 18" /></svg>}
      </button>
    )}
    <button ref={buttonRef} className="secondary-button" onClick={onRestore}>Odaya dön</button>
  </aside>
}
