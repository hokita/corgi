import { describe, it, expect } from 'vitest'
import type { Message } from './types'
import { mergeUnsent } from './unsentMessages'

function message(id: string, role: Message['role'], extra: Partial<Message> = {}): Message {
  return { id, role, content: id, createdAt: '', ...extra }
}

describe('mergeUnsent', () => {
  it('shows the stored history followed by local messages that were never sent', () => {
    const stored = [message('b', 'user'), message('r', 'assistant')]
    const local = [message('a', 'user', { unsent: { conversationId: null } }), message('b', 'user')]
    expect(mergeUnsent(stored, local).map((m) => m.id)).toEqual(['b', 'r', 'a'])
  })

  it('keeps the action of an unsent message so its Retry resends it', () => {
    const action = { source: 'a2ui' as const, name: 'Go', values: {} }
    const local = [message('a', 'user', { unsent: { action, conversationId: null } })]
    expect(mergeUnsent([], local)[0].unsent).toEqual({ action, conversationId: null })
  })

  it('drops an unsent message the server already stored', () => {
    const stored = [message('a', 'user')]
    const local = [message('a', 'user', { unsent: { conversationId: null } })]
    expect(mergeUnsent(stored, local)).toEqual(stored)
  })

  it('drops local messages that were sent', () => {
    const local = [message('x', 'user'), message('y', 'assistant')]
    expect(mergeUnsent([], local)).toEqual([])
  })
})
