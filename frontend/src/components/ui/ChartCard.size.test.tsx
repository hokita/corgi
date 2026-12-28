import { act, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import UiPartView from './UiPartView'
import { base, part } from './chartTestHelpers'

type Resize = (entries: Array<{ contentRect: { width: number } }>) => void

function reportWidths(initial: number): { resize: (width: number) => void } {
  const callbacks: Resize[] = []
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(callback: Resize) {
        callbacks.push(callback)
      }
      observe() {
        callbacks.forEach((callback) => callback([{ contentRect: { width: initial } }]))
      }
      unobserve() {}
      disconnect() {}
    }
  )
  return {
    resize: (width) =>
      act(() => callbacks.forEach((callback) => callback([{ contentRect: { width } }]))),
  }
}

const chart = () => screen.getByRole('img', { name: 'Edge' })
const viewWidth = () => Number(chart().getAttribute('viewBox')?.split(' ')[2])

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('ChartCard size', () => {
  it('draws in screen pixels at the measured card width, so it needs no width cap', () => {
    reportWidths(700)
    render(<UiPartView part={part(base)} />)
    expect(viewWidth()).toBe(700)
    expect(chart()).toHaveAttribute('width', '700')
    expect(chart().getAttribute('class') ?? '').not.toContain('540px')
  })

  it('redraws at the new width when the card is resized', () => {
    const { resize } = reportWidths(700)
    render(<UiPartView part={part(base)} />)
    resize(350)
    expect(viewWidth()).toBe(350)
    expect(chart()).toHaveAttribute('width', '350')
  })

  it('draws tick labels at 12px', () => {
    reportWidths(700)
    render(<UiPartView part={part(base)} />)
    const ticks = [
      ...screen.getAllByTestId('chart-y-label'),
      ...screen.getAllByTestId('chart-x-label'),
    ]
    expect(ticks.length).toBeGreaterThan(0)
    ticks.forEach((tick) => expect(tick).toHaveAttribute('font-size', '12'))
  })

  it('leaves room left of the plot for the longest value label', () => {
    reportWidths(350)
    render(
      <UiPartView
        part={part({ ...base, series: [{ label: 's', values: [123456.1, 123456.5, 123456.9] }] })}
      />
    )
    screen.getAllByTestId('chart-y-label').forEach((label) => {
      const right = Number(label.getAttribute('x'))
      expect(right - (label.textContent ?? '').length * 7).toBeGreaterThanOrEqual(0)
    })
  })

  it('draws the first series in the accent and the second in dashed zinc', () => {
    reportWidths(700)
    render(
      <UiPartView
        part={part({
          ...base,
          series: [
            { label: 'a', values: [1, 2, 3] },
            { label: 'b', values: [3, 2, 1] },
          ],
        })}
      />
    )
    const [first, second] = screen.getAllByTestId('chart-line')
    expect(first).toHaveAttribute('stroke', '#0068d6')
    expect(second).toHaveAttribute('stroke', '#52525b')
    expect(second.getAttribute('stroke-dasharray')).not.toBe('none')
  })
})
