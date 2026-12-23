import { describe, expect, it } from 'vitest'
import { BlockExtractor, MAX_BLOCK_BYTES, NearMissDetector } from './blockExtractor'
import { MAX_FALLBACK_SOURCE_CHARS } from './blockRenderer'
import type { BlockEvent } from './blockExtractor'

function run(deltas: string[], maxBytes?: number): BlockEvent[] {
  const extractor = new BlockExtractor('openui-lang', maxBytes)
  return [...deltas.flatMap((d) => extractor.push(d)), ...extractor.end()]
}

function merged(events: BlockEvent[]): BlockEvent[] {
  const out: BlockEvent[] = []
  for (const event of events) {
    const last = out[out.length - 1]
    if (event.type === 'text' && last?.type === 'text') {
      out[out.length - 1] = { type: 'text', text: last.text + event.text }
    } else {
      out.push(event)
    }
  }
  return out
}

describe('BlockExtractor', () => {
  it('caps a block at 96 KiB by default', () => {
    expect(MAX_BLOCK_BYTES).toBe(96 * 1024)
  })

  it('passes plain text through unchanged', () => {
    expect(merged(run(['Hello ', 'world.\nBye', '.']))).toEqual([
      { type: 'text', text: 'Hello world.\nBye.' },
    ])
  })

  it('releases text that cannot start a fence without waiting for a newline', () => {
    const extractor = new BlockExtractor('openui-lang')
    expect(extractor.push('Hello')).toEqual([{ type: 'text', text: 'Hello' }])
  })

  it('holds back a line start that could become the fence', () => {
    const extractor = new BlockExtractor('openui-lang')
    expect(merged(extractor.push('Here:\n``'))).toEqual([{ type: 'text', text: 'Here:\n' }])
  })

  it('extracts one block between texts', () => {
    expect(merged(run(['Here:\n```openui-lang\nroot = Stack([])\n```\nDone.']))).toEqual([
      { type: 'text', text: 'Here:\n' },
      { type: 'block.open' },
      { type: 'block', source: 'root = Stack([])' },
      { type: 'text', text: 'Done.' },
    ])
  })

  it('splits the opening fence across deltas', () => {
    const events = run(['a\n`', '``openui-lang\nroot', ' = Stack([])\n```\n'])
    expect(
      events.filter((e) => e.type === 'text').some((e) => e.type === 'text' && e.text.includes('`'))
    ).toBe(false)
    expect(merged(events)).toEqual([
      { type: 'text', text: 'a\n' },
      { type: 'block.open' },
      { type: 'block', source: 'root = Stack([])' },
    ])
  })

  it('splits the closing fence across deltas', () => {
    expect(merged(run(['```openui-lang\nroot\n`', '`', '`\nafter']))).toEqual([
      { type: 'block.open' },
      { type: 'block', source: 'root' },
      { type: 'text', text: 'after' },
    ])
  })

  it('ignores fences with another tag', () => {
    const text = 'Code:\n```ts\nconst a = 1\n```\nend'
    expect(merged(run([text]))).toEqual([{ type: 'text', text }])
  })

  it('does not open a block in the middle of a line', () => {
    const text = 'say ```openui-lang\nnot a block'
    expect(merged(run([text]))).toEqual([{ type: 'text', text }])
  })

  it('accepts trailing spaces and CRLF on fence lines', () => {
    expect(merged(run(['```openui-lang  \r\nroot\r\n```\r\nok']))).toEqual([
      { type: 'block.open' },
      { type: 'block', source: 'root' },
      { type: 'text', text: 'ok' },
    ])
  })

  it('reports an unclosed block at the end with its source', () => {
    expect(merged(run(['Hi\n```openui-lang\nroot = Stack([\n  Table(']))).toEqual([
      { type: 'text', text: 'Hi\n' },
      { type: 'block.open' },
      { type: 'block.failed', reason: 'unclosed', source: 'root = Stack([\n  Table(' },
    ])
  })

  it('treats a closing fence without a final newline as closed', () => {
    expect(merged(run(['```openui-lang\nroot\n```']))).toEqual([
      { type: 'block.open' },
      { type: 'block', source: 'root' },
    ])
  })

  it('fails a block over maxBytes as too_large and lets later text flow', () => {
    const events = merged(
      run(['```openui-lang\n', 'x'.repeat(40), '\n', 'y'.repeat(40), '\n```\nlater'], 50)
    )
    expect(events[0]).toEqual({ type: 'block.open' })
    expect(events[1]).toMatchObject({ type: 'block.failed', reason: 'too_large' })
    expect(events[1]).toMatchObject({ source: 'x'.repeat(40) + '\n' + 'y'.repeat(40) })
    expect(events[2]).toEqual({ type: 'text', text: 'later' })
  })

  it('fails an oversize block that never closes as too_large', () => {
    const events = merged(run(['```openui-lang\n', 'x'.repeat(80)], 50))
    expect(events[1]).toMatchObject({
      type: 'block.failed',
      reason: 'too_large',
      source: 'x'.repeat(80),
    })
  })

  describe('a single-line block over the limit', () => {
    const line = 'root = Stack([Table(' + 'x'.repeat(MAX_BLOCK_BYTES) + ')])'
    const expected = [
      { type: 'block.open' },
      {
        type: 'block.failed',
        reason: 'too_large',
        source: line.slice(0, MAX_FALLBACK_SOURCE_CHARS),
      },
      { type: 'text', text: 'after' },
    ]

    it('keeps a source prefix up to the fallback cap when the line arrives at once', () => {
      expect(merged(run([`\`\`\`openui-lang\n${line}\n\`\`\`\nafter`]))).toEqual(expected)
    })

    it('keeps the same prefix when the line arrives in chunks', () => {
      const chunks = ['```openui-lang\n']
      for (let i = 0; i < line.length; i += 1000) chunks.push(line.slice(i, i + 1000))
      chunks.push('\n```\nafter')
      expect(merged(run(chunks))).toEqual(expected)
    })

    it('keeps the prefix when the block is never closed', () => {
      expect(merged(run([`\`\`\`openui-lang\n${line}`]))).toEqual(expected.slice(0, 2))
    })
  })

  it('keeps the content up to the end of the overflowing line and drops later lines', () => {
    expect(
      merged(run(['```openui-lang\nab\n' + 'c'.repeat(20) + '\nlater line\n```\n'], 10))
    ).toEqual([
      { type: 'block.open' },
      { type: 'block.failed', reason: 'too_large', source: 'ab\n' + 'c'.repeat(20) },
    ])
  })

  it('extracts two blocks in one reply', () => {
    expect(merged(run(['```openui-lang\na\n```\nmid\n```openui-lang\nb\n```\n']))).toEqual([
      { type: 'block.open' },
      { type: 'block', source: 'a' },
      { type: 'text', text: 'mid\n' },
      { type: 'block.open' },
      { type: 'block', source: 'b' },
    ])
  })

  it('does not count a closing fence that arrives before its newline toward the limit', () => {
    expect(merged(run(['```openui-lang\n1234567890\n', '```', '\nDone'], 10))).toEqual([
      { type: 'block.open' },
      { type: 'block', source: '1234567890' },
      { type: 'text', text: 'Done' },
    ])
  })
})

