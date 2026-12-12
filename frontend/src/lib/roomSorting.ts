import type { RoomSummary } from './api'

export function sortRooms(rooms: RoomSummary[]): RoomSummary[] {
  return [...rooms].sort((a, b) =>
    (b.voiceCount + b.listenerCount) - (a.voiceCount + a.listenerCount) ||
    b.voiceCount - a.voiceCount ||
    (b.ownerExpiresAt ?? 0) - (a.ownerExpiresAt ?? 0))
}
