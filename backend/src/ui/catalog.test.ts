import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, it, expect } from 'vitest'
import {
  MAX_TABLE_ROWS,
  MAX_UI_PROPS_BYTES,
  columnAlign,
  formatCell,
  oneLine,
  tableFallbackText,
  validateTable,
} from './catalog'
import type { ColumnFormat, TableProps } from './catalog'

const rents: TableProps = {
  title: 'Average rent',
  columns: [
    { label: 'City', align: null, format: null },
    { label: '2025', align: null, format: 'currency' },
    { label: 'Change', align: null, format: 'percent' },
  ],
  rows: [{ cells: ['Tokyo', 152000, 4.5] }, { cells: ['Osaka', 98000, null] }],
  caption: 'Monthly rent in JPY',
}

function errorsOf(value: unknown): string[] {
  const result = validateTable(value)
  return result.ok ? [] : result.errors
}

describe('validateTable', () => {
  it('accepts a valid table and returns its normalised props', () => {
    const result = validateTable({ ...rents, extra: 'dropped' })
    expect(result).toEqual({ ok: true, props: rents })
  })

  it('rejects a row whose length differs from the number of columns', () => {
    expect(errorsOf({ ...rents, rows: [{ cells: ['Tokyo', 1] }] })).toEqual([
      'rows.0: row has 2 cells but there are 3 columns',
    ])
  })

  it(`rejects more than ${MAX_TABLE_ROWS} rows`, () => {
    const rows = Array.from({ length: MAX_TABLE_ROWS + 1 }, (_, i) => ({ cells: [`r${i}`, i, i] }))
    expect(errorsOf({ ...rents, rows })).toEqual([
      `rows: Too big: expected array to have <=${MAX_TABLE_ROWS} items`,
    ])
  })

  it('rejects props larger than 64 KB', () => {
    const big = 'x'.repeat(400)
    const rows = Array.from({ length: MAX_TABLE_ROWS }, () => ({ cells: [big, 1, 1] }))
    expect(JSON.stringify({ ...rents, rows }).length).toBeGreaterThan(MAX_UI_PROPS_BYTES)
    expect(errorsOf({ ...rents, rows })).toEqual([
      `props are larger than ${MAX_UI_PROPS_BYTES} bytes`,
    ])
  })

  it('rejects non-finite numbers and missing nullable keys', () => {
    expect(
      errorsOf({ ...rents, rows: [{ cells: ['Tokyo', Infinity, 1] }], caption: undefined })
    ).toEqual([
      'rows.0.cells.1: Invalid input',
      'caption: Invalid input: expected string, received undefined',
    ])
  })

  it('reports at most 5 errors', () => {
    const rows = Array.from({ length: 8 }, () => ({ cells: ['only one cell'] }))
    expect(errorsOf({ ...rents, rows })).toHaveLength(5)
  })
})

function hasArrayInArray(value: unknown, insideArray = false): boolean {
  if (Array.isArray(value)) {
    return insideArray || value.some((item) => hasArrayInArray(item, true))
  }
  if (typeof value === 'object' && value !== null) {
    return Object.values(value).some((item) => hasArrayInArray(item))
  }
  return false
}

describe('Firestore compatibility', () => {
  it('normalised props never put an array directly inside an array, which Firestore cannot store', () => {
    const result = validateTable(rents)
    expect(result.ok && hasArrayInArray(result.props)).toBe(false)
  })
})

describe('formatCell for tiny values', () => {
  it.each([3e-30, -1e-300, 4.56e-9, 5e-7])(
    'never shows %s as zero or as a long expansion',
    (value) => {
      const formats: Array<ColumnFormat | null> = ['number', 'currency', 'percent', 'text', null]
      for (const format of formats) {
        const text = formatCell(value, format).replace('%', '')
        expect(Number(text)).not.toBe(0)
        expect(Math.abs(Number(text) - value) / Math.abs(value)).toBeLessThan(0.01)
        expect(text.length).toBeLessThanOrEqual(12)
      }
    }
  )

  it('keeps ordinary small values in decimal form', () => {
    expect(formatCell(0.0000123, 'number')).toBe('0.0000123')
    expect(formatCell(3e-30, 'number')).toBe('3E-30')
  })
})

describe('table validation edge cases', () => {
  it('rejects NaN and Infinity cells', () => {
    expect(validateTable({ ...rents, rows: [{ cells: ['Tokyo', NaN, 1] }] }).ok).toBe(false)
    expect(validateTable({ ...rents, rows: [{ cells: ['Tokyo', 1, -Infinity] }] }).ok).toBe(false)
  })
})

