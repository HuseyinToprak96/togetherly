export const ROOM_ICONS = [
  { id: 'friends', label: 'Kanka', icon: '🤝' },
  { id: 'couple', label: 'Sevgili', icon: '❤️' },
  { id: 'family', label: 'Aile', icon: '🏠' },
  { id: 'gaming', label: 'Oyun arkadaşı', icon: '🎮' },
] as const

export type RoomIconId = typeof ROOM_ICONS[number]['id']
