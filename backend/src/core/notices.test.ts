import { describe, it, expect } from 'vitest'
import { NOTICE_TEXT, inlineNotice } from './notices'

describe('notices', () => {
  it('keeps the exact inline wording of the v1 notices', () => {
    expect(inlineNotice('truncated')).toBe(
      '\n\n*⚠️ Response truncated — output token limit reached.*'
    )
    expect(inlineNotice('repetition')).toBe(
      '\n\n*⚠️ Response stopped — the model was repeating itself.*'
    )
  })

  it('has plain text for notice parts', () => {
    expect(NOTICE_TEXT.truncated).toBe('⚠️ Response truncated — output token limit reached.')
  })
})
