import { CORGI_A2UI_CATALOG_ID } from '../ui/formats/a2ui'
import type { TableProps } from '../ui/shared/catalog'

export const OPENUI_LIBRARY_MARK = 'root = Card('
export const A2UI_AGENT_MARK = '# A2UI Express DSL Output Contract'
const OPENUI_FENCE = '```openui-lang'
const A2UI_FENCE = '```a2ui'

export const STUB_TABLE: TableProps = {
  title: 'Average monthly rent, one-bedroom',
  columns: [
    { label: 'City', align: null, format: null },
    { label: 'Rent (JPY)', align: null, format: 'currency' },
    { label: 'Change', align: null, format: 'percent' },
  ],
  rows: [
    { cells: ['Tokyo', 152000, 4.5] },
    { cells: ['Yokohama', 118000, 3.1] },
    { cells: ['Osaka', 98000, 2.8] },
    { cells: ['Nagoya', 86000, 1.9] },
    { cells: ['Fukuoka', 79000, 3.6] },
    { cells: ['Sapporo', 68000, null] },
  ],
  caption: 'Year-on-year change; Sapporo has no data for last year.',
}

const HTML_TABLE: TableProps = {
  title: 'Payload',
  columns: [
    { label: 'Text', align: null, format: null },
    { label: 'N', align: null, format: 'number' },
  ],
  rows: [{ cells: ['<img src=x onerror=alert(1)>', 1] }],
  caption: null,
}

export interface TextModeTables {
  open: string
  close: string
  table: string
  broken: string
  html: string
  unclosed?: string
}

const OPENUI_TABLES: TextModeTables = {
  open: OPENUI_FENCE,
  close: '```',
  table:
    'root = Stack([Table("Average monthly rent, one-bedroom", [{label: "City"}, {label: "Rent (JPY)", format: "currency"}, {label: "Change", format: "percent"}], ' +
    '[{cells: ["Tokyo", 152000, 4.5]}, {cells: ["Yokohama", 118000, 3.1]}, {cells: ["Osaka", 98000, 2.8]}, {cells: ["Nagoya", 86000, 1.9]}, {cells: ["Fukuoka", 79000, 3.6]}, {cells: ["Sapporo", 68000, null]}], ' +
    '"Year-on-year change; Sapporo has no data for last year.")])',
  broken: 'root = Stack([Table("Average monthly rent", [{label: "City"}], [{cells: ["Tokyo"]}]',
  html: 'root = Stack([Table("Payload", [{label: "Text"}, {label: "N", format: "number"}], [{cells: ["<img src=x onerror=alert(1)>", 1]}])])',
}

function a2uiSurface(table: TableProps): string {
  return JSON.stringify([
    { version: '1.0', createSurface: { surfaceId: 'answer', catalogId: CORGI_A2UI_CATALOG_ID } },
    {
      version: '1.0',
      updateComponents: {
        surfaceId: 'answer',
        components: [
          { id: 'root', component: 'Column', children: ['rent'] },
          { id: 'rent', component: 'Table', ...table },
        ],
      },
    },
  ])
}

const A2UI_TABLES: TextModeTables = {
  open: A2UI_FENCE,
  close: '```',
  table: a2uiSurface(STUB_TABLE),
  broken: a2uiSurface(STUB_TABLE).slice(0, -3),
  html: a2uiSurface(HTML_TABLE),
}

function libraryColumn(label: string, data: unknown[], type: 'string' | 'number'): string {
  return `Col(${JSON.stringify(label)}, ${JSON.stringify(data)}, "${type}")`
}

const OPENUI_LIBRARY_TABLES: TextModeTables = {
  open: OPENUI_FENCE,
  close: '```',
  table: [
    'root = Card([header, rents])',
    `header = CardHeader(${JSON.stringify(STUB_TABLE.title)}, ${JSON.stringify(STUB_TABLE.caption)})`,
    `rents = Table([${[
      libraryColumn(
        'City',
        ['Tokyo', 'Yokohama', 'Osaka', 'Nagoya', 'Fukuoka', 'Sapporo'],
        'string'
      ),
      libraryColumn('Rent (JPY)', [152000, 118000, 98000, 86000, 79000, 68000], 'number'),
      libraryColumn('Change (%)', [4.5, 3.1, 2.8, 1.9, 3.6, null], 'number'),
    ].join(', ')}])`,
  ].join('\n'),
  broken: 'root = Card([Table([Col("City", ["Tokyo"]',
  html: `root = Card([Table([${libraryColumn('Text', ['<img src=x onerror=alert(1)>'], 'string')}, ${libraryColumn('N', [1], 'number')}])])`,
}

function agentColumn({ label, format }: TableProps['columns'][number]): string {
  return format
    ? `{label: ${JSON.stringify(label)}, format: "${format}"}`
    : `{label: ${JSON.stringify(label)}}`
}

function agentTableCall(table: TableProps): string {
  const args = [
    `title=${JSON.stringify(table.title)}`,
    `columns=[${table.columns.map(agentColumn).join(', ')}]`,
    `rows=[${table.rows.map((row) => `{cells: ${JSON.stringify(row.cells)}}`).join(', ')}]`,
    ...(table.caption ? [`caption=${JSON.stringify(table.caption)}`] : []),
  ]
  return `Table(${args.join(', ')})`
}

function agentTable(table: TableProps): string {
  return `surface("answer")\nroot = ${agentTableCall(table)}`
}

const AGENT_ANSWER = [
  'surface("answer")',
  'root = Column([intro, rents])',
  'intro = Text("Rents for six cities.")',
  `rents = ${agentTableCall(STUB_TABLE)}`,
].join('\n')

const A2UI_AGENT_TABLES: TextModeTables = {
  open: '<a2ui>',
  close: '</a2ui>',
  table: agentTable(STUB_TABLE),
  broken: AGENT_ANSWER.slice(0, -40),
  html: agentTable(HTML_TABLE),
  unclosed: AGENT_ANSWER,
}

export function textModeTablesFor(system: string): TextModeTables | undefined {
  if (system.includes(A2UI_AGENT_MARK)) return A2UI_AGENT_TABLES
  if (system.includes(OPENUI_LIBRARY_MARK)) return OPENUI_LIBRARY_TABLES
  if (system.includes(OPENUI_FENCE)) return OPENUI_TABLES
  if (system.includes(A2UI_FENCE)) return A2UI_TABLES
  return undefined
}
