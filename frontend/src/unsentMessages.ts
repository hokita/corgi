import type { Message } from './types'

export function mergeUnsent(stored: Message[], local: Message[]): Message[] {
  const storedIds = new Set(stored.map((m) => m.id))
  return [...stored, ...local.filter((m) => m.unsent && !storedIds.has(m.id))]
}
