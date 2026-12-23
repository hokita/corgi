import {
  MAX_REPORTED_ERRORS,
  MAX_UI_PROPS_BYTES,
  validateChart,
  validateDiagram,
  validateFlashcards,
  validateSequence,
  validateTable,
} from '../catalog'
import type { Validation } from '../catalog'
import { safeHttpsUrl } from '../links'
import catalogDocument from './a2ui-agent-catalog.json'
import {
  A2UI_COMMON_TYPES_URL,
  CORGI_A2UI_AGENT_CATALOG_ID,
  CORGI_A2UI_COMPONENTS,
} from './a2uiAgentCatalog'
import type { A2uiCommonType, CorgiA2uiComponent } from './a2uiAgentCatalog'
import { fillNulls } from './jsonSchema'
import type { JsonSchema } from './jsonSchema'
import type { DecodeErrorCode } from './types'

export const MAX_A2UI_SURFACE_COMPONENTS = 120
export const MAX_A2UI_SURFACE_DEPTH = 24

export const A2UI_SCHEMA_KEYWORDS = [
  'type',
  'const',
  'enum',
  'properties',
  'required',
  'additionalProperties',
  'unevaluatedProperties',
  'items',
  'minItems',
  'minimum',
  'oneOf',
  'allOf',
  'if',
  'then',
  'format',
  '$ref',
] as const

export const A2UI_ANNOTATION_KEYWORDS = [
  'description',
  'default',
  'title',
  'returnType',
  'requiresUserActivation',
] as const

export type A2uiSurfaceResult =
  | { ok: true; messages: unknown[] }
  | { ok: false; code: DecodeErrorCode; errors: string[] }

type Json = Record<string, unknown>

interface Walk {
  errors: string[]
  children: string[]
  calls: Json[]
}

const catalog = catalogDocument as unknown as {
  components: Record<string, JsonSchema>
  functions: Record<string, JsonSchema>
  $defs: Record<string, JsonSchema>
}

const ENVELOPE_KEYS = new Set(['id', 'component', '@accessibility', '@metadata', '@catalogId'])
const MESSAGE_KINDS = new Set(['createSurface', 'updateComponents', 'updateDataModel'])
const COMMON_PREFIX = `${A2UI_COMMON_TYPES_URL}#/$defs/`
const LOCAL_PREFIX = '#/$defs/'
const INDEX_CALL = '@index'

const CORGI_NAMES: readonly string[] = CORGI_A2UI_COMPONENTS
const CORGI: Record<CorgiA2uiComponent, (value: unknown) => Validation<unknown>> = {
  Table: validateTable,
  Chart: validateChart,
  Diagram: validateDiagram,
  Sequence: validateSequence,
  Flashcards: validateFlashcards,
}

export function corgiA2uiProps(name: CorgiA2uiComponent, component: Json): unknown {
  const props = Object.fromEntries(
    Object.entries(component).filter(([key]) => !ENVELOPE_KEYS.has(key) && !key.startsWith('@'))
  )
  return fillNulls(catalog.components[name], props)
}

class Rejection {
  constructor(
    readonly code: DecodeErrorCode,
    readonly errors: string[]
  ) {}
}

function isObject(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function fresh(): Walk {
  return { errors: [], children: [], calls: [] }
}

function merge(into: Walk, from: Walk): void {
  into.errors.push(...from.errors)
  into.children.push(...from.children)
  into.calls.push(...from.calls)
}

function label(path: string): string {
  return path || 'value'
}

const FORMATS: Record<string, (value: string) => boolean> = {
  date: (value) => /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value)),
  time: (value) => /^\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})?$/.test(value),
  'date-time': (value) =>
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(value) && !Number.isNaN(Date.parse(value)),
  uri: (value) => URL.canParse(value),
}

function typeMatches(type: unknown, value: unknown): boolean {
  if (type === 'string') return typeof value === 'string'
  if (type === 'number') return typeof value === 'number' && Number.isFinite(value)
  if (type === 'integer') return Number.isInteger(value)
  if (type === 'boolean') return typeof value === 'boolean'
  if (type === 'array') return Array.isArray(value)
  if (type === 'object') return isObject(value)
  if (type === 'null') return value === null
  return false
}

