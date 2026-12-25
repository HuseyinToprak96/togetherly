import { createContext, useContext } from 'react'
import type { AvatarGroup, AvatarPresentationOptions } from './api'

const LEGACY_AVATAR_OPTIONS = [
  { id: 'fox', name: 'Tilki', background: '#f5b561', fur: '#c65d32', accent: '#ffe1c1', shape: 'pointed' },
  { id: 'cat', name: 'Kedi', background: '#a99aff', fur: '#6757bd', accent: '#eadfff', shape: 'pointed' },
  { id: 'owl', name: 'Baykuş', background: '#c38ee8', fur: '#79509e', accent: '#f0d7ff', shape: 'tufted' },
  { id: 'bear', name: 'Ayı', background: '#c98c68', fur: '#80513c', accent: '#f4d0ad', shape: 'round' },
  { id: 'bunny', name: 'Tavşan', background: '#ff9db7', fur: '#d97493', accent: '#ffe2e9', shape: 'long' },
  { id: 'panda', name: 'Panda', background: '#78c6b5', fur: '#373a45', accent: '#fff5e8', shape: 'round' },
  { id: 'frog', name: 'Kurbağa', background: '#92d76c', fur: '#438b53', accent: '#dcffc2', shape: 'eyes' },
  { id: 'tiger', name: 'Kaplan', background: '#ffad65', fur: '#e27635', accent: '#ffe0a6', shape: 'pointed' },
  { id: 'robot', name: 'Robot', background: '#6ec9e8', fur: '#397f9a', accent: '#d5f8ff', shape: 'antenna' },
  { id: 'whale', name: 'Balina', background: '#77a9f5', fur: '#496cb5', accent: '#dce8ff', shape: 'fin' },
  { id: 'dino', name: 'Dinozor', background: '#75d9a1', fur: '#398c69', accent: '#d4ffe5', shape: 'spikes' },
  { id: 'alien', name: 'Uzaylı', background: '#d28de9', fur: '#8754a7', accent: '#f5dcff', shape: 'antenna' },
] as const

