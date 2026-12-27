import { createContext, useContext } from 'react'
import type { UiAction } from '@shared-ui/actions'

export interface GenuiActions {
  interactive(messageId: string): boolean
  answered(messageId: string): boolean
  sendAction(action: UiAction): void
}

const READ_ONLY: GenuiActions = {
  interactive: () => false,
  answered: () => false,
  sendAction: () => {},
}

export const GenuiActionsContext = createContext<GenuiActions>(READ_ONLY)

export function useGenuiActions(): GenuiActions {
  return useContext(GenuiActionsContext)
}
