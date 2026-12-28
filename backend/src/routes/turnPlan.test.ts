import { describe, it, expect } from 'vitest'
import type { FirestoreMessage } from '../services/firestore'
import { isStoredTurn, parseClientMessageId } from './turnPlan'

const at = '2026-12-28T00:00:00.000Z'

function message(id: string, role: FirestoreMessage['role']): FirestoreMessage {
  return { id, role, content: id, createdAt: at }
}

describe('isStoredTurn', () => {
  it('is false for a turn sent without a client message id', () => {
    expect(isStoredTurn([message('u1', 'user')], undefined)).toBe(false)
  })

  it('is false when the client message id is not in the conversation', () => {
    expect(isStoredTurn([message('u1', 'user')], 'c9')).toBe(false)
  })

  it('is true for a stored user turn, whatever happened to its reply', () => {
    expect(isStoredTurn([message('c9', 'user')], 'c9')).toBe(true)
    expect(isStoredTurn([message('c9', 'user'), message('r9', 'assistant')], 'c9')).toBe(true)
  })

  it('ignores an assistant message with that id', () => {
    expect(isStoredTurn([message('c9', 'assistant')], 'c9')).toBe(false)
  })
})

describe('parseClientMessageId', () => {
  it('accepts a missing id', () => {
    expect(parseClientMessageId(undefined)).toEqual({ ok: true, id: undefined })
  })

  it('accepts a UUID', () => {
    const id = '3f2a8c1e-9b7d-4e6f-a1b2-c3d4e5f60718'
    expect(parseClientMessageId(id)).toEqual({ ok: true, id })
  })

  it('rejects ids that are not usable as a document id', () => {
    for (const value of ['', 'a/b', 'x'.repeat(65), 42, '..']) {
      expect(parseClientMessageId(value)).toEqual({ ok: false })
    }
  })
})
