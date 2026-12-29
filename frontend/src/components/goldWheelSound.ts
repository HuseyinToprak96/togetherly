export function goldWheelSoundTick(previousRotation: number, rotation: number) {
  return Math.floor(rotation / 45) > Math.floor(previousRotation / 45)
}

const noiseBuffers = new WeakMap<AudioContext, AudioBuffer>()

export function playGoldWheelReveal(context: AudioContext, index: number) {
  const start = context.currentTime
  const oscillator = context.createOscillator()
  const gain = context.createGain()
  oscillator.type = 'sine'
  oscillator.frequency.setValueAtTime(660 * 2 ** (index / 12), start)
  oscillator.frequency.exponentialRampToValueAtTime(880 * 2 ** (index / 12), start + .07)
  gain.gain.setValueAtTime(.001, start)
  gain.gain.exponentialRampToValueAtTime(.14, start + .008)
  gain.gain.exponentialRampToValueAtTime(.001, start + .19)
  oscillator.connect(gain)
  gain.connect(context.destination)
  oscillator.onended = () => { oscillator.disconnect(); gain.disconnect() }
  oscillator.start(start)
  oscillator.stop(start + .19)
}

export function playGoldWheelTick(context: AudioContext, speed: number) {
  const intensity = Math.min(1, Math.max(0, speed / 1080))
  const start = context.currentTime
  let buffer = noiseBuffers.get(context)
  if (!buffer) {
    buffer = context.createBuffer(1, Math.ceil(context.sampleRate * .045), context.sampleRate)
    const samples = buffer.getChannelData(0)
    for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1
    noiseBuffers.set(context, buffer)
  }
  const source = context.createBufferSource()
  const filter = context.createBiquadFilter()
  const gain = context.createGain()
  source.buffer = buffer
  filter.type = 'bandpass'
  filter.Q.value = 1.4
  filter.frequency.setValueAtTime(1100 + 500 * intensity, start)
  filter.frequency.exponentialRampToValueAtTime(550 + 250 * intensity, start + .035)
  gain.gain.setValueAtTime(0.001, start)
  gain.gain.exponentialRampToValueAtTime(0.24 + 0.12 * intensity, start + .002)
  gain.gain.exponentialRampToValueAtTime(0.001, start + .04)
  source.connect(filter)
  filter.connect(gain)
  gain.connect(context.destination)
  source.onended = () => { source.disconnect(); filter.disconnect(); gain.disconnect() }
  source.start(start)
  source.stop(start + .045)
}
