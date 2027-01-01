import wishes from './newYearWishes.json'

export const NEW_YEAR_WISHES = wishes

export function randomNewYearWishIndex(previousIndex: number | null, random = Math.random): number {
  const count = NEW_YEAR_WISHES.length
  const index = Math.min(count - 1, Math.floor(random() * count))
  return index === previousIndex ? (index + 1) % count : index
}
