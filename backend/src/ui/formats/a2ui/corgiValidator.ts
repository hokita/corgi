import { MAX_DYNAMIC_CHILD_LIST_SIZE } from '@a2ui/web_core/resolution'
import { MAX_REPORTED_ERRORS } from '../../shared/catalog'
import catalogDocument from '../../shared/a2ui-agent-catalog.json'
import { A2UI_COMMON_TYPES_URL, CORGI_A2UI_AGENT_CATALOG_ID } from '../a2uiAgentCatalog'
import type { A2uiCommonType } from '../a2uiAgentCatalog'
import type { JsonSchema } from '../../shared/jsonSchema'
import type { DecodeErrorCode, DecodeIssue } from '../types'
import {
  A2UI_ENVELOPE_KEYS,
  checkCorgiA2uiComponent,
  degradesAlone,
  isCorgiA2uiComponent,
} from './corgiComponents'
import { a2uiDataModel } from './dataModel'
import { absolutePath, lookup, pointer } from './dynamicValues'
import type { A2uiSurfaceResult } from './surfaceMessages'

export const MAX_A2UI_SURFACE_COMPONENTS = 120
const MAX_A2UI_SURFACE_DEPTH = 24
export const MAX_A2UI_SURFACE_EXPANDED = 500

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

type Json = Record<string, unknown>

interface A2uiTemplate {
  componentId: string
  path: string
}

type Template = A2uiTemplate

interface Walk {
  errors: string[]
  issues: DecodeIssue[]
  children: string[]
  templates: Template[]
  componentFailures: DecodeIssue[]
}

const catalog = catalogDocument as unknown as {
  components: Record<string, JsonSchema>
  functions: Record<string, JsonSchema>
  $defs: Record<string, JsonSchema>
}

const MESSAGE_KINDS = new Set(['createSurface', 'updateComponents', 'updateDataModel'])
const COMMON_PREFIX = `${A2UI_COMMON_TYPES_URL}#/$defs/`
const LOCAL_PREFIX = '#/$defs/'
const INDEX_CALL = '@index'

class Rejection {
  constructor(
    readonly code: DecodeErrorCode,
    readonly errors: string[],
    readonly issues: DecodeIssue[] = []
  ) {}
}

