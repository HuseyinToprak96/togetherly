import { TransientError } from './TransientError'
import { ReportedOverlay } from './ReportedOverlay'
import { displayErrorMessage } from '../lib/errorPresentation'
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { Avatar } from '../lib/Avatar'
import { DEFAULT_AVATAR_ID, avatarIdForDisplay, useAvatarSettings } from '../lib/avatars'
import { listenerAccountId, privateMemberName, privateMemberRole } from '../lib/roomMembers'
import { roomThemeStyle, useRoomThemes } from '../lib/roomThemes'
import type { GiftTariff, RoomRights } from '../lib/api'
import type { Member, RoomGiftEffect, RoomLikeEffect, RoomListener } from '../lib/types'
import type { useCall } from '../lib/useCall'
import { RoomLikeButton, RoomLikeCount, RoomLikeEffects } from './RoomLikeReaction'
import { Icon as MemberActionIcon } from './Icons'
import { PairCameraExpand } from './PairCameraExpand'

type Call = ReturnType<typeof useCall>
export function GiftArt({ art }: { art: string }) {
  const illustrations: Record<string, ReactNode> = {
    crown: <><path d="M8 20 18 29 32 12l14 17 10-9-5 29H13Z" fill="#e9a931" stroke="#ffe59a" strokeWidth="2" strokeLinejoin="round" /><path d="M14 43h36l-1 6H15Z" fill="#c77719" /><path d="m18 29 14 9 14-9-3 12H21Z" fill="#ffd66b" /><circle cx="32" cy="38" r="3" fill="#e35a78" /><circle cx="8" cy="19" r="3" fill="#fff1bc" /><circle cx="32" cy="11" r="3" fill="#fff1bc" /><circle cx="56" cy="19" r="3" fill="#fff1bc" /></>,
    diamond: <><path d="m8 25 10-13h28l10 13-24 29Z" fill="#78daf4" stroke="#c1f6ff" strokeWidth="2" strokeLinejoin="round" /><path d="m8 25 24 29-10-29Z" fill="#36a9d8" /><path d="m56 25-24 29 10-29Z" fill="#54bce4" /><path d="m18 12 4 13 10-13 10 13 4-13M8 25h48M22 25l10 29 10-29" fill="none" stroke="#dcfbff" strokeWidth="1.5" strokeLinejoin="round" /><path d="M52 6v7M48.5 9.5h7" stroke="#fff" strokeWidth="2" strokeLinecap="round" /></>,
    star: <><path d="m32 7 7.5 15.5 17 2.5L44 37l3 17-15-8-15 8 3-17L7.5 25l17-2.5Z" fill="#ffd85f" stroke="#fff0a5" strokeWidth="2" strokeLinejoin="round" /><path d="m32 11 1 32-13 7 3-14L12 27l14-2Z" fill="#ffb83d" /><path d="M28 22 32 14l4 8M14 13v6M11 16h6M50 43v6M47 46h6" fill="none" stroke="#fff5c3" strokeWidth="2" strokeLinecap="round" /></>,
    heart: <><path d="M32 53S8 39 8 24c0-7 5-12 12-12 5 0 9 3 12 7 3-4 7-7 12-7 7 0 12 5 12 12 0 15-24 29-24 29Z" fill="#f06488" stroke="#ffb6c8" strokeWidth="2" strokeLinejoin="round" /><path d="M14 23c0-4 3-6 7-6" fill="none" stroke="#fff0f3" strokeWidth="3" strokeLinecap="round" /><path d="M32 48c8-5 17-13 19-21" fill="none" stroke="#dc456f" strokeWidth="2" strokeLinecap="round" /></>,
    flower: <><path d="M32 35v21m0-7c-3-7-8-8-11-8 1 6 5 9 11 9Zm0-4c3-7 8-8 11-8-1 6-5 9-11 9Z" fill="#5caf76" stroke="#9de0a5" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /><g fill="#f68ca9" stroke="#ffd0db" strokeWidth="1.5"><ellipse cx="32" cy="15" rx="6" ry="10" /><ellipse cx="32" cy="31" rx="6" ry="10" /><ellipse cx="24" cy="23" rx="10" ry="6" /><ellipse cx="40" cy="23" rx="10" ry="6" /></g><circle cx="32" cy="23" r="6" fill="#ffd769" stroke="#fff1a8" strokeWidth="1.5" /><circle cx="30" cy="21" r="1.5" fill="#fff6ca" /></>,
    rocket: <><path d="M24 43C21 29 28 15 43 7c5 15 1 30-10 38Z" fill="#dbeaf8" stroke="#a9d8fa" strokeWidth="2" /><path d="m25 33-9 4-2 10 11-5M37 42l-3 10-10 4 3-12" fill="#f27578" /><circle cx="36" cy="23" r="5" fill="#56bfe4" stroke="#fff" strokeWidth="2" /><path d="m23 47-7 11 12-6" fill="#ffb63f" /></>,
    galaxy: <><ellipse cx="32" cy="32" rx="27" ry="12" transform="rotate(-24 32 32)" fill="#8d76d6" stroke="#c6b8ff" strokeWidth="2" /><ellipse cx="32" cy="32" rx="19" ry="6" transform="rotate(-24 32 32)" fill="none" stroke="#f1bbf0" strokeWidth="3" /><circle cx="32" cy="32" r="4" fill="#fff6c1" /><circle cx="17" cy="34" r="2" fill="#fff" /><circle cx="44" cy="24" r="2" fill="#fff" /><path d="M49 8v7m-3.5-3.5h7" stroke="#fff1b7" strokeWidth="2" /></>,
    trophy: <><path d="M18 10h28v12c0 12-6 19-14 19S18 34 18 22Z" fill="#f3bd46" stroke="#ffe59a" strokeWidth="2" /><path d="M18 16H9c0 10 4 15 12 15M46 16h9c0 10-4 15-12 15M32 41v9m-10 5h20m-16-5h12" fill="none" stroke="#ffd976" strokeWidth="4" strokeLinecap="round" /><path d="m32 18 2 5 5 .4-4 3 1 5-4-3-4 3 1-5-4-3 5-.4Z" fill="#fff1ac" /></>,
    castle: <><path d="M11 53V22h8v-6h8v6h10v-6h8v6h8v31Z" fill="#b9a2d9" stroke="#e2d5f3" strokeWidth="2" /><path d="M24 53V40a8 8 0 0 1 16 0v13" fill="#78639c" /><path d="M15 30h5m24 0h5M29 27h6" stroke="#f9de8d" strokeWidth="4" strokeLinecap="round" /><path d="M12 16V8l10 4-10 4" fill="#f38da3" stroke="#ffe1e7" strokeWidth="1.5" /></>,
    planet: <><circle cx="32" cy="32" r="17" fill="#a88be8" stroke="#d7c6ff" strokeWidth="2" /><path d="M18 24c8 2 19 2 27-1M17 37c9 3 20 3 30-1" fill="none" stroke="#dec4f3" strokeWidth="3" /><ellipse cx="32" cy="32" rx="27" ry="8" transform="rotate(-22 32 32)" fill="none" stroke="#f2bc8e" strokeWidth="4" /></>,
    butterfly: <><path d="M30 30C19 7 7 12 9 23c1 6 7 9 15 10-10 2-13 9-9 14 5 6 13-1 16-10M34 30C45 7 57 12 55 23c-1 6-7 9-15 10 10 2 13 9 9 14-5 6-13-1-16-10" fill="#ee91bf" stroke="#ffd0e3" strokeWidth="2" /><path d="M32 28v15m0-15-5-7m5 7 5-7" stroke="#a26aa8" strokeWidth="3" strokeLinecap="round" /><circle cx="17" cy="24" r="3" fill="#ffe0a6" /><circle cx="47" cy="24" r="3" fill="#ffe0a6" /></>,
    rainbow: <><path d="M10 44a22 22 0 0 1 44 0" fill="none" stroke="#f17b84" strokeWidth="7" /><path d="M17 44a15 15 0 0 1 30 0" fill="none" stroke="#ffd16d" strokeWidth="7" /><path d="M24 44a8 8 0 0 1 16 0" fill="none" stroke="#8bdcc8" strokeWidth="7" /><path d="M6 48c0-5 4-8 8-6 2-5 9-3 9 2 5 0 5 7 0 7H11c-3 0-5-1-5-3ZM41 48c0-5 4-8 8-6 2-5 9-3 9 2 5 0 5 7 0 7H46c-3 0-5-1-5-3Z" fill="#edf8ff" /></>,
    moon: <><path d="M42 8a22 22 0 1 0 14 36C37 48 25 27 42 8Z" fill="#ffda75" stroke="#fff2b6" strokeWidth="2" /><path d="M49 14v8m-4-4h8M52 29v5m-2.5-2.5h5" stroke="#fff2c0" strokeWidth="2" strokeLinecap="round" /></>,
    clover: <><path d="M32 33C16 39 12 29 18 24c-7-8 3-15 11-8 3-11 14-8 13 2 11-4 15 8 5 12 8 8-1 17-11 9" fill="#67bf7b" stroke="#b1ebac" strokeWidth="2" /><path d="M32 30c2 11-2 18-7 24" fill="none" stroke="#8bd293" strokeWidth="3" strokeLinecap="round" /></>,
    cupcake: <><path d="M17 34h30l-4 20H21Z" fill="#d992a8" stroke="#ffd1df" strokeWidth="2" /><path d="M22 39l2 11m8-11v11m8-11-2 11" stroke="#f7bdce" strokeWidth="2" /><path d="M16 33c-3-5 0-9 5-9-1-6 5-9 10-6 3-6 11-3 11 3 6-1 9 6 5 12Z" fill="#ffe4d5" stroke="#fff2e9" strokeWidth="2" /><circle cx="32" cy="15" r="5" fill="#e96276" /><path d="M32 10c1-4 4-5 6-5" fill="none" stroke="#88ca8b" strokeWidth="2" /></>,
    coffee: <><path d="M14 24h34v15a12 12 0 0 1-12 12H26a12 12 0 0 1-12-12Z" fill="#d79770" stroke="#ffdbc2" strokeWidth="2" /><path d="M48 28h4a7 7 0 0 1 0 14h-5M10 55h42M24 17c-4-5 4-6 0-11m12 11c-4-5 4-6 0-11" fill="none" stroke="#ffdbc2" strokeWidth="3" strokeLinecap="round" /><path d="M15 27h32" stroke="#8b553b" strokeWidth="3" /></>,
    music: <><path d="M28 43V15l21-5v28" fill="none" stroke="#9fb4ff" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" /><ellipse cx="21" cy="44" rx="9" ry="6" transform="rotate(-20 21 44)" fill="#ee9ec9" /><ellipse cx="42" cy="39" rx="9" ry="6" transform="rotate(-20 42 39)" fill="#ee9ec9" /><path d="M28 23l21-5" stroke="#e0e6ff" strokeWidth="3" /></>,
    cherry: <><path d="M23 33c0-12 5-20 15-25M43 32c2-10 0-18-5-24" fill="none" stroke="#8ec77c" strokeWidth="3" strokeLinecap="round" /><path d="M37 14c3-9 10-9 14-7-1 7-6 10-14 7Z" fill="#80c47e" /><circle cx="21" cy="40" r="12" fill="#e65e74" stroke="#ffb8bf" strokeWidth="2" /><circle cx="43" cy="40" r="12" fill="#d74765" stroke="#ffb8bf" strokeWidth="2" /><path d="M15 37c1-3 3-4 6-4m16 4c1-3 3-4 6-4" fill="none" stroke="#ffe2e2" strokeWidth="2" strokeLinecap="round" /></>,
    sun: <><g stroke="#ffd977" strokeWidth="3" strokeLinecap="round"><path d="M32 5v7M32 52v7M5 32h7M52 32h7M13 13l5 5M46 46l5 5M51 13l-5 5M18 46l-5 5" /></g><circle cx="32" cy="32" r="17" fill="#ffca55" stroke="#fff0a7" strokeWidth="2" /><circle cx="26" cy="30" r="2" fill="#a56a39" /><circle cx="38" cy="30" r="2" fill="#a56a39" /><path d="M27 37c3 3 7 3 10 0" fill="none" stroke="#a56a39" strokeWidth="2" strokeLinecap="round" /></>,
    sparkle: <><path d="M30 7c2 14 5 19 19 22-14 3-17 8-19 22-3-14-6-19-20-22C24 26 27 21 30 7Z" fill="#ffd76e" stroke="#fff1b3" strokeWidth="2" /><path d="M50 41c1 6 3 8 9 9-6 1-8 3-9 9-1-6-3-8-9-9 6-1 8-3 9-9ZM12 7c1 5 2 6 7 7-5 1-6 2-7 7-1-5-2-6-7-7 5-1 6-2 7-7Z" fill="#a9dfff" /></>,
  }
  return <svg className="room-gift-art" aria-hidden="true" viewBox="0 0 64 64">{illustrations[art] ?? illustrations.star}</svg>
}

