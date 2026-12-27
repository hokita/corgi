import { readFileSync } from 'node:fs'
import { beforeAll, describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import TableCard from './TableCard'
import type { TableProps } from '@shared-ui/catalog'

const RENTS: TableProps = {
  title: 'Average Monthly Apartment Rent',
  columns: [
    { key: 'city', label: 'City' },
    { key: 'studio', label: '1K / Studio', format: 'number' },
    { key: 'one', label: '1LDK (1-Bedroom)', format: 'number' },
  ],
  rows: [{ cells: ['Tokyo (23 Wards)', 111000, 188000] }],
}

beforeAll(() => {
  const style = document.createElement('style')
  style.textContent = readFileSync('src/components/ui/tableCells.css', 'utf8')
  document.head.appendChild(style)
})

describe('TableCard on a phone', () => {
  it('wraps headers and cells with narrow minimum columns, like the OpenUI table, so three columns fit 390px', () => {
    render(<TableCard props={RENTS} />)
    const head = screen.getByRole('columnheader', { name: '1LDK (1-Bedroom)' })
    const cell = screen.getByRole('cell', { name: 'Tokyo (23 Wards)' })
    expect(getComputedStyle(head).whiteSpace).toBe('normal')
    expect(getComputedStyle(cell).whiteSpace).toBe('normal')
    expect(getComputedStyle(cell).overflowWrap).toBe('anywhere')
    expect(getComputedStyle(cell).minWidth).toBe('4rem')
    expect(getComputedStyle(cell).maxWidth).toBe('16rem')
    expect(getComputedStyle(cell).verticalAlign).toBe('top')
    for (const el of [head, cell]) {
      expect(getComputedStyle(el).paddingLeft).toBe('6px')
      expect(getComputedStyle(el).paddingRight).toBe('6px')
    }
  })

  it('leaves no utility class that would override the shared rules', () => {
    render(<TableCard props={RENTS} />)
    for (const el of [...screen.getAllByRole('columnheader'), ...screen.getAllByRole('cell')]) {
      expect(el.className).not.toMatch(/\b(whitespace-nowrap|px-\d)\b/)
    }
  })
})
