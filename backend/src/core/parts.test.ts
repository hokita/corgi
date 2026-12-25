import { describe, it, expect } from 'vitest'
import { PartAssembler, degradedForStorage, historyText } from './parts'
import type { Part } from './parts'
import { MAX_DEGRADED_TEXT_BYTES } from './limits'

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

  it('carries a notice source on the part, and leaves it off when there is none', () => {
    const parts = new PartAssembler()
    parts.notice('ui_fallback', 'n', { source: 'root = x' })
    parts.notice('truncated', 't')
    expect(parts.parts).toEqual([
      { id: 'p0', index: 0, type: 'notice', kind: 'ui_fallback', text: 'n', source: 'root = x' },
      { id: 'p1', index: 1, type: 'notice', kind: 'truncated', text: 't' },
    ])
  })

  it('puts a notice text version in the content and the history, never its hidden source', () => {
    const parts = new PartAssembler()
    parts.text('Here.')
    parts.notice('ui_fallback', 'n', { source: 'root = x', fallbackText: 'Ramen near Shibuya' })
    parts.notice('truncated', 't')
    expect(parts.parts[1]).toMatchObject({ fallbackText: 'Ramen near Shibuya' })
    expect(parts.content).toBe('Here.\n\nRamen near Shibuya\n\n')
    expect(historyText(parts.parts)).toBe('Here.\n\nRamen near Shibuya\n\n')
    const degraded = degradedForStorage({
      content: parts.content,
      parts: parts.storedParts,
      status: 'complete',
    })
    expect(degraded.content).toBe('Here.\n\nRamen near Shibuya\n\n')
  })

  it('keeps hidden notice sources only up to 64 KiB per message', () => {
    const parts = new PartAssembler()
    const source = 'x'.repeat(16 * 1024)
    for (let i = 0; i < 5; i++) parts.notice('ui_fallback', `n${i}`, { source })
    const kept = parts.parts.map((p) => (p.type === 'notice' ? p.source : undefined))
    expect(kept).toEqual([source, source, source, source, undefined])
    expect(parts.parts.every((p) => p.type === 'notice')).toBe(true)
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

describe('PartAssembler reasoning parts', () => {
  it('opens a reasoning part, streams the summary and ends it with a duration when text starts', () => {
    const parts = new PartAssembler()
    expect(parts.reasoning('**Plan** ')).toEqual([
      {
        type: 'part.start',
        index: 0,
        part: { id: 'p0', index: 0, type: 'reasoning', summary: '' },
      },
      { type: 'part.delta', index: 0, delta: { text: '**Plan** ' } },
    ])
    expect(parts.reasoning('first')).toEqual([
      { type: 'part.delta', index: 0, delta: { text: 'first' } },
    ])
    const events = parts.text('Answer')
    expect(events[0]).toEqual({
      type: 'part.end',
      index: 0,
      part: {
        id: 'p0',
        index: 0,
        type: 'reasoning',
        summary: '**Plan** first',
        durationMs: expect.any(Number),
      },
    })
    expect(events[1]).toMatchObject({ type: 'part.start', index: 1, part: { type: 'text' } })
    expect(parts.content).toBe('Answer')
  })

  it('caps the summary at 8000 characters with an ellipsis', () => {
    const parts = new PartAssembler()
    parts.reasoning('a'.repeat(7990))
    const over = parts.reasoning('b'.repeat(50))
    expect(over).toEqual([{ type: 'part.delta', index: 0, delta: { text: 'b'.repeat(10) } }])
    expect(parts.reasoning('more')).toEqual([])
    const [end] = parts.close()
    expect(end.type === 'part.end' && end.part.type === 'reasoning' && end.part.summary).toBe(
      'a'.repeat(7990) + 'b'.repeat(10) + '…'
    )
  })
})

describe('PartAssembler sources parts', () => {
  const item = {
    type: 'sources' as const,
    queries: ['q'],
    sources: [{ title: 'example.com', url: 'https://example.com/a', domain: 'example.com' }],
    attribution: { provider: 'google', html: '<div>s</div>' },
  }

  it('closes the open text and emits a complete sources part', () => {
    const parts = new PartAssembler()
    parts.text('Grounded answer')
    const events = parts.sources(item)
    const sourcesPart = {
      id: 'p1',
      index: 1,
      type: 'sources',
      queries: ['q'],
      sources: item.sources,
      attribution: item.attribution,
    }
    expect(events).toEqual([
      expect.objectContaining({ type: 'part.end', index: 0 }),
      { type: 'part.start', index: 1, part: sourcesPart },
      { type: 'part.end', index: 1, part: sourcesPart },
    ])
  })

  it('never stores the attribution', () => {
    const parts = new PartAssembler()
    parts.sources(item)
    expect(parts.storedParts).toEqual([
      { id: 'p0', index: 0, type: 'sources', queries: ['q'], sources: item.sources },
    ])
    expect(parts.parts[0]).toHaveProperty('attribution')
  })
})

describe('PartAssembler ui parts', () => {
  const props = {
    title: 'Rent',
    columns: [
      { label: 'City', align: null, format: null },
      { label: 'Yen', align: null, format: 'currency' as const },
    ],
    rows: [{ cells: ['Tokyo', 152000] }],
    caption: null,
  }
  const item = {
    type: 'ui' as const,
    component: 'table' as const,
    version: 1,
    props,
    fallbackText: '| City | Yen |',
  }

  it('closes the open text and sends the ui part complete', () => {
    const parts = new PartAssembler()
    parts.text('Here:')
    const uiPart = {
      id: 'p1',
      index: 1,
      type: 'ui',
      component: 'table',
      version: 1,
      props,
      fallbackText: '| City | Yen |',
    }
    expect(parts.ui(item)).toEqual([
      expect.objectContaining({ type: 'part.end', index: 0 }),
      { type: 'part.start', index: 1, part: uiPart },
      { type: 'part.end', index: 1, part: uiPart },
    ])
    expect(parts.storedParts[1]).toEqual(uiPart)
  })

  it('keeps the fallback text in content so copy and old clients still show the data', () => {
    const parts = new PartAssembler()
    parts.text('Here:')
    parts.ui(item)
    parts.text('Done.')
    expect(parts.content).toBe('Here:\n\n| City | Yen |\n\nDone.')
  })
})

describe('historyText', () => {
  it('replays a ui part as a short stand-in followed by its fallback text', () => {
    const parts: Part[] = [
      { id: 'p0', index: 0, type: 'text', text: 'Here:' },
      {
        id: 'p1',
        index: 1,
        type: 'ui',
        component: 'table',
        version: 1,
        props: {
          title: 'Rent',
          columns: [
            { label: 'City', align: null, format: null },
            { label: 'Yen', align: null, format: 'currency' },
          ],
          rows: [{ cells: ['Tokyo', 152000] }, { cells: ['Osaka', 98000] }],
          caption: null,
        },
        fallbackText: '| City | Yen |',
      },
      { id: 'p2', index: 2, type: 'reasoning', summary: 'hidden' },
      { id: 'p3', index: 3, type: 'text', text: 'Done.' },
    ]
    expect(historyText(parts)).toBe(
      'Here:\n\n[table "Rent": columns City, Yen; 2 rows]\n| City | Yen |\n\nDone.'
    )
  })

  it('replays a ui part with unreadable props as its fallback text only', () => {
    const parts: Part[] = [
      {
        id: 'p0',
        index: 0,
        type: 'ui',
        component: 'bar_chart',
        version: 2,
        props: { unknown: true },
        fallbackText: '| a |',
      },
    ]
    expect(historyText(parts)).toBe('\n\n| a |\n\n')
  })
})

describe('historyText for OpenUI programs', () => {
  it('historyText uses summary', () => {
    const parts: Part[] = [
      {
        id: 'p0',
        index: 0,
        type: 'ui',
        component: 'openui',
        version: 1,
        props: { source: 'root = Card([CardHeader("Kyoto ramen")])' },
        fallbackText: 'Kyoto ramen',
      },
    ]
    expect(historyText(parts)).toBe('\n\n[OpenUI card]\nKyoto ramen\n\n')
  })

  it('stands in for an A2UI surface with its summary, not its messages', () => {
    const parts: Part[] = [
      {
        id: 'p0',
        index: 0,
        type: 'ui',
        component: 'a2ui',
        version: 1,
        props: { messages: [{ version: '1.0', createSurface: { surfaceId: 'answer' } }] },
        fallbackText: 'Kyoto ramen',
      },
    ]
    expect(historyText(parts)).toBe('\n\n[A2UI card]\nKyoto ramen\n\n')
  })
})

describe('degradedForStorage', () => {
  it('keeps the output mode of the message', () => {
    const degraded = degradedForStorage({
      content: 'x',
      status: 'complete',
      outputMode: 'openui',
      parts: [{ id: 'p0', index: 0, type: 'text', text: 'x' }],
    })
    expect(degraded.outputMode).toBe('openui')
  })

  it('flattens the message to one text part, replacing ui parts with a short note', () => {
    const degraded = degradedForStorage({
      content: 'ignored',
      status: 'complete',
      suggestions: ['Next?'],
      parts: [
        { id: 'p0', index: 0, type: 'text', text: 'Here:' },
        {
          id: 'p1',
          index: 1,
          type: 'ui',
          component: 'table',
          version: 1,
          props: {},
          fallbackText: '| huge |',
        },
        { id: 'p2', index: 2, type: 'reasoning', summary: 'plan' },
        { id: 'p3', index: 3, type: 'text', text: 'Done.' },
      ],
    })
    const text = 'Here:\n\n⚠️ A table here was too large to save.\n\nDone.'
    expect(degraded).toEqual({
      content: text,
      status: 'complete',
      suggestions: ['Next?'],
      parts: [{ id: 'p0', index: 0, type: 'text', text }],
    })
  })

  it('caps the text by UTF-8 bytes and says it was shortened', () => {
    const degraded = degradedForStorage({
      content: '',
      status: 'interrupted',
      parts: [{ id: 'p0', index: 0, type: 'text', text: '語'.repeat(400_000) }],
    })
    expect(Buffer.byteLength(degraded.content, 'utf8')).toBeLessThanOrEqual(MAX_DEGRADED_TEXT_BYTES)
    expect(degraded.content.endsWith('\n\n⚠️ This answer was too large to save in full.')).toBe(
      true
    )
    expect(degraded.content).not.toContain('\uFFFD')
    expect(degraded.parts).toEqual([{ id: 'p0', index: 0, type: 'text', text: degraded.content }])
  })
})

describe('historyText for charts', () => {
  it('replays a chart as a short stand-in followed by its fallback table', () => {
    const parts: Part[] = [
      {
        id: 'p0',
        index: 0,
        type: 'ui',
        component: 'line_chart',
        version: 1,
        props: {
          kind: 'line',
          title: 'Rent',
          x: { label: 'Year', type: 'time', values: [2023, 2024] },
          series: [
            { label: 'Tokyo', values: [1, 2] },
            { label: 'Osaka', values: [3, 4] },
          ],
          yLabel: null,
          unit: null,
          stacked: null,
        },
        fallbackText: '| Year | Tokyo | Osaka |',
      },
    ]
    expect(historyText(parts)).toBe(
      '\n\n[line chart "Rent": x Year; series Tokyo, Osaka; 2 points]\n| Year | Tokyo | Osaka |\n\n'
    )
  })
})

describe('historyText for diagrams', () => {
  it('replays a flowchart or state diagram as a short stand-in followed by its outline', () => {
    const props = {
      kind: 'flowchart',
      title: 'Deploy',
      direction: null,
      nodes: [
        { id: 'a', label: 'Build', shape: null, tone: null },
        { id: 'b', label: 'Ship', shape: null, tone: null },
      ],
      edges: [{ from: 'a', to: 'b', label: null }],
      caption: null,
    }
    const part = (component: string, kind: string): Part => ({
      id: 'p0',
      index: 0,
      type: 'ui',
      component,
      version: 1,
      props: { ...props, kind },
      fallbackText: '1. Build',
    })
    expect(historyText([part('flowchart', 'flowchart')])).toBe(
      '\n\n[flowchart "Deploy": 2 nodes, 1 edges]\n1. Build\n\n'
    )
    expect(historyText([part('state_diagram', 'state')])).toBe(
      '\n\n[state diagram "Deploy": 2 nodes, 1 edges]\n1. Build\n\n'
    )
  })
})

describe('historyText for sequence diagrams', () => {
  it('replays a sequence diagram as a short stand-in followed by its outline', () => {
    const part: Part = {
      id: 'p0',
      index: 0,
      type: 'ui',
      component: 'sequence_diagram',
      version: 1,
      props: {
        title: 'Sign-in',
        participants: [
          { id: 'app', label: 'App' },
          { id: 'idp', label: 'Google' },
        ],
        messages: [{ from: 'app', to: 'idp', label: 'redirect', style: null }],
        caption: null,
      },
      fallbackText: '1. App → Google: redirect',
    }
    expect(historyText([part])).toBe(
      '\n\n[sequence diagram "Sign-in": 2 participants, 1 messages]\n1. App → Google: redirect\n\n'
    )
  })
})

describe('historyText for flashcards', () => {
  it('replays a deck as a short stand-in followed by its card list', () => {
    const part: Part = {
      id: 'p0',
      index: 0,
      type: 'ui',
      component: 'flashcards',
      version: 1,
      props: {
        title: 'Mistakes',
        cards: [{ front: 'She is ___ honest person.', back: 'an', note: null, tag: null }],
      },
      fallbackText: '1. She is ___ honest person. → **an**',
    }
    expect(historyText([part])).toBe(
      '\n\n[flashcards "Mistakes": 1 cards]\n1. She is ___ honest person. → **an**\n\n'
    )
  })
})