const giftParticles: Record<string, { motion: 'rise' | 'fall' | 'orbit' | 'burst'; symbols: string[] }> = {
  galaxy: { motion: 'orbit', symbols: ['✦', '·', '✧', '·', '✦'] },
  trophy: { motion: 'fall', symbols: ['🎊', '✦', '🎉', '✦'] },
  crown: { motion: 'burst', symbols: ['✧', '◆', '✧', '◆'] },
  castle: { motion: 'rise', symbols: ['⚑', '✦', '⚑'] },
  planet: { motion: 'orbit', symbols: ['·', '✧', '·', '✦'] },
  diamond: { motion: 'burst', symbols: ['✧', '✦', '✧', '✦'] },
  butterfly: { motion: 'rise', symbols: ['✿', '·', '✿', '·'] },
  rainbow: { motion: 'fall', symbols: ['☁', '💧', '☁', '💧'] },
  moon: { motion: 'orbit', symbols: ['✧', '·', '✦', '·'] },
  heart: { motion: 'rise', symbols: ['♥', '♡', '♥', '♡'] },
  clover: { motion: 'fall', symbols: ['❧', '🍃', '❧', '🍃'] },
  cupcake: { motion: 'fall', symbols: ['•', '▪', '•', '▪', '•'] },
  flower: { motion: 'fall', symbols: ['❀', '·', '❀', '·'] },
  coffee: { motion: 'rise', symbols: ['〰', '〰', '〰'] },
  music: { motion: 'rise', symbols: ['♪', '♫', '♬', '♪'] },
  cherry: { motion: 'fall', symbols: ['🍃', '·', '🍃'] },
  sun: { motion: 'burst', symbols: ['✺', '·', '✺', '·'] },
  sparkle: { motion: 'burst', symbols: ['✧', '✦', '✧', '✦', '✧'] },
  gold: { motion: 'fall', symbols: ['✦', '•', '✦', '•'] },
}

export function RoomGiftEffects({ effects, targetConnectionId }: {
  effects: RoomGiftEffect[]
  targetConnectionId: string
}) {
  return effects.filter((effect) => effect.targetConnectionId === targetConnectionId).map((effect) => (
    <span key={effect.id} className={`room-gift-effect room-gift-effect--${effect.giftId}`} aria-hidden="true">
      {effect.giftId === 'star' && Array.from({ length: 6 }, (_, index) => (
        <span key={index} className="room-gift-echo" style={{
          '--echo-angle': `${index * 60}deg`,
          '--echo-delay': `${index * 90}ms`,
        } as CSSProperties}>
          <GiftArt art="star" />
        </span>
      ))}
      {Object.hasOwn(giftParticles, effect.giftId) && giftParticles[effect.giftId].symbols.map((symbol, index, symbols) => (
        <span key={index} className={`room-gift-particle room-gift-particle--${giftParticles[effect.giftId].motion}`} style={{
          '--particle-x': `${(index - (symbols.length - 1) / 2) * 55}cqi`,
          '--particle-delay': `${index * 100}ms`,
          '--particle-angle': `${index * 360 / symbols.length}deg`,
        } as CSSProperties}>{symbol}</span>
      ))}
      <RoomGiftArt giftId={effect.giftId} />
    </span>
  ))
}

function RoomGiftArt({ giftId }: { giftId: string }) {
  return giftId === 'gold'
    ? <span className="room-gift-effect-gold">🪙</span>
    : <GiftArt art={giftId} />
}

function CameraSwitchIcon() {
  return <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M4 9a8 8 0 0 1 13-3l2 2M19 3v5h-5M20 15a8 8 0 0 1-13 3l-2-2M5 21v-5h5" /><circle cx="12" cy="12" r="2" /></svg>
}

