import { describe, it, expect, beforeEach } from 'vitest'
import { saveDraft, takeDraft } from './draft'

beforeEach(() => sessionStorage.clear())

describe('draft', () => {
  it('takeDraft returns the saved draft once', () => {
    saveDraft('hello')
    expect(takeDraft()).toBe('hello')
    expect(takeDraft()).toBe('')
  })

  it('saving an empty draft clears a previous one', () => {
    saveDraft('hello')
    saveDraft('')
    expect(takeDraft()).toBe('')
  })

  it('returns an empty draft when storage throws', () => {
    const original = Storage.prototype.getItem
    Storage.prototype.getItem = () => {
      throw new Error('blocked')
    }
    try {
      expect(takeDraft()).toBe('')
    } finally {
      Storage.prototype.getItem = original
    }
  })
})
