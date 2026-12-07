export const AVATAR_OPTIONS = [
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

export type AvatarId = typeof AVATAR_OPTIONS[number]['id']
export const DEFAULT_AVATAR_ID: AvatarId = 'fox'

export function avatarIdForDisplay(avatarId: string | null | undefined, name: string): AvatarId {
  if (AVATAR_OPTIONS.some((option) => option.id === avatarId))
    return avatarId as AvatarId
  let hash = 0
  for (const character of name) hash = (hash * 31 + character.charCodeAt(0)) | 0
  return AVATAR_OPTIONS[(hash >>> 0) % AVATAR_OPTIONS.length].id
}

export function Avatar({ avatarId, name, className = '' }: { avatarId?: string | null; name: string; className?: string }) {
  const option = AVATAR_OPTIONS.find((candidate) => candidate.id === avatarIdForDisplay(avatarId, name)) ?? AVATAR_OPTIONS[0]
  const pointed = option.shape === 'pointed'

  return (
    <span className={`avatar-art ${className}`} aria-hidden="true">
      <svg viewBox="0 0 64 64" focusable="false">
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
      </svg>
    </span>
  )
}
