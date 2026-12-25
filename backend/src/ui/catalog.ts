import { z } from 'zod'

export const UI_COMPONENT_VERSION = 1
export const MAX_TABLE_ROWS = 200
export const MAX_TABLE_COLUMNS = 12
export const MAX_UI_PROPS_BYTES = 64 * 1024
export const MAX_REPORTED_ERRORS = 5
export const MAX_CHART_POINTS = 500
export const MAX_CHART_SERIES = 6

export type RuledComponent = 'table' | 'chart' | 'diagram' | 'sequence' | 'flashcards'

export interface ValidatorRule {
  id: string
  teach: string | null
}

export interface ValidationIssue {
  rule: string
  path: string
}

export const VALIDATOR_RULES: Record<RuledComponent, readonly ValidatorRule[]> = {
  table: [
    { id: 'table.row_cells', teach: 'each row has one cell per column, in column order' },
    { id: 'table.props_size', teach: null },
  ],
  chart: [
    { id: 'chart.series_length', teach: 'each series has one value per x value' },
    { id: 'chart.stacked_bar_only', teach: 'only bar charts can be stacked' },
    { id: 'chart.has_values', teach: 'at least one value is not null' },
    { id: 'chart.props_size', teach: null },
  ],
  diagram: [
    { id: 'diagram.id_pattern', teach: 'nodes[].id uses only lowercase letters, digits and _' },
    { id: 'diagram.unique_ids', teach: 'node ids are unique' },
    {
      id: 'diagram.state_shapes',
      teach: 'a state diagram uses only state, start and end shapes',
    },
    { id: 'diagram.state_one_start', teach: 'a state diagram has at most one start node' },
    { id: 'diagram.edge_nodes', teach: 'edges[].from and edges[].to name existing node ids' },
    { id: 'diagram.unique_edges', teach: 'no two edges share the same from, to and label' },
    { id: 'diagram.props_size', teach: null },
  ],
  sequence: [
    {
      id: 'sequence.id_pattern',
      teach: 'participants[].id uses only lowercase letters, digits and _',
    },
    { id: 'sequence.unique_ids', teach: 'participant ids are unique' },
    {
      id: 'sequence.message_participants',
      teach: 'messages[].from and messages[].to name existing participant ids',
    },
    { id: 'sequence.props_size', teach: null },
  ],
  flashcards: [{ id: 'flashcards.props_size', teach: null }],
}

export function rulesText(component: RuledComponent): string {
  const taught = VALIDATOR_RULES[component].flatMap((rule) => (rule.teach ? [rule.teach] : []))
  return taught.length > 0 ? ` Rules: ${taught.join('; ')}.` : ''
}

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
          params: { rule: 'table.row_cells' },
          path: ['rows', index],
          message: `row has ${row.cells.length} cells but there are ${value.columns.length} columns`,
        })
      }
    })
    if (propsBytes(value) > MAX_UI_PROPS_BYTES) {
      ctx.addIssue({
        code: 'custom',
        params: { rule: 'table.props_size' },
        message: `props are larger than ${MAX_UI_PROPS_BYTES} bytes`,
      })
    }
  })

export type TableProps = z.infer<typeof tableProps>

export type Validation<T> =
  | { ok: true; props: T }
  | { ok: false; errors: string[]; issues: ValidationIssue[] }

