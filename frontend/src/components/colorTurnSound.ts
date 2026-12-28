import type { ColorTurnCard } from '../lib/types'

type SoundKind = ColorTurnCard['kind'] | 'draw'
type Sweep = [number, number][]

const noiseBuffers = new WeakMap<AudioContext, AudioBuffer>()

function noiseBuffer(context: AudioContext) {
  const cached = noiseBuffers.get(context)
  if (cached) return cached
  const buffer = context.createBuffer(1, Math.ceil(context.sampleRate * .7), context.sampleRate)
  const samples = buffer.getChannelData(0)
  for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1
  noiseBuffers.set(context, buffer)
  return buffer
}

function noise(context: AudioContext, start: number, duration: number, volume: number, sweep: Sweep) {
  const source = context.createBufferSource()
  const filter = context.createBiquadFilter()
  const gain = context.createGain()
  source.buffer = noiseBuffer(context)
  filter.type = 'bandpass'
  filter.Q.value = .8
  filter.frequency.setValueAtTime(sweep[0][1], start)
  for (const [at, frequency] of sweep.slice(1))
    filter.frequency.exponentialRampToValueAtTime(frequency, start + duration * at)
  gain.gain.setValueAtTime(.0001, start)
  gain.gain.exponentialRampToValueAtTime(volume, start + .01)
  gain.gain.exponentialRampToValueAtTime(.0001, start + duration)
  source.connect(filter)
  filter.connect(gain)
  gain.connect(context.destination)
  source.onended = () => { source.disconnect(); filter.disconnect(); gain.disconnect() }
  source.start(start)
  source.stop(start + duration)
}

function tone(context: AudioContext, start: number, duration: number, volume: number, sweep: Sweep, type: OscillatorType) {
  const oscillator = context.createOscillator()
  const gain = context.createGain()
  oscillator.type = type
  oscillator.frequency.setValueAtTime(sweep[0][1], start)
  for (const [at, frequency] of sweep.slice(1))
    oscillator.frequency.exponentialRampToValueAtTime(frequency, start + duration * at)
  gain.gain.setValueAtTime(.0001, start)
  gain.gain.exponentialRampToValueAtTime(volume, start + .01)
  gain.gain.exponentialRampToValueAtTime(.0001, start + duration)
  oscillator.connect(gain)
  gain.connect(context.destination)
  oscillator.onended = () => { oscillator.disconnect(); gain.disconnect() }
  oscillator.start(start)
  oscillator.stop(start + duration)
}

function cardSwipe(context: AudioContext, start: number) {
  noise(context, start, .13, .12, [[0, 3200], [1, 900]])
  tone(context, start + .035, .09, .035, [[0, 260], [1, 100]], 'triangle')
}

export function playColorTurnSound(context: AudioContext, kind: SoundKind) {
  const now = context.currentTime
  if (kind === 'draw') {
    noise(context, now, .16, .1, [[0, 1200], [1, 3600]])
    return
  }

  cardSwipe(context, now)
  switch (kind) {
    case 'skip':
      tone(context, now + .13, .13, .045, [[0, 240], [1, 85]], 'triangle')
      tone(context, now + .27, .12, .035, [[0, 190], [1, 75]], 'triangle')
      break
    case 'reverse':
      noise(context, now + .1, .52, .095, [
        [0, 450], [.17, 3000], [.33, 550], [.5, 3400], [.67, 600], [.83, 3000], [1, 400],
      ])
      tone(context, now + .1, .52, .018, [[0, 180], [.3, 480], [.6, 210], [1, 110]], 'sine')
      break
    case 'draw-two':
    case 'wild-four': {
      const count = kind === 'draw-two' ? 2 : 4
      for (let index = 0; index < count; index++)
        noise(context, now + .15 + index * .12, .1, .085, [[0, 1100], [1, 3400]])
      if (kind === 'wild-four')
        tone(context, now + .15, .45, .035, [[0, 300], [1, 120]], 'triangle')
      break
    }
    case 'wild':
      for (const [index, frequency] of [440, 554, 659, 880].entries())
        tone(context, now + .12 + index * .08, .18, .025, [[0, frequency], [1, frequency * 1.12]], 'sine')
      break
  }
}
