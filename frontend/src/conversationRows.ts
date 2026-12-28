import type { Conversation } from './types'

export function withLoadedList(loaded: Conversation[], current: Conversation[]): Conversation[] {
  const known = new Set(current.map((c) => c.id))
  return [...current, ...loaded.filter((c) => !known.has(c.id))]
}

export function withNamedConversation(
  named: Conversation,
  current: Conversation[]
): Conversation[] {
  return [named, ...current.filter((c) => c.id !== named.id)]
}
