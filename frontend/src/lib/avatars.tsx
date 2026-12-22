import { createContext, useContext, useId } from 'react'
import { FeaturedAvatar } from './featuredAvatars'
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

function PinkCatAvatar() {
  const gradientId = useId()

  return (
    <svg viewBox="0 0 100 100" focusable="false">
      <defs>
        <linearGradient id={gradientId} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0%" stopColor="#ffc8d2" />
          <stop offset="100%" stopColor="#f875a0" />
        </linearGradient>
      </defs>
      <circle cx="50" cy="50" r="50" fill="#fff2fb" />
      <path d="M37 67c-7 4-9 12-8 19 1 4 5 5 10 3l11 1 11-1c5 2 9 1 10-3 1-7-1-15-8-19z" fill="#1b102c" />
      <ellipse cx="50" cy="78" rx="14" ry="12" fill={`url(#${gradientId})`} />
      <ellipse cx="37" cy="88" rx="7" ry="4" fill="#1b102c" />
      <ellipse cx="63" cy="88" rx="7" ry="4" fill="#1b102c" />
      <path d="M25 51 14 48m11 8-11 3m61-8 11-3m-11 8 11 3" fill="none" stroke="#1b102c" strokeLinecap="round" strokeWidth="3" />
      <path d="M22 39 21 18c0-3 2-4 5-3l14 5c6-2 14-2 20 0l14-5c3-1 5 0 5 3l-1 21c3 6 4 13 3 19-2 13-13 20-31 20S21 71 19 58c-1-6 0-13 3-19z" fill="#1b102c" />
      <path d="M25 49c2-13 10-24 25-24s23 11 25 24c3 14-5 24-25 24S22 63 25 49z" fill={`url(#${gradientId})`} />
      <ellipse cx="37" cy="46" rx="7.5" ry="10" fill="#fff4fa" />
      <ellipse cx="63" cy="46" rx="7.5" ry="10" fill="#fff4fa" />
      <ellipse cx="37" cy="45" rx="6.1" ry="8.5" fill="#36204f" />
      <ellipse cx="63" cy="45" rx="6.1" ry="8.5" fill="#36204f" />
      <ellipse cx="38" cy="41" rx="2.8" ry="2" fill="#fff" />
      <ellipse cx="64" cy="41" rx="2.8" ry="2" fill="#fff" />
      <ellipse cx="50" cy="53" rx="2.2" ry="1.7" fill="#1b102c" />
      <path d="M46 57q4 3 8-1" fill="none" stroke="#1b102c" strokeLinecap="round" strokeWidth="1.5" />
      <ellipse cx="30" cy="57" rx="4" ry="2.5" fill="#fa849b" opacity=".65" />
      <ellipse cx="70" cy="57" rx="4" ry="2.5" fill="#fa849b" opacity=".65" />
    </svg>
  )
}

function DefaultAvatar() {
  return (
    <svg viewBox="0 0 64 64" focusable="false">
      <circle cx="32" cy="32" r="31" fill="#e5d8f3" />
      <path d="M10 55c3-10 11-14 22-14v20a30 30 0 0 1-22-6z" fill="#b46d9c" />
      <path d="M54 55c-3-10-11-14-22-14v20a30 30 0 0 0 22-6z" fill="#6688bb" />
      <path d="M14 37c0-17 5-26 18-26v38H14z" fill="#534052" />
      <path d="M32 11c13 0 18 9 18 22v8H32z" fill="#534052" />
      <ellipse cx="32" cy="32" rx="14" ry="17" fill="#f5c5a7" />
      <path d="M18 29c1-13 6-18 14-18v9c-3 5-8 8-14 9z" fill="#534052" />
      <path d="M32 11c9 0 14 6 14 16-6-2-10-5-14-9z" fill="#534052" />
      <circle cx="26" cy="32" r="1.7" fill="#352a35" /><circle cx="38" cy="32" r="1.7" fill="#352a35" />
      <path d="M28 39q4 3 8 0" fill="none" stroke="#925e65" strokeLinecap="round" strokeWidth="1.7" />
    </svg>
  )
}

