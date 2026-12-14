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
