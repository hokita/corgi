import { describe, it, expect, vi, beforeEach } from 'vitest'
import { fetchTopStories } from './hackernews'

const mockFetch = vi.fn()

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubGlobal('fetch', mockFetch)
})

function withoutKey(hit: Record<string, unknown>, key: string) {
  const copy = { ...hit }
  delete copy[key]
  return copy
}

function makeHit(overrides: Partial<Record<string, unknown>> = {}) {
  return {
    objectID: '1',
    title: 'A great story',
    url: 'https://example.com/a',
    points: 150,
    num_comments: 42,
    _tags: ['story', 'front_page'],
    ...overrides,
  }
}

describe('fetchTopStories', () => {
  it('maps Algolia hits to token-efficient HNStory shape', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ hits: [makeHit()] }),
    })
    const stories = await fetchTopStories()
    expect(stories).toEqual([
      { id: '1', title: 'A great story', url: 'https://example.com/a', points: 150, comments: 42 },
    ])
  })

  it('filters out job and poll posts', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        hits: [
          makeHit({ objectID: 'job1', _tags: ['job'] }),
          makeHit({ objectID: 'poll1', _tags: ['poll', 'front_page'] }),
          makeHit({ objectID: 'story1' }),
        ],
      }),
    })
    const stories = await fetchTopStories()
    expect(stories).toHaveLength(1)
    expect(stories[0].id).toBe('story1')
  })

  it('defaults missing points/comments to 0', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ hits: [makeHit({ points: null, num_comments: null })] }),
    })
    const stories = await fetchTopStories()
    expect(stories[0].points).toBe(0)
    expect(stories[0].comments).toBe(0)
  })

  it('maps a text post whose hit has no url key to a null url', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        hits: [withoutKey(makeHit({ _tags: ['story', 'ask_hn', 'front_page'] }), 'url')],
      }),
    })
    const stories = await fetchTopStories()
    expect(stories[0].url).toBeNull()
  })

  it('maps an empty url to a null url', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ hits: [makeHit({ url: '' })] }),
    })
    const stories = await fetchTopStories()
    expect(stories[0].url).toBeNull()
  })

  it('defaults points/comments to 0 when their keys are absent', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ hits: [withoutKey(withoutKey(makeHit(), 'points'), 'num_comments')] }),
    })
    const stories = await fetchTopStories()
    expect(stories[0].points).toBe(0)
    expect(stories[0].comments).toBe(0)
  })

  it('drops hits whose title key is absent', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        hits: [withoutKey(makeHit({ objectID: 'dead' }), 'title'), makeHit({ objectID: 'ok' })],
      }),
    })
    const stories = await fetchTopStories()
    expect(stories.map((s) => s.id)).toEqual(['ok'])
  })

  it('never returns undefined field values, which Firestore rejects', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        hits: [withoutKey(withoutKey(withoutKey(makeHit(), 'url'), 'points'), 'num_comments')],
      }),
    })
    const stories = await fetchTopStories()
    for (const story of stories) {
      expect(Object.values(story)).not.toContain(undefined)
    }
  })

  it('throws when the API responds with a non-OK status', async () => {
    mockFetch.mockResolvedValueOnce({ ok: false, status: 500 })
    await expect(fetchTopStories()).rejects.toThrow('Algolia HN API responded with 500')
  })

  it('throws a clear error when the response has no hits array', async () => {
    mockFetch.mockResolvedValueOnce({ ok: true, json: async () => ({ message: 'rate limited' }) })
    await expect(fetchTopStories()).rejects.toThrow('unexpected Algolia HN response')
  })

  it('drops a hit whose fields have the wrong type and keeps the rest', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        hits: [makeHit({ objectID: '1', points: '150' }), makeHit({ objectID: '2' })],
      }),
    })
    expect((await fetchTopStories()).map((story) => story.id)).toEqual(['2'])
  })
})
