import { describe, it, expect, vi } from 'vitest'
import type { ModelAdapter, StepEvent } from '../core/model'
import { StubModelAdapter } from './StubModelAdapter'
import {
  validateChart,
  validateDiagram,
  validateFlashcards,
  validateSequence,
  validateTable,
} from '../ui/shared/catalog'
import { openUIFormat } from '../ui/formats/openui'
import { a2uiFormat } from '../ui/formats/a2ui'
import { openUILibraryFormat } from '../ui/formats/openuiLibrary'
import { a2uiAgentFormat } from '../ui/formats/a2uiAgent'
import { isElement, parseOpenUI } from '../ui/formats/openuiProgram'
import type { ElementNode } from '@openuidev/lang-core'

function elementsNamed(value: unknown, typeName: string): ElementNode[] {
  if (Array.isArray(value)) return value.flatMap((item) => elementsNamed(item, typeName))
  if (typeof value !== 'object' || value === null) return []
  const own = isElement(value) && value.typeName === typeName ? [value] : []
  return [...own, ...Object.values(value).flatMap((child) => elementsNamed(child, typeName))]
}

const STUB_TABLE_FOR_TEST = {
  title: 'Average monthly rent, one-bedroom',
  columns: [
    { label: 'City', align: null, format: null },
    { label: 'Rent (JPY)', align: null, format: 'currency' },
    { label: 'Change', align: null, format: 'percent' },
  ],
  rows: [
    { cells: ['Tokyo', 152000, 4.5] },
    { cells: ['Yokohama', 118000, 3.1] },
    { cells: ['Osaka', 98000, 2.8] },
    { cells: ['Nagoya', 86000, 1.9] },
    { cells: ['Fukuoka', 79000, 3.6] },
    { cells: ['Sapporo', 68000, null] },
  ],
  caption: 'Year-on-year change; Sapporo has no data for last year.',
}

const request = {
  system: '',
  history: [],
  userMessage: 'Hi',
  previousSteps: [],
  tools: [],
  builtinTools: [],
  maxOutputTokens: 1,
  signal: new AbortController().signal,
}

describe('StubModelAdapter', () => {
  it('streams the stub reply and completes the step', async () => {
    const events: StepEvent[] = []
    for await (const e of new StubModelAdapter().streamStep(request)) events.push(e)
    expect(events).toEqual([
      { type: 'text.delta', text: 'This ' },
      { type: 'text.delta', text: 'is a stub reply.' },
      { type: 'step.end', reason: 'complete', providerState: { adapter: 'stub', data: null } },
    ])
  })

  it('returns no suggestions', async () => {
    const adapter: ModelAdapter = new StubModelAdapter()
    const value = await adapter.generateStructured({
      purpose: 'suggestions',
      prompt: 'P',
      schema: { type: 'object' },
    })
    expect(value).toEqual({ suggestions: [] })
  })
})

describe('StubModelAdapter slow mode', () => {
  it('streams a long reply for messages starting with /slow and stops when aborted', async () => {
    vi.useFakeTimers()
    const controller = new AbortController()
    const events: StepEvent[] = []
    const done = (async () => {
      for await (const e of new StubModelAdapter().streamStep({
        ...request,
        userMessage: '/slow hello',
        signal: controller.signal,
      })) {
        events.push(e)
      }
    })()
    await vi.advanceTimersByTimeAsync(450)
    controller.abort()
    await vi.advanceTimersByTimeAsync(1000)
    await done
    vi.useRealTimers()
    const texts = events.flatMap((e) => (e.type === 'text.delta' ? [e.text] : []))
    expect(texts[0]).toBe('Slow reply started.')
    expect(texts.length).toBeGreaterThan(1)
    expect(texts.length).toBeLessThan(10)
    expect(events.some((e) => e.type === 'step.end')).toBe(false)
  })
})

describe('StubModelAdapter scripted turns', () => {
  async function eventsFor(userMessage: string): Promise<StepEvent[]> {
    const events: StepEvent[] = []
    for await (const e of new StubModelAdapter().streamStep({ ...request, userMessage })) {
      events.push(e)
    }
    return events
  }

  it('reports a web search before answering messages starting with /search', async () => {
    const events = await eventsFor('/search rent')
    expect(events.map((e) => e.type)).toEqual([
      'builtin_tool',
      'builtin_tool',
      'text.delta',
      'step.end',
    ])
    expect(events[0]).toEqual({
      type: 'builtin_tool',
      tool: 'web_search',
      phase: 'start',
      callId: 'stub-search',
    })
  })

  it('ends with max_tokens for messages starting with /truncate', async () => {
    const events = await eventsFor('/truncate please')
    expect(events[0]).toEqual({ type: 'text.delta', text: 'This reply was cut short' })
    expect(events[events.length - 1]).toMatchObject({ type: 'step.end', reason: 'max_tokens' })
  })
})

