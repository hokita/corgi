import { describe, it, expect, vi } from 'vitest'
import type { FunctionExecutor, StreamItem } from '../providers/AIProvider'
import { AgentLoop } from './AgentLoop'
import type { AgentLoopOptions } from './AgentLoop'
import { MAX_UI_PARTS } from './limits'
import { PartAssembler } from './parts'
import { firestoreSize } from './storageSize'
import { ScriptedAdapter, stepEnd, text, toolCall } from './testing/ScriptedAdapter'
import { tableFallbackText } from '../ui/shared/catalog'
import type { TableProps } from '../ui/shared/catalog'

const table: TableProps = {
  title: 'Rent',
  columns: [
    { label: 'City', align: null, format: null },
    { label: 'Yen', align: null, format: 'currency' },
  ],
  rows: [{ cells: ['Tokyo', 152000] }],
  caption: null,
}
const invalid = { ...table, rows: [{ cells: ['Tokyo'] }] }

const options: AgentLoopOptions = { webSearch: false, maxSteps: 5, uiComponents: ['table'] }

async function collect(stream: AsyncIterable<StreamItem>): Promise<StreamItem[]> {
  const items: StreamItem[] = []
  for await (const item of stream) items.push(item)
  return items
}

function run(adapter: ScriptedAdapter, executor: FunctionExecutor = vi.fn(), opts = options) {
  return collect(new AgentLoop(adapter, opts).chatStream([], 'show rents', executor))
}

function kinds(items: StreamItem[]): string[] {
  return items.map((i) => (typeof i === 'string' ? `text:${i}` : i.type))
}

function toolNames(adapter: ScriptedAdapter, step: number): string[] {
  return adapter.requests[step].tools.map((t) => t.name)
}

