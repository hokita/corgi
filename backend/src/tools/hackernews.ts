import { z } from 'zod'

export const hnStorySchema = z.object({
  id: z.string(),
  title: z.string(),
  url: z.string().nullable(),
  points: z.number(),
  comments: z.number(),
})

export type HNStory = z.infer<typeof hnStorySchema>

const algoliaHit = z.object({
  objectID: z.string(),
  title: z.string().nullish(),
  url: z.string().nullish(),
  points: z.number().nullish(),
  num_comments: z.number().nullish(),
  _tags: z.array(z.string()),
})

type AlgoliaHit = z.infer<typeof algoliaHit>

const algoliaResponse = z.object({ hits: z.array(z.unknown()) })

const ALGOLIA_FRONT_PAGE_URL = 'https://hn.algolia.com/api/v1/search?tags=front_page&hitsPerPage=30'

function parseHits(body: unknown): AlgoliaHit[] {
  const response = algoliaResponse.safeParse(body)
  if (!response.success) throw new Error('unexpected Algolia HN response')
  return response.data.hits.flatMap((raw) => {
    const hit = algoliaHit.safeParse(raw)
    return hit.success ? [hit.data] : []
  })
}

export async function fetchTopStories(): Promise<HNStory[]> {
  const res = await fetch(ALGOLIA_FRONT_PAGE_URL)
  if (!res.ok) {
    throw new Error(`Algolia HN API responded with ${res.status}`)
  }
  return parseHits(await res.json())
    .filter(
      (hit): hit is AlgoliaHit & { title: string } =>
        !hit._tags.includes('job') && !hit._tags.includes('poll') && Boolean(hit.title)
    )
    .map((hit) => ({
      id: hit.objectID,
      title: hit.title,
      url: hit.url || null,
      points: hit.points ?? 0,
      comments: hit.num_comments ?? 0,
    }))
}