function oneOf(branches: JsonSchema[], value: unknown, path: string, walk: Walk): void {
  const passed = branches.map((branch) => {
    const trial = fresh()
    check(branch, value, path, trial)
    return trial
  })
  const matches = passed.filter((trial) => trial.errors.length === 0)
  if (matches.length === 1) {
    merge(walk, matches[0])
    return
  }
  const best = passed.reduce((a, b) => (b.errors.length < a.errors.length ? b : a))
  if (matches.length === 0 && best.errors.length > 0) {
    walk.errors.push(...best.errors)
    return
  }
  walk.errors.push(`${label(path)} matches ${matches.length} of its allowed forms, not one.`)
}

function checkObject(schema: JsonSchema, value: Json, path: string, walk: Walk): void {
  const properties = (schema.properties ?? {}) as Record<string, JsonSchema>
  for (const key of (schema.required ?? []) as string[]) {
    if (!(key in value)) walk.errors.push(`${path ? path + '.' : ''}${key} is required.`)
  }
  const closed = schema.additionalProperties === false || schema.unevaluatedProperties === false
  for (const [key, child] of Object.entries(value)) {
    const childPath = path ? `${path}.${key}` : key
    if (properties[key]) check(properties[key], child, childPath, walk)
    else if (closed) walk.errors.push(`${childPath} is not allowed.`)
  }
}

function check(schema: JsonSchema, value: unknown, path: string, walk: Walk): void {
  if (typeof schema.$ref === 'string') checkRef(schema.$ref, value, path, walk)
  if (schema.type !== undefined && !typeMatches(schema.type, value)) {
    walk.errors.push(`${label(path)} must be ${String(schema.type)}.`)
    return
  }
  if ('const' in schema && value !== schema.const) {
    walk.errors.push(`${label(path)} must be ${JSON.stringify(schema.const)}.`)
  }
  if (Array.isArray(schema.enum) && !schema.enum.includes(value)) {
    walk.errors.push(
      `${label(path)} must be one of ${schema.enum.map((item) => JSON.stringify(item)).join(', ')}.`
    )
  }
  if (typeof value === 'string' && typeof schema.format === 'string') {
    const valid = FORMATS[schema.format]
    if (!valid || !valid(value)) walk.errors.push(`${label(path)} is not a valid ${schema.format}.`)
  }
  if (typeof value === 'number' && typeof schema.minimum === 'number' && value < schema.minimum) {
    walk.errors.push(`${label(path)} must be at least ${schema.minimum}.`)
  }
  if (Array.isArray(value)) {
    if (typeof schema.minItems === 'number' && value.length < schema.minItems) {
      walk.errors.push(`${label(path)} needs at least ${schema.minItems} items.`)
    }
    if (isObject(schema.items)) {
      value.forEach((item, i) => check(schema.items as JsonSchema, item, `${path}[${i}]`, walk))
    }
  }
  if (isObject(value) && (schema.properties || schema.required)) {
    checkObject(schema, value, path, walk)
  }
  for (const part of (schema.allOf ?? []) as JsonSchema[]) check(part, value, path, walk)
  if (Array.isArray(schema.oneOf)) oneOf(schema.oneOf as JsonSchema[], value, path, walk)
  if (isObject(schema.if) && isObject(schema.then)) {
    const condition = fresh()
    check(schema.if as JsonSchema, value, path, condition)
    if (condition.errors.length === 0) check(schema.then as JsonSchema, value, path, walk)
  }
}

function checkRef(ref: string, value: unknown, path: string, walk: Walk): void {
  if (ref.startsWith(LOCAL_PREFIX)) {
    const target = catalog.$defs[ref.slice(LOCAL_PREFIX.length)]
    if (!target) throw new Error(`Unknown catalog definition ${ref}`)
    check(target, value, path, walk)
    return
  }
  if (!ref.startsWith(COMMON_PREFIX)) throw new Error(`Unknown schema reference ${ref}`)
  const name = ref.slice(COMMON_PREFIX.length) as A2uiCommonType
  const common = COMMON[name]
  if (!common) throw new Error(`Unsupported A2UI common type ${name}`)
  common(value, path, walk)
}

