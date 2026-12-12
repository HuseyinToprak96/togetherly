import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Avatar } from '../lib/avatars'
import { privateMemberName } from '../lib/roomMembers'
import type { Member } from '../lib/types'
import type { useCall } from '../lib/useCall'

type Call = ReturnType<typeof useCall>
const GIFT_AMOUNTS = [25, 50, 100, 250, 500]

function CameraSwitchIcon() {
  return <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M4 9a8 8 0 0 1 13-3l2 2M19 3v5h-5M20 15a8 8 0 0 1-13 3l-2-2M5 21v-5h5" /><circle cx="12" cy="12" r="2" /></svg>
}

function MemberActionIcon({ name }: { name: 'gift' | 'moderator' | 'camera' | 'camera-off' | 'report' | 'remove' }) {
  const paths = {
    gift: <><path d="M3 10h18v11H3zM2 6h20v4H2zM12 6v15" /><path d="M12 6H8.5a2.5 2.5 0 1 1 2.5-2.5V6Zm0 0h3.5a2.5 2.5 0 1 0-2.5-2.5V6Z" /></>,
    moderator: <><path d="M12 22s8-4 8-11V5l-8-3-8 3v6c0 7 8 11 8 11Z" /><path d="M12 8a2 2 0 1 0 0 4 2 2 0 0 0 0-4Zm-4 9c.4-2 1.8-3 4-3s3.6 1 4 3" /></>,
    camera: <><path d="M14 5H5a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h9a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2Z" /><path d="m16 10 5-3v10l-5-3" /></>,
    'camera-off': <><path d="M10 5h4a2 2 0 0 1 2 2v3l5-3v10l-3-1.8M16 17a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7c0-.6.3-1.2.7-1.6M2 2l20 20" /></>,
    report: <><path d="M5 21V4" /><path d="M5 5c5-4 9 4 14 0v11c-5 4-9-4-14 0" /></>,
    remove: <><path d="M10 3H4v18h6M14 8l5 4-5 4M19 12H9" /></>,
  }
  return <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{paths[name]}</svg>
}

