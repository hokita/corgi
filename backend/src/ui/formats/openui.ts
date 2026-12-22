import { createParser } from '@openuidev/lang-core'
import type { ElementNode, LibraryJSONSchema, ParseResult } from '@openuidev/lang-core'
import type { UiComponent } from '../../providers/AIProvider'
import { componentGuides } from '../../core/renderTools'
import { MAX_BLOCK_BYTES } from '../../core/blockExtractor'
import { MAX_REPORTED_ERRORS } from '../catalog'
import type { Decoded, DecodedItem, OutputFormat } from './types'

export const MAX_OPENUI_STATEMENTS = 32
export const MAX_OPENUI_DEPTH = 24

type JsonSchema = Record<string, unknown>

const ALL_COMPONENTS: UiComponent[] = ['table', 'chart', 'diagram', 'sequence', 'flashcards']

const COMPONENT_NAME: Record<UiComponent, string> = {
  table: 'Table',
  chart: 'Chart',
  diagram: 'Diagram',
  sequence: 'Sequence',
  flashcards: 'Flashcards',
}

const ROOT = 'Stack'
const KEYWORDS = new Set(['true', 'false', 'null'])

function componentOf(typeName: string): UiComponent | undefined {
  return ALL_COMPONENTS.find((component) => COMPONENT_NAME[component] === typeName)
}

function nonNull(schema: JsonSchema): { schema: JsonSchema; nullable: boolean } {
  const anyOf = schema.anyOf as JsonSchema[] | undefined
  if (anyOf) {
    const members = anyOf.filter((member) => member.type !== 'null')
    if (members.length === anyOf.length) return { schema, nullable: false }
    const inner =
      members.length === 1
        ? {
            ...members[0],
            ...(schema.description !== undefined && { description: schema.description }),
          }
        : { ...schema, anyOf: members }
    return { schema: inner, nullable: true }
  }
  if (Array.isArray(schema.type) && schema.type.includes('null')) {
    const rest = schema.type.filter((type) => type !== 'null')
    return { schema: { ...schema, type: rest.length === 1 ? rest[0] : rest }, nullable: true }
  }
  return { schema, nullable: false }
}

function arrayLimit(schema: JsonSchema): string {
  const min = schema.minItems as number | undefined
  const max = schema.maxItems as number | undefined
  if (min !== undefined && max !== undefined) return ` (${min}–${max})`
  if (max !== undefined) return ` (≤${max})`
  if (min !== undefined) return ` (≥${min})`
  return ''
}

function primitive(type: unknown): string {
  return type === 'integer' ? 'number' : String(type)
}

function isUnion(schema: JsonSchema): boolean {
  if (Array.isArray(schema.enum)) return schema.enum.length > 1
  if (Array.isArray(schema.anyOf)) return schema.anyOf.length > 1
  return Array.isArray(schema.type) && schema.type.length > 1
}

function typeText(schema: JsonSchema): string {
  if (Array.isArray(schema.enum))
    return schema.enum.map((value) => JSON.stringify(value)).join(' | ')
  if (Array.isArray(schema.anyOf)) return (schema.anyOf as JsonSchema[]).map(typeText).join(' | ')
  if (Array.isArray(schema.type)) return schema.type.map(primitive).join(' | ')
  if (schema.type === 'array') {
    const items = (schema.items ?? {}) as JsonSchema
    const item = typeText(items)
    return `${isUnion(items) ? `(${item})` : item}[]${arrayLimit(schema)}`
  }
  if (schema.type === 'object') return `{${propsText(schema).join(', ')}}`
  return primitive(schema.type)
}

function propsText(schema: JsonSchema): string[] {
  const properties = (schema.properties ?? {}) as Record<string, JsonSchema>
  return Object.entries(properties).map(([name, prop]) => {
    const { schema: inner, nullable } = nonNull(prop)
    return `${name}${nullable ? '?' : ''}: ${typeText(inner)}`
  })
}

function schemaOf(component: UiComponent): JsonSchema {
  return componentGuides([component])[0].schema
}

export function openUISignature(component: UiComponent): string {
  return `${COMPONENT_NAME[component]}(${propsText(schemaOf(component)).join(', ')})`
}

function describeProps(schema: JsonSchema, path: string, lines: string[]): void {
  const { schema: inner } = nonNull(schema)
  if (path && typeof schema.description === 'string') {
    const max = inner.maxLength as number | undefined
    lines.push(`  - ${path}: ${schema.description}${max !== undefined ? ` (≤${max} chars)` : ''}`)
  }
  if (inner.type === 'array' && inner.items) {
    describeProps(inner.items as JsonSchema, `${path}[]`, lines)
  }
  if (inner.type === 'object') {
    for (const [name, prop] of Object.entries(
      (inner.properties ?? {}) as Record<string, JsonSchema>
    )) {
      describeProps(
        prop,
        path && !path.endsWith('[]') ? `${path}.${name}` : `${path}${path ? '.' : ''}${name}`,
        lines
      )
    }
  }
}

function guidanceText(guidance: string): string {
  return guidance.replace(/(a)fter calling it/gi, '$1fter the block')
}

