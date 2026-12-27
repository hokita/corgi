import { describe, it, expect } from 'vitest'
import { z } from 'zod'
import { RenderSession, renderToolSpecs } from './renderTools'
import { MAX_UI_PARTS } from './limits'
import { portableSchema } from '../ui/portableSchema'
import { chartFallbackText, chartProps } from '../ui/shared/catalog'
import type { ChartProps, TableProps } from '../ui/shared/catalog'

const chart: ChartProps = {
  kind: 'bar',
  title: 'Rent',
  x: { label: 'City', type: 'category', values: ['Tokyo', 'Osaka'] },
  series: [{ label: 'Rent', values: [152000, 98000] }],
  yLabel: null,
  unit: 'JPY',
  stacked: null,
}
const table: TableProps = {
  title: null,
  columns: [{ label: 'City', align: null, format: null }],
  rows: [{ cells: ['Tokyo'] }],
  caption: null,
}
const withData = { hasData: true }

function call(name: string, args: unknown, callId = 'c1') {
  return { callId, name, args }
}

describe('render_chart', () => {
  it('is declared with the portable chart schema only when charts are enabled', () => {
    expect(renderToolSpecs(['table']).map((s) => s.name)).toEqual(['render_table'])
    const specs = renderToolSpecs(['table', 'chart'])
    expect(specs.map((s) => s.name)).toEqual(['render_table', 'render_chart'])
    expect(specs[1].inputSchema).toEqual(portableSchema(z.toJSONSchema(chartProps)))
    expect(specs[1].description).toContain('never numbers from memory')
  })

  it('turns a valid bar or line chart into a bar_chart or line_chart ui item', () => {
    const session = new RenderSession(['chart'])
    expect(session.handle(call('render_chart', chart), withData)).toEqual({
      result: { ok: true },
      item: {
        type: 'ui',
        component: 'bar_chart',
        version: 1,
        props: chart,
        fallbackText: chartFallbackText(chart),
      },
    })
    const line = { ...chart, kind: 'line' }
    expect(session.handle(call('render_chart', line, 'c2'), withData).item?.component).toBe(
      'line_chart'
    )
  })

  it('rejects a chart when the turn fetched no data and the user wrote no numbers (Q4)', () => {
    const session = new RenderSession(['chart'])
    const outcome = session.handle(call('render_chart', chart), { hasData: false })
    expect(outcome).toEqual({
      failure: 'refused',
      result: {
        ok: false,
        errors: [
          'No data for a chart: no tool or web search returned data earlier in this turn, and the user wrote no numbers.',
        ],
        next: 'Do not chart numbers from memory. Answer in text, or fetch the data first and then call render_chart.',
      },
    })
    expect(session.tools.map((t) => t.name)).toEqual(['render_chart'])
  })

  it('does not ask tables for data provenance', () => {
    const session = new RenderSession(['table'])
    expect(session.handle(call('render_table', table), { hasData: false }).item).toBeDefined()
  })

  it('gives each render tool its own retry', () => {
    const session = new RenderSession(['table', 'chart'])
    const badChart = { ...chart, series: [{ label: 'Rent', values: [1] }] }
    session.handle(call('render_chart', badChart, 'a'), withData)
    expect(session.handle(call('render_chart', badChart, 'b'), withData).result).toMatchObject({
      next: 'Do not call render_chart again. Describe the numbers in your reply instead.',
    })
    expect(session.tools.map((t) => t.name)).toEqual(['render_table'])
    expect(session.handle(call('render_table', table, 'c'), withData).item).toBeDefined()
  })

  it(`shares the ${MAX_UI_PARTS}-part limit between tables and charts`, () => {
    const session = new RenderSession(['table', 'chart'])
    for (let i = 0; i < MAX_UI_PARTS; i++) {
      session.handle(
        call(i % 2 ? 'render_table' : 'render_chart', i % 2 ? table : chart, `x${i}`),
        withData
      )
    }
    const over = session.handle(call('render_chart', chart, 'over'), withData)
    expect(over.item).toBeUndefined()
    expect(over.fallbackText).toBe(chartFallbackText(chart))
  })
})