describe('StubModelAdapter multi-step scripts', () => {
  async function stepEvents(userMessage: string, previous: number): Promise<StepEvent[]> {
    const events: StepEvent[] = []
    const previousSteps = Array.from({ length: previous }, () => ({
      providerState: { adapter: 'stub', data: null },
      results: [],
    }))
    for await (const e of new StubModelAdapter().streamStep({
      ...request,
      userMessage,
      previousSteps,
    })) {
      events.push(e)
    }
    return events
  }

  it('writes text with a tool call first and more text in the next step for /multi', async () => {
    const first = await stepEvents('/multi', 0)
    expect(first.map((e) => e.type)).toEqual(['text.delta', 'tool_call', 'step.end'])
    expect(first[1]).toMatchObject({ call: { name: 'get_english_mistakes', callId: 'stub-c0' } })
    const second = await stepEvents('/multi', 1)
    expect(second).toEqual([
      { type: 'text.delta', text: ' Here is the follow-up answer.' },
      expect.objectContaining({ type: 'step.end', reason: 'complete' }),
    ])
  })

  it('calls a tool in every step for /loop', async () => {
    for (const previous of [0, 3, 7]) {
      const events = await stepEvents('/loop', previous)
      expect(events.map((e) => e.type)).toEqual(['tool_call', 'step.end'])
    }
  })

  it('waits until the turn is aborted for /stall', async () => {
    const controller = new AbortController()
    const events: StepEvent[] = []
    const done = (async () => {
      for await (const e of new StubModelAdapter().streamStep({
        ...request,
        userMessage: '/stall',
        signal: controller.signal,
      })) {
        events.push(e)
      }
    })()
    await vi.waitFor(() => expect(events).toEqual([{ type: 'text.delta', text: 'Working on it' }]))
    controller.abort()
    await done
    expect(events).toHaveLength(1)
  })
})

describe('StubModelAdapter reasoning and grounding scripts', () => {
  async function run(userMessage: string, summaries: boolean): Promise<StepEvent[]> {
    const events: StepEvent[] = []
    for await (const e of new StubModelAdapter().streamStep({
      ...request,
      userMessage,
      reasoning: { summaries },
    })) {
      events.push(e)
    }
    return events
  }

  it('streams a thought summary before the answer for /think when summaries are on', async () => {
    const events = await run('/think', true)
    expect(events.map((e) => e.type)).toEqual([
      'reasoning.delta',
      'reasoning.delta',
      'text.delta',
      'step.end',
    ])
  })

  it('streams no thought summary for /think when summaries are off', async () => {
    const events = await run('/think', false)
    expect(events.map((e) => e.type)).toEqual(['text.delta', 'step.end'])
  })

  it('ends /grounded with citations and a Search Suggestions attribution', async () => {
    const events = await run('/grounded', false)
    expect(events.map((e) => e.type)).toEqual([
      'builtin_tool',
      'builtin_tool',
      'text.delta',
      'citations',
      'step.end',
    ])
    const citations = events[3]
    expect(citations.type === 'citations' && citations.sources).toHaveLength(2)
    expect(citations.type === 'citations' && citations.attribution?.provider).toBe('google')
  })
})

describe('StubModelAdapter /table', () => {
  async function run(step: number, toolNames: string[], summaries = false): Promise<StepEvent[]> {
    const events: StepEvent[] = []
    const previousSteps = Array.from({ length: step }, () => ({
      providerState: { adapter: 'stub', data: null },
      results: [],
    }))
    const tools = toolNames.map((name) => ({ name, description: '', inputSchema: {} }))
    for await (const e of new StubModelAdapter().streamStep({
      ...request,
      userMessage: '/table',
      previousSteps,
      tools,
      ...(summaries && { reasoning: { summaries: true } }),
    })) {
      events.push(e)
    }
    return events
  }

  it('calls render_table with a valid table when the tool is offered, then follows up', async () => {
    const first = await run(0, ['render_table'])
    const call = first.find((e) => e.type === 'tool_call')
    expect(call?.type === 'tool_call' && call.call.name).toBe('render_table')
    expect(call?.type === 'tool_call' && validateTable(call.call.args).ok).toBe(true)
    expect(first[first.length - 1]).toMatchObject({ type: 'step.end', reason: 'tool_calls' })
    const second = await run(1, ['render_table'])
    expect(second.map((e) => e.type)).toEqual(['text.delta', 'step.end'])
  })

  it('thinks at the start of every step when summaries are on', async () => {
    const first = await run(0, ['render_table'], true)
    const second = await run(1, ['render_table'], true)
    expect(first[0]).toMatchObject({ type: 'reasoning.delta' })
    expect(second.map((e) => e.type)).toEqual(['reasoning.delta', 'text.delta', 'step.end'])
  })

  it('writes a markdown table when render_table is not offered', async () => {
    const events = await run(0, [])
    expect(events.some((e) => e.type === 'tool_call')).toBe(false)
    const textOut = events.flatMap((e) => (e.type === 'text.delta' ? [e.text] : [])).join('')
    expect(textOut).toContain('| City | Rent (JPY) | Change |')
  })
})

