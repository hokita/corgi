import { describe, it, expect } from 'vitest'
import type { Message } from './types'
import { markUnanswered, mergeUnsent } from './unsentMessages'

function message(id: string, role: Message['role'], extra: Partial<Message> = {}): Message {
  return { id, role, content: id, createdAt: '', ...extra }
}

describe('mergeUnsent', () => {
  it('shows the stored history followed by local messages that were never sent', () => {
    const stored = [message('b', 'user'), message('r', 'assistant')]
    const local = [
      message('a', 'user', { unsent: { conversationId: null, outputMode: 'tools' } }),
      message('b', 'user'),
    ]
    expect(mergeUnsent(stored, local).map((m) => m.id)).toEqual(['b', 'r', 'a'])
  })

  it('keeps the action of an unsent message so its Retry resends it', () => {
    const action = { source: 'a2ui' as const, name: 'Go', values: {} }
    const local = [
      message('a', 'user', { unsent: { action, conversationId: null, outputMode: 'tools' } }),
    ]
    expect(mergeUnsent([], local)[0].unsent).toEqual({
      action,
      conversationId: null,
      outputMode: 'tools',
    })
  })

  it('drops an unsent message the server already stored', () => {
    const stored = [message('a', 'user')]
    const local = [message('a', 'user', { unsent: { conversationId: null, outputMode: 'tools' } })]
    expect(mergeUnsent(stored, local)).toEqual(stored)
  })

  it('drops local messages that were sent', () => {
    const local = [message('x', 'user'), message('y', 'assistant')]
    expect(mergeUnsent([], local)).toEqual([])
  })
})

describe('markUnanswered', () => {
  const flagged = (messages: Message[]) =>
    markUnanswered(messages, 'q')
      .filter((m) => m.unanswered)
      .map((m) => m.id)

  it('flags the message when its reply is missing', () => {
    expect(flagged([message('q', 'user')])).toEqual(['q'])
  })

  it('flags the message when its reply was interrupted or failed', () => {
    for (const status of ['interrupted', 'error'] as const) {
      expect(flagged([message('q', 'user'), message('r', 'assistant', { status })])).toEqual(['q'])
    }
  })

  it('leaves an answered message alone, including replies stored before statuses existed', () => {
    expect(
      flagged([message('q', 'user'), message('r', 'assistant', { status: 'complete' })])
    ).toEqual([])
    expect(flagged([message('q', 'user'), message('r', 'assistant')])).toEqual([])
  })

  it('flags the message when the next stored message is another question', () => {
    expect(flagged([message('q', 'user'), message('n', 'user')])).toEqual(['q'])
  })
})
