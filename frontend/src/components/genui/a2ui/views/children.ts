import { MAX_DYNAMIC_CHILD_LIST_SIZE } from '@a2ui/web_core/v1_0'
import type { DataContext } from '@a2ui/web_core/v1_0'
import { isRecord, resolved } from './values'

export interface A2uiChild {
  key: string
  id: string
  data: DataContext
}

export function childOf(id: unknown, data: DataContext): A2uiChild[] {
  return typeof id === 'string' ? [{ key: id, id, data }] : []
}

export function childrenOf(
  children: unknown,
  data: DataContext,
  limit = MAX_DYNAMIC_CHILD_LIST_SIZE
): A2uiChild[] {
  if (Array.isArray(children)) return children.flatMap((id) => childOf(id, data))
  if (!isRecord(children)) return []
  const { path, componentId } = children
  if (typeof path !== 'string' || typeof componentId !== 'string') return []
  const items = resolved({ '@path': path }, data)
  if (!Array.isArray(items)) return []
  return items.slice(0, Math.min(limit, MAX_DYNAMIC_CHILD_LIST_SIZE)).map((_, index) => ({
    key: `${componentId}#${index}`,
    id: componentId,
    data: data.nested(`${path}/${index}`, index),
  }))
}

export function tabsOf(tabs: unknown): Record<string, unknown>[] {
  return Array.isArray(tabs) ? tabs.filter(isRecord) : []
}

export function componentChildren(
  props: Record<string, unknown>,
  data: DataContext,
  limit = MAX_DYNAMIC_CHILD_LIST_SIZE
): A2uiChild[] {
  return [
    ...childOf(props.child, data),
    ...childrenOf(props.children, data, limit),
    ...tabsOf(props.tabs).flatMap((tab) => childOf(tab.child, data)),
  ]
}