function isBinding(value: unknown): value is Json {
  return isObject(value) && '@path' in value
}

function isCall(value: unknown): value is Json {
  return isObject(value) && '@call' in value
}

function checkBinding(value: unknown, path: string, walk: Walk): void {
  if (!isObject(value) || typeof value['@path'] !== 'string' || Object.keys(value).length !== 1) {
    walk.errors.push(`${label(path)} must be a data binding {"@path": "..."}.`)
  }
}

function checkCall(value: unknown, path: string, walk: Walk): void {
  if (!isObject(value) || typeof value['@call'] !== 'string') {
    walk.errors.push(`${label(path)} must be a function call.`)
    return
  }
  const name = value['@call']
  if (name === INDEX_CALL) {
    check(
      {
        type: 'object',
        properties: {
          '@call': { const: INDEX_CALL },
          args: {
            type: 'object',
            properties: { offset: { type: 'integer' } },
            additionalProperties: false,
          },
        },
        additionalProperties: false,
      },
      value,
      path,
      walk
    )
    return
  }
  const schema = catalog.functions[name]
  if (!schema) {
    walk.errors.push(`${label(path)}: unknown function ${name}.`)
    return
  }
  walk.calls.push(value)
  check({ ...schema, additionalProperties: false }, value, path, walk)
}

function dynamic(literal: (value: unknown) => boolean, kind: string) {
  return (value: unknown, path: string, walk: Walk): void => {
    if (isBinding(value)) checkBinding(value, path, walk)
    else if (isCall(value)) checkCall(value, path, walk)
    else if (!literal(value)) walk.errors.push(`${label(path)} must be ${kind}.`)
  }
}

function checkComponentId(value: unknown, path: string, walk: Walk): void {
  if (typeof value !== 'string' || value === '') {
    walk.errors.push(`${label(path)} must be a component id.`)
    return
  }
  walk.children.push(value)
}

function checkChildList(value: unknown, path: string, walk: Walk): void {
  if (Array.isArray(value)) {
    value.forEach((id, i) => checkComponentId(id, `${path}[${i}]`, walk))
    return
  }
  check(
    {
      type: 'object',
      properties: { componentId: { type: 'string' }, path: { type: 'string' } },
      required: ['componentId', 'path'],
      additionalProperties: false,
    },
    value,
    path,
    walk
  )
  if (isObject(value) && typeof value.componentId === 'string') {
    checkComponentId(value.componentId, `${path}.componentId`, walk)
  }
}

function checkAction(value: unknown, path: string, walk: Walk): void {
  if (!isObject(value) || Object.keys(value).length !== 1) {
    walk.errors.push(`${label(path)} must have exactly one of event or functionCall.`)
    return
  }
  if ('functionCall' in value) {
    checkCall(value.functionCall, `${path}.functionCall`, walk)
    return
  }
  const event = value.event
  if (!isObject(event)) {
    walk.errors.push(`${label(path)} must have exactly one of event or functionCall.`)
    return
  }
  check(
    {
      type: 'object',
      properties: { name: { type: 'string' } },
      required: ['name'],
    },
    event,
    `${path}.event`,
    walk
  )
  for (const key of Object.keys(event)) {
    if (!['name', 'userMessage', 'context'].includes(key)) {
      walk.errors.push(`${path}.event.${key} is not allowed.`)
    }
  }
  if ('userMessage' in event) {
    COMMON.DynamicString(event.userMessage, `${path}.event.userMessage`, walk)
  }
  if ('context' in event) {
    if (!isObject(event.context)) walk.errors.push(`${path}.event.context must be object.`)
    else {
      for (const [key, item] of Object.entries(event.context)) {
        COMMON.DynamicValue(item, `${path}.event.context.${key}`, walk)
      }
    }
  }
}

