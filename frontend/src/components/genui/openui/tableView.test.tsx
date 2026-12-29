import { describe, expect, it } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { Renderer } from '@openuidev/react-lang'
import { openUiLibrary } from './library'

const END = 'openui-table-align-right'

function show(source: string) {
  return render(<Renderer library={openUiLibrary} response={source} isStreaming={false} />)
}

function cellsOf(column: number): HTMLElement[] {
  return screen
    .getAllByRole('row')
    .slice(1)
    .map((row) => within(row).getAllByRole('cell')[column])
}

const RENTS = [
  'root = Card([rents])',
  'rents = Table([',
  '  Col("City", ["Tokyo", "Osaka"], "string"),',
  '  Col("Rent (JPY)", [152000, 98000], "number"),',
  '  Col("Change (%)", [4.5, null], "number"),',
  '  Col("Code", ["1000", "2000"])',
  '])',
].join('\n')

describe('OpenUI library Table', () => {
  it('writes numbers in a number column with thousands separators, and percent as the model wrote it', () => {
    show(RENTS)
    expect(cellsOf(1).map((cell) => cell.textContent)).toEqual(['152,000', '98,000'])
    expect(cellsOf(2).map((cell) => cell.textContent)).toEqual(['4.5', ''])
  })

  it('aligns number columns and their headers to the end, and text columns to the start', () => {
    show(RENTS)
    const heads = screen.getAllByRole('columnheader')
    expect(heads.map((head) => head.innerHTML.includes(END))).toEqual([false, true, true, false])
    expect(cellsOf(1).every((cell) => cell.classList.contains(END))).toBe(true)
    expect(cellsOf(0).some((cell) => cell.classList.contains(END))).toBe(false)
    expect(cellsOf(3).map((cell) => cell.textContent)).toEqual(['1000', '2000'])
    expect(cellsOf(3).some((cell) => cell.classList.contains(END))).toBe(false)
  })

  it('aligns an untyped column of numbers to the end, as tools and A2UI do', () => {
    show('root = Card([Table([Col("Year", [2024, 2025])])])')
    expect(cellsOf(0).map((cell) => cell.textContent)).toEqual(['2024', '2025'])
    expect(cellsOf(0).every((cell) => cell.classList.contains(END))).toBe(true)
  })

  it('pages ten rows at a time', () => {
    const counts = Array.from({ length: 12 }, (_, i) => i + 1)
    show(`root = Card([Table([Col("Count", ${JSON.stringify(counts)}, "number")])])`)
    expect(cellsOf(0)).toHaveLength(10)
    fireEvent.click(screen.getByRole('button', { name: 'Next page' }))
    expect(cellsOf(0).map((cell) => cell.textContent)).toEqual(['11', '12'])
  })
})
