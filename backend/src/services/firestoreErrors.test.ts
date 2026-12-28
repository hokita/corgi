import { describe, it, expect } from 'vitest'
import { isAlreadyExists } from './firestoreErrors'

describe('isAlreadyExists', () => {
  it('recognises the Firestore ALREADY_EXISTS code', () => {
    expect(isAlreadyExists(Object.assign(new Error('exists'), { code: 6 }))).toBe(true)
  })

  it('rejects other errors and values', () => {
    for (const value of [new Error('x'), { code: 5 }, null, 'exists']) {
      expect(isAlreadyExists(value)).toBe(false)
    }
  })
})