const TAGS = { open: '<a2ui>', close: '</a2ui>' }

function runTags(deltas: string[]): BlockEvent[] {
  const extractor = new BlockExtractor(TAGS)
  return merged([...deltas.flatMap((d) => extractor.push(d)), ...extractor.end()])
}

describe('BlockExtractor with tags', () => {
  it('extracts a block between an <a2ui> line and an </a2ui> line', () => {
    expect(runTags(['Here:\n<a2ui>\nroot = Column([a])\na = Text("x")\n</a2ui>\nDone.'])).toEqual([
      { type: 'text', text: 'Here:\n' },
      { type: 'block.open' },
      { type: 'block', source: 'root = Column([a])\na = Text("x")' },
      { type: 'text', text: 'Done.' },
    ])
  })

  it('drops a code fence wrapped around the tags, split across deltas', () => {
    expect(
      runTags(['Here:\n``', '`a2ui\n<a2', 'ui>\nroot = Text("x")\n</a2ui>\n`', '``\nDone.'])
    ).toEqual([
      { type: 'text', text: 'Here:\n' },
      { type: 'block.open' },
      { type: 'block', source: 'root = Text("x")' },
      { type: 'text', text: 'Done.' },
    ])
  })

  it('drops a bare fence after the closing tag at the end of the reply', () => {
    expect(runTags(['```\n<a2ui>\nroot = Text("x")\n</a2ui>\n```'])).toEqual([
      { type: 'block.open' },
      { type: 'block', source: 'root = Text("x")' },
    ])
  })

  it('keeps a fence after a block that had no wrapping fence', () => {
    expect(runTags(['<a2ui>\nroot = Text("x")\n</a2ui>\n```sh\nls\n```\n'])).toEqual([
      { type: 'block.open' },
      { type: 'block', source: 'root = Text("x")' },
      { type: 'text', text: '```sh\nls\n```\n' },
    ])
  })

  it('keeps a code fence that is not followed by the tag', () => {
    expect(runTags(['Run:\n```', 'sh\nls\n```\nok'])).toEqual([
      { type: 'text', text: 'Run:\n```sh\nls\n```\nok' },
    ])
  })

  it('holds a fence line only until the next line shows whether the tag follows', () => {
    const extractor = new BlockExtractor(TAGS)
    expect(extractor.push('```\n')).toEqual([])
    expect(extractor.push('ls\n')).toEqual([{ type: 'text', text: '```\nls\n' }])
  })

  it('does not close a tag block on a backtick fence inside it', () => {
    expect(runTags(['<a2ui>\nroot = Text("```")\n```\n</a2ui>\n'])).toEqual([
      { type: 'block.open' },
      { type: 'block', source: 'root = Text("```")\n```' },
    ])
  })

  it('reports an unclosed tag block', () => {
    expect(runTags(['<a2ui>\nroot = Text("x")'])).toEqual([
      { type: 'block.open' },
      { type: 'block.failed', reason: 'unclosed', source: 'root = Text("x")' },
    ])
  })
})

