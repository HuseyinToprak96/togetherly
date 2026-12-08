export const SEASONS = ['spring', 'summer', 'autumn', 'winter'] as const
export type Season = typeof SEASONS[number]

export const SEASON_LABELS: Record<Season, { name: string; icon: string }> = {
  spring: { name: 'İlkbahar', icon: '✿' },
  summer: { name: 'Yaz', icon: '☀' },
  autumn: { name: 'Sonbahar', icon: '❋' },
  winter: { name: 'Kış', icon: '❄' },
}

export function getSeason(date: Date): Season {
  const month = date.getMonth()
  if (month >= 2 && month <= 4) return 'spring'
  if (month >= 5 && month <= 7) return 'summer'
  if (month >= 8 && month <= 10) return 'autumn'
  return 'winter'
}
