import type { MessageAccess } from './api'

export function messageAccessStatus(access: MessageAccess, now: number): {
  active: boolean
  remaining: string | null
} | null {
  if (access.price === 0) return null
  if (!access.active || (access.expiresAt !== null && access.expiresAt <= now))
    return { active: false, remaining: null }
  if (access.expiresAt === null) return { active: true, remaining: 'Sınırsız' }

  const seconds = Math.floor((access.expiresAt - now) / 1000)
  if (seconds < 60) return { active: true, remaining: `${seconds} sn` }
  const hours = Math.floor(seconds / 3600)
  const minutes = Math.floor((seconds % 3600) / 60)
  return { active: true, remaining: hours > 0 ? `${hours} saat ${minutes} dk` : `${minutes} dk` }
}
