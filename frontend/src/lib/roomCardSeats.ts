import type { RoomSummary } from './api'

export function privateRoomSeatPreview(room: RoomSummary) {
  const members = room.participants ?? []
  if (room.isOneToOne || room.cardKind == null)
    return { members: room.voiceCapacity != null && room.voiceCapacity > 0 ? members : members.filter((member) => !member.isOwner), capacity: room.voiceCapacity }
  const ownerPresent = members.some((member) => member.isOwner)
  return {
    members: members.filter((member) => !member.isOwner),
    capacity: room.voiceCapacity == null ? room.voiceCapacity : Math.max(0, room.voiceCapacity - Number(ownerPresent)),
  }
}
