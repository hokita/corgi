import { createParser } from '@openuidev/lang-core'
import type { ElementNode, LibraryJSONSchema, ParseResult } from '@openuidev/lang-core'
import librarySchema from '../shared/openui-library.schema.json'
import { z } from 'zod'
import { safeHttpsUrl } from '../shared/links'
import { linkSafeText } from '../linkSafeText'
import {
  diagramFallbackText,
  diagramProps,
  flashcardsFallbackText,
  flashcardsProps,
  sequenceFallbackText,
  sequenceProps,
  tableFallbackText,
  validateDiagram,
  validateFlashcards,
  validateSequence,
  validateTable,
} from '../shared/catalog'
import { corgiFailureNotice, corgiOutline } from '../shared/catalog'
import type { CorgiBlockName, Validation } from '../shared/catalog'
import { fillNulls } from '../shared/jsonSchema'
import type { JsonSchema } from '../shared/jsonSchema'
import { decodeFailure } from './types'
import type { Decoded, DecodeIssue } from './types'

export const OPENUI_LIBRARY_ROOT = 'Card'
export const MAX_OPENUI_SUMMARY_CHARS = 2000

export interface AstNode {
  k: string
  name?: string
  v?: unknown
  args?: unknown[]
}

const BLOCK_SLOTS: readonly [string, string][] = [
  ['Card', 'children'],
  ['TabItem', 'content'],
  ['AccordionItem', 'content'],
]

interface SchemaNode {
  $ref?: string
  items?: { anyOf?: SchemaNode[] }
  properties?: Record<string, SchemaNode>
}

function slotNames(
  defs: Record<string, SchemaNode>,
  [component, prop]: [string, string]
): string[] {
  const options = defs[component]?.properties?.[prop]?.items?.anyOf ?? []
  return options.flatMap((option) => (option.$ref ? [option.$ref.split('/').pop()!] : []))
}

const BLOCK_COMPONENTS = new Set(
  BLOCK_SLOTS.flatMap((slot) =>
    slotNames((librarySchema as { $defs: Record<string, SchemaNode> }).$defs, slot)
  )
)

const parser = createParser(librarySchema as LibraryJSONSchema, OPENUI_LIBRARY_ROOT)

export function parseOpenUI(source: string): ParseResult | undefined {
  try {
    return parser.parse(source)
  } catch {
    return undefined
  }
}

export function blockingParseErrors(result: ParseResult): ParseResult['meta']['errors'] {
  return result.meta.errors.filter((error) => error.severity !== 'warning')
}

export function unknownComponentFailure(
  errors: ParseResult['meta']['errors'],
  issues?: DecodeIssue[]
): Decoded | undefined {
  if (!errors.some((error) => error.code === 'unknown-component')) return undefined
  return decodeFailure(
    'unknown_component',
    errors.map((error) => error.message),
    issues
  )
}

export function parseProblems(result: ParseResult): string[] {
  return [
    ...blockingParseErrors(result).map((error) => error.message),
    ...result.meta.unresolved.map((name) => `${name} is used but never defined.`),
    ...result.meta.orphaned.map((name) => `${name} is defined but never used.`),
    ...(result.meta.incomplete ? ['The block is incomplete.'] : []),
  ]
}

export function isElement(value: unknown): value is ElementNode {
  return typeof value === 'object' && value !== null && (value as ElementNode).type === 'element'
}

export function isAst(value: unknown): value is AstNode {
  return typeof value === 'object' && value !== null && typeof (value as AstNode).k === 'string'
}

type SummaryRule = readonly string[] | 'corgi' | 'table' | 'named'