const TABLE_EXAMPLE =
  'root = Stack([Table("Rent", [{label: "City"}, {label: "Rent (JPY)", format: "currency"}], [{cells: ["Tokyo", 152000]}, {cells: ["Osaka", 98000]}], null)])'

function prompt(components: UiComponent[]): string {
  const guides = componentGuides(components)
  const names = guides.map((guide) => COMPONENT_NAME[guide.component])
  const children = names.length === 1 ? names[0] : `(${names.join(' | ')})`
  const example = components.includes('table') ? TABLE_EXAMPLE : `root = Stack([${names[0]}(...)])`
  const signatures = guides.map((guide) => {
    const lines: string[] = []
    describeProps(guide.schema, '', lines)
    return [`${openUISignature(guide.component)} — ${guidanceText(guide.guidance)}`, ...lines].join(
      '\n'
    )
  })
  return [
    '# Showing tables, charts and diagrams (OpenUI Lang)',
    '',
    'You have no render tools. To show one of the components below, write ONE fenced block in your reply, in openui-lang:',
    '',
    '```openui-lang',
    example,
    '```',
    '',
    'Rules:',
    '1. Write a short sentence before the block and, if useful, one or two after it. Text outside the block is shown as chat. Never put prose inside the block.',
    '2. The block holds exactly one statement on one line: `root = Stack([...])` with every component written inline inside the array. Do not define other variables.',
    '3. Arguments are POSITIONAL, in the order of the signature below. Never write `name: value` for a component argument. Object literals such as {label: "City"} do use keys.',
    '4. Arguments marked ? are optional and can be left out only from the end; write null to skip an optional argument that comes before one you use. Object keys marked ? can be left out.',
    '5. Values are strings in double quotes with backslash escaping, numbers, true/false, null, arrays [...] and objects {...}. No expressions, comments or trailing commas.',
    '6. Use at most one block per reply, with at most 4 components. Use a component only when it fits better than prose; otherwise answer in plain text with no block.',
    "7. Do not repeat the block's data in your prose.",
    '',
    'Component signatures (array sizes in parentheses):',
    `${ROOT}(children: ${children}[]) — Vertical container for the components in one reply`,
    ...signatures,
  ].join('\n')
}

function optionalNullables(schema: JsonSchema): JsonSchema {
  const copy: JsonSchema = { ...schema }
  delete copy.$schema
  if (copy.properties) {
    const properties = copy.properties as Record<string, JsonSchema>
    copy.properties = Object.fromEntries(
      Object.entries(properties).map(([name, prop]) => [name, optionalNullables(prop)])
    )
    copy.required = ((copy.required ?? []) as string[]).filter(
      (name) => !nonNull(properties[name]).nullable
    )
  }
  if (copy.items) copy.items = optionalNullables(copy.items as JsonSchema)
  if (Array.isArray(copy.anyOf)) copy.anyOf = (copy.anyOf as JsonSchema[]).map(optionalNullables)
  return copy
}

function parserSchema(): LibraryJSONSchema {
  const names = ALL_COMPONENTS.map((component) => COMPONENT_NAME[component])
  const defs: Record<string, JsonSchema> = {
    [ROOT]: {
      type: 'object',
      properties: {
        children: {
          type: 'array',
          items: { anyOf: names.map((name) => ({ $ref: `#/$defs/${name}` })) },
        },
      },
      required: ['children'],
      additionalProperties: false,
    },
  }
  for (const component of ALL_COMPONENTS) {
    defs[COMPONENT_NAME[component]] = optionalNullables(schemaOf(component))
  }
  return {
    $defs: defs,
    properties: Object.fromEntries(
      [ROOT, ...names].map((name) => [name, { $ref: `#/$defs/${name}` }])
    ),
  } as LibraryJSONSchema
}

export function fillNulls(schema: JsonSchema, value: unknown): unknown {
  const { schema: inner } = nonNull(schema)
  if (Array.isArray(value)) {
    return inner.items ? value.map((item) => fillNulls(inner.items as JsonSchema, item)) : value
  }
  if (value === null || typeof value !== 'object') return value
  if (Array.isArray(inner.anyOf)) {
    const object = (inner.anyOf as JsonSchema[]).find((member) => member.type === 'object')
    return object ? fillNulls(object, value) : value
  }
  if (inner.type !== 'object') return value
  const properties = (inner.properties ?? {}) as Record<string, JsonSchema>
  const filled: Record<string, unknown> = { ...(value as Record<string, unknown>) }
  for (const [name, prop] of Object.entries(properties)) {
    if (name in filled) filled[name] = fillNulls(prop, filled[name])
    else if (nonNull(prop).nullable) filled[name] = null
  }
  return filled
}

function failure(code: Exclude<Decoded, { ok: true }>['code'], errors: string[]): Decoded {
  return { ok: false, code, errors: errors.slice(0, MAX_REPORTED_ERRORS) }
}

interface Scan {
  statements: number
  definitions: Map<string, Set<string>>
}

