import { a2uiDataModel } from './dataModel'
import { lookup, pointer } from './dynamicValues'

type Json = Record<string, unknown>

export type QuotedBindingsResult =
  | { ok: true; messages: unknown[] }
  | { ok: false; errors: string[] }

const QUOTED_NAME = /^\$([A-Za-z_][A-Za-z0-9_]*)$/
const CHILD_KEYS = new Set(['child', 'children', 'content', 'trigger'])

interface Template {
  path: string
  componentId: string
}

function isObject(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function templateOf(value: unknown): Template | undefined {
  if (!isObject(value)) return undefined
  const { path, componentId } = value
  return typeof path === 'string' && typeof componentId === 'string'
    ? { path, componentId }
    : undefined
}

function componentsIn(messages: unknown[]): Json[] {
  return messages.flatMap((message) => {
    if (!isObject(message)) return []
    const holder = isObject(message.createSurface)
      ? message.createSurface
      : isObject(message.updateComponents)
        ? message.updateComponents
        : undefined
    return holder && Array.isArray(holder.components) ? holder.components.filter(isObject) : []
  })
}

function childReferences(
  value: unknown,
  underChildKey: boolean,
  out: string[],
  templates: Template[]
) {
  if (typeof value === 'string') {
    if (underChildKey) out.push(value)
    return
  }
  if (Array.isArray(value)) {
    for (const item of value) childReferences(item, underChildKey, out, templates)
    return
  }
  if (!isObject(value)) return
  const template = underChildKey ? templateOf(value) : undefined
  if (template) {
    templates.push(template)
    return
  }
  for (const [key, inner] of Object.entries(value)) {
    childReferences(inner, CHILD_KEYS.has(key), out, templates)
  }
}

function rowsAt(path: string, scope: unknown[] | undefined, model: Json): unknown[] {
  const parts = pointer(path)
  const sources = path.startsWith('/') || !scope ? [model] : scope
  return sources.flatMap((source) => {
    const rows = lookup(source, parts)
    return Array.isArray(rows) ? rows : []
  })
}

function fieldsOf(rows: unknown[]): Set<string> {
  return new Set(rows.flatMap((row) => (isObject(row) ? Object.keys(row) : [])))
}

export function bindQuotedNames(messages: unknown[]): QuotedBindingsResult {
  const copy = structuredClone(messages)
  const components = new Map(
    componentsIn(copy)
      .filter((component) => typeof component.id === 'string')
      .map((component) => [component.id as string, component])
  )
  const model = a2uiDataModel(copy)
  const errors: string[] = []
  const visited = new Set<string>()

  const visit = (id: string, rows: unknown[] | undefined, depth: number) => {
    const key = `${depth}:${id}`
    const component = components.get(id)
    if (!component || visited.has(key)) return
    visited.add(key)
    const quoted =
      rows && component.component === 'Text' && typeof component.text === 'string'
        ? QUOTED_NAME.exec(component.text)
        : null
    if (quoted && rows) {
      if (fieldsOf(rows).has(quoted[1])) component.text = { '@path': quoted[1] }
      else {
        errors.push(
          `Text "${id}" shows the literal "${component.text}": the template items have no "${quoted[1]}" field.`
        )
      }
    }
    const children: string[] = []
    const templates: Template[] = []
    for (const [name, value] of Object.entries(component)) {
      if (name !== 'id' && name !== 'component') {
        childReferences(value, CHILD_KEYS.has(name), children, templates)
      }
    }
    for (const child of children) visit(child, rows, depth)
    for (const template of templates) {
      visit(template.componentId, rowsAt(template.path, rows, model), depth + 1)
    }
  }

  visit('root', undefined, 0)
  return errors.length > 0 ? { ok: false, errors } : { ok: true, messages: copy }
}
