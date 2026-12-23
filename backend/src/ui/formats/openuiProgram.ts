import { createParser } from '@openuidev/lang-core'
import type { ElementNode, LibraryJSONSchema, ParseResult } from '@openuidev/lang-core'
import librarySchema from './openui-library.schema.json'
import { z } from 'zod'
import { safeHttpsUrl } from '../links'
import {
  diagramFallbackText,
  diagramProps,
  flashcardsFallbackText,
  flashcardsProps,
  sequenceFallbackText,
  sequenceProps,
  validateDiagram,
  validateFlashcards,
  validateSequence,
} from '../catalog'
import type { Validation } from '../catalog'
import { fillNulls } from './jsonSchema'
import type { JsonSchema } from './jsonSchema'

export const OPENUI_LIBRARY_ROOT = 'Card'
export const MAX_OPENUI_SUMMARY_CHARS = 2000

export interface AstNode {
  k: string
  name?: string
  v?: unknown
  args?: unknown[]
}

const SUMMARY_SKIPPED_KEYS = new Set([
  'size',
  'variant',
  'orientation',
  'appearance',
  'type',
  'direction',
  'kind',
  'shape',
  'tone',
  'style',
  'name',
  'value',
  'id',
  'from',
  'to',
  'url',
  'height',
  'stackGroups',
  'rules',
])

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

export function isElement(value: unknown): value is ElementNode {
  return typeof value === 'object' && value !== null && (value as ElementNode).type === 'element'
}

export function isAst(value: unknown): value is AstNode {
  return typeof value === 'object' && value !== null && typeof (value as AstNode).k === 'string'
}

const LINK_TEXT_KEYS = ['actionLabel', 'label', 'title']

interface SummaryLine {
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
  props: z.ZodType,
  validate: (value: unknown) => Validation<P>,
  text: (props: P) => string
): (value: unknown) => string | undefined {
  const schema = z.toJSONSchema(props) as JsonSchema
  return (value) => {
    const checked = validate(fillNulls(schema, value))
    return checked.ok ? text(checked.props) : undefined
  }
}

const CORGI_FALLBACKS: Record<string, (value: unknown) => string | undefined> = {
  Diagram: corgiFallback(diagramProps, validateDiagram, diagramFallbackText),
  Sequence: corgiFallback(sequenceProps, validateSequence, sequenceFallbackText),
  Flashcards: corgiFallback(flashcardsProps, validateFlashcards, flashcardsFallbackText),
}

function withLink(
  fields: Record<string, unknown>,
  url: string | undefined,
  out: SummaryLine[]
): void {
  const textKey = url ? LINK_TEXT_KEYS.find((key) => typeof fields[key] === 'string') : undefined
  for (const [key, child] of Object.entries(fields)) {
    if (key !== textKey) texts(child, key, out)
  }
  if (url)
    out.push({ text: markdownLink(textKey ? String(fields[textKey]) : url, url), link: true })
}

function texts(value: unknown, key: string | undefined, out: SummaryLine[]): void {
  if (key !== undefined && SUMMARY_SKIPPED_KEYS.has(key)) return
  if (typeof value === 'string' || typeof value === 'number') {
    out.push({ text: String(value), link: false })
    return
  }
  if (Array.isArray(value)) {
    value.forEach((item) => texts(item, undefined, out))
    return
  }
  if (typeof value !== 'object' || value === null || isAst(value)) return
  if (isElement(value)) {
    if (value.typeName === 'Icon') return
    const corgi = CORGI_FALLBACKS[value.typeName]?.(value.props)
    if (corgi) {
      out.push({ text: corgi, link: false })
      return
    }
    const named = namedValues(value.props)
    if (named) {
      named.forEach((text) => out.push({ text, link: false }))
      const rest = Object.entries(value.props).filter(
        ([key]) => !['category', 'values', 'value', 'labels'].includes(key)
      )
      rest.forEach(([key, child]) => texts(child, key, out))
      return
    }
    withLink(value.props, openUrlIn(Object.values(value.props)), out)
    return
  }
  const fields = value as Record<string, unknown>
  withLink(fields, typeof fields.url === 'string' ? safeHttpsUrl(fields.url) : undefined, out)
}

function capped(lines: SummaryLine[]): string {
  const kept: string[] = []
  let used = 0
  for (const line of lines) {
    const room = MAX_OPENUI_SUMMARY_CHARS - used - 1
    if (line.text.length + 1 <= room) {
      kept.push(line.text)
      used += line.text.length + 1
      continue
    }
    if (!line.link && room > 1) kept.push(line.text.slice(0, room - 1) + '…')
    else kept.push('…')
    return kept.join('\n')
  }
  return kept.join('\n')
}

export function openUISummary(source: string): string {
  const result = parseOpenUI(source)
  if (!result?.root) return ''
  const out: SummaryLine[] = []
  texts(result.root, undefined, out)
  return capped(out.filter((line, i) => line.text.trim() && line.text !== out[i - 1]?.text))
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

export function openUIBlockNames(source: string): string[] {
  return openUIComponentNames(source).filter((name) => BLOCK_COMPONENTS.has(name))
}
