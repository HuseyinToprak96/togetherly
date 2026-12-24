import type { RoomGiftEffect } from './types'

export function applyRoomGift(effects: RoomGiftEffect[], gift: RoomGiftEffect): RoomGiftEffect[] {
  const previous = effects.find((item) => item.targetConnectionId === gift.targetConnectionId)
  if (previous && previous.revision >= gift.revision) return effects
  return [...effects.filter((item) => item.targetConnectionId !== gift.targetConnectionId), gift]
}
