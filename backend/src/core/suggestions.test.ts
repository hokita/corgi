import { describe, it, expect, vi } from 'vitest'
import {
  SUGGESTION_SCHEMA,
  SUGGESTION_TIMEOUT_MS,
  parseSuggestions,
  suggestionDeadline,
  suggestionRequest,
} from './suggestions'
import { SUGGESTION_SYSTEM_PROMPT } from '../prompts/suggestions'

describe('parseSuggestions', () => {
  it('returns the labels of a valid response', () => {
    expect(parseSuggestions({ suggestions: ['Yes', 'No'] })).toEqual(['Yes', 'No'])
  })

  it('clamps to at most 4 and drops blank labels', () => {
    expect(parseSuggestions({ suggestions: ['a', '  ', 'b', 'c', 'd', 'e'] })).toEqual([
      'a',
      'b',
      'c',
      'd',
    ])
  })

  it('drops oversized, overlong and duplicate labels', () => {
    expect(
      parseSuggestions({
        suggestions: [
          'A'.repeat(81),
          'one two three four five six seven',
          'Useful next step',
          'useful NEXT step',
          'Another option',
        ],
      })
    ).toEqual(['Useful next step', 'Another option'])
  })

  it('returns an empty list for anything that is not a suggestions object', () => {
    expect(parseSuggestions(null)).toEqual([])
    expect(parseSuggestions('text')).toEqual([])
    expect(parseSuggestions({ suggestions: 'Yes' })).toEqual([])
    expect(parseSuggestions({ suggestions: [1, 'Ok'] })).toEqual(['Ok'])
  })
})

describe('suggestionRequest', () => {
  it('asks the suggestion model for JSON labels for the latest reply, capped at 128 tokens', () => {
    expect(suggestionRequest([], 'Hi', 'Hello there')).toEqual({
      purpose: 'suggestions',
      system: SUGGESTION_SYSTEM_PROMPT,
      prompt: expect.stringContaining('User: Hi\nAssistant: Hello there'),
      schema: SUGGESTION_SCHEMA,
      maxOutputTokens: 128,
    })
  })
})

describe('suggestionDeadline', () => {
  it('aborts its signal after SUGGESTION_TIMEOUT_MS unless released first', () => {
    vi.useFakeTimers()
    try {
      const late = suggestionDeadline()
      const released = suggestionDeadline()
      released.release()
      vi.advanceTimersByTime(SUGGESTION_TIMEOUT_MS)
      expect(late.signal.aborted).toBe(true)
      expect(released.signal.aborted).toBe(false)
    } finally {
      vi.useRealTimers()
    }
  })

  it('aborts with the request it belongs to', () => {
    const request = new AbortController()
    const deadline = suggestionDeadline(request.signal)
    request.abort()
    expect(deadline.signal.aborted).toBe(true)
  })
})
