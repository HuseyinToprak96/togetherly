export const GAMES = [
  { id: 'element-parkour', name: 'İkili Element Parkuru', icon: '🔥💧', description: '2 kişilik iş birliği oyunu' },
  { id: 'backgammon', name: 'Tavla', icon: '🎲', description: '2 kişilik klasik tavla' },
  { id: 'memory-match', name: 'Eşini Bul', icon: '🃏', description: '2 kişilik hafıza oyunu' },
  { id: 'taboo', name: 'Tabu', icon: '🗣️', description: 'Takımını kelimeyi söylemeden yönlendir' },
  { id: 'batak', name: 'Eşli Batak', icon: '🃏', description: 'İhaleli, dört kişilik takım Batak' },
  { id: 'pisti', name: 'Eşli Pişti', icon: '♣️', description: 'Takım arkadaşınla kartları topla' },
  { id: 'draw-guess', name: 'Çiz & Tahmin Et', icon: '🎨', description: 'Takım arkadaşının çizdiği kelimeyi bul' },
  { id: 'team-quiz', name: 'Takım Bilgi Yarışı', icon: '❓', description: 'Soruları takımca yanıtla' },
  { id: 'team-ludo', name: 'Takım Ludo', icon: '🎲', description: 'Taşlarını takımınla bitişe ulaştır' },
  { id: 'word-chain', name: 'Kelime Zinciri', icon: '🔤', description: 'Yerel Türkçe sözlükle kelime üret' },
  { id: 'okey101', name: 'Eşli 101 Okey', icon: '101', description: 'Dört kişi, eşli 101 Okey' },
  { id: 'renk-sirasi', name: 'Renk Sırası', icon: '🎴', description: '2–6 kişi · Rengi veya simgeyi eşleştir, elini bitir' },
] as const

export type GameId = typeof GAMES[number]['id']
export type GameVisibility = Record<GameId, boolean>
export type PrivateRoomGameId = GameId | 'truth-or-dare'
export type PrivateGameRoomVisibility = { pair: boolean; publicGroup: boolean; privateGroup: boolean }
export type PrivateGamesRoomVisibility = Record<PrivateRoomGameId, PrivateGameRoomVisibility>
export const PRIVATE_TEAM_GAME_IDS = ['batak', 'pisti', 'draw-guess', 'team-quiz', 'team-ludo', 'word-chain'] as const
export type PrivateTeamGameId = typeof PRIVATE_TEAM_GAME_IDS[number]
export type PrivateTeamGameTariffs = Record<PrivateTeamGameId, number>
