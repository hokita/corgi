import { describe, it, expect } from 'vitest'
import { parseSuggestions } from './suggestions'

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