export function MediaElement({ stream, kind, muted }: { stream: MediaStream; kind: 'video' | 'audio'; muted?: boolean }) {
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

export function CameraPreviewDialog({ call, priceHint }: { call: Call; priceHint?: string }) {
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
      {call.error && <p className="form-error" role="alert">{call.error}</p>}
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
  chatControl,
  embedVideos,
}: {
  call: Call
  members: Member[]
  me: string
  allowCamera: boolean
  allowMicrophone: boolean
  timeExtension?: { disabled: boolean; busy: boolean; title: string; onClick: () => void }
  microphoneHint?: string
  chatControl?: ReactNode
  embedVideos?: boolean
}) {
  const tiles = members.filter((m) => (m.connectionId === me ? call.cam && call.localStream : m.cam && call.streams[m.connectionId]?.getVideoTracks().length))
  const inCall = members.filter((m) => m.mic || m.cam).length
  return (
    <div className="call-panel">
      <div className="room-call-dock" aria-label="Ses ve görüntü kontrolleri">
        <div className="call-buttons">
          {allowMicrophone && <button
            className={`call-button microphone icon-call-button ${call.mic ? 'on' : ''}`}
            onClick={call.toggleMic}
            disabled={call.micBusy}
            aria-pressed={call.mic}
            aria-label={call.micBusy ? 'Mikrofon izni bekleniyor' : call.mic ? 'Mikrofonu kapat' : 'Mikrofonu aç'}
            title={call.micBusy ? 'Mikrofon izni bekleniyor' : call.mic ? 'Mikrofonu kapat' : 'Mikrofonu aç'}
          >
            <span aria-hidden="true">{call.mic ? '🎙️' : '🔇'}</span>
          </button>}
          {timeExtension && (
            <button
              className="call-button icon-call-button time-extension-button"
              onClick={timeExtension.onClick}
              disabled={timeExtension.disabled}
              aria-label={timeExtension.busy ? 'Süre uzatılıyor' : timeExtension.title}
              title={timeExtension.busy ? 'Süre uzatılıyor' : timeExtension.title}
            >
              <span aria-hidden="true">⏱️</span>
            </button>
          )}
          {allowCamera && (
            <button
              className={`call-button icon-call-button ${call.cam ? 'on' : ''}`}
              onClick={call.toggleCam}
              disabled={call.camBusy}
              aria-pressed={call.cam}
              aria-label={call.camBusy ? 'Kamera izni bekleniyor' : call.cam ? 'Kamerayı kapat' : 'Kamerayı aç'}
              title={call.camBusy ? 'Kamera izni bekleniyor' : call.cam ? 'Kamerayı kapat' : 'Kamerayı aç'}
            >
              <span aria-hidden="true">{call.cam ? '📹' : '📷'}</span>
            </button>
          )}
          {allowCamera && call.cam && (
            <button type="button" className="call-button icon-call-button camera-switch-button"
              onClick={call.switchCamera} disabled={call.camBusy} aria-label="Kamerayı değiştir" title="Kamerayı değiştir">
              <CameraSwitchIcon />
            </button>
          )}
          {chatControl}
        </div>
        {inCall > 0 && <p className="call-hint">{inCall} kişi sesli/görüntülü sohbette</p>}
        {!allowMicrophone && <p className="call-hint">{microphoneHint ?? 'Dinleyicisin. Konuşmak için boş bir ses koltuğuna otur.'}</p>}
        {call.error && (
          <p className="form-error small" onClick={call.clearError}>
            {call.error}
          </p>
        )}
      </div>
      <CameraPreviewDialog call={call} />
      {!embedVideos && tiles.length > 0 && (
        <div className={`video-grid count-${Math.min(tiles.length, 4)}`}>
          {tiles.map((m) => {
            const stream = m.connectionId === me ? call.localStream! : call.streams[m.connectionId]
            return (
              <div className={`video-tile ${m.connectionId === me && call.cameraFacing === 'user' ? 'self' : ''}`} key={m.connectionId}>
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

export function RoomPeopleGrid({
  members,
  me,
  canKick,
  isOwner,
  onKick,
  onMoveToListener,
  onToggleModerator,
  onToggleCameraPermission,
  onAddFriend,
  friendRequestsEnabled,
  friendIds,
  friendsLoaded,
  canReport,
  onReport,
  currentTime,
  walletBalance,
  memberTimeExtensionPrice,
  myAccountId,
  onExtendTime,
  extendingMemberId,
  canSendGifts,
  onSendGift,
  sendingGiftTo,
  visibleMembers,
  guests,
  guestsOpen,
  onCloseGuests,
  selectedMemberId,
  onSelectMember,
  videoStreams,
  localStream,
}: {
  members: Member[]
  me: string
  canKick: boolean
  isOwner: boolean
  onKick: (connectionId: string) => void
  onMoveToListener?: (connectionId: string) => void
  onToggleModerator: (accountId: string, enabled: boolean) => void
  onToggleCameraPermission?: (accountId: string, enabled: boolean) => void
  onAddFriend: (accountId: string) => void
  friendRequestsEnabled: boolean
  friendIds: string[]
  friendsLoaded: boolean
  canReport: boolean
  onReport: (accountId: string, displayName: string) => void
  currentTime: number
  walletBalance: number | null
  memberTimeExtensionPrice: number | null
  myAccountId?: string | null
  onExtendTime: (connectionId: string, displayName: string) => void
  extendingMemberId: string | null
  canSendGifts: boolean
  onSendGift: (connectionId: string, amount: number, displayName: string) => void
  sendingGiftTo: string | null
  visibleMembers?: Member[]
  guests?: Member[]
  guestsOpen?: boolean
  onCloseGuests?: () => void
  selectedMemberId: string | null
  onSelectMember: (connectionId: string | null) => void
  videoStreams?: Record<string, MediaStream>
  localStream?: MediaStream | null
}) {
  const [giftMemberId, setGiftMemberId] = useState<string | null>(null)
  const guestsDialogRef = useRef<HTMLElement>(null)
  const selectedMember = members.find((member) => member.connectionId === selectedMemberId)
  const selectedRemainingSeconds = selectedMember?.expiresAt != null
    ? Math.max(0, Math.ceil((selectedMember.expiresAt - currentTime) / 1000))
    : null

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

  const cards = (people: Member[]) => (
      <div className="room-people-grid">
        {people.map((member) => {
          const selected = selectedMemberId === member.connectionId
          const isMe = member.connectionId === me
          const privateRoom = videoStreams !== undefined
          const videoStream = member.cam ? (isMe ? localStream : videoStreams?.[member.connectionId]) : null
          const remainingSeconds = member.expiresAt != null
            ? Math.max(0, Math.ceil((member.expiresAt - currentTime) / 1000))
            : null

          return (
            <article className="room-person-card" key={member.connectionId}>
              <button
                type="button"
                className="room-person-trigger"
                aria-haspopup="dialog"
                aria-expanded={selected}
                aria-label={`${privateRoom ? privateMemberName(member) : member.displayName}${isMe ? ', sen' : ''}, ${member.mic ? 'mikrofon açık' : 'mikrofon kapalı'}, ${member.cam ? 'kamera açık' : 'kamera kapalı'}, profilini aç`}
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
                      : <Avatar avatarId={member.avatarId} name={member.displayName} className="room-person-avatar" />}
                  </span>
                ) : <Avatar avatarId={member.avatarId} name={member.displayName} className="room-person-avatar" />}
                <span className="room-person-copy">
                  <strong>{privateRoom ? privateMemberName(member) : `${member.displayName}${isMe ? ' (sen)' : ''}`}</strong>
                  {!privateRoom && <small>
                    {member.isRoomOwner ? 'Oda kurucusu' : member.canInvite || member.canKick ? 'Moderatör' : member.isHost ? 'Oturum sunucusu' : 'Odada'}
                  </small>}
                  {!privateRoom && remainingSeconds !== null && (
                    <small className="room-person-expiry">⏱ {Math.floor(remainingSeconds / 60)}:{String(remainingSeconds % 60).padStart(2, '0')}</small>
                  )}
                </span>
                {!privateRoom && <span className="room-person-status" aria-label={[member.mic ? 'Mikrofon açık' : '', member.cam ? 'Kamera açık' : ''].filter(Boolean).join(', ') || 'Medya kapalı'}>
                  {member.mic && <i title="Mikrofon açık">🎙️</i>}
                  {member.cam && <i title="Kamera açık">📹</i>}
                  {!member.mic && !member.cam && <i aria-hidden="true">•••</i>}
                </span>}
              </button>
            </article>
          )
        })}
      </div>
  )

  return (
    <section className={`room-people-section${videoStreams ? ' private-room-people' : ''}`} aria-label={visibleMembers ? 'Konuşanlar' : 'Odada olan kişiler'}>
      {(visibleMembers === undefined || visibleMembers.length > 0) && <>
        <header className="room-people-heading">
          <div>
            <h2>{visibleMembers ? 'Konuşanlar' : 'Odada olanlar'} <span>{(visibleMembers ?? members).length}</span></h2>
            <p>Diğer seçenekleri görmek için bir kişiye tıkla.</p>
          </div>
        </header>
        {cards(visibleMembers ?? members)}
      </>}
      {guestsOpen && (
        <div className="room-guests-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onCloseGuests?.() }}>
          <section ref={guestsDialogRef} tabIndex={-1} className="room-guests-dialog" role="dialog" aria-modal="true" aria-labelledby="room-guests-title" onKeyDown={(event) => { if (event.key === 'Escape') onCloseGuests?.() }}>
            <header><h2 id="room-guests-title">Misafirler <span>{guests?.length ?? 0}</span></h2><button type="button" className="ghost-button" onClick={onCloseGuests}>Kapat</button></header>
            {guests?.length ? cards(guests) : <p>Henüz misafir yok.</p>}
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
          <section className="room-person-sheet" role="dialog" aria-modal="true" aria-labelledby="room-person-sheet-name">
            <div className="room-person-sheet-handle" aria-hidden="true" />
            <header className="room-person-sheet-header">
              <Avatar avatarId={selectedMember.avatarId} name={selectedMember.displayName} className="room-person-sheet-avatar" />
              <div className="room-person-sheet-identity">
                <p className="eyebrow">KULLANICI PROFİLİ</p>
                <h2 id="room-person-sheet-name">{selectedMember.displayName}{selectedMember.connectionId === me ? ' (sen)' : ''}</h2>
                <small>
                  {selectedMember.isRoomOwner ? 'Oda kurucusu' : selectedMember.canInvite || selectedMember.canKick ? 'Moderatör' : 'Odada'}
                </small>
                {videoStreams !== undefined && selectedRemainingSeconds !== null && (
                  <small>⏱ {Math.floor(selectedRemainingSeconds / 60)}:{String(selectedRemainingSeconds % 60).padStart(2, '0')}</small>
                )}
              </div>
              <button type="button" className="ghost-button room-person-sheet-close" onClick={() => onSelectMember(null)} aria-label="Profili kapat" title="Profili kapat">×</button>
            </header>
            <div className="room-person-sheet-content">
              <section className="room-person-about">
                <h3>Hakkında</h3>
                <p>{selectedMember.about?.trim() || 'Bu kişi henüz hakkında bilgisi eklemedi.'}</p>
              </section>
              <div className="room-person-actions" aria-label={`${selectedMember.displayName} işlemleri`}>
                {(() => {
                  const isMe = selectedMember.connectionId === me
                  const sameAccount = Boolean(selectedMember.accountId && myAccountId && selectedMember.accountId === myAccountId)
                  const alreadyFriend = Boolean(selectedMember.accountId && friendIds.includes(selectedMember.accountId))
                  const canAddFriend = !isMe && !sameAccount && Boolean(selectedMember.accountId) && !alreadyFriend && friendsLoaded
                  const canSendGift = canSendGifts && !isMe && !sameAccount && Boolean(selectedMember.accountId) && !selectedMember.isGuest
                  const canChangeModerator = isOwner && selectedMember.accountId && !selectedMember.isRoomOwner
                  const canChangeCamera = isOwner && selectedMember.accountId && !selectedMember.isRoomOwner && onToggleCameraPermission
                  const canReportMember = canReport && selectedMember.accountId && !isMe
                  const canRemoveMember = canKick && !isMe && !selectedMember.isRoomOwner
                  const canMoveToListener = isOwner && !isMe && !sameAccount && selectedMember.seatIndex != null && onMoveToListener
                  const remainingSeconds = selectedMember.expiresAt != null
                    ? Math.max(0, Math.ceil((selectedMember.expiresAt - currentTime) / 1000))
                    : null
                  const canExtendTime = remainingSeconds !== null && remainingSeconds > 0 && !isMe && !sameAccount &&
                    (memberTimeExtensionPrice === 0 || walletBalance !== null)
                  const hasActions = canAddFriend || canSendGift || canChangeModerator || canChangeCamera || canReportMember || canRemoveMember || canExtendTime || canMoveToListener

                  return (
                    <>
                      {canAddFriend && selectedMember.accountId && (
                        <button className="member-action" disabled={!friendRequestsEnabled} title={!friendRequestsEnabled ? 'Arkadaşlık istekleri şu anda kapalı.' : undefined} onClick={() => { if (selectedMember.accountId) onAddFriend(selectedMember.accountId) }}>
                          Arkadaş ekle
                        </button>
                      )}
                      {canSendGift && (
                        <button
                          type="button"
                          className="member-action icon-only"
                          aria-label={giftMemberId === selectedMember.connectionId ? 'Hediye seçeneklerini kapat' : 'Hediye gönder'}
                          aria-expanded={giftMemberId === selectedMember.connectionId}
                          aria-controls="room-gift-picker"
                          title={giftMemberId === selectedMember.connectionId ? 'Hediye seçeneklerini kapat' : 'Hediye gönder'}
                          onClick={() => setGiftMemberId(giftMemberId === selectedMember.connectionId ? null : selectedMember.connectionId)}
                        >
                          <MemberActionIcon name="gift" />
                        </button>
                      )}
                      {canSendGift && giftMemberId === selectedMember.connectionId && (
                        <div className="room-gift-picker" id="room-gift-picker">
                          <strong>Hediye miktarı</strong>
                          <div className="room-gift-options">
                            {GIFT_AMOUNTS.map((amount) => {
                              const fee = Math.floor(amount / 20)
                              const recipientAmount = amount - fee
                              const insufficientGold = (walletBalance ?? 0) < amount
                              return (
                                <button
                                  type="button"
                                  className="room-gift-option"
                                  key={amount}
                                  disabled={sendingGiftTo !== null || insufficientGold}
                                  title={insufficientGold ? 'Yetersiz altın bakiyesi.' : `${recipientAmount} altın ulaşır, ${fee} altın kesilir.`}
                                  onClick={() => onSendGift(selectedMember.connectionId, amount, selectedMember.displayName)}
                                >
                                  <span>🎁 {amount}</span>
                                  <small>{recipientAmount} ulaşır · {fee} kesinti</small>
                                </button>
                              )
                            })}
                          </div>
                        </div>
                      )}
                      {canExtendTime && (
                        <button
                          className="member-action"
                          disabled={extendingMemberId !== null || memberTimeExtensionPrice === null || (walletBalance ?? 0) < memberTimeExtensionPrice}
                          title={memberTimeExtensionPrice === null ? 'Ücret yükleniyor.' : (walletBalance ?? 0) < memberTimeExtensionPrice ? `Bu işlem için ${memberTimeExtensionPrice} altın gerekli.` : `500 saniye için ${memberTimeExtensionPrice} altın kullanılır.`}
                          onClick={() => onExtendTime(selectedMember.connectionId, selectedMember.displayName)}
                        >
                          {extendingMemberId === selectedMember.connectionId ? 'Uzatılıyor…' : `Süreyi uzat · ${memberTimeExtensionPrice === null ? 'yükleniyor' : memberTimeExtensionPrice === 0 ? 'ücretsiz' : `${memberTimeExtensionPrice} altın`}`}
                        </button>
                      )}
                      {canChangeModerator && selectedMember.accountId && (
                        <button
                          type="button"
                          className="member-action icon-only"
                          aria-label={selectedMember.canInvite || selectedMember.canKick ? 'Moderatör yetkisini kaldır' : 'Moderatör yetkisi ver'}
                          title={selectedMember.canInvite || selectedMember.canKick ? 'Moderatör yetkisini kaldır' : 'Moderatör yetkisi ver'}
                          onClick={() => { if (selectedMember.accountId) onToggleModerator(selectedMember.accountId, !(selectedMember.canInvite || selectedMember.canKick)) }}
                        >
                          <MemberActionIcon name="moderator" />
                        </button>
                      )}
                      {canChangeCamera && selectedMember.accountId && (
                        <button
                          type="button"
                          className="member-action icon-only"
                          aria-label={selectedMember.canUseCamera ? 'Kamera iznini kaldır' : 'Kamera izni ver'}
                          aria-pressed={selectedMember.canUseCamera}
                          title={selectedMember.canUseCamera ? 'Kamera iznini kaldır' : 'Kamera izni ver'}
                          onClick={() => { if (selectedMember.accountId) onToggleCameraPermission(selectedMember.accountId, !selectedMember.canUseCamera) }}
                        >
                          <MemberActionIcon name={selectedMember.canUseCamera ? 'camera' : 'camera-off'} />
                        </button>
                      )}
                      {canReportMember && selectedMember.accountId && (
                        <button
                          type="button"
                          className="member-action icon-only"
                          aria-label={`${selectedMember.displayName} kişisini raporla`}
                          title="Raporla"
                          onClick={() => {
                            if (selectedMember.accountId) onReport(selectedMember.accountId, selectedMember.displayName)
                            onSelectMember(null)
                          }}
                        >
                          <MemberActionIcon name="report" />
                        </button>
                      )}
                      {canRemoveMember && (
                        <button type="button" className="member-action icon-only danger" aria-label="Odadan çıkar" title="Odadan çıkar" onClick={() => onKick(selectedMember.connectionId)}>
                          <MemberActionIcon name="remove" />
                        </button>
                      )}
                      {canMoveToListener && (
                        <button className="member-action" onClick={() => onMoveToListener(selectedMember.connectionId)}>
                          Dinleyiciye indir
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
