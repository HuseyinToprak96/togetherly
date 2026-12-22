import catalogUrl from './stickerCatalog.json?url'

export type Sticker = { id: string; label: string; group: string; keywords: string }

export const stickerGroups = [
  { id: 'Smileys & Emotion', label: 'Yüzler ve duygular' },
  { id: 'People & Body', label: 'İnsanlar ve beden' },
  { id: 'Animals & Nature', label: 'Hayvanlar ve doğa' },
  { id: 'Food & Drink', label: 'Yiyecek ve içecek' },
  { id: 'Travel & Places', label: 'Seyahat ve yerler' },
  { id: 'Activities', label: 'Aktiviteler' },
  { id: 'Objects', label: 'Nesneler' },
  { id: 'Symbols', label: 'Semboller' },
  { id: 'Flags', label: 'Bayraklar' },
] as const

const legacyIds = new Set([
  'face_with_tears_of_joy', 'cat_with_tears_of_joy', 'clown_face', 'exploding_head',
  'face_screaming_in_fear', 'face_vomiting', 'face_with_hand_over_mouth',
  'face_with_rolling_eyes', 'hugging_face', 'melting_face', 'nerd_face', 'partying_face',
])

export const stickers: Sticker[] = []
export const stickerText = (sticker: Sticker) => legacyIds.has(sticker.id)
  ? `[Çıkartma: ${sticker.label}]`
  : `[Çıkartma: ${sticker.label} · ${sticker.id}]`
const stickersByText = new Map<string, Sticker>()
let catalogRequest: Promise<void> | null = null
let catalogLoaded = false
export const isStickerCatalogLoaded = () => catalogLoaded
export function loadStickerCatalog(): Promise<void> {
  if (catalogLoaded) return Promise.resolve()
  if (catalogRequest) return catalogRequest
  catalogRequest = (async () => {
    const response = await fetch(catalogUrl)
    if (!response.ok) throw new Error('Çıkartmalar yüklenemedi.')
    const catalog: unknown = await response.json()
    if (!Array.isArray(catalog) || !catalog.every((item) =>
      item && typeof item.id === 'string' && typeof item.label === 'string' &&
      typeof item.group === 'string' && typeof item.keywords === 'string')) {
      throw new Error('Çıkartma kataloğu geçersiz.')
    }
    stickers.push(...catalog)
    for (const sticker of stickers) stickersByText.set(stickerText(sticker), sticker)
    catalogLoaded = true
  })().catch((error: unknown) => {
    catalogRequest = null
    throw error
  })
  return catalogRequest
}
export const findSticker = (text: string) => stickersByText.get(text)
export const stickerImage = (sticker: Sticker) => `${import.meta.env.BASE_URL}stickers/fluent/${sticker.id}.png`
export function searchStickers(query: string, group: string) {
  const term = query.trim().toLocaleLowerCase('tr-TR')
  return stickers.filter((sticker) => (!group || sticker.group === group) &&
    (!term || `${sticker.label} ${sticker.keywords}`.toLocaleLowerCase('tr-TR').includes(term)))
}
