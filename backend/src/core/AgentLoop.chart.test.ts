import { describe, it, expect, vi } from 'vitest'
import type { FunctionExecutor, Message, StreamItem } from '../providers/AIProvider'
import { AgentLoop } from './AgentLoop'
import type { AgentLoopOptions } from './AgentLoop'
import { ScriptedAdapter, stepEnd, text, toolCall } from './testing/ScriptedAdapter'
import type { StepEvent } from './model'
import type { ChartProps } from '../ui/shared/catalog'

const chart: ChartProps = {
  kind: 'line',
  title: 'Rent',
  x: { label: 'Year', type: 'time', values: [2023, 2024] },
  series: [{ label: 'Tokyo', values: [146000, 152000] }],
  yLabel: null,
  unit: 'JPY',
  stacked: null,
}
const options: AgentLoopOptions = { webSearch: true, maxSteps: 5, uiComponents: ['table', 'chart'] }

async function run(
  steps: StepEvent[][],
  message: string,
  executor: FunctionExecutor = vi.fn<FunctionExecutor>().mockResolvedValue({ stories: [] }),
  history: Message[] = []
) {
  const adapter = new ScriptedAdapter(steps)
  const items: StreamItem[] = []
  for await (const item of new AgentLoop(adapter, options).chatStream(history, message, executor)) {
    items.push(item)
  }
  return { adapter, items }
}

const charted = (items: StreamItem[]) =>
  items.some((i) => typeof i !== 'string' && i.type === 'ui' && i.component === 'line_chart')

function chartResult(adapter: ScriptedAdapter, step: number) {
  return adapter.requests[step].previousSteps
    .flatMap((s) => s.results)
    .find((r) => r.name === 'render_chart')?.result
}

describe('AgentLoop render_chart data provenance (Q4)', () => {
  it('offers render_chart when charts are enabled', async () => {
    const { adapter } = await run([[text('ok'), stepEnd()]], 'hi')
    expect(adapter.requests[0].tools.map((t) => t.name)).toContain('render_chart')
  })

  it('rejects a chart drawn from memory', async () => {
    const { adapter, items } = await run(
      [
        [toolCall('render_chart', chart), stepEnd('tool_calls')],
        [text('From memory, rents rose.'), stepEnd()],
      ],
      'how did tokyo rent change?'
    )
    expect(charted(items)).toBe(false)
    expect(chartResult(adapter, 1)).toMatchObject({
      ok: false,
      next: expect.stringMatching(/^Do not chart numbers from memory/),
    })
  })

  it('accepts a chart of numbers the user wrote in this message', async () => {
    const { items } = await run(
      [
        [toolCall('render_chart', chart), stepEnd('tool_calls')],
        [text('Done.'), stepEnd()],
      ],
      'chart 146000 in 2023 and 152000 in 2024'
    )
    expect(charted(items)).toBe(true)
  })

  it('accepts a chart of numbers the user wrote earlier in the conversation', async () => {
    const { items } = await run(
      [
        [toolCall('render_chart', chart), stepEnd('tool_calls')],
        [text('Done.'), stepEnd()],
      ],
      'now chart them',
      undefined,
      [
        { role: 'user', content: 'Tokyo was 146000 then 152000' },
        { role: 'assistant', content: 'Noted.' },
      ]
    )
    expect(charted(items)).toBe(true)
  })

  it('accepts a chart after a data tool returned data in an earlier step', async () => {
    const { items } = await run(
      [
        [toolCall('get_hacker_news_briefing'), stepEnd('tool_calls')],
        [toolCall('render_chart', chart), stepEnd('tool_calls')],
        [text('Done.'), stepEnd()],
      ],
      'chart the top stories'
    )
    expect(charted(items)).toBe(true)
  })

  it('rejects a chart when the data tool failed', async () => {
    const failing = vi.fn<FunctionExecutor>().mockResolvedValue({ error: 'down' })
    const { items } = await run(
      [
        [toolCall('get_hacker_news_briefing'), stepEnd('tool_calls')],
        [toolCall('render_chart', chart), stepEnd('tool_calls')],
        [text('Done.'), stepEnd()],
      ],
      'chart the top stories',
      failing
    )
    expect(charted(items)).toBe(false)
  })

  it('does not count a data tool called in the same step as the chart', async () => {
    const { items } = await run(
      [
        [
          toolCall('get_hacker_news_briefing'),
          toolCall('render_chart', chart),
          stepEnd('tool_calls'),
        ],
        [text('Done.'), stepEnd()],
      ],
      'chart the top stories'
    )
    expect(charted(items)).toBe(false)
  })

  it('does not count saving a mistake as fetching data', async () => {
    const { items } = await run(
      [
        [toolCall('save_english_mistake'), stepEnd('tool_calls')],
        [toolCall('render_chart', chart), stepEnd('tool_calls')],
        [text('Done.'), stepEnd()],
      ],
      'chart rents'
    )
    expect(charted(items)).toBe(false)
  })

  it('accepts a chart after a web search in the same or an earlier step', async () => {
    const searched: StepEvent[] = [
      { type: 'builtin_tool', tool: 'web_search', phase: 'start', callId: 's' },
      { type: 'builtin_tool', tool: 'web_search', phase: 'end', callId: 's' },
    ]
    const { items } = await run(
      [
        [...searched, text('Found it.'), toolCall('render_chart', chart), stepEnd('tool_calls')],
        [text('Done.'), stepEnd()],
      ],
      'chart tokyo rents'
    )
    expect(charted(items)).toBe(true)
  })

  it('shows no activity row for render_chart', async () => {
    const { items } = await run(
      [
        [toolCall('render_chart', chart), stepEnd('tool_calls')],
        [text('Done.'), stepEnd()],
      ],
      'chart 1 and 2'
    )
    expect(items.some((i) => typeof i !== 'string' && i.type === 'activity')).toBe(false)
  })
})
