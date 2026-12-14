import { describe, it, expect } from 'vitest'
import { PartAssembler } from './parts'

describe('PartAssembler', () => {
  it('opens a text part on the first delta and appends later deltas', () => {
    const parts = new PartAssembler()
    expect(parts.text('Hello')).toEqual([
      { type: 'part.start', index: 0, part: { id: 'p0', index: 0, type: 'text', text: '' } },
      { type: 'part.delta', index: 0, delta: { text: 'Hello' } },
    ])
    expect(parts.text(' world')).toEqual([
      { type: 'part.delta', index: 0, delta: { text: ' world' } },
    ])
  })

  it('ends the open part with its complete text', () => {
    const parts = new PartAssembler()
    parts.text('Hello')
    parts.text(' world')
    expect(parts.close()).toEqual([
      {
        type: 'part.end',
        index: 0,
        part: { id: 'p0', index: 0, type: 'text', text: 'Hello world' },
      },
    ])
    expect(parts.close()).toEqual([])
  })

  it('ignores empty deltas', () => {
    const parts = new PartAssembler()
    expect(parts.text('')).toEqual([])
    expect(parts.parts).toEqual([])
  })

  it('exposes the parts and the concatenated content', () => {
    const parts = new PartAssembler()
    parts.text('A')
    parts.text('B')
    expect(parts.parts).toEqual([{ id: 'p0', index: 0, type: 'text', text: 'AB' }])
    expect(parts.content).toBe('AB')
  })

  it('returns copies so callers cannot change assembled parts', () => {
    const parts = new PartAssembler()
    parts.text('A')
    const snapshot = parts.parts
    parts.text('B')
    expect(snapshot).toEqual([{ id: 'p0', index: 0, type: 'text', text: 'A' }])
  })
})

describe('PartAssembler activity and notice parts', () => {
  const start = {
    type: 'activity' as const,
    phase: 'start' as const,
    id: 'c1',
    tool: 'web_search',
    label: 'Searching the web',
  }
  const end = {
    type: 'activity' as const,
    phase: 'end' as const,
    id: 'c1',
    tool: 'web_search',
    label: 'Searched the web',
    status: 'done' as const,
    durationMs: 1200,
  }

  it('starts a running activity part and ends it with the final label and duration', () => {
    const parts = new PartAssembler()
    expect(parts.activity(start)).toEqual([
      {
        type: 'part.start',
        index: 0,
        part: {
          id: 'p0',
          index: 0,
          type: 'activity',
          tool: 'web_search',
          label: 'Searching the web',
          status: 'running',
        },
      },
    ])
    expect(parts.activity(end)).toEqual([
      {
        type: 'part.end',
        index: 0,
        part: {
          id: 'p0',
          index: 0,
          type: 'activity',
          tool: 'web_search',
          label: 'Searched the web',
          status: 'done',
          durationMs: 1200,
        },
      },
    ])
  })

  it('closes the open text part before an activity and opens a new text part after it', () => {
    const parts = new PartAssembler()
    parts.text('Before')
    const events = parts.activity(start)
    expect(events.map((e) => e.type)).toEqual(['part.end', 'part.start'])
    parts.activity(end)
    const after = parts.text('After')
    expect(after[0]).toEqual({
      type: 'part.start',
      index: 2,
      part: { id: 'p2', index: 2, type: 'text', text: '' },
    })
    expect(parts.content).toBe('BeforeAfter')
  })

  it('ignores the end of an activity that never started', () => {
    expect(new PartAssembler().activity(end)).toEqual([])
  })

  it('emits a complete notice part and keeps it out of the content', () => {
    const parts = new PartAssembler()
    parts.text('Text')
    expect(
      parts.notice('truncated', '⚠️ Response truncated — output token limit reached.')
    ).toEqual([
      {
        type: 'part.end',
        index: 0,
        part: { id: 'p0', index: 0, type: 'text', text: 'Text' },
      },
      {
        type: 'part.start',
        index: 1,
        part: {
          id: 'p1',
          index: 1,
          type: 'notice',
          kind: 'truncated',
          text: '⚠️ Response truncated — output token limit reached.',
        },
      },
      {
        type: 'part.end',
        index: 1,
        part: {
          id: 'p1',
          index: 1,
          type: 'notice',
          kind: 'truncated',
          text: '⚠️ Response truncated — output token limit reached.',
        },
      },
    ])
    expect(parts.content).toBe('Text')
    expect(parts.parts.map((p) => p.type)).toEqual(['text', 'notice'])
  })

  it('ends activities still running when the message closes', () => {
    const parts = new PartAssembler()
    parts.activity(start)
    expect(parts.close()).toEqual([
      {
        type: 'part.end',
        index: 0,
        part: expect.objectContaining({ type: 'activity', status: 'done' }),
      },
    ])
  })
})

describe('PartAssembler close status', () => {
  it('ends activities still running with the given status', () => {
    const parts = new PartAssembler()
    parts.activity({
      type: 'activity',
      phase: 'start',
      id: 's1',
      tool: 'web_search',
      label: 'Searching the web',
    })
    expect(parts.close('error')).toEqual([
      {
        type: 'part.end',
        index: 0,
        part: expect.objectContaining({ type: 'activity', status: 'error' }),
      },
    ])
    expect(parts.parts[0]).toMatchObject({ status: 'error' })
  })
})
