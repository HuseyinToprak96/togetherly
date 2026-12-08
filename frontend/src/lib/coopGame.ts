import type { GamePlayerUpdate } from './types'

export const COOP_GAME_WIDTH = 960
export const COOP_GAME_HEIGHT = 480
export const COOP_GAME_FLOOR = 420

export const COOP_GAME_PLATFORMS = [
  { left: 0, right: 410, top: COOP_GAME_FLOOR },
  { left: 550, right: COOP_GAME_WIDTH, top: COOP_GAME_FLOOR },
  { left: 135, right: 310, top: 340 },
  { left: 390, right: 570, top: 255 },
  { left: 650, right: 825, top: 340 },
]

const STARTS = [{ x: 65, y: COOP_GAME_FLOOR }, { x: 895, y: COOP_GAME_FLOOR }]

export type CoopInput = { left: boolean; right: boolean; jump: boolean }

export function initialCoopPlayer(index: number, ready = false): GamePlayerUpdate {
  return {
    x: STARTS[index]?.x ?? STARTS[0].x,
    y: COOP_GAME_FLOOR,
    velocityX: 0,
    velocityY: 0,
    grounded: true,
    ready,
    gateUnlocked: false,
    won: false,
  }
}

export function stepCoopPlayer(
  current: GamePlayerUpdate,
  remote: GamePlayerUpdate,
  dt: number,
  input: CoopInput,
  isEmber: boolean,
  playerIndex: number,
): { player: GamePlayerUpdate; died: boolean } {
  const direction = Number(input.right) - Number(input.left)
  const previousY = current.y
  let nextX = Math.max(20, Math.min(COOP_GAME_WIDTH - 20, current.x + direction * 240 * dt))
  const gateIsClosed = !current.gateUnlocked && !remote.gateUnlocked
  const touchesGateHeight = current.y > 90 && current.y <= 255
  if (gateIsClosed && touchesGateHeight && direction > 0 && nextX + 16 >= 472)
    nextX = Math.min(current.x, 456)
  if (gateIsClosed && touchesGateHeight && direction < 0 && nextX - 16 <= 488)
    nextX = Math.max(current.x, 504)
  let next: GamePlayerUpdate = {
    ...current,
    x: nextX,
    velocityX: nextX === current.x && direction !== 0 ? 0 : direction * 240,
    velocityY: current.velocityY + 1500 * dt,
    grounded: false,
  }

  if (input.jump && current.grounded) next = { ...next, velocityY: -680 }
  next = { ...next, y: next.y + next.velocityY * dt }

  if (next.velocityY >= 0) {
    const platform = COOP_GAME_PLATFORMS.find((item) =>
      previousY <= item.top &&
      next.y >= item.top &&
      next.x + 16 >= item.left &&
      next.x - 16 <= item.right,
    )
    if (platform) next = { ...next, y: platform.top, velocityY: 0, grounded: true }
  }

  const inHazard = next.y >= COOP_GAME_FLOOR - 2 && (
    (!isEmber && next.x >= 318 && next.x <= 385) ||
    (isEmber && next.x >= 575 && next.x <= 642)
  )
  const died = inHazard || next.y > COOP_GAME_HEIGHT
  if (died) {
    next = {
      ...initialCoopPlayer(playerIndex, true),
      gateUnlocked: current.gateUnlocked || remote.gateUnlocked,
    }
  }

  const mySwitchX = isEmber ? 420 : 540
  const otherSwitchX = isEmber ? 540 : 420
  const bothOnSwitches =
    Math.abs(next.x - mySwitchX) < 25 &&
    Math.abs(remote.x - otherSwitchX) < 25 &&
    Math.abs(next.y - 255) < 4 &&
    Math.abs(remote.y - 255) < 4
  const gateUnlocked = current.gateUnlocked || remote.gateUnlocked || bothOnSwitches
  const won = gateUnlocked && next.x >= 920 && remote.x >= 920

  return { player: { ...next, gateUnlocked, won }, died }
}