describe('StubModelAdapter /chart', () => {
  async function run(message: string, toolNames: string[], results: unknown[] = []) {
    const events: StepEvent[] = []
    const previousSteps = results.map((result) => ({
      providerState: { adapter: 'stub', data: null },
      results: [
        { callId: 'stub-chart', name: 'render_chart', result: result as Record<string, unknown> },
      ],
    }))
    const tools = toolNames.map((name) => ({ name, description: '', inputSchema: {} }))
    for await (const e of new StubModelAdapter().streamStep({
      ...request,
      userMessage: message,
      previousSteps,
      tools,
    })) {
      events.push(e)
    }
    return events
  }

  it('calls render_chart with a valid line chart when the tool is offered', async () => {
    const events = await run('/chart rents 2022-2026', ['render_chart'])
    const call = events.find((e) => e.type === 'tool_call')
    expect(call?.type === 'tool_call' && call.call.name).toBe('render_chart')
    expect(call?.type === 'tool_call' && validateChart(call.call.args).ok).toBe(true)
  })

  it('follows up with text that reflects whether the chart was accepted', async () => {
    const shown = await run('/chart rents 2022-2026', ['render_chart'], [{ ok: true }])
    expect(shown).toContainEqual({ type: 'text.delta', text: 'Tokyo rose fastest.' })
    const refused = await run('/chart', ['render_chart'], [{ ok: false }])
    expect(refused).toContainEqual({
      type: 'text.delta',
      text: 'I can only chart numbers from a search, a tool or your message.',
    })
  })

  it('writes a markdown table when render_chart is not offered', async () => {
    const events = await run('/chart rents 2022-2026', [])
    expect(events.some((e) => e.type === 'tool_call')).toBe(false)
    const out = events.flatMap((e) => (e.type === 'text.delta' ? [e.text] : [])).join('')
    expect(out).toContain('| Year | Tokyo (JPY) | Osaka (JPY) |')
  })
})

describe('StubModelAdapter /grounded-chart', () => {
  async function run(toolNames: string[], results: unknown[] = [], summaries = false) {
    const events: StepEvent[] = []
    const previousSteps = results.map((result) => ({
      providerState: { adapter: 'stub', data: null },
      results: [
        { callId: 'stub-chart', name: 'render_chart', result: result as Record<string, unknown> },
      ],
    }))
    const tools = toolNames.map((name) => ({ name, description: '', inputSchema: {} }))
    for await (const e of new StubModelAdapter().streamStep({
      ...request,
      userMessage: '/grounded-chart',
      previousSteps,
      tools,
      ...(summaries && { reasoning: { summaries: true } }),
    })) {
      events.push(e)
    }
    return events
  }

  it('writes grounded text, then citations, then a render_chart call in the first step', async () => {
    const events = await run(['render_chart'])
    const kinds = events.map((e) => e.type)
    const text = kinds.indexOf('text.delta')
    const citations = kinds.indexOf('citations')
    const call = kinds.indexOf('tool_call')
    expect(text).toBeGreaterThanOrEqual(0)
    expect(citations).toBeGreaterThan(text)
    expect(call).toBeGreaterThan(citations)
    const chart = events[call]
    expect(chart.type === 'tool_call' && chart.call.name).toBe('render_chart')
    expect(chart.type === 'tool_call' && validateChart(chart.call.args).ok).toBe(true)
    expect(events[events.length - 1]).toMatchObject({ type: 'step.end', reason: 'tool_calls' })
    expect(chart.type === 'tool_call' && chart.call.args).toMatchObject({
      yLabel: 'Monthly rent (JPY)',
      unit: 'JPY',
    })
  })

  it('closes with text in the next step', async () => {
    const events = await run(['render_chart'], [{ ok: true }])
    expect(events).toContainEqual({ type: 'text.delta', text: 'Tokyo rose fastest.' })
    expect(events.some((e) => e.type === 'citations')).toBe(false)
  })

  it('thinks at the start of both steps when summaries are on', async () => {
    const first = await run(['render_chart'], [], true)
    const second = await run(['render_chart'], [{ ok: true }], true)
    expect(first[0]).toMatchObject({ type: 'reasoning.delta' })
    expect(second[0]).toMatchObject({ type: 'reasoning.delta' })
  })

  it('answers like /grounded when render_chart is not offered', async () => {
    const events = await run([])
    expect(events.some((e) => e.type === 'tool_call')).toBe(false)
    expect(events.some((e) => e.type === 'citations')).toBe(true)
  })
})