function HeroAvatar({ option }: { option: Extract<typeof AVATAR_OPTIONS[number], { shape: 'hero' }> }) {
  return (
    <svg viewBox="0 0 100 100" focusable="false">
      <circle cx="50" cy="50" r="50" fill={option.background} />
      <path d="M32 63c-12 5-15 17-17 25 7 3 14 2 20-1h30c6 3 13 4 20 1-2-8-5-20-17-25z" fill={option.fur} />
      <path d="M28 90c1-15 9-23 22-23s21 8 22 23c-6 4-14 6-22 6s-16-2-22-6z" fill={option.fur} />
      <path d="M38 68 50 75l12-7" fill="none" stroke={option.accent} strokeLinejoin="round" strokeWidth="4" />
      <ellipse cx="50" cy="40" rx="22" ry="25" fill="#36283f" />
      <ellipse cx="50" cy="43" rx="19" ry="22" fill="#f3bd9d" />
      <path d="M31 38c0-16 7-23 19-23s19 7 19 23c-5-5-8-9-10-14-6 6-15 10-28 11z" fill="#36283f" />
      <path d="M31 39c7-4 13-4 19 0 6-4 12-4 19 0l-2 10c-6 4-11 3-17-1-6 4-11 5-17 1z" fill={option.fur} />
      <path d="M37 43h6m14 0h6" fill="none" stroke="#fff" strokeLinecap="round" strokeWidth="3" />
      <path d="M46 57q4 3 8 0" fill="none" stroke="#764753" strokeLinecap="round" strokeWidth="2" />
      {option.id === 'hero-star' ? (
        <path d="m50 77 2.2 4.5 5 .7-3.6 3.5.8 5-4.4-2.4-4.4 2.4.8-5-3.6-3.5 5-.7z" fill={option.accent} />
      ) : option.id === 'hero-lightning' ? (
        <path d="m51 76-6 9h4l-1 6 8-10h-4l2-5z" fill={option.accent} />
      ) : option.id === 'hero-moon' ? (
        <path d="M53 77a7 7 0 1 0 3 12 6 6 0 0 1-3-12z" fill={option.accent} />
      ) : (
        <path d="M44 89c0-8 5-12 12-12 0 7-4 12-12 12zm2-1 7-7" fill={option.accent} stroke={option.fur} strokeWidth="1" />
      )}
    </svg>
  )
}

