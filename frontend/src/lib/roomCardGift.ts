import type { DirectMessage } from './api'

export function directMessageText(message: Pick<DirectMessage, 'type' | 'text'>, ownMessage = false): string {
  if (message.type !== 'room-card-gift') return message.text
  return ownMessage ? 'Oda kartı hediye gönderdin' : 'Oda kartı hediye gönderdi'
}
