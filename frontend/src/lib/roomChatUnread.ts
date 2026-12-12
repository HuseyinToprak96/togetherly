import type { ChatMessage } from './types'

type Action =
  | { type: 'read' }
  | { type: 'message'; message: ChatMessage; ownConnectionId: string | null; visible: boolean }

export function roomChatUnreadReducer(count: number, action: Action): number {
  if (action.type === 'read') return 0
  if (action.visible || action.message.system || action.message.connectionId === action.ownConnectionId) return count
  return count + 1
}