export const AVATAR_OPTIONS = [
  ...LEGACY_AVATAR_OPTIONS,
  { id: 'pink-cat', name: 'Pembe Kedi', background: '#fff2fb', fur: '#1b102c', accent: '#ffb9c9', shape: 'pointed' },
  { id: 'hero-star', name: 'Yıldız Kahraman', background: '#9acbff', fur: '#345bb9', accent: '#ffd769', shape: 'hero' },
  { id: 'hero-lightning', name: 'Şimşek Kahraman', background: '#ffe491', fur: '#d45239', accent: '#ffef80', shape: 'hero' },
  { id: 'hero-moon', name: 'Ay Kahraman', background: '#b7afe9', fur: '#534085', accent: '#d9d4ff', shape: 'hero' },
  { id: 'hero-nature', name: 'Doğa Kahramanı', background: '#b4e5ac', fur: '#31805d', accent: '#d9f88a', shape: 'hero' },
  { id: 'astronaut', name: 'Astronot', background: '#a6c9f5', fur: '#445882', accent: '#eaf7ff', shape: 'custom' },
  { id: 'wizard', name: 'Büyücü', background: '#dbb7ee', fur: '#654297', accent: '#ffe69a', shape: 'custom' },
  { id: 'pirate', name: 'Korsan', background: '#ffd49a', fur: '#594053', accent: '#fff0d6', shape: 'custom' },
  { id: 'ghost', name: 'Hayalet', background: '#a6ddd8', fur: '#526781', accent: '#f5ffff', shape: 'custom' },
  { id: 'bee', name: 'Arı', background: '#fae5a1', fur: '#60483d', accent: '#ffcb54', shape: 'custom' },
  { id: 'mushroom', name: 'Mantar', background: '#c4e3b0', fur: '#db695c', accent: '#fff1db', shape: 'custom' },
  { id: 'octopus', name: 'Ahtapot', background: '#a9dbeb', fur: '#a65d9c', accent: '#f4b9d9', shape: 'custom' },
  { id: 'aurora-fox', name: 'Kutup Tilkisi', background: '#b7d9ff', fur: '#5877c9', accent: '#fff0d9', shape: 'featured' },
  { id: 'moon-cat', name: 'Ay Kedisi', background: '#d8ccff', fur: '#554b82', accent: '#ffe28a', shape: 'featured' },
  { id: 'panda-star', name: 'Yıldız Panda', background: '#a8dcca', fur: '#343641', accent: '#ffd76d', shape: 'featured' },
  { id: 'coral-axolotl', name: 'Mercan Aksolotl', background: '#ffc0d5', fur: '#ed8fac', accent: '#ffdae5', shape: 'featured' },
  { id: 'cloud-dragon', name: 'Bulut Ejderhası', background: '#b4e8d0', fur: '#478d7a', accent: '#f3d982', shape: 'featured' },
  { id: 'neon-robot', name: 'Neon Robot', background: '#a8ddf5', fur: '#47618c', accent: '#ffdf76', shape: 'featured' },
  { id: 'berry-frog', name: 'Çilek Kurbağa', background: '#c3e99b', fur: '#5eaa78', accent: '#ffe9a7', shape: 'featured' },
  { id: 'star-owl', name: 'Yıldız Baykuş', background: '#c7b6e9', fur: '#62517d', accent: '#ffd76d', shape: 'featured' },
  { id: 'cosmic-whale', name: 'Kozmik Balina', background: '#9dc8f6', fur: '#547bb9', accent: '#d8efff', shape: 'featured' },
  { id: 'meadow-bunny', name: 'Çayır Tavşanı', background: '#f3c6a9', fur: '#ba7d67', accent: '#fce4b2', shape: 'featured' },
  { id: 'dj-woman', name: 'DJ Kadın', background: '#101114', fur: '#101114', accent: '#101114', shape: 'photo' },
  { id: 'dj-man', name: 'DJ Erkek', background: '#101114', fur: '#101114', accent: '#101114', shape: 'photo' },
  { id: 'neon-woman', name: 'Neon Kadın', background: '#101114', fur: '#101114', accent: '#101114', shape: 'photo' },
  { id: 'moon-wolf', name: 'Ay Kurdu', background: '#101114', fur: '#101114', accent: '#101114', shape: 'photo' },
  { id: 'snow-leopard', name: 'Kar Leoparı', background: '#101114', fur: '#101114', accent: '#101114', shape: 'photo' },
  { id: 'detective-raccoon', name: 'Dedektif Rakun', background: '#101114', fur: '#101114', accent: '#101114', shape: 'photo' },
  { id: 'space-explorer', name: 'Uzay Kâşifi', background: '#101114', fur: '#101114', accent: '#101114', shape: 'photo' },
  { id: 'night-explorer', name: 'Gece Kâşifi', background: '#101114', fur: '#101114', accent: '#101114', shape: 'photo' },
  { id: 'night-explorer-woman', name: 'Gece Kâşifi (Kadın)', background: '#101114', fur: '#101114', accent: '#101114', shape: 'photo' },
  { id: 'sun-lion', name: 'Güneş Aslanı', background: '#101114', fur: '#101114', accent: '#101114', shape: 'photo' },
  { id: 'ocean-cat', name: 'Okyanus Kedisi', background: '#101114', fur: '#101114', accent: '#101114', shape: 'photo' },
  { id: 'library-raven', name: 'Kütüphane Kuzgunu', background: '#101114', fur: '#101114', accent: '#101114', shape: 'photo' },
  { id: 'city-adventurer', name: 'Şehir Maceracısı', background: '#101114', fur: '#101114', accent: '#101114', shape: 'photo' },
  { id: 'bamboo-panda', name: 'Kızıl Panda', background: '#101114', fur: '#101114', accent: '#101114', shape: 'photo' },
  { id: 'steam-robot', name: 'Buharlı Robot', background: '#101114', fur: '#101114', accent: '#101114', shape: 'photo' },
  { id: 'lantern-fox', name: 'Fener Tilkisi', background: '#101114', fur: '#101114', accent: '#101114', shape: 'photo' },
  { id: 'sugar-beet', name: 'Şeker Pancarı', background: '#101114', fur: '#101114', accent: '#101114', shape: 'photo' },
  { id: 'violet-portrait-man', name: 'Mor Portre (Erkek)', background: '#101114', fur: '#101114', accent: '#101114', shape: 'photo' },
  { id: 'violet-portrait-woman', name: 'Mor Portre (Kadın)', background: '#101114', fur: '#101114', accent: '#101114', shape: 'photo' },
  { id: 'moon-wolf-woman', name: 'Ay Kurdu (Kadın)', background: '#101114', fur: '#101114', accent: '#101114', shape: 'photo' },
  { id: 'moon-wolf-man', name: 'Ay Kurdu (Erkek)', background: '#101114', fur: '#101114', accent: '#101114', shape: 'photo' },
  { id: 'golden-portrait-man', name: 'Altın Portre (Erkek)', background: '#101114', fur: '#101114', accent: '#101114', shape: 'photo' },
  { id: 'flower-portrait-woman', name: 'Çiçekli Portre', background: '#101114', fur: '#101114', accent: '#101114', shape: 'photo' },
  { id: 'redhead-portrait-woman', name: 'Kızıl Portre', background: '#101114', fur: '#101114', accent: '#101114', shape: 'photo' },
  { id: 'amber-portrait-woman', name: 'Kehribar Portre', background: '#101114', fur: '#101114', accent: '#101114', shape: 'photo' },
  { id: 'brunette-portrait-woman', name: 'Esmer Portre', background: '#101114', fur: '#101114', accent: '#101114', shape: 'photo' },
  { id: 'neon-mask', name: 'Neon Maske', background: '#101114', fur: '#101114', accent: '#101114', shape: 'photo' },
  { id: 'crew-smile-boy', name: 'Taçlı Gözlüklü', background: '#101114', fur: '#101114', accent: '#101114', shape: 'photo' },
  { id: 'crew-wink-girl', name: 'Barış İşareti', background: '#101114', fur: '#101114', accent: '#101114', shape: 'photo' },
  { id: 'crew-sunglasses-boy', name: 'Kulaklıklı Sakallı', background: '#101114', fur: '#101114', accent: '#101114', shape: 'photo' },
  { id: 'crew-redhead-girl', name: 'Gözlüklü Kadın', background: '#101114', fur: '#101114', accent: '#101114', shape: 'photo' },
  { id: 'crew-bearded-man', name: 'Bıyıklı', background: '#101114', fur: '#101114', accent: '#101114', shape: 'photo' },
  { id: 'crew-glasses-girl', name: 'Mutlu Kısa Saçlı', background: '#101114', fur: '#101114', accent: '#101114', shape: 'photo' },
  { id: 'crew-curly-boy', name: 'Düşünen Kıvırcık', background: '#101114', fur: '#101114', accent: '#101114', shape: 'photo' },
  { id: 'crew-headphones-girl', name: 'Sarışın Gözlüklü', background: '#101114', fur: '#101114', accent: '#101114', shape: 'photo' },
  { id: 'crew-cap-boy', name: 'Kitap Okuyan', background: '#101114', fur: '#101114', accent: '#101114', shape: 'photo' },
  { id: 'crew-blonde-girl', name: 'Şapkalı Genç', background: '#101114', fur: '#101114', accent: '#101114', shape: 'photo' },
  { id: 'crew-thoughtful-boy', name: 'Kırmızı Kapüşonlu', background: '#101114', fur: '#101114', accent: '#101114', shape: 'photo' },
  { id: 'crew-red-hoodie-girl', name: 'Taçlı Kral', background: '#101114', fur: '#101114', accent: '#101114', shape: 'photo' },
  { id: 'crew-bangs-girl', name: 'Panda Dostu', background: '#101114', fur: '#101114', accent: '#101114', shape: 'photo' },
  { id: 'crew-curly-smile-boy', name: 'Soğuk Kahve', background: '#101114', fur: '#101114', accent: '#101114', shape: 'photo' },
  { id: 'crew-wink-woman', name: 'Futbolcu', background: '#101114', fur: '#101114', accent: '#101114', shape: 'photo' },
  { id: 'crew-golden-boy', name: 'Neon Maskeli', background: '#101114', fur: '#101114', accent: '#101114', shape: 'photo' },
  { id: 'admin-gold', name: 'Altın Muhafız', background: '#101114', fur: '#101114', accent: '#101114', shape: 'photo', adminOnly: true },
  { id: 'admin-crimson', name: 'Kızıl Yönetici', background: '#101114', fur: '#101114', accent: '#101114', shape: 'photo', adminOnly: true },
  { id: 'admin-sovereign', name: 'Asıl Admin', background: '#101114', fur: '#101114', accent: '#101114', shape: 'photo', adminOnly: true, primaryAdminOnly: true },
  { id: 'default-profile', name: 'Sistem varsayılanı', background: '#e5d8f3', fur: '#534052', accent: '#f5c5a7', shape: 'system' },
] as const