function CustomAvatar({ option }: { option: Extract<typeof AVATAR_OPTIONS[number], { shape: 'custom' }> }) {
  return (
    <svg viewBox="0 0 64 64" focusable="false">
      <circle cx="32" cy="32" r="31" fill={option.background} />
      {option.id === 'astronaut' ? (
        <>
          <path d="M15 54c2-9 8-13 17-13s15 4 17 13a30 30 0 0 1-34 0z" fill={option.accent} />
          <rect x="13" y="24" width="38" height="22" rx="8" fill={option.fur} />
          <circle cx="32" cy="29" r="21" fill={option.accent} />
          <ellipse cx="32" cy="30" rx="16" ry="15" fill={option.fur} />
          <ellipse cx="32" cy="33" rx="12" ry="11" fill="#f3bd9d" />
          <path d="M21 22q4-6 10-6" fill="none" stroke="#fff" strokeLinecap="round" strokeWidth="2" />
          <circle cx="28" cy="32" r="1.5" fill="#36283f" /><circle cx="36" cy="32" r="1.5" fill="#36283f" />
          <path d="M29 37q3 2 6 0" fill="none" stroke="#764753" strokeLinecap="round" strokeWidth="1.5" />
          <rect x="27" y="47" width="10" height="5" rx="2" fill={option.fur} />
          <circle cx="30" cy="49.5" r="1" fill="#ffb38e" /><circle cx="34" cy="49.5" r="1" fill="#a6ddd8" />
        </>
      ) : option.id === 'wizard' ? (
        <>
          <path d="M12 54c3-10 10-14 20-14s17 4 20 14a30 30 0 0 1-40 0z" fill={option.fur} />
          <circle cx="32" cy="35" r="17" fill="#f3bd9d" />
          <path d="M18 37q3 18 14 19 11-1 14-19-4 5-9 4l-5 5-5-5q-5 1-9-4z" fill="#f7efff" />
          <circle cx="26" cy="34" r="1.8" fill="#36283f" /><circle cx="38" cy="34" r="1.8" fill="#36283f" />
          <path d="M28 42q4 2 8 0" fill="none" stroke="#764753" strokeLinecap="round" strokeWidth="1.5" />
          <path d="M16 28 30 5l7 6 10 17z" fill={option.fur} />
          <path d="M12 29q20-6 40 0-2 5-20 5t-20-5z" fill={option.fur} />
          <path d="m31 15 1.4 3 3.3.4-2.4 2.3.6 3.3-2.9-1.6-2.9 1.6.6-3.3-2.4-2.3 3.3-.4z" fill={option.accent} />
        </>
      ) : option.id === 'pirate' ? (
        <>
          <path d="M13 54c2-10 9-14 19-14s17 4 19 14a30 30 0 0 1-38 0z" fill={option.fur} />
          <circle cx="32" cy="36" r="17" fill="#eeb390" />
          <path d="M15 30q17-13 34 0l-2-12q-15 5-30 0z" fill={option.fur} />
          <path d="M24 24q8-3 16 0" fill="none" stroke={option.accent} strokeLinecap="round" strokeWidth="2" />
          <path d="m17 34 13 3" fill="none" stroke={option.fur} strokeWidth="2" />
          <ellipse cx="27" cy="37" rx="5" ry="4" fill={option.fur} />
          <circle cx="38" cy="36" r="1.8" fill="#36283f" />
          <path d="M29 44q4 3 8 0" fill="none" stroke="#764753" strokeLinecap="round" strokeWidth="1.5" />
          <path d="m42 45 4 7-5-2-2 4-2-7" fill="#e76c65" />
        </>
      ) : option.id === 'ghost' ? (
        <>
          <path d="M17 49V28c0-10 6-17 15-17s15 7 15 17v21l-5-3-5 4-5-4-5 4-5-4z" fill={option.accent} />
          <ellipse cx="26" cy="30" rx="2.3" ry="3" fill={option.fur} />
          <ellipse cx="38" cy="30" rx="2.3" ry="3" fill={option.fur} />
          <path d="M29 37q3 3 6 0" fill="none" stroke={option.fur} strokeLinecap="round" strokeWidth="2" />
          <ellipse cx="22" cy="36" rx="2.4" ry="1.5" fill="#ffb9c9" /><ellipse cx="42" cy="36" rx="2.4" ry="1.5" fill="#ffb9c9" />
          <path d="m13 19 1-3 1 3 3 1-3 1-1 3-1-3-3-1zm37 11 1-3 1 3 3 1-3 1-1 3-1-3-3-1z" fill="#fff" />
        </>
      ) : option.id === 'bee' ? (
        <>
          <ellipse cx="17" cy="27" rx="8" ry="10" transform="rotate(-30 17 27)" fill="#f3ffff" />
          <ellipse cx="47" cy="27" rx="8" ry="10" transform="rotate(30 47 27)" fill="#f3ffff" />
          <path d="M25 19 21 12m18 7 4-7" fill="none" stroke={option.fur} strokeLinecap="round" strokeWidth="2.5" />
          <circle cx="20" cy="11" r="2.5" fill={option.fur} /><circle cx="44" cy="11" r="2.5" fill={option.fur} />
          <ellipse cx="32" cy="36" rx="17" ry="18" fill={option.accent} />
          <path d="M16 40q16 5 32 0l-2 6q-14 5-28 0zM20 50q12 4 24 0-5 5-12 5t-12-5z" fill={option.fur} />
          <circle cx="26" cy="32" r="2" fill={option.fur} /><circle cx="38" cy="32" r="2" fill={option.fur} />
          <path d="M29 37q3 3 6 0" fill="none" stroke={option.fur} strokeLinecap="round" strokeWidth="1.8" />
          <ellipse cx="22" cy="37" rx="2.5" ry="1.5" fill="#f29e91" /><ellipse cx="42" cy="37" rx="2.5" ry="1.5" fill="#f29e91" />
        </>
      ) : option.id === 'mushroom' ? (
        <>
          <path d="M22 30h20l3 19q-13 9-26 0z" fill={option.accent} />
          <path d="M11 30c1-12 10-20 21-20s20 8 21 20c-11 5-31 5-42 0z" fill={option.fur} />
          <ellipse cx="31" cy="17" rx="5" ry="3" fill={option.accent} />
          <ellipse cx="19" cy="25" rx="3" ry="2.5" fill={option.accent} /><ellipse cx="44" cy="24" rx="3.5" ry="2.5" fill={option.accent} />
          <circle cx="27" cy="39" r="1.8" fill="#60483d" /><circle cx="37" cy="39" r="1.8" fill="#60483d" />
          <path d="M29 44q3 2 6 0" fill="none" stroke="#925a58" strokeLinecap="round" strokeWidth="1.7" />
          <ellipse cx="23" cy="43" rx="2.4" ry="1.5" fill="#f5b5ad" /><ellipse cx="41" cy="43" rx="2.4" ry="1.5" fill="#f5b5ad" />
        </>
      ) : (
        <>
          <path d="M18 40q-6 2-6 7t6 4q2 5 7 2 3 4 7 0 4 4 7 0 5 3 7-2 6 1 6-4t-6-7z" fill={option.fur} />
          <ellipse cx="32" cy="31" rx="16" ry="18" fill={option.fur} />
          <ellipse cx="26" cy="32" rx="2" ry="2.5" fill="#fff" /><ellipse cx="38" cy="32" rx="2" ry="2.5" fill="#fff" />
          <circle cx="26" cy="32" r="1" fill="#49324e" /><circle cx="38" cy="32" r="1" fill="#49324e" />
          <path d="M29 38q3 3 6 0" fill="none" stroke="#fff" strokeLinecap="round" strokeWidth="1.8" />
          <ellipse cx="21" cy="37" rx="2.5" ry="1.5" fill={option.accent} /><ellipse cx="43" cy="37" rx="2.5" ry="1.5" fill={option.accent} />
          <circle cx="24" cy="20" r="2" fill={option.accent} opacity=".7" /><circle cx="29" cy="16" r="1.4" fill={option.accent} opacity=".7" />
        </>
      )}
    </svg>
  )
}