describe('StubModelAdapter /diagram and /state', () => {
  async function run(message: string, toolNames: string[], step = 0) {
    const events: StepEvent[] = []
    const previousSteps = Array.from({ length: step }, () => ({
      providerState: { adapter: 'stub', data: null },
      results: [],
    }))
    const tools = toolNames.map((name) => ({ name, description: '', inputSchema: {} }))
    for await (const e of new StubModelAdapter().streamStep({
      ...request,
      userMessage: message,
      previousSteps,
      tools,
    })) {
      events.push(e)
    }
    return events
  }

  it.each([
    ['/diagram', 'flowchart', 'Charts need data first.'],
    ['/state', 'state', 'An interrupted reply is saved and refetched.'],
  ])(
    '%s calls render_diagram with a valid %s, then closes with text',
    async (message, kind, closing) => {
      const first = await run(message, ['render_diagram'])
      const call = first.find((e) => e.type === 'tool_call')
      expect(call?.type === 'tool_call' && call.call.name).toBe('render_diagram')
      const valid = call?.type === 'tool_call' ? validateDiagram(call.call.args) : undefined
      expect(valid?.ok && valid.props.kind).toBe(kind)
      expect(first[first.length - 1]).toMatchObject({ type: 'step.end', reason: 'tool_calls' })
      expect(await run(message, ['render_diagram'], 1)).toContainEqual({
        type: 'text.delta',
        text: closing,
      })
    }
  )

  it('writes the outline as text when render_diagram is not offered', async () => {
    const events = await run('/diagram', [])
    expect(events.some((e) => e.type === 'tool_call')).toBe(false)
    const out = events.flatMap((e) => (e.type === 'text.delta' ? [e.text] : [])).join('')
    expect(out).toContain('1. render\\_chart is called')
  })
})

describe('StubModelAdapter /sequence', () => {
  async function run(toolNames: string[], step = 0) {
    const events: StepEvent[] = []
    const previousSteps = Array.from({ length: step }, () => ({
      providerState: { adapter: 'stub', data: null },
      results: [],
    }))
    const tools = toolNames.map((name) => ({ name, description: '', inputSchema: {} }))
    for await (const e of new StubModelAdapter().streamStep({
      ...request,
      userMessage: '/sequence',
      previousSteps,
      tools,
    })) {
      events.push(e)
    }
    return events
  }

  it('calls render_sequence with a valid sequence, then closes with text', async () => {
    const first = await run(['render_sequence'])
    const call = first.find((e) => e.type === 'tool_call')
    expect(call?.type === 'tool_call' && call.call.name).toBe('render_sequence')
    expect(call?.type === 'tool_call' && validateSequence(call.call.args).ok).toBe(true)
    expect(await run(['render_sequence'], 1)).toContainEqual({
      type: 'text.delta',
      text: 'The backend saves the message once, at the end.',
    })
  })

  it('writes the outline as text when render_sequence is not offered', async () => {
    const out = (await run([])).flatMap((e) => (e.type === 'text.delta' ? [e.text] : [])).join('')
    expect(out).toContain('1. Browser → Backend: POST message')
  })
})

describe('StubModelAdapter /quiz and /flashcards', () => {
  async function run(message: string, toolNames: string[], step = 0) {
    const events: StepEvent[] = []
    const previousSteps = Array.from({ length: step }, () => ({
      providerState: { adapter: 'stub', data: null },
      results: [],
    }))
    const tools = toolNames.map((name) => ({ name, description: '', inputSchema: {} }))
    for await (const e of new StubModelAdapter().streamStep({
      ...request,
      userMessage: message,
      previousSteps,
      tools,
    })) {
      events.push(e)
    }
    return events
  }
  const calls = (events: StepEvent[]) =>
    events.flatMap((e) => (e.type === 'tool_call' ? [e.call] : []))

  it('/quiz fetches the mistakes, then calls render_flashcards with a valid deck, then closes', async () => {
    expect(calls(await run('/quiz', ['render_flashcards'])).map((c) => c.name)).toEqual([
      'get_english_mistakes',
    ])
    const cards = calls(await run('/quiz', ['render_flashcards'], 1))
    expect(cards.map((c) => c.name)).toEqual(['render_flashcards'])
    expect(validateFlashcards(cards[0].args).ok).toBe(true)
    expect(await run('/quiz', ['render_flashcards'], 2)).toContainEqual({
      type: 'text.delta',
      text: '3 cards from your saved mistakes.',
    })
  })

  it('/flashcards asks for cards without fetching anything, then explains', async () => {
    expect(calls(await run('/flashcards', ['render_flashcards'])).map((c) => c.name)).toEqual([
      'render_flashcards',
    ])
    expect(await run('/flashcards', ['render_flashcards'], 1)).toContainEqual({
      type: 'text.delta',
      text: 'I need your saved mistakes or notes to make flashcards.',
    })
  })

  it('/quiz writes the card list as text when render_flashcards is not offered', async () => {
    const out = (await run('/quiz', [], 1))
      .flatMap((e) => (e.type === 'text.delta' ? [e.text] : []))
      .join('')
    expect(out).toContain('→ **seeing**')
  })
})

