import { useState, type CSSProperties } from 'react'
import { Avatar } from '../lib/Avatar'
import { isPhotoAvatarId } from '../lib/avatars'
import { privateMemberName } from '../lib/roomMembers'
import type { Member, RoomGiftEffect, RoomLikeEffect } from '../lib/types'
import { MediaElement, RoomGiftEffects } from './CallPanel'
import { RoomLikeButton, RoomLikeCount, RoomLikeEffects } from './RoomLikeReaction'
import { Icon } from './Icons'
import { ReportedOverlay } from './ReportedOverlay'

type Props = {
  seatCount: number
  members: Member[]
  me?: string
  disabled?: boolean
  currentTime?: number
  onTakeSeat?: (index: number) => Promise<void | undefined>
  onRemoveSeat?: (index: number) => Promise<void | undefined>
  onSelectMember?: (connectionId: string) => void
  videoStreams?: Record<string, MediaStream>
  localStream?: MediaStream | null
  privateRoom?: boolean
  speakingMembers?: string[]
  cinemaSeats?: Record<string, number>
  hideVoiceTimers?: boolean
  roomLikes?: RoomLikeEffect[]
  likeCounts?: Record<string, number>
  likedMemberConnectionIds?: string[]
  onLikeMember?: (connectionId: string) => void
  connected?: boolean
  myAccountId?: string | null
  roomGiftEffects?: RoomGiftEffect[]
  reportedAccountIds?: ReadonlySet<string>
  locallyMutedAccountIds?: ReadonlySet<string>
  communityRestrictionsEnabled?: boolean
}

