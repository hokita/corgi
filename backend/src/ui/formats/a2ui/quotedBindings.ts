import { MAX_DYNAMIC_CHILD_LIST_SIZE } from '@a2ui/web_core/resolution'
import type { DecodeErrorCode } from '../types'
import { a2uiSurfaceGraph } from './corgiValidator'
import type { A2uiSurfaceGraph } from './corgiValidator'
import { absolutePath, lookup, pointer } from './dynamicValues'

type Json = Record<string, unknown>

export type QuotedBindingsResult =
  | { ok: true; messages: unknown[] }
  | { ok: false; code: DecodeErrorCode; errors: string[] }

const QUOTED_NAME = /^\$([A-Za-z_][A-Za-z0-9_]*)$/

function isObject(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function componentsIn(messages: unknown[]): Map<string, Json> {
  const components = new Map<string, Json>()
  for (const message of messages) {
    if (!isObject(message)) continue
    const holder = isObject(message.createSurface)
      ? message.createSurface
      : isObject(message.updateComponents)
        ? message.updateComponents
        : undefined
    if (!holder || !Array.isArray(holder.components)) continue
    for (const component of holder.components) {
      if (isObject(component) && typeof component.id === 'string') {
        components.set(component.id, component)
      }
    }
  }
  return components
}

function fieldsAt(model: Json, items: string): Set<string> {
  const rows = lookup(model, pointer(items))
  return new Set(
    (Array.isArray(rows) ? rows : []).flatMap((row) => (isObject(row) ? Object.keys(row) : []))
  )
}

function quotedTextScopes(
  graph: A2uiSurfaceGraph,
  components: Map<string, Json>
): Map<string, Set<string | undefined>> {
  const uses = new Map<string, Set<string | undefined>>()
  const seen = new Set<string>()
  const visit = (id: string, base: string, items: string | undefined) => {
    const key = `${base}\u0000${id}`
    const node = graph.nodes.get(id)
    if (!node || seen.has(key)) return
    seen.add(key)
    const component = components.get(id)
    if (component?.component === 'Text' && typeof component.text === 'string') {
      if (QUOTED_NAME.test(component.text)) uses.set(id, (uses.get(id) ?? new Set()).add(items))
    }
    for (const child of node.children) visit(child, base, items)
    for (const template of node.templates) {
      const path = absolutePath({ model: graph.model, base }, template.path)
      const rows = lookup(graph.model, pointer(path))
      const length = Array.isArray(rows) ? Math.min(rows.length, MAX_DYNAMIC_CHILD_LIST_SIZE) : 0
      for (let i = 0; i < length; i++) visit(template.componentId, `${path}/${i}`, path)
    }
  }
  visit('root', '', undefined)
  return uses
}

export function bindQuotedNames(messages: unknown[]): QuotedBindingsResult {
  const checked = a2uiSurfaceGraph(messages)
  if (!checked.ok) return checked
  const copy = structuredClone(messages)
  const components = componentsIn(copy)
  const errors: string[] = []
  for (const [id, scopes] of quotedTextScopes(checked.graph, components)) {
    const component = components.get(id) as Json
    const text = component.text as string
    const name = text.slice(1)
    const inside = [...scopes].filter((items): items is string => items !== undefined)
    if (inside.length === 0) continue
    if (inside.length < scopes.size) {
      errors.push(
        `Text "${id}" shows the literal "${text}": it is also used outside a template, where it cannot be bound.`
      )
    } else if (inside.every((items) => fieldsAt(checked.graph.model, items).has(name))) {
      component.text = { '@path': name }
    } else {
      errors.push(
        `Text "${id}" shows the literal "${text}": the template items have no "${name}" field.`
      )
    }
  }
  return errors.length > 0 ? { ok: false, code: 'invalid', errors } : { ok: true, messages: copy }
}
