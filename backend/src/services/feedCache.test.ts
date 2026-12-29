import { describe, it, expect, vi, beforeEach } from 'vitest'
import { z } from 'zod'

const { mockGet, mockSet, mockDoc, mockDb } = vi.hoisted(() => {
  const mockGet = vi.fn()
  const mockSet = vi.fn()
  const mockDoc = vi.fn().mockReturnValue({ get: mockGet, set: mockSet })
  const mockDb = { collection: vi.fn().mockReturnValue({ doc: mockDoc }) }
  return { mockGet, mockSet, mockDoc, mockDb }
})

vi.mock('firebase-admin/firestore', () => ({
  getFirestore: vi.fn(() => mockDb),
  Timestamp: { now: vi.fn(() => ({ toDate: () => new Date() })) },
}))

import { createFeedCache } from './feedCache'

const HOUR_MS = 60 * 60 * 1000
const fetchItems = vi.fn()
const cache = createFeedCache({
  collection: 'thing_cache',
  docId: 'things',
  field: 'things',
  ttlMs: HOUR_MS,
  item: z.object({ name: z.string() }),
  fetch: fetchItems,
})

function stored(things: unknown, ageMs: number) {
  mockGet.mockResolvedValueOnce({
    exists: true,
    data: () => ({ things, fetchedAt: { toDate: () => new Date(Date.now() - ageMs) } }),
  })
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe('createFeedCache', () => {
  it('reads the items under the named field of the named document', async () => {
    stored([{ name: 'a' }], 0)
    expect(await cache.cached()).toEqual([{ name: 'a' }])
    expect(mockDb.collection).toHaveBeenCalledWith('thing_cache')
    expect(mockDoc).toHaveBeenCalledWith('things')
  })

  it('treats items older than the TTL, or not matching the item schema, as a miss', async () => {
    stored([{ name: 'a' }], HOUR_MS + 1000)
    expect(await cache.cached()).toBeNull()
    stored([{ title: 'a' }], 0)
    expect(await cache.cached()).toBeNull()
  })

  it('fetches and stores the items under the named field on a miss', async () => {
    mockGet.mockResolvedValueOnce({ exists: false })
    fetchItems.mockResolvedValueOnce([{ name: 'b' }])
    expect(await cache.load()).toEqual([{ name: 'b' }])
    expect(mockSet).toHaveBeenCalledWith({
      things: [{ name: 'b' }],
      fetchedAt: expect.anything(),
    })
  })
})
