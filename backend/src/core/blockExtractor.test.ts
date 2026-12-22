import { describe, expect, it } from 'vitest'
import { BlockExtractor, MAX_BLOCK_BYTES } from './blockExtractor'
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
    expect((events[1] as { source: string }).source.length).toBeLessThanOrEqual(50)
    expect(events[2]).toEqual({ type: 'text', text: 'later' })
  })

  it('fails an oversize block that never closes as too_large', () => {
    const events = merged(run(['```openui-lang\n', 'x'.repeat(80)], 50))
    expect(events[1]).toMatchObject({ type: 'block.failed', reason: 'too_large' })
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
})
