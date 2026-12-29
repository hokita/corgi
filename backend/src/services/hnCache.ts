import { getFirestore, Timestamp } from 'firebase-admin/firestore'
import { z } from 'zod'
import { fetchTopStories, hnStorySchema, type HNStory } from '../tools/hackernews'
import { firestoreTimestamp } from './firestoreTimestamp'

const TTL_MS = 6 * 60 * 60 * 1000
const CACHE_COLLECTION = 'hn_cache'
const CACHE_DOC_ID = 'stories'

const cacheDocument = z.object({ stories: z.array(hnStorySchema), fetchedAt: firestoreTimestamp })

export async function getCachedStories(): Promise<HNStory[] | null> {
  const db = getFirestore()
  const doc = await db.collection(CACHE_COLLECTION).doc(CACHE_DOC_ID).get()
  if (!doc.exists) return null
  const cached = cacheDocument.safeParse(doc.data())
  if (!cached.success) return null
  if (Date.now() - cached.data.fetchedAt.toDate().getTime() > TTL_MS) return null
  return cached.data.stories
}

export async function setCachedStories(stories: HNStory[]): Promise<void> {
  const db = getFirestore()
  await db.collection(CACHE_COLLECTION).doc(CACHE_DOC_ID).set({
    stories,
    fetchedAt: Timestamp.now(),
  })
}

export async function getHNStories(): Promise<HNStory[]> {
  const cached = await getCachedStories()
  if (cached) return cached
  const stories = await fetchTopStories()
  await setCachedStories(stories)
  return stories
}
