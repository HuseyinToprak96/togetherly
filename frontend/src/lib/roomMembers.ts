import type { Member, RoomSnapshot } from './types'

export function privateMemberName(member: Member) {
  return `${member.displayName} (${privateMemberRole(member)})`
}

export function privateMemberRole(member: Member) {
  if (member.isRoomOwner) return 'Kurucu'
  return member.canInvite || member.canKick ? 'Moderatör' : 'Misafir'
}

export function listenerAccountId(id: string) {
  return id.replace(/^([0-9a-f]{8})([0-9a-f]{4})([0-9a-f]{4})([0-9a-f]{4})([0-9a-f]{12})$/i, '$1-$2-$3-$4-$5').toLowerCase()
}

type PresenceRoom = Pick<RoomSnapshot, 'members' | 'additionalListeners' | 'listenerOnly' | 'karaokeMode' | 'isOneToOne' | 'isPublic' | 'seatsRequired' | 'activeGame' | 'canUseYouTube' | 'cinemaMode' | 'cinemaSeats'>

export function hasActiveCinemaSeat(room: PresenceRoom, member: Member, now: number) {
  return room.canUseYouTube && (room.cinemaMode || room.karaokeMode) && room.cinemaSeats[member.connectionId] != null &&
    (member.expiresAt == null || member.expiresAt > now)
}

export function isVoiceMember(room: PresenceRoom, member: Member, now: number) {
  if (member.isHiddenFromListeners) return false
  if (room.listenerOnly) return false
  if (room.isOneToOne) return true
  if (room.isPublic && room.seatsRequired)
    return (member.seatIndex != null || (member.inTabooVoice && room.activeGame === 'taboo') ||
      hasActiveCinemaSeat(room, member, now)) &&
      (member.expiresAt == null || member.expiresAt > now)
  return member.expiresAt != null && member.expiresAt > now
}

export function roomPresenceCounts(room: PresenceRoom, now: number) {
  const visibleMembers = room.members.filter((member) => !member.isHiddenFromListeners)
  const voiceCount = visibleMembers.filter((member) => isVoiceMember(room, member, now)).length
  return { voiceCount, listenerCount: visibleMembers.length - voiceCount + room.additionalListeners.length }
}
