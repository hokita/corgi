import { describe, it, expect } from 'vitest'
import {
  chronological,
  formatValue,
  labelIndexes,
  niceTicks,
  tickLabels,
  valueRange,
  xPositions,
} from './chartScale'
import type { ChartProps } from '@shared-ui/catalog'

const base: ChartProps = {
  kind: 'bar',
  title: 't',
  x: { label: 'x', type: 'category', values: ['a', 'b'] },
  series: [
    { label: 's1', values: [3, -2] },
    { label: 's2', values: [4, null] },
  ],
  yLabel: null,
  unit: null,
  stacked: null,
}

describe('niceTicks', () => {
  it('covers the range with 1, 2 or 5 steps', () => {
    expect(niceTicks(0, 152000)).toEqual([0, 50000, 100000, 150000, 200000])
    expect(niceTicks(-3, 7)).toEqual([-4, -2, 0, 2, 4, 6, 8])
  })

  it('widens a flat range so the axis is not empty', () => {
    expect(niceTicks(5, 5)).toEqual([4, 4.5, 5, 5.5, 6])
  })
})

describe('valueRange', () => {
  it('includes zero for bars', () => {
    expect(valueRange({ ...base, series: [{ label: 's', values: [3, 5] }] })).toEqual([0, 5])
  })

  it('sums positive and negative stacks separately', () => {
    expect(valueRange({ ...base, stacked: true })).toEqual([-2, 7])
  })

  it('fits lines to their data without forcing zero', () => {
    expect(
      valueRange({ ...base, kind: 'line', series: [{ label: 's', values: [140, null, 152] }] })
    ).toEqual([140, 152])
  })
})

describe('labelIndexes', () => {
  it('labels every point when few, and evenly spaced points when many', () => {
    expect(labelIndexes(3)).toEqual([0, 1, 2])
    expect(labelIndexes(500)).toEqual([0, 84, 168, 252, 336, 420])
  })
})

describe('formatValue', () => {
  it('groups digits and appends the unit', () => {
    expect(formatValue(152000.456, 'JPY')).toBe('152,000.46 JPY')
    expect(formatValue(4.5, '%')).toBe('4.5%')
    expect(formatValue(null, 'JPY')).toBe('no value')
    expect(formatValue(7, null)).toBe('7')
  })
})

describe('xPositions', () => {
  const line = (type: 'time' | 'category', values: (string | number)[]): ChartProps => ({
    ...base,
    kind: 'line',
    x: { label: 'x', type, values },
    series: [{ label: 's', values: values.map(() => 1) }],
  })

  it('places line points on a time axis by their time value', () => {
    expect(xPositions(line('time', [2020, 2021, 2026]), 0, 60)).toEqual([0, 10, 60])
    expect(xPositions(line('time', ['2024-01-01', '2024-01-02', '2024-01-11']), 0, 60)).toEqual([
      0, 6, 60,
    ])
  })

  it('spaces categories, unparseable times and a zero time span evenly', () => {
    expect(xPositions(line('category', [2020, 2021, 2026]), 0, 60)).toEqual([0, 30, 60])
    expect(xPositions(line('time', ['Q1', 'Q2', 'Q4']), 0, 60)).toEqual([0, 30, 60])
    expect(xPositions(line('time', [2024, 2024]), 0, 60)).toEqual([0, 60])
  })

  it('centres bars in equal bands', () => {
    expect(
      xPositions({ ...base, x: { label: 'x', type: 'time', values: [2020, 2026] } }, 0, 60)
    ).toEqual([15, 45])
  })
})

describe('niceTicks domain', () => {
  function assertUsable(ticks: number[]) {
    expect(ticks.length).toBeGreaterThanOrEqual(2)
    expect(ticks.every(Number.isFinite)).toBe(true)
    ticks.slice(1).forEach((tick, i) => expect(tick).toBeGreaterThan(ticks[i]))
  }

  it('keeps full precision for large values with a tiny spread', () => {
    const ticks = niceTicks(1e12, 1e12 + 1)
    assertUsable(ticks)
    expect(ticks[0]).toBeLessThanOrEqual(1e12)
    expect(ticks[ticks.length - 1]).toBeGreaterThanOrEqual(1e12 + 1)
  })

  it.each([0, 5, -3, 1e12, 1e20, 1e-9])('widens an all-equal range around %s', (value) => {
    const ticks = niceTicks(value, value)
    assertUsable(ticks)
    expect(ticks[0]).toBeLessThan(value)
    expect(ticks[ticks.length - 1]).toBeGreaterThan(value)
  })
})