describe('StubModelAdapter ponder mode', () => {
  async function collect(previousSteps: number): Promise<StepEvent[]> {
    vi.useFakeTimers()
    const events: StepEvent[] = []
    const done = (async () => {
      for await (const e of new StubModelAdapter().streamStep({
        ...request,
        userMessage: '/ponder',
        previousSteps: Array.from({ length: previousSteps }, () => ({
          providerState: { adapter: 'stub', data: null },
          results: [],
        })),
      })) {
        events.push(e)
      }
    })()
    await vi.advanceTimersByTimeAsync(1000)
    expect(events).toEqual([])
    await vi.advanceTimersByTimeAsync(2000)
    await done
    vi.useRealTimers()
    return events
  }

  it('waits before calling a hidden tool in the first step', async () => {
    const events = await collect(0)
    expect(events.map((e) => e.type)).toEqual(['tool_call', 'step.end'])
    expect(events[0]).toMatchObject({ call: { name: 'save_english_mistake' } })
  })

  it('waits again before the reply text in the next step', async () => {
    const events = await collect(1)
    expect(events).toEqual([
      { type: 'text.delta', text: 'Here is my answer after pondering.' },
      { type: 'step.end', reason: 'complete', providerState: { adapter: 'stub', data: null } },
    ])
  })
})

describe('StubModelAdapter muse mode', () => {
  async function start(previousSteps: number) {
    vi.useFakeTimers()
    const events: StepEvent[] = []
    const done = (async () => {
      for await (const e of new StubModelAdapter().streamStep({
        ...request,
        userMessage: '/muse',
        previousSteps: Array.from({ length: previousSteps }, () => ({
          providerState: { adapter: 'stub', data: null },
          results: [],
        })),
      })) {
        events.push(e)
      }
    })()
    return { events, done }
  }

  it('streams the first thought slowly before searching, answering and calling a tool', async () => {
    const { events, done } = await start(0)
    await vi.advanceTimersByTimeAsync(500)
    expect(events).toEqual([
      { type: 'reasoning.delta', text: '**Reading the question** I check what is being asked' },
    ])
    await vi.advanceTimersByTimeAsync(1000)
    expect(events).toHaveLength(2)
    await vi.advanceTimersByTimeAsync(1000)
    await done
    vi.useRealTimers()
    expect(events.map((e) => e.type)).toEqual([
      'reasoning.delta',
      'reasoning.delta',
      'builtin_tool',
      'builtin_tool',
      'text.delta',
      'tool_call',
      'step.end',
    ])
    expect(events[1]).toEqual({
      type: 'reasoning.delta',
      text: ' and which sources would help.',
    })
    expect(events[4]).toEqual({ type: 'text.delta', text: 'First, the facts.' })
    expect(events[5]).toMatchObject({ call: { name: 'save_english_mistake' } })
  })

  it('thinks again slowly before the final answer in the next step', async () => {
    const { events, done } = await start(1)
    await vi.advanceTimersByTimeAsync(500)
    expect(events).toEqual([
      { type: 'reasoning.delta', text: '**Wrapping up** I combine the facts into one answer.' },
    ])
    await vi.advanceTimersByTimeAsync(500)
    await done
    vi.useRealTimers()
    expect(events.slice(1)).toEqual([
      { type: 'text.delta', text: 'Here is my answer after musing.' },
      { type: 'step.end', reason: 'complete', providerState: { adapter: 'stub', data: null } },
    ])
  })
})

describe('StubModelAdapter /wide-table', () => {
  async function run(step: number): Promise<StepEvent[]> {
    const events: StepEvent[] = []
    for await (const e of new StubModelAdapter().streamStep({
      ...request,
      userMessage: '/wide-table',
      previousSteps: Array.from({ length: step }, () => ({
        providerState: { adapter: 'stub', data: null },
        results: [],
      })),
      tools: [{ name: 'render_table', description: '', inputSchema: {} }],
    })) {
      events.push(e)
    }
    return events
  }

  it('calls render_table with a valid table of eight columns, then follows up', async () => {
    const first = await run(0)
    const call = first.find((e) => e.type === 'tool_call')
    expect(call?.type === 'tool_call' && call.call.name).toBe('render_table')
    const args = call?.type === 'tool_call' ? call.call.args : null
    expect(validateTable(args).ok).toBe(true)
    const result = validateTable(args)
    expect(result.ok && result.props.columns).toHaveLength(8)
    expect(first[first.length - 1]).toMatchObject({ type: 'step.end', reason: 'tool_calls' })
    const second = await run(1)
    expect(second.map((e) => e.type)).toEqual(['text.delta', 'step.end'])
  })
})

