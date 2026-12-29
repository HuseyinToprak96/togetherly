import type { ModerationAccess } from './api'

export const ADMIN_SECTIONS = [
  ['overview', 'Analizler'], ['members', 'Üyeler'], ['gold', 'Altın tanımla'],
  ['recovery', 'Hesap kurtarma'], ['ban', 'Ban uygula'], ['bans', 'Aktif banlar'],
  ['reports', 'Raporlar'], ['new-report', 'Rapor oluştur'], ['moderators', 'Ban yetkileri'],
  ['themes', 'Mevsim temaları'], ['room-themes', 'Oda temaları'], ['games', 'Oyunlar'], ['daily-games', 'Günlük oyunlar'], ['daily-tasks', 'Günlük görevler'],
  ['social', 'Sosyal özellikler'], ['buttons', 'Buton ayarları'], ['avatars', 'Avatarlar'], ['public-rooms', 'Public odalar'],
  ['bot-settings', 'Bot ayarları'],
  ['administrators', 'Admin yönetimi'], ['activity', 'İşlem günlükleri'], ['service-requests', 'Servis istekleri'],
] as const

export type AdminSection = typeof ADMIN_SECTIONS[number][0]

export const ADMIN_NAVIGATION_GROUPS: { id: string; label: string; sections: readonly AdminSection[] }[] = [
  { id: 'overview', label: 'Genel', sections: ['overview'] },
  { id: 'accounts', label: 'Üyeler ve hesaplar', sections: ['members', 'gold', 'recovery'] },
  { id: 'moderation', label: 'Moderasyon', sections: ['ban', 'bans', 'reports', 'new-report', 'moderators'] },
  { id: 'appearance', label: 'Görünüm', sections: ['themes', 'room-themes', 'avatars'] },
  { id: 'features', label: 'Özellikler ve odalar', sections: ['games', 'daily-games', 'daily-tasks', 'social', 'buttons', 'public-rooms', 'bot-settings'] },
  { id: 'administration', label: 'Yönetim', sections: ['administrators', 'activity', 'service-requests'] },
]

export function canAccessAdminSection(access: ModerationAccess | null, section: AdminSection): boolean {
  if (!access) return false
  if (access.isPrimaryAdmin) return true
  if (section === 'administrators' || section === 'activity' || section === 'service-requests') return false
  return access.isAdmin
    ? access.menus.includes(section === 'bot-settings' ? 'public-rooms' : section === 'daily-games' || section === 'daily-tasks' ? 'social' : section)
    : section === 'ban' && access.canBan
}

export function canAccessGameRooms(access: ModerationAccess | null): boolean {
  return Boolean(access && (access.canViewGameRooms ||
    access.isPrimaryAdmin || access.isAdmin && access.menus.includes('game-rooms')))
}
