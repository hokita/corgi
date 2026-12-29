import type { OutputMode } from './outputMode'
import type { UiAction } from '@shared-ui/actions'
import type { MessageStatus, Part } from '@shared-ui/parts'

export interface Conversation {
  id: string
  title: string
  lastMessage: string
  updatedAt: string
  outputMode?: OutputMode
}

export interface Message {
  id: string
  role: 'user' | 'assistant'
  content: string
  createdAt: string
  suggestions?: string[]
  parts?: Part[]
  status?: MessageStatus
  outputMode?: OutputMode
  unsent?: { action?: UiAction; conversationId: string | null; outputMode: OutputMode }
  unanswered?: boolean
  pendingReconcile?: { conversationId: string; loadFailed: boolean }
}

export type {
  ActivityPart,
  MessageEnd,
  Part,
  PartEvent,
  ReasoningPart,
  SourcesPart,
  UiPart,
} from '@shared-ui/parts'
