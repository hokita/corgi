import { describe, it, expect, vi } from 'vitest'

vi.mock('../services/firestore', () => ({}))
vi.mock('../services/hnCache', () => ({}))
vi.mock('../services/anthropicNewsCache', () => ({}))

import { chatToolSpecs, toolActivity } from './registry'

describe('chatToolSpecs', () => {
  it('lists the chat tools by name in order', () => {
    expect(chatToolSpecs.map((t) => t.name)).toEqual([
      'save_english_mistake',
      'get_english_mistakes',
      'get_hacker_news_briefing',
      'get_anthropic_news_briefing',
    ])
  })

  it('describes every tool input as a JSON Schema object', () => {
    for (const spec of chatToolSpecs) {
      expect(spec.inputSchema.type).toBe('object')
      expect(spec.description.length).toBeGreaterThan(0)
    }
  })

  it('requires all six fields for save_english_mistake', () => {
    const spec = chatToolSpecs.find((t) => t.name === 'save_english_mistake')
    expect(spec?.inputSchema.required).toEqual([
      'originalText',
      'correctedText',
      'category',
      'severity',
      'patternKey',
      'type',
    ])
    expect(spec?.inputSchema.properties?.originalText).toEqual({
      type: 'string',
      description: "The user's original phrasing",
    })
  })

  it('uses only lower-case JSON Schema type names', () => {
    const types = JSON.stringify(chatToolSpecs).match(/"type":"[^"]+"/g) ?? []
    expect(types.length).toBeGreaterThan(0)
    for (const t of types) expect(t).toMatch(/^"type":"(object|string)"$/)
  })
})

describe('toolActivity', () => {
  it('hides save_english_mistake', () => {
    expect(toolActivity('save_english_mistake')).toBeUndefined()
  })

  it('labels the visible tools while running and when done', () => {
    expect(toolActivity('get_english_mistakes')).toEqual({
      running: 'Fetching your mistakes',
      done: 'Fetched your mistakes',
    })
    expect(toolActivity('get_hacker_news_briefing')).toEqual({
      running: 'Fetching Hacker News front page',
      done: 'Fetched Hacker News front page',
    })
    expect(toolActivity('get_anthropic_news_briefing')).toEqual({
      running: 'Fetching Anthropic news',
      done: 'Fetched Anthropic news',
    })
    expect(toolActivity('web_search')).toEqual({
      running: 'Searching the web',
      done: 'Searched the web',
    })
  })

  it('labels unknown tools generically', () => {
    expect(toolActivity('mystery')).toEqual({ running: 'Using a tool', done: 'Used a tool' })
  })
})
