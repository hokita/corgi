import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { FirestoreMessage } from '../services/firestore'

vi.mock('../services/firestore', () => ({
  getMessages: vi.fn(),
  watchLastMessage: vi.fn(),
}))

import * as db from '../services/firestore'
import { settledHistory } from './userTurn'

const NOW = new Date('2026-12-29T12:00:00Z')

const pendingUser: FirestoreMessage = {
  id: 'u0',
  role: 'user',
  content: 'First',
  createdAt: NOW.toISOString(),
  replyId: 'm0',
}
const reply: FirestoreMessage = {
  id: 'm0',
  role: 'assistant',
  content: 'Answer',
  createdAt: NOW.toISOString(),
}

function watcher() {
  let onChange: (last: FirestoreMessage | undefined) => void = () => {}
  const unsubscribe = vi.fn()
  vi.mocked(db.watchLastMessage).mockImplementation((_id, listener) => {
    onChange = listener
    return unsubscribe
  })
  return { emit: (last: FirestoreMessage | undefined) => onChange(last), unsubscribe }
}

async function settledAfter(result: Promise<unknown>, ms: number): Promise<boolean> {
  let settled = false
  void result.then(() => {
    settled = true
  })
  await vi.advanceTimersByTimeAsync(ms)
  return settled
}

beforeEach(() => {
  vi.useFakeTimers({ now: NOW })
  vi.mocked(db.getMessages).mockReset()
  vi.mocked(db.watchLastMessage).mockReset()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('settledHistory', () => {
  it('returns the history without watching when the last message awaits no reply', async () => {
    vi.mocked(db.getMessages).mockResolvedValue([pendingUser, reply])
    expect(await settledHistory('c1', { timeoutMs: 10_000 })).toEqual([pendingUser, reply])
    expect(db.watchLastMessage).not.toHaveBeenCalled()
  })

  it('resolves as soon as the reply is stored and stops watching', async () => {
    const { emit, unsubscribe } = watcher()
    vi.mocked(db.getMessages)
      .mockResolvedValueOnce([pendingUser])
      .mockResolvedValueOnce([pendingUser, reply])
    const history = settledHistory('c1', { timeoutMs: 10_000 })
    await vi.advanceTimersByTimeAsync(0)
    emit(pendingUser)
    expect(await settledAfter(history, 0)).toBe(false)
    emit(reply)
    expect(await settledAfter(history, 0)).toBe(true)
    expect(await history).toEqual([pendingUser, reply])
    expect(db.watchLastMessage).toHaveBeenCalledWith('c1', expect.any(Function))
    expect(unsubscribe).toHaveBeenCalled()
  })

  it('resolves with the pending history after the timeout and stops watching', async () => {
    const { unsubscribe } = watcher()
    vi.mocked(db.getMessages).mockResolvedValue([pendingUser])
    const history = settledHistory('c1', { timeoutMs: 10_000 })
    expect(await settledAfter(history, 9_999)).toBe(false)
    expect(await settledAfter(history, 1)).toBe(true)
    expect(await history).toEqual([pendingUser])
    expect(unsubscribe).toHaveBeenCalled()
  })

  it('stops watching when the reply is already stored at the first snapshot', async () => {
    const unsubscribe = vi.fn()
    vi.mocked(db.watchLastMessage).mockImplementation((_id, listener) => {
      listener(reply)
      return unsubscribe
    })
    vi.mocked(db.getMessages)
      .mockResolvedValueOnce([pendingUser])
      .mockResolvedValueOnce([pendingUser, reply])
    expect(await settledHistory('c1', { timeoutMs: 10_000 })).toEqual([pendingUser, reply])
    expect(unsubscribe).toHaveBeenCalled()
  })
})