function scan(source: string): Scan | Decoded {
  const definitions = new Map<string, Set<string>>()
  let statements = 0
  let current = new Set<string>()
  let depth = 0
  let lineStart = true
  let i = 0
  while (i < source.length) {
    const char = source[i]
    if (char === '\n') {
      lineStart = true
      i++
      continue
    }
    if (char === '"') {
      i++
      while (i < source.length && source[i] !== '"') i += source[i] === '\\' ? 2 : 1
      i++
      lineStart = false
      continue
    }
    if (char === '(' || char === '[' || char === '{') {
      depth++
      if (depth > MAX_OPENUI_DEPTH) {
        return failure('too_deep', [`Nesting is deeper than ${MAX_OPENUI_DEPTH} levels.`])
      }
    } else if (char === ')' || char === ']' || char === '}') {
      depth--
    } else if (/[A-Za-z_$]/.test(char)) {
      const name = /^[A-Za-z_$][\w$]*/.exec(source.slice(i))![0]
      const rest = source.slice(i + name.length)
      if (lineStart && depth === 0 && /^[ \t]*=(?!=)/.test(rest)) {
        statements++
        if (statements > MAX_OPENUI_STATEMENTS) {
          return failure('too_many', [`More than ${MAX_OPENUI_STATEMENTS} statements.`])
        }
        current = new Set<string>()
        definitions.set(name, current)
      } else if (!KEYWORDS.has(name) && !/^\s*[(:]/.test(rest)) {
        current.add(name)
      }
      i += name.length
      lineStart = false
      continue
    }
    if (char !== ' ' && char !== '\t' && char !== '\r') lineStart = false
    i++
  }
  return { statements, definitions }
}

function cyclic(definitions: Map<string, Set<string>>): string | undefined {
  const state = new Map<string, 'visiting' | 'done'>()
  const visit = (name: string): string | undefined => {
    if (state.get(name) === 'done') return undefined
    if (state.get(name) === 'visiting') return name
    state.set(name, 'visiting')
    for (const ref of definitions.get(name) ?? []) {
      const found = visit(ref)
      if (found) return found
    }
    state.set(name, 'done')
    return undefined
  }
  for (const name of definitions.keys()) {
    const found = visit(name)
    if (found) return found
  }
  return undefined
}

export function preScanOpenUI(source: string): Decoded | undefined {
  if (Buffer.byteLength(source) > MAX_BLOCK_BYTES) {
    return failure('too_large', [`The block is larger than ${MAX_BLOCK_BYTES} bytes.`])
  }
  if (!source.trim()) return failure('empty', ['The block is empty.'])
  const scanned = scan(source)
  if ('ok' in scanned) return scanned
  const { definitions } = scanned
  const missing = [...new Set([...definitions.values()].flatMap((refs) => [...refs]))].filter(
    (name) => !definitions.has(name)
  )
  if (missing.length > 0) {
    return failure(
      'unresolved',
      missing.map((name) => `${name} is used but never defined.`)
    )
  }
  const loop = cyclic(definitions)
  if (loop) return failure('unresolved', [`${loop} refers to itself through other statements.`])
  return undefined
}

function isElement(value: unknown): value is ElementNode {
  return typeof value === 'object' && value !== null && (value as ElementNode).type === 'element'
}

function decodeResult(result: ParseResult): Decoded {
  const errors = result.meta.errors.filter((error) => error.severity !== 'warning')
  if (errors.some((error) => error.code === 'unknown-component')) {
    return failure(
      'unknown_component',
      errors.map((error) => error.message)
    )
  }
  const problems = [
    ...errors.map((error) => error.message),
    ...result.meta.unresolved.map((name) => `${name} is used but never defined.`),
    ...result.meta.orphaned.map((name) => `${name} is defined but never used.`),
    ...(result.meta.incomplete ? ['The block is incomplete.'] : []),
  ]
  if (problems.length > 0) return failure('syntax', problems)
  if (!result.root || result.root.typeName !== ROOT) {
    return failure('syntax', [`The block must define root = ${ROOT}([...]).`])
  }
  const children = result.root.props.children
  if (!Array.isArray(children) || children.length === 0) {
    return failure('empty', ['The Stack has no components.'])
  }
  const items: DecodedItem[] = []
  for (const child of children) {
    const component = isElement(child) ? componentOf(child.typeName) : undefined
    if (!isElement(child) || !component) {
      return failure('unknown_component', [
        `Unknown component ${isElement(child) ? child.typeName : String(child)}.`,
      ])
    }
    items.push({ component, args: fillNulls(schemaOf(component), child.props) })
  }
  return { ok: true, items }
}

export function createOpenUIFormat(
  parser: { parse(source: string): ParseResult } = createParser(parserSchema(), ROOT)
): OutputFormat {
  return {
    mode: 'openui',
    fence: 'openui-lang',
    label: 'OpenUI Lang',
    prompt,
    decode(source) {
      const rejected = preScanOpenUI(source)
      if (rejected) return rejected
      try {
        return decodeResult(parser.parse(source))
      } catch (err) {
        return failure('syntax', [err instanceof Error ? err.message : String(err)])
      }
    },
  }
}

export const openUIFormat = createOpenUIFormat()
