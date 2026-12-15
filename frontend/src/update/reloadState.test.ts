import { describe, it, expect, beforeEach } from 'vitest'
import {
  clearDraft,
  clearOpenConversation,
  readDraft,
  readOpenConversation,
  saveDraft,
  saveOpenConversation,
} from './reloadState'

beforeEach(() => sessionStorage.clear())

describe('reload state', () => {
  it('reading the draft does not consume it', () => {
    saveDraft('hello')
    expect(readDraft()).toBe('hello')
    expect(readDraft()).toBe('hello')
  })

  it('clearDraft removes the draft and is safe to call twice', () => {
    saveDraft('hello')
    clearDraft()
    clearDraft()
    expect(readDraft()).toBe('')
  })

  it('saving an empty draft clears a previous one', () => {
    saveDraft('hello')
    saveDraft('')
    expect(readDraft()).toBe('')
  })

  it('returns an empty draft when storage throws', () => {
    const original = Storage.prototype.getItem
    Storage.prototype.getItem = () => {
      throw new Error('blocked')
    }
    try {
      expect(readDraft()).toBe('')
      expect(readOpenConversation()).toBeNull()
    } finally {
      Storage.prototype.getItem = original
    }
  })

  it('reading the open conversation does not consume it', () => {
    saveOpenConversation('c42')
    expect(readOpenConversation()).toBe('c42')
    expect(readOpenConversation()).toBe('c42')
  })

  it('clearOpenConversation removes it and is safe to call twice', () => {
    saveOpenConversation('c42')
    clearOpenConversation()
    clearOpenConversation()
    expect(readOpenConversation()).toBeNull()
  })

  it('saving no open conversation clears a previous one', () => {
    saveOpenConversation('c42')
    saveOpenConversation(null)
    expect(readOpenConversation()).toBeNull()
  })
})
