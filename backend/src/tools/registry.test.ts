import { describe, it, expect, vi, beforeEach } from 'vitest'

const { saveEnglishMistake, listEnglishMistakes } = vi.hoisted(() => ({
  saveEnglishMistake: vi.fn(),
  listEnglishMistakes: vi.fn(),
}))
vi.mock('../services/firestore', () => ({ saveEnglishMistake, listEnglishMistakes }))
vi.mock('../services/hnCache', () => ({}))
vi.mock('../services/anthropicNewsCache', () => ({}))

import { chatToolSpecs, createFunctionExecutor, toolActivity } from './registry'

const ctx = { uid: 'u1', conversationId: 'c1', emitProgress: vi.fn() }

const validMistake = {
  originalText: 'I am agree',
  correctedText: 'I agree',
  category: 'grammar',
  severity: 'medium',
  patternKey: 'be_agree',
  type: 'mistake',
}

beforeEach(() => {
  vi.clearAllMocks()
  listEnglishMistakes.mockResolvedValue([])
})

describe('createFunctionExecutor argument checks', () => {
  it('saves a valid learning point', async () => {
    const result = await createFunctionExecutor(ctx)('save_english_mistake', validMistake)
    expect(result).toEqual({ result: 'saved' })
    expect(saveEnglishMistake).toHaveBeenCalledWith('u1', 'c1', validMistake)
  })

  it('returns a tool error naming the field when save_english_mistake gets a number', async () => {
    const result = await createFunctionExecutor(ctx)('save_english_mistake', {
      ...validMistake,
      originalText: 3,
    })
    expect(result).toEqual({ error: expect.stringMatching(/^invalid arguments: originalText: /) })
    expect(saveEnglishMistake).not.toHaveBeenCalled()
  })

  it('returns a tool error when save_english_mistake misses a required field', async () => {
    const withoutPatternKey = Object.fromEntries(
      Object.entries(validMistake).filter(([key]) => key !== 'patternKey')
    )
    const result = await createFunctionExecutor(ctx)('save_english_mistake', withoutPatternKey)
    expect(result).toEqual({ error: expect.stringMatching(/^invalid arguments: patternKey: /) })
    expect(saveEnglishMistake).not.toHaveBeenCalled()
  })

  it('returns a tool error for a type other than mistake or suggestion', async () => {
    const result = await createFunctionExecutor(ctx)('save_english_mistake', {
      ...validMistake,
      type: 'typo',
    })
    expect(result).toEqual({ error: expect.stringMatching(/^invalid arguments: type: /) })
  })

  it('passes valid get_english_mistakes filters through', async () => {
    const filters = { startDate: '2026-12-01', endDate: '2026-12-29', category: 'grammar' }
    expect(await createFunctionExecutor(ctx)('get_english_mistakes', filters)).toEqual({
      mistakes: [],
    })
    expect(listEnglishMistakes).toHaveBeenCalledWith('u1', filters)
  })

  it('returns a tool error when get_english_mistakes gets a numeric date', async () => {
    const result = await createFunctionExecutor(ctx)('get_english_mistakes', {
      startDate: 20261229,
    })
    expect(result).toEqual({ error: expect.stringMatching(/^invalid arguments: startDate: /) })
    expect(listEnglishMistakes).not.toHaveBeenCalled()
  })

  it('returns a tool error when the arguments are not an object', async () => {
    const result = await createFunctionExecutor(ctx)('get_english_mistakes', 'today')
    expect(result).toEqual({ error: expect.stringMatching(/^invalid arguments: /) })
  })
})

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
