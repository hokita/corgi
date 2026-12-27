import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import {
  OVERLAY_RULES,
  createOpenUIFormat,
  openUIFormat,
  openUISignature,
  preScanOpenUI,
} from './openui'
import {
  validateChart,
  validateDiagram,
  validateFlashcards,
  validateSequence,
  validateTable,
} from '../shared/catalog'
import { MAX_BLOCK_BYTES } from '../../core/blockExtractor'
import type { Decoded } from './types'

function fixture(name: string): string {
  return readFileSync(join(__dirname, 'fixtures', 'openui', name), 'utf8').trimEnd()
}

function items(decoded: Decoded) {
  if (!decoded.ok) throw new Error(`expected ok, got ${decoded.code}: ${decoded.errors.join('; ')}`)
  return decoded.items
}

describe('openUIFormat', () => {
  it('is the openui mode with the openui-lang fence', () => {
    expect(openUIFormat.mode).toBe('openui')
    expect(openUIFormat.fence).toBe('openui-lang')
    expect(openUIFormat.label).toBe('OpenUI Lang')
  })
})

describe('openUIFormat.prompt', () => {
  const prompt = openUIFormat.prompt(['table', 'chart', 'diagram', 'sequence', 'flashcards'])

  it('states the syntax rules', () => {
    expect(prompt).toContain('```openui-lang')
    expect(prompt).toContain('root = Stack([')
    expect(prompt).toContain('Arguments are POSITIONAL')
    expect(prompt).toContain('write null to skip')
  })

  it('does not ask for one line or forbid variables, comments or trailing commas', () => {
    for (const banned of [
      'one line',
      'Do not define other variables',
      'No expressions, comments',
      'trailing commas',
    ]) {
      expect(prompt).not.toContain(banned)
    }
  })

  it('shows an example that uses references across lines', () => {
    const example = prompt.slice(
      prompt.indexOf('```openui-lang\n') + 15,
      prompt.indexOf('\n```', prompt.indexOf('```openui-lang\n'))
    )
    expect(example.split('\n')).toEqual([
      'root = Stack([rent])',
      'rent = Table("Rent", cols, rows, null)',
      'cols = [{label: "City"}, {label: "Rent (JPY)", format: "currency"}]',
      'rows = [{cells: ["Tokyo", 152000]}, {cells: ["Osaka", 98000]}]',
    ])
    expect(openUIFormat.decode(example).ok).toBe(true)
  })

  it('has 5 numbered rules, all from OVERLAY_RULES', () => {
    expect(OVERLAY_RULES).toHaveLength(5)
    OVERLAY_RULES.forEach((rule, i) => expect(prompt).toContain(`${i + 1}. ${rule}`))
    expect(prompt).not.toContain('6. ')
  })

  it('lists every enabled component with its signature, guidance, descriptions and limits', () => {
    for (const name of ['Table(', 'Chart(', 'Diagram(', 'Sequence(', 'Flashcards(']) {
      expect(prompt).toContain(name)
    }
    expect(prompt).toContain(openUISignature('table'))
    expect(prompt).toContain('Show data to the user as a table.')
    expect(prompt).toContain('null aligns numbers right and text left')
    expect(prompt).toContain('One value per x value, in the same order; null for a missing value')
    expect(prompt).toContain('(1–200)')
  })

  it('drops wording that conflicts with corgi or names render tools', () => {
    for (const banned of [
      'ENTIRE response',
      'dashboard',
      'forms',
      'After calling it',
      'after calling it',
      'render_',
    ]) {
      expect(prompt).not.toContain(banned)
    }
  })

  it('offers only the enabled components', () => {
    const tableOnly = openUIFormat.prompt(['table'])
    expect(tableOnly).toContain('Stack(children: Table[])')
    expect(tableOnly).not.toContain('Chart(')
  })
})

describe('openUISignature', () => {
  it('marks nullable props optional and shows array limits', () => {
    expect(openUISignature('table')).toBe(
      'Table(title?: string, columns: {label: string, align?: "left" | "right", format?: "text" | "number" | "percent" | "currency"}[] (1–12), rows: {cells: (string | number | null)[]}[] (1–200), caption?: string)'
    )
  })

  it('keeps null inside arrays and nullable booleans optional', () => {
    const signature = openUISignature('chart')
    expect(signature).toContain('values: (number | null)[]')
    expect(signature).toContain('stacked?: boolean')
    expect(signature.startsWith('Chart(kind: "bar" | "line", title: string, x: {')).toBe(true)
  })
})

