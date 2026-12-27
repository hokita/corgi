import { describe, it, expect } from 'vitest'
import { toolActivity } from '../tools/registry'
import { z } from 'zod'
import { RenderSession, componentGuides, renderToolSpecs } from './renderTools'
import { MAX_UI_PARTS, MAX_UI_STORAGE_BYTES } from './limits'
import { portableSchema } from '../ui/portableSchema'
import { firestoreSize } from './storageSize'
import { tableFallbackText, tableProps } from '../ui/shared/catalog'
import type { TableProps } from '../ui/shared/catalog'

const table: TableProps = {
  title: 'Rent',
  columns: [
    { label: 'City', align: null, format: null },
    { label: 'Yen', align: null, format: 'currency' },
  ],
  rows: [{ cells: ['Tokyo', 152000] }],
  caption: null,
}

const invalid = { ...table, rows: [{ cells: ['Tokyo'] }] }

function call(args: unknown, callId = 'c1') {
  return { callId, name: 'render_table', args }
}

describe('renderToolSpecs', () => {
  it('declares render_table with the portable table schema only when tables are enabled', () => {
    const [spec] = renderToolSpecs(['table'])
    expect(spec.name).toBe('render_table')
    expect(spec.inputSchema).toEqual(portableSchema(z.toJSONSchema(tableProps)))
    expect(renderToolSpecs([])).toEqual([])
  })
})

describe('RenderSession', () => {
  it('turns a valid call into a ui item with normalised props and server-built fallback text', () => {
    const session = new RenderSession(['table'])
    const outcome = session.handle(call({ ...table, extra: true }))
    expect(outcome).toEqual({
      result: { ok: true },
      item: {
        type: 'ui',
        component: 'table',
        version: 1,
        props: table,
        fallbackText: tableFallbackText(table),
      },
    })
  })

  it('returns the errors and allows one retry after an invalid call', () => {
    const session = new RenderSession(['table'])
    const outcome = session.handle(call(invalid))
    expect(outcome.item).toBeUndefined()
    expect(outcome.result).toEqual({
      ok: false,
      errors: ['rows.0: row has 1 cells but there are 2 columns'],
      next: 'Fix these errors and call render_table once more.',
    })
    expect(session.tools.map((t) => t.name)).toEqual(['render_table'])
  })

  it('after a second invalid call tells the model to write a markdown table and withdraws the tool', () => {
    const session = new RenderSession(['table'])
    session.handle(call(invalid, 'c1'))
    const outcome = session.handle(call(invalid, 'c2'))
    expect(outcome.item).toBeUndefined()
    expect(outcome.result).toMatchObject({
      ok: false,
      next: 'Do not call render_table again. Write the table as a markdown table in your reply instead.',
    })
    expect(session.tools).toEqual([])
    expect(session.handles('render_table')).toBe(true)
    expect(session.handle(call(table, 'c3')).item).toBeUndefined()
  })

  it(`shows calls beyond ${MAX_UI_PARTS} ui parts as fallback text instead of a ui part`, () => {
    const session = new RenderSession(['table'])
    for (let i = 0; i < MAX_UI_PARTS; i++) {
      expect(session.handle(call(table, `c${i}`)).item).toBeDefined()
    }
    const outcome = session.handle(call(table, 'over'))
    expect(outcome).toEqual({
      result: {
        ok: true,
        next: `This message already shows ${MAX_UI_PARTS} tables, charts or diagrams, so this one was shown as text.`,
      },
      fallbackText: tableFallbackText(table),
      overflow: true,
    })
  })

  it('does not handle render tools that are not enabled', () => {
    const session = new RenderSession([])
    expect(session.handles('render_table')).toBe(false)
    expect(session.handles('get_english_mistakes')).toBe(false)
    expect(session.tools).toEqual([])
  })
})

