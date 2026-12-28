import { render, screen, fireEvent, within } from '@testing-library/react'
import { describe, it, expect } from 'vitest'
import UiPartView from './UiPartView'
import type { UiPart } from '../../types'
import type { ChartProps } from '@shared-ui/catalog'

const line: ChartProps = {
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
const bar: ChartProps = { ...line, kind: 'bar' }

function part(props: ChartProps, overrides: Partial<UiPart> = {}): UiPart {
  return {
    id: 'p0',
    index: 0,
    type: 'ui',
    component: props.kind === 'bar' ? 'bar_chart' : 'line_chart',
    version: 1,
    props,
    fallbackText: '| Year | Tokyo |\n| --- | --- |\n| 2022 | 140000 |',
    ...overrides,
  }
}

describe('ChartCard', () => {
  it.each([
    ['line', line],
    ['bar', bar],
  ])('renders a %s chart as an image named by its title, scaled to the card width', (_, props) => {
    render(<UiPartView part={part(props)} />)
    const image = screen.getByRole('img', { name: 'Average rent' })
    expect(image.tagName.toLowerCase()).toBe('svg')
    expect(image).toHaveAttribute('width', '100%')
    expect(image).toHaveAttribute('viewBox', '0 0 320 200')
    expect(screen.getByTestId('chart-card')).toHaveClass('w-full', 'max-w-full')
  })

  it('caps the drawing at 540px so its scaled text stays the size it had in the old column', () => {
    render(<UiPartView part={part(line)} />)
    expect(screen.getByRole('img', { name: 'Average rent' })).toHaveClass('max-w-[540px]')
  })

  it('lists the series in a legend', () => {
    render(<UiPartView part={part(line)} />)
    const legend = screen.getByRole('list', { name: 'Legend' })
    expect(
      within(legend)
        .getAllByRole('listitem')
        .map((i) => i.textContent)
    ).toEqual(['Tokyo', 'Osaka'])
  })

  it('tells line series apart by dash and marker, not only by color', () => {
    const both = {
      ...line,
      series: [line.series[0], { label: 'Osaka', values: [90000, 95000, 98000] }],
    }
    const { unmount } = render(<UiPartView part={part(both)} />)
    const lines = screen.getAllByTestId('chart-line')
    expect(new Set(lines.map((l) => l.getAttribute('stroke-dasharray'))).size).toBe(2)
    unmount()
    render(<UiPartView part={part(line)} />)
    const markers = screen.getAllByTestId('chart-marker')
    expect(new Set(markers.map((m) => m.getAttribute('data-shape'))).size).toBe(2)
  })

  it('breaks a line at a missing value and still marks the points around it', () => {
    render(<UiPartView part={part(line)} />)
    expect(screen.getAllByTestId('chart-line')).toHaveLength(1)
    expect(screen.getAllByTestId('chart-marker')).toHaveLength(3 + 2)
  })

  it('tells bar series apart by pattern, not only by color', () => {
    render(<UiPartView part={part(bar)} />)
    const fills = screen.getAllByTestId('chart-bar').map((b) => b.getAttribute('fill'))
    expect(new Set(fills).size).toBe(2)
  })

  it('shows the values at a point when it is tapped', () => {
    render(<UiPartView part={part(bar)} />)
    fireEvent.click(screen.getAllByTestId('chart-hit')[1])
    expect(screen.getByTestId('chart-readout')).toHaveTextContent(
      '2023: Tokyo 146,000 JPY · Osaka no value'
    )
  })

  it('toggles a table with the same data', () => {
    render(<UiPartView part={part(line)} />)
    fireEvent.click(screen.getByRole('button', { name: 'Show table' }))
    const table = screen.getByRole('table', { name: 'Average rent. Monthly rent' })
    expect(
      within(table)
        .getAllByRole('columnheader')
        .map((h) => h.textContent)
    ).toEqual(['Year', 'Tokyo (JPY)', 'Osaka (JPY)'])
    expect(within(table).getByRole('cell', { name: '152,000' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Hide table' }))
    expect(screen.queryByRole('table')).not.toBeInTheDocument()
  })

  it.each([
    ['invalid props', part({ ...line, series: [{ label: 'x', values: [1] }] })],
    ['a newer version', part(line, { version: 2 })],
    ['a mismatched component', part(line, { component: 'bar_chart' })],
  ])('renders the fallback markdown for %s', (_, uiPart) => {
    render(<UiPartView part={uiPart} />)
    expect(screen.getByTestId('ui-fallback')).toBeInTheDocument()
    expect(screen.queryByTestId('chart-card')).not.toBeInTheDocument()
  })

  it('spaces line points by time and sizes the tap targets to match', () => {
    const uneven: ChartProps = {
      ...line,
      x: { label: 'Year', type: 'time', values: [2020, 2021, 2026] },
      series: [{ label: 'Tokyo', values: [1, 2, 3] }],
    }
    render(<UiPartView part={part(uneven)} />)
    const xs = screen
      .getAllByTestId('chart-marker')
      .map((m) => Number(/^M([-\d.]+),/.exec(m.getAttribute('d') ?? '')?.[1]) + 3)
    expect(xs[1] - xs[0]).toBeCloseTo((xs[2] - xs[0]) / 6)
    const hits = screen.getAllByTestId('chart-hit').map((h) => Number(h.getAttribute('width')))
    expect(hits[2]).toBeGreaterThan(hits[0])
  })

  it('always marks an isolated point, even when a long series hides its other markers', () => {
    const values = Array.from({ length: 41 }, (_, i) => i)
    const alternating: ChartProps = {
      ...line,
      x: { label: 'Day', type: 'category', values },
      series: [{ label: 'Tokyo', values: values.map((v) => (v % 2 === 0 ? v : null)) }],
    }
    render(<UiPartView part={part(alternating)} />)
    expect(screen.queryAllByTestId('chart-line')).toHaveLength(0)
    expect(screen.getAllByTestId('chart-marker')).toHaveLength(21)
  })

  it('hides markers inside runs of a long series', () => {
    const values = Array.from({ length: 41 }, (_, i) => i)
    const dense: ChartProps = {
      ...line,
      x: { label: 'Day', type: 'category', values },
      series: [{ label: 'Tokyo', values }],
    }
    render(<UiPartView part={part(dense)} />)
    expect(screen.getAllByTestId('chart-line')).toHaveLength(1)
    expect(screen.queryAllByTestId('chart-marker')).toHaveLength(0)
  })

  it.each([
    [
      'a line with a tiny spread at 1e12',
      { ...line, series: [{ label: 'a', values: [1e12, 1e12 + 1, null] }] },
    ],
    ['an all-equal line', { ...line, series: [{ label: 'a', values: [1e12, 1e12, 1e12] }] }],
    ['an all-equal bar chart', { ...bar, series: [{ label: 'a', values: [1e20, 1e20, 1e20] }] }],
    ['an all-zero bar chart', { ...bar, series: [{ label: 'a', values: [0, 0, 0] }] }],
  ])('draws valid SVG for %s', (_, props) => {
    render(<UiPartView part={part(props)} />)
    const svg = screen.getByRole('img', { name: 'Average rent' })
    const attributes = Array.from(svg.querySelectorAll('*')).flatMap((el) =>
      Array.from(el.attributes).map((a) => a.value)
    )
    expect(attributes.filter((v) => /NaN|Infinity/.test(v))).toEqual([])
  })

  it('lets every point of an unordered time axis be selected, and keeps the table in the given order', () => {
    const unordered: ChartProps = {
      ...line,
      x: { label: 'Year', type: 'time', values: [2020, 2026, 2021] },
      series: [{ label: 'Tokyo', values: [1, 3, 2] }],
    }
    render(<UiPartView part={part(unordered)} />)
    const hits = screen.getAllByTestId('chart-hit')
    expect(hits.every((h) => Number(h.getAttribute('width')) > 0)).toBe(true)
    const readouts = hits.map((hit) => {
      fireEvent.click(hit)
      return screen.getByTestId('chart-readout').textContent
    })
    expect(readouts).toEqual(['2020: Tokyo 1 JPY', '2021: Tokyo 2 JPY', '2026: Tokyo 3 JPY'])
    const path = screen.getByTestId('chart-line').getAttribute('d') ?? ''
    const xs = [...path.matchAll(/[ML]([-\d.]+),/g)].map((m) => Number(m[1]))
    expect(xs).toEqual([...xs].sort((a, b) => a - b))
    fireEvent.click(screen.getByRole('button', { name: 'Show table' }))
    expect(
      within(screen.getByRole('table'))
        .getAllByRole('row')
        .slice(1)
        .map((r) => r.firstChild?.textContent)
    ).toEqual(['2020', '2026', '2021'])
  })

  it('gives every y-axis tick a distinct label for small fractions', () => {
    const small: ChartProps = {
      ...line,
      unit: null,
      series: [{ label: 'a', values: [0.01, 0.015, 0.02] }],
    }
    render(<UiPartView part={part(small)} />)
    const labels = screen.getAllByTestId('chart-y-label').map((t) => t.textContent)
    expect(labels.length).toBeGreaterThan(2)
    expect(new Set(labels).size).toBe(labels.length)
  })

  it('keeps small values in the Show table view', () => {
    const small: ChartProps = {
      ...line,
      unit: null,
      series: [{ label: 'Rate', values: [0.001, 0.002, 0.003] }],
    }
    render(<UiPartView part={part(small)} />)
    fireEvent.click(screen.getByRole('button', { name: 'Show table' }))
    const table = screen.getByRole('table')
    expect(within(table).getByRole('cell', { name: '0.001' })).toBeInTheDocument()
    expect(within(table).getByRole('cell', { name: '0.002' })).toBeInTheDocument()
  })

  it('does not repeat the unit when the y label already names it', () => {
    render(<UiPartView part={part({ ...line, yLabel: 'Inflation Rate (%)', unit: '%' })} />)
    expect(screen.getByTestId('chart-readout')).toHaveTextContent(/^Inflation Rate \(%\)$/)
  })

  it('does not repeat a unit the y label already names in other words or case', () => {
    render(<UiPartView part={part({ ...line, yLabel: 'Rent in jpy', unit: 'JPY' })} />)
    expect(screen.getByTestId('chart-readout')).toHaveTextContent(/^Rent in jpy$/)
  })

  it.each([
    ['Weight', 'g', 'Weight (g)'],
    ['Response time', 's', 'Response time (s)'],
    ['Inflation Rate (%)', '%', 'Inflation Rate (%)'],
    ['Rent in jpy', 'JPY', 'Rent in jpy'],
    ['Mass [kg]', 'kg', 'Mass [kg]'],
    ['Speed (km/h)', 'km/h', 'Speed (km/h)'],
    ['Background', 'g', 'Background (g)'],
  ])('reads %s with unit %s as "%s"', (yLabel, unit, expected) => {
    render(<UiPartView part={part({ ...line, yLabel, unit })} />)
    expect(screen.getByTestId('chart-readout').textContent).toBe(expected)
  })

  it('adds the unit to a y label that does not name it', () => {
    render(<UiPartView part={part({ ...line, yLabel: 'Monthly rent', unit: 'JPY' })} />)
    expect(screen.getByTestId('chart-readout')).toHaveTextContent(/^Monthly rent \(JPY\)$/)
  })

  it('states an exact baseline under the chart when tick labels are offsets', () => {
    const flat: ChartProps = {
      ...line,
      unit: null,
      series: [{ label: 'a', values: [1e12, 1e12 + 0.5, 1e12 + 1] }],
    }
    render(<UiPartView part={part(flat)} />)
    expect(screen.getByTestId('chart-axis-caption')).toHaveTextContent(
      'Offsets from 1,000,000,000,000'
    )
    expect(screen.getAllByTestId('chart-y-label')[0]).toHaveTextContent('+0')
  })

  it('groups observations that share a time into one tap target that lists them all', () => {
    const duplicates: ChartProps = {
      ...line,
      x: { label: 'Year', type: 'time', values: [2020, 2021, 2020] },
      series: [{ label: 'Tokyo', values: [1, 3, 2] }],
    }
    render(<UiPartView part={part(duplicates)} />)
    const hits = screen.getAllByTestId('chart-hit')
    expect(hits).toHaveLength(2)
    expect(hits.every((h) => Number(h.getAttribute('width')) > 0)).toBe(true)
    fireEvent.click(hits[0])
    expect(screen.getByTestId('chart-readout')).toHaveTextContent(
      '2020: Tokyo 1 JPY; 2020: Tokyo 2 JPY'
    )
    fireEvent.click(hits[1])
    expect(screen.getByTestId('chart-readout')).toHaveTextContent('2021: Tokyo 3 JPY')
  })
})
