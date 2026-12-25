import type { ElementNode } from '@openuidev/lang-core'
import type { StreamItem, UiItem } from '../providers/AIProvider'
import type { OutputMode } from '../ui/outputMode'
import { isAst, isElement, parseOpenUI } from '../ui/formats/openuiProgram'

export type ContentKind =
  | 'table'
  | 'chart'
  | 'list'
  | 'steps'
  | 'callout'
  | 'tags'
  | 'diagram'
  | 'sequence'
  | 'flashcards'
  | 'form'

export type Role =
  | { role: 'content'; kind: Exclude<ContentKind, 'form'> }
  | { role: 'part' }
  | { role: 'input-form' }
  | { role: 'layout' }
  | { role: 'follow-up' }
  | { role: 'link' }
  | { role: 'by-action' }

type ResolvedRole = Exclude<Role, { role: 'by-action' }> | { role: 'unclassified' }

export type ToolsComponent = Exclude<UiItem['component'], 'openui' | 'a2ui'>

const content = (kind: Exclude<ContentKind, 'form'>) => ({ role: 'content', kind }) as const
const PART = { role: 'part' } as const
const FORM = { role: 'input-form' } as const
const LAYOUT = { role: 'layout' } as const
const FOLLOW_UP = { role: 'follow-up' } as const
const LINK = { role: 'link' } as const
const BY_ACTION = { role: 'by-action' } as const

const TOOLS_ROLES: Record<ToolsComponent, Role> = {
  table: content('table'),
  bar_chart: content('chart'),
  line_chart: content('chart'),
  flowchart: content('diagram'),
  state_diagram: content('diagram'),
  sequence_diagram: content('sequence'),
  flashcards: content('flashcards'),
}

export const TOOLS_COMPONENTS = Object.keys(TOOLS_ROLES) as ToolsComponent[]

export const COMPONENT_ROLES: Record<OutputMode, Record<string, Role>> = {
  tools: TOOLS_ROLES,
  openui: {
    Card: LAYOUT,
    CardHeader: LAYOUT,
    TextContent: LAYOUT,
    MarkDownRenderer: LAYOUT,
    Separator: LAYOUT,
    Icon: LAYOUT,
    Tabs: LAYOUT,
    TabItem: LAYOUT,
    Accordion: LAYOUT,
    AccordionItem: LAYOUT,
    Callout: content('callout'),
    Steps: content('steps'),
    StepsItem: PART,
    Table: content('table'),
    Col: PART,
    BarChart: content('chart'),
    LineChart: content('chart'),
    PieChart: content('chart'),
    Series: PART,
    Slice: PART,
    TagBlock: content('tags'),
    Tag: PART,
    ListBlock: content('list'),
    ListItem: PART,
    Diagram: content('diagram'),
    Sequence: content('sequence'),
    Flashcards: content('flashcards'),
    FollowUpBlock: FOLLOW_UP,
    FollowUpItem: FOLLOW_UP,
    Form: FORM,
    FormControl: FORM,
    Input: FORM,
    TextArea: FORM,
    Select: FORM,
    SelectItem: FORM,
    RadioGroup: FORM,
    RadioItem: FORM,
    CheckBoxGroup: FORM,
    CheckBoxItem: FORM,
    Slider: FORM,
    Button: BY_ACTION,
    Buttons: BY_ACTION,
  },
  a2ui: {
    Text: LAYOUT,
    Icon: LAYOUT,
    Row: LAYOUT,
    Column: LAYOUT,
    Card: LAYOUT,
    Divider: LAYOUT,
    Tabs: LAYOUT,
    List: content('list'),
    Table: content('table'),
    Chart: content('chart'),
    Diagram: content('diagram'),
    Sequence: content('sequence'),
    Flashcards: content('flashcards'),
    TextField: FORM,
    CheckBox: FORM,
    ChoicePicker: FORM,
    Slider: FORM,
    DateTimeInput: FORM,
    Button: BY_ACTION,
  },
}

export class UnparsedProgramError extends Error {
  constructor(readonly errors: string[]) {
    super(`OpenUI program does not parse: ${errors.join('; ') || 'no root'}`)
    this.name = 'UnparsedProgramError'
  }
}

interface Point {
  x: unknown
  series: unknown
  value: number
}

interface Grid {
  headers: unknown[]
  rows: unknown[][]
}

interface Use {
  name: string
  role: ResolvedRole
  table?: Grid
  chart?: Point[]
}