describe('RenderSession storage budget', () => {
  const bigTable: TableProps = {
    title: null,
    columns: [{ label: 'Note', align: null, format: null }],
    rows: Array.from({ length: 120 }, () => ({ cells: ['*'.repeat(500)] })),
    caption: null,
  }
  const inContent = (props: TableProps) =>
    Buffer.byteLength(`\n\n${tableFallbackText(props)}\n\n`, 'utf8')
  const storedCost = (props: TableProps) =>
    inContent(props) +
    firestoreSize({
      type: 'ui',
      component: 'table',
      version: 1,
      props,
      fallbackText: tableFallbackText(props),
    })

  it('rejects a table that would push the message past its storage budget, without a fallback', () => {
    const session = new RenderSession(['table'])
    const outcomes = Array.from({ length: 4 }, (_, i) => session.handle(call(bigTable, `b${i}`)))
    const accepted = outcomes.filter((o) => o.item)
    expect(accepted.length).toBeGreaterThan(0)
    expect(accepted.length).toBeLessThan(4)
    expect(accepted.length * storedCost(bigTable)).toBeLessThanOrEqual(MAX_UI_STORAGE_BYTES)
    const rejected = outcomes[accepted.length]
    expect(rejected.item).toBeUndefined()
    expect(rejected.fallbackText).toBeUndefined()
    expect(rejected.result).toEqual({
      ok: false,
      errors: [expect.stringMatching(/^The table is too large to show/)],
      next: 'Do not call render_table for this data again. Summarise it in a few sentences or a short markdown table instead.',
    })
  })

  it('does not count a too-large table as an invalid call', () => {
    const session = new RenderSession(['table'])
    for (let i = 0; i < 4; i++) session.handle(call(bigTable, `b${i}`))
    expect(session.tools.map((t) => t.name)).toEqual(['render_table'])
  })

  it('also budgets tables shown as markdown beyond the part limit', () => {
    const session = new RenderSession(['table'], 0)
    const outcomes = Array.from({ length: 4 }, (_, i) => session.handle(call(bigTable, `b${i}`)))
    const shown = outcomes.filter((o) => o.fallbackText)
    expect(shown.length).toBeLessThan(4)
    const markdownCost = inContent(bigTable) + firestoreSize(tableFallbackText(bigTable))
    expect(shown.length * markdownCost).toBeLessThanOrEqual(MAX_UI_STORAGE_BYTES)
  })
})

describe('render tools and activity rows', () => {
  it('never show an activity row for any render tool', () => {
    const names = renderToolSpecs(['table', 'chart', 'diagram', 'sequence', 'flashcards']).map(
      (spec) => spec.name
    )
    expect(names.length).toBeGreaterThan(0)
    expect(names.filter((name) => toolActivity(name) !== undefined)).toEqual([])
  })
})

describe('render tool descriptions', () => {
  const description = (name: string) =>
    renderToolSpecs(['table', 'chart', 'diagram', 'sequence', 'flashcards']).find(
      (spec) => spec.name === name
    )!.description

  it('render_table description mentions that cells cannot hold links', () => {
    expect(description('render_table')).toContain(
      'Cells cannot hold links: when links matter, list them after the table as markdown links.'
    )
  })

  it.each([
    ['render_table', ['caption', 'format']],
    ['render_chart', ['yLabel', 'unit']],
    ['render_diagram', ['edge labels', 'caption']],
    ['render_sequence', ['caption']],
    ['render_flashcards', ['note', 'tag']],
  ])('%s description says its optional fields improve the card', (name, fields) => {
    const text = description(name)
    for (const field of fields) expect(text).toContain(field)
    expect(text).toMatch(/improves? the card\.$/)
  })

  it('keeps the tool-only notes out of the guidance the text modes use', () => {
    for (const guide of componentGuides(['table', 'chart', 'diagram', 'sequence', 'flashcards'])) {
      expect(guide.guidance).not.toContain('Cells cannot hold links')
      expect(guide.guidance).not.toContain('the card.')
    }
  })
})