function checkAccessibility(value: unknown, path: string, walk: Walk): void {
  if (!isObject(value)) {
    walk.errors.push(`${label(path)} must be object.`)
    return
  }
  for (const [key, item] of Object.entries(value)) {
    if (key === 'label' || key === 'description') {
      COMMON.DynamicString(item, `${path}.${key}`, walk)
    } else if (key !== 'live') walk.errors.push(`${path}.${key} is not allowed.`)
  }
}

const COMMON: Record<A2uiCommonType, (value: unknown, path: string, walk: Walk) => void> = {
  ComponentId: checkComponentId,
  Child: checkComponentId,
  ChildList: checkChildList,
  DataBinding: checkBinding,
  FunctionCall: checkCall,
  DynamicString: dynamic((value) => typeof value === 'string', 'a string'),
  DynamicNumber: dynamic(
    (value) => typeof value === 'number' && Number.isFinite(value),
    'a number'
  ),
  DynamicBoolean: dynamic((value) => typeof value === 'boolean', 'true or false'),
  DynamicStringList: dynamic(
    (value) => Array.isArray(value) && value.every((item) => typeof item === 'string'),
    'a list of strings'
  ),
  DynamicValue: dynamic(() => true, 'a value'),
  Action: checkAction,
  AccessibilityAttributes: checkAccessibility,
  Extensions: (value, path, walk) => {
    if (!isObject(value)) walk.errors.push(`${label(path)} must be object.`)
  },
}

function messageKind(message: Json): string | undefined {
  const keys = Object.keys(message).filter((key) => key !== 'version')
  return keys.length === 1 ? keys[0] : undefined
}

function surfaceMessages(messages: unknown[]): { create: Json; others: Json[] } {
  const parsed: { kind: string; body: Json }[] = []
  for (const message of messages) {
    if (!isObject(message) || message.version !== '1.0') {
      throw new Rejection('syntax', ['Every message needs "version": "1.0".'])
    }
    const kind = messageKind(message)
    const body = kind ? message[kind] : undefined
    if (!kind || !isObject(body)) {
      throw new Rejection('syntax', ['Every message has exactly one kind and an object body.'])
    }
    if (!MESSAGE_KINDS.has(kind)) {
      throw new Rejection('unsupported_message', [`${kind} is not supported.`])
    }
    parsed.push({ kind, body })
  }
  const creates = parsed.filter((m) => m.kind === 'createSurface').map((m) => m.body)
  if (creates.length === 0) throw new Rejection('unresolved', ['createSurface is missing.'])
  if (creates.length > 1) throw new Rejection('too_many', ['Only one surface is allowed.'])
  const [create] = creates
  if (create.catalogId !== CORGI_A2UI_AGENT_CATALOG_ID) {
    throw new Rejection('unknown_component', [
      `The catalogId must be ${CORGI_A2UI_AGENT_CATALOG_ID}.`,
    ])
  }
  const others = parsed.filter((m) => m.kind !== 'createSurface')
  for (const { kind, body } of others) {
    if (body.surfaceId !== create.surfaceId) {
      throw new Rejection('unresolved', [
        `${kind} names surface ${JSON.stringify(body.surfaceId)}, which was not created.`,
      ])
    }
  }
  return { create, others: others.map((m) => ({ [m.kind]: m.body })) }
}

function componentsOf(create: Json, others: Json[]): Json[] {
  const lists = [create.components, ...others.map((m) => (m.updateComponents as Json)?.components)]
  const components: Json[] = []
  for (const list of lists) {
    if (list === undefined) continue
    if (!Array.isArray(list) || !list.every(isObject)) {
      throw new Rejection('syntax', ['components must be a list of objects.'])
    }
    components.push(...list)
  }
  if (components.length === 0) throw new Rejection('empty', ['The surface has no components.'])
  if (components.length > MAX_A2UI_SURFACE_COMPONENTS) {
    throw new Rejection('too_many', [`More than ${MAX_A2UI_SURFACE_COMPONENTS} components.`])
  }
  return components
}

