import type { QueueItem } from './types'

export function minimizedPlaybackNavigation(
  queue: QueueItem[],
  currentPosition: number,
  listenerOnly: boolean,
  canManageRoom: boolean,
  accountId: string | null | undefined,
  addedByAccountId: string | null | undefined,
) {
  const previousTrackId = !listenerOnly && canManageRoom
    ? queue.filter((item) => item.position < currentPosition)
      .sort((a, b) => b.position - a.position)[0]?.id ?? null
    : null
  const canAdvance = !listenerOnly || accountId != null && addedByAccountId === accountId
  const hasNextTrack = canAdvance && queue.some((item) =>
    item.position > currentPosition && (!listenerOnly || !item.played))
  return { previousTrackId, hasNextTrack }
}
