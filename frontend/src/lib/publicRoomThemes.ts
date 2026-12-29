export const GOLD_PARTY_ROOM_ID = 'c0000000-0000-0000-0000-000000000008'
export const BI_KAHVE_ROOM_ID = 'c0000000-0000-0000-0000-000000000005'
export const LISTENING_ROOM_ID = 'c0000000-0000-0000-0000-000000000003'
export const MICROPHONE_ROOM_ID = 'c0000000-0000-0000-0000-000000000004'
export const SUPPORT_ROOM_ID = 'c0000000-0000-0000-0000-000000000001'
export const RELATIONSHIPS_ROOM_ID = 'c0000000-0000-0000-0000-000000000002'

export const PUBLIC_ROOM_THEMES: Record<string, { className: string; icon: string }> = {
  Dertleşme: { className: 'topic-support', icon: '☁' },
  İlişkiler: { className: 'topic-relationships', icon: '♡' },
  Müzik: { className: 'topic-music', icon: '♫' },
  Dinleme: { className: 'topic-music', icon: '🎧' },
  Sohbet: { className: 'topic-default', icon: '☕' },
}

export function publicRoomTheme(category: string | null | undefined, roomId?: string) {
  if (roomId?.toLowerCase() === SUPPORT_ROOM_ID)
    return { className: 'topic-support-room', icon: '☁' }
  if (roomId?.toLowerCase() === RELATIONSHIPS_ROOM_ID)
    return { className: 'topic-relationships-room', icon: '♡' }
  if (roomId?.toLowerCase() === GOLD_PARTY_ROOM_ID)
    return { className: 'topic-gold-party', icon: '🎡' }
  if (roomId?.toLowerCase() === BI_KAHVE_ROOM_ID)
    return { className: 'topic-coffee', icon: '☕' }
  if (roomId?.toLowerCase() === MICROPHONE_ROOM_ID)
    return { className: 'topic-microphone', icon: '🎙️' }
  if (roomId?.toLowerCase() === LISTENING_ROOM_ID)
    return { className: 'topic-listening', icon: '🎧' }
  return PUBLIC_ROOM_THEMES[category ?? '']
}