describe('StubModelAdapter /table in OpenUI mode', () => {
  const system = `Rules\n\`\`\`openui-lang\nroot = Stack([])\n\`\`\``

  async function reply(userMessage: string): Promise<{ events: StepEvent[]; text: string }> {
    const events: StepEvent[] = []
    for await (const e of new StubModelAdapter().streamStep({ ...request, system, userMessage })) {
      events.push(e)
    }
    const text = events.flatMap((e) => (e.type === 'text.delta' ? [e.text] : [])).join('')
    return { events, text }
  }

  function block(text: string): string | undefined {
    return /\n```openui-lang\n([\s\S]*?)\n```\n/.exec(text)?.[1]
  }

  it('writes the stub table as an OpenUI block between two sentences, split across deltas', async () => {
    const { events, text } = await reply('/table')
    expect(events.some((e) => e.type === 'tool_call')).toBe(false)
    expect(events.filter((e) => e.type === 'text.delta').length).toBeGreaterThan(2)
    expect(text.startsWith('Here are the rents.\n```openui-lang\n')).toBe(true)
    expect(text.endsWith('\n```\nTokyo is the most expensive.')).toBe(true)
    const decoded = openUIFormat.decode(block(text)!)
    expect(decoded).toMatchObject({ ok: true, items: [{ component: 'table' }] })
    expect(decoded.ok && validateTable(decoded.items[0].args)).toMatchObject({ ok: true })
    expect(decoded.ok && decoded.items[0].args).toEqual(STUB_TABLE_FOR_TEST)
  })

  it('writes a block that does not parse for /table-broken', async () => {
    const { text } = await reply('/table-broken')
    expect(openUIFormat.decode(block(text)!).ok).toBe(false)
  })

  it('puts an HTML payload in a cell for /table-html', async () => {
    const { text } = await reply('/table-html')
    const decoded = openUIFormat.decode(block(text)!)
    expect(decoded).toMatchObject({
      ok: true,
      items: [{ args: { rows: [{ cells: ['<img src=x onerror=alert(1)>', 1] }] } }],
    })
  })

  it('never closes the block for /table-unclosed', async () => {
    const { text } = await reply('/table-unclosed')
    expect(text).toContain('```openui-lang\n')
    expect(text.trimEnd().endsWith('```')).toBe(false)
  })
})

describe('StubModelAdapter /table in A2UI mode', () => {
  const system = `Rules\n\`\`\`a2ui\n[]\n\`\`\``

  async function reply(userMessage: string): Promise<{ events: StepEvent[]; text: string }> {
    const events: StepEvent[] = []
    for await (const e of new StubModelAdapter().streamStep({ ...request, system, userMessage })) {
      events.push(e)
    }
    const text = events.flatMap((e) => (e.type === 'text.delta' ? [e.text] : [])).join('')
    return { events, text }
  }

  function block(text: string): string | undefined {
    return /\n```a2ui\n([\s\S]*?)\n```\n/.exec(text)?.[1]
  }

  it('writes the stub table as an A2UI block between two sentences, split across deltas', async () => {
    const { events, text } = await reply('/table')
    expect(events.some((e) => e.type === 'tool_call')).toBe(false)
    expect(events.filter((e) => e.type === 'text.delta').length).toBeGreaterThan(2)
    expect(text.startsWith('Here are the rents.\n```a2ui\n')).toBe(true)
    expect(text.endsWith('\n```\nTokyo is the most expensive.')).toBe(true)
    const decoded = a2uiFormat.decode(block(text)!)
    expect(decoded.ok && decoded.items[0].args).toEqual(STUB_TABLE_FOR_TEST)
  })

  it('writes a block that does not parse for /table-broken', async () => {
    const { text } = await reply('/table-broken')
    expect(a2uiFormat.decode(block(text)!)).toMatchObject({ ok: false, code: 'syntax' })
  })

  it('puts an HTML payload in a cell for /table-html', async () => {
    const { text } = await reply('/table-html')
    expect(a2uiFormat.decode(block(text)!)).toMatchObject({
      ok: true,
      items: [{ args: { rows: [{ cells: ['<img src=x onerror=alert(1)>', 1] }] } }],
    })
  })

  it('never closes the block for /table-unclosed', async () => {
    const { text } = await reply('/table-unclosed')
    expect(text).toContain('```a2ui\n')
    expect(text.trimEnd().endsWith('```')).toBe(false)
  })

  it('keeps writing OpenUI in OpenUI mode', async () => {
    const events: StepEvent[] = []
    for await (const e of new StubModelAdapter().streamStep({
      ...request,
      system: 'x\n```openui-lang\ny',
      userMessage: '/table',
    })) {
      events.push(e)
    }
    const text = events.flatMap((e) => (e.type === 'text.delta' ? [e.text] : [])).join('')
    expect(text).toContain('```openui-lang\n')
  })
})

