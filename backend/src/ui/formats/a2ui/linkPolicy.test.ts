import { describe, expect, it } from 'vitest'
import { a2uiLinkErrors } from './linkPolicy'

const HTTP = 'Links must be https URLs: http://example.com'

function timed(text: string): { errors: string[]; ms: number } {
  const started = performance.now()
  const errors = a2uiLinkErrors([{ text }])
  return { errors, ms: performance.now() - started }
}

const mixedRun =
  'Mixed: ' + Array.from({ length: 400 }, (_, i) => '`'.repeat((i % 37) + 1) + 'x').join('')

describe('a2uiLinkErrors scans code in linear time', () => {
  it.each([
    ['10,000 backticks', 'Run: ' + '`'.repeat(10000) + ' http://example.com', [HTTP]],
    [
      'a line opening with 10,000 backticks is an unclosed fence',
      '`'.repeat(10000) + ' http://example.com',
      [],
    ],
    [
      '10,000 backticks with a closing run',
      'Run: ' + '`'.repeat(10000) + ' http://example.com ' + '`'.repeat(10000),
      [],
    ],
    ['a long mixed run of backtick runs', mixedRun + ' http://example.com', [HTTP]],
    [
      '200 unclosed backtick fences of falling length',
      Array.from({ length: 200 }, (_, i) => '`'.repeat(203 - i)).join('\n') +
        '\nhttp://example.com',
      [],
    ],
    ['64 KiB of unclosed "<a:"', '<a:'.repeat(21845) + ' http://example.com', [HTTP]],
    ['64 KiB of "a."', 'a.'.repeat(32768) + ' http://example.com', [HTTP]],
    [
      '5,000 tilde fence lines',
      Array.from({ length: 5000 }, (_, i) => '~'.repeat(3 + (i % 50))).join('\n') +
        '\nhttp://example.com',
      [HTTP],
    ],
  ])('%s: under 50 ms with the right result', (_, text, expected) => {
    const { errors, ms } = timed(text)
    expect(errors).toEqual(expected)
    expect(ms).toBeLessThan(50)
  })
})

describe('a2uiLinkErrors: code spans', () => {
  it('skips a custom scheme in inline code', () => {
    expect(timed('Register `redirect_uri=myapp://callback` in the console.').errors).toEqual([])
  })

  it('still flags a custom scheme in plain text', () => {
    expect(timed('Open myapp://callback now.').errors).toEqual([
      'Links must be https URLs: myapp://callback',
    ])
  })

  it('closes a span only with a run of the same length', () => {
    expect(timed('``a ` myapp://in `` myapp://out').errors).toEqual([
      'Links must be https URLs: myapp://out',
    ])
  })

  it('leaves an unmatched run literal and keeps scanning after it', () => {
    expect(timed('`` lone `x myapp://code` myapp://out').errors).toEqual([
      'Links must be https URLs: myapp://out',
    ])
  })

  it('does not open a span at an escaped backtick', () => {
    expect(timed('\\`http://example.com `').errors).toEqual([HTTP])
  })

  it('opens a span at the rest of a run after an escaped backtick', () => {
    expect(timed('\\``myapp://code` http://example.com').errors).toEqual([HTTP])
  })

  it('closes a span at a run after a backslash, which is literal inside code', () => {
    expect(timed('`C:\\` http://example.com').errors).toEqual([HTTP])
  })
})

