import { fetchTopStories, hnStorySchema } from '../tools/hackernews'
import { createFeedCache } from './feedCache'

const stories = createFeedCache({
  collection: 'hn_cache',
  docId: 'stories',
  field: 'stories',
  ttlMs: 6 * 60 * 60 * 1000,
  item: hnStorySchema,
  fetch: () => fetchTopStories(),
})

export const getCachedStories = stories.cached
export const setCachedStories = stories.store
export const getHNStories = stories.load
