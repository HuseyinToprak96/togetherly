export function clampMinimizedRoomTop(top: number, viewportHeight: number, barHeight: number): number {
  const margin = 8
  return Math.max(margin, Math.min(top, Math.max(margin, viewportHeight - barHeight - margin)))
}