export type AvatarId = typeof AVATAR_OPTIONS[number]['id'] | `upload-${string}`
export const DEFAULT_AVATAR_ID: AvatarId = 'default-profile'
export type UploadedAvatar = { id: `upload-${string}`; name: string; imageUrl: string }
type AvatarChoice = { id: string; name: string; shape?: string; groupId: string; price: number; themeId: string | null }

export function groupAvatars(
  currentId: string,
  owned: Record<string, number>,
  removed: Record<string, boolean>,
  customAvatars: UploadedAvatar[],
  isAdmin = false,
  isPrimaryAdmin = false,
  settings: Record<string, AvatarPresentationOptions> = {},
): { owned: AvatarChoice[]; free: AvatarChoice[]; paid: AvatarChoice[] } {
  const administrator = isAdmin || isPrimaryAdmin
  const options: AvatarChoice[] = [
    ...AVATAR_OPTIONS.filter((option) =>
      (administrator
        ? 'adminOnly' in option && (!('primaryAdminOnly' in option) || isPrimaryAdmin)
        : !('adminOnly' in option)) &&
      option.id !== DEFAULT_AVATAR_ID && !removed[option.id]),
    ...(administrator ? [] : customAvatars),
  ].map((option) => ({ ...option, groupId: settings[option.id]?.groupId ?? 'general', price: settings[option.id]?.price ?? 0,
    themeId: settings[option.id]?.themeId ?? null }))
  return {
    owned: options.filter((option) => option.id === currentId || option.id in owned)
      .sort((a, b) => a.id === currentId ? -1 : b.id === currentId ? 1 : (owned[b.id] ?? 0) - (owned[a.id] ?? 0)),
    free: options.filter((option) => option.price === 0 && option.id !== currentId && !(option.id in owned)),
    paid: options.filter((option) => option.price > 0 && option.id !== currentId && !(option.id in owned)),
  }
}