export const OPENUI_SUMMARY_FIELDS: Record<string, SummaryRule> = {
  Card: ['children', 'sources'],
  CardHeader: ['title', 'subtitle'],
  TextContent: ['text'],
  MarkDownRenderer: ['textMarkdown'],
  Callout: ['title', 'description'],
  Separator: [],
  Table: 'table',
  Col: ['label', 'data'],
  BarChart: ['labels', 'series', 'xLabel', 'yLabel'],
  LineChart: ['labels', 'series', 'xLabel', 'yLabel'],
  Series: 'named',
  PieChart: 'named',
  Slice: 'named',
  Form: ['fields', 'buttons'],
  FormControl: ['label', 'input', 'hint'],
  Input: ['placeholder'],
  TextArea: ['placeholder'],
  Select: ['items', 'placeholder'],
  SelectItem: ['label'],
  Slider: ['label', 'min', 'max'],
  CheckBoxGroup: ['items'],
  CheckBoxItem: ['label', 'description'],
  RadioGroup: ['items'],
  RadioItem: ['label', 'description'],
  Button: ['label'],
  Buttons: ['buttons'],
  Icon: [],
  ListBlock: ['items'],
  ListItem: ['title', 'subtitle', 'actionLabel'],
  FollowUpBlock: [],
  FollowUpItem: [],
  Tabs: ['items'],
  TabItem: ['trigger', 'content'],
  Accordion: ['items'],
  AccordionItem: ['trigger', 'content'],
  Steps: ['items'],
  StepsItem: ['title', 'details'],
  TagBlock: ['tags'],
  Tag: ['text'],
  Diagram: 'corgi',
  Sequence: 'corgi',
  Flashcards: 'corgi',
}

const LINK_TEXT_KEYS = ['actionLabel', 'label', 'title']

export interface SummaryLine {
  text: string
  link: boolean
}

function openUrlIn(value: unknown): string | undefined {
  if (Array.isArray(value)) {
    for (const item of value) {
      const url = openUrlIn(item)
      if (url) return url
    }
    return undefined
  }
  if (!isAst(value)) return undefined
  if (value.k === 'Comp' && value.name === 'OpenUrl') {
    const target = value.args?.[0]
    return isAst(target) && target.k === 'Str' ? safeHttpsUrl(target.v) : undefined
  }
  return openUrlIn(value.args) ?? openUrlIn((value as { els?: unknown }).els)
}

function markdownLink(text: string, url: string): string {
  const label = text.replace(/[\\[\]]/g, '\\$&')
  return `[${label}](${url.replace(/\(/g, '%28').replace(/\)/g, '%29')})`
}

function valueText(value: unknown): string {
  return typeof value === 'number' || typeof value === 'string' ? String(value) : '–'
}

function namedValues(props: Record<string, unknown>): string[] | undefined {
  const { category, values, value, labels } = props
  if (typeof category === 'string' && Array.isArray(values)) {
    return [`${category}: ${values.map(valueText).join(', ')}`]
  }
  if (typeof category === 'string' && value !== undefined) {
    return [`${category}: ${valueText(value)}`]
  }
  if (Array.isArray(labels) && Array.isArray(values) && labels.length === values.length) {
    return labels.map((label, i) => `${valueText(label)}: ${valueText(values[i])}`)
  }
  return undefined
}

function corgiFallback<P>(
  name: CorgiBlockName,
  props: z.ZodType,
  validate: (value: unknown) => Validation<P>,
  text: (props: P) => string
): (value: unknown) => string {
  const schema = z.toJSONSchema(props) as JsonSchema
  return (value) => {
    const filled = fillNulls(schema, value)
    const checked = validate(filled)
    if (checked.ok) return text(checked.props)
    return [corgiFailureNotice(name), corgiOutline(name, filled)].filter(Boolean).join('\n\n')
  }
}

const CORGI_FALLBACKS: Record<string, (value: unknown) => string> = {
  Diagram: corgiFallback('Diagram', diagramProps, validateDiagram, diagramFallbackText),
  Sequence: corgiFallback('Sequence', sequenceProps, validateSequence, sequenceFallbackText),
  Flashcards: corgiFallback(
    'Flashcards',
    flashcardsProps,
    validateFlashcards,
    flashcardsFallbackText
  ),
}

function linkLine(text: string, url: string): SummaryLine {
  return { text: markdownLink(text, url), link: true }
}

function elementTexts(
  props: Record<string, unknown>,
  keys: readonly string[],
  out: SummaryLine[]
): void {
  const url = openUrlIn(Object.values(props))
  const textKey = url
    ? LINK_TEXT_KEYS.find((key) => keys.includes(key) && typeof props[key] === 'string')
    : undefined
  for (const key of keys) {
    if (key !== textKey) texts(props[key], out)
  }
  if (url) out.push(linkLine(textKey ? String(props[textKey]) : url, url))
}