describe('BlockExtractor chunk boundaries', () => {
  const inputs: [string, string, number?][] = [
    ['a block at the byte limit', 'Here:\n```openui-lang\n1234567890\n```\nDone.', 10],
    ['a block one byte over the limit', 'Here:\n```openui-lang\n1234567890\n```\nDone.', 9],
    ['a two-line block at the limit', '```openui-lang\n12345\n6789\n```\nafter', 10],
    ['CRLF and trailing spaces', '```openui-lang  \r\nab\r\n```  \r\nok'],
    ['another fence tag and a mid-line fence', 'x ```openui-lang\n```ts\ncode\n```\nend'],
    ['an unclosed block', 'Hi\n```openui-lang\nroot = Stack(['],
    ['two blocks', '```openui-lang\na\n```\nmid\n```openui-lang\nb\n```\n'],
    ['a fence-like content line', '```openui-lang\n```js\n``\n```\nend', 8],
    [
      'a long line over the limit',
      '```openui-lang\nab\n' + 'c'.repeat(40) + '\nnext\n```\nend',
      10,
    ],
  ]

  it.each(inputs)('gives the same events for %s split at every position', (_, input, maxBytes) => {
    const whole = merged(run([input], maxBytes))
    for (let i = 1; i < input.length; i++) {
      expect(merged(run([input.slice(0, i), input.slice(i)], maxBytes))).toEqual(whole)
    }
  })

  it('gives the same events for a block at the limit split at every pair of positions', () => {
    const [, input, maxBytes] = inputs[0]
    const whole = merged(run([input], maxBytes))
    for (let i = 1; i < input.length; i++) {
      for (let j = i + 1; j < input.length; j++) {
        expect(
          merged(run([input.slice(0, i), input.slice(i, j), input.slice(j)], maxBytes))
        ).toEqual(whole)
      }
    }
  })
})

