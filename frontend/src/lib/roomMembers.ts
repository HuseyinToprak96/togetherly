import type { Member } from './types'

export function privateMemberName(member: Member) {
  const role = member.isRoomOwner ? 'Kurucu' : member.canInvite || member.canKick ? 'Moderatör' : null
  return `${member.displayName}${role ? ` (${role})` : ''}`
}

export function listenerAccountId(id: string) {
  return id.replace(/^([0-9a-f]{8})([0-9a-f]{4})([0-9a-f]{4})([0-9a-f]{4})([0-9a-f]{12})$/i, '$1-$2-$3-$4-$5').toLowerCase()
}