function checkCorgi(name: CorgiA2uiComponent, component: Json, prefix: string): string[] {
  const checked = CORGI[name](corgiA2uiProps(name, component))
  return checked.ok ? [] : checked.errors.map((error) => `${prefix}: ${error}`)
}

function checkComponent(component: Json, prefix: string, walk: Walk): void {
  const name = component.component as string
  for (const key of Object.keys(component)) {
    if (key.startsWith('@') && !ENVELOPE_KEYS.has(key))
      walk.errors.push(`${prefix}: ${key} is not allowed.`)
  }
  if ('@catalogId' in component && component['@catalogId'] !== CORGI_A2UI_AGENT_CATALOG_ID) {
    walk.errors.push(`${prefix}: @catalogId must be ${CORGI_A2UI_AGENT_CATALOG_ID}.`)
  }
  if ('@accessibility' in component) {
    checkAccessibility(component['@accessibility'], '@accessibility', walk)
  }
  const props = Object.fromEntries(
    Object.entries(component).filter(([key]) => !ENVELOPE_KEYS.has(key) && !key.startsWith('@'))
  )
  if (CORGI_NAMES.includes(name)) {
    walk.errors.push(...checkCorgi(name as CorgiA2uiComponent, component, prefix))
    return
  }
  const schema = catalog.components[name]
  const known = (schema.properties ?? {}) as Record<string, JsonSchema>
  for (const key of Object.keys(props)) {
    if (!known[key]) walk.errors.push(`${prefix}: ${key} is not a property of ${name}.`)
  }
  const own = fresh()
  check(schema, { ...props, component: name }, '', own)
  walk.errors.push(...own.errors.map((error) => `${prefix}: ${error}`))
  walk.children.push(...own.children)
  walk.calls.push(...own.calls)
}

interface Node {
  id: string
  children: string[]
}

function checkComponents(components: Json[]): { nodes: Map<string, Node>; calls: Json[] } {
  const unknown: string[] = []
  const errors: string[] = []
  const nodes = new Map<string, Node>()
  const calls: Json[] = []
  for (const component of components) {
    const id = component.id
    const name = component.component
    if (typeof id !== 'string' || id === '' || typeof name !== 'string') {
      errors.push('Every component needs a string id and component.')
      continue
    }
    if (nodes.has(id)) errors.push(`"${id}" is used more than once.`)
    if (!catalog.components[name]) {
      unknown.push(`Unknown component ${name} (${id}).`)
      continue
    }
    const walk = fresh()
    checkComponent(component, `${id} (${name})`, walk)
    errors.push(...walk.errors)
    calls.push(...walk.calls)
    nodes.set(id, { id, children: walk.children })
  }
  if (unknown.length > 0) throw new Rejection('unknown_component', unknown)
  if (errors.length > 0) throw new Rejection('invalid', errors)
  return { nodes, calls }
}

function checkTree(nodes: Map<string, Node>): void {
  const missing = [...nodes.values()].flatMap((node) =>
    node.children.filter((id) => !nodes.has(id)).map((id) => `No component has the id "${id}".`)
  )
  if (!nodes.has('root')) missing.unshift('No component has the id "root".')
  if (missing.length > 0) throw new Rejection('unresolved', [...new Set(missing)])
  const reached = new Set<string>()
  const visit = (id: string, depth: number, path: Set<string>): void => {
    if (path.has(id)) throw new Rejection('invalid', [`"${id}" is part of a cycle.`])
    if (depth > MAX_A2UI_SURFACE_DEPTH) {
      throw new Rejection('too_deep', [
        `Components nest deeper than ${MAX_A2UI_SURFACE_DEPTH} levels.`,
      ])
    }
    reached.add(id)
    path.add(id)
    for (const child of nodes.get(id)?.children ?? []) visit(child, depth + 1, path)
    path.delete(id)
  }
  visit('root', 1, new Set())
  const orphans = [...nodes.keys()].filter((id) => !reached.has(id))
  if (orphans.length > 0) {
    throw new Rejection(
      'invalid',
      orphans.map((id) => `"${id}" is not reachable from root.`)
    )
  }
}

