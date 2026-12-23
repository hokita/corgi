import type { Message } from '../../types'

export function isInteractive(messageId: string, messages: Message[]): boolean {
  const last = messages[messages.length - 1]
  return last !== undefined && last.role === 'assistant' && last.id === messageId
}
