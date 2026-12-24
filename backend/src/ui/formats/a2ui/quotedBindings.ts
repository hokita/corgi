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
  const uses = new Map<string, (unknown[] | undefined)[]>()
  const ancestors = new Set<string>()
  const seen = new Map<string, Set<unknown[] | undefined>>()

  const visit = (id: string, rows: unknown[] | undefined) => {
    const component = components.get(id)
    if (!component || ancestors.has(id) || seen.get(id)?.has(rows)) return
    seen.set(id, (seen.get(id) ?? new Set()).add(rows))
    if (component.component === 'Text' && typeof component.text === 'string') {
      if (QUOTED_NAME.test(component.text)) uses.set(id, [...(uses.get(id) ?? []), rows])
    }
    const children: string[] = []
    const templates: Template[] = []
    for (const [name, value] of Object.entries(component)) {
      if (name !== 'id' && name !== 'component') {
        childReferences(value, CHILD_KEYS.has(name), children, templates)
      }
    }
    ancestors.add(id)
    for (const child of children) visit(child, rows)
    for (const template of templates) {
      visit(template.componentId, rowsAt(template.path, rows, model))
    }
    ancestors.delete(id)
  }

  visit('root', undefined)
  const errors: string[] = []
  for (const [id, scopes] of uses) {
    const component = components.get(id)!
    const text = component.text as string
    const name = QUOTED_NAME.exec(text)![1]
    const inside = scopes.filter((rows): rows is unknown[] => rows !== undefined)
    if (inside.length === 0) continue
    if (inside.length < scopes.length) {
      errors.push(
        `Text "${id}" shows the literal "${text}": it is also used outside a template, where it cannot be bound.`
      )
    } else if (inside.every((rows) => fieldsOf(rows).has(name))) {
      component.text = { '@path': name }
    } else {
      errors.push(
        `Text "${id}" shows the literal "${text}": the template items have no "${name}" field.`
      )
    }
  }
  return errors.length > 0 ? { ok: false, errors } : { ok: true, messages: copy }
}