function validate<T>(schema: z.ZodType<T>, value: unknown): Validation<T> {
  const result = schema.safeParse(value)
  if (result.success) return { ok: true, props: result.data }
  const reported = result.error.issues.slice(0, MAX_REPORTED_ERRORS)
  const errors = reported.map((issue) => {
    const path = issue.path.map(String).join('.')
    return path ? `${path}: ${issue.message}` : issue.message
  })
  const issues = reported.map((issue) => ({
    rule: issue.code === 'custom' ? String(issue.params?.rule) : `schema.${issue.code}`,
    path: issue.path.map(String).join('.'),
  }))
  return { ok: false, errors, issues }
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

const WHITESPACE = /\s/

export function oneLine(text: string): string {
  const parts: string[] = []
  let copied = 0
  let index = 0
  while (index < text.length) {
    if (!WHITESPACE.test(text[index])) {
      index++
      continue
    }
    const start = index
    let newline = false
    while (index < text.length && WHITESPACE.test(text[index])) {
      if (text[index] === '\n') newline = true
      index++
    }
    if (newline) {
      parts.push(text.slice(copied, start), ' ')
      copied = index
    }
  }
  parts.push(text.slice(copied))
  return parts.join('')
}

function plainMarkdown(text: string): string {
  return oneLine(text).replace(/[\\`*_[\]<>|~#!&]/g, '\\$&')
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
          params: { rule: 'chart.series_length' },
          path: ['series', index, 'values'],
          message: `series has ${series.values.length} values but x has ${value.x.values.length}`,
        })
      }
    })
    if (value.stacked && value.kind !== 'bar') {
      ctx.addIssue({
        code: 'custom',
        params: { rule: 'chart.stacked_bar_only' },
        path: ['stacked'],
        message: 'only bar charts can be stacked',
      })
    }
    const values = value.series.flatMap((series) => series.values)
    if (values.length > 0 && values.every((v) => v === null)) {
      ctx.addIssue({
        code: 'custom',
        params: { rule: 'chart.has_values' },
        path: ['series'],
        message: 'the chart has no values',
      })
    }
    if (propsBytes(value) > MAX_UI_PROPS_BYTES) {
      ctx.addIssue({
        code: 'custom',
        params: { rule: 'chart.props_size' },
        message: `props are larger than ${MAX_UI_PROPS_BYTES} bytes`,
      })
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

export const MAX_DIAGRAM_NODES = 24
export const MAX_DIAGRAM_EDGES = 40

const NODE_ID = /^[a-z0-9_]+$/
const STATE_SHAPES = new Set(['state', 'start', 'end'])

export const diagramProps = z
  .object({
    kind: z
      .enum(['flowchart', 'state'])
      .describe(
        'flowchart shows steps and decisions; state shows states and the events between them'
      ),
    title: z.string().min(1).max(120).describe("Short title, also the diagram's accessible name"),
    direction: z
      .enum(['down', 'right'])
      .nullable()
      .describe('Layout direction; null lays it out top to bottom, which suits phones'),
    nodes: z
      .array(
        z.object({
          id: z.string().min(1).max(32).describe('Unique id: lowercase letters, digits and _'),
          label: z.string().min(1).max(60).describe('Short text shown in the box'),
          shape: z
            .enum(['step', 'decision', 'start', 'end', 'state'])
            .nullable()
            .describe('state diagrams use state, start and end; null is a plain step or state'),
          tone: z
            .enum(['neutral', 'good', 'warn', 'bad'])
            .nullable()
            .describe('Optional emphasis, for example good for a success outcome'),
        })
      )
      .min(2)
      .max(MAX_DIAGRAM_NODES),
    edges: z
      .array(
        z.object({
          from: z.string().describe('id of the node the arrow leaves'),
          to: z.string().describe('id of the node the arrow points to'),
          label: z
            .string()
            .max(40)
            .nullable()
            .describe('Condition or event on the arrow, for example "yes" or "send"'),
        })
      )
      .min(1)
      .max(MAX_DIAGRAM_EDGES),
    caption: z
      .string()
      .max(300)
      .nullable()
      .describe('One sentence describing the diagram, also read by screen readers'),
  })
  .superRefine((value, ctx) => {
    const ids = new Set<string>()
    let starts = 0
    value.nodes.forEach((node, index) => {
      if (!NODE_ID.test(node.id)) {
        ctx.addIssue({
          code: 'custom',
          params: { rule: 'diagram.id_pattern' },
          path: ['nodes', index, 'id'],
          message: 'use only lowercase letters, digits and _',
        })
      } else if (ids.has(node.id)) {
        ctx.addIssue({
          code: 'custom',
          params: { rule: 'diagram.unique_ids' },
          path: ['nodes', index, 'id'],
          message: `duplicate id "${node.id}"`,
        })
      }
      ids.add(node.id)
      if (value.kind === 'state' && node.shape !== null && !STATE_SHAPES.has(node.shape)) {
        ctx.addIssue({
          code: 'custom',
          params: { rule: 'diagram.state_shapes' },
          path: ['nodes', index, 'shape'],
          message: 'a state diagram uses state, start and end shapes only',
        })
      }
      if (value.kind === 'state' && node.shape === 'start' && ++starts > 1) {
        ctx.addIssue({
          code: 'custom',
          params: { rule: 'diagram.state_one_start' },
          path: ['nodes', index, 'shape'],
          message: 'only one start node',
        })
      }
    })
    const seen = new Set<string>()
    value.edges.forEach((edge, index) => {
      for (const end of ['from', 'to'] as const) {
        if (!ids.has(edge[end])) {
          ctx.addIssue({
            code: 'custom',
            params: { rule: 'diagram.edge_nodes' },
            path: ['edges', index, end],
            message: `unknown node "${edge[end]}"`,
          })
        }
      }
      const key = JSON.stringify([edge.from, edge.to, edge.label])
      if (seen.has(key)) {
        ctx.addIssue({
          code: 'custom',
          params: { rule: 'diagram.unique_edges' },
          path: ['edges', index],
          message: 'duplicate edge',
        })
      }
      seen.add(key)
    })
    if (propsBytes(value) > MAX_UI_PROPS_BYTES) {
      ctx.addIssue({
        code: 'custom',
        params: { rule: 'diagram.props_size' },
        message: `props are larger than ${MAX_UI_PROPS_BYTES} bytes`,
      })
    }
  })

export type DiagramProps = z.infer<typeof diagramProps>

export function validateDiagram(value: unknown): Validation<DiagramProps> {
  return validate(diagramProps, value)
}

interface OutlineNode {
  id: string
  label: string
}

interface OutlineEdge {
  from: string
  to: string
  label: string | null
}

export function diagramOutline(props: { nodes: OutlineNode[]; edges: OutlineEdge[] }): string {
  const labels = new Map(props.nodes.map((node) => [node.id, node.label]))
  return props.nodes
    .flatMap((node, index) => [
      `${index + 1}. ${plainMarkdown(node.label)}`,
      ...props.edges
        .filter((edge) => edge.from === node.id)
        .map((edge) => {
          const target = plainMarkdown(labels.get(edge.to) ?? edge.to)
          return edge.label ? `   - ${plainMarkdown(edge.label)} → ${target}` : `   - → ${target}`
        }),
    ])
    .join('\n')
}

export function diagramFallbackText(props: DiagramProps): string {
  const caption = props.caption ? ['', plainMarkdown(props.caption)] : []
  return [`**${plainMarkdown(props.title)}**`, '', diagramOutline(props), ...caption].join('\n')
}

function mermaidText(text: string): string {
  return oneLine(text).replace(/"/g, '#quot;')
}

function mermaidId(id: string): string {
  return `n_${id}`
}

function flowchartMermaid(props: DiagramProps): string {
  const nodes = props.nodes.map((node) => {
    const label = `"${mermaidText(node.label)}"`
    const id = mermaidId(node.id)
    if (node.shape === 'decision') return `  ${id}{${label}}`
    if (node.shape === 'start' || node.shape === 'end') return `  ${id}([${label}])`
    return `  ${id}[${label}]`
  })
  const edges = props.edges.map((edge) => {
    const arrow = edge.label ? `-->|"${mermaidText(edge.label)}"|` : '-->'
    return `  ${mermaidId(edge.from)} ${arrow} ${mermaidId(edge.to)}`
  })
  return [`flowchart ${props.direction === 'right' ? 'LR' : 'TD'}`, ...nodes, ...edges].join('\n')
}

function stateMermaid(props: DiagramProps): string {
  const pseudo = new Set(
    props.nodes.filter((n) => n.shape === 'start' || n.shape === 'end').map((n) => n.id)
  )
  const ref = (id: string) => (pseudo.has(id) ? '[*]' : mermaidId(id))
  const states = props.nodes
    .filter((node) => !pseudo.has(node.id))
    .map((node) => `  state "${mermaidText(node.label)}" as ${mermaidId(node.id)}`)
  const edges = props.edges.map((edge) => {
    const label = edge.label ? ` : ${mermaidText(edge.label)}` : ''
    return `  ${ref(edge.from)} --> ${ref(edge.to)}${label}`
  })
  const direction = props.direction === 'right' ? ['  direction LR'] : []
  return ['stateDiagram-v2', ...direction, ...states, ...edges].join('\n')
}

export function diagramMermaid(props: DiagramProps): string {
  return props.kind === 'state' ? stateMermaid(props) : flowchartMermaid(props)
}

export const MAX_SEQUENCE_PARTICIPANTS = 6
export const MAX_SEQUENCE_MESSAGES = 30

export const sequenceProps = z
  .object({
    title: z.string().min(1).max(120).describe("Short title, also the diagram's accessible name"),
    participants: z
      .array(
        z.object({
          id: z.string().min(1).max(32).describe('Unique id: lowercase letters, digits and _'),
          label: z.string().min(1).max(30).describe('Short name shown at the top of the lane'),
        })
      )
      .min(2)
      .max(MAX_SEQUENCE_PARTICIPANTS),
    messages: z
      .array(
        z.object({
          from: z.string().describe('id of the participant that sends the message'),
          to: z.string().describe('id of the participant that receives it; may equal from'),
          label: z.string().min(1).max(60).describe('What is sent, for example "POST /messages"'),
          style: z
            .enum(['call', 'reply', 'note'])
            .nullable()
            .describe('call is a solid arrow, reply a dashed one, note a remark over from..to'),
        })
      )
      .min(1)
      .max(MAX_SEQUENCE_MESSAGES),
    caption: z
      .string()
      .max(300)
      .nullable()
      .describe('One sentence describing the diagram, also read by screen readers'),
  })
  .superRefine((value, ctx) => {
    const ids = new Set<string>()
    value.participants.forEach((participant, index) => {
      if (!NODE_ID.test(participant.id)) {
        ctx.addIssue({
          code: 'custom',
          params: { rule: 'sequence.id_pattern' },
          path: ['participants', index, 'id'],
          message: 'use only lowercase letters, digits and _',
        })
      } else if (ids.has(participant.id)) {
        ctx.addIssue({
          code: 'custom',
          params: { rule: 'sequence.unique_ids' },
          path: ['participants', index, 'id'],
          message: `duplicate id "${participant.id}"`,
        })
      }
      ids.add(participant.id)
    })
    value.messages.forEach((message, index) => {
      for (const end of ['from', 'to'] as const) {
        if (!ids.has(message[end])) {
          ctx.addIssue({
            code: 'custom',
            params: { rule: 'sequence.message_participants' },
            path: ['messages', index, end],
            message: `unknown participant "${message[end]}"`,
          })
        }
      }
    })
    if (propsBytes(value) > MAX_UI_PROPS_BYTES) {
      ctx.addIssue({
        code: 'custom',
        params: { rule: 'sequence.props_size' },
        message: `props are larger than ${MAX_UI_PROPS_BYTES} bytes`,
      })
    }
  })

export type SequenceProps = z.infer<typeof sequenceProps>

export function validateSequence(value: unknown): Validation<SequenceProps> {
  return validate(sequenceProps, value)
}

type MessageStyle = 'call' | 'reply' | 'note'

interface OutlineMessage {
  from: string
  to: string
  label: string
  style: MessageStyle | null
}

export function sequenceOutline(props: {
  participants: OutlineNode[]
  messages: OutlineMessage[]
}): string {
  const names = new Map(props.participants.map((p) => [p.id, plainMarkdown(p.label)]))
  return props.messages
    .map((message, index) => {
      const from = names.get(message.from) ?? plainMarkdown(message.from)
      const to = names.get(message.to) ?? plainMarkdown(message.to)
      const label = plainMarkdown(message.label)
      if (message.style === 'note') {
        const over = message.from === message.to ? from : `${from}, ${to}`
        return `${index + 1}. Note on ${over}: ${label}`
      }
      const reply = message.style === 'reply' ? ' (reply)' : ''
      return `${index + 1}. ${from} → ${to}${reply}: ${label}`
    })
    .join('\n')
}

export function sequenceFallbackText(props: SequenceProps): string {
  const caption = props.caption ? ['', plainMarkdown(props.caption)] : []
  return [`**${plainMarkdown(props.title)}**`, '', sequenceOutline(props), ...caption].join('\n')
}

function sequenceMermaidText(text: string): string {
  return oneLine(text).replace(/;/g, '#59;')
}

export function sequenceMermaid(props: SequenceProps): string {
  const id = (participant: string) => `p_${participant}`
  const participants = props.participants.map(
    (p) => `  participant ${id(p.id)} as ${sequenceMermaidText(p.label)}`
  )
  const messages = props.messages.map((message) => {
    const label = sequenceMermaidText(message.label)
    if (message.style === 'note') {
      const over =
        message.from === message.to ? id(message.from) : `${id(message.from)},${id(message.to)}`
      return `  Note over ${over}: ${label}`
    }
    const arrow = message.style === 'reply' ? '-->>' : '->>'
    return `  ${id(message.from)}${arrow}${id(message.to)}: ${label}`
  })
  return ['sequenceDiagram', ...participants, ...messages].join('\n')
}

export const MAX_FLASHCARDS = 30

export const flashcardsProps = z
  .object({
    title: z.string().min(1).max(120).describe('Short title of the deck'),
    cards: z
      .array(
        z.object({
          front: z
            .string()
            .min(1)
            .max(200)
            .describe('The prompt, for example the saved sentence with the mistake blanked as ___'),
          back: z.string().min(1).max(200).describe('The answer, for example the correct form'),
          note: z
            .string()
            .max(200)
            .nullable()
            .describe('Shown with the answer, for example what the user wrote and when'),
          tag: z.string().max(40).nullable().describe('Short category, for example "article"'),
        })
      )
      .min(1)
      .max(MAX_FLASHCARDS),
  })
  .superRefine((value, ctx) => {
    if (propsBytes(value) > MAX_UI_PROPS_BYTES) {
      ctx.addIssue({
        code: 'custom',
        params: { rule: 'flashcards.props_size' },
        message: `props are larger than ${MAX_UI_PROPS_BYTES} bytes`,
      })
    }
  })

export type FlashcardsProps = z.infer<typeof flashcardsProps>

export function validateFlashcards(value: unknown): Validation<FlashcardsProps> {
  return validate(flashcardsProps, value)
}

interface OutlineCard {
  front: string
  back: string
  note: string | null
}

function flashcardsOutline(cards: OutlineCard[]): string {
  return cards
    .map((card, index) => {
      const note = card.note ? ` (${plainMarkdown(card.note)})` : ''
      return `${index + 1}. ${plainMarkdown(card.front)} → **${plainMarkdown(card.back)}**${note}`
    })
    .join('\n')
}

export function flashcardsFallbackText(props: FlashcardsProps): string {
  return [`**${plainMarkdown(props.title)}**`, '', flashcardsOutline(props.cards)].join('\n')
}

export type CorgiBlockName = 'Diagram' | 'Sequence' | 'Flashcards'

const FAILURE_NOTICE: Record<CorgiBlockName, string> = {
  Diagram: "This diagram couldn't be shown.",
  Sequence: "This sequence diagram couldn't be shown.",
  Flashcards: "These flashcards couldn't be shown.",
}

export function corgiFailureNotice(name: CorgiBlockName): string {
  return FAILURE_NOTICE[name]
}

type Readable = Record<string, unknown>

function isReadable(value: unknown): value is Readable {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function readableText(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() !== '' ? value : undefined
}

function readableList(value: unknown): Readable[] {
  return Array.isArray(value) ? value.filter(isReadable) : []
}

function readableEnds(entry: Readable): { from: string; to: string } | undefined {
  return typeof entry.from === 'string' && typeof entry.to === 'string'
    ? { from: entry.from, to: entry.to }
    : undefined
}

function readableNodes(value: unknown): OutlineNode[] {
  return readableList(value).flatMap((entry) => {
    const label = readableText(entry.label)
    return label ? [{ id: typeof entry.id === 'string' ? entry.id : '', label }] : []
  })
}

const MESSAGE_STYLES: readonly string[] = ['call', 'reply', 'note']

function readableStyle(value: unknown): MessageStyle | null {
  return typeof value === 'string' && MESSAGE_STYLES.includes(value)
    ? (value as MessageStyle)
    : null
}

function readableBody(name: CorgiBlockName, props: Readable): string {
  if (name === 'Diagram') {
    const edges = readableList(props.edges).flatMap((entry) => {
      const ends = readableEnds(entry)
      return ends ? [{ ...ends, label: readableText(entry.label) ?? null }] : []
    })
    return diagramOutline({ nodes: readableNodes(props.nodes), edges })
  }
  if (name === 'Sequence') {
    const messages = readableList(props.messages).flatMap((entry) => {
      const ends = readableEnds(entry)
      const label = readableText(entry.label)
      return ends && label ? [{ ...ends, label, style: readableStyle(entry.style) }] : []
    })
    return sequenceOutline({ participants: readableNodes(props.participants), messages })
  }
  return flashcardsOutline(
    readableList(props.cards).flatMap((entry) => {
      const front = readableText(entry.front)
      const back = readableText(entry.back)
      return front && back ? [{ front, back, note: readableText(entry.note) ?? null }] : []
    })
  )
}

export function corgiOutline(name: CorgiBlockName, value: unknown): string {
  if (!isReadable(value)) return ''
  const title = readableText(value.title)
  const body = readableBody(name, value)
  const caption = name === 'Flashcards' ? undefined : readableText(value.caption)
  const lines = [
    ...(title ? [`**${plainMarkdown(title)}**`] : []),
    ...(body ? [body] : []),
    ...(caption ? [plainMarkdown(caption)] : []),
  ]
  return lines.join('\n\n')
}
