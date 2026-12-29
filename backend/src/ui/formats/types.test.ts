import { describe, expect, it } from 'vitest'
import { MAX_REPORTED_ERRORS } from '../shared/catalog'
import { decodeFailure } from './types'

describe('decodeFailure', () => {
  it('keeps at most the reported number of errors and issues', () => {
    const many = Array.from({ length: MAX_REPORTED_ERRORS + 2 }, (_, i) => `e${i}`)
    const failed = decodeFailure(
      'syntax',
      many,
      many.map((rule) => ({ rule }))
    )
    expect(failed).toEqual({
      ok: false,
      code: 'syntax',
      errors: many.slice(0, MAX_REPORTED_ERRORS),
      issues: many.slice(0, MAX_REPORTED_ERRORS).map((rule) => ({ rule })),
    })
  })

  it('leaves issues out when none are given', () => {
    expect(decodeFailure('empty', ['The block is empty.'])).toEqual({
      ok: false,
      code: 'empty',
      errors: ['The block is empty.'],
    })
  })
})
