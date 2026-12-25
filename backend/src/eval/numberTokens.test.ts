import { describe, expect, it } from 'vitest'
import { numberTokens, precisionOf } from './numberTokens'

function seeded(seed: number): () => number {
  let state = seed
  return () => {
    state = (state * 1103515245 + 12345) % 2147483648
    return state / 2147483648
  }
}

const single = (text: string) => {
  const tokens = numberTokens(text)
  return tokens?.length === 1 ? { value: tokens[0].value, precision: tokens[0].precision } : tokens
}

describe('numberTokens', () => {
  it.each([
    ['-.5 kg', -0.5, 0.1],
    ['.25', 0.25, 0.01],
    ['−3.5', -3.5, 0.1],
    ['152,000', 152000, 1],
    ['¥98,000 JPY', 98000, 1],
    ['-$5', -5, 1],
    ['$-5', -5, 1],
    ['1e-7', 1e-7, 1e-7],
    ['1.5E+3 mAh', 1500, 100],
    ['45%', 45, 1],
  ])('reads %j as %d with precision %d', (text, value, precision) => {
    expect(single(text)).toEqual({ value, precision })
  })

  it('reads both ends of a range with their signs and leading points', () => {
    expect(numberTokens('-.5 to .5')?.map((t) => t.value)).toEqual([-0.5, 0.5])
    expect(numberTokens('-10 – -5')?.map((t) => t.value)).toEqual([-10, -5])
  })

  it('does not take a minus after a digit or a letter as a sign', () => {
    expect(numberTokens('10-20')?.map((t) => t.value)).toEqual([10, 20])
    expect(numberTokens('A-10')).toBeUndefined()
  })

  it('does not read an exponent that is a word', () => {
    expect(numberTokens('5 eggs')?.map((t) => t.value)).toEqual([5])
    expect(numberTokens('5eggs')?.map((t) => t.value)).toEqual([5])
  })

  it.each(['1.2.3', '1..5'])('gives up on a malformed number %j', (text) => {
    expect(numberTokens(text)).toBeUndefined()
  })

  it('reads random numbers in every supported style as Number() does, with the right precision', () => {
    const random = seeded(2026)
    const minus = ['-', '−']
    for (let i = 0; i < 5000; i++) {
      const places = Math.floor(random() * 5)
      const magnitude = random() < 0.5 ? random() : random() * 10 ** Math.floor(random() * 9)
      const negative = random() < 0.5
      const sign = negative ? minus[Math.floor(random() * 2)] : ''
      const style = Math.floor(random() * 5)
      let body: string
      let precision: number
      if (style === 0) {
        body = magnitude.toFixed(places)
        precision = 10 ** -places
      } else if (style === 1) {
        const places1 = places + 1
        body = (magnitude % 1).toFixed(places1).replace(/^0/, '')
        precision = 10 ** -places1
      } else if (style === 2) {
        body = magnitude.toLocaleString('en-US', {
          minimumFractionDigits: places,
          maximumFractionDigits: places,
        })
        precision = 10 ** -places
      } else if (style === 3) {
        body = magnitude.toExponential(places)
        const exponent = Number(body.split('e')[1])
        precision = 10 ** (exponent - places)
      } else {
        body = magnitude.toExponential(places).toUpperCase()
        const exponent = Number(body.split('E')[1])
        precision = 10 ** (exponent - places)
      }
      const text = `${sign}${body}`
      const expected = Number(`${negative ? '-' : ''}${body.split(',').join('')}`)
      expect([text, single(text)]).toEqual([text, { value: expected, precision }])
    }
  })
})

describe('precisionOf', () => {
  it.each([
    [152000, 1],
    [19.74, 0.01],
    [0.25, 0.01],
    [1e-7, 1e-7],
    [1.5e-7, 1e-8],
    [1e21, 1e21],
    [-3.5, 0.1],
  ])('the last shown digit of %d is worth %d', (value, precision) => {
    expect(precisionOf(value)).toBe(precision)
  })
})