function RoomCardSendIcon({ permanent }: { permanent?: boolean }) {
  return <span className={`room-card-send-icon${permanent === undefined ? ' room-card-send-icon--action' : ''}`} aria-hidden="true">
    {permanent !== undefined && <span>{permanent ? '🎫' : '🎟️'}</span>}
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="m3 11 18-8-8 18-3-7-7-3Z" /><path d="m10 14 5-5" />
    </svg>
  </span>
}

export function MediaElement({ stream, kind, muted }: { stream: MediaStream; kind: 'video' | 'audio'; muted?: boolean }) {
  const ref = useRef<HTMLVideoElement & HTMLAudioElement>(null)
  useLayoutEffect(() => {
    if (kind === 'audio' && ref.current) ref.current.muted = muted === true
  }, [kind, muted])
  useEffect(() => {
    const el = ref.current
    if (!el) return
    if (el.srcObject !== stream) el.srcObject = stream
    // Remote tracks often arrive (or unmute) after srcObject is set, which leaves the element paused.
    const tryPlay = () => { if (el.paused) void el.play().catch(() => undefined) }
    const tracks = stream.getTracks()
    tryPlay()
    stream.addEventListener('addtrack', tryPlay)
    tracks.forEach((t) => t.addEventListener('unmute', tryPlay))
    if (kind === 'audio') {
      document.addEventListener('pointerdown', tryPlay, true)
      document.addEventListener('keydown', tryPlay, true)
    }
    return () => {
      stream.removeEventListener('addtrack', tryPlay)
      tracks.forEach((t) => t.removeEventListener('unmute', tryPlay))
      if (kind === 'audio') {
        document.removeEventListener('pointerdown', tryPlay, true)
        document.removeEventListener('keydown', tryPlay, true)
      }
    }
  }, [stream, kind])
  return kind === 'video' ? <video ref={ref} autoPlay playsInline muted /> : <audio ref={ref} autoPlay muted={muted} />
}

export function CameraPreviewDialog({ call, priceHint, externalError, onDismissError }: {
  call: Call; priceHint?: string; externalError?: string | null; onDismissError?: () => void
}) {
  const previewDialogRef = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    if (call.previewOpen) previewDialogRef.current?.showModal()
  }, [call.previewOpen])

  if (!call.previewOpen) return null
  return (
    <dialog ref={previewDialogRef} className="camera-preview-dialog" aria-label="Kamera önizlemesi"
      onCancel={(event) => { event.preventDefault(); call.cancelCameraPreview() }}>
      <h2>Kamera önizlemesi</h2>
      <p>Onaylayana kadar görüntüyü yalnızca sen görürsün.{priceHint && ` ${priceHint}`}</p>
      <div className={`camera-preview-video${call.cameraFacing === 'user' ? ' mirrored' : ''}`}>
        {call.previewStream ? <MediaElement stream={call.previewStream} kind="video" muted /> : <span>Kamera bekleniyor…</span>}
      </div>
      {(call.error || externalError) && <div className="camera-preview-notice">
        <TransientError message={call.error || externalError} onDismiss={() => { call.clearError(); onDismissError?.() }}>
          <div className="banner error" role="alert">{displayErrorMessage(call.error || externalError || '')}</div>
        </TransientError>
      </div>}
      <div className="camera-preview-actions">
        <button type="button" className="call-button icon-call-button" onClick={call.cancelCameraPreview}
          aria-label="Kamera önizlemesini iptal et" title="İptal et">
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M5 5l14 14M19 5 5 19" /></svg>
        </button>
        <button type="button" className="call-button icon-call-button" onClick={call.switchCamera}
          disabled={call.camBusy || !call.previewStream} aria-label="Ön ve arka kamerayı değiştir" title="Ön ve arka kamerayı değiştir">
          <CameraSwitchIcon />
        </button>
        <button type="button" className="call-button icon-call-button on" onClick={call.confirmCamera}
          disabled={call.camBusy || !call.previewStream} aria-label="Kamerayı paylaş" title="Kamerayı paylaş">
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m5 12 4 4L19 6" /></svg>
        </button>
      </div>
    </dialog>
  )
}

export function CallPanel({
  call,
  members,
  me,
  allowCamera,
  allowMicrophone,
  timeExtension,
  microphoneHint,
  communityControl,
  chatControl,
  embedVideos,
  leaveSeat,
  listenerMemberIds,
  mutedPeerIds,
  externalError,
  onDismissError,
}: {
  call: Call
  members: Member[]
  me: string
  allowCamera: boolean
  allowMicrophone: boolean
  timeExtension?: { disabled: boolean; busy: boolean; title: string; onClick: () => void }
  microphoneHint?: string
  communityControl?: ReactNode
  chatControl?: ReactNode
  embedVideos?: boolean
  leaveSeat?: { disabled: boolean; onClick: () => Promise<void | undefined> }
  listenerMemberIds?: string[]
  mutedPeerIds?: string[]
  externalError?: string | null
  onDismissError?: () => void
}) {
  const [leavingSeat, setLeavingSeat] = useState(false)
  const tiles = members.filter((m) => (m.connectionId === me ? call.cam && call.localStream : m.cam && call.streams[m.connectionId]?.getVideoTracks().length))
  const inCall = members.filter((m) => m.mic || m.cam).length
  const handleLeaveSeat = async () => {
    if (!leaveSeat || leavingSeat) return
    setLeavingSeat(true)
    try { await leaveSeat.onClick() }
    catch { /* The room hook displays the server's error. */ }
    finally { setLeavingSeat(false) }
  }
  return (
    <div className="call-panel">
      <div className="room-call-dock" aria-label="Ses ve görüntü kontrolleri">
        <div className="call-buttons">
          {allowMicrophone && <button
            data-audit-action={call.mic ? 'mic-off' : 'mic-on'}
            className={`call-button microphone icon-call-button ${call.mic ? 'on' : ''}`}
            onClick={call.toggleMic}
            disabled={call.micBusy}
            aria-pressed={call.mic}
            aria-label={call.micBusy ? 'Mikrofon izni bekleniyor' : call.mic ? 'Mikrofonu kapat' : 'Mikrofonu aç'}
            title={call.micBusy ? 'Mikrofon izni bekleniyor' : call.mic ? 'Mikrofonu kapat' : 'Mikrofonu aç'}
          >
            <MemberActionIcon name={call.mic ? 'microphone' : 'microphone-off'} />
          </button>}
          {timeExtension && (
            <button
              className="call-button icon-call-button time-extension-button"
              onClick={timeExtension.onClick}
              disabled={timeExtension.disabled}
              aria-label={timeExtension.busy ? 'Süre uzatılıyor' : timeExtension.title}
              title={timeExtension.busy ? 'Süre uzatılıyor' : timeExtension.title}
            >
              <MemberActionIcon name="time-extension" />
            </button>
          )}
          {allowCamera && (
            <button
              data-audit-action={call.cam ? 'camera-off' : 'camera-on'}
              className={`call-button icon-call-button ${call.cam ? 'on' : ''}`}
              onClick={call.toggleCam}
              disabled={call.camBusy}
              aria-pressed={call.cam}
              aria-label={call.camBusy ? 'Kamera izni bekleniyor' : call.cam ? 'Kamerayı kapat' : 'Kamerayı aç'}
              title={call.camBusy ? 'Kamera izni bekleniyor' : call.cam ? 'Kamerayı kapat' : 'Kamerayı aç'}
            >
              <MemberActionIcon name={call.cam ? 'camera' : 'camera-off'} />
            </button>
          )}
          {allowCamera && call.cam && (
            <button type="button" className="call-button icon-call-button camera-switch-button"
              data-audit-action="camera-switch"
              onClick={call.switchCamera} disabled={call.camBusy} aria-label="Kamerayı değiştir" title="Kamerayı değiştir">
              <CameraSwitchIcon />
            </button>
          )}
          {communityControl}
          {chatControl}
        </div>
        {inCall > 0 && <p className="call-hint">{inCall} kişi sesli/görüntülü sohbette</p>}
        {!allowMicrophone && <p className="call-hint">{microphoneHint ?? 'Dinleyicisin. Konuşmak için boş bir koltuğa otur.'}</p>}
        {leaveSeat && (
          <button type="button" className="call-button leave-seat-button" onClick={() => void handleLeaveSeat()}
            data-audit-action="listener"
            disabled={leaveSeat.disabled || leavingSeat} aria-label="Dinleyiciye geç" title="Dinleyiciye geç">
            <MemberActionIcon name="listener" />
          </button>
        )}
      </div>
      <CameraPreviewDialog call={call} externalError={externalError} onDismissError={onDismissError} />
      {!embedVideos && tiles.length > 0 && (
        <div className={`video-grid count-${Math.min(tiles.length, 4)}`}>
          {tiles.map((m) => {
            const stream = m.connectionId === me ? call.localStream! : call.streams[m.connectionId]
            return (
              <div className={`video-tile ${m.connectionId === me && call.cameraFacing === 'user' ? 'self' : ''}`} key={m.connectionId}>
                <MediaElement stream={stream} kind="video" />
                  <span className="tile-name">
                    {!listenerMemberIds?.includes(m.connectionId) && <MemberActionIcon name={m.mic ? 'microphone' : 'microphone-off'} />} {m.connectionId === me ? 'Sen' : m.displayName}
                  </span>
              </div>
            )
          })}
        </div>
      )}
      {Object.entries(call.streams).map(([id, stream]) => (
        <MediaElement key={id} stream={stream} kind="audio" muted={mutedPeerIds?.includes(id)} />
      ))}
    </div>
  )
}