export function RoomSeats({ seatCount, members, me, disabled, currentTime, onTakeSeat, onRemoveSeat, onSelectMember, videoStreams, localStream, privateRoom, speakingMembers = [], cinemaSeats, hideVoiceTimers, roomLikes = [], likeCounts = {}, likedMemberConnectionIds = [], onLikeMember, connected = false, myAccountId, roomGiftEffects = [], reportedAccountIds = new Set(), locallyMutedAccountIds, communityRestrictionsEnabled = false }: Props) {
  const [busy, setBusy] = useState(false)
  const columns = seatCount <= 2 ? 1 : seatCount === 10 ? 2 : seatCount < 10 ? 2 : 4
  const seatStyle: CSSProperties & { '--seat-columns': number; '--seat-rows': number; '--seat-gap': string } = {
    '--seat-columns': columns, '--seat-rows': Math.ceil(seatCount / columns),
    '--seat-gap': seatCount < 10 ? '8px' : '4px',
  }
  const myMember = members.find((member) => member.connectionId === me)
  const myRestrictedSeconds = communityRestrictionsEnabled && myMember?.communityRestrictedUntil && myMember.communityRestrictedUntil > Date.now()
    ? Math.max(1, Math.ceil((myMember.communityRestrictedUntil - Date.now()) / 60000))
    : 0
  const mySeat = myMember?.seatIndex
  const cooldownSeconds = myMember?.seatCooldownUntil != null && currentTime != null
    ? Math.max(0, Math.ceil((myMember.seatCooldownUntil - currentTime) / 1000))
    : 0
  const run = async (action: () => Promise<void | undefined>) => {
    if (busy) return
    setBusy(true)
    try { await action() }
    catch { /* The room hook displays the server's error. */ }
    finally { setBusy(false) }
  }
  return (
    <section className={`room-seats public-room-seats${privateRoom ? ' group-room-seats' : ''}`} style={seatStyle} aria-label="Koltuklar">
      <div className="room-seat-grid">
        {Array.from({ length: seatCount }, (_, index) => {
          const occupant = members.find((member) => member.seatIndex === index)
          const restricted = communityRestrictionsEnabled && Boolean(occupant?.communityRestrictedUntil && occupant.communityRestrictedUntil > Date.now())
          const reportedAccountId = occupant?.accountId && reportedAccountIds.has(occupant.accountId)
            ? occupant.accountId
            : null
          const canLikeOccupant = occupant && occupant.connectionId !== me
            && (!occupant.accountId || !myAccountId || occupant.accountId !== myAccountId)
          const remainingSeconds = !hideVoiceTimers && occupant?.expiresAt != null && currentTime != null ? Math.max(0, Math.ceil((occupant.expiresAt - currentTime) / 1000)) : null
          const videoStream = occupant?.cam ? (occupant.connectionId === me ? localStream : videoStreams?.[occupant.connectionId]) : null
          const details = occupant && remainingSeconds !== null && (
            <div className="room-seat-details">
              <small className="room-person-expiry">⏱ {Math.floor(remainingSeconds / 60)}:{String(remainingSeconds % 60).padStart(2, '0')}</small>
            </div>
          )
          const seat = occupant ? (
            <div className={`room-seat occupied${speakingMembers.includes(occupant.connectionId) ? ' speaking' : ''}`} key={index}>
              {onRemoveSeat && !occupant.isRoomOwner && <button type="button" className="seat-manage-remove" aria-label={`${index + 1}. koltuğu sil`} title="Koltuk sil" disabled={disabled || busy || seatCount <= 1} onClick={() => { if (window.confirm('Koltuk silinince kişi dinleyiciye iner. Devam edilsin mi?')) void run(() => onRemoveSeat(index)) }}>×</button>}
              {cinemaSeats?.[occupant.connectionId] != null ? (
                <span className="room-seat-cinema-reserved">Film koltuğunda</span>
              ) : (
                <button type="button" className="room-seat-person" onClick={() => onSelectMember?.(occupant.connectionId)} aria-label={`${restricted ? 'Raporlanmış kişi' : privateRoom ? privateMemberName(occupant) : occupant.displayName}, ${occupant.mic ? 'mikrofon açık' : 'mikrofon kapalı'}, profilini aç`}>
                  <span className={`room-seat-avatar-wrap${videoStream?.getVideoTracks().length ? ' with-video' : isPhotoAvatarId(occupant.avatarId) ? ' with-photo-avatar' : ''}${occupant.connectionId === me && videoStream?.getVideoTracks()[0]?.getSettings().facingMode !== 'environment' ? ' self' : ''}`}>
                    {videoStream?.getVideoTracks().length ? <MediaElement stream={videoStream} kind="video" muted /> : <Avatar avatarId={occupant.avatarId} name={occupant.displayName} className="room-seat-avatar" fillFrame />}
                    <ReportedOverlay reported={Boolean(reportedAccountId)} muted={Boolean(occupant.accountId && locallyMutedAccountIds?.has(occupant.accountId))} restrictedUntil={communityRestrictionsEnabled ? occupant.communityRestrictedUntil : null} />
                  </span>
                  <span className="room-seat-name">
                    <strong>{restricted ? 'Raporlanmış kişi' : privateRoom ? privateMemberName(occupant) : `${occupant.displayName}${occupant.connectionId === me ? ' (sen)' : ''}`}</strong>
                    <span className={`room-seat-mic-indicator${occupant.mic ? ' is-open' : ''}`} role="img" aria-label={occupant.mic ? 'Mikrofon açık' : 'Mikrofon kapalı'}>
                      <Icon name={occupant.mic ? 'microphone' : 'microphone-off'} />
                    </span>
                  </span>
                </button>
              )}
              {details}
              <div className="room-seat-reactions">
                {onLikeMember && <RoomLikeButton
                  targetConnectionId={occupant.connectionId}
                  likeCount={likeCounts[occupant.connectionId] ?? 0}
                  liked={likedMemberConnectionIds.includes(occupant.connectionId)}
                  disabled={!connected || !canLikeOccupant}
                  unavailableReason={!canLikeOccupant ? 'Kendini beğenemezsin.' : undefined}
                  showCount
                  onLike={onLikeMember}
                />}
                {!onLikeMember && <RoomLikeCount count={likeCounts[occupant.connectionId] ?? 0} showHeart liked={likedMemberConnectionIds.includes(occupant.connectionId)} />}
              </div>
              <RoomLikeEffects effects={roomLikes} targetConnectionId={occupant.connectionId} />
              <RoomGiftEffects effects={roomGiftEffects} targetConnectionId={occupant.connectionId} />
            </div>
          ) : (
            <div className="room-seat" key={index}>
              {onRemoveSeat && <button type="button" className="seat-manage-remove" aria-label={`${index + 1}. koltuğu sil`} title="Koltuk sil" disabled={disabled || busy || seatCount <= 1} onClick={() => void run(() => onRemoveSeat(index))}>×</button>}
              <div className="room-seat-empty-content">
                <span className="room-seat-empty" aria-hidden="true">＋</span>
                <small>{index + 1}. koltuk · Boş</small>
                {cooldownSeconds > 0 && <small className="room-person-expiry">{cooldownSeconds} saniye bekle</small>}
                {myRestrictedSeconds > 0 && <small className="room-person-expiry room-community-restriction">Rapor kısıtı · {myRestrictedSeconds} dk kaldı</small>}
                {onTakeSeat && <button type="button" className="secondary-button" aria-label={`${index + 1}. koltuğa otur`} disabled={disabled || busy || mySeat != null || cooldownSeconds > 0 || myRestrictedSeconds > 0} onClick={() => void run(() => onTakeSeat(index))}>Otur</button>}
              </div>
            </div>
          )
          return <div className="room-seat-item" key={index}>{seat}</div>
        })}
      </div>
    </section>
  )
}
