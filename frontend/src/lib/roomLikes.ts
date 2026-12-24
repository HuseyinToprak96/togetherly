export type MemberLikeState = { connectionId: string; likeCount: number; isLiked: boolean; revision: number }
export type LikeState = {
  memberLikeCounts: Record<string, number>
  likedMemberConnectionIds: string[]
  memberLikeRevisions: Record<string, number>
}

type ProfileLikes = { count: number | null; error: boolean; revision: number }
const profileLikes = new Map<string, ProfileLikes>()
const profileListeners = new Set<() => void>()
const profileKey = (accountId: string, token: string) => `${token}:${accountId.toLowerCase()}`
const notifyProfileListeners = () => profileListeners.forEach((listener) => listener())

export function getCachedProfileLikes(accountId: string, token: string): ProfileLikes | null {
  return profileLikes.get(profileKey(accountId, token)) ?? null
}

export function subscribeProfileLikes(listener: () => void): () => void {
  profileListeners.add(listener)
  return () => { profileListeners.delete(listener) }
}

export async function loadProfileLikes(accountId: string, token: string, load: () => Promise<{ count: number }>, retry = false): Promise<void> {
  const key = profileKey(accountId, token)
  if (profileLikes.has(key) && !retry) return
  const previous = profileLikes.get(key)
  const pending: ProfileLikes = { count: previous?.count ?? null, error: false, revision: previous?.revision ?? -1 }
  profileLikes.set(key, pending)
  notifyProfileListeners()
  try {
    const { count } = await load()
    if (profileLikes.get(key) === pending) profileLikes.set(key, { count, error: false, revision: pending.revision })
  } catch {
    if (profileLikes.get(key) === pending) profileLikes.set(key, { ...pending, error: true })
  }
  notifyProfileListeners()
}

export function refreshProfileLikesForSession(token: string, load: () => Promise<{ count: number }>): void {
  const prefix = `${token}:`
  for (const key of profileLikes.keys())
    if (key.startsWith(prefix)) void loadProfileLikes(key.slice(prefix.length), token, load, true)
}

export function updateProfileLikes(accountId: string, token: string, count: number, revision: number): void {
  const key = profileKey(accountId, token)
  const current = profileLikes.get(key)
  if (!current || revision < current.revision) return
  profileLikes.set(key, { count, error: false, revision })
  notifyProfileListeners()
}

export type WatchedLikes = { likeCount: number; isLiked: boolean; revision: number }
type WatchedEntry = { state: WatchedLikes | null; pending?: Promise<WatchedLikes> }
type WatchTransport = { token: string; load: (accountId: string) => Promise<WatchedLikes> }
const watchedLikes = new Map<string, WatchedEntry>()
let watchTransport: WatchTransport | null = null

export function hasMemberLikesTransport(token: string): boolean {
  return watchTransport?.token === token
}

export function setMemberLikesTransport(transport: WatchTransport | null): void {
  if (watchTransport === transport) return
  watchTransport = transport
  watchedLikes.clear()
  if (transport && typeof window !== 'undefined') window.dispatchEvent(new Event('togetherly:member-likes-ready'))
}

export async function getWatchedMemberLikes(accountId: string, token: string): Promise<WatchedLikes | null> {
  const transport = watchTransport
  if (!transport || transport.token !== token) return null
  const key = profileKey(accountId, token)
  let entry = watchedLikes.get(key)
  if (entry?.state && !entry.pending) return entry.state
  if (entry?.pending) return entry.pending
  entry = { state: null }
  watchedLikes.set(key, entry)
  const current = entry
  current.pending = transport.load(accountId).then((result) => {
    if (watchTransport !== transport || watchedLikes.get(key) !== current)
      throw new Error('Beğeni bağlantısı yenilendi; tekrar dene.')
    const event = current.state
    current.state = event && event.revision > result.revision
      ? { ...event, isLiked: event.isLiked || result.isLiked }
      : { ...result, isLiked: Boolean(event?.isLiked || result.isLiked) }
    current.pending = undefined
    return current.state
  }).catch((error: unknown) => {
    if (watchedLikes.get(key) === current) watchedLikes.delete(key)
    throw error
  })
  return current.pending
}

export function updateWatchedMemberLikes(accountId: string, token: string, count: number, revision: number, likedByYou = false): void {
  const entry = watchedLikes.get(profileKey(accountId, token))
  if (!entry) return
  if (entry.state && revision < entry.state.revision) {
    if (!likedByYou || entry.state.isLiked) return
    entry.state = { ...entry.state, isLiked: true }
  } else {
    entry.state = { likeCount: count, revision, isLiked: likedByYou || entry.state?.isLiked === true }
  }
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('togetherly:member-likes-changed', {
    detail: { accountId, ...entry.state },
  }))
}

export async function sendLikeOnce<T>(pending: Set<string>, key: string, send: () => Promise<T>): Promise<T | undefined> {
  if (pending.has(key)) return undefined
  pending.add(key)
  try {
    return await send()
  } finally {
    pending.delete(key)
  }
}

export function applyMemberLikeState<T extends LikeState>(room: T, state: MemberLikeState): T {
  if ((room.memberLikeRevisions[state.connectionId] ?? -1) > state.revision) return room
  const liked = room.likedMemberConnectionIds.filter((id) => id !== state.connectionId)
  if (state.isLiked) liked.push(state.connectionId)
  return {
    ...room,
    memberLikeCounts: { ...room.memberLikeCounts, [state.connectionId]: state.likeCount },
    likedMemberConnectionIds: liked,
    memberLikeRevisions: { ...room.memberLikeRevisions, [state.connectionId]: state.revision },
  }
}
