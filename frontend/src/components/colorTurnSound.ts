import type { ColorTurnCard } from '../lib/types'

type SoundKind = ColorTurnCard['kind'] | 'draw'
type Note = { frequency: number; endFrequency?: number; start: number; duration: number; type: OscillatorType }

const sounds: Record<SoundKind, Note[]> = {
  number: [{ frequency: 420, endFrequency: 260, start: 0, duration: 0.1, type: 'triangle' }],
  draw: [{ frequency: 250, endFrequency: 520, start: 0, duration: 0.16, type: 'sine' }],
  skip: [
    { frequency: 620, endFrequency: 440, start: 0, duration: 0.1, type: 'square' },
    { frequency: 330, endFrequency: 220, start: 0.12, duration: 0.13, type: 'square' },
  ],
  reverse: [
    { frequency: 300, endFrequency: 720, start: 0, duration: 0.18, type: 'triangle' },
    { frequency: 720, endFrequency: 300, start: 0.18, duration: 0.18, type: 'triangle' },
  ],
  'draw-two': [
    { frequency: 180, endFrequency: 90, start: 0, duration: 0.16, type: 'sawtooth' },
    { frequency: 180, endFrequency: 90, start: 0.18, duration: 0.16, type: 'sawtooth' },
  ],
  wild: [
    { frequency: 440, start: 0, duration: 0.15, type: 'sine' },
    { frequency: 554, start: 0.09, duration: 0.15, type: 'sine' },
    { frequency: 659, start: 0.18, duration: 0.22, type: 'sine' },
  ],
  'wild-four': [
    { frequency: 140, endFrequency: 70, start: 0, duration: 0.3, type: 'sawtooth' },
    { frequency: 330, endFrequency: 660, start: 0.08, duration: 0.2, type: 'triangle' },
    { frequency: 440, endFrequency: 880, start: 0.2, duration: 0.28, type: 'triangle' },
  ],
}

export function playColorTurnSound(context: AudioContext, kind: SoundKind) {
  const now = context.currentTime
  for (const note of sounds[kind]) {
    const oscillator = context.createOscillator()
    const gain = context.createGain()
    const start = now + note.start
    const end = start + note.duration
    oscillator.type = note.type
    oscillator.frequency.setValueAtTime(note.frequency, start)
    if (note.endFrequency) oscillator.frequency.exponentialRampToValueAtTime(note.endFrequency, end)
    gain.gain.setValueAtTime(0.0001, start)
    gain.gain.exponentialRampToValueAtTime(0.035, start + 0.015)
    gain.gain.exponentialRampToValueAtTime(0.0001, end)
    oscillator.connect(gain)
    gain.connect(context.destination)
    oscillator.onended = () => { oscillator.disconnect(); gain.disconnect() }
    oscillator.start(start)
    oscillator.stop(end)
  }
}
