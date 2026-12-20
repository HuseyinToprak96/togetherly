export function requiresRoomAttention(reporterCount: number, participantCount: number): boolean {
  return participantCount > 0 && reporterCount * 2 >= participantCount
}
