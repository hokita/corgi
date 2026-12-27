import { describe, it, expect } from 'vitest'
import { z } from 'zod'
import {
  MAX_CHART_POINTS,
  MAX_CHART_SERIES,
  MAX_UI_PROPS_BYTES,
  chartAsTable,
  chartFallbackText,
  chartProps,
  formatCell,
  tableFallbackText,
  validateChart,
} from './shared/catalog'
import type { ChartProps } from './shared/catalog'
import { portableSchema } from './portableSchema'

const rents: ChartProps = {
  kind: 'line',
  title: 'Average rent',
  x: { label: 'Year', type: 'time', values: [2022, 2023, 2024] },
  series: [
    { label: 'Tokyo', values: [140000, 146000, 152000] },
    { label: 'Osaka', values: [90000, null, 98000] },
  ],
  yLabel: 'Monthly rent',
  unit: 'JPY',
  stacked: null,
}

function errorsOf(value: unknown): string[] {
  const result = validateChart(value)
  return result.ok ? [] : result.errors
}

describe('validateChart', () => {
  it('accepts valid line and bar charts and returns normalised props', () => {
    expect(validateChart({ ...rents, extra: 1 })).toEqual({ ok: true, props: rents })
    const bar = { ...rents, kind: 'bar', stacked: true }
    expect(validateChart(bar)).toEqual({ ok: true, props: bar })
  })

  it('rejects a series whose length differs from the x values', () => {
    expect(errorsOf({ ...rents, series: [{ label: 'Tokyo', values: [1, 2] }] })).toEqual([
      'series.0.values: series has 2 values but x has 3',
    ])
  })

  it('allows stacking only for bar charts', () => {
    expect(errorsOf({ ...rents, stacked: true })).toEqual([
      'stacked: only bar charts can be stacked',
    ])
  })

  it('limits the number of points and series', () => {
    const values = Array.from({ length: MAX_CHART_POINTS + 1 }, (_, i) => i)
    expect(
      errorsOf({ ...rents, x: { ...rents.x, values }, series: [{ label: 'a', values }] })
    ).toEqual([`x.values: Too big: expected array to have <=${MAX_CHART_POINTS} items`])
    expect(errorsOf({ ...rents, x: { ...rents.x, values: [1] }, series: [] })).toEqual([
      'x.values: Too small: expected array to have >=2 items',
      'series: Too small: expected array to have >=1 items',
    ])
    const series = Array.from({ length: MAX_CHART_SERIES + 1 }, (_, i) => ({
      label: `s${i}`,
      values: [1, 2, 3],
    }))
    expect(errorsOf({ ...rents, series })).toEqual([
      `series: Too big: expected array to have <=${MAX_CHART_SERIES} items`,
    ])
  })

  it('rejects a chart with no values at all', () => {
    expect(
      errorsOf({ ...rents, series: [{ label: 'Tokyo', values: [null, null, null] }] })
    ).toEqual(['series: the chart has no values'])
  })

  it('rejects props larger than 64 KB', () => {
    const values = Array.from({ length: MAX_CHART_POINTS }, (_, i) => `${'x'.repeat(70)}${i}`)
    const series = Array.from({ length: MAX_CHART_SERIES }, (_, s) => ({
      label: `s${s}`,
      values: values.map((_, i) => i + 0.123456789),
    }))
    expect(errorsOf({ ...rents, x: { ...rents.x, values }, series })).toEqual([
      `props are larger than ${MAX_UI_PROPS_BYTES} bytes`,
    ])
  })
})

describe('chartAsTable and chartFallbackText', () => {
  it('turns a chart into a table with one column per series', () => {
    expect(chartAsTable(rents)).toEqual({
      title: 'Average rent',
      columns: [
        { label: 'Year', align: null, format: null },
        { label: 'Tokyo (JPY)', align: 'right', format: 'number' },
        { label: 'Osaka (JPY)', align: 'right', format: 'number' },
      ],
      rows: [
        { cells: [2022, 140000, 90000] },
        { cells: [2023, 146000, null] },
        { cells: [2024, 152000, 98000] },
      ],
      caption: 'Monthly rent',
    })
  })

  it('uses the table fallback of that table', () => {
    expect(chartFallbackText(rents)).toBe(tableFallbackText(chartAsTable(rents)))
  })
})

describe('chart schema', () => {
  it('fits the portable subset', () => {
    expect(() => portableSchema(z.toJSONSchema(chartProps))).not.toThrow()
  })
})

describe('chart Firestore compatibility', () => {
  function hasArrayInArray(value: unknown, insideArray = false): boolean {
    if (Array.isArray(value)) {
      return insideArray || value.some((item) => hasArrayInArray(item, true))
    }
    if (typeof value === 'object' && value !== null) {
      return Object.values(value).some((item) => hasArrayInArray(item))
    }
    return false
  }

  it('normalised chart props never put an array directly inside an array', () => {
    const result = validateChart(rents)
    expect(result.ok && hasArrayInArray(result.props)).toBe(false)
  })
})

describe('chart table precision', () => {
  it('keeps small chart values in the table view and the markdown fallback', () => {
    const small: ChartProps = {
      ...rents,
      unit: null,
      x: { label: 'Day', type: 'category', values: ['a', 'b'] },
      series: [{ label: 'Rate', values: [0.001, 0.002] }],
    }
    const table = chartAsTable(small)
    expect(table.rows.map((row) => formatCell(row.cells[1], table.columns[1].format))).toEqual([
      '0.001',
      '0.002',
    ])
    expect(chartFallbackText(small)).toContain('| a | 0.001 |')
    expect(chartFallbackText(small)).toContain('| b | 0.002 |')
  })
})

describe('chart validation edge cases', () => {
  it.each([
    ['NaN in a series', { ...rents, series: [{ label: 'a', values: [NaN, 1, 2] }] }],
    ['Infinity in a series', { ...rents, series: [{ label: 'a', values: [1, Infinity, 2] }] }],
    ['-Infinity on the x axis', { ...rents, x: { ...rents.x, values: [1, -Infinity, 3] } }],
    ['NaN on the x axis', { ...rents, x: { ...rents.x, values: [NaN, 2, 3] } }],
  ])('rejects %s', (_, chart) => {
    expect(validateChart(chart).ok).toBe(false)
  })

  it('rejects a single point and series of different lengths', () => {
    expect(validateChart({ ...rents, x: { ...rents.x, values: [2022] } }).ok).toBe(false)
    expect(
      validateChart({
        ...rents,
        series: [
          { label: 'a', values: [1, 2, 3] },
          { label: 'b', values: [1, 2] },
        ],
      }).ok
    ).toBe(false)
  })

  it('accepts duplicate x values, negative-only and mixed-sign series', () => {
    expect(
      validateChart({
        ...rents,
        kind: 'bar',
        x: { ...rents.x, values: [2022, 2022, 2023] },
        series: [
          { label: 'down', values: [-1, -2, -3] },
          { label: 'mixed', values: [-1, 0, 2] },
        ],
      }).ok
    ).toBe(true)
  })
})
