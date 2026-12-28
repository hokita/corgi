import type { OutputMode } from './outputMode'
import type { UiAction } from '@shared-ui/actions'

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

interface TextPart {
  id: string
  index: number
  type: 'text'
  text: string
}

export interface ActivityPart {
  id: string
  index: number
  type: 'activity'
  tool: string
  label: string
  status: 'running' | 'done' | 'error'
  durationMs?: number
}

interface NoticePart {
  id: string
  index: number
  type: 'notice'
  kind: 'truncated' | 'repetition' | 'step_limit' | 'deadline' | 'ui_fallback'
  text: string
  source?: string
  fallbackText?: string
}

export interface ReasoningPart {
  id: string
  index: number
  type: 'reasoning'
  summary: string
  durationMs?: number
}

interface Citation {
  title: string
  url: string
  domain?: string
}

interface Attribution {
  provider: string
  html: string
}

export interface SourcesPart {
  id: string
  index: number
  type: 'sources'
  queries?: string[]
  sources: Citation[]
  attribution?: Attribution
}

export interface UiPart {
  id: string
  index: number
  type: 'ui'
  component: string
  version: number
  props: unknown
  fallbackText: string
}

export type Part = TextPart | ActivityPart | NoticePart | ReasoningPart | SourcesPart | UiPart

type MessageStatus = 'complete' | 'interrupted' | 'error'

type EndReason = 'max_tokens' | 'step_limit' | 'deadline' | 'cancelled' | 'content_filter' | 'error'

export type PartEvent =
  | { type: 'part.start'; index: number; part: Part }
  | { type: 'part.delta'; index: number; delta: { text: string } }
  | { type: 'part.end'; index: number; part: Part }

export interface MessageEnd {
  status: MessageStatus
  reason?: EndReason
}
