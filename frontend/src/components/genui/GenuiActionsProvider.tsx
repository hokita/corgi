import { useMemo } from 'react'
import type { ReactNode } from 'react'
import type { Message } from '../../types'
import type { UiAction } from '@shared-ui/actions'
import { GenuiActionsContext } from './actionsContext'
import { isAnswered, isInteractive } from './interactive'

interface Props {
  messages: Message[]
  busy: boolean
  sendAction(action: UiAction): void
  children: ReactNode
}

export default function GenuiActionsProvider({ messages, busy, sendAction, children }: Props) {
  const value = useMemo(
    () => ({
      interactive: (messageId: string) => !busy && isInteractive(messageId, messages),
      answered: (messageId: string) => isAnswered(messageId, messages),
      sendAction,
    }),
    [messages, busy, sendAction]
  )
  return <GenuiActionsContext.Provider value={value}>{children}</GenuiActionsContext.Provider>
}
