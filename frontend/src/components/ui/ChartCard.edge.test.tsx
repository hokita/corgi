import { render, screen, fireEvent } from '@testing-library/react'
import { describe, it, expect } from 'vitest'
import UiPartView from './UiPartView'
import { bars, base, invalidAttributes, part } from './chartTestHelpers'

describe('chart edge cases', () => {
  it('draws a series that is all missing next to one that has values', () => {
    render(
      <UiPartView
        part={part({
          ...base,
          series: [
            { label: 'empty', values: [null, null, null] },
            { label: 'full', values: [1, 2, 3] },
          ],
        })}
      />
    )
    expect(screen.getAllByRole('listitem').map((i) => i.textContent)).toEqual(['empty', 'full'])
    expect(screen.getAllByTestId('chart-line')).toHaveLength(1)
    expect(invalidAttributes()).toEqual([])
  })

  it('marks a series with a single value and draws no line for it', () => {
    render(
      <UiPartView part={part({ ...base, series: [{ label: 's', values: [null, 5, null] }] })} />
    )
    expect(screen.queryAllByTestId('chart-line')).toHaveLength(0)
    expect(screen.getAllByTestId('chart-marker')).toHaveLength(1)
    expect(invalidAttributes()).toEqual([])
  })

  it('hangs negative-only bars from the zero line', () => {
    render(
      <UiPartView
        part={part({ ...base, kind: 'bar', series: [{ label: 's', values: [-1, -5, -3] }] })}
      />
    )
    const tops = bars().map((b) => b.top)
    expect(new Set(tops.map((t) => t.toFixed(3))).size).toBe(1)
    expect(invalidAttributes()).toEqual([])
  })

  it('meets mixed-sign grouped bars at the zero line', () => {
    render(
      <UiPartView
        part={part({ ...base, kind: 'bar', series: [{ label: 's', values: [4, -2, 1] }] })}
      />
    )
    const [up, down] = bars()
    expect(up.bottom).toBeCloseTo(down.top)
  })

  it('stacks positive values above and negative values below the zero line', () => {
    render(
      <UiPartView
        part={part({
          ...base,
          kind: 'bar',
          stacked: true,
          x: { label: 'x', type: 'category', values: ['a', 'b'] },
          series: [
            { label: 'up', values: [3, 1] },
            { label: 'down', values: [-2, -1] },
          ],
        })}
      />
    )
    const [upA, downA, upB] = bars()
    expect(upA.bottom).toBeCloseTo(downA.top)
    expect(upB.bottom).toBeCloseTo(upA.bottom)
  })

  it('treats duplicate category labels as separate bars with their own readout', () => {
    render(
      <UiPartView
        part={part({
          ...base,
          kind: 'bar',
          x: { label: 'x', type: 'category', values: ['A', 'A', 'B'] },
          series: [{ label: 's', values: [1, 2, 3] }],
        })}
      />
    )
    const hits = screen.getAllByTestId('chart-hit')
    expect(hits).toHaveLength(3)
    fireEvent.click(hits[1])
    expect(screen.getByTestId('chart-readout')).toHaveTextContent('A: s 2')
  })

  it('keeps the given order and even spacing when some time values cannot be parsed', () => {
    render(
      <UiPartView
        part={part({
          ...base,
          x: { label: 'x', type: 'time', values: ['2024-03-01', 'soon', '2024-01-01'] },
        })}
      />
    )
    const hits = screen.getAllByTestId('chart-hit').map((h) => Number(h.getAttribute('width')))
    expect(hits[0]).toBeCloseTo(hits[1])
    fireEvent.click(screen.getAllByTestId('chart-hit')[0])
    expect(screen.getByTestId('chart-readout')).toHaveTextContent('2024-03-01: s 1')
  })

  it('shows the fallback for a stored chart with a single point', () => {
    render(
      <UiPartView
        part={part({
          ...base,
          x: { label: 'x', type: 'category', values: ['a'] },
          series: [{ label: 's', values: [1] }],
        })}
      />
    )
    expect(screen.getByTestId('ui-fallback')).toBeInTheDocument()
  })

  it('shows tiny values in the tap readout instead of zero', () => {
    render(
      <UiPartView
        part={part({ ...base, series: [{ label: 's', values: [3e-30, 6e-30, 9e-30] }] })}
      />
    )
    fireEvent.click(screen.getAllByTestId('chart-hit')[0])
    expect(screen.getByTestId('chart-readout')).toHaveTextContent('a: s 3E-30')
  })
})
