import { describe, expect, it } from 'vitest'
import { autolinkTargets, bareUrls, isDecimalText } from './textScan'

const OLD_AUTOLINK = /<([a-z][a-z0-9+.-]*:[^>\s]*)>/gi
const OLD_BARE_URL = /\b[a-z][a-z0-9+.-]*:\/\/[^\s<>()[\]"']*/gi
const OLD_DECIMAL = /^[+-]?(?:[0-9]+\.?[0-9]*|\.[0-9]+)(?:[eE][+-]?[0-9]+)?$/

function seeded(seed: number): () => number {
  let state = seed
  return () => {
    state = (state * 1103515245 + 12345) % 2147483648
    return state / 2147483648
  }
}

function randomTexts(alphabet: string, count: number, maxLength: number): string[] {
  const random = seeded(alphabet.length * 7919 + count)
  return Array.from({ length: count }, () =>
    Array.from(
      { length: Math.floor(random() * maxLength) },
      () => alphabet[Math.floor(random() * alphabet.length)]
    ).join('')
  )
}

function timed<T>(run: () => T): { value: T; ms: number } {
  const started = performance.now()
  const value = run()
  return { value, ms: performance.now() - started }
}

const LINK_ALPHABET = 'aZ9+.-_:/<> \t\n()[]"\'`é'

describe('autolinkTargets', () => {
  it('finds what the old autolink pattern found, on 20,000 random texts', () => {
    for (const text of randomTexts(LINK_ALPHABET, 20000, 24)) {
      expect([text, autolinkTargets(text)]).toEqual([
        text,
        [...text.matchAll(OLD_AUTOLINK)].map((match) => match[1]),
      ])
    }
  })

  it('reads 64 KiB of unclosed "<a:" in under 50 ms', () => {
    const { value, ms } = timed(() => autolinkTargets('<a:'.repeat(21845) + ' <x:y>'))
    expect(value).toEqual(['x:y'])
    expect(ms).toBeLessThan(50)
  })
})

describe('bareUrls', () => {
  it('finds what the old bare-URL pattern found, on 20,000 random texts', () => {
    for (const text of randomTexts(LINK_ALPHABET, 20000, 24)) {
      expect([text, bareUrls(text)]).toEqual([
        text,
        [...text.matchAll(OLD_BARE_URL)].map((match) => match[0]),
      ])
    }
  })

  it('reads 64 KiB of "a." in under 50 ms', () => {
    const { value, ms } = timed(() => bareUrls('a.'.repeat(32768) + ' myapp://x'))
    expect(value).toEqual(['myapp://x'])
    expect(ms).toBeLessThan(50)
  })
})

describe('isDecimalText', () => {
  it('agrees with the old decimal pattern on 20,000 random texts', () => {
    for (const text of randomTexts('0123456789.+-eE x', 20000, 12)) {
      expect([text, isDecimalText(text)]).toEqual([text, OLD_DECIMAL.test(text)])
    }
  })

  it.each(['1', '-1.5', '+.5', '5.', '1e9', '2.5E-3'])('accepts %s', (text) => {
    expect(isDecimalText(text)).toBe(true)
  })

  it.each(['', '.', '+', '1e', 'e5', '1.2.3', '--1', '1 '])('rejects %j', (text) => {
    expect(isDecimalText(text)).toBe(false)
  })

  it('reads 64 KiB of digits ending in x in under 50 ms', () => {
    const { value, ms } = timed(() => isDecimalText('1'.repeat(65535) + 'x'))
    expect(value).toBe(false)
    expect(ms).toBeLessThan(50)
  })
})
