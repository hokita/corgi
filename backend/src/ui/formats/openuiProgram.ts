import { createParser } from '@openuidev/lang-core'
import type { ElementNode, LibraryJSONSchema, ParseResult } from '@openuidev/lang-core'
import librarySchema from './openui-library.schema.json'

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
  'category',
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

function texts(value: unknown, key: string | undefined, out: string[]): void {
  if (key !== undefined && SUMMARY_SKIPPED_KEYS.has(key)) return
  if (typeof value === 'string' || typeof value === 'number') {
    out.push(String(value))
    return
  }
  if (Array.isArray(value)) {
    value.forEach((item) => texts(item, undefined, out))
    return
  }
  if (typeof value !== 'object' || value === null || isAst(value)) return
  if (isElement(value)) {
    if (value.typeName !== 'Icon') texts(value.props, undefined, out)
    return
  }
  for (const [childKey, child] of Object.entries(value)) texts(child, childKey, out)
}

export function openUISummary(source: string): string {
  const result = parseOpenUI(source)
  if (!result?.root) return ''
  const out: string[] = []
  texts(result.root, undefined, out)
  const text = out.filter((line, i) => line.trim() && line !== out[i - 1]).join('\n')
  return text.length > MAX_OPENUI_SUMMARY_CHARS
    ? text.slice(0, MAX_OPENUI_SUMMARY_CHARS - 1) + '…'
    : text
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
