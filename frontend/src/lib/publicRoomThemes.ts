export const GOLD_PARTY_ROOM_ID = 'c0000000-0000-0000-0000-000000000008'
export const BI_KAHVE_ROOM_ID = 'c0000000-0000-0000-0000-000000000005'

export const PUBLIC_ROOM_THEMES: Record<string, { className: string; icon: string }> = {
  Dertleşme: { className: 'topic-support', icon: '☁' },
  İlişkiler: { className: 'topic-relationships', icon: '♡' },
  Müzik: { className: 'topic-music', icon: '♫' },
  Dinleme: { className: 'topic-music', icon: '🎧' },
  Sohbet: { className: 'topic-default', icon: '☕' },
}

export function publicRoomTheme(category: string | null | undefined, roomId?: string, name?: string) {
  if (roomId?.toLowerCase() === GOLD_PARTY_ROOM_ID)
    return { className: 'topic-gold-party', icon: '🎡' }
  if (roomId?.toLowerCase() === BI_KAHVE_ROOM_ID)
    return { className: 'topic-coffee', icon: '☕' }
  const normalizedName = name?.trim().toLocaleLowerCase('tr-TR')
  if (normalizedName === 'mikrofon sende')
    return { className: 'topic-microphone', icon: '🎙️' }
  if (normalizedName === 'birlikte dinle')
    return { className: 'topic-listening', icon: '🎧' }
  const theme = PUBLIC_ROOM_THEMES[category ?? '']
  if (roomId?.toLowerCase() === 'c0000000-0000-0000-0000-000000000003' && category === 'Müzik' && theme)
    return { ...theme, icon: '🎧' }
  return theme
}
