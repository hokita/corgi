import { describe, it, expect } from 'vitest'
import { firestoreSize } from './storageSize'

describe('firestoreSize', () => {
  it('follows the Firestore storage size rules for each value type', () => {
    expect(firestoreSize('abc')).toBe(4)
    expect(firestoreSize('語')).toBe(4)
    expect(firestoreSize(1.5)).toBe(8)
    expect(firestoreSize(true)).toBe(1)
    expect(firestoreSize(null)).toBe(1)
  })

  it('sums array elements and map keys plus values', () => {
    expect(firestoreSize(['a', 1])).toBe(2 + 8)
    expect(firestoreSize({ a: 'bc', list: [null] })).toBe(2 + 3 + 5 + 1)
  })
})