describe('StubModelAdapter OpenUI library commands', () => {
  const system = openUILibraryFormat.prompt([])

  async function reply(userMessage: string, prompt = system): Promise<string> {
    let text = ''
    for await (const e of new StubModelAdapter().streamStep({
      ...request,
      system: prompt,
      userMessage,
    })) {
      if (e.type === 'text.delta') text += e.text
    }
    return text
  }

  function block(text: string): string | undefined {
    return /\n```openui-lang\n([\s\S]*?)\n```\n/.exec(text)?.[1]
  }

  it('/openui-card writes a card with steps, an accordion and follow-ups that decodes', async () => {
    const text = await reply('/openui-card')
    const source = block(text)!
    expect(openUILibraryFormat.decode(source)).toMatchObject({
      ok: true,
      items: [{ component: 'openui' }],
    })
    expect(source).toContain('Steps(')
    expect(source).toContain('Accordion(')
    expect(source).not.toContain('FollowUp')
  })

  it('/openui-form writes a form with a submit action that decodes', async () => {
    const source = block(await reply('/openui-form'))!
    expect(openUILibraryFormat.decode(source)).toMatchObject({ ok: true })
    expect(source).toContain('Form(')
    expect(source).toContain('RadioGroup(')
    expect(source).toContain('@ToAssistant(')
  })

  it('/openui-form gives every radio option a value and a description', async () => {
    const source = block(await reply('/openui-form'))
    const items = elementsNamed(parseOpenUI(source ?? ''), 'RadioItem')
    expect(items.map((item) => item.props)).toEqual([
      { label: 'Low', value: 'low', description: 'Hostels and street food' },
      { label: 'Moderate', value: 'moderate', description: 'Hotels and local dining' },
      { label: 'Relaxed', value: 'relaxed', description: '2-3 sights a day' },
      { label: 'Packed', value: 'packed', description: 'As much as possible' },
    ])
  })

  it('/openui-image writes an Image the library rejects', async () => {
    const source = block(await reply('/openui-image'))!
    expect(openUILibraryFormat.decode(source)).toMatchObject({
      ok: false,
      code: 'unknown_component',
    })
  })

  it('answers in text without the library prompt', async () => {
    const text = await reply('/openui-card', 'Rules')
    expect(text).not.toContain('```')
    expect(text).toContain('OpenUI library')
  })
})

async function tableReply(
  system: string,
  userMessage: string
): Promise<{ deltas: string[]; text: string }> {
  const deltas: string[] = []
  for await (const e of new StubModelAdapter().streamStep({ ...request, system, userMessage })) {
    if (e.type === 'text.delta') deltas.push(e.text)
  }
  return { deltas, text: deltas.join('') }
}

describe('StubModelAdapter /table with the OpenUI library', () => {
  const system = openUILibraryFormat.prompt([])
  const reply = (userMessage: string) => tableReply(system, userMessage)

  function block(text: string): string {
    return /\n```openui-lang\n([\s\S]*?)\n```\n/.exec(text)?.[1] ?? ''
  }

  it('writes the stub table as library columns between two sentences, split across deltas', async () => {
    const { deltas, text } = await reply('/table')
    expect(deltas.length).toBeGreaterThan(2)
    expect(text.startsWith('Here are the rents.\n```openui-lang\n')).toBe(true)
    expect(text.endsWith('\n```\nTokyo is the most expensive.')).toBe(true)
    expect(openUILibraryFormat.decode(block(text))).toMatchObject({ ok: true })
    const columns = elementsNamed(parseOpenUI(block(text)), 'Col').map((col) => col.props)
    expect(columns).toEqual([
      {
        label: 'City',
        data: ['Tokyo', 'Yokohama', 'Osaka', 'Nagoya', 'Fukuoka', 'Sapporo'],
        type: 'string',
      },
      {
        label: 'Rent (JPY)',
        data: [152000, 118000, 98000, 86000, 79000, 68000],
        type: 'number',
      },
      { label: 'Change (%)', data: [4.5, 3.1, 2.8, 1.9, 3.6, null], type: 'number' },
    ])
  })

  it('writes a block the library rejects for /table-broken', async () => {
    const { text } = await reply('/table-broken')
    expect(openUILibraryFormat.decode(block(text)).ok).toBe(false)
  })

  it('puts an HTML payload in a column for /table-html', async () => {
    const { text } = await reply('/table-html')
    expect(openUILibraryFormat.decode(block(text))).toMatchObject({ ok: true })
    expect(elementsNamed(parseOpenUI(block(text)), 'Col')[0]?.props.data).toEqual([
      '<img src=x onerror=alert(1)>',
    ])
  })

  it('never closes the block for /table-unclosed', async () => {
    const { text } = await reply('/table-unclosed')
    expect(text).toContain('```openui-lang\n')
    expect(text.trimEnd().endsWith('```')).toBe(false)
  })
})