describe('a2uiLinkErrors: fenced code', () => {
  it('skips any scheme inside a backtick or tilde fence', () => {
    expect(timed('Then:\n```js\nGET myapp://callback\n```\nDone').errors).toEqual([])
    expect(timed('Config:\n  ~~~\nredirect: myapp://callback\n  ~~~').errors).toEqual([])
  })

  it('treats an unclosed fence as code to the end, as CommonMark does', () => {
    expect(timed('Intro\n```\nmyapp://callback').errors).toEqual([])
  })

  it('closes a fence only with a run of the same character, at least as long', () => {
    expect(timed('~~~~\nmyapp://a\n~~~\nmyapp://b\n~~~~~\nmyapp://c').errors).toEqual([
      'Links must be https URLs: myapp://c',
    ])
    expect(timed('```\nmyapp://a\n~~~\nmyapp://b\n```\nmyapp://c').errors).toEqual([
      'Links must be https URLs: myapp://c',
    ])
  })

  it('does not close a fence with a line that has text after the run', () => {
    expect(timed('```\nmyapp://a\n``` x\nmyapp://b\n```\nmyapp://c').errors).toEqual([
      'Links must be https URLs: myapp://c',
    ])
  })

  it('does not open a backtick fence whose info string holds a backtick', () => {
    expect(timed('``` a`b\nhttp://example.com').errors).toEqual([HTTP])
  })

  it('does not open a fence indented by four spaces', () => {
    expect(timed('    ```\nhttp://example.com').errors).toEqual([HTTP])
  })
})

describe('a2uiLinkErrors: line endings', () => {
  it.each([
    ['CRLF', '\r\n'],
    ['CR', '\r'],
  ])('closes a fence on %s line endings and checks the links after it', (_, eol) => {
    expect(timed(['```', 'myapp://code', '```', 'http://example.com'].join(eol)).errors).toEqual([
      HTTP,
    ])
    expect(timed(['~~~', 'myapp://code', '~~~', 'http://example.com'].join(eol)).errors).toEqual([
      HTTP,
    ])
  })

  it('ends a paragraph at a blank CRLF line, so a span cannot cross it', () => {
    expect(timed('a `x\r\n\r\nhttp://example.com `').errors).toEqual([HTTP])
  })

  it('still skips code inside a CRLF fence', () => {
    expect(timed('```\r\nmyapp://code\r\n```\r\nDone').errors).toEqual([])
  })
})

describe('a2uiLinkErrors: CRLF versions of the fence and span cases', () => {
  const crlf = (text: string) => text.replaceAll('\n', '\r\n')

  it("rejects the http link after a CRLF fence, as Codex's example shows", () => {
    expect(timed('```\r\ncode\r\n```\r\nhttp://example.com').errors).toEqual([HTTP])
    expect(timed('```\ncode\n```\nhttp://example.com').errors).toEqual([HTTP])
  })

  it.each([
    [
      'skips any scheme inside a backtick fence',
      'Then:\n```js\nGET myapp://callback\n```\nDone',
      [],
    ],
    [
      'skips any scheme inside an indented tilde fence',
      'Config:\n  ~~~\nredirect: myapp://callback\n  ~~~',
      [],
    ],
    ['treats an unclosed fence as code to the end', 'Intro\n```\nmyapp://callback', []],
    [
      'closes a tilde fence only with a run at least as long',
      '~~~~\nmyapp://a\n~~~\nmyapp://b\n~~~~~\nmyapp://c',
      ['Links must be https URLs: myapp://c'],
    ],
    [
      'closes a fence only with the same character',
      '```\nmyapp://a\n~~~\nmyapp://b\n```\nmyapp://c',
      ['Links must be https URLs: myapp://c'],
    ],
    [
      'does not close a fence with text after the run',
      '```\nmyapp://a\n``` x\nmyapp://b\n```\nmyapp://c',
      ['Links must be https URLs: myapp://c'],
    ],
    [
      'does not open a backtick fence whose info string holds a backtick',
      '``` a`b\nhttp://example.com',
      [HTTP],
    ],
    ['does not open a fence indented by four spaces', '    ```\nhttp://example.com', [HTTP]],
    [
      'lets a span cross a line ending inside a paragraph',
      'a `x\nmyapp://in` http://example.com',
      [HTTP],
    ],
    [
      'closes a span only with a run of the same length',
      '``a\n` myapp://in ``\nmyapp://out',
      ['Links must be https URLs: myapp://out'],
    ],
  ])('%s', (_, text, expected) => {
    expect(timed(crlf(text)).errors).toEqual(expected)
    expect(timed(text).errors).toEqual(expected)
  })

  it('does not count a closing run followed by a lone CR then text as blank', () => {
    expect(timed('```\nmyapp://a\n```\rmore\nhttp://example.com').errors).toEqual([HTTP])
  })
})
