type VoicePeer = { connectionId: string; accountId?: string | null }

const accountKey = (id: string) => id.replaceAll('-', '').toLowerCase()

export function mutedVoiceConnections(
  peers: VoicePeer[], reportedAccounts: ReadonlySet<string>,
  localMutes: ReadonlySet<string>, isPublic: boolean,
): string[] {
  const muted = new Set([...reportedAccounts].map(accountKey))
  if (isPublic) for (const id of localMutes) muted.add(accountKey(id))
  return peers.filter((peer) => peer.accountId && muted.has(accountKey(peer.accountId)))
    .map((peer) => peer.connectionId)
}
