import { describe, it, expect } from 'vitest'
import { mapFinishReason, mapUsage, isBlockedFinishReason } from './mapping'

describe('mapFinishReason', () => {
  it.each([
    [undefined, false, 'complete'],
    ['STOP', false, 'complete'],
    ['STOP', true, 'tool_calls'],
    [undefined, true, 'tool_calls'],
    ['MAX_TOKENS', false, 'max_tokens'],
    ['MAX_TOKENS', true, 'max_tokens'],
    ['SAFETY', false, 'content_filter'],
    ['RECITATION', false, 'content_filter'],
    ['LANGUAGE', false, 'content_filter'],
    ['OTHER', false, 'other'],
    ['MALFORMED_FUNCTION_CALL', false, 'other'],
  ])('maps %s (tool calls: %s) to %s', (raw, hadToolCalls, expected) => {
    expect(mapFinishReason(raw, hadToolCalls)).toBe(expected)
  })
})

describe('isBlockedFinishReason', () => {
  it('is true only for the reasons that block a reply', () => {
    expect(['SAFETY', 'RECITATION', 'LANGUAGE'].map(isBlockedFinishReason)).toEqual([
      true,
      true,
      true,
    ])
    expect(['STOP', 'MAX_TOKENS', 'OTHER', undefined].map(isBlockedFinishReason)).toEqual([
      false,
      false,
      false,
      false,
    ])
  })
})

describe('mapUsage', () => {
  it('maps Gemini usage fields to neutral usage', () => {
    expect(
      mapUsage({
        promptTokenCount: 10,
        candidatesTokenCount: 20,
        thoughtsTokenCount: 5,
        totalTokenCount: 35,
      })
    ).toEqual({ input: 10, output: 20, reasoning: 5, total: 35 })
  })

  it('omits absent fields', () => {
    expect(mapUsage({ promptTokenCount: 3, totalTokenCount: 3 })).toEqual({ input: 3, total: 3 })
  })
})