describe('preScanOpenUI', () => {
  it('passes a normal program', () => {
    expect(preScanOpenUI(fixture('report-table.txt'))).toBeUndefined()
  })

  it('ignores brackets and quotes inside strings', () => {
    expect(preScanOpenUI(fixture('braces-in-string.txt'))).toBeUndefined()
  })

  it.each([
    ['depth-25.txt', 'too_deep'],
    ['statements-33.txt', 'too_many'],
    ['cycle.txt', 'unresolved'],
    ['unresolved.txt', 'unresolved'],
  ])('rejects %s as %s', (name, code) => {
    expect(preScanOpenUI(fixture(name))).toMatchObject({ ok: false, code })
  })

  it('rejects an empty block', () => {
    expect(preScanOpenUI('  \n ')).toMatchObject({ ok: false, code: 'empty' })
  })

  it('accepts single-quoted strings, with escapes and double quotes inside', () => {
    expect(
      preScanOpenUI(
        "root = Stack([t])\nt = Table('Rent \\'s \"x\" (', [{label: 'City'}], [{cells: ['Tokyo']}])"
      )
    ).toBeUndefined()
  })

  it('ignores "# comment" and "// comment" lines and comments after code', () => {
    const source = [
      '# rents table',
      '// built from the search results',
      'root = Stack([t]) # the only component',
      't = Table("Rent", [{label: "City"}], rows) // three cities',
      'rows = [{cells: ["Tokyo"]}]',
    ].join('\n')
    expect(preScanOpenUI(source)).toBeUndefined()
    expect(openUIFormat.decode(source).ok).toBe(true)
  })

  it('does not treat # or // inside a string as a comment', () => {
    expect(
      preScanOpenUI('root = Stack([t])\nt = Table("C# // tips", [{label: "#"}], [{cells: ["a"]}])')
    ).toBeUndefined()
  })

  it(`rejects a block over ${MAX_BLOCK_BYTES} bytes`, () => {
    expect(preScanOpenUI('x'.repeat(MAX_BLOCK_BYTES + 1))).toMatchObject({
      ok: false,
      code: 'too_large',
    })
  })
})

describe('openUIFormat.decode', () => {
  it('decodes the report table into valid table args', () => {
    const [item] = items(openUIFormat.decode(fixture('report-table.txt')))
    expect(item.component).toBe('table')
    const table = validateTable(item.args)
    expect(table.ok).toBe(true)
    expect(item.args).toMatchObject({
      title: 'Average monthly rent, one-bedroom',
      columns: [
        { label: 'City', align: null, format: null },
        { label: 'Rent (JPY)', align: null, format: 'currency' },
        { label: 'Change', align: null, format: 'percent' },
      ],
    })
  })

  it.each([
    ['report-chart.txt', 'chart', validateChart],
    ['valid-table.txt', 'table', validateTable],
    ['valid-chart.txt', 'chart', validateChart],
    ['valid-diagram.txt', 'diagram', validateDiagram],
    ['valid-sequence.txt', 'sequence', validateSequence],
    ['valid-flashcards.txt', 'flashcards', validateFlashcards],
  ] as const)('decodes %s into a valid %s', (name, component, validate) => {
    const [item] = items(openUIFormat.decode(fixture(name)))
    expect(item.component).toBe(component)
    expect(validate(item.args).ok).toBe(true)
  })

  it('decodes the multi-statement gloves block to a table', () => {
    const [table] = items(openUIFormat.decode(fixture('gloves-multistatement.txt')))
    expect(table.component).toBe('table')
    expect(validateTable(table.args).ok).toBe(true)
  })

  it('still rejects the one-line gloves block with a missing bracket as syntax', () => {
    expect(openUIFormat.decode(fixture('gloves-one-line.txt'))).toMatchObject({
      ok: false,
      code: 'syntax',
    })
  })

  it('decodes two components in order', () => {
    expect(
      items(openUIFormat.decode(fixture('two-components.txt'))).map((i) => i.component)
    ).toEqual(['table', 'chart'])
  })

  it('resolves references between statements', () => {
    const [item] = items(openUIFormat.decode(fixture('with-references.txt')))
    expect(validateTable(item.args).ok).toBe(true)
  })

  it('keeps HTML in a cell as a plain string', () => {
    const [item] = items(openUIFormat.decode(fixture('html-in-cell.txt')))
    expect(item.args).toMatchObject({ rows: [{ cells: ['<img src=x onerror=alert(1)>'] }] })
  })

  it('reports a syntax error', () => {
    expect(openUIFormat.decode(fixture('syntax-error.txt'))).toMatchObject({
      ok: false,
      code: 'syntax',
    })
  })

  it('reports an unknown component', () => {
    expect(openUIFormat.decode(fixture('unknown-component.txt'))).toMatchObject({
      ok: false,
      code: 'unknown_component',
    })
  })

  it('never calls the parser for a block the pre-scan rejects', () => {
    const parse = vi.fn()
    const format = createOpenUIFormat({ parse })
    for (const name of ['depth-25.txt', 'cycle.txt', 'statements-33.txt']) {
      expect(format.decode(fixture(name)).ok).toBe(false)
    }
    expect(parse).not.toHaveBeenCalled()
  })

  it('reports a parser exception as a syntax error', () => {
    const format = createOpenUIFormat({
      parse: () => {
        throw new RangeError('Maximum call stack size exceeded')
      },
    })
    expect(format.decode(fixture('report-table.txt'))).toMatchObject({ ok: false, code: 'syntax' })
  })
})
