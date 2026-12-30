import type { ReactNode } from 'react'

export type IconName = 'gift' | 'gold' | 'moderator' | 'camera' | 'camera-off' | 'microphone' | 'microphone-off' | 'add-person' | 'report' | 'remove' | 'blocked' | 'unblock' | 'mute' | 'unmute' | 'time-extension' | 'listener' | 'headphones' | 'speaker-off'

const microphone = <><rect x="9" y="2" width="6" height="12" rx="3" fill="currentColor" stroke="none" /><path d="M5 11a7 7 0 0 0 14 0M12 18v4M8 22h8" /></>
const microphoneOff = <><path d="M9 6V5a3 3 0 0 1 6 0v5M9 9v2a3 3 0 0 0 5.1 2.1M5 11a7 7 0 0 0 11.6 5.3M19 11a7 7 0 0 1-.7 3M12 18v4M8 22h8M3 3l18 18" /></>

const icons: Record<IconName, ReactNode> = {
  gift: <path d="m3 9 4-5h10l4 5-9 11L3 9Zm0 0h18M7 4l2 5 3-5 3 5 2-5M9 9l3 11 3-11" />,
  gold: <><circle cx="12" cy="12" r="9" /><path d="M12 7v10m3-7.5c0-1.1-1.3-2-3-2s-3 .9-3 2 1.3 2 3 2 3 .9 3 2-1.3 2-3 2-3-.9-3-2" /></>,
  moderator: <><path d="M12 22s8-4 8-11V5l-8-3-8 3v6c0 7 8 11 8 11Z" /><path d="M12 8a2 2 0 1 0 0 4 2 2 0 0 0 0-4Zm-4 9c.4-2 1.8-3 4-3s3.6 1 4 3" /></>,
  camera: <><path d="M14 5H5a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h9a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2Z" /><path d="m16 10 5-3v10l-5-3" /></>,
  'camera-off': <path d="M10 5h4a2 2 0 0 1 2 2v3l5-3v10l-3-1.8M16 17a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7c0-.6.3-1.2.7-1.6M2 2l20 20" />,
  microphone,
  'microphone-off': microphoneOff,
  'add-person': <><circle cx="9" cy="7" r="4" /><path d="M2 21v-2a7 7 0 0 1 14 0v2M19 8v6M16 11h6" /></>,
  report: <><path d="M5 21V4" /><path d="M5 5c5-4 9 4 14 0v11c-5 4-9-4-14 0" /></>,
  remove: <path d="M10 3H4v18h6M14 8l5 4-5 4M19 12H9" />,
  blocked: <><circle cx="12" cy="12" r="9" /><path d="m5.6 5.6 12.8 12.8" /></>,
  unblock: <><path d="M20 12a8 8 0 1 1-3-6.2M20 3v5h-5" /><path d="m6.3 6.3 11.4 11.4" /></>,
  mute: microphoneOff,
  unmute: microphone,
  'time-extension': <><circle cx="10" cy="14" r="7" /><path d="M10 10v4l2.5 1.5M18 3v6m-3-3h6" /></>,
  listener: <><circle cx="9" cy="7" r="3" /><path d="M3 21v-1a6 6 0 0 1 12 0v1M19 4v13m-3-3 3 3 3-3" /></>,
  headphones: <><path d="M4 14v-2a8 8 0 0 1 16 0v2" /><rect x="3" y="13" width="4" height="7" rx="2" /><rect x="17" y="13" width="4" height="7" rx="2" /></>,
  'speaker-off': <><path d="M3 9h4l5-4v14l-5-4H3z" /><path d="m16 9 5 6m0-6-5 6" /></>,
}

export function Icon({ name }: { name: IconName }) {
  return <svg className="app-icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{icons[name]}</svg>
}
