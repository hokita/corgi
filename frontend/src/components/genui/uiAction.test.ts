import { describe, expect, it } from 'vitest'
import { MAX_ACTION_NAME_CHARS } from '@shared-ui/actions'
import { actionName, actionValue } from './uiAction'

describe('actionValue', () => {
  it('keeps text, booleans and finite numbers', () => {
    expect(actionValue('Tokyo')).toBe('Tokyo')
    expect(actionValue(false)).toBe(false)
    expect(actionValue(3)).toBe(3)
    expect(actionValue(Number.NaN)).toBeUndefined()
  })

  it('turns a list of text and numbers into text', () => {
    expect(actionValue(['a', 2])).toEqual(['a', '2'])
    expect(actionValue(['a', {}])).toBeUndefined()
  })

  it('drops anything else', () => {
    expect(actionValue({ a: true })).toBeUndefined()
    expect(actionValue(null)).toBeUndefined()
  })
})

describe('actionName', () => {
  it('trims the label and shortens a long one with an ellipsis', () => {
    expect(actionName('  Book  ')).toBe('Book')
    const long = actionName('x'.repeat(MAX_ACTION_NAME_CHARS + 5))
    expect(long).toHaveLength(MAX_ACTION_NAME_CHARS)
    expect(long.endsWith('…')).toBe(true)
  })
})
