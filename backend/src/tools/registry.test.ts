import { describe, it, expect, vi } from 'vitest'

vi.mock('../services/firestore', () => ({}))
vi.mock('../services/hnCache', () => ({}))
vi.mock('../services/anthropicNewsCache', () => ({}))

import { chatToolSpecs } from './registry'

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