describe('StubModelAdapter /table with the A2UI agent catalog', () => {
  const system = a2uiAgentFormat.prompt([])
  const reply = (userMessage: string) => tableReply(system, userMessage)

  function block(text: string): string {
    return /\n<a2ui>\n([\s\S]*?)\n<\/a2ui>\n/.exec(text)?.[1] ?? ''
  }

  it('writes the stub table as a tag block between two sentences, split across deltas', async () => {
    const { deltas, text } = await reply('/table')
    expect(deltas.length).toBeGreaterThan(2)
    expect(text.startsWith('Here are the rents.\n<a2ui>\n')).toBe(true)
    expect(text.endsWith('\n</a2ui>\nTokyo is the most expensive.')).toBe(true)
    const decoded = a2uiAgentFormat.decode(block(text))
    expect(decoded).toMatchObject({ ok: true })
    const messages = JSON.stringify(decoded.ok && decoded.items[0].args)
    expect(messages).toContain(JSON.stringify(STUB_TABLE_FOR_TEST.rows))
    expect(messages).toContain(STUB_TABLE_FOR_TEST.caption)
  })

  it('writes a block that does not decode for /table-broken, with an intro the text version keeps', async () => {
    const { text } = await reply('/table-broken')
    const decoded = a2uiAgentFormat.decode(block(text))
    expect(decoded.ok).toBe(false)
    expect(decoded.textVersion?.()).toBe('Rents for six cities.')
  })

  it('puts an HTML payload in a cell for /table-html', async () => {
    const { text } = await reply('/table-html')
    const decoded = a2uiAgentFormat.decode(block(text))
    expect(decoded).toMatchObject({ ok: true })
    expect(JSON.stringify(decoded.ok && decoded.items[0].args)).toContain(
      JSON.stringify(['<img src=x onerror=alert(1)>', 1])
    )
  })

  it('never closes the block for /table-unclosed, after an intro the text version keeps', async () => {
    const { text } = await reply('/table-unclosed')
    expect(text).toContain('<a2ui>\n')
    expect(text).not.toContain('</a2ui>')
    const source = text.slice(text.indexOf('<a2ui>\n') + '<a2ui>\n'.length)
    expect(a2uiAgentFormat.decode(source).textVersion?.()).toBe('Rents for six cities.')
  })
})

describe('StubModelAdapter A2UI agent SDK commands', () => {
  const system = a2uiAgentFormat.prompt([])

  async function reply(userMessage: string, prompt = system): Promise<string[]> {
    const deltas: string[] = []
    for await (const e of new StubModelAdapter().streamStep({
      ...request,
      system: prompt,
      userMessage,
    })) {
      if (e.type === 'text.delta') deltas.push(e.text)
    }
    return deltas
  }

  function block(text: string): string | undefined {
    return /\n<a2ui>\n([\s\S]*?)\n<\/a2ui>\n/.exec(text)?.[1]
  }

  it('/a2ui-form writes a tag block split across deltas with a bound form that decodes', async () => {
    const deltas = await reply('/a2ui-form')
    expect(deltas.length).toBeGreaterThan(1)
    const source = block(deltas.join(''))!
    expect(a2uiAgentFormat.decode(source)).toMatchObject({ ok: true })
    expect(source).toContain('ChoicePicker(')
    expect(source).toContain('TextField(')
    expect(source).toContain('$/form/')
    expect(source).toContain('Event(')
    expect(source).not.toMatch(/\?\w+\(/)
  })

  it('/a2ui-tabs writes tabs with a corgi table that decode', async () => {
    const source = block((await reply('/a2ui-tabs')).join(''))!
    expect(a2uiAgentFormat.decode(source)).toMatchObject({ ok: true })
    expect(source).toContain('Tabs(')
    expect(source).toContain('Table(')
  })

  it('says the format is off when the prompt is not the A2UI SDK prompt', async () => {
    expect((await reply('/a2ui-form', 'plain')).join('')).toBe(
      'The A2UI agent SDK is not enabled for this reply.'
    )
  })
})
