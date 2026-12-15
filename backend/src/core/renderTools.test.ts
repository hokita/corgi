import { describe, it, expect } from 'vitest'
import { z } from 'zod'
import { RenderSession, renderToolSpecs } from './renderTools'
import { MAX_UI_PARTS } from './limits'
import { portableSchema } from '../ui/portableSchema'
import { tableFallbackText, tableProps } from '../ui/catalog'
import type { TableProps } from '../ui/catalog'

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
        next: `This message already shows ${MAX_UI_PARTS} tables or charts, so this one was shown as a markdown table.`,
      },
      fallbackText: tableFallbackText(table),
    })
  })

  it('does not handle render tools that are not enabled', () => {
    const session = new RenderSession([])
    expect(session.handles('render_table')).toBe(false)
    expect(session.handles('get_english_mistakes')).toBe(false)
    expect(session.tools).toEqual([])
  })
})
