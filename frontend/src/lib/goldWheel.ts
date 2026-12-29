import type { GoldWheelState } from './types'

export const goldWheelSpinDurationMs = 10_000
const spinAcceleration = 2160
const maximumSpinSpeed = 1080
const brakingWindowMs = 4000

export function goldWheelSpinRotation(baseRotation: number, elapsedMs: number) {
  const elapsed = Math.max(0, elapsedMs) / 1000
  const accelerationTime = Math.min(elapsed, maximumSpinSpeed / spinAcceleration)
  return baseRotation + spinAcceleration * accelerationTime ** 2 / 2 +
    maximumSpinSpeed * Math.max(0, elapsed - accelerationTime)
}

export function goldWheelSpinSpeed(elapsedMs: number) {
  return Math.min(maximumSpinSpeed, spinAcceleration * Math.max(0, elapsedMs) / 1000)
}

export function goldWheelBrakingTarget(rotation: number, targetRotation: number, speed: number) {
  const stoppingDistance = speed * brakingWindowMs / 3000
  return targetRotation + Math.ceil((rotation + stoppingDistance - targetRotation) / 360) * 360
}

export function goldWheelBrakingRotation(startRotation: number, targetRotation: number, speed: number, progress: number) {
  const boundedProgress = Math.max(0, Math.min(1, progress))
  const distance = targetRotation - startRotation
  const initialVelocity = speed * brakingWindowMs / 1000
  return startRotation + initialVelocity * boundedProgress +
    (3 * distance - 2 * initialVelocity) * boundedProgress ** 2 +
    (initialVelocity - 2 * distance) * boundedProgress ** 3
}

export function goldWheelScheduledRotation(baseRotation: number, targetRotation: number, elapsedMs: number) {
  const brakingAt = goldWheelSpinDurationMs - brakingWindowMs
  if (elapsedMs < brakingAt) return goldWheelSpinRotation(baseRotation, elapsedMs)
  const brakingStart = goldWheelSpinRotation(baseRotation, brakingAt)
  const speed = goldWheelSpinSpeed(brakingAt)
  const brakingEnd = goldWheelBrakingTarget(brakingStart, targetRotation, speed)
  return goldWheelBrakingRotation(brakingStart, brakingEnd, speed, (elapsedMs - brakingAt) / brakingWindowMs)
}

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
  if (!Number.isSafeInteger(rotation) || !Number.isInteger(colorIndex) || colorIndex < 0 || colorIndex >= 8)
    throw new RangeError('Çark dönüşü geçersiz.')
  const target = (338 - 45 * colorIndex + 360) % 360
  const current = (rotation % 360 + 360) % 360
  return rotation + 2880 + (target - current + 360) % 360
}
