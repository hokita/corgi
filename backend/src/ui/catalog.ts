import { z } from 'zod'

export const UI_COMPONENT_VERSION = 1
export const MAX_TABLE_ROWS = 200
export const MAX_TABLE_COLUMNS = 12
export const MAX_UI_PROPS_BYTES = 64 * 1024
export const MAX_REPORTED_ERRORS = 5
export const MAX_CHART_POINTS = 500
export const MAX_CHART_SERIES = 6

function propsBytes(value: unknown): number {
  return new TextEncoder().encode(JSON.stringify(value)).length
}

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
    if (propsBytes(value) > MAX_UI_PROPS_BYTES) {
      ctx.addIssue({ code: 'custom', message: `props are larger than ${MAX_UI_PROPS_BYTES} bytes` })
    }
  })

export type TableProps = z.infer<typeof tableProps>

export type Validation<T> = { ok: true; props: T } | { ok: false; errors: string[] }

function validate<T>(schema: z.ZodType<T>, value: unknown): Validation<T> {
  const result = schema.safeParse(value)
  if (result.success) return { ok: true, props: result.data }
  const errors = result.error.issues.slice(0, MAX_REPORTED_ERRORS).map((issue) => {
    const path = issue.path.map(String).join('.')
    return path ? `${path}: ${issue.message}` : issue.message
  })
  return { ok: false, errors }
}

export function validateTable(value: unknown): Validation<TableProps> {
  return validate(tableProps, value)
}

function numberFormat(useGrouping: boolean, small: boolean): Intl.NumberFormat {
  return new Intl.NumberFormat(
    'en-US',
    small ? { useGrouping, maximumSignificantDigits: 4 } : { useGrouping, maximumFractionDigits: 2 }
  )
}

const NUMBER_FORMATS = {
  grouped: { small: numberFormat(true, true), large: numberFormat(true, false) },
  plain: { small: numberFormat(false, true), large: numberFormat(false, false) },
}

const SCIENTIFIC_BELOW = 1e-6
const SCIENTIFIC = new Intl.NumberFormat('en-US', {
  notation: 'scientific',
  maximumSignificantDigits: 4,
})

function formatNumber(value: number, useGrouping: boolean): string {
  if (value !== 0 && Math.abs(value) < SCIENTIFIC_BELOW) return SCIENTIFIC.format(value)
  const formats = useGrouping ? NUMBER_FORMATS.grouped : NUMBER_FORMATS.plain
  const small = value !== 0 && Math.abs(value) < 1
  return (small ? formats.small : formats.large).format(value)
}

export function formatCell(value: Cell, format: ColumnFormat | null): string {
  if (value === null) return ''
  if (typeof value === 'string') return value
  if (format === 'number' || format === 'currency') return formatNumber(value, true)
  if (format === 'percent') return `${formatNumber(value, true)}%`
  if (Number.isInteger(value)) return String(value)
  return formatNumber(value, false)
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

export const chartProps = z
  .object({
    kind: z.enum(['bar', 'line']).describe('bar compares items; line shows change over x'),
    title: z.string().min(1).max(120).describe("Short title, also the chart's accessible name"),
    x: z.object({
      label: z.string().max(80).describe('What the x values are, for example "Year"'),
      type: z.enum(['category', 'time']),
      values: z
        .array(z.union([z.string().max(80), z.number()]))
        .min(2)
        .max(MAX_CHART_POINTS)
        .describe('x values in display order'),
    }),
    series: z
      .array(
        z.object({
          label: z.string().max(80),
          values: z
            .array(z.number().nullable())
            .describe('One value per x value, in the same order; null for a missing value'),
        })
      )
      .min(1)
      .max(MAX_CHART_SERIES),
    yLabel: z.string().max(80).nullable().describe('What the values measure'),
    unit: z.string().max(12).nullable().describe('Unit of the values, for example "JPY" or "%"'),
    stacked: z.boolean().nullable().describe('Stack the series; bar charts only'),
  })
  .superRefine((value, ctx) => {
    value.series.forEach((series, index) => {
      if (series.values.length !== value.x.values.length) {
        ctx.addIssue({
          code: 'custom',
          path: ['series', index, 'values'],
          message: `series has ${series.values.length} values but x has ${value.x.values.length}`,
        })
      }
    })
    if (value.stacked && value.kind !== 'bar') {
      ctx.addIssue({ code: 'custom', path: ['stacked'], message: 'only bar charts can be stacked' })
    }
    const values = value.series.flatMap((series) => series.values)
    if (values.length > 0 && values.every((v) => v === null)) {
      ctx.addIssue({ code: 'custom', path: ['series'], message: 'the chart has no values' })
    }
    if (propsBytes(value) > MAX_UI_PROPS_BYTES) {
      ctx.addIssue({ code: 'custom', message: `props are larger than ${MAX_UI_PROPS_BYTES} bytes` })
    }
  })

export type ChartProps = z.infer<typeof chartProps>

export function validateChart(value: unknown): Validation<ChartProps> {
  return validate(chartProps, value)
}

export function chartAsTable(props: ChartProps): TableProps {
  const unit = props.unit ? ` (${props.unit})` : ''
  return {
    title: props.title,
    columns: [
      { label: props.x.label, align: null, format: null },
      ...props.series.map((series) => {
        const column: TableProps['columns'][number] = {
          label: `${series.label}${unit}`,
          align: 'right',
          format: 'number',
        }
        return column
      }),
    ],
    rows: props.x.values.map((x, i) => ({
      cells: [x, ...props.series.map((series) => series.values[i] ?? null)],
    })),
    caption: props.yLabel,
  }
}

export function chartFallbackText(props: ChartProps): string {
  return tableFallbackText(chartAsTable(props))
}
