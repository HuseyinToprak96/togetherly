export type MemberLikeState = { connectionId: string; likeCount: number; isLiked: boolean; revision: number }
export type LikeState = {
  memberLikeCounts: Record<string, number>
  likedMemberConnectionIds: string[]
  memberLikeRevisions: Record<string, number>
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
