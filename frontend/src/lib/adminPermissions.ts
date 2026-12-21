import type { ModerationAccess } from './api'

export const ADMIN_SECTIONS = [
  ['overview', 'Analizler'], ['members', 'Üyeler'], ['gold', 'Altın tanımla'],
  ['recovery', 'Hesap kurtarma'], ['ban', 'Ban uygula'], ['bans', 'Aktif banlar'],
  ['reports', 'Raporlar'], ['new-report', 'Rapor oluştur'], ['moderators', 'Ban yetkileri'],
  ['themes', 'Mevsim temaları'], ['room-themes', 'Oda temaları'], ['games', 'Oyunlar'],
  ['social', 'Sosyal özellikler'], ['buttons', 'Buton ayarları'], ['avatars', 'Avatarlar'], ['public-rooms', 'Public odalar'],
  ['bot-settings', 'Bot ayarları'],
  ['administrators', 'Admin yönetimi'], ['activity', 'İşlem günlükleri'],
] as const

export type AdminSection = typeof ADMIN_SECTIONS[number][0]

export function canAccessAdminSection(access: ModerationAccess | null, section: AdminSection): boolean {
  if (!access) return false
  if (access.isPrimaryAdmin) return true
  if (section === 'administrators' || section === 'activity') return false
  return access.isAdmin
    ? access.menus.includes(section === 'bot-settings' ? 'public-rooms' : section)
    : section === 'ban' && access.canBan
}
