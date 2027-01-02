export {}

declare global {
  interface GoogleCredentialResponse {
    credential: string
  }
  interface GoogleAccountsId {
    initialize(options: {
      client_id: string
      callback: (response: GoogleCredentialResponse) => void
      auto_select?: boolean
      cancel_on_tap_outside?: boolean
    }): void
    renderButton(
      parent: HTMLElement,
      options: {
        type?: 'standard' | 'icon'
        theme?: 'outline' | 'filled_blue' | 'filled_black'
        size?: 'large' | 'medium' | 'small'
        text?: 'signin_with' | 'signup_with' | 'continue_with' | 'signin'
        shape?: 'rectangular' | 'pill' | 'circle' | 'square'
        width?: number
        locale?: string
      },
    ): void
  }
  interface YTPlayer {
    playVideo(): void
    pauseVideo(): void
    loadVideoById(videoId: string, startSeconds?: number): void
    cueVideoById(videoId: string, startSeconds?: number): void
    seekTo(seconds: number, allowSeekAhead?: boolean): void
    getCurrentTime(): number
    getDuration(): number
    setVolume(volume: number): void
    getVolume(): number
    getVideoUrl(): string
    getPlayerState(): number
    getIframe(): HTMLIFrameElement
    destroy(): void
  }
  interface YTOptions {
    videoId: string
    width?: string
    height?: string
    playerVars?: Record<string, number | string>
    events?: {
      onReady?: () => void
      onStateChange?: (event: { data: number }) => void
      onError?: (event: { data: number }) => void
      onAutoplayBlocked?: () => void
    }
  }

  interface SCWidget {
    bind(event: string, callback: (data?: { currentPosition: number }) => void): void
    play(): void
    pause(): void
    seekTo(ms: number): void
  }

  interface VimeoPlayer {
    ready(): Promise<void>
    on(event: string, callback: (data?: { seconds: number }) => void): void
    play(): Promise<void>
    pause(): Promise<void>
    setCurrentTime(seconds: number): Promise<number>
    destroy(): Promise<void>
  }

  interface TwitchPlayer {
    addEventListener(event: string, callback: () => void): void
    play(): void
    pause(): void
    seek(seconds: number): void
    getCurrentTime(): number
    isPaused(): boolean
  }
  interface TwitchPlayerStatic {
    new (elementId: string, options: Record<string, unknown>): TwitchPlayer
    READY: string
    PLAY: string
    PAUSE: string
    ENDED: string
    SEEK: string
  }

  interface SpotifyController {
    addListener(event: string, callback: (e: { data: { isPaused: boolean; position: number; duration: number } }) => void): void
    play(): void
    resume(): void
    pause(): void
    seek(seconds: number): void
    destroy(): void
  }
  interface SpotifyIFrameAPI {
    createController(element: HTMLElement, options: { uri: string; width?: string; height?: string }, callback: (controller: SpotifyController) => void): void
  }

  interface Window {
    google?: { accounts: { id: GoogleAccountsId } }
    YT?: { Player: new (element: HTMLElement, options: YTOptions) => YTPlayer }
    onYouTubeIframeAPIReady?: () => void
    SC?: { Widget: ((iframe: HTMLIFrameElement) => SCWidget) & { Events: Record<string, string> } }
    Vimeo?: { Player: new (element: HTMLElement, options: { url: string; responsive?: boolean }) => VimeoPlayer }
    Twitch?: { Player: TwitchPlayerStatic }
    onSpotifyIframeApiReady?: (api: SpotifyIFrameAPI) => void
  }
}
