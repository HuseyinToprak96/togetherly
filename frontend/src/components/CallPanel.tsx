import { useEffect, useRef } from 'react'
import { colorFor, initials } from '../lib/people'
import type { Member } from '../lib/types'
import type { useCall } from '../lib/useCall'

type Call = ReturnType<typeof useCall>

function MediaElement({ stream, kind, muted }: { stream: MediaStream; kind: 'video' | 'audio'; muted?: boolean }) {
  const ref = useRef<HTMLVideoElement & HTMLAudioElement>(null)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    if (el.srcObject !== stream) el.srcObject = stream
    // Remote tracks often arrive (or unmute) after srcObject is set, which leaves the element paused.
    const tryPlay = () => void el.play().catch(() => undefined)
    const tracks = stream.getTracks()
    tryPlay()
    stream.addEventListener('addtrack', tryPlay)
    tracks.forEach((t) => t.addEventListener('unmute', tryPlay))
    return () => {
      stream.removeEventListener('addtrack', tryPlay)
      tracks.forEach((t) => t.removeEventListener('unmute', tryPlay))
    }
  }, [stream])
  return kind === 'video' ? <video ref={ref} autoPlay playsInline muted /> : <audio ref={ref} autoPlay muted={muted} />
}

export function CallPanel({ call, members, me, allowCamera }: { call: Call; members: Member[]; me: string; allowCamera: boolean }) {
  const tiles = members.filter((m) => (m.connectionId === me ? call.cam && call.localStream : m.cam && call.streams[m.connectionId]?.getVideoTracks().length))
  const inCall = members.filter((m) => m.mic || m.cam).length

  return (
    <div className="call-panel">
      <div className="call-buttons">
        <button
          className={`call-button microphone ${call.mic ? 'on' : ''}`}
          onClick={call.toggleMic}
          disabled={call.micBusy}
          aria-pressed={call.mic}
          aria-label={call.mic ? 'Mikrofonu kapat' : 'Mikrofonu aç'}
          title={call.mic ? 'Mikrofonu kapat' : 'Mikrofonu aç'}
        >
          <span>{call.mic ? '🎙️' : '🔇'}</span>
          {call.micBusy ? 'İzin isteniyor…' : call.mic ? 'Mikrofon açık · Kapat' : 'Mikrofon kapalı · Aç'}
        </button>
        <button
          className={`call-button ${call.cam ? 'on' : ''}`}
          onClick={call.toggleCam}
          disabled={!allowCamera || call.camBusy}
          aria-pressed={call.cam}
          title={!allowCamera ? 'Kamera public odalarda kapalı' : call.cam ? 'Kamerayı kapat' : 'Kamerayı aç'}
        >
          <span>{call.cam ? '📹' : '📷'}</span>
          {!allowCamera ? 'Kamera public odalarda kapalı' : call.camBusy ? 'İzin isteniyor…' : call.cam ? 'Kamera açık · Kapat' : 'Kamerayı aç'}
        </button>
      </div>
      {inCall > 0 && <p className="call-hint">{inCall} kişi sesli/görüntülü sohbette</p>}
      {call.error && (
        <p className="form-error small" onClick={call.clearError}>
          {call.error}
        </p>
      )}
      {tiles.length > 0 && (
        <div className={`video-grid count-${Math.min(tiles.length, 4)}`}>
          {tiles.map((m) => {
            const stream = m.connectionId === me ? call.localStream! : call.streams[m.connectionId]
            return (
              <div className={`video-tile ${m.connectionId === me ? 'self' : ''}`} key={m.connectionId}>
                <MediaElement stream={stream} kind="video" />
                <span className="tile-name">
                  {m.mic ? '🎙️' : '🔇'} {m.connectionId === me ? 'Sen' : m.displayName}
                </span>
              </div>
            )
          })}
        </div>
      )}
      {Object.entries(call.streams).map(([id, stream]) => (
        <MediaElement key={id} stream={stream} kind="audio" />
      ))}
    </div>
  )
}

export function PeopleList({
  members,
  me,
  canKick,
  isOwner,
  onKick,
  onToggleModerator,
  onAddFriend,
  friendIds,
  friendsLoaded,
  canReport,
  onReport,
}: {
  members: Member[]
  me: string
  canKick: boolean
  isOwner: boolean
  onKick: (connectionId: string) => void
  onToggleModerator: (accountId: string, enabled: boolean) => void
  onAddFriend: (username: string, friendCode?: string) => void
  friendIds: string[]
  friendsLoaded: boolean
  canReport: boolean
  onReport: (accountId: string, displayName: string) => void
}) {
  return (
    <div className="people">
      {members.map((m) => {
        const alreadyFriend = Boolean(m.accountId && friendIds.includes(m.accountId))
        const canAddFriend = m.connectionId !== me && !alreadyFriend && (!m.accountId || friendsLoaded)
        const profile = (
          <>
            <span className="person-avatar" style={{ background: colorFor(m.displayName) }}>
              {initials(m.displayName)}
            </span>
            <span className="person-name">
              <strong>
                {m.displayName}
                {m.connectionId === me && ' (sen)'}
              </strong>
              <small>{m.isRoomOwner ? 'oda kurucusu' : m.canInvite || m.canKick ? 'moderatör' : m.isHost ? 'oturum sunucusu' : 'izliyor'}</small>
            </span>
          </>
        )

        return (
          <div className="person" key={m.connectionId}>
            {canAddFriend ? (
              <button
                type="button"
                className="person-profile-button"
                title="Kullanıcı adına arkadaşlık isteği göndermek için tıkla"
                aria-label={`${m.displayName} kişisini arkadaş olarak ekle`}
                onClick={() => onAddFriend(m.displayName, m.friendCode ?? undefined)}
              >
                {profile}
                <span className="person-add-hint">+ Ekle</span>
              </button>
            ) : profile}
            <span className="person-media">
              {m.mic && <i title="Mikrofon açık">🎙️</i>}
              {m.cam && <i title="Kamera açık">📹</i>}
            </span>
            {isOwner && m.accountId && !m.isRoomOwner && (
              <button
                className="member-action"
                title={m.canInvite || m.canKick ? 'Moderatör izinlerini kaldır' : 'Davet edebilir ve üyeleri odadan çıkarabilir'}
                onClick={() => { if (m.accountId) onToggleModerator(m.accountId, !(m.canInvite || m.canKick)) }}
              >
                {m.canInvite || m.canKick ? 'Yetkiyi al' : 'Moderatör yap'}
              </button>
            )}
            {canReport && m.accountId && m.connectionId !== me && (
              <button className="member-action" onClick={() => { if (m.accountId) onReport(m.accountId, m.displayName) }}>
                Raporla
              </button>
            )}
            {canKick && m.connectionId !== me && !m.isRoomOwner && (
              <button className="member-action danger" onClick={() => onKick(m.connectionId)}>
                Çıkar
              </button>
            )}
          </div>
        )
      })}
    </div>
  )
}
