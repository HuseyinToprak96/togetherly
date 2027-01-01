import { API_BASE, AUTH_TOKEN_KEY, getDeviceId } from './api'

type Screen = 'lobby' | 'room' | 'admin'
const allowedActions = [
  'screen', 'button', 'link', 'select', 'checkbox', 'input', 'room-entry', 'seat', 'settings', 'game', 'notifications', 'error',
  'open-games', 'close', 'join', 'create-room', 'send', 'leave', 'save', 'retry', 'search', 'delete', 'cancel', 'accept',
  'game-okey101', 'game-taboo', 'game-backgammon', 'game-memory-match', 'game-element-parkour', 'game-truth-or-dare',
  'section-overview', 'section-members', 'section-gold', 'section-recovery', 'section-ban', 'section-bans',
  'section-reports', 'section-new-report', 'section-moderators', 'section-themes', 'section-room-themes',
  'section-games', 'section-social', 'section-buttons', 'section-avatars', 'section-public-rooms', 'section-administrators', 'section-activity',
  'section-service-requests', 'section-daily-games', 'section-daily-tasks', 'section-bot-settings',
  'nav-tasks', 'nav-games', 'nav-rooms', 'nav-messages', 'nav-profile', 'nav-public-rooms', 'nav-private-rooms', 'nav-vs',
  'profile-gold-history', 'profile-wallet', 'profile-friends', 'profile-rooms', 'profile-calls',
  'daily-game-zip', 'daily-game-sudoku', 'daily-game-back', 'daily-game-replay', 'daily-game-hint',
  'daily-game-undo', 'message-open-conversation', 'message-open-group', 'message-create-group', 'message-send',
  'profile-avatar', 'profile-edit-name', 'profile-save-name', 'profile-edit-about', 'profile-save-about',
  'mic-on', 'mic-off', 'camera-on', 'camera-off', 'camera-switch', 'listener', 'room-settings-open', 'invite-open',
  'room-minimize', 'player-mode', 'singer-select', 'music-volume',
] as const
type Action = typeof allowedActions[number]
const knownActions = new Set<string>(allowedActions)
const labels = new Map<string, Action>([
  ['Oyunlar', 'open-games'], ['Kapat', 'close'], ['Katıl', 'join'], ['Oda oluştur', 'create-room'],
  ['Gönder', 'send'], ['Odadan ayrıl', 'leave'], ['Kaydet', 'save'], ['Tekrar dene', 'retry'],
  ['Ara', 'search'], ['Sil', 'delete'], ['İptal', 'cancel'], ['Kabul et', 'accept'],
])

export function recordUiActivity(screen: Screen, action: Action, roomId: string | null = null) {
  const token = localStorage.getItem(AUTH_TOKEN_KEY)
  if (!token) return
  void fetch(`${API_BASE}/api/activity/ui`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, 'X-Device-Id': getDeviceId() },
    body: JSON.stringify({ screen, action, roomId: screen === 'room' ? roomId : null }),
    keepalive: true,
  }).then((response) => {
    if (!response.ok) console.error('Ekran hareketi günlüğe kaydedilemedi:', response.status)
  }).catch((error: unknown) => console.error('Ekran hareketi günlüğe kaydedilemedi:', error))
}

export function activityAction(target: Element): Action | null {
  const control = target.closest('button, a, select, input, textarea')
  if (!control) return null
  const annotated = control.getAttribute('data-audit-action')
  if (annotated && knownActions.has(annotated)) return annotated as Action
  if (control.matches('select')) return 'select'
  if (control.matches('input[type="checkbox"]')) return 'checkbox'
  if (control.matches('input:not([type="password"]), textarea')) return 'input'
  if (control.matches('input')) return null
  const label = control.getAttribute('aria-label') ?? control.textContent?.trim() ?? ''
  const named = labels.get(label)
  if (named) return named
  if (control.matches('.public-room-entry, .private-room-entry')) return 'room-entry'
  if (control.matches('.cinema-seat, .voice-seat, .room-seat')) return 'seat'
  if (control.closest('.room-settings')) return 'settings'
  if (control.closest('.game-panel, .okey101-game')) return 'game'
  if (control.closest('.notification-panel')) return 'notifications'
  return control.tagName === 'A' ? 'link' : 'button'
}
