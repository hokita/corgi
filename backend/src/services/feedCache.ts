import { getFirestore, Timestamp } from 'firebase-admin/firestore'
import { z } from 'zod'
import { firestoreTimestamp } from './firestoreTimestamp'

interface FeedCacheOptions<T> {
  collection: string
  docId: string
  field: string
  ttlMs: number
  item: z.ZodType<T>
  fetch: () => Promise<T[]>
}

interface FeedCache<T> {
  cached(): Promise<T[] | null>
  store(items: T[]): Promise<void>
  load(): Promise<T[]>
}

export function createFeedCache<T>(options: FeedCacheOptions<T>): FeedCache<T> {
  const { collection, docId, field, ttlMs } = options
  const items = z.array(options.item)
  const ref = () => getFirestore().collection(collection).doc(docId)

  async function cached(): Promise<T[] | null> {
    const doc = await ref().get()
    if (!doc.exists) return null
    const data = doc.data()
    const fetchedAt = firestoreTimestamp.safeParse(data?.fetchedAt)
    const stored = items.safeParse(data?.[field])
    if (!fetchedAt.success || !stored.success) return null
    if (Date.now() - fetchedAt.data.toDate().getTime() > ttlMs) return null
    return stored.data
  }

  async function store(fresh: T[]): Promise<void> {
    await ref().set({ [field]: fresh, fetchedAt: Timestamp.now() })
  }

  async function load(): Promise<T[]> {
    const hit = await cached()
    if (hit) return hit
    const fresh = await options.fetch()
    await store(fresh)
    return fresh
  }

  return { cached, store, load }
}