function objectTexts(fields: Record<string, unknown>, out: SummaryLine[]): void {
  const url = typeof fields.url === 'string' ? safeHttpsUrl(fields.url) : undefined
  const textKey = url ? LINK_TEXT_KEYS.find((key) => typeof fields[key] === 'string') : undefined
  for (const [key, child] of Object.entries(fields)) {
    if (key !== textKey && key !== 'url') texts(child, out)
  }
  if (url) out.push(linkLine(textKey ? String(fields[textKey]) : url, url))
}

function cellOf(value: unknown): string | number | null {
  return typeof value === 'string' || typeof value === 'number' ? value : null
}

function tableText(props: Record<string, unknown>): string | undefined {
  const columns = (Array.isArray(props.columns) ? props.columns : []).filter(isElement)
  const data = columns.map((column): unknown[] =>
    Array.isArray(column.props.data) ? column.props.data : []
  )
  const rowCount = Math.max(0, ...data.map((cells) => cells.length))
  const table = validateTable({
    title: null,
    columns: columns.map((column) => ({
      label: String(column.props.label ?? ''),
      align: null,
      format: column.props.type === 'number' ? 'number' : null,
    })),
    rows: Array.from({ length: rowCount }, (_, row) => ({
      cells: data.map((cells) => cellOf(cells[row])),
    })),
    caption: null,
  })
  return table.ok ? tableFallbackText(table.props) : undefined
}

function blockText(text: string | undefined, out: SummaryLine[]): boolean {
  if (text === undefined) return false
  out.push({ text, link: false })
  return true
}

function elementSummary(element: ElementNode, out: SummaryLine[]): void {
  const rule = OPENUI_SUMMARY_FIELDS[element.typeName] ?? []
  const props = element.props
  if (rule === 'corgi' && blockText(CORGI_FALLBACKS[element.typeName]?.(props), out)) return
  if (rule === 'table' && blockText(tableText(props), out)) return
  if (rule === 'named') {
    namedValues(props)?.forEach((text) => out.push({ text, link: false }))
    return
  }
  if (Array.isArray(rule)) elementTexts(props, rule, out)
  else objectTexts(props, out)
}

function texts(value: unknown, out: SummaryLine[]): void {
  if (typeof value === 'string' || typeof value === 'number') {
    out.push({ text: String(value), link: false })
    return
  }
  if (Array.isArray(value)) {
    value.forEach((item) => texts(item, out))
    return
  }
  if (typeof value !== 'object' || value === null || isAst(value)) return
  if (isElement(value)) elementSummary(value, out)
  else objectTexts(value as Record<string, unknown>, out)
}

const PARAGRAPH = '\n\n'

export function cappedSummary(lines: SummaryLine[]): string {
  const kept: string[] = []
  let used = 0
  for (const { text, link } of lines) {
    const line = { text: linkSafeText(text), link }
    const separator = kept.length > 0 ? PARAGRAPH.length : 0
    const room = MAX_OPENUI_SUMMARY_CHARS - used - separator - PARAGRAPH.length - 1
    if (line.text.length <= room) {
      kept.push(line.text)
      used += separator + line.text.length
      continue
    }
    if (!line.link && room > 1) kept.push(line.text.slice(0, room - 1) + '…')
    else kept.push('…')
    return kept.join(PARAGRAPH)
  }
  return kept.join(PARAGRAPH)
}

export function openUISummary(source: string): string {
  return openUISummaryOf(parseOpenUI(source))
}

export function openUISummaryOf(result: ParseResult | undefined): string {
  if (!result?.root) return ''
  const out: SummaryLine[] = []
  texts(result.root, out)
  return cappedSummary(out.filter((line, i) => line.text.trim() && line.text !== out[i - 1]?.text))
}

function names(value: unknown, out: string[]): void {
  if (Array.isArray(value)) {
    value.forEach((item) => names(item, out))
    return
  }
  if (typeof value !== 'object' || value === null || isAst(value)) return
  if (isElement(value)) out.push(value.typeName)
  Object.values(isElement(value) ? value.props : value).forEach((child) => names(child, out))
}

export function openUIComponentNames(source: string): string[] {
  const result = parseOpenUI(source)
  if (!result?.root || result.meta.incomplete || result.meta.errors.length > 0) return []
  const out: string[] = []
  names(result.root, out)
  return out
}

export function isOpenUIBlockComponent(name: string): boolean {
  return BLOCK_COMPONENTS.has(name)
}

export function openUIBlockNames(source: string): string[] {
  return openUIComponentNames(source).filter(isOpenUIBlockComponent)
}
