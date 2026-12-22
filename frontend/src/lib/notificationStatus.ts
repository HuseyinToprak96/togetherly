export function unreadNotificationIds(items: readonly { id: string }[], seenIds: ReadonlySet<string>): string[] {
  return items.filter((item) => !seenIds.has(item.id)).map((item) => item.id)
}

export function unreadFlagNotificationIds(flags: readonly { id: string }[], seenIds: ReadonlySet<string>): string[] {
  return unreadNotificationIds(flags.map((flag) => ({ id: `flag:${flag.id}` })), seenIds)
}

export function notificationTime(value: string | number): number {
  const timestamp = typeof value === 'string' ? Date.parse(value) : value
  if (!Number.isFinite(timestamp)) throw new Error('Bildirim tarihi geçersiz.')
  return timestamp
}

export function latestNotifications<T extends { id: string; createdAt: number }>(items: readonly T[]): T[] {
  return [...items].sort((a, b) => b.createdAt - a.createdAt || a.id.localeCompare(b.id)).slice(0, 20)
}
