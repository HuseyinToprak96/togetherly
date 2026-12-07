/**
 * Talks to the optional GatherMates browser extension via window.postMessage.
 * The extension relays play/pause/seek between this tab and a Netflix / Disney+ / Max / Prime Video tab.
 */
export type ExtensionState = { provider: string; action: 'play' | 'pause' | 'seek' | 'heartbeat' | 'ended'; position: number; paused: boolean; url: string; at: number }

type Listener = (state: ExtensionState) => void

class ExtensionBridge {
  available = false
  private listeners = new Set<Listener>()
  private statusListeners = new Set<() => void>()

  constructor() {
    window.addEventListener('message', (event) => {
      if (event.source !== window || event.data?.source !== 'togetherly-extension') return
      if (!this.available) {
        this.available = true
        this.statusListeners.forEach((l) => l())
      }
      if (event.data.type === 'playback') this.listeners.forEach((l) => l(event.data.state as ExtensionState))
    })
    window.postMessage({ source: 'togetherly-app', type: 'ping' }, location.origin)
  }

  send(action: 'play' | 'pause' | 'seek', position?: number) {
    window.postMessage({ source: 'togetherly-app', type: 'command', action, position }, location.origin)
  }

  onPlayback(listener: Listener) {
    this.listeners.add(listener)
    return () => void this.listeners.delete(listener)
  }

  onStatus(listener: () => void) {
    this.statusListeners.add(listener)
    return () => void this.statusListeners.delete(listener)
  }
}

export const extensionBridge = new ExtensionBridge()
