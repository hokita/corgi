import { render, screen } from '@testing-library/react'
import { describe, it, expect } from 'vitest'
import UiPartView from './UiPartView'
import { base, invalidAttributes, part } from './chartTestHelpers'

describe('y axis edge cases', () => {
  it.each([
    ['near zero', [1e-12, 2e-12, 1.5e-12]],
    ['around zero', [-1e-12, 1e-12, 0]],
    ['all zero line', [0, 0, 0]],
  ])('draws a %s domain as valid SVG with distinct labels', (_, values) => {
    render(<UiPartView part={part({ ...base, series: [{ label: 's', values }] })} />)
    expect(invalidAttributes()).toEqual([])
    const labels = screen.getAllByTestId('chart-y-label').map((t) => t.textContent)
    expect(new Set(labels).size).toBe(labels.length)
  })
})
