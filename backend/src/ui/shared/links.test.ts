import { describe, expect, it } from 'vitest'
import { safeHttpsUrl } from './links'

describe('safeHttpsUrl', () => {
  it('keeps an https URL', () => {
    expect(safeHttpsUrl('https://example.com/a?b=1#c')).toBe('https://example.com/a?b=1#c')
  })

  it.each([
    ['http', 'http://example.com/'],
    ['javascript', 'javascript:alert(1)'],
    ['data', 'data:text/html,<b>x</b>'],
    ['protocol-relative', '//example.com/a'],
    ['relative', '/a/b'],
    ['mixed-case javascript', 'JaVaScRiPt:alert(1)'],
    ['credentials', 'https://user:pass@example.com/'],
    ['not a URL', 'https://'],
    ['leading space', ' https://example.com/'],
  ])('drops %s', (_name, value) => {
    expect(safeHttpsUrl(value)).toBeUndefined()
  })

  it('drops non-strings', () => {
    expect(safeHttpsUrl(undefined)).toBeUndefined()
    expect(safeHttpsUrl(42)).toBeUndefined()
    expect(safeHttpsUrl({ href: 'https://example.com' })).toBeUndefined()
  })
})
