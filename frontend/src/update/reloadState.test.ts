import { describe, it, expect, beforeEach } from 'vitest'
import { saveDraft, saveOpenConversation, takeDraft, takeOpenConversation } from './reloadState'

beforeEach(() => sessionStorage.clear())

describe('reload state', () => {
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

  it('takeOpenConversation returns the saved conversation once', () => {
    saveOpenConversation('c42')
    expect(takeOpenConversation()).toBe('c42')
    expect(takeOpenConversation()).toBeNull()
  })

  it('saving no open conversation clears a previous one', () => {
    saveOpenConversation('c42')
    saveOpenConversation(null)
    expect(takeOpenConversation()).toBeNull()
  })
})
