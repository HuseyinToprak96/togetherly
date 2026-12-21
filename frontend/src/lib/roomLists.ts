export function visiblePairRoomsForAccount<T extends { id: string }>(
  visibleRooms: readonly T[],
  ownedRooms: readonly T[],
): T[] {
  const ownedIds = new Set(ownedRooms.map((room) => room.id))
  return visibleRooms.filter((room) => !ownedIds.has(room.id))
}

export function oneToOneRoomsForAccount<T extends { id: string }>(
  visibleRooms: readonly T[],
  ownedRooms: readonly T[],
): T[] {
  return [...ownedRooms, ...visiblePairRoomsForAccount(visibleRooms, ownedRooms)]
}
