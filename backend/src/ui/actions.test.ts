import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { MAX_ACTION_BYTES, formatActionMessage, parseUiAction } from './actions'

describe('formatActionMessage', () => {
  it('writes the action name and its values in order', () => {
    expect(
      formatActionMessage({
        source: 'a2ui',
        name: 'Plan my trip',
        values: { budget: 'moderate', pace: 'relaxed' },
      })
    ).toBe('Plan my trip: budget=moderate, pace=relaxed')
  })

  it('writes lists in brackets, and numbers and booleans as they are', () => {
    expect(
      formatActionMessage({
        source: 'openui',
        name: 'Filter',
        values: { interests: ['food', 'temples'], days: 3, kids: false },
      })
    ).toBe('Filter: interests=[food, temples], days=3, kids=false')
  })

  it('is only the name when there are no values', () => {
    expect(formatActionMessage({ source: 'openui', name: 'Tell me more', values: {} })).toBe(
      'Tell me more'
    )
  })
})

describe('parseUiAction', () => {
  const valid = { source: 'a2ui', name: 'Plan my trip', values: { budget: 'moderate' } }

  it('accepts a valid action', () => {
    expect(parseUiAction(valid)).toEqual({ ok: true, action: valid })
  })

  it.each([
    ['a non-object', 'Plan'],
    ['an unknown source', { ...valid, source: 'tools' }],
    ['an empty name', { ...valid, name: '  ' }],
    ['a name over 80 characters', { ...valid, name: 'x'.repeat(81) }],
    ['values that are not an object', { ...valid, values: ['a'] }],
    ['a nested object value', { ...valid, values: { a: { b: 1 } } }],
    ['a list holding a number', { ...valid, values: { a: ['x', 1] } }],
    ['a non-finite number', { ...valid, values: { a: Number.POSITIVE_INFINITY } }],
    ['null', null],
  ])('rejects %s', (_name, value) => {
    expect(parseUiAction(value)).toMatchObject({ ok: false, tooLarge: false })
  })

  it(`rejects an action over ${MAX_ACTION_BYTES} bytes of JSON as too large`, () => {
    const big = { ...valid, values: { note: 'é'.repeat(MAX_ACTION_BYTES / 2) } }
    expect(parseUiAction(big)).toMatchObject({ ok: false, tooLarge: true })
  })

  it('keeps only the known fields', () => {
    expect(parseUiAction({ ...valid, extra: 1 })).toEqual({ ok: true, action: valid })
  })
})

describe('actions copies', () => {
  it('frontend copy is byte-identical to the backend actions module', () => {
    const backend = readFileSync(resolve(__dirname, 'actions.ts'))
    const frontend = readFileSync(resolve(__dirname, '../../../frontend/src/ui/actions.ts'))
    expect(frontend.equals(backend)).toBe(true)
  })
})
