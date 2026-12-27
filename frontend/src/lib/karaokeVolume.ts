import type { PlayerAdapter } from './players'

export function createKaraokeVolume() {
  let previousVolume: number | null = null
  return (adapter: PlayerAdapter | null, enabled: boolean, volume: number) => {
    if (!adapter?.setVolume || !adapter.getVolume) {
      if (!enabled) previousVolume = null
      return
    }
    if (enabled) {
      previousVolume ??= adapter.getVolume()
      adapter.setVolume(volume)
    } else if (previousVolume !== null) {
      adapter.setVolume(previousVolume)
      previousVolume = null
    }
  }
}
