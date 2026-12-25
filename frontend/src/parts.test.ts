import { describe, it, expect } from 'vitest'
import {
  applyPartEvent,
  awaitsContent,
  finishOpenParts,
  foldReasoning,
  reasoningPreview,
  splitTrailingReasoning,
  textOf,
} from './parts'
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

  it('includes a notice text version, never its hidden source', () => {
    expect(
      textOf([
        { id: 'p0', index: 0, type: 'text', text: 'Here.' },
        {
          id: 'p1',
          index: 1,
          type: 'notice',
          kind: 'ui_fallback',
          text: 'n',
          source: 'root = x',
          fallbackText: 'Ramen near Shibuya',
        },
        { id: 'p2', index: 2, type: 'notice', kind: 'truncated', text: 't' },
      ])
    ).toBe('Here.\n\nRamen near Shibuya\n\n')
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

  it('waits while a later step thinks, because its row is folded into the first', () => {
    expect(
      awaitsContent(
        reply([
          { id: 'p0', index: 0, type: 'reasoning', summary: 'A', durationMs: 1000 },
          { id: 'p1', index: 1, type: 'text', text: 'Here.' },
          { id: 'p2', index: 2, type: 'reasoning', summary: 'B' },
        ])
      )
    ).toBe(true)
  })

  it('waits while the first step thinks, so the bubble can show the reasoning', () => {
    expect(awaitsContent(reply([{ id: 'p0', index: 0, type: 'reasoning', summary: 'A' }]))).toBe(
      true
    )
  })

  it('keeps waiting after reasoning ends until the answer starts', () => {
    const thought: Part = { id: 'p0', index: 0, type: 'reasoning', summary: 'A', durationMs: 1000 }
    expect(awaitsContent(reply([thought]))).toBe(true)
    expect(
      awaitsContent(reply([thought, { id: 'p1', index: 1, type: 'text', text: 'Hi' }], 'Hi'))
    ).toBe(false)
  })

  it('waits while a step thinks after a running tool finished', () => {
    expect(
      awaitsContent(
        reply([
          activity('done'),
          { id: 'p1', index: 1, type: 'reasoning', summary: 'B', durationMs: 500 },
        ])
      )
    ).toBe(true)
  })

  it('waits while the only parts render nothing', () => {
    expect(awaitsContent(reply([{ id: 'p0', index: 0, type: 'text', text: ' \n' }], ' \n'))).toBe(
      true
    )
    expect(awaitsContent(reply([{ id: 'p0', index: 0, type: 'sources', sources: [] }]))).toBe(true)
  })

  it('stops waiting once text or a notice shows', () => {
    expect(awaitsContent(reply(undefined, 'Hello'))).toBe(false)
    expect(awaitsContent(reply([{ id: 'p0', index: 0, type: 'text', text: 'Hi' }], 'Hi'))).toBe(
      false
    )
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

describe('foldReasoning', () => {
  const thought = (index: number, summary: string, durationMs?: number): Part => ({
    id: `p${index}`,
    index,
    type: 'reasoning',
    summary,
    ...(durationMs !== undefined && { durationMs }),
  })
  const text = (index: number, value: string): Part => ({
    id: `p${index}`,
    index,
    type: 'text',
    text: value,
  })

  it('folds later reasoning into the first row: durations add up, summaries join in order', () => {
    const folded = foldReasoning([
      thought(0, '**Plan** first', 4000),
      text(1, 'Here.'),
      thought(2, '**Close** second', 1000),
      text(3, 'Done.'),
    ])
    expect(folded).toEqual([
      {
        id: 'p0',
        index: 0,
        type: 'reasoning',
        summary: '**Plan** first\n\n**Close** second',
        durationMs: 5000,
      },
      text(1, 'Here.'),
      text(3, 'Done.'),
    ])
  })

  it('skips empty summaries when joining', () => {
    const [first] = foldReasoning([thought(0, '', 1000), thought(2, 'Only this', 1000)])
    expect(first).toMatchObject({ summary: 'Only this', durationMs: 2000 })
  })

  it('counts only finished later steps while a later step still thinks', () => {
    const [first] = foldReasoning([thought(0, 'A', 4000), text(1, 'x'), thought(2, 'B')])
    expect(first).toMatchObject({ summary: 'A\n\nB', durationMs: 4000 })
  })

  it('keeps the first row open while the first step still thinks', () => {
    const [first] = foldReasoning([thought(0, 'A')])
    expect(first).not.toHaveProperty('durationMs')
  })

  it('returns the parts unchanged when there is at most one reasoning part', () => {
    const parts = [thought(0, 'A', 1000), text(1, 'x')]
    expect(foldReasoning(parts)).toEqual(parts)
  })
})

describe('splitTrailingReasoning', () => {
  const thought = (index: number, summary: string, durationMs?: number): Part => ({
    id: `p${index}`,
    index,
    type: 'reasoning',
    summary,
    ...(durationMs !== undefined && { durationMs }),
  })
  const text = (index: number, value: string): Part => ({
    id: `p${index}`,
    index,
    type: 'text',
    text: value,
  })

  it('takes the reasoning after the last shown answer part', () => {
    const parts = [thought(0, 'A', 1000), text(1, 'Here.'), thought(2, 'B')]
    expect(splitTrailingReasoning(parts)).toEqual({
      rest: [parts[0], parts[1]],
      thinking: 'B',
    })
  })

  it('joins several trailing thoughts and leaves nothing else', () => {
    expect(splitTrailingReasoning([thought(1, 'B'), thought(0, 'A', 1000)])).toEqual({
      rest: [],
      thinking: 'A\n\nB',
    })
  })

  it('returns no thinking once an answer part follows the reasoning', () => {
    const parts = [thought(0, 'A', 1000), text(1, 'Hi')]
    expect(splitTrailingReasoning(parts)).toEqual({ rest: parts, thinking: '' })
  })

  it('looks past parts that show nothing', () => {
    const parts = [thought(0, 'A'), text(1, ' ')]
    expect(splitTrailingReasoning(parts)).toEqual({ rest: [parts[1]], thinking: 'A' })
  })

  it('skips empty summaries when joining', () => {
    expect(splitTrailingReasoning([thought(0, ''), thought(1, 'B')]).thinking).toBe('B')
  })
})

describe('reasoningPreview', () => {
  it('uses the latest heading as the title and the text after it as the tail', () => {
    expect(reasoningPreview('**Plan** one\n\n**Check** two  three')).toEqual({
      title: 'Check',
      tail: 'two three',
    })
  })

  it('has no title when the summary has no heading', () => {
    expect(reasoningPreview('plain\nwords')).toEqual({ tail: 'plain words' })
  })

  it('has an empty tail when only a heading has streamed', () => {
    expect(reasoningPreview('**Only title**')).toEqual({ title: 'Only title', tail: '' })
  })

  it('drops an unfinished bold marker from the tail', () => {
    expect(reasoningPreview('**Plan** first **Nex')).toEqual({ title: 'Plan', tail: 'first Nex' })
  })
})