export function RoomPeopleGrid({
  members,
  me,
  canKick,
  isOwner,
  isOneToOne = false,
  onKick,
  onPublicBan,
  onMoveToListener,
  tabooPlayerIds,
  tabooBlockedAccounts,
  onRemoveTabooPlayer,
  onAllowTabooPlayer,
  showMicrophoneStatus = true,
  listenerMemberIds,
  canModerate,
  onSetMuted,
  mutingMemberId,
  onToggleModerator,
  onToggleCameraPermission,
  microphoneLocked,
  onToggleMicrophonePermission,
  onAddFriend,
  friendRequestsEnabled,
  friendIds,
  outgoingFriendIds,
  friendRequestBusy,
  friendsLoaded,
  canReport,
  onReport,
  reportedAccountIds,
  onWithdrawReport,
  onWithdrawOwnerReport,
  reportWithdrawBusy,
  locallyMutedAccountIds,
  onSetLocalMute,
  communityRestrictionsEnabled = false,
  currentTime,
  walletBalance,
  memberTimeExtensionPrice,
  myAccountId,
  onExtendTime,
  extendingMemberId,
  canSendGifts,
  gifts,
  giftError,
  walletError,
  onRetryGifts,
  onRetryWallet,
  onSendGift,
  sendingGiftTo,
  onSendGoldTip,
  roomCards,
  onSendRoomCard,
  sendingRoomCardTo,
  visibleMembers,
  cinemaSeats,
  guests,
  additionalGuests,
  publicListenerGuests = false,
  guestsOpen,
  onCloseGuests,
  selectedMemberId,
  onSelectMember,
  videoStreams,
  localStream,
  speakingMembers = [],
  hideVoiceTimers = false,
  roomLikes = [],
  likeCounts = {},
  likedMemberConnectionIds = [],
  onLikeMember,
  connected = false,
  roomGiftEffects = [],
}: {
  members: Member[]
  me: string
  canKick: boolean
  isOwner: boolean
  isOneToOne?: boolean
  onKick: (connectionId: string) => void
  onPublicBan?: (connectionId: string, displayName: string) => void
  onMoveToListener?: (connectionId: string) => void
  tabooPlayerIds?: string[]
  tabooBlockedAccounts?: string[]
  onRemoveTabooPlayer?: (connectionId: string, displayName: string) => void
  onAllowTabooPlayer?: (connectionId: string) => void
  showMicrophoneStatus?: boolean
  listenerMemberIds?: string[]
  canModerate?: boolean
  onSetMuted?: (connectionId: string, muted: boolean) => void
  mutingMemberId?: string | null
  onToggleModerator: (accountId: string, enabled: boolean) => void
  onToggleCameraPermission?: (accountId: string, enabled: boolean) => void
  microphoneLocked?: boolean
  onToggleMicrophonePermission?: (accountId: string, enabled: boolean) => void
  onAddFriend: (accountId: string) => void
  friendRequestsEnabled: boolean
  friendIds: string[]
  outgoingFriendIds: string[]
  friendRequestBusy: string | null
  friendsLoaded: boolean
  canReport: boolean
  onReport: (accountId: string, displayName: string) => void
  reportedAccountIds?: ReadonlySet<string>
  onWithdrawReport?: (accountId: string) => void
  onWithdrawOwnerReport?: (accountId: string) => void
  reportWithdrawBusy?: boolean
  locallyMutedAccountIds?: ReadonlySet<string>
  onSetLocalMute?: (accountId: string, muted: boolean) => void
  communityRestrictionsEnabled?: boolean
  currentTime: number
  walletBalance: number | null
  memberTimeExtensionPrice: number | null
  myAccountId?: string | null
  onExtendTime: (connectionId: string, displayName: string) => void
  extendingMemberId: string | null
  canSendGifts: boolean
  gifts: GiftTariff[] | null
  giftError: string | null
  walletError: string | null
  onRetryGifts: () => void
  onRetryWallet: () => void
  onSendGift: (connectionId: string, gift: GiftTariff, displayName: string) => void
  sendingGiftTo: string | null
  onSendGoldTip: (connectionId: string) => Promise<void>
  roomCards?: RoomRights['cards']
  onSendRoomCard?: (connectionId: string, displayName: string, day: string) => void
  sendingRoomCardTo: string | null
  visibleMembers?: Member[]
  cinemaSeats?: Record<string, number>
  guests?: Member[]
  additionalGuests?: RoomListener[]
  publicListenerGuests?: boolean
  guestsOpen?: boolean
  onCloseGuests?: () => void
  selectedMemberId: string | null
  onSelectMember: (connectionId: string | null) => void
  videoStreams?: Record<string, MediaStream>
  localStream?: MediaStream | null
  speakingMembers?: string[]
  hideVoiceTimers?: boolean
  roomLikes?: RoomLikeEffect[]
  likeCounts?: Record<string, number>
  likedMemberConnectionIds?: string[]
  onLikeMember?: (connectionId: string) => void
  connected?: boolean
  roomGiftEffects?: RoomGiftEffect[]
}) {
  const { removed: removedAvatars, options: avatarOptions } = useAvatarSettings()
  const { catalog: roomThemes } = useRoomThemes()
  const [giftMemberId, setGiftMemberId] = useState<string | null>(null)
  const [roomCardMemberId, setRoomCardMemberId] = useState<string | null>(null)
  const [goldTipState, setGoldTipState] = useState<{ connectionId: string; state: 'sending' | 'sent' } | null>(null)
  const goldTipTimer = useRef<number | null>(null)
  const guestsDialogRef = useRef<HTMLElement>(null)
  const additionalMembers: Member[] = (additionalGuests ?? []).map((guest) => ({
    connectionId: guest.id, accountId: listenerAccountId(guest.id), displayName: guest.displayName, avatarId: guest.avatarId,
    mic: false, cam: false, isHost: false,
  }))
  const selectedMember = [...members, ...additionalMembers].find((member) =>
    member.connectionId === selectedMemberId && !member.isHiddenFromListeners)
  const isPrivateRoom = videoStreams !== undefined
  const selectedRemainingSeconds = !hideVoiceTimers && selectedMember?.expiresAt != null
    ? Math.max(0, Math.ceil((selectedMember.expiresAt - currentTime) / 1000))
    : null
  const selectedMemberThemeStyle = (() => {
    if (!selectedMember) return undefined
    const resolvedId = avatarIdForDisplay(selectedMember.avatarId, selectedMember.displayName)
    const displayId = removedAvatars?.[resolvedId] ? DEFAULT_AVATAR_ID : resolvedId
    const themeId = avatarOptions[displayId]?.themeId ?? null
    return roomThemeStyle(themeId, roomThemes)
  })()
  const isListener = (connectionId: string) => listenerMemberIds?.includes(connectionId) ?? false
  const isSelectedMemberMe = selectedMember?.connectionId === me
  const isSelectedMemberSameAccount = Boolean(selectedMember?.accountId && myAccountId && selectedMember.accountId === myAccountId)
  const isSelectedMemberReportedListener = Boolean(selectedMember && isListener(selectedMember.connectionId) &&
    (selectedMember.isRoomReportedByOwner ||
      selectedMember.accountId && reportedAccountIds?.has(selectedMember.accountId)))
  const selectedMemberAlreadyFriend = Boolean(selectedMember?.accountId && friendIds.includes(selectedMember.accountId))
  const selectedMemberRequestSent = Boolean(selectedMember?.accountId && outgoingFriendIds.includes(selectedMember.accountId))
  const canShowSelectedFriend = Boolean(selectedMember && !isSelectedMemberReportedListener &&
    selectedMember.connectionId !== me && !isSelectedMemberSameAccount &&
    selectedMember.accountId && friendsLoaded)
  const selectedFriendLabel = selectedMemberAlreadyFriend ? 'Arkadaşsınız' :
    selectedMemberRequestSent ? 'Arkadaşlık isteği gönderildi' : 'Arkadaş ekle'

  useEffect(() => {
    if (guestsOpen) guestsDialogRef.current?.focus()
  }, [guestsOpen])

  useEffect(() => {
    if (!selectedMember) return
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onSelectMember(null)
    }
    window.addEventListener('keydown', closeOnEscape)
    return () => window.removeEventListener('keydown', closeOnEscape)
  }, [selectedMember, onSelectMember])

  useEffect(() => () => {
    if (goldTipTimer.current !== null) window.clearTimeout(goldTipTimer.current)
  }, [])

  const sendOneGold = async (connectionId: string) => {
    setGoldTipState({ connectionId, state: 'sending' })
    const startedAt = Date.now()
    try {
      await onSendGoldTip(connectionId)
      await new Promise<void>((resolve) => {
        goldTipTimer.current = window.setTimeout(resolve, Math.max(0, 1500 - (Date.now() - startedAt)))
      })
      setGoldTipState({ connectionId, state: 'sent' })
      goldTipTimer.current = window.setTimeout(() => {
        setGoldTipState((current) => current?.connectionId === connectionId ? null : current)
        goldTipTimer.current = null
      }, 500)
    } catch {
      if (goldTipTimer.current !== null) window.clearTimeout(goldTipTimer.current)
      goldTipTimer.current = null
      setGoldTipState(null)
    }
  }

  const cards = (people: Member[], publicStyle = false) => (
      <div className={`room-people-grid${publicStyle ? ' public-listener-grid' : ''}`}>
        {people.map((member) => {
          const selected = selectedMemberId === member.connectionId
          const restricted = communityRestrictionsEnabled && Boolean(member.communityRestrictedUntil && member.communityRestrictedUntil > Date.now())
          const reportedListener = Boolean(isListener(member.connectionId) &&
            (member.isRoomReportedByOwner || member.accountId && reportedAccountIds?.has(member.accountId)))
          const isMe = member.connectionId === me
          const canShowLikeButton = Boolean(onLikeMember) && !isListener(member.connectionId)
          const canLikeMember = canShowLikeButton && !isMe
            && (!member.accountId || !myAccountId || member.accountId !== myAccountId)
          const privateRoom = videoStreams !== undefined && !publicStyle
          const showMemberMicrophoneStatus = showMicrophoneStatus && !listenerMemberIds?.includes(member.connectionId)
          const videoStream = member.cam ? (isMe ? localStream : videoStreams?.[member.connectionId]) : null
          const remainingSeconds = !hideVoiceTimers && member.expiresAt != null
            ? Math.max(0, Math.ceil((member.expiresAt - currentTime) / 1000))
            : null

          return (
            <article className={`room-person-card${speakingMembers.includes(member.connectionId) ? ' speaking' : ''}`} key={member.connectionId}>
              <button
                type="button"
                className="room-person-trigger"
                aria-haspopup="dialog"
                aria-expanded={selected}
                aria-label={`${restricted || reportedListener ? 'Raporlu kişi' : privateRoom ? privateMemberName(member) : member.displayName}${isMe ? ', sen' : ''}${showMemberMicrophoneStatus ? `, ${member.mic ? 'mikrofon açık' : 'mikrofon kapalı'}` : ''}, ${member.cam ? 'kamera açık' : 'kamera kapalı'}, profilini aç`}
                onClick={() => {
                  onSelectMember(selected ? null : member.connectionId)
                  onCloseGuests?.()
                  setGiftMemberId(null)
                }}
              >
                {privateRoom ? (
                  <span className="room-person-visual">
                    {videoStream?.getVideoTracks().length
                      ? <span className={`room-person-video${isMe && videoStream.getVideoTracks()[0]?.getSettings().facingMode !== 'environment' ? ' self' : ''}`}><MediaElement stream={videoStream} kind="video" muted /></span>
                      : <Avatar avatarId={reportedListener ? DEFAULT_AVATAR_ID : member.avatarId} name={reportedListener ? 'Raporlu kişi' : member.displayName} className="room-person-avatar" fillFrame />}
                    <ReportedOverlay reported={reportedListener || Boolean(member.accountId && reportedAccountIds?.has(member.accountId))} muted={Boolean(member.accountId && locallyMutedAccountIds?.has(member.accountId))} restrictedUntil={communityRestrictionsEnabled ? member.communityRestrictedUntil : null} />
                  </span>
                ) : <span className="room-person-avatar-wrap">
                  <Avatar avatarId={reportedListener ? DEFAULT_AVATAR_ID : member.avatarId} name={reportedListener ? 'Raporlu kişi' : member.displayName} className="room-person-avatar" />
                  <ReportedOverlay reported={reportedListener || Boolean(member.accountId && reportedAccountIds?.has(member.accountId))} muted={Boolean(member.accountId && locallyMutedAccountIds?.has(member.accountId))} restrictedUntil={communityRestrictionsEnabled ? member.communityRestrictedUntil : null} />
                  <RoomGiftEffects effects={roomGiftEffects} targetConnectionId={member.connectionId} />
                </span>}
                <span className="room-person-copy">
                  <strong>{restricted || reportedListener ? 'Raporlu kişi' : privateRoom ? privateMemberName(member) : `${member.displayName}${isMe ? ' (sen)' : ''}`}</strong>
                  {privateRoom && showMemberMicrophoneStatus && <span className={`room-seat-mic-indicator${member.mic ? ' is-open' : ''}`} role="img" aria-label={member.mic ? 'Mikrofon açık' : 'Mikrofon kapalı'}><MemberActionIcon name={member.mic ? 'microphone' : 'microphone-off'} /></span>}
                  {!privateRoom && <small>
                    {member.isRoomOwner ? 'Oda kurucusu' : member.canInvite || member.canKick ? 'Moderatör' : member.isHost ? 'Oturum sunucusu' : 'Odada'}
                  </small>}
                  {!privateRoom && remainingSeconds !== null && (
                    <small className="room-person-expiry">⏱ {Math.floor(remainingSeconds / 60)}:{String(remainingSeconds % 60).padStart(2, '0')}</small>
                  )}
                </span>
                {!privateRoom && (showMemberMicrophoneStatus || member.cam) && <span className="room-person-status" aria-label={[
                  ...(showMemberMicrophoneStatus ? [member.mic ? 'Mikrofon açık' : 'Mikrofon kapalı'] : []),
                  ...(member.cam ? ['Kamera açık'] : []),
                ].join(', ')}>
                  {member.cam && <i title="Kamera açık">📹</i>}
                  {showMemberMicrophoneStatus && <i className={`room-person-mic${member.mic ? ' is-open' : ''}`} title={member.mic ? 'Mikrofon açık' : 'Mikrofon kapalı'}>
                    <MemberActionIcon name={member.mic ? 'microphone' : 'microphone-off'} />
                  </i>}
                </span>}
              </button>
              {isOneToOne && privateRoom && videoStream?.getVideoTracks().some((track) => track.readyState !== 'ended') && (
                <PairCameraExpand stream={videoStream} name={member.displayName}
                  mirror={isMe && videoStream.getVideoTracks()[0]?.getSettings().facingMode !== 'environment'}
                  video={<MediaElement stream={videoStream} kind="video" muted />} />
              )}
              {privateRoom && <RoomGiftEffects effects={roomGiftEffects} targetConnectionId={member.connectionId} />}
              {privateRoom ? (
                <div className="room-seat-reactions">
                  {canShowLikeButton && onLikeMember && <RoomLikeButton targetConnectionId={member.connectionId}
                    likeCount={likeCounts[member.connectionId] ?? 0}
                    liked={likedMemberConnectionIds.includes(member.connectionId)}
                    disabled={!connected || !canLikeMember}
                    showCount
                    unavailableReason={!canLikeMember ? 'Kendini beğenemezsin.' : undefined} onLike={onLikeMember} />}
                  {!canShowLikeButton && <RoomLikeCount count={likeCounts[member.connectionId] ?? 0} showHeart liked={likedMemberConnectionIds.includes(member.connectionId)} />}
                </div>
              ) : (
                <div className="room-seat-reactions">
                  {canLikeMember && onLikeMember && <RoomLikeButton targetConnectionId={member.connectionId}
                    likeCount={likeCounts[member.connectionId] ?? 0}
                    liked={likedMemberConnectionIds.includes(member.connectionId)}
                    disabled={!connected} showCount onLike={onLikeMember} />}
                  {!canLikeMember && <RoomLikeCount count={likeCounts[member.connectionId] ?? 0} showHeart liked={likedMemberConnectionIds.includes(member.connectionId)} />}
                </div>
              )}
              <RoomLikeEffects effects={roomLikes} targetConnectionId={member.connectionId} />
            </article>
          )
        })}
      </div>
  )

  const displayedMembers = (visibleMembers ?? members).filter((member) => cinemaSeats?.[member.connectionId] == null)

  return (
    <section className={`room-people-section${videoStreams ? ' private-room-people' : ''}`} aria-label={visibleMembers ? 'Konuşanlar' : 'Odada olan kişiler'}>
      {displayedMembers.length > 0 && cards(displayedMembers)}
      {guestsOpen && (
        <div className="room-guests-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onCloseGuests?.() }}>
          <section ref={guestsDialogRef} id="room-participants-dialog" tabIndex={-1} className="room-guests-dialog" role="dialog" aria-modal="true" aria-labelledby="room-guests-title" onKeyDown={(event) => { if (event.key === 'Escape') onCloseGuests?.() }}>
            <header><h2 id="room-guests-title">{publicListenerGuests ? 'Dinleyiciler' : 'Katılımcılar'} <span>{(guests?.length ?? 0) + (additionalGuests?.length ?? 0)}</span></h2><button type="button" className="ghost-button" onClick={onCloseGuests}>Kapat</button></header>
            {guests?.length ? cards(guests, publicListenerGuests) : null}
            {additionalMembers.length > 0 && cards(additionalMembers, publicListenerGuests)}
            {!guests?.length && !additionalGuests?.length && <p>{publicListenerGuests ? 'Henüz dinleyici yok.' : 'Henüz katılımcı yok.'}</p>}
          </section>
        </div>
      )}
      {selectedMember && (
        <div
          className="room-person-sheet-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) onSelectMember(null)
          }}
        >
          <section className="room-person-sheet" style={selectedMemberThemeStyle} role="dialog" aria-modal="true" aria-labelledby="room-person-sheet-name">
            <div className="room-person-sheet-handle" aria-hidden="true" />
            <header className="room-person-sheet-header">
              <Avatar avatarId={isSelectedMemberReportedListener ? DEFAULT_AVATAR_ID : selectedMember.avatarId} name={isSelectedMemberReportedListener ? 'Raporlu kişi' : selectedMember.displayName} className="room-person-sheet-avatar" />
              <div className="room-person-sheet-identity">
                <p className="eyebrow">KULLANICI PROFİLİ</p>
                <h2 id="room-person-sheet-name">{isSelectedMemberReportedListener
                  ? 'Raporlu kişi'
                  : `${selectedMember.displayName}${selectedMember.connectionId === me ? ' (sen)' : ''}`}</h2>
                {communityRestrictionsEnabled && selectedMember.communityRestrictedUntil && selectedMember.communityRestrictedUntil > Date.now() && (
                  <div className="room-person-restricted-status" role="status">
                    <strong>{selectedMember.connectionId === me ? 'Rapor kısıtın aktif' : 'Raporlanmış'}</strong>
                    {selectedMember.connectionId === me
                      ? <span>{Math.max(1, Math.ceil((selectedMember.communityRestrictedUntil - Date.now()) / 60000))} dakika süren kaldı. Mesaj gönderemez veya koltuğa çıkamazsın.</span>
                      : <span>Bu kişi toplu rapor kısıtlaması altında.</span>}
                  </div>
                )}
                <small>
                  {isSelectedMemberReportedListener ? 'Raporlu kişi' : isPrivateRoom ? privateMemberRole(selectedMember)
                    : selectedMember.isRoomOwner ? 'Oda kurucusu' : selectedMember.canInvite || selectedMember.canKick ? 'Moderatör' : 'Odada'}
                </small>
                <div className="room-person-sheet-like-line">
                  <small className="room-person-sheet-like-count">❤️ {likeCounts[selectedMember.connectionId] ?? 0} beğeni</small>
                  {canShowSelectedFriend && selectedMember.accountId && (
                    <button type="button" className={`member-action icon-only action-friend room-person-sheet-friend${selectedMemberAlreadyFriend ? ' is-friend' : selectedMemberRequestSent ? ' is-pending' : ''}`}
                      aria-label={selectedFriendLabel}
                      title={!friendRequestsEnabled && !selectedMemberAlreadyFriend && !selectedMemberRequestSent ? 'Arkadaşlık istekleri şu anda kapalı.' : selectedFriendLabel}
                      disabled={selectedMemberAlreadyFriend || selectedMemberRequestSent || !friendRequestsEnabled || friendRequestBusy !== null}
                      onClick={() => { if (selectedMember.accountId) onAddFriend(selectedMember.accountId) }}>
                      <MemberActionIcon name="add-person" />
                    </button>
                  )}
                </div>
                {videoStreams !== undefined && selectedRemainingSeconds !== null && (
                  <small>⏱ {Math.floor(selectedRemainingSeconds / 60)}:{String(selectedRemainingSeconds % 60).padStart(2, '0')}</small>
                )}
              </div>
              {!isListener(selectedMember.connectionId) && !isSelectedMemberMe && !isSelectedMemberSameAccount && onLikeMember && (
                <div className="room-person-sheet-like-actions">
                  <RoomLikeButton
                    targetConnectionId={selectedMember.connectionId}
                    likeCount={likeCounts[selectedMember.connectionId] ?? 0}
                    liked={likedMemberConnectionIds.includes(selectedMember.connectionId)}
                    disabled={!connected}
                    onLike={onLikeMember}
                  />
                  <RoomLikeEffects effects={roomLikes} targetConnectionId={selectedMember.connectionId} />
                </div>
              )}
              <button type="button" className="ghost-button room-person-sheet-close" onClick={() => onSelectMember(null)} aria-label="Profili kapat" title="Profili kapat">×</button>
            </header>
            <div className="room-person-sheet-content">
              <section className="room-person-about">
                <h3>Hakkında</h3>
                <p>{isSelectedMemberReportedListener
                  ? 'Bu kişi raporlandı.'
                  : selectedMember.about?.trim() || 'Bu kişi henüz hakkında bilgisi eklemedi.'}</p>
              </section>
              <div className="room-person-actions" aria-label={`${isSelectedMemberReportedListener ? 'Raporlu kişi' : selectedMember.displayName} işlemleri`}>
                {(() => {
                  const isMe = selectedMember.connectionId === me
                  const sameAccount = Boolean(selectedMember.accountId && myAccountId && selectedMember.accountId === myAccountId)
                  const canSendGift = canSendGifts && !isSelectedMemberReportedListener && !isMe && !sameAccount && Boolean(selectedMember.accountId) && !selectedMember.isGuest
                  const canSendGoldTip = canSendGifts && !isSelectedMemberReportedListener && !isMe && !sameAccount && Boolean(selectedMember.accountId) &&
                    !selectedMember.isGuest && members.some((member) => member.connectionId === selectedMember.connectionId)
                  const canSendRoomCard = Boolean(onSendRoomCard && roomCards?.length && !isSelectedMemberReportedListener && !isMe && !sameAccount &&
                    Boolean(selectedMember.accountId) && !selectedMember.isGuest)
                  const canChangeModerator = !isOneToOne && isOwner && selectedMember.accountId && !selectedMember.isRoomOwner
                  const canChangeCamera = !isOneToOne && isOwner && selectedMember.accountId && !selectedMember.isRoomOwner && onToggleCameraPermission
                  const canChangeMicrophone = !isOneToOne && isOwner && microphoneLocked && selectedMember.accountId && !selectedMember.isRoomOwner && onToggleMicrophonePermission
                  const isReportedMember = Boolean(selectedMember.accountId &&
                    (reportedAccountIds?.has(selectedMember.accountId) || selectedMember.isRoomReportedByOwner))
                  const canReportMember = canReport && selectedMember.accountId && !selectedMember.isAdministrator && !isMe &&
                    (!selectedMember.isRoomReportedByOwner || isOwner)
                  const canRemoveMember = canKick && !selectedMember.isAdministrator && !isMe && !selectedMember.isRoomOwner
                  const canPublicBan = onPublicBan && !selectedMember.isAdministrator && !isMe && selectedMember.accountId &&
                    members.some((member) => member.connectionId === selectedMember.connectionId)
                  const canMoveToListener = isOwner && !isMe && !sameAccount && selectedMember.seatIndex != null && onMoveToListener
                  const canRemoveFromTaboo = (isOwner || canKick) && !isMe && !sameAccount && !selectedMember.isRoomOwner &&
                    tabooPlayerIds?.includes(selectedMember.connectionId) && onRemoveTabooPlayer
                  const canAllowTaboo = (isOwner || isOneToOne && canKick) && selectedMember.accountId && tabooBlockedAccounts?.includes(selectedMember.accountId) && onAllowTabooPlayer
                  const canMuteMember = !isOneToOne && canModerate && onSetMuted && !isMe && !sameAccount && selectedMember.accountId &&
                    !selectedMember.isRoomOwner && (isOwner || !selectedMember.canInvite && !selectedMember.canKick)
                  const canMuteLocally = Boolean(!isMe && !sameAccount && selectedMember.accountId && onSetLocalMute)
                  const isMutedLocally = Boolean(selectedMember.accountId && locallyMutedAccountIds?.has(selectedMember.accountId))
                  const remainingSeconds = !hideVoiceTimers && selectedMember.expiresAt != null
                    ? Math.max(0, Math.ceil((selectedMember.expiresAt - currentTime) / 1000))
                    : null
                  const canExtendTime = remainingSeconds !== null && remainingSeconds > 0 && !isMe && !sameAccount &&
                    (memberTimeExtensionPrice === 0 || walletBalance !== null)
                  const hasActions = canShowSelectedFriend || canSendGift || canSendGoldTip || canSendRoomCard || canChangeModerator || canChangeCamera || canChangeMicrophone || canReportMember || canRemoveMember || canPublicBan || canExtendTime || canMoveToListener || canRemoveFromTaboo || canAllowTaboo || canMuteMember || canMuteLocally

                  return (
                    <>
                      {canPublicBan && <button type="button" className="member-action icon-only action-remove"
                        aria-label="Public oda engeli" title="Public oda engeli"
                        onClick={() => onPublicBan?.(selectedMember.connectionId, selectedMember.displayName)}>
                        <MemberActionIcon name="blocked" />
                        <span className="member-action-label">Public ban</span>
                      </button>}
                      {canSendGift && (
                        <button
                          type="button"
                          className="member-action icon-only action-gift"
                          aria-label={giftMemberId === selectedMember.connectionId ? 'Hediye seçeneklerini kapat' : 'Hediye gönder'}
                          aria-expanded={giftMemberId === selectedMember.connectionId}
                          aria-controls="room-gift-picker"
                          title={giftMemberId === selectedMember.connectionId ? 'Hediye seçeneklerini kapat' : 'Hediye gönder'}
                          onClick={() => setGiftMemberId(giftMemberId === selectedMember.connectionId ? null : selectedMember.connectionId)}
                        >
                          <MemberActionIcon name="gift" />
                          <span className="member-action-label">Hediye</span>
                        </button>
                      )}
                      {canSendGoldTip && (
                        <button type="button" className={`member-action icon-only action-gold-tip${goldTipState?.state === 'sent' && goldTipState.connectionId === selectedMember.connectionId ? ' is-sent' : ''}`}
                          aria-label={goldTipState?.connectionId === selectedMember.connectionId
                            ? goldTipState.state === 'sending' ? '1 altın gönderiliyor' : '1 altın gönderildi'
                            : '1 altın gönder'}
                          title={walletBalance === null ? 'Altın bakiyesi yükleniyor.' : walletBalance < 1 ? 'En az 1 altın gerekli.' : '1 altın gönder'}
                          disabled={walletBalance === null || walletBalance < 1 ||
                            goldTipState?.state === 'sending' && goldTipState.connectionId === selectedMember.connectionId ||
                            goldTipState?.state === 'sent' && goldTipState.connectionId === selectedMember.connectionId}
                          onClick={() => void sendOneGold(selectedMember.connectionId)}>
                          {goldTipState?.connectionId === selectedMember.connectionId
                            ? goldTipState.state === 'sending'
                              ? <span className="gold-tip-spinner"><MemberActionIcon name="gold" /></span>
                              : <span aria-hidden="true">✅</span>
                            : <MemberActionIcon name="gold" />}
                          <span className="member-action-label">{goldTipState?.state === 'sent' && goldTipState.connectionId === selectedMember.connectionId ? 'Altın gönderildi' : 'Altın'}</span>
                        </button>
                      )}
                      {canSendGift && giftMemberId === selectedMember.connectionId && (
                        <div className="room-gift-picker" id="room-gift-picker">
                          <strong>Hediye seç</strong>
                          {giftError ? (
                            <div className="room-gift-notice" role="alert">
                              <TransientError message={giftError}><span>Hediyeler alınamadı: {giftError}</span></TransientError>
                              <button type="button" className="member-action" onClick={onRetryGifts}>Tekrar dene</button>
                            </div>
                          ) : gifts === null ? <p className="room-gift-notice" role="status">Hediyeler yükleniyor…</p>
                            : gifts.length === 0 ? <p className="room-gift-notice">Şu anda hediye bulunmuyor.</p> : null}
                          {walletError ? (
                            <div className="room-gift-notice" role="alert">
                              <TransientError message={walletError}><span>Altın bakiyesi alınamadı: {walletError}</span></TransientError>
                              <button type="button" className="member-action" onClick={onRetryWallet}>Tekrar dene</button>
                            </div>
                          ) : walletBalance === null && <p className="room-gift-notice" role="status">Altın bakiyesi yükleniyor…</p>}
                          <div className="room-gift-options">
                            {[...(gifts ?? [])].sort((a, b) => b.amount - a.amount).map((gift) => {
                              const { id, amount, name } = gift
                              const insufficientGold = walletBalance !== null && walletBalance < amount
                              return (
                                <button
                                  type="button"
                                  className="room-gift-option"
                                  key={id}
                                  disabled={sendingGiftTo !== null || walletBalance === null || insufficientGold}
                                  aria-label={`${name} gönder, ${amount} altın`}
                                  title={insufficientGold ? 'Yetersiz altın bakiyesi.' : `${name} · ${amount} altın`}
                                  onClick={() => onSendGift(selectedMember.connectionId, gift, selectedMember.displayName)}
                                >
                                  <GiftArt art={id} />
                                  <span>{name}</span>
                                  <span className="room-gift-price">{amount} altın</span>
                                </button>
                              )
                            })}
                          </div>
                        </div>
                      )}
                      {canSendRoomCard && roomCardMemberId !== selectedMember.connectionId && (
                        <button
                          type="button"
                          className="member-action icon-only action-room-card"
                          aria-label="Oda kartı gönder"
                          aria-expanded={false}
                          title="Oda kartı gönder"
                          onClick={() => {
                            setRoomCardMemberId(selectedMember.connectionId)
                          }}
                        >
                          <RoomCardSendIcon />
                          <span className="member-action-label">Oda kartı</span>
                        </button>
                      )}
                      {canSendRoomCard && roomCardMemberId === selectedMember.connectionId && (
                        <div className="room-card-gift-picker" aria-label="Oda kartı hediye seçenekleri">
                          <div className="room-card-gift-options">
                            {[...new Map(roomCards!.map((card) => [card.expiresAt === null ? 'unlimited' : 'daily', card])).values()].map((card) => (
                              <button type="button" key={card.day}
                                disabled={sendingRoomCardTo !== null}
                                aria-label={card.expiresAt === null ? 'Kalıcı kartı gönder' : '24 saatlik kartı gönder'}
                                title={card.expiresAt === null ? 'Kalıcı kartı gönder' : '24 saatlik kartı gönder'}
                                onClick={() => {
                                  setRoomCardMemberId(null)
                                  onSendRoomCard?.(selectedMember.connectionId, selectedMember.displayName, card.day)
                                }}>
                                <RoomCardSendIcon permanent={card.expiresAt === null} />
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                      {canExtendTime && (
                        <button type="button" className="member-action icon-only action-time-extension"
                          aria-label={extendingMemberId === selectedMember.connectionId ? 'Süre uzatılıyor' : 'Süreyi uzat'}
                          disabled={extendingMemberId !== null || memberTimeExtensionPrice === null || (walletBalance ?? 0) < memberTimeExtensionPrice}
                          title={extendingMemberId === selectedMember.connectionId ? 'Süre uzatılıyor…' : memberTimeExtensionPrice === null ? 'Ücret yükleniyor.' : (walletBalance ?? 0) < memberTimeExtensionPrice ? `Bu işlem için ${memberTimeExtensionPrice} altın gerekli.` : memberTimeExtensionPrice === 0 ? '500 saniye ücretsiz uzatılır.' : `500 saniye için ${memberTimeExtensionPrice} altın kullanılır.`}
                          onClick={() => onExtendTime(selectedMember.connectionId, selectedMember.displayName)}
                        >
                          <MemberActionIcon name="time-extension" />
                          <span className="member-action-label">Süre uzat</span>
                        </button>
                      )}
                      {canChangeModerator && selectedMember.accountId && (
                        <button
                          type="button"
                          className="member-action icon-only action-moderator"
                          aria-label={selectedMember.canInvite || selectedMember.canKick ? 'Moderatör yetkisini kaldır' : 'Moderatör yetkisi ver'}
                          title={selectedMember.canInvite || selectedMember.canKick ? 'Moderatör yetkisini kaldır' : 'Moderatör yetkisi ver'}
                          onClick={() => { if (selectedMember.accountId) onToggleModerator(selectedMember.accountId, !(selectedMember.canInvite || selectedMember.canKick)) }}
                        >
                          <MemberActionIcon name="moderator" />
                          <span className="member-action-label">{selectedMember.canInvite || selectedMember.canKick ? 'Moderatörü kaldır' : 'Moderatör yap'}</span>
                        </button>
                      )}
                      {canChangeCamera && selectedMember.accountId && (
                        <button
                          type="button"
                          className="member-action icon-only action-camera"
                          aria-label={selectedMember.canUseCamera ? 'Kamera iznini kaldır' : 'Kamera izni ver'}
                          aria-pressed={selectedMember.canUseCamera}
                          title={selectedMember.canUseCamera ? 'Kamera iznini kaldır' : 'Kamera izni ver'}
                          onClick={() => { if (selectedMember.accountId) onToggleCameraPermission(selectedMember.accountId, !selectedMember.canUseCamera) }}
                        >
                          <MemberActionIcon name={selectedMember.canUseCamera ? 'camera' : 'camera-off'} />
                          <span className="member-action-label">{selectedMember.canUseCamera ? 'Kamera kapat' : 'Kamera aç'}</span>
                        </button>
                      )}
                      {canChangeMicrophone && selectedMember.accountId && (
                        <button
                          type="button"
                          className="member-action icon-only action-microphone"
                          aria-label={selectedMember.canUseMicrophone ? 'Mikrofon kilit iznini kaldır' : 'Mikrofon kilit izni ver'}
                          aria-pressed={selectedMember.canUseMicrophone === true}
                          title={selectedMember.canUseMicrophone ? 'Mikrofon kilit iznini kaldır' : 'Mikrofon kilit izni ver'}
                          onClick={() => { if (selectedMember.accountId) onToggleMicrophonePermission(selectedMember.accountId, !selectedMember.canUseMicrophone) }}
                        >
                          <MemberActionIcon name={selectedMember.canUseMicrophone ? 'microphone' : 'microphone-off'} />
                          <span className="member-action-label">{selectedMember.canUseMicrophone ? 'Mikrofon kilidi kapat' : 'Mikrofon izni'}</span>
                        </button>
                      )}
                      {canMuteMember && (
                        <button type="button" className="member-action icon-only action-moderator"
                          disabled={mutingMemberId != null}
                          aria-label={selectedMember.isMuted ? 'Susturmayı kaldır' : 'Mikrofonu sustur'}
                          aria-pressed={selectedMember.isMuted === true}
                          title={selectedMember.isMuted ? 'Susturmayı kaldır' : 'Mikrofonu sustur'}
                          onClick={() => onSetMuted(selectedMember.connectionId, !selectedMember.isMuted)}>
                          <MemberActionIcon name={selectedMember.isMuted ? 'unmute' : 'mute'} />
                          <span className="member-action-label">{selectedMember.isMuted ? 'Susturmayı aç' : 'Mikrofonu sustur'}</span>
                        </button>
                      )}
                      {canMuteLocally && (
                        <button type="button" className="member-action icon-only action-moderator"
                          aria-label={isMutedLocally ? 'Bu kişinin sesini aç' : 'Bu kişinin sesini sustur'}
                          aria-pressed={isMutedLocally}
                          title={isMutedLocally ? 'Bu kişinin sesini aç' : 'Bu kişinin sesini sustur'}
                          onClick={() => { if (selectedMember.accountId) onSetLocalMute?.(selectedMember.accountId, !isMutedLocally) }}>
                          <MemberActionIcon name={isMutedLocally ? 'unmute' : 'mute'} />
                          <span className="member-action-label">{isMutedLocally ? 'Sesi aç' : 'Sesi sustur'}</span>
                        </button>
                      )}
                      {canReportMember && selectedMember.accountId && (
                        <button
                          type="button"
                          className="member-action icon-only action-report"
                          aria-label={isReportedMember
                            ? `${isSelectedMemberReportedListener ? 'Raporlu kişi' : selectedMember.displayName} için raporu kaldır`
                            : `${selectedMember.displayName} kişisini raporla`}
                          title={isReportedMember ? 'Raporu kaldır' : 'Raporla'}
                          disabled={reportWithdrawBusy}
                          onClick={() => {
                            if (selectedMember.accountId) {
                              if (selectedMember.isRoomReportedByOwner) onWithdrawOwnerReport?.(selectedMember.accountId)
                              else if (isReportedMember) onWithdrawReport?.(selectedMember.accountId)
                              else onReport(selectedMember.accountId, selectedMember.displayName)
                            }
                            onSelectMember(null)
                          }}
                        >
                          <MemberActionIcon name={isReportedMember ? 'unblock' : 'blocked'} />
                          <span className="member-action-label">{isReportedMember ? 'Raporu kaldır' : 'Raporla'}</span>
                        </button>
                      )}
                      {canRemoveMember && (
                        <button type="button" className="member-action icon-only danger action-remove" aria-label="Odadan çıkar" title="Odadan çıkar" onClick={() => onKick(selectedMember.connectionId)}>
                          <MemberActionIcon name="remove" />
                          <span className="member-action-label">Odadan çıkar</span>
                        </button>
                      )}
                      {canMoveToListener && (
                        <button type="button" className="member-action icon-only action-listener"
                          aria-label="Dinleyiciye indir" title="Dinleyiciye indir" onClick={() => onMoveToListener(selectedMember.connectionId)}>
                          <MemberActionIcon name="listener" />
                          <span className="member-action-label">Dinleyiciye indir</span>
                        </button>
                      )}
                      {canRemoveFromTaboo && (
                        <button className="member-action danger" onClick={() => onRemoveTabooPlayer(selectedMember.connectionId, selectedMember.displayName)}>
                          Oyundan çıkar
                        </button>
                      )}
                      {canAllowTaboo && (
                        <button className="member-action" onClick={() => onAllowTabooPlayer(selectedMember.connectionId)}>
                          Tabu'ya katılmasına izin ver
                        </button>
                      )}
                      {!hasActions && <p className="room-person-no-actions">{isMe ? 'Bu senin profilin.' : 'Bu kişi için ek işlem yok.'}</p>}
                    </>
                  )
                })()}
              </div>
            </div>
          </section>
        </div>
      )}
    </section>
  )
}
