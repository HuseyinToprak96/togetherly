import type { Member, RoomSnapshot } from './types'

export function privateMemberName(member: Member) {
  const role = member.isRoomOwner ? 'Kurucu' : member.canInvite || member.canKick ? 'Moderatör' : null
  return `${member.displayName}${role ? ` (${role})` : ''}`
}

export function listenerAccountId(id: string) {
  return id.replace(/^([0-9a-f]{8})([0-9a-f]{4})([0-9a-f]{4})([0-9a-f]{4})([0-9a-f]{12})$/i, '$1-$2-$3-$4-$5').toLowerCase()
}

export function roomPresenceCounts(room: Pick<RoomSnapshot, 'members' | 'additionalListeners' | 'listenerOnly' | 'isOneToOne' | 'isPublic' | 'seatsRequired' | 'activeGame' | 'canUseYouTube' | 'cinemaMode' | 'cinemaSeats'>, now: number) {
  const voiceCount = room.members.filter((member) => {
    if (room.listenerOnly) return false
    if (room.isOneToOne) return true
    if (room.isPublic && room.seatsRequired)
      return (member.seatIndex != null || (member.inTabooVoice && room.activeGame === 'taboo') ||
        (room.canUseYouTube && room.cinemaMode && room.cinemaSeats[member.connectionId] != null && member.expiresAt != null)) &&
        (member.expiresAt == null || member.expiresAt > now)
    return member.expiresAt != null && member.expiresAt > now
  }).length
  return { voiceCount, listenerCount: room.members.length - voiceCount + room.additionalListeners.length }
}
