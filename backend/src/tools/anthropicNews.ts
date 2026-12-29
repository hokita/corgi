import { XMLParser } from 'fast-xml-parser'
import { z } from 'zod'

export const anthropicNewsPostSchema = z.object({
  title: z.string(),
  url: z.string(),
  publishedAt: z.string(),
})

export type AnthropicNewsPost = z.infer<typeof anthropicNewsPostSchema>

const rssItem = z.object({
  title: z.string().optional(),
  link: z.string().optional(),
  pubDate: z.string().optional(),
})

type RssItem = z.infer<typeof rssItem>

const rssFeed = z.object({
  rss: z
    .object({
      channel: z.object({ item: z.unknown().optional() }).optional(),
    })
    .optional(),
})

const ANTHROPIC_NEWS_RSS_URL = 'https://openrss.org/feed/www.anthropic.com/news'

function parsePublishedAt(pubDate: string): string | null {
  const date = new Date(pubDate)
  return Number.isNaN(date.getTime()) ? null : date.toISOString()
}

function parseItems(xml: string): RssItem[] {
  const feed = rssFeed.safeParse(new XMLParser({ parseTagValue: false }).parse(xml))
  if (!feed.success) throw new Error('unexpected Anthropic news feed')
  const rawItems = feed.data.rss?.channel?.item
  const items = Array.isArray(rawItems) ? rawItems : rawItems ? [rawItems] : []
  return items.flatMap((raw) => {
    const item = rssItem.safeParse(raw)
    return item.success ? [item.data] : []
  })
}

export async function fetchAnthropicNews(): Promise<AnthropicNewsPost[]> {
  const res = await fetch(ANTHROPIC_NEWS_RSS_URL)
  if (!res.ok) {
    throw new Error(`Anthropic news RSS feed responded with ${res.status}`)
  }
  const posts: AnthropicNewsPost[] = []
  for (const item of parseItems(await res.text())) {
    if (!item.title || !item.link || !item.pubDate) continue
    const publishedAt = parsePublishedAt(item.pubDate)
    if (!publishedAt) continue
    posts.push({ title: item.title, url: item.link, publishedAt })
  }
  return posts.sort((a, b) => b.publishedAt.localeCompare(a.publishedAt))
}
