import { describe, it, expect } from 'vitest'
import { applyPartEvent, awaitsContent, finishOpenParts, textOf } from './parts'
import type { Part } from './types'

const start: Part = { id: 'p0', index: 0, type: 'text', text: '' }

describe('applyPartEvent', () => {
  it('adds a started part and appends deltas in order', () => {
    let parts = applyPartEvent([], { type: 'part.start', index: 0, part: start })
    parts = applyPartEvent(parts, { type: 'part.delta', index: 0, delta: { text: 'Hel' } })
    parts = applyPartEvent(parts, { type: 'part.delta', index: 0, delta: { text: 'lo' } })
    expect(parts).toEqual([{ id: 'p0', index: 0, type: 'text', text: 'Hello' }])
  })

  it('replaces the part with the authoritative copy on part.end', () => {
    const parts = applyPartEvent([{ id: 'p0', index: 0, type: 'text', text: 'Hel' }], {
      type: 'part.end',
      index: 0,
      part: { id: 'p0', index: 0, type: 'text', text: 'Hello' },
    })
    expect(parts).toEqual([{ id: 'p0', index: 0, type: 'text', text: 'Hello' }])
  })

  it('ignores deltas for parts that were never started', () => {
    const parts = applyPartEvent([], { type: 'part.delta', index: 3, delta: { text: 'x' } })
    expect(parts).toEqual([])
  })

  it('does not mutate the previous array', () => {
    const before: Part[] = [{ id: 'p0', index: 0, type: 'text', text: 'A' }]
    applyPartEvent(before, { type: 'part.delta', index: 0, delta: { text: 'B' } })
    expect(before).toEqual([{ id: 'p0', index: 0, type: 'text', text: 'A' }])
  })
})

describe('textOf', () => {
  it('joins text parts in index order', () => {
    expect(
      textOf([
        { id: 'p1', index: 1, type: 'text', text: ' world' },
        { id: 'p0', index: 0, type: 'text', text: 'Hello' },
      ])
    ).toBe('Hello world')
  })
})

describe('applyPartEvent and textOf with activity and notice parts', () => {
  const activity: Part = {
    id: 'p0',
    index: 0,
    type: 'activity',
    tool: 'web_search',
    label: 'Searching the web',
    status: 'running',
  }

  it('ignores text deltas aimed at an activity part', () => {
    const parts = applyPartEvent([activity], {
      type: 'part.delta',
      index: 0,
      delta: { text: 'x' },
    })
    expect(parts).toEqual([activity])
  })

  it('joins only text parts', () => {
    expect(
      textOf([
        activity,
        { id: 'p1', index: 1, type: 'text', text: 'Answer' },
        { id: 'p2', index: 2, type: 'notice', kind: 'truncated', text: 'Truncated' },
      ])
    ).toBe('Answer')
  })
})

describe('reasoning parts in the reducer', () => {
  it('appends deltas to a reasoning summary', () => {
    const parts = applyPartEvent([{ id: 'p0', index: 0, type: 'reasoning', summary: '**Plan**' }], {
      type: 'part.delta',
      index: 0,
      delta: { text: ' more' },
    })
    expect(parts).toEqual([{ id: 'p0', index: 0, type: 'reasoning', summary: '**Plan** more' }])
  })

  it('finishes an open reasoning part and running activities when a turn ends early', () => {
    expect(
      finishOpenParts([
        { id: 'p0', index: 0, type: 'reasoning', summary: 'Plan' },
        {
          id: 'p1',
          index: 1,
          type: 'activity',
          tool: 'web_search',
          label: 'Searching the web',
          status: 'running',
        },
      ])
    ).toEqual([
      { id: 'p0', index: 0, type: 'reasoning', summary: 'Plan', durationMs: 0 },
      {
        id: 'p1',
        index: 1,
        type: 'activity',
        tool: 'web_search',
        label: 'Searching the web',
        status: 'error',
      },
    ])
  })
})

describe('textOf with ui parts', () => {
  it('includes the fallback text of ui parts, as the server builds content', () => {
    const parts: Part[] = [
      { id: 'p0', index: 0, type: 'text', text: 'Here:' },
      {
        id: 'p1',
        index: 1,
        type: 'ui',
        component: 'table',
        version: 1,
        props: {},
        fallbackText: '| a |',
      },
      { id: 'p2', index: 2, type: 'text', text: 'Done.' },
    ]
    expect(textOf(parts)).toBe('Here:\n\n| a |\n\nDone.')
  })
})

describe('awaitsContent', () => {
  const reply = (parts?: Part[], content = '') => ({
    role: 'assistant' as const,
    content,
    createdAt: '',
    ...(parts && { parts }),
  })
  const activity = (status: 'running' | 'done' | 'error'): Part => ({
    id: 'a0',
    index: 0,
    type: 'activity',
    tool: 'web_search',
    label: 'Searched the web',
    status,
  })

  it('waits while the reply has no content and no parts', () => {
    expect(awaitsContent(reply())).toBe(true)
  })

  it('waits while the only parts render nothing', () => {
    expect(awaitsContent(reply([{ id: 'p0', index: 0, type: 'text', text: ' \n' }], ' \n'))).toBe(
      true
    )
    expect(awaitsContent(reply([{ id: 'p0', index: 0, type: 'sources', sources: [] }]))).toBe(true)
  })

  it('stops waiting once text, reasoning or a notice shows', () => {
    expect(awaitsContent(reply(undefined, 'Hello'))).toBe(false)
    expect(awaitsContent(reply([{ id: 'p0', index: 0, type: 'text', text: 'Hi' }], 'Hi'))).toBe(
      false
    )
    expect(awaitsContent(reply([{ id: 'p0', index: 0, type: 'reasoning', summary: '' }]))).toBe(
      false
    )
    expect(
      awaitsContent(
        reply([{ id: 'p0', index: 0, type: 'reasoning', summary: '', durationMs: 2000 }])
      )
    ).toBe(false)
    expect(
      awaitsContent(
        reply([{ id: 'p0', index: 0, type: 'notice', kind: 'truncated', text: 'Cut short' }])
      )
    ).toBe(false)
  })

  it('leaves a running activity to show its own progress', () => {
    expect(awaitsContent(reply([activity('running')]))).toBe(false)
  })

  it('waits again when the next step has shown nothing after a finished tool or a table', () => {
    expect(awaitsContent(reply([activity('done')]))).toBe(true)
    expect(awaitsContent(reply([activity('error')]))).toBe(true)
    expect(
      awaitsContent(
        reply([
          { id: 'p0', index: 0, type: 'text', text: 'Here' },
          {
            id: 'p1',
            index: 1,
            type: 'ui',
            component: 'table',
            version: 1,
            props: {},
            fallbackText: '| a |',
          },
        ])
      )
    ).toBe(true)
    expect(
      awaitsContent(
        reply([activity('done'), { id: 'p1', index: 1, type: 'text', text: 'Done' }], 'Done')
      )
    ).toBe(false)
  })
})