function isObject(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function fresh(): Walk {
  return { errors: [], issues: [], children: [], templates: [], componentFailures: [] }
}

function merge(into: Walk, from: Walk): void {
  into.errors.push(...from.errors)
  into.issues.push(...from.issues)
  into.children.push(...from.children)
  into.templates.push(...from.templates)
  into.componentFailures.push(...from.componentFailures)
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
  if (isObject(value) && typeof value.componentId === 'string' && typeof value.path === 'string') {
    const id = fresh()
    checkComponentId(value.componentId, `${path}.componentId`, id)
    walk.errors.push(...id.errors)
    if (id.children.length > 0)
      walk.templates.push({ componentId: value.componentId, path: value.path })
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

function checkComponent(component: Json, prefix: string, walk: Walk): void {
  const name = component.component as string
  for (const key of Object.keys(component)) {
    if (key.startsWith('@') && !A2UI_ENVELOPE_KEYS.has(key))
      walk.errors.push(`${prefix}: ${key} is not allowed.`)
  }
  if ('@catalogId' in component && component['@catalogId'] !== CORGI_A2UI_AGENT_CATALOG_ID) {
    walk.errors.push(`${prefix}: @catalogId must be ${CORGI_A2UI_AGENT_CATALOG_ID}.`)
  }
  if ('@accessibility' in component) {
    checkAccessibility(component['@accessibility'], '@accessibility', walk)
  }
  const props = Object.fromEntries(
    Object.entries(component).filter(
      ([key]) => !A2UI_ENVELOPE_KEYS.has(key) && !key.startsWith('@')
    )
  )
  if (isCorgiA2uiComponent(name)) {
    const checked = checkCorgiA2uiComponent(name, component, prefix)
    if (checked.errors.length > 0 && degradesAlone(name)) {
      walk.componentFailures.push(checked.issues[0] ?? { component: name })
      return
    }
    walk.errors.push(...checked.errors)
    walk.issues.push(...checked.issues)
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
  walk.templates.push(...own.templates)
}

interface A2uiNode {
  id: string
  children: string[]
  templates: Template[]
}

type Node = A2uiNode

export interface A2uiSurfaceGraph {
  nodes: ReadonlyMap<string, A2uiNode>
  model: Record<string, unknown>
  componentFailures: DecodeIssue[]
}

export type A2uiSurfaceGraphResult =
  | { ok: true; graph: A2uiSurfaceGraph }
  | { ok: false; code: DecodeErrorCode; errors: string[]; issues: DecodeIssue[] }

function references(node: Node): string[] {
  return [...node.children, ...node.templates.map((template) => template.componentId)]
}

interface CheckedComponents {
  nodes: Map<string, Node>
  componentFailures: DecodeIssue[]
}

function checkComponents(components: Json[]): CheckedComponents {
  const unknown: string[] = []
  const errors: string[] = []
  const issues: DecodeIssue[] = []
  const componentFailures: DecodeIssue[] = []
  const nodes = new Map<string, Node>()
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
    issues.push(...walk.issues)
    componentFailures.push(...walk.componentFailures)
    nodes.set(id, { id, children: walk.children, templates: walk.templates })
  }
  if (unknown.length > 0) throw new Rejection('unknown_component', unknown)
  if (errors.length > 0) throw new Rejection('invalid', errors, issues)
  return { nodes, componentFailures }
}

function checkExpansion(nodes: Map<string, Node>, model: Json): void {
  const counted = new Map<string, number>()
  const count = (id: string, base: string): number => {
    const key = `${base}\u0000${id}`
    const known = counted.get(key)
    if (known !== undefined) return known
    const node = nodes.get(id) as Node
    let total = 1
    const add = (below: number) => {
      total += below
      if (total > MAX_A2UI_SURFACE_EXPANDED) {
        throw new Rejection('too_many', [
          `Components expand to more than ${MAX_A2UI_SURFACE_EXPANDED} components.`,
        ])
      }
    }
    for (const child of node.children) add(count(child, base))
    for (const template of node.templates) {
      const items = absolutePath({ model, base }, template.path)
      const list = lookup(model, pointer(items))
      const length = Array.isArray(list) ? Math.min(list.length, MAX_DYNAMIC_CHILD_LIST_SIZE) : 0
      for (let i = 0; i < length; i++) add(count(template.componentId, `${items}/${i}`))
    }
    counted.set(key, total)
    return total
  }
  count('root', '')
}

function checkTree(nodes: Map<string, Node>, model: Json): void {
  const missing = [...nodes.values()].flatMap((node) =>
    references(node)
      .filter((id) => !nodes.has(id))
      .map((id) => `No component has the id "${id}".`)
  )
  if (!nodes.has('root')) missing.unshift('No component has the id "root".')
  if (missing.length > 0) throw new Rejection('unresolved', [...new Set(missing)])
  const done = new Map<string, number>()
  const path = new Set<string>()
  const visit = (id: string): number => {
    const known = done.get(id)
    if (known !== undefined) return known
    if (path.has(id)) throw new Rejection('invalid', [`"${id}" is part of a cycle.`])
    path.add(id)
    let height = 0
    for (const child of references(nodes.get(id) as Node)) {
      height = Math.max(height, visit(child))
    }
    path.delete(id)
    done.set(id, height + 1)
    return height + 1
  }
  if (visit('root') > MAX_A2UI_SURFACE_DEPTH) {
    throw new Rejection('too_deep', [
      `Components nest deeper than ${MAX_A2UI_SURFACE_DEPTH} levels.`,
    ])
  }
  checkExpansion(nodes, model)
  const orphans = [...nodes.keys()].filter((id) => !done.has(id))
  if (orphans.length > 0) {
    throw new Rejection(
      'invalid',
      orphans.map((id) => `"${id}" is not reachable from root.`)
    )
  }
}

export function a2uiSurfaceGraph(messages: unknown[]): A2uiSurfaceGraphResult {
  try {
    const { create, others } = surfaceMessages(messages)
    const { nodes, componentFailures } = checkComponents(componentsOf(create, others))
    const model = a2uiDataModel(messages)
    checkTree(nodes, model)
    return { ok: true, graph: { nodes, model, componentFailures } }
  } catch (err) {
    if (!(err instanceof Rejection)) throw err
    return {
      ok: false,
      code: err.code,
      errors: err.errors.slice(0, MAX_REPORTED_ERRORS),
      issues: err.issues.slice(0, MAX_REPORTED_ERRORS),
    }
  }
}

export function corgiValidateA2uiSurface(messages: unknown[]): A2uiSurfaceResult {
  const graph = a2uiSurfaceGraph(messages)
  if (!graph.ok) return graph
  const { componentFailures } = graph.graph
  return { ok: true, messages, ...(componentFailures.length > 0 && { componentFailures }) }
}
