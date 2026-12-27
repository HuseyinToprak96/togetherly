import type { RoomSummary } from './api'

export function publicRoomSwipeDirection(startX: number, startY: number, endX: number, endY: number): -1 | 1 | null {
  const horizontal = endX - startX
  if (Math.abs(horizontal) < 100 || Math.abs(horizontal) <= Math.abs(endY - startY) * 2) return null
  return horizontal < 0 ? 1 : -1
}

export function nextPublicRoom(rooms: RoomSummary[], currentRoomId: string, direction: -1 | 1): RoomSummary | null {
  const sorted = [...rooms].sort((a, b) => a.name.localeCompare(b.name, 'tr') || a.id.localeCompare(b.id))
  const current = sorted.findIndex((room) => room.id.toLowerCase() === currentRoomId.toLowerCase())
  if (current < 0 || sorted.length < 2) return null
  return sorted[(current + direction + sorted.length) % sorted.length]
}

export function canStartPublicRoomSwipe(target: EventTarget | null, root: HTMLElement): boolean {
  if (!(target instanceof Element) || target.closest(
    'button, a, input, textarea, select, video, iframe, canvas, [contenteditable], [draggable="true"], [role="dialog"], dialog, .room-game-active .room-content',
  )) return false
  for (let element: Element | null = target; element && element !== root; element = element.parentElement) {
    const overflow = getComputedStyle(element).overflowX
    if ((overflow === 'auto' || overflow === 'scroll') && element.scrollWidth > element.clientWidth) return false
  }
  return true
}
