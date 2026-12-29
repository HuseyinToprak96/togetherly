export function goldWheelSoundTick(previousRotation: number, rotation: number) {
  return Math.floor(rotation / 45) > Math.floor(previousRotation / 45)
}

export function playGoldWheelTick(context: AudioContext, speed: number) {
  const intensity = Math.min(1, Math.max(0, speed / 1080))
  const start = context.currentTime
  const oscillator = context.createOscillator()
  const gain = context.createGain()
  oscillator.type = 'triangle'
  oscillator.frequency.setValueAtTime(330 + 300 * intensity, start)
  oscillator.frequency.exponentialRampToValueAtTime(180 + 200 * intensity, start + 0.035)
  gain.gain.setValueAtTime(0.001, start)
  gain.gain.exponentialRampToValueAtTime(0.025 + 0.025 * intensity, start + 0.003)
  gain.gain.exponentialRampToValueAtTime(0.001, start + 0.045)
  oscillator.connect(gain).connect(context.destination)
  oscillator.start(start)
  oscillator.stop(start + 0.05)
}