export interface ItemContent {
  uses: Use[]
  staleArguments: boolean
}

export interface AnswerContent {
  kinds: ContentKind[]
  instances: ContentKind[]
  followUps: boolean
  chartRepeatsTable: boolean
  unclassified: string[]
  staleArguments: boolean
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function list(value: unknown): unknown[] {
  return Array.isArray(value) ? value : []
}

function points(labels: unknown[], series: { label: unknown; values: unknown[] }[]): Point[] {
  return series.flatMap((s) =>
    labels.flatMap((x, i) => {
      const value = s.values[i]
      return typeof value === 'number' ? [{ x, series: s.label, value }] : []
    })
  )
}

function corgiTable(props: Record<string, unknown>): Grid {
  return {
    headers: list(props.columns).map((column) => (isObject(column) ? column.label : undefined)),
    rows: list(props.rows).map((row) => (isObject(row) ? list(row.cells) : [])),
  }
}

function corgiChart(props: Record<string, unknown>): Point[] {
  const x = isObject(props.x) ? list(props.x.values) : []
  return points(
    x,
    list(props.series).map((s) => ({
      label: isObject(s) ? s.label : undefined,
      values: isObject(s) ? list(s.values) : [],
    }))
  )
}

function resolved(mode: OutputMode, name: string, byAction: () => ResolvedRole): ResolvedRole {
  const role = COMPONENT_ROLES[mode][name]
  if (!role) return { role: 'unclassified' }
  return role.role === 'by-action' ? byAction() : role
}

function toolsContent(item: UiItem): ItemContent {
  const props = item.props as unknown as Record<string, unknown>
  const use: Use = { name: item.component, role: resolved('tools', item.component, () => LAYOUT) }
  if (item.component === 'table') use.table = corgiTable(props)
  if (item.component === 'bar_chart' || item.component === 'line_chart') {
    use.chart = corgiChart(props)
  }
  return { uses: [use], staleArguments: false }
}

function actionName(value: unknown): string | undefined {
  return isAst(value) ? value.name : undefined
}

function elements(value: unknown): ElementNode[] {
  return list(value).filter(isElement)
}

function openUIButtonRole(element: ElementNode, insideForm: boolean): ResolvedRole {
  if (insideForm) return FORM
  const buttons = element.typeName === 'Buttons' ? elements(element.props.buttons) : [element]
  const links = buttons.length > 0 && buttons.every((b) => actionName(b.props.action) === 'OpenUrl')
  return links ? LINK : FOLLOW_UP
}

function openUITable(element: ElementNode): Grid {
  const columns = elements(element.props.columns)
  const height = Math.max(0, ...columns.map((column) => list(column.props.data).length))
  return {
    headers: columns.map((column) => column.props.label),
    rows: Array.from({ length: height }, (_, i) =>
      columns.map((column) => list(column.props.data)[i])
    ),
  }
}

function openUIChart(element: ElementNode): Point[] {
  const labels = list(element.props.labels)
  if (element.typeName === 'PieChart') {
    return points(labels, [{ label: undefined, values: list(element.props.values) }])
  }
  return points(
    labels,
    elements(element.props.series).map((s) => ({
      label: s.props.category,
      values: list(s.props.values),
    }))
  )
}

function walkOpenUI(value: unknown, insideForm: boolean, out: Use[]): void {
  if (Array.isArray(value)) {
    value.forEach((child) => walkOpenUI(child, insideForm, out))
    return
  }
  if (!isElement(value)) {
    if (isObject(value) && !isAst(value)) {
      Object.values(value).forEach((child) => walkOpenUI(child, insideForm, out))
    }
    return
  }
  const name = value.typeName
  const use: Use = {
    name,
    role: resolved('openui', name, () => openUIButtonRole(value, insideForm)),
  }
  if (name === 'Table') use.table = openUITable(value)
  if (name === 'BarChart' || name === 'LineChart' || name === 'PieChart') {
    use.chart = openUIChart(value)
  }
  out.push(use)
  Object.values(value.props).forEach((child) =>
    walkOpenUI(child, insideForm || name === 'Form', out)
  )
}

function openUIContent(source: string): ItemContent {
  const result = parseOpenUI(source)
  if (!result?.root) throw new UnparsedProgramError(['no root'])
  const errors = result.meta.errors
  const blocking = [
    ...errors
      .filter((error) => error.code !== 'type-mismatch')
      .map((error) => `${error.code}: ${error.message}`),
    ...result.meta.unresolved.map((name) => `${name} is used but never defined`),
    ...(result.meta.incomplete ? ['incomplete'] : []),
  ]
  if (blocking.length > 0) throw new UnparsedProgramError(blocking)
  const uses: Use[] = []
  walkOpenUI(result.root, false, uses)
  return { uses, staleArguments: errors.length > 0 }
}

function a2uiComponents(messages: unknown[]): Record<string, unknown>[] {
  const byId = new Map<string, Record<string, unknown>>()
  for (const message of messages) {
    if (!isObject(message)) continue
    for (const key of ['createSurface', 'updateComponents']) {
      const body = message[key]
      if (!isObject(body)) continue
      for (const component of list(body.components)) {
        if (isObject(component)) byId.set(String(component.id), component)
      }
    }
  }
  return [...byId.values()]
}

function bindsData(value: unknown): boolean {
  if (Array.isArray(value)) return value.some(bindsData)
  if (!isObject(value)) return false
  return '@path' in value || Object.values(value).some(bindsData)
}

function a2uiButtonRole(component: Record<string, unknown>): ResolvedRole {
  const action = isObject(component.action) ? component.action : {}
  const call = isObject(action.functionCall) ? action.functionCall['@call'] : undefined
  if (call === 'openUrl') return LINK
  const event = isObject(action.event) ? action.event : undefined
  return event && bindsData(event.context) ? FORM : FOLLOW_UP
}

function a2uiContent(messages: unknown[]): ItemContent {
  const uses = a2uiComponents(messages).map((component): Use => {
    const name = String(component.component)
    const use: Use = { name, role: resolved('a2ui', name, () => a2uiButtonRole(component)) }
    if (name === 'Table') use.table = corgiTable(component)
    if (name === 'Chart') use.chart = corgiChart(component)
    return use
  })
  return { uses, staleArguments: false }
}

export function itemContent(item: UiItem): ItemContent {
  if (item.component === 'openui') return openUIContent(item.props.source)
  if (item.component === 'a2ui') return a2uiContent(item.props.messages)
  return toolsContent(item)
}

function isDigit(char: string | undefined): boolean {
  return char !== undefined && char >= '0' && char <= '9'
}

interface NumberToken {
  start: number
  end: number
  value: number
}

const MINUS = new Set(['-', '−'])
const DASHES = new Set(['-', '–', '—'])
const RANGE_WORDS = new Set(['to', '~', '〜'])
const CURRENCY = new Set(['¥', '$', '€', '£', '₩'])

function isLetter(char: string | undefined): boolean {
  return char !== undefined && char.toLowerCase() !== char.toUpperCase()
}

function isSpace(char: string | undefined): boolean {
  return char === ' ' || char === '\t'
}

function signedStart(text: string, digits: number): number | undefined {
  let index = digits
  while (index > 0 && CURRENCY.has(text[index - 1])) index--
  if (index > 0 && MINUS.has(text[index - 1])) {
    const before = text[index - 2]
    if (isLetter(before)) return undefined
    if (!isDigit(before)) index--
  }
  return isLetter(text[index - 1]) ? undefined : index
}

function numberTokens(text: string): NumberToken[] | undefined {
  const tokens: NumberToken[] = []
  let index = 0
  while (index < text.length) {
    if (!isDigit(text[index])) {
      index++
      continue
    }
    const digits = index
    let dots = 0
    while (
      index < text.length &&
      (isDigit(text[index]) || text[index] === ',' || text[index] === '.')
    ) {
      if (text[index] === '.') dots++
      index++
    }
    let end = index
    while (!isDigit(text[end - 1])) end--
    const start = signedStart(text, digits)
    if (dots > 1 || start === undefined) return undefined
    const magnitude = Number(text.slice(digits, end).split(',').join(''))
    tokens.push({ start, end, value: MINUS.has(text[start]) ? -magnitude : magnitude })
  }
  return tokens
}

function isRangeJoin(between: string, signedEnd: boolean): boolean {
  let kept = ''
  for (const char of between.toLowerCase()) if (!isSpace(char) && !CURRENCY.has(char)) kept += char
  if (RANGE_WORDS.has(kept)) return true
  if (!DASHES.has(kept)) return false
  if (!signedEnd) return true
  const trimmedStart = between.length - between.trimStart().length
  const trimmedEnd = between.length - between.trimEnd().length
  return trimmedStart > 0 && trimmedEnd > 0
}

export function cellRange(value: unknown): [number, number] | undefined {
  if (typeof value === 'number') return Number.isFinite(value) ? [value, value] : undefined
  if (typeof value !== 'string') return undefined
  const tokens = numberTokens(value)
  if (tokens?.length === 1) return [tokens[0].value, tokens[0].value]
  if (tokens?.length === 2) {
    const [low, high] = tokens
    const between = value.slice(low.end, high.start)
    if (!isRangeJoin(between, high.value < 0)) return undefined
    return [Math.min(low.value, high.value), Math.max(low.value, high.value)]
  }
  return undefined
}

export function cellNumber(value: unknown): number | undefined {
  const range = cellRange(value)
  return range && range[0] === range[1] ? range[0] : undefined
}

function labelWords(value: unknown): string[] {
  if (value === undefined || value === null) return []
  let text = ''
  let depth = 0
  for (const char of String(value).toLowerCase()) {
    if (char === '(') depth++
    else if (char === ')') depth = Math.max(0, depth - 1)
    else if (depth === 0) text += char
  }
  return text.split(/\s+/).filter(Boolean)
}

export function sameLabel(a: unknown, b: unknown): boolean {
  const left = labelWords(a)
  const right = labelWords(b)
  if (left.length === 0 || right.length === 0) return false
  const shorter = left.length <= right.length ? left : right
  const longer = shorter === left ? right : left
  return shorter.every((word, i) => word === longer[i])
}

const TOLERANCE = 0.01
const SCALES = Array.from({ length: 19 }, (_, i) => 10 ** (i - 9))

function decimals(value: number): number {
  const text = String(value)
  const dot = text.indexOf('.')
  return dot === -1 || text.includes('e') ? 0 : text.length - dot - 1
}

function holds(cell: unknown, value: number, scale: number): boolean {
  const range = cellRange(cell)
  if (!range) return false
  const scaled = value * scale
  const slack = Math.max(
    TOLERANCE * Math.max(Math.abs(range[0]), Math.abs(range[1])),
    0.5 * 10 ** -decimals(value) * scale
  )
  return scaled >= range[0] - slack && scaled <= range[1] + slack
}

function rowWise(chart: Point[], grid: Grid, scale: number): boolean {
  return chart.every((point) =>
    grid.rows.some((row) =>
      row.some(
        (cell, i) =>
          sameLabel(cell, point.x) &&
          row.some((other, j) => j !== i && holds(other, point.value, scale))
      )
    )
  )
}

function columnWise(chart: Point[], grid: Grid, scale: number): boolean {
  const series = [...new Set(chart.map((point) => point.series))]
  return series.every((name) => {
    const ofSeries = chart.filter((point) => point.series === name)
    return grid.rows.some((row) =>
      ofSeries.every((point) => {
        const column = grid.headers.findIndex((header) => sameLabel(header, point.x))
        return column !== -1 && holds(row[column], point.value, scale)
      })
    )
  })
}

export function chartRepeatsTable(chart: Point[], grid: Grid): boolean {
  if (chart.length === 0) return false
  return SCALES.some((scale) => rowWise(chart, grid, scale) || columnWise(chart, grid, scale))
}

export function answerContent(items: StreamItem[]): AnswerContent {
  const uiItems = items.filter(
    (item): item is UiItem => typeof item !== 'string' && item.type === 'ui'
  )
  const perItem = uiItems.map(itemContent)
  const uses = perItem.flatMap((item) => item.uses)
  const grids = uses.flatMap((use) => (use.table ? [use.table] : []))
  const instances: ContentKind[] = []
  let repeats = false
  for (const use of uses) {
    if (use.role.role !== 'content') continue
    const chart = use.chart
    if (chart && grids.some((grid) => chartRepeatsTable(chart, grid))) {
      instances.push('table')
      repeats = true
    } else {
      instances.push(use.role.kind)
    }
  }
  for (const item of perItem) {
    const formUses = item.uses.filter((use) => use.role.role === 'input-form')
    if (formUses.length === 0) continue
    const forms = formUses.filter((use) => use.name === 'Form').length
    for (let i = 0; i < Math.max(1, forms); i++) instances.push('form')
  }
  return {
    kinds: [...new Set(instances)].sort(),
    instances,
    followUps: uses.some((use) => use.role.role === 'follow-up'),
    chartRepeatsTable: repeats,
    unclassified: [
      ...new Set(uses.filter((u) => u.role.role === 'unclassified').map((u) => u.name)),
    ],
    staleArguments: perItem.some((item) => item.staleArguments),
  }
}
