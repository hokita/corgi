import { describe, it, expect } from 'vitest'
import { NOTICE_TEXT, inlineNotice, stepLimitNotice, deadlineNotice } from './notices'

describe('notices', () => {
  it('keeps the exact inline wording of the v1 notices', () => {
    expect(inlineNotice(NOTICE_TEXT.truncated)).toBe(
      '\n\n*⚠️ Response truncated — output token limit reached.*'
    )
    expect(inlineNotice(NOTICE_TEXT.repetition)).toBe(
      '\n\n*⚠️ Response stopped — the model was repeating itself.*'
    )
  })

  it('has plain text for notice parts', () => {
    expect(NOTICE_TEXT.truncated).toBe('⚠️ Response truncated — output token limit reached.')
  })
})

describe('limit notices', () => {
  it('names the step limit', () => {
    expect(stepLimitNotice(5)).toBe('⚠️ Stopped after 5 tool steps.')
  })

  it('names the turn deadline in whole seconds', () => {
    expect(deadlineNotice(90_000)).toBe('⚠️ Stopped after 90 s.')
    expect(deadlineNotice(1_500)).toBe('⚠️ Stopped after 2 s.')
  })
})
