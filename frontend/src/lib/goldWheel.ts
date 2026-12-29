import type { GoldWheelState } from './types'

export const goldWheelSpinDurationMs = 5_000

export function goldWheelNextRefreshDelay(state: GoldWheelState, serverNow: number) {
  const { bettingSeconds, revealSeconds, resultSeconds } = state.settings
  const ends = {
    betting: bettingSeconds,
    revealing: bettingSeconds + revealSeconds,
    spinning: bettingSeconds + revealSeconds + goldWheelSpinDurationMs / 1000,
    result: bettingSeconds + revealSeconds + goldWheelSpinDurationMs / 1000 + resultSeconds,
    finished: 0,
  }
  if (state.phase === 'finished') return 50
  return Math.max(50, Math.min(1000, state.startedAt + ends[state.phase] * 1000 - serverNow + 25))
}

export function goldWheelTargetRotation(rotation: number, colorIndex: number) {
  if (!Number.isSafeInteger(rotation) || !Number.isInteger(colorIndex) || colorIndex < 0 || colorIndex >= 6)
    throw new RangeError('Çark dönüşü geçersiz.')
  const target = (330 - 60 * colorIndex + 360) % 360
  const current = (rotation % 360 + 360) % 360
  return rotation + 2880 + (target - current + 360) % 360
}
