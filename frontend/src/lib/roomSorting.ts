import type { RoomSummary } from './api'
import { GOLD_PARTY_ROOM_ID } from './publicRoomThemes'

export function sortRooms(rooms: RoomSummary[]): RoomSummary[] {
  return [...rooms].sort((a, b) =>
    (b.voiceCount + b.listenerCount) - (a.voiceCount + a.listenerCount) ||
    b.voiceCount - a.voiceCount ||
    (b.ownerExpiresAt ?? 0) - (a.ownerExpiresAt ?? 0))
}

export function publicRoomLayout(rooms: RoomSummary[], goldEnabled = true) {
  const sorted = sortRooms(rooms)
  const games = goldEnabled ? sorted.filter((room) =>
    room.category === 'Oyun' || room.id.toLowerCase() === GOLD_PARTY_ROOM_ID) : []
  const regular = goldEnabled
    ? sorted.filter((room) => !games.includes(room))
    : sorted.filter((room) => room.category !== 'Oyun' && room.id.toLowerCase() !== GOLD_PARTY_ROOM_ID)
  const featured = regular.slice(0, 2)
  const featuredIds = new Set(featured.map((room) => room.id))
  const remaining = regular.filter((room) => !featuredIds.has(room.id))
  return { featured, games, remaining }
}
