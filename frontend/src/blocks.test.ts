import { describe, it, expect } from 'vitest'
import { toSegments, type Segment } from './blocks'
import type { Part } from './types'

const text = (index: number, value = 'Answer'): Part => ({
  id: `p${index}`,
  index,
  type: 'text',
  text: value,
})
const activity = (index: number): Part => ({
  id: `p${index}`,
  index,
  type: 'activity',
  tool: 'web_search',
  label: 'Searched the web',
  status: 'done',
})
const sources = (index: number): Part => ({
  id: `p${index}`,
  index,
  type: 'sources',
  sources: [{ title: 'Rent report', url: 'https://example.com/a' }],
})
const reasoning = (index: number): Part => ({
  id: `p${index}`,
  index,
  type: 'reasoning',
  summary: 'Plan',
  durationMs: 1000,
})
const ui = (index: number): Part => ({
  id: `p${index}`,
  index,
  type: 'ui',
  component: 'table',
  version: 1,
  props: {},
  fallbackText: '| a |',
})

const shape = (segments: Segment[]) =>
  segments.map((s) => (s.kind === 'balloon' ? s.items.map((i) => i.kind) : 'sources'))

describe('toSegments', () => {
  it('puts the Thought row, activity rows and answer in one balloon', () => {
    expect(shape(toSegments([reasoning(0), activity(1), text(2)]))).toEqual([
      ['reasoning', 'activities', 'content'],
    ])
  })

  it('keeps stream order inside the balloon', () => {
    expect(shape(toSegments([activity(0), reasoning(1), text(2)]))).toEqual([
      ['activities', 'reasoning', 'content'],
    ])
  })

  it('splits only at sources', () => {
    expect(shape(toSegments([text(0), sources(1), ui(2), text(3)]))).toEqual([
      ['content'],
      'sources',
      ['content'],
    ])
  })

  it('ends with the sources when nothing follows them', () => {
    expect(shape(toSegments([text(0), sources(1)]))).toEqual([['content'], 'sources'])
  })

  it('has no segments for an empty reply', () => {
    expect(toSegments([])).toEqual([])
  })
})
