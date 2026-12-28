import { screen } from '@testing-library/react'
import { expect } from 'vitest'
import type { UiPart } from '../../types'
import type { ChartProps } from '@shared-ui/catalog'

const CHAR_WIDTH = 7

export const base: ChartProps = {
  kind: 'line',
  title: 'Edge',
  x: { label: 'x', type: 'category', values: ['a', 'b', 'c'] },
  series: [{ label: 's', values: [1, 2, 3] }],
  yLabel: null,
  unit: null,
  stacked: null,
}

export function part(props: ChartProps): UiPart {
  return {
    id: 'p0',
    index: 0,
    type: 'ui',
    component: props.kind === 'bar' ? 'bar_chart' : 'line_chart',
    version: 1,
    props,
    fallbackText: '| x |',
  }
}

export function invalidAttributes(): string[] {
  const svg = screen.getByRole('img', { name: 'Edge' })
  return Array.from(svg.querySelectorAll('*')).flatMap((el) =>
    Array.from(el.attributes)
      .map((a) => a.value)
      .filter((v) => /NaN|Infinity/.test(v))
  )
}

export function xLabels(): Array<{ x: number; text: string }> {
  return screen.getAllByTestId('chart-x-label').map((t) => ({
    x: Number(t.getAttribute('x')),
    text: t.textContent ?? '',
  }))
}

function viewWidth(): number {
  return Number(screen.getByRole('img', { name: 'Edge' }).getAttribute('viewBox')?.split(' ')[2])
}

export function expectReadableXLabels(): void {
  const labels = xLabels()
  const width = viewWidth()
  labels.forEach(({ x, text }) => {
    const half = (text.length * CHAR_WIDTH) / 2
    expect(x - half).toBeGreaterThanOrEqual(0)
    expect(x + half).toBeLessThanOrEqual(width)
  })
  labels.slice(1).forEach((label, i) => {
    const previous = labels[i]
    expect(label.x - previous.x).toBeGreaterThanOrEqual(
      ((label.text.length + previous.text.length) * CHAR_WIDTH) / 2
    )
  })
}

export function bars(): Array<{ top: number; bottom: number }> {
  return screen.getAllByTestId('chart-bar').map((b) => {
    const top = Number(b.getAttribute('y'))
    return { top, bottom: top + Number(b.getAttribute('height')) }
  })
}
