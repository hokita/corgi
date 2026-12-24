import { createContext } from 'react'
import type { ComponentModel } from '@a2ui/web_core/v1_0'
import type { A2uiSurface } from '../surface'
import { MAX_A2UI_EXPANDED_NODES } from '../limits'
import { MAX_A2UI_VIEW_DEPTH } from './context'
import { componentChildren } from './children'
import type { A2uiChild } from './children'
import { A2UI_VIEWS } from './registry'

export const A2uiBudgetContext = createContext(MAX_A2UI_EXPANDED_NODES)

export function renderableComponent(
  surface: A2uiSurface,
  id: string,
  ancestors: readonly string[]
): ComponentModel | undefined {
  const component = surface.componentsModel.get(id)
  if (!component || ancestors.includes(id) || ancestors.length >= MAX_A2UI_VIEW_DEPTH) return
  return A2UI_VIEWS[component.type] ? component : undefined
}

export function expandedSize(
  surface: A2uiSurface,
  child: A2uiChild,
  ancestors: readonly string[],
  cap: number
): number {
  const component = renderableComponent(surface, child.id, ancestors)
  if (!component) return 0
  const below = [...ancestors, child.id]
  let total = 1
  for (const grandchild of componentChildren(component.properties, child.data, cap)) {
    if (total > cap) break
    total += expandedSize(surface, grandchild, below, cap - total)
  }
  return total
}
