import type { Member } from './types'

export function privateMemberName(member: Member) {
  const role = member.isRoomOwner ? 'Kurucu' : member.canInvite || member.canKick ? 'Moderatör' : null
  return `${member.displayName}${role ? ` (${role})` : ''}`
}