const MARKDOWN_TARGET = /\]\(\s*<?([^)\s>]+)/g
const AUTOLINK = /<([a-z][a-z0-9+.-]*:[^>\s]*)>/gi
const BARE_URL = /\b[a-z][a-z0-9+.-]*:\/\/[^\s<>()[\]"']*/gi

function linksIn(text: string): string[] {
  return [
    ...[...text.matchAll(MARKDOWN_TARGET)].map((match) => match[1]),
    ...[...text.matchAll(AUTOLINK)].map((match) => match[1]),
    ...[...text.matchAll(BARE_URL)].map((match) => match[0]),
  ]
}

function strings(value: unknown, out: string[]): string[] {
  if (typeof value === 'string') out.push(value)
  else if (Array.isArray(value)) value.forEach((item) => strings(item, out))
  else if (isObject(value)) Object.values(value).forEach((item) => strings(item, out))
  return out
}

const SCHEME_START = /^\s*[a-z][a-z0-9+.-]*:\S/i

function dataModels(messages: unknown[]): unknown[] {
  return messages.flatMap((message) => {
    if (!isObject(message)) return []
    const create = message.createSurface
    const update = message.updateDataModel
    return [
      ...(isObject(create) && 'dataModel' in create ? [create.dataModel] : []),
      ...(isObject(update) && 'value' in update ? [update.value] : []),
    ]
  })
}

function openUrlTarget(url: unknown): boolean {
  if (typeof url === 'string') return safeHttpsUrl(url) !== undefined
  if (isBinding(url)) return true
  if (!isCall(url) || url['@call'] !== 'formatString' || !isObject(url.args)) return false
  const template = url.args.value
  return typeof template === 'string' && safeHttpsUrl(template.split('${')[0]) !== undefined
}

function checkLinks(messages: unknown[], calls: Json[]): void {
  const linked = strings(messages, []).flatMap(linksIn)
  const schemed = strings(dataModels(messages), [])
    .filter((text) => SCHEME_START.test(text))
    .map((text) => text.trim())
  const bad = [...new Set([...linked, ...schemed].filter((url) => !safeHttpsUrl(url)))]
  if (bad.length > 0) {
    throw new Rejection(
      'invalid',
      bad.map((url) => `Links must be https URLs: ${url}`)
    )
  }
  for (const call of calls) {
    if (call['@call'] !== 'openUrl') continue
    if (!openUrlTarget(isObject(call.args) ? call.args.url : undefined)) {
      throw new Rejection('invalid', [
        'openUrl needs an https URL, a data binding, or formatString starting with https://.',
      ])
    }
  }
}

export function validateA2uiSurface(messages: unknown[]): A2uiSurfaceResult {
  try {
    if (Buffer.byteLength(JSON.stringify(messages)) > MAX_UI_PROPS_BYTES) {
      throw new Rejection('too_large', [`The surface is larger than ${MAX_UI_PROPS_BYTES} bytes.`])
    }
    const { create, others } = surfaceMessages(messages)
    const { nodes, calls } = checkComponents(componentsOf(create, others))
    checkTree(nodes)
    checkLinks(messages, calls)
    return { ok: true, messages }
  } catch (err) {
    if (!(err instanceof Rejection)) throw err
    return { ok: false, code: err.code, errors: err.errors.slice(0, MAX_REPORTED_ERRORS) }
  }
}

export function a2uiComponentNames(messages: unknown[]): string[] {
  const names: string[] = []
  for (const message of messages) {
    if (!isObject(message)) continue
    for (const body of [message.createSurface, message.updateComponents]) {
      if (!isObject(body) || !Array.isArray(body.components)) continue
      for (const component of body.components) {
        if (isObject(component) && typeof component.component === 'string') {
          names.push(component.component)
        }
      }
    }
  }
  return names
}