describe('AgentLoop render tools', () => {
  it('offers render_table only in multi-step mode with tables enabled', async () => {
    const multi = new ScriptedAdapter([[text('ok'), stepEnd()]])
    await run(multi)
    expect(toolNames(multi, 0)).toContain('render_table')

    const twoPass = new ScriptedAdapter([[text('ok'), stepEnd()]])
    await run(twoPass, vi.fn(), { webSearch: false, uiComponents: ['table'] })
    expect(toolNames(twoPass, 0)).not.toContain('render_table')

    const off = new ScriptedAdapter([[text('ok'), stepEnd()]])
    await run(off, vi.fn(), { webSearch: false, maxSteps: 5 })
    expect(toolNames(off, 0)).not.toContain('render_table')
  })

  it('yields a ui item after the step that called render_table, then continues the turn', async () => {
    const adapter = new ScriptedAdapter([
      [text('Here are the rents.'), toolCall('render_table', table), stepEnd('tool_calls')],
      [text('Tokyo is higher.'), stepEnd()],
    ])
    const items = await run(adapter)
    expect(items).toEqual([
      'Here are the rents.',
      {
        type: 'ui',
        component: 'table',
        version: 1,
        props: table,
        fallbackText: tableFallbackText(table),
      },
      'Tokyo is higher.',
    ])
    expect(adapter.requests[1].previousSteps[0].results).toEqual([
      { callId: 'call-render_table', name: 'render_table', result: { ok: true } },
    ])
  })

  it('does not execute render calls as functions and keeps results in emission order', async () => {
    const executor = vi.fn<FunctionExecutor>().mockResolvedValue({ mistakes: [] })
    const adapter = new ScriptedAdapter([
      [
        toolCall('get_english_mistakes', {}, 'a'),
        toolCall('render_table', table, 'b'),
        toolCall('get_english_mistakes', {}, 'c'),
        stepEnd('tool_calls'),
      ],
      [text('Done.'), stepEnd()],
    ])
    await run(adapter, executor)
    expect(executor).toHaveBeenCalledTimes(2)
    expect(executor).not.toHaveBeenCalledWith('render_table', expect.anything())
    expect(adapter.requests[1].previousSteps[0].results.map((r) => r.callId)).toEqual([
      'a',
      'b',
      'c',
    ])
  })

  it('gives the model one retry, then withdraws render_table and asks for a markdown table', async () => {
    const adapter = new ScriptedAdapter([
      [toolCall('render_table', invalid, 'r1'), stepEnd('tool_calls')],
      [toolCall('render_table', invalid, 'r2'), stepEnd('tool_calls')],
      [text('| City | Yen |'), stepEnd()],
    ])
    const items = await run(adapter)
    expect(kinds(items)).toEqual(['text:| City | Yen |'])
    expect(adapter.requests[1].previousSteps[0].results[0].result).toMatchObject({
      ok: false,
      next: 'Fix these errors and call render_table once more.',
    })
    expect(adapter.requests[2].previousSteps[1].results[0].result).toMatchObject({
      ok: false,
      next: 'Do not call render_table again. Write the table as a markdown table in your reply instead.',
    })
    expect(toolNames(adapter, 1)).toContain('render_table')
    expect(toolNames(adapter, 2)).not.toContain('render_table')
  })

  it(`shows tables beyond ${MAX_UI_PARTS} per message as markdown text`, async () => {
    const calls = Array.from({ length: MAX_UI_PARTS + 1 }, (_, i) =>
      toolCall('render_table', table, `t${i}`)
    )
    const adapter = new ScriptedAdapter([
      [...calls, stepEnd('tool_calls')],
      [text('Done.'), stepEnd()],
    ])
    const items = await run(adapter)
    expect(kinds(items)).toEqual([
      ...Array.from({ length: MAX_UI_PARTS }, () => 'ui'),
      `text:\n\n${tableFallbackText(table)}\n\n`,
      'text:Done.',
    ])
  })

  it('places the ui part after the grounded text and its sources, never inside them', async () => {
    const adapter = new ScriptedAdapter([
      [
        text('Rents rose '),
        toolCall('render_table', table),
        text('in both cities.'),
        { type: 'citations', sources: [{ title: 'Report', url: 'https://example.com/r' }] },
        stepEnd('tool_calls'),
      ],
      [text('That is all.'), stepEnd()],
    ])
    const items = await run(adapter)
    expect(kinds(items)).toEqual([
      'text:Rents rose ',
      'text:in both cities.',
      'sources',
      'ui',
      'text:That is all.',
    ])
  })

  it('still shows a valid table from the last allowed step before the step-limit notice', async () => {
    const adapter = new ScriptedAdapter([
      [toolCall('render_table', table), toolCall('get_english_mistakes'), stepEnd('tool_calls')],
    ])
    const items = await run(adapter, vi.fn(), { ...options, maxSteps: 1 })
    expect(kinds(items).filter((k) => k !== 'activity')).toEqual(['ui', 'notice'])
  })

  it('shows no activity row for render calls', async () => {
    const adapter = new ScriptedAdapter([
      [toolCall('render_table', table), stepEnd('tool_calls')],
      [text('Done.'), stepEnd()],
    ])
    const items = await run(adapter)
    expect(items.some((i) => typeof i !== 'string' && i.type === 'activity')).toBe(false)
  })
})

describe('AgentLoop render tools and Firestore document size', () => {
  it('keeps a message with 4 tables of 120 rows of 500-character cells under 1 MiB', async () => {
    const big: TableProps = {
      title: null,
      columns: [{ label: 'Note', align: null, format: null }],
      rows: Array.from({ length: 120 }, () => ({ cells: ['*'.repeat(500)] })),
      caption: null,
    }
    const calls = Array.from({ length: 4 }, (_, i) => toolCall('render_table', big, `big${i}`))
    const adapter = new ScriptedAdapter([
      [text('Here.'), ...calls, stepEnd('tool_calls')],
      [text('Summary instead.'), stepEnd()],
    ])
    const parts = new PartAssembler()
    for (const item of await run(adapter)) {
      if (typeof item === 'string') parts.text(item)
      else if (item.type === 'ui') parts.ui(item)
    }
    expect(firestoreSize({ content: parts.content, parts: parts.storedParts })).toBeLessThan(
      1024 * 1024
    )
  })
})
