import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { StreamItem, TurnOptions } from '../providers/AIProvider'
import { AgentLoop } from './AgentLoop'
import type { AgentLoopOptions } from './AgentLoop'
import { ScriptedAdapter, stepEnd, text, toolCall } from './testing/ScriptedAdapter'
import type { StepEvent } from './model'
import type { TableProps } from '../ui/shared/catalog'
import { MAX_UI_PARTS } from './limits'

const table: TableProps = {
  title: 'Rent',
  columns: [
    { label: 'City', align: null, format: null },
    { label: 'Yen', align: null, format: 'currency' },
  ],
  rows: [{ cells: ['Tokyo', 152000] }],
  caption: null,
}

const options: AgentLoopOptions = { webSearch: true, maxSteps: 5, uiComponents: ['table'] }

async function run(adapter: ScriptedAdapter, turn?: TurnOptions, opts = options) {
  const items: StreamItem[] = []
  for await (const item of new AgentLoop(adapter, opts).chatStream(
    [],
    'show rents 2026',
    vi.fn(),
    undefined,
    turn
  )) {
    items.push(item)
  }
  return items
}

function turnLines(): Record<string, unknown>[] {
  return vi
    .mocked(console.log)
    .mock.calls.map(([arg]) => (typeof arg === 'string' ? arg : ''))
    .filter((line) => line.includes('"genui.turn"'))
    .map((line) => JSON.parse(line))
}

function script(): StepEvent[][] {
  return [
    [
      text('Here are the rents.'),
      toolCall('render_table', table, 'ok'),
      toolCall('render_table', { ...table, rows: [{ cells: ['x'] }] }, 'bad'),
      stepEnd('tool_calls', { usage: { input: 100, output: 30, reasoning: 4 } }),
    ],
    [text('Tokyo is highest.'), stepEnd('complete', { usage: { input: 140, output: 10 } })],
  ]
}

beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {})
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe('AgentLoop metrics sink', () => {
  it('passes the turn summary and its block failures to the sink instead of logging them', async () => {
    const sink = vi.fn()
    const out = vi.spyOn(console, 'log').mockImplementation(() => {})
    await run(new ScriptedAdapter([[text('Hi'), stepEnd()]]), undefined, {
      ...options,
      metrics: sink,
    })
    expect(sink).toHaveBeenCalledTimes(1)
    expect(sink).toHaveBeenCalledWith(
      expect.objectContaining({ steps: 1, requestedMode: 'tools' }),
      []
    )
    expect(out).not.toHaveBeenCalled()
  })

  it('logs the summary by default with every field the log-based metrics read at the top level', async () => {
    const out = vi.spyOn(console, 'log').mockImplementation(() => {})
    await run(new ScriptedAdapter([[text('Hi'), stepEnd()]]))
    const lines = out.mock.calls.map(([line]) => JSON.parse(String(line)))
    expect(lines).toEqual([
      expect.objectContaining({
        severity: 'INFO',
        event: 'genui.turn',
        mode: 'tools',
        requestedMode: 'tools',
        effectiveMode: 'tools',
        steps: 1,
        blocks: 0,
        fallbacks: 0,
      }),
    ])
  })
})

describe('AgentLoop turn metrics', () => {
  it('logs one genui.turn line with the turn mode, steps and summed usage', async () => {
    await run(new ScriptedAdapter(script()), { outputMode: 'openui' })
    const lines = turnLines()
    expect(lines).toHaveLength(1)
    expect(lines[0]).toMatchObject({
      mode: 'tools',
      requestedMode: 'openui',
      effectiveMode: 'tools',
      steps: 2,
      inputTokens: 240,
      outputTokens: 40,
      reasoningTokens: 4,
    })
  })

  it('defaults the mode to tools', async () => {
    await run(new ScriptedAdapter(script()))
    expect(turnLines()[0]).toMatchObject({ mode: 'tools', requestedMode: 'tools' })
  })

  it('logs the requested mode the route passed when it downgraded the turn', async () => {
    await run(new ScriptedAdapter(script()), { outputMode: 'tools', requestedMode: 'a2ui' })
    expect(turnLines()[0]).toMatchObject({
      mode: 'tools',
      requestedMode: 'a2ui',
      effectiveMode: 'tools',
    })
  })

  it('counts render calls and invalid ones, and times the first text and ui', async () => {
    await run(new ScriptedAdapter(script()))
    const [line] = turnLines()
    expect(line).toMatchObject({ toolRenderCalls: 2, toolInvalidCalls: 1 })
    expect(line.firstTextMs).toEqual(expect.any(Number))
    expect(line.firstUiMs).toEqual(expect.any(Number))
  })

  it('counts a valid render shown as text past the part cap as valid', async () => {
    const calls = Array.from({ length: MAX_UI_PARTS + 1 }, (_, i) =>
      toolCall('render_table', table, `t${i}`)
    )
    await run(
      new ScriptedAdapter([
        [text('Tables:'), ...calls, stepEnd('tool_calls')],
        [text('Done.'), stepEnd()],
      ])
    )
    expect(turnLines()[0]).toMatchObject({
      toolRenderCalls: MAX_UI_PARTS + 1,
      toolInvalidCalls: 0,
      overflow: 1,
    })
  })

  it('leaves firstUiMs null when nothing rendered', async () => {
    await run(new ScriptedAdapter([[text('Hi'), stepEnd()]]))
    expect(turnLines()[0]).toMatchObject({ firstUiMs: null, toolRenderCalls: 0 })
  })

  it('still logs when the model fails', async () => {
    const adapter = new ScriptedAdapter([])
    vi.spyOn(adapter, 'streamStep').mockImplementation(() => {
      throw new Error('boom')
    })
    await expect(run(adapter)).rejects.toThrow('boom')
    expect(turnLines()).toHaveLength(1)
  })

  it('logs no message text', async () => {
    await run(new ScriptedAdapter(script()))
    const raw = vi
      .mocked(console.log)
      .mock.calls.map(([arg]) => String(arg))
      .join('\n')
    expect(raw).not.toContain('Tokyo')
    expect(raw).not.toContain('rents')
  })
})

describe('AgentLoop tools mode request', () => {
  it('is the same with no turn options, tools, and a mode not yet built', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-22T00:00:00Z'))
    const requests = []
    for (const turn of [
      undefined,
      { outputMode: 'tools' as const },
      { outputMode: 'openui' as const },
    ]) {
      const adapter = new ScriptedAdapter([[text('Hi'), stepEnd()]])
      await run(adapter, turn)
      const [request] = adapter.requests
      requests.push({
        system: request.system,
        tools: request.tools.map((t) => t.name),
        builtinTools: request.builtinTools,
      })
    }
    expect(requests[0].tools).toEqual([
      'save_english_mistake',
      'get_english_mistakes',
      'get_hacker_news_briefing',
      'get_anthropic_news_briefing',
      'render_table',
    ])
    expect(requests[1]).toEqual(requests[0])
    expect(requests[2]).toEqual(requests[0])
  })
})