export function avatarGroupTabs(groups: AvatarGroup[], choices: AvatarChoice[]) {
  return groups.filter((group) => !group.hidden).map((group) => ({ ...group, avatars: choices.filter((choice) => choice.groupId === group.id) }))
    .filter((group) => group.avatars.length > 0)
}

export const AvatarSettingsContext = createContext<{
  removed: Record<string, boolean> | null
  customAvatars: UploadedAvatar[]
  error: string | null
  groups: AvatarGroup[]
  options: Record<string, AvatarPresentationOptions>
  refresh: () => Promise<void>
}>({ removed: {}, customAvatars: [], error: null, groups: [{ id: 'general', name: 'Genel' }], options: {},
  refresh: async () => { throw new Error('Avatar ayarları sağlayıcısı bulunamadı.') } })
export const useAvatarSettings = () => useContext(AvatarSettingsContext)

export const isUploadedAvatarId = (avatarId: string | null | undefined): avatarId is `upload-${string}` =>
  typeof avatarId === 'string' && /^upload-[a-f0-9]{32}$/i.test(avatarId)

export const isPhotoAvatarId = (avatarId: string | null | undefined) =>
  AVATAR_OPTIONS.some((option) => option.id === avatarId && option.shape === 'photo')

export function avatarIdForDisplay(avatarId: string | null | undefined, name: string): AvatarId {
  if (AVATAR_OPTIONS.some((option) => option.id === avatarId))
    return avatarId as AvatarId
  if (isUploadedAvatarId(avatarId))
    return avatarId as AvatarId
  let hash = 0
  for (const character of name) hash = (hash * 31 + character.charCodeAt(0)) | 0
  return LEGACY_AVATAR_OPTIONS[(hash >>> 0) % LEGACY_AVATAR_OPTIONS.length].id
}
