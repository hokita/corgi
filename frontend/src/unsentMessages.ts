import type { Message } from './types'

const UNFINISHED_REPLY = new Set(['interrupted', 'error'])

export function mergeUnsent(stored: Message[], local: Message[]): Message[] {
  const storedIds = new Set(stored.map((m) => m.id))
  return [...stored, ...local.filter((m) => m.unsent && !storedIds.has(m.id))]
}

export function markUnanswered(messages: Message[], questionId: string): Message[] {
  const index = messages.findIndex((m) => m.role === 'user' && m.id === questionId)
  if (index === -1) return messages
  const next = messages[index + 1]
  const answered = next?.role === 'assistant' && !UNFINISHED_REPLY.has(next.status ?? '')
  if (answered) return messages
  return messages.map((m, i) => (i === index ? { ...m, unanswered: true } : m))
}