describe('formatCell', () => {
  it('formats numbers by column format and leaves plain numbers ungrouped', () => {
    expect(formatCell(152000, 'currency')).toBe('152,000')
    expect(formatCell(1234.567, 'number')).toBe('1,234.57')
    expect(formatCell(4.5, 'percent')).toBe('4.5%')
    expect(formatCell(2026, null)).toBe('2026')
    expect(formatCell(2026, 'text')).toBe('2026')
    expect(formatCell('Tokyo', 'number')).toBe('Tokyo')
    expect(formatCell(null, 'number')).toBe('')
  })
})

describe('formatCell precision', () => {
  it('keeps small values instead of rounding them away', () => {
    expect(formatCell(0.0123, 'number')).toBe('0.0123')
    expect(formatCell(0.014, 'number')).toBe('0.014')
    expect(formatCell(0.123456, 'number')).toBe('0.1235')
    expect(formatCell(-0.00456, 'currency')).toBe('-0.00456')
    expect(formatCell(0.5, 'percent')).toBe('0.5%')
    expect(formatCell(0.0123, null)).toBe('0.0123')
  })

  it('leaves integers exact and drops float noise', () => {
    expect(formatCell(152000, 'number')).toBe('152,000')
    expect(formatCell(2026, null)).toBe('2026')
    expect(formatCell(0.1 + 0.2, null)).toBe('0.3')
    expect(formatCell(1234.5678, null)).toBe('1234.57')
    expect(formatCell(1.005 + 1e-12, 'text')).toBe('1.01')
  })
})

describe('columnAlign', () => {
  it('uses the explicit align, then numeric formats, then numeric cells', () => {
    expect(columnAlign(rents, 0)).toBe('left')
    expect(columnAlign(rents, 1)).toBe('right')
    expect(
      columnAlign({ ...rents, columns: [{ label: 'Year', align: 'left', format: 'number' }] }, 0)
    ).toBe('left')
    expect(
      columnAlign(
        {
          ...rents,
          columns: [{ label: 'Year', align: null, format: null }],
          rows: [{ cells: [2025] }, { cells: [null] }, { cells: [2026] }],
        },
        0
      )
    ).toBe('right')
  })
})

describe('tableFallbackText', () => {
  it('builds a GFM table with title, alignment and caption from the props', () => {
    expect(tableFallbackText(rents)).toBe(
      [
        '**Average rent**',
        '',
        '| City | 2025 | Change |',
        '| :--- | ---: | ---: |',
        '| Tokyo | 152,000 | 4.5% |',
        '| Osaka | 98,000 |  |',
        '',
        'Monthly rent in JPY',
      ].join('\n')
    )
  })

  it('keeps cell text plain by escaping markdown and flattening newlines', () => {
    const text = tableFallbackText({
      title: null,
      columns: [{ label: 'a|b', align: null, format: null }],
      rows: [{ cells: ['<b>*x*</b>\n[y](z)'] }],
      caption: null,
    })
    expect(text).toBe(['| a\\|b |', '| :--- |', '| \\<b\\>\\*x\\*\\</b\\> \\[y\\](z) |'].join('\n'))
  })
})

describe('catalog copies', () => {
  it('frontend copy is byte-identical to the backend catalog', () => {
    const backend = readFileSync(resolve(__dirname, 'catalog.ts'))
    const frontend = readFileSync(resolve(__dirname, '../../../frontend/src/ui/catalog.ts'))
    expect(frontend.equals(backend)).toBe(true)
  })
})

describe('oneLine', () => {
  const OLD = /\s*\n\s*/g

  it('joins lines as the old whitespace pattern did, on 20,000 random texts', () => {
    let state = 42
    const random = () => {
      state = (state * 1103515245 + 12345) % 2147483648
      return state / 2147483648
    }
    const alphabet = 'ab \t\n\r\u00a0\u2028\ufeff'
    for (let i = 0; i < 20000; i++) {
      const text = Array.from(
        { length: Math.floor(random() * 16) },
        () => alphabet[Math.floor(random() * alphabet.length)]
      ).join('')
      expect([text, oneLine(text)]).toEqual([text, text.replace(OLD, ' ')])
    }
  })

  it('reads a 64 KiB run of spaces with no newline in under 50 ms', () => {
    const started = performance.now()
    const text = tableFallbackText({
      title: null,
      columns: [{ label: ' '.repeat(65535) + 'x', align: null, format: null }],
      rows: [],
      caption: null,
    } as unknown as TableProps)
    expect(text).toContain('x')
    expect(performance.now() - started).toBeLessThan(50)
  })
})
