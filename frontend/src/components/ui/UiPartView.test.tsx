import { render, screen, fireEvent, within } from '@testing-library/react'
import { describe, it, expect } from 'vitest'
import UiPartView from './UiPartView'
import type { UiPart } from '../../types'
import type { TableProps } from '@shared-ui/catalog'

const props: TableProps = {
  title: 'Average rent',
  columns: [
    { label: 'City', align: null, format: null },
    { label: 'Rent (JPY)', align: null, format: 'currency' },
  ],
  rows: [{ cells: ['Tokyo', 152000] }, { cells: ['Osaka', 98000] }],
  caption: 'Monthly rent for a one-bedroom flat',
}

function part(overrides: Partial<UiPart> = {}): UiPart {
  return {
    id: 'p0',
    index: 0,
    type: 'ui',
    component: 'table',
    version: 1,
    props,
    fallbackText: '| Fallback | Table |\n| --- | --- |\n| a | b |',
    ...overrides,
  }
}

describe('UiPartView table', () => {
  it('renders a real table named by its title and caption, with column headers', () => {
    render(<UiPartView part={part()} />)
    const table = screen.getByRole('table', {
      name: 'Average rent. Monthly rent for a one-bedroom flat',
    })
    const headers = within(table).getAllByRole('columnheader')
    expect(headers.map((h) => h.textContent)).toEqual(['City', 'Rent (JPY)'])
    expect(headers.every((h) => h.getAttribute('scope') === 'col')).toBe(true)
    expect(screen.getByText('Average rent')).toBeVisible()
    expect(screen.getByText('Monthly rent for a one-bedroom flat')).toBeVisible()
  })

  it('formats and right-aligns numeric columns', () => {
    render(<UiPartView part={part()} />)
    const cell = screen.getByRole('cell', { name: '152,000' })
    expect(cell).toHaveClass('text-right')
    expect(screen.getByRole('cell', { name: 'Tokyo' })).not.toHaveClass('text-right')
  })

  it('shows the first 20 rows and a button that shows all of them', () => {
    const rows = Array.from({ length: 25 }, (_, i) => ({ cells: [`City ${i + 1}`, i] }))
    render(<UiPartView part={part({ props: { ...props, rows } })} />)
    expect(screen.getAllByRole('row')).toHaveLength(21)
    fireEvent.click(screen.getByRole('button', { name: 'Show all 25 rows' }))
    expect(screen.getAllByRole('row')).toHaveLength(26)
    expect(screen.queryByRole('button', { name: /Show all/ })).not.toBeInTheDocument()
  })

  it('has no show-all button for 20 rows or fewer', () => {
    render(<UiPartView part={part()} />)
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })

  it.each([
    ['invalid props', part({ props: { ...props, rows: [{ cells: ['only one cell'] }] } })],
    ['an unknown component', part({ component: 'pie_chart' })],
    ['a newer version', part({ version: 2 })],
  ])('renders the fallback markdown for %s', (_, uiPart) => {
    render(<UiPartView part={uiPart} />)
    const fallback = screen.getByTestId('ui-fallback')
    expect(
      within(fallback)
        .getAllByRole('columnheader')
        .map((h) => h.textContent)
    ).toEqual(['Fallback', 'Table'])
    expect(screen.queryByTestId('table-card')).not.toBeInTheDocument()
    expect(fallback).not.toHaveClass('bg-gray-200')
  })

  it('shows small numbers without rounding them to zero', () => {
    render(
      <UiPartView
        part={part({
          props: {
            ...props,
            rows: [{ cells: ['A', 0.0123] }, { cells: ['B', 0.014] }],
          },
        })}
      />
    )
    expect(screen.getByRole('cell', { name: '0.0123' })).toBeInTheDocument()
    expect(screen.getByRole('cell', { name: '0.014' })).toBeInTheDocument()
  })
})
