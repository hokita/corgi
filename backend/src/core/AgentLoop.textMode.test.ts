import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { StreamItem, TurnOptions } from '../providers/AIProvider'
import { AgentLoop } from './AgentLoop'
import type { AgentLoopOptions } from './AgentLoop'
import { ScriptedAdapter, stepEnd, text } from './testing/ScriptedAdapter'
import type { ModelAdapter, StepEvent, StepRequest } from './model'
import { MAX_UI_PARTS } from './limits'
import type { Decoded, OutputFormat } from '../ui/formats/types'
import type { TableProps } from '../ui/shared/catalog'
import { openUILibraryFormat } from '../ui/formats/openuiLibrary'
import { a2uiAgentFormat } from '../ui/formats/a2uiAgent'

const table: TableProps = {
  title: 'Rent',
  columns: [
    { label: 'City', align: null, format: null },
    { label: 'Yen', align: null, format: 'currency' },
  ],
  rows: [{ cells: ['Tokyo', 152000] }],
  caption: null,
}

const chart = {
  kind: 'bar',
  title: 'Rent',
  x: { label: 'City', type: 'category', values: ['Tokyo', 'Osaka'] },
  series: [{ label: 'Rent', values: [152000, 98000] }],
  yLabel: null,
  unit: null,
  stacked: null,
}

const fakeFormat: OutputFormat = {
  mode: 'openui',
  fence: 'fake-ui',
  label: 'Fake UI',
  prompt: (components) => `FAKE PROMPT for ${components.join(',')}`,
  decode(source): Decoded {
    if (source.endsWith('TABLE')) return { ok: true, items: [{ component: 'table', args: table }] }
    if (source === 'CHART') return { ok: true, items: [{ component: 'chart', args: chart }] }
    return { ok: false, code: 'syntax', errors: ['bad'] }
  },
}

const options: AgentLoopOptions = {
  webSearch: false,
  maxSteps: 5,
  uiComponents: ['table', 'chart'],
  formats: { openui: fakeFormat },
}

const openui: TurnOptions = { outputMode: 'openui' }

const twoPass: AgentLoopOptions = { ...options, maxSteps: undefined }

async function run(
  adapter: ModelAdapter,
  turn: TurnOptions | undefined = openui,
  opts = options,
  message = 'show rents'
) {
  const items: StreamItem[] = []
  for await (const item of new AgentLoop(adapter, opts).chatStream(
    [],
    message,
    vi.fn(),
    undefined,
    turn
  )) {
    items.push(item)
  }
  return items
}

function kinds(items: StreamItem[]): string[] {
  return items.map((i) => {
    if (typeof i === 'string') return `text:${i}`
    if (i.type === 'activity') return `activity.${i.phase}`
    if (i.type === 'notice') return `notice:${i.kind}`
    if (i.type === 'ui') return `ui:${i.component}`
    return i.type
  })
}

class ThrowingOnAbortAdapter implements ModelAdapter {
  readonly name = 'throwing'

  constructor(private readonly deltas: string[]) {}

  async *streamStep(req: StepRequest): AsyncIterable<StepEvent> {
    for (const delta of this.deltas) yield text(delta)
    await new Promise<void>((resolve) => {
      if (req.signal.aborted) resolve()
      req.signal.addEventListener('abort', () => resolve(), { once: true })
    })
    throw new DOMException('This operation was aborted', 'AbortError')
  }

  async generateStructured(): Promise<unknown> {
    return { suggestions: [] }
  }
}

function logged(event: string): Record<string, unknown>[] {
  return vi
    .mocked(console.log)
    .mock.calls.map(([arg]) => (typeof arg === 'string' ? arg : ''))
    .filter((line) => line.includes(`"${event}"`))
    .map((line) => JSON.parse(line))
}

function reply(...steps: StepEvent[][]): ScriptedAdapter {
  return new ScriptedAdapter(steps)
}

beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {})
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('AgentLoop text output mode', () => {
  it('offers no render tools and appends the format prompt to the system prompt', async () => {
    const adapter = reply([text('Hi'), stepEnd()])
    await run(adapter)
    const [request] = adapter.requests
    expect(request.tools.map((t) => t.name).filter((n) => n.startsWith('render_'))).toEqual([])
    expect(request.system.endsWith('\n\nFAKE PROMPT for table,chart')).toBe(true)
  })

  it('runs as tools when the mode has no format', async () => {
    const adapter = reply([text('Hi'), stepEnd()])
    await run(adapter, { outputMode: 'a2ui' })
    const [request] = adapter.requests
    expect(request.tools.map((t) => t.name)).toContain('render_table')
    expect(request.system).not.toContain('FAKE PROMPT')
  })

  it('runs as tools in the two-pass loop', async () => {
    const adapter = reply([text('Hi'), stepEnd()])
    await run(adapter, openui, { ...options, maxSteps: undefined })
    expect(adapter.requests[0].system).not.toContain('FAKE PROMPT')
  })

  it('streams the text, then the ui item, then the text after the block', async () => {
    const items = await run(
      reply([text('Here:\n```fake-ui\nTA'), text('BLE\n```\nDone.'), stepEnd()])
    )
    expect(kinds(items).filter((k) => !k.startsWith('activity'))).toEqual([
      'text:Here:\n',
      'ui:table',
      'text:Done.',
    ])
  })

  it('shows a Building UI activity from the block start until the block is handled', async () => {
    const items = await run(reply([text('```fake-ui\nTABLE\n```\n'), stepEnd()]))
    expect(kinds(items)).toEqual(['activity.start', 'ui:table', 'activity.end'])
    expect(items[0]).toMatchObject({ type: 'activity', phase: 'start', label: 'Building UI' })
    expect(items[2]).toMatchObject({ type: 'activity', phase: 'end', status: 'done' })
  })

  it('ends the activity with an error and falls back when the block is invalid', async () => {
    const items = await run(reply([text('```fake-ui\nnope\n```\n'), stepEnd()]))
    expect(kinds(items)).toEqual([
      'activity.start',
      'notice:ui_fallback',
      'text:\n\n```\nnope\n```\n\n',
      'activity.end',
    ])
    expect(items[3]).toMatchObject({ status: 'error' })
  })

  it('falls back when the block is never closed', async () => {
    const items = await run(reply([text('Hi\n```fake-ui\nTAB'), stepEnd()]))
    expect(kinds(items)).toContain('notice:ui_fallback')
    expect(items.find((i) => typeof i !== 'string' && i.type === 'notice')).toMatchObject({
      text: "Couldn't show this as UI (the Fake UI block was cut off), so here it is as text.",
    })
  })

  it('falls back when the turn is cancelled mid-block', async () => {
    const abort = new AbortController()
    const adapter = reply([text('Hi\n```fake-ui\nTAB'), text('LE'), stepEnd()])
    const items: StreamItem[] = []
    for await (const item of new AgentLoop(adapter, options).chatStream(
      [],
      'show rents',
      vi.fn(),
      abort.signal,
      openui
    )) {
      items.push(item)
      if (typeof item !== 'string' && item.type === 'activity' && item.phase === 'start') {
        abort.abort()
      }
    }
    const tail = kinds(items).slice(-3)
    expect(tail[0]).toBe('notice:ui_fallback')
    expect(tail[1]).toBe('text:\n\n```\nTAB\n```\n\n')
    expect(tail[2]).toBe('activity.end')
  })

  it('falls back when the adapter throws on cancel mid-block', async () => {
    const abort = new AbortController()
    const adapter = new ThrowingOnAbortAdapter(['Hi\n```fake-ui\nTAB'])
    const items: StreamItem[] = []
    for await (const item of new AgentLoop(adapter, options).chatStream(
      [],
      'show rents',
      vi.fn(),
      abort.signal,
      openui
    )) {
      items.push(item)
      if (typeof item !== 'string' && item.type === 'activity' && item.phase === 'start') {
        abort.abort()
      }
    }
    expect(kinds(items).slice(-3)).toEqual([
      'notice:ui_fallback',
      'text:\n\n```\nTAB\n```\n\n',
      'activity.end',
    ])
  })

  it('falls back when the adapter throws at the turn deadline mid-block', async () => {
    const adapter = new ThrowingOnAbortAdapter(['Hi\n```fake-ui\nTAB'])
    const items = await run(adapter, openui, {
      ...options,
      turnDeadlineMs: 20,
    })
    expect(kinds(items)).toContain('notice:ui_fallback')
    expect(items).toContainEqual('\n\n```\nTAB\n```\n\n')
    expect(kinds(items).at(-1)).toBe('notice:deadline')
  })

  it('does not let identical rows inside a block trip the repetition guard', async () => {
    const rows = Array.from({ length: 80 }, () => '{cells: [null, null]},').join('\n')
    const items = await run(
      reply([text('```fake-ui\n'), text(rows), text('\nTABLE\n```\nok'), stepEnd()])
    )
    expect(kinds(items)).toContain('ui:table')
    expect(kinds(items)).not.toContain('notice:repetition')
    expect(kinds(items).at(-1)).toBe('text:ok')
  })

  it('still stops repeated text outside a block', async () => {
    const rows = Array.from({ length: 80 }, () => '{cells: [null, null]},').join('\n')
    const items = await run(reply([text(rows), stepEnd()]))
    expect(kinds(items)).toContain('notice:repetition')
  })

  it(`shows at most ${MAX_UI_PARTS} components as ui items and the rest as text`, async () => {
    const blocks = Array.from({ length: MAX_UI_PARTS + 1 }, () => '```fake-ui\nTABLE\n```\n').join(
      ''
    )
    const items = await run(reply([text(blocks), stepEnd()]))
    expect(kinds(items).filter((k) => k === 'ui:table')).toHaveLength(MAX_UI_PARTS)
    expect(items.filter((i) => typeof i === 'string' && i.includes('Tokyo'))).toHaveLength(1)
  })

  it('applies the chart data guard with the same turn state as tools mode', async () => {
    const refused = await run(reply([text('```fake-ui\nCHART\n```\n'), stepEnd()]))
    expect(kinds(refused)).toContain('notice:ui_fallback')
    const shown = await run(
      reply([text('```fake-ui\nCHART\n```\n'), stepEnd()]),
      openui,
      options,
      'chart 152000 and 98000'
    )
    expect(kinds(shown)).toContain('ui:bar_chart')
  })

  it('shows a chart whose search grounding arrives in a later chunk than its block, as tools mode would', async () => {
    const items = await run(
      reply([
        text('Rents:\n```fake-ui\nCHART\n```\n'),
        { type: 'builtin_tool', tool: 'web_search', phase: 'start', callId: 'web_search-0' },
        { type: 'builtin_tool', tool: 'web_search', phase: 'end', callId: 'web_search-0' },
        text('Rents rose.'),
        {
          type: 'citations',
          queries: ['rent'],
          sources: [{ title: 'Rent', url: 'https://example.com/rent' }],
        },
        stepEnd(),
      ])
    )
    expect(kinds(items)).toContain('ui:bar_chart')
    expect(kinds(items)).not.toContain('notice:ui_fallback')
    const block = items.filter(
      (i) => typeof i !== 'string' && i.type === 'activity' && i.tool === 'ui_block'
    )
    expect(block.map((i) => typeof i !== 'string' && i.type === 'activity' && i.phase)).toEqual([
      'start',
      'end',
    ])
    expect(block[1]).toMatchObject({ status: 'done' })
  })

  it('still refuses a chart without data once the step ends, without delaying the text', async () => {
    const items = await run(reply([text('```fake-ui\nCHART\n```\nAfter.'), stepEnd()]))
    const order = kinds(items).filter((k) => k !== 'activity.start' && k !== 'activity.end')
    expect(order).toEqual(['text:After.', 'notice:ui_fallback', 'text:\n\n```\nCHART\n```\n\n'])
  })

  it('does not delay a component that passes at once', async () => {
    const items = await run(reply([text('```fake-ui\nTABLE\n```\nAfter.'), stepEnd()]))
    expect(kinds(items).filter((k) => !k.startsWith('activity'))).toEqual([
      'ui:table',
      'text:After.',
    ])
  })

  it('refuses a held chart when the turn is cancelled before the step ends', async () => {
    const abort = new AbortController()
    const adapter = new ThrowingOnAbortAdapter(['```fake-ui\nCHART\n```\nAfter.'])
    const items: StreamItem[] = []
    for await (const item of new AgentLoop(adapter, options).chatStream(
      [],
      'show rents',
      vi.fn(),
      abort.signal,
      openui
    )) {
      items.push(item)
      if (item === 'After.') abort.abort()
    }
    expect(kinds(items)).toContain('notice:ui_fallback')
    expect(kinds(items).at(-1)).toBe('activity.end')
  })

  it('settles a held chart when repeated text stops the turn', async () => {
    const rows = Array.from({ length: 80 }, () => '{cells: [null, null]},').join('\n')
    const items = await run(reply([text('```fake-ui\nCHART\n```\n'), text(rows), stepEnd()]))
    expect(kinds(items)).toContain('notice:repetition')
    expect(kinds(items)).toContain('notice:ui_fallback')
    expect(kinds(items).filter((k) => k.startsWith('activity'))).toEqual([
      'activity.start',
      'activity.end',
    ])
  })

  it('logs blocks, rendered components and failure codes', async () => {
    await run(reply([text('```fake-ui\nTABLE\n```\n```fake-ui\nnope\n```\n'), stepEnd()]))
    const line = vi
      .mocked(console.log)
      .mock.calls.map(([arg]) => String(arg))
      .find((l) => l.includes('"genui.turn"'))
    expect(JSON.parse(line!)).toMatchObject({
      mode: 'openui',
      blocks: 2,
      rendered: 1,
      fallbacks: 1,
      failureCodes: ['syntax'],
    })
  })

  it('refuses an OpenUI program with Flashcards and no study material and counts the fallback', async () => {
    const block =
      '```openui-lang\nroot = Card([Flashcards("get", [{front: "get up", back: "rise from bed"}])])\n```\n'
    const items = await run(reply([text(block), stepEnd()]), openui, {
      ...options,
      uiComponents: ['flashcards'],
      formats: { openui: openUILibraryFormat },
    })
    expect(kinds(items)).toContain('notice:ui_fallback')
    expect(kinds(items)).not.toContain('ui:openui')
    expect(logged('genui.turn')[0]).toMatchObject({
      blocks: 1,
      rendered: 0,
      fallbacks: 1,
      failureCodes: ['refused'],
    })
  })

  describe('A2UI with the agent SDK', () => {
    const a2ui: TurnOptions = { outputMode: 'a2ui' }
    const sdk: AgentLoopOptions = { ...options, formats: { a2ui: a2uiAgentFormat } }

    it('renders a fence-wrapped <a2ui> block as one a2ui part and keeps the prose around it', async () => {
      const block = [
        'Here are the questions:',
        '```',
        '<a2ui>',
        'surface("answer")',
        'root = Column([q])',
        'q = ChoicePicker("Budget", _, [{label: "Low", value: "low"}], $/form/budget)',
        '</a2ui>',
        '```',
        'Pick one.',
      ].join('\n')
      const items = await run(reply([text(block), stepEnd()]), a2ui, sdk)
      expect(kinds(items).filter((k) => k.startsWith('ui:'))).toEqual(['ui:a2ui'])
      const prose = items.filter((i): i is string => typeof i === 'string').join('')
      expect(prose).toContain('Here are the questions:')
      expect(prose).toContain('Pick one.')
      expect(prose).not.toContain('```')
      expect(logged('genui.turn')[0]).toMatchObject({
        mode: 'a2ui',
        blocks: 1,
        rendered: 1,
        fallbacks: 0,
      })
    })

    it('logs a surface that fails validation as an invalid block, not an exception', async () => {
      const block = '<a2ui>\nroot = Column([a])\na = Slider("Pace", max="ten", value=3)\n</a2ui>\n'
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      const items = await run(reply([text(block), stepEnd()]), a2ui, sdk)
      expect(kinds(items)).toContain('notice:ui_fallback')
      expect(logged('genui.turn')[0]).toMatchObject({ fallbacks: 1, failureCodes: ['invalid'] })
      const warnings = warn.mock.calls.map(([arg]) => String(arg))
      expect(warnings.some((line) => line.includes('genui.block_exception'))).toBe(false)
    })
  })

  describe('effective mode', () => {
    it('is the requested text mode when it has a format', () => {
      expect(new AgentLoop(reply(), options).effectiveMode('openui')).toBe('openui')
    })

    it('is tools when maxSteps is not set', () => {
      expect(new AgentLoop(reply(), twoPass).effectiveMode('openui')).toBe('tools')
    })

    it('is tools when no ui components are enabled', () => {
      expect(new AgentLoop(reply(), { ...options, uiComponents: [] }).effectiveMode('openui')).toBe(
        'tools'
      )
    })

    it('is tools when the mode has no format', () => {
      expect(new AgentLoop(reply(), options).effectiveMode('a2ui')).toBe('tools')
    })

    it('openui requested without maxSteps logs effectiveMode tools', async () => {
      await run(reply([text('Hi'), stepEnd()]), openui, twoPass)
      expect(logged('genui.turn')[0]).toMatchObject({
        mode: 'tools',
        requestedMode: 'openui',
        effectiveMode: 'tools',
      })
    })
  })

  it(`counts the component past ${MAX_UI_PARTS} as overflow`, async () => {
    const blocks = Array.from({ length: MAX_UI_PARTS + 1 }, () => '```fake-ui\nTABLE\n```\n').join(
      ''
    )
    await run(reply([text(blocks), stepEnd()]))
    expect(logged('genui.turn')[0]).toMatchObject({
      rendered: MAX_UI_PARTS,
      overflow: 1,
      fallbacks: 0,
    })
  })

  it('logs one genui.block_failure line per failure', async () => {
    await run(reply([text('```fake-ui\nnope\n```\n'), stepEnd()]))
    expect(logged('genui.block_failure')).toEqual([
      { severity: 'INFO', event: 'genui.block_failure', mode: 'openui', code: 'syntax' },
    ])
  })

  it('counts a block under a near-miss fence and still shows it as text', async () => {
    const items = await run(
      reply([text('Here:\n```openui-lang\nroot = Stack([])\n```\nDone.'), stepEnd()])
    )
    expect(logged('genui.turn')[0]).toMatchObject({ blocks: 0, nearMissFences: 1 })
    expect(items.filter((i): i is string => typeof i === 'string').join('')).toContain(
      'root = Stack([])'
    )
  })

  it('counts a json fence holding createSurface as a near miss', async () => {
    await run(
      reply([
        text('```json\n[{"version":"v1.0","createSurface":{"surfaceId":"s"}}]\n```\n'),
        stepEnd(),
      ])
    )
    expect(logged('genui.turn')[0]).toMatchObject({ nearMissFences: 1 })
  })

  it('does not count an ordinary json fence', async () => {
    await run(reply([text('```json\n{"a":1}\n```\n'), stepEnd()]))
    expect(logged('genui.turn')[0]).toMatchObject({ nearMissFences: 0 })
  })
})
