export const GAMES = [
  { id: 'element-parkour', name: 'İkili Element Parkuru', icon: '🔥💧', description: '2 kişilik iş birliği oyunu' },
  { id: 'backgammon', name: 'Tavla', icon: '🎲', description: '2 kişilik klasik tavla' },
  { id: 'memory-match', name: 'Eşini Bul', icon: '🃏', description: '2 kişilik hafıza oyunu' },
  { id: 'taboo', name: 'Tabu', icon: '🗣️', description: 'Takımını kelimeyi söylemeden yönlendir' },
  { id: 'okey101', name: 'Eşli 101 Okey', icon: '101', description: 'Dört kişi, eşli 101 Okey' },
] as const

export type GameId = typeof GAMES[number]['id']
export type GameVisibility = Record<GameId, boolean>