export function Avatar({ avatarId, name, className = '', showRemoved = false, fillFrame = false }: { avatarId?: string | null; name: string; className?: string; showRemoved?: boolean; fillFrame?: boolean }) {
  const { removed, customAvatars } = useAvatarSettings()
  const resolvedId = avatarIdForDisplay(avatarId, name)
  const customAvatar = customAvatars.find((candidate) => candidate.id === resolvedId)
  const isRemoved = !showRemoved && removed?.[resolvedId]
  const displayId = !showRemoved && (isRemoved || (isUploadedAvatarId(resolvedId) && !customAvatar)) ? DEFAULT_AVATAR_ID : resolvedId
  const option = AVATAR_OPTIONS.find((candidate) => candidate.id === displayId) ?? AVATAR_OPTIONS[0]
  const pointed = option.shape === 'pointed'
  const frameStyle = fillFrame ? { backgroundColor: option.background } : undefined

  if (removed === null && !showRemoved)
    return <span className={`avatar-art ${className}`} aria-hidden="true" />

  if (customAvatar && !isRemoved)
    return <span className={`avatar-art ${className}`} style={frameStyle} aria-hidden="true"><img className="avatar-custom-image" src={customAvatar.imageUrl} alt="" /></span>

  if (option.shape === 'photo')
    return <span className={`avatar-art avatar-photo ${className}`} style={frameStyle} aria-hidden="true"><img className="avatar-custom-image" src={`/avatars/${option.id}.png`} alt="" /></span>

  return (
    <span className={`avatar-art ${className}`} style={frameStyle} aria-hidden="true">
      {option.id === DEFAULT_AVATAR_ID ? <DefaultAvatar /> : option.id === 'pink-cat' ? <PinkCatAvatar /> : option.shape === 'hero' ? <HeroAvatar option={option} /> : option.shape === 'custom' ? <CustomAvatar option={option} /> : option.shape === 'featured' ? <FeaturedAvatar option={option} /> : <svg viewBox="0 0 64 64" focusable="false">
        <circle cx="32" cy="32" r="31" fill={option.background} />
        {option.shape === 'long' ? (
          <g fill={option.fur}>
            <ellipse cx="23" cy="14" rx="7" ry="15" transform="rotate(-12 23 14)" />
            <ellipse cx="41" cy="14" rx="7" ry="15" transform="rotate(12 41 14)" />
          </g>
        ) : option.shape === 'round' ? (
          <g fill={option.fur}>
            <circle cx="17" cy="25" r="10" />
            <circle cx="47" cy="25" r="10" />
          </g>
        ) : option.shape === 'eyes' ? (
          <g fill={option.fur}>
            <circle cx="20" cy="20" r="10" />
            <circle cx="44" cy="20" r="10" />
          </g>
        ) : option.shape === 'antenna' ? (
          <g fill="none" stroke={option.fur} strokeLinecap="round" strokeWidth="4">
            <path d="M25 14 20 7M39 14l5-7" />
            <circle cx="19" cy="7" r="3" fill={option.accent} stroke="none" />
            <circle cx="45" cy="7" r="3" fill={option.accent} stroke="none" />
          </g>
        ) : option.shape === 'fin' ? (
          <path d="M14 30 9 18l15 8M50 30l5-12-15 8" fill={option.fur} />
        ) : option.shape === 'spikes' ? (
          <path d="m17 26 5-12 8 11 7-14 7 15 7-7 1 17H16z" fill={option.fur} />
        ) : option.shape === 'tufted' ? (
          <path d="m17 26-5-14 14 9 6-14 7 14 14-9-5 16" fill={option.fur} />
        ) : (
          <g fill={option.fur}>
            <path d="M13 31 16 9l17 14M51 31 48 9 31 23" />
            {pointed && <path d="m17 15 10 11-11-3M47 15 37 26l11-3" fill={option.accent} />}
          </g>
        )}
        <ellipse cx="32" cy="37" rx="21" ry="20" fill={option.fur} />
        {option.id === 'panda' && (
          <g fill="#292b33">
            <ellipse cx="23" cy="34" rx="6" ry="8" transform="rotate(28 23 34)" />
            <ellipse cx="41" cy="34" rx="6" ry="8" transform="rotate(-28 41 34)" />
          </g>
        )}
        <ellipse cx="32" cy="43" rx="13" ry="10" fill={option.accent} />
        <circle cx="24" cy="35" r="2.4" fill="#25252b" />
        <circle cx="40" cy="35" r="2.4" fill="#25252b" />
        <path d="M29 43q3 3 6 0" fill="none" stroke="#5b3d42" strokeLinecap="round" strokeWidth="2" />
        <circle cx="19" cy="42" r="2.5" fill="#ff9a9d" opacity=".8" />
        <circle cx="45" cy="42" r="2.5" fill="#ff9a9d" opacity=".8" />
      </svg>}
    </span>
  )
}