describe('chronological', () => {
  const chart = (type: 'time' | 'category', values: (string | number)[]): ChartProps => ({
    ...base,
    kind: 'line',
    x: { label: 'x', type, values },
    series: [
      { label: 'a', values: values.map((_, i) => i) },
      { label: 'b', values: values.map((_, i) => (i === 1 ? null : i * 10)) },
    ],
  })

  it('orders a time axis by time and moves every series with it, keeping ties stable', () => {
    const sorted = chronological(chart('time', [2020, 2026, 2021, 2020]))
    expect(sorted.x.values).toEqual([2020, 2020, 2021, 2026])
    expect(sorted.series.map((s) => s.values)).toEqual([
      [0, 3, 2, 1],
      [0, 30, 20, null],
    ])
  })

  it('orders parseable dates', () => {
    expect(chronological(chart('time', ['2024-03-01', '2024-01-01'])).x.values).toEqual([
      '2024-01-01',
      '2024-03-01',
    ])
  })

  it('keeps categories and unparseable times in their given order', () => {
    const category = chart('category', [2026, 2020])
    expect(chronological(category)).toEqual(category)
    const quarters = chart('time', ['Q4', 'Q1'])
    expect(chronological(quarters)).toEqual(quarters)
  })
})

describe('tickLabels', () => {
  const domains: Array<[number, number]> = [
    [0, 152000],
    [0.01, 0.02],
    [0, 0.001],
    [0.0001, 0.0003],
    [1e12, 1e12 + 1],
    [1e9, 1e9 + 0.5],
    [1e15, 1e15 + 10],
    [-0.03, -0.01],
    [-0.5, 0.25],
    [-2e12, 3e12],
    [-1234567, -1234500],
    [5, 5],
    [1e12, 1e12],
    [99990, 100010],
    [1234567, 1234568],
    [1e-12, 2e-12],
    [-1e-12, 1e-12],
    [3e-300, 9e-300],
  ]

  it.each(domains)(
    'gives every tick of [%s, %s] a distinct label that fits the axis',
    (min, max) => {
      const { labels } = tickLabels(niceTicks(min, max))
      expect(new Set(labels).size).toBe(labels.length)
      expect(labels.every((label) => label.length <= 9)).toBe(true)
    }
  )

  it.each(domains)(
    'lets [%s, %s] offset labels rebuild each tick from an exact baseline',
    (min, max) => {
      const ticks = niceTicks(min, max)
      const { labels, caption } = tickLabels(ticks)
      if (!labels[1].startsWith('+')) return
      const baseText = caption ? /^Offsets from (.+)$/.exec(caption)?.[1] : labels[0]
      const base = Number((baseText ?? '').replace(/,/g, ''))
      const step = (ticks[ticks.length - 1] - ticks[0]) / (ticks.length - 1)
      ticks.forEach((tick, i) => {
        const offset = caption || i > 0 ? Number(labels[i].slice(1).replace(/,/g, '')) : 0
        expect(Math.abs(base + offset - tick)).toBeLessThanOrEqual(
          step / 1000 + Math.abs(tick) * 1e-15
        )
      })
    }
  )

  it('keeps compact units when they already tell ticks apart', () => {
    expect(tickLabels(niceTicks(0, 152000))).toEqual({
      labels: ['0', '50K', '100K', '150K', '200K'],
    })
  })

  it('adds decimals for small steps', () => {
    expect(tickLabels([0.01, 0.012, 0.014])).toEqual({ labels: ['0.01', '0.012', '0.014'] })
  })

  it('shows an exact baseline on the first tick when it fits, then offsets', () => {
    const { labels, caption } = tickLabels(niceTicks(1234567, 1234568))
    expect(labels.slice(0, 3)).toEqual(['1,234,567', '+0.2', '+0.4'])
    expect(caption).toBeUndefined()
  })

  it('moves a baseline too long for the axis into a caption', () => {
    expect(tickLabels([1e12, 1e12 + 0.5, 1e12 + 1])).toEqual({
      labels: ['+0', '+0.5', '+1'],
      caption: 'Offsets from 1,000,000,000,000',
    })
  })
})

describe('formatValue precision', () => {
  it('keeps three significant digits for small values', () => {
    expect(formatValue(0.0123, null)).toBe('0.0123')
    expect(formatValue(-0.000456, '%')).toBe('-0.000456%')
    expect(formatValue(1e12 + 0.2, null)).toBe('1,000,000,000,000.2')
  })
})

describe('formatValue for tiny values', () => {
  const tiny = [3e-30, 9e-30, -4.56e-9, 1e-300, 5e-7, -2e-12]

  it.each(tiny)('never shows %s as zero and keeps its value', (value) => {
    const text = formatValue(value, null)
    expect(Number(text)).not.toBe(0)
    expect(Math.abs(Number(text) - value) / Math.abs(value)).toBeLessThan(0.01)
    expect(text.length).toBeLessThanOrEqual(12)
  })

  it('uses scientific form only when decimals would hide the value', () => {
    expect(formatValue(3e-30, 'JPY')).toBe('3E-30 JPY')
    expect(formatValue(0.0123, null)).toBe('0.0123')
  })
})
