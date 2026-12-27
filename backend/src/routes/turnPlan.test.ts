import { describe, it, expect } from 'vitest'
import type { FirestoreMessage } from '../services/firestore'
import { parseClientMessageId, planTurn } from './turnPlan'

const at = '2026-12-28T00:00:00.000Z'

function user(id: string, replyId?: string): FirestoreMessage {
  return { id, role: 'user', content: `asked ${id}`, createdAt: at, ...(replyId && { replyId }) }
}

function reply(id: string, status: FirestoreMessage['status']): FirestoreMessage {
  return { id, role: 'assistant', content: `answer ${id}`, createdAt: at, status }
}

describe('planTurn', () => {
  it('stores a turn sent without a client message id', () => {
    expect(planTurn([user('u1', 'r1'), reply('r1', 'complete')], undefined)).toEqual({
      kind: 'store',
    })
  })

  it('stores a turn whose client message id is not in the conversation', () => {
    expect(planTurn([user('u1', 'r1'), reply('r1', 'complete')], 'c9')).toEqual({ kind: 'store' })
  })

  it('reruns a stored turn that has no reply yet, with the history before it', () => {
    const earlier = [user('u1', 'r1'), reply('r1', 'complete')]
    expect(planTurn([...earlier, user('c9', 'r9')], 'c9')).toEqual({
      kind: 'rerun',
      replyId: 'r9',
      message: 'asked c9',
      earlier,
    })
  })

  it('reruns a stored turn whose reply was interrupted or failed', () => {
    for (const status of ['interrupted', 'error'] as const) {
      expect(planTurn([user('c9', 'r9'), reply('r9', status)], 'c9')).toMatchObject({
        kind: 'rerun',
        replyId: 'r9',
      })
    }
  })

  it('does not rerun a stored turn that was answered in full', () => {
    expect(planTurn([user('c9', 'r9'), reply('r9', 'complete')], 'c9')).toEqual({
      kind: 'answered',
    })
  })

  it('does not rerun a stored turn that later turns already follow', () => {
    expect(planTurn([user('c9', 'r9'), user('u2', 'r2'), reply('r2', 'complete')], 'c9')).toEqual({
      kind: 'answered',
    })
  })

  it('does not rerun a stored turn that has no reply id', () => {
    expect(planTurn([user('c9')], 'c9')).toEqual({ kind: 'answered' })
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
