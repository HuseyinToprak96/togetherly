export function unreadNotificationIds(items: readonly { id: string }[], seenIds: ReadonlySet<string>): string[] {
  return items.filter((item) => !seenIds.has(item.id)).map((item) => item.id)
}
