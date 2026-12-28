import type { OutputMode } from './outputMode'
import type { Message } from './types'

const UNFINISHED_REPLY = new Set(['interrupted', 'error'])

export function unsentTurn(text: string, conversationId: string, outputMode: OutputMode): Message {
  return {
    id: crypto.randomUUID(),
    role: 'user',
    content: text,
    createdAt: new Date().toISOString(),
    unsent: { conversationId, outputMode },
  }
}

function isPending(m: Message): boolean {
  return m.unsent !== undefined || m.pendingReconcile !== undefined
}

export function hasPendingMessage(messages: Message[]): boolean {
  return messages.some(isPending)
}

export function mergePending(stored: Message[], local: Message[]): Message[] {
  const storedIds = new Set(stored.map((m) => m.id))
  return [...stored, ...local.filter((m) => isPending(m) && !storedIds.has(m.id))]
}

export function markUnanswered(messages: Message[], questionId: string): Message[] {
  const index = messages.findIndex((m) => m.role === 'user' && m.id === questionId)
  if (index === -1) return messages
  const next = messages[index + 1]
  const answered = next?.role === 'assistant' && !UNFINISHED_REPLY.has(next.status ?? '')
  if (answered) return messages
  return messages.map((m, i) => (i === index ? { ...m, unanswered: true } : m))
}

export function setLoadFailed(messages: Message[], id: string, loadFailed: boolean): Message[] {
  return messages.map((m) =>
    m.id === id && m.pendingReconcile
      ? { ...m, pendingReconcile: { ...m.pendingReconcile, loadFailed } }
      : m
  )
}
