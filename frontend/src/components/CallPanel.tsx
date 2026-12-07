import { useEffect, useRef, useState } from 'react'
import { Avatar } from '../lib/avatars'
import type { Member } from '../lib/types'
import type { useCall } from '../lib/useCall'

type Call = ReturnType<typeof useCall>
const GIFT_AMOUNTS = [25, 50, 100, 250, 500]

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

export function CallPanel({
  call,
  members,
  me,
  allowCamera,
  timeExtension,
}: {
  call: Call
  members: Member[]
  me: string
  allowCamera: boolean
  timeExtension?: { disabled: boolean; busy: boolean; title: string; onClick: () => void }
}) {
  const tiles = members.filter((m) => (m.connectionId === me ? call.cam && call.localStream : m.cam && call.streams[m.connectionId]?.getVideoTracks().length))
  const inCall = members.filter((m) => m.mic || m.cam).length

  return (
    <div className="call-panel">
      <div className="call-buttons">
        <button
          className={`call-button microphone icon-call-button ${call.mic ? 'on' : ''}`}
          onClick={call.toggleMic}
          disabled={call.micBusy}
          aria-pressed={call.mic}
          aria-label={call.micBusy ? 'Mikrofon izni bekleniyor' : call.mic ? 'Mikrofonu kapat' : 'Mikrofonu aç'}
          title={call.micBusy ? 'Mikrofon izni bekleniyor' : call.mic ? 'Mikrofonu kapat' : 'Mikrofonu aç'}
        >
          <span aria-hidden="true">{call.mic ? '🎙️' : '🔇'}</span>
        </button>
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

export function RoomPeopleGrid({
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
  currentTime,
  walletBalance,
  myAccountId,
  onExtendTime,
  extendingMemberId,
  canSendGifts,
  onSendGift,
  sendingGiftTo,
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
  currentTime: number
  walletBalance: number | null
  myAccountId?: string | null
  onExtendTime: (connectionId: string, displayName: string) => void
  extendingMemberId: string | null
  canSendGifts: boolean
  onSendGift: (connectionId: string, amount: number, displayName: string) => void
  sendingGiftTo: string | null
}) {
  const [selectedMemberId, setSelectedMemberId] = useState<string | null>(null)
  const [giftMemberId, setGiftMemberId] = useState<string | null>(null)

  return (
    <section className="room-people-section" aria-label="Odada olan kişiler">
      <header className="room-people-heading">
        <div>
          <h2>Odada olanlar <span>{members.length}</span></h2>
          <p>Diğer seçenekleri görmek için bir kişiye tıkla.</p>
        </div>
      </header>
      <div className="room-people-grid">
        {members.map((member) => {
          const selected = selectedMemberId === member.connectionId
          const isMe = member.connectionId === me
          const sameAccount = Boolean(member.accountId && myAccountId && member.accountId === myAccountId)
          const alreadyFriend = Boolean(member.accountId && friendIds.includes(member.accountId))
          const canAddFriend = !isMe && !alreadyFriend && (!member.accountId || friendsLoaded)
          const canSendGift = canSendGifts && !isMe && !sameAccount && Boolean(member.accountId) && !member.isGuest
          const canChangeModerator = isOwner && member.accountId && !member.isRoomOwner
          const canReportMember = canReport && member.accountId && !isMe
          const canRemoveMember = canKick && !isMe && !member.isRoomOwner
          const remainingSeconds = member.expiresAt != null
            ? Math.max(0, Math.ceil((member.expiresAt - currentTime) / 1000))
            : null
          const canExtendTime = remainingSeconds !== null && remainingSeconds > 0 && !isMe && !sameAccount && walletBalance !== null
          const hasActions = canAddFriend || canSendGift || canChangeModerator || canReportMember || canRemoveMember || canExtendTime

          return (
            <article className={`room-person-card${selected ? ' expanded' : ''}`} key={member.connectionId}>
              <button
                type="button"
                className="room-person-trigger"
                aria-expanded={selected}
                aria-controls={`room-person-actions-${member.connectionId}`}
                aria-label={`${member.displayName}${isMe ? ', sen' : ''}, seçenekleri ${selected ? 'kapat' : 'göster'}`}
                onClick={() => setSelectedMemberId(selected ? null : member.connectionId)}
              >
                <Avatar avatarId={member.avatarId} name={member.displayName} className="room-person-avatar" />
                <span className="room-person-copy">
                  <strong>{member.displayName}{isMe ? ' (sen)' : ''}</strong>
                  <small>
                    {member.isRoomOwner ? 'Oda kurucusu' : member.canInvite || member.canKick ? 'Moderatör' : member.isHost ? 'Oturum sunucusu' : 'Odada'}
                  </small>
                  {remainingSeconds !== null && (
                    <small className="room-person-expiry">⏱ {Math.floor(remainingSeconds / 60)}:{String(remainingSeconds % 60).padStart(2, '0')}</small>
                  )}
                </span>
                <span className="room-person-status" aria-label={[member.mic ? 'Mikrofon açık' : '', member.cam ? 'Kamera açık' : ''].filter(Boolean).join(', ') || 'Medya kapalı'}>
                  {member.mic && <i title="Mikrofon açık">🎙️</i>}
                  {member.cam && <i title="Kamera açık">📹</i>}
                  {!member.mic && !member.cam && <i aria-hidden="true">•••</i>}
                </span>
              </button>
              {selected && (
                <div className="room-person-actions" id={`room-person-actions-${member.connectionId}`} aria-label={`${member.displayName} işlemleri`}>
                  {canAddFriend && (
                    <button className="member-action" onClick={() => onAddFriend(member.displayName, member.friendCode ?? undefined)}>
                      Arkadaş ekle
                    </button>
                  )}
                  {canSendGift && (
                    <button className="member-action" onClick={() => setGiftMemberId(giftMemberId === member.connectionId ? null : member.connectionId)}>
                      {giftMemberId === member.connectionId ? 'Hediye seçeneklerini kapat' : '🎁 Hediye gönder'}
                    </button>
                  )}
                  {canSendGift && giftMemberId === member.connectionId && (
                    <div className="room-gift-picker">
                      <strong>Hediye miktarı</strong>
                      <div className="room-gift-options">
                        {GIFT_AMOUNTS.map((amount) => {
                          const fee = Math.floor(amount / 20)
                          const recipientAmount = amount - fee
                          const insufficientGold = (walletBalance ?? 0) < amount
                          return (
                            <button
                              className="room-gift-option"
                              key={amount}
                              disabled={sendingGiftTo !== null || insufficientGold}
                              title={insufficientGold ? 'Yetersiz altın bakiyesi.' : `${recipientAmount} altın ulaşır, ${fee} altın kesilir.`}
                              onClick={() => onSendGift(member.connectionId, amount, member.displayName)}
                            >
                              <span>🎁 {amount}</span>
                              <small>{recipientAmount} ulaşır · {fee} kesinti</small>
                            </button>
                          )
                        })}
                      </div>
                    </div>
                  )}
                  {canChangeModerator && member.accountId && (
                    <button
                      className="member-action"
                      onClick={() => { if (member.accountId) onToggleModerator(member.accountId, !(member.canInvite || member.canKick)) }}
                    >
                      {member.canInvite || member.canKick ? 'Moderatör yetkisini al' : 'Moderatör yap'}
                    </button>
                  )}
                  {canReportMember && member.accountId && (
                    <button className="member-action" onClick={() => { if (member.accountId) onReport(member.accountId, member.displayName) }}>
                      Raporla
                    </button>
                  )}
                  {canRemoveMember && (
                    <button className="member-action danger" onClick={() => onKick(member.connectionId)}>
                      Odadan çıkar
                    </button>
                  )}
                  {canExtendTime && (
                    <button
                      className="member-action"
                      disabled={extendingMemberId !== null || (walletBalance ?? 0) < 1}
                      title={(walletBalance ?? 0) < 1 ? 'Bu işlem için 1 altın gerekli.' : '500 saniye için 1 altın kullanılır.'}
                      onClick={() => onExtendTime(member.connectionId, member.displayName)}
                    >
                      {extendingMemberId === member.connectionId ? 'Uzatılıyor…' : 'Süreyi uzat · 1 altın'}
                    </button>
                  )}
                  {!hasActions && <p className="room-person-no-actions">{isMe ? 'Bu senin profilin.' : 'Bu kişi için ek işlem yok.'}</p>}
                </div>
              )}
            </article>
          )
        })}
      </div>
    </section>
  )
}
