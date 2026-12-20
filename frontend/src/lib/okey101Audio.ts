import type { Okey101TablePeer } from './types'

export function mergeTablePeers(known: Okey101TablePeer[], current: Okey101TablePeer[]): Okey101TablePeer[] {
  const peers = new Map(known.map((peer) => [peer.connectionId, peer]))
  for (const peer of current) peers.set(peer.connectionId, peer)
  return [...peers.values()]
}

export function mutedTableConnections(
  peers: Okey101TablePeer[], mutedAccounts: string[], roomConnections: string[],
  activeConnections: string[] = [], trustedConnections: string[] = [],
): string[] {
  const muted = peers.filter((peer) => mutedAccounts.includes(peer.accountId) && !roomConnections.includes(peer.connectionId))
    .map((peer) => peer.connectionId)
  if (mutedAccounts.length === 0) return muted
  // A reconnect's audio can arrive before its account mapping.
  const knownConnections = new Set([...peers.map((peer) => peer.connectionId), ...roomConnections, ...trustedConnections])
  return [...muted, ...activeConnections.filter((id) => !knownConnections.has(id))]
}
