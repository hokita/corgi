import { describe, it, expect } from 'vitest'
import { hasBubble, hostBubbleIndex } from './blocks'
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

describe('hostBubbleIndex', () => {
  it('picks the only bubble', () => {
    expect(hostBubbleIndex([text(0)])).toBe(0)
  })

  it('picks the last bubble when an activity row follows it', () => {
    expect(hostBubbleIndex([text(0), activity(1)])).toBe(0)
  })

  it('finds no host when the reply ends with sources', () => {
    expect(hostBubbleIndex([text(0), sources(1)])).toBe(-1)
  })

  it('picks the bubble after the sources', () => {
    expect(hostBubbleIndex([text(0), sources(1), ui(2), text(3)])).toBe(2)
  })

  it('counts the Thought row as a block before the bubble', () => {
    expect(hostBubbleIndex([reasoning(0), text(1)])).toBe(1)
  })

  it('finds no host without a bubble', () => {
    expect(hostBubbleIndex([reasoning(0)])).toBe(-1)
    expect(hostBubbleIndex([text(0, '  ')])).toBe(-1)
  })
})

describe('hasBubble', () => {
  it('is false before any answer part shows', () => {
    expect(hasBubble([])).toBe(false)
    expect(hasBubble([reasoning(0)])).toBe(false)
    expect(hasBubble([reasoning(0), activity(1)])).toBe(false)
    expect(hasBubble([text(0, '')])).toBe(false)
  })

  it('is true once text or a ui part shows', () => {
    expect(hasBubble([reasoning(0), text(1)])).toBe(true)
    expect(hasBubble([ui(0)])).toBe(true)
  })
})
