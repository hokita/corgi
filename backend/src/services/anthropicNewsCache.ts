import { anthropicNewsPostSchema, fetchAnthropicNews } from '../tools/anthropicNews'
import { createFeedCache } from './feedCache'

const posts = createFeedCache({
  collection: 'anthropic_news_cache',
  docId: 'posts',
  field: 'posts',
  ttlMs: 24 * 60 * 60 * 1000,
  item: anthropicNewsPostSchema,
  fetch: () => fetchAnthropicNews(),
})

export const getCachedPosts = posts.cached
export const setCachedPosts = posts.store
export const getAnthropicNews = posts.load