describe('BlockExtractor with tags, chunk boundaries', () => {
  const inputs: [string, string][] = [
    ['a wrapped block', 'Here:\n```a2ui\n<a2ui>\nroot = Text("x")\n</a2ui>\n```\nDone.'],
    ['a bare block', 'Hi\n<a2ui>\na\n</a2ui>\nok'],
    ['a fence not followed by the tag', 'Run:\n```sh\nls\n```\n<a2ui>\nb\n</a2ui>\n'],
    ['an unclosed block', '```\n<a2ui>\nroot = Column(['],
  ]

  it.each(inputs)('gives the same events for %s split at every pair of positions', (_, input) => {
    const whole = runTags([input])
    for (let i = 1; i < input.length; i++) {
      for (let j = i + 1; j < input.length; j++) {
        expect(runTags([input.slice(0, i), input.slice(i, j), input.slice(j)])).toEqual(whole)
      }
    }
  })

  it('gives the expected events for a fence not followed by the tag', () => {
    expect(runTags([inputs[2][1]])).toEqual([
      { type: 'text', text: 'Run:\n```sh\nls\n```\n' },
      { type: 'block.open' },
      { type: 'block', source: 'b' },
    ])
  })
})

describe('NearMissDetector', () => {
  function feed(fence: string, ...chunks: string[]): number {
    const detector = new NearMissDetector(fence)
    return chunks.reduce((sum, chunk) => sum + detector.push(chunk), 0) + detector.end()
  }

  it('reports a near miss for a "```openui" fence in openui-lang mode', () => {
    expect(feed('openui-lang', 'Here:\n```openui\nroot = Stack([])\n```\n')).toBe(1)
  })

  it('reports a near miss for the other mode fence', () => {
    expect(feed('openui-lang', '```a2ui\n[]\n```\n')).toBe(1)
  })

  it('reports a near miss for a fence tag with a suffix', () => {
    expect(feed('a2ui', '```a2ui-json\n[]\n```\n')).toBe(1)
  })

  it('reports a near miss for "```json" whose body contains "createSurface"', () => {
    expect(feed('a2ui', '```json\n[{"createSurface":{}}]\n```\n')).toBe(1)
  })

  it('reports a json near miss when the stream ends before the fence closes', () => {
    expect(feed('a2ui', '```json\n[{"createSurface":{}}]')).toBe(1)
  })

  it('ignores an ordinary json fence', () => {
    expect(feed('a2ui', '```json\n{"a":1}\n```\n')).toBe(0)
  })

  it('in tag mode, reports an a2ui fence as a near miss', () => {
    const detector = new NearMissDetector({ open: '<a2ui>', close: '</a2ui>' })
    expect(detector.push('```a2ui\n') + detector.end()).toBe(1)
  })

  it('reports a near miss for an <a2ui> tag line', () => {
    expect(feed('a2ui', '<a2ui>\n[]\n</a2ui>\n')).toBe(1)
  })

  it('finds a fence split across chunks', () => {
    expect(feed('openui-lang', 'Here:\n``', '`open', 'ui\nroot', ' = 1\n```\n')).toBe(1)
  })

  it('ignores other code fences and inline mentions', () => {
    expect(feed('openui-lang', 'use ```openui inline\n```ts\nconst a = 1\n```\n')).toBe(0)
  })
})
