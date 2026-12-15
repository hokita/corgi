import { z } from 'zod'

export const UI_COMPONENT_VERSION = 1
export const MAX_TABLE_ROWS = 200
export const MAX_TABLE_COLUMNS = 12
export const MAX_UI_PROPS_BYTES = 64 * 1024
export const MAX_REPORTED_ERRORS = 5

const columnFormat = z.enum(['text', 'number', 'percent', 'currency'])

export type ColumnFormat = z.infer<typeof columnFormat>

const cell = z.union([z.string().max(500), z.number(), z.null()])

export type Cell = z.infer<typeof cell>

export const tableProps = z
  .object({
    title: z.string().max(120).nullable().describe('Short title shown above the table'),
    columns: z
      .array(
        z.object({
          label: z.string().max(80).describe('Column header'),
          align: z
            .enum(['left', 'right'])
            .nullable()
            .describe('null aligns numbers right and text left'),
          format: columnFormat
            .nullable()
            .describe(
              'number and currency add thousands separators; percent appends %, so pass 12.5 for 12.5%'
            ),
        })
      )
      .min(1)
      .max(MAX_TABLE_COLUMNS),
    rows: z
      .array(
        z.object({
          cells: z
            .array(cell)
            .describe('One cell per column, in column order; null for an empty cell'),
        })
      )
      .min(1)
      .max(MAX_TABLE_ROWS),
    caption: z
      .string()
      .max(300)
      .nullable()
      .describe('One sentence describing the table, also read by screen readers'),
  })
  .superRefine((value, ctx) => {
    value.rows.forEach((row, index) => {
      if (row.cells.length !== value.columns.length) {
        ctx.addIssue({
          code: 'custom',
          path: ['rows', index],
          message: `row has ${row.cells.length} cells but there are ${value.columns.length} columns`,
        })
      }
    })
    if (new TextEncoder().encode(JSON.stringify(value)).length > MAX_UI_PROPS_BYTES) {
      ctx.addIssue({ code: 'custom', message: `props are larger than ${MAX_UI_PROPS_BYTES} bytes` })
    }
  })

export type TableProps = z.infer<typeof tableProps>

export type Validation<T> = { ok: true; props: T } | { ok: false; errors: string[] }

export function validateTable(value: unknown): Validation<TableProps> {
  const result = tableProps.safeParse(value)
  if (result.success) return { ok: true, props: result.data }
  const errors = result.error.issues.slice(0, MAX_REPORTED_ERRORS).map((issue) => {
    const path = issue.path.map(String).join('.')
    return path ? `${path}: ${issue.message}` : issue.message
  })
  return { ok: false, errors }
}

const grouped = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 })

export function formatCell(value: Cell, format: ColumnFormat | null): string {
  if (value === null) return ''
  if (typeof value === 'string') return value
  if (format === 'number' || format === 'currency') return grouped.format(value)
  if (format === 'percent') return `${grouped.format(value)}%`
  return String(value)
}

export function columnAlign(props: TableProps, index: number): 'left' | 'right' {
  const column = props.columns[index]
  if (column.align) return column.align
  if (column.format === 'number' || column.format === 'percent' || column.format === 'currency') {
    return 'right'
  }
  const values = props.rows.map((row) => row.cells[index]).filter((value) => value !== null)
  return values.length > 0 && values.every((value) => typeof value === 'number') ? 'right' : 'left'
}

function plainMarkdown(text: string): string {
  return text.replace(/\s*\n\s*/g, ' ').replace(/[\\`*_[\]<>|~#!]/g, '\\$&')
}

export function tableFallbackText(props: TableProps): string {
  const row = (cells: string[]) => `| ${cells.join(' | ')} |`
  const lines = [
    row(props.columns.map((column) => plainMarkdown(column.label))),
    row(props.columns.map((_, i) => (columnAlign(props, i) === 'right' ? '---:' : ':---'))),
    ...props.rows.map(({ cells }) =>
      row(cells.map((value, i) => plainMarkdown(formatCell(value, props.columns[i].format))))
    ),
  ]
  const title = props.title ? [`**${plainMarkdown(props.title)}**`, ''] : []
  const caption = props.caption ? ['', plainMarkdown(props.caption)] : []
  return [...title, ...lines, ...caption].join('\n')
}
