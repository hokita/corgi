import { render } from '@testing-library/react'
import { describe, it, expect } from 'vitest'
import UiPartView from './UiPartView'
import type { ChartProps } from '@shared-ui/catalog'
import { base, expectReadableXLabels, invalidAttributes, part, xLabels } from './chartTestHelpers'

describe('x axis labels', () => {
  it.each<[string, ChartProps['kind']]>([
    ['line', 'line'],
    ['bar', 'bar'],
  ])('thins x labels for 500 points on a %s chart so they do not overlap', (_, kind) => {
    const values = Array.from({ length: 500 }, (_, i) => `day ${i + 1}`)
    render(
      <UiPartView
        part={part({
          ...base,
          kind,
          x: { label: 'x', type: 'category', values },
          series: [{ label: 's', values: values.map((_, i) => i) }],
        })}
      />
    )
    expect(xLabels().length).toBeLessThanOrEqual(6)
    expectReadableXLabels()
    expect(invalidAttributes()).toEqual([])
  })

  it('shortens and thins very long category labels so they stay readable', () => {
    const values = Array.from({ length: 6 }, (_, i) => `A very long category name number ${i}`)
    render(
      <UiPartView
        part={part({
          ...base,
          kind: 'bar',
          x: { label: 'x', type: 'category', values },
          series: [{ label: 's', values: values.map((_, i) => i + 1) }],
        })}
      />
    )
    expectReadableXLabels()
    expect(xLabels().every(({ text }) => text.length <= 16)).toBe(true)
  })

  it('keeps date labels on a time axis readable', () => {
    const values = [
      '2024-01-01',
      '2024-02-01',
      '2024-03-01',
      '2024-04-01',
      '2024-05-01',
      '2024-06-01',
    ]
    render(
      <UiPartView
        part={part({
          ...base,
          x: { label: 'x', type: 'time', values },
          series: [{ label: 's', values: values.map((_, i) => i) }],
        })}
      />
    )
    expectReadableXLabels()
  })
})
