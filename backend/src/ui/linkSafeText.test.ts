import { describe, expect, it } from 'vitest'
import { linkSafeText } from './linkSafeText'

describe('linkSafeText', () => {
  it('turns a markdown link the link policy rejects into its label', () => {
    expect(linkSafeText('[Go](http://example.com) now')).toBe('Go now')
    expect(linkSafeText('[Open](myapp://callback)')).toBe('Open')
    expect(linkSafeText('[Here](/relative/path "Title")')).toBe('Here')
    expect(linkSafeText('[Mail](mailto:a@example.com)')).toBe('Mail')
  })

  it('keeps an https markdown link', () => {
    expect(linkSafeText('[Docs](https://docs.example.com/a)')).toBe(
      '[Docs](https://docs.example.com/a)'
    )
  })

  it('turns an image with a rejected source into its alt text', () => {
    expect(linkSafeText('![chart](http://img.example.com/a.png)')).toBe('chart')
  })

  it('turns an autolink the link policy rejects into plain text without brackets', () => {
    expect(linkSafeText('see <http://example.com/a> and <myapp://x>')).toBe(
      'see http://example.com/a and myapp://x'
    )
    expect(linkSafeText('<https://example.com/a>')).toBe('<https://example.com/a>')
  })

  it('leaves links inside code spans and fenced code alone', () => {
    expect(linkSafeText('Use `[Go](http://x)` here')).toBe('Use `[Go](http://x)` here')
    const fenced = ['```md', '[Go](http://x)', '```', '[Go](http://x)'].join('\n')
    expect(linkSafeText(fenced)).toBe(['```md', '[Go](http://x)', '```', 'Go'].join('\n'))
  })

  it('leaves text without links unchanged', () => {
    expect(linkSafeText('**Order states**\n\n1. Client A')).toBe('**Order states**\n\n1. Client A')
  })
})
