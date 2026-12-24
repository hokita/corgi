import { createContext, useContext } from 'react'
import type { DataContext } from '@a2ui/web_core/v1_0'
import type { UiAction } from '../../../../ui/actions'
import type { A2uiSurface } from '../surface'

export interface A2uiViewEnvironment {
  surface: A2uiSurface
  interactive: boolean
  onAction(action: UiAction): void
}

export const MAX_A2UI_VIEW_DEPTH = 32

export const A2uiViewContext = createContext<A2uiViewEnvironment | null>(null)

export function useA2uiEnvironment(): A2uiViewEnvironment {
  const environment = useContext(A2uiViewContext)
  if (!environment) throw new Error('A2UI views need an A2uiViewContext')
  return environment
}

export interface A2uiViewProps {
  id: string
  type: string
  props: Record<string, unknown>
  data: DataContext
  ancestors: readonly string[]
}
