const CARD_WIDTH = 90
const CARD_HEIGHT = 124
const GAP = 8
const MIN_RADIUS = 130
const EDGE_PADDING = 8

export function tabooCircleLayout(count: number) {
  const directions = Array.from({ length: count }, (_, index) => {
    const angle = 2 * Math.PI * index / count
    return { x: Math.sin(angle), y: -Math.cos(angle) }
  })
  let radius = MIN_RADIUS
  for (let i = 0; i < directions.length; i++) {
    for (let j = i + 1; j < directions.length; j++) {
      const dx = Math.abs(directions[i].x - directions[j].x)
      const dy = Math.abs(directions[i].y - directions[j].y)
      // Cards do not overlap once they are separated on either axis.
      radius = Math.max(radius, Math.min(
        dx > 1e-10 ? (CARD_WIDTH + GAP) / dx : Infinity,
        dy > 1e-10 ? (CARD_HEIGHT + GAP) / dy : Infinity,
      ))
    }
  }
  radius = Math.ceil(radius) + 1
  const padding = Math.max(CARD_WIDTH, CARD_HEIGHT) / 2 + EDGE_PADDING
  return {
    size: radius * 2 + padding * 2,
    padding,
    cardWidth: CARD_WIDTH,
    cardHeight: CARD_HEIGHT,
    positions: directions.map(({ x, y }) => ({ x: x * radius, y: y * radius })),
  }
}
