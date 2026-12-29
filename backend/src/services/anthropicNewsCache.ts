import { getFirestore, Timestamp } from 'firebase-admin/firestore'
import { z } from 'zod'
import {
  fetchAnthropicNews,
  anthropicNewsPostSchema,
  type AnthropicNewsPost,
} from '../tools/anthropicNews'
import { firestoreTimestamp } from './firestoreTimestamp'

const TTL_MS = 24 * 60 * 60 * 1000
const CACHE_COLLECTION = 'anthropic_news_cache'
const CACHE_DOC_ID = 'posts'

const cacheDocument = z.object({
  posts: z.array(anthropicNewsPostSchema),
  fetchedAt: firestoreTimestamp,
})

export async function getCachedPosts(): Promise<AnthropicNewsPost[] | null> {
  const db = getFirestore()
  const doc = await db.collection(CACHE_COLLECTION).doc(CACHE_DOC_ID).get()
  if (!doc.exists) return null
  const cached = cacheDocument.safeParse(doc.data())
  if (!cached.success) return null
  if (Date.now() - cached.data.fetchedAt.toDate().getTime() > TTL_MS) return null
  return cached.data.posts
}

export async function setCachedPosts(posts: AnthropicNewsPost[]): Promise<void> {
  const db = getFirestore()
  await db.collection(CACHE_COLLECTION).doc(CACHE_DOC_ID).set({
    posts,
    fetchedAt: Timestamp.now(),
  })
}

export async function getAnthropicNews(): Promise<AnthropicNewsPost[]> {
  const cached = await getCachedPosts()
  if (cached) return cached
  const posts = await fetchAnthropicNews()
  await setCachedPosts(posts)
  return posts
}
